"""Opt-in offline smoke using both local model checkpoints and an isolated serving pointer."""
from contextlib import ExitStack, redirect_stdout
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient

import numpy as np
from PIL import Image

AI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AI / "tools"))
import build_admin_catalog as worker
import sync_serving_index as sync
import manage_serving_index as manager
import build_product_similarity as similar
import build_outfit_compatibility as outfit
from fashion_ai.api import create_app as moda_app
from fashion_ai.outfit_cir import create_app as cir_app


class SnapshotInputsTest(unittest.TestCase):
    def test_metadata_changes_snapshot_without_changing_model_inputs(self):
        jacket = {"id": "fixture", "type": "JACKET", "genderCode": "MALE",
                  "outfitRole": "OUTERWEAR", "colors": [{"colorId": "blue", "images": ["blue.jpg"]}]}
        for field, value in {"categoryCode": "AO", "categoryName": "Áo khoác", "ageGroup": "ADULT",
                             "taxonomyVersion": "taxonomy-v1"}.items():
            edited = jacket | {field: value}
            with self.subTest(field=field):
                self.assertNotEqual(worker.catalog_inputs([jacket]), worker.catalog_inputs([edited]))
                self.assertEqual(worker.outfit_inputs([jacket]), worker.outfit_inputs([edited]))
        bomber = jacket | {"type": "BOMBER"}
        self.assertNotEqual(worker.catalog_inputs([jacket]), worker.catalog_inputs([bomber]))
        self.assertEqual(worker.outfit_inputs([jacket]), worker.outfit_inputs([bomber]))

    def test_metadata_only_release_can_match_and_rejects_a_stale_snapshot(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            config = root / "configs"
            index = root / "artifacts/serving/base"
            product = {"id": "jacket", "type": "JACKET", "outfitRole": "OUTERWEAR", "genderCode": "MALE"}
            pointer = config / "admin-serving.json"
            previous = {"releaseId": "base", "catalogFile": "artifacts/serving/base/catalog.json",
                        "indexDirectory": "artifacts/serving/base", "similarityDirectory": "artifacts/matrix",
                        "cpDirectory": "artifacts/cp", "cirDirectory": "artifacts/cir",
                        "snapshotFields": (*worker.SNAPSHOT_FIELDS, "tags"),
                        "snapshotColorFields": worker.SNAPSHOT_COLOR_FIELDS}
            sync.save(pointer, previous)
            sync.save(config / "models/moda.json", {"model_weights_sha256": "fixture"})
            sync.save(index / "metadata.json", [])
            sync.save(index / "catalog.json", [product | {"tags": ["old"]}])
            for field in ("indexDirectory", "similarityDirectory", "cpDirectory", "cirDirectory"):
                sync.save(root / previous[field] / "manifest.json", {})
            changed = root / "changed.json"
            sync.save(changed, [product["id"]])

            def run(release, *responses):
                output = StringIO()
                with (patch.object(worker, "ROOT", root), patch.object(worker, "build") as moda_build,
                      patch.object(similar, "build") as matrix_build, patch.object(outfit, "build") as cp_build,
                      patch.object(worker.build_outfit_cir_index, "build") as cir_build,
                      patch.object(sys, "argv", ["builder", release, "http://127.0.0.1/catalog", "cpu", str(changed)]),
                      patch.object(worker, "urlopen", side_effect=[BytesIO(json.dumps(rows).encode()) for rows in responses]),
                      redirect_stdout(output)):
                    worker.main()
                for builder in (moda_build, matrix_build, cp_build, cir_build):
                    builder.assert_not_called()
                return output.getvalue()

            run("without-tags", [product], [product])
            cleaned = sync.load(root / "artifacts/releases/without-tags/manifest.json")
            self.assertEqual(list(worker.SNAPSHOT_FIELDS), cleaned["snapshotFields"])
            self.assertEqual([product], sync.load(root / cleaned["catalogFile"]))
            for field in ("indexDirectory", "similarityDirectory", "cpDirectory", "cirDirectory"):
                self.assertEqual(previous[field], cleaned[field])
            pointer.write_text(json.dumps(cleaned), encoding="utf-8")

            adult = product | {"ageGroup": "ADULT"}
            run("adult", [adult], [adult])
            candidate = sync.load(root / "artifacts/releases/adult/manifest.json")
            self.assertEqual(previous["indexDirectory"], candidate["indexDirectory"])
            self.assertEqual(previous["cpDirectory"], candidate["cpDirectory"])
            pointer.write_text(json.dumps(candidate), encoding="utf-8")
            self.assertIn("MATCH adult", run("same", [adult]))
            tagged = adult | {"tags": ["edited"]}
            self.assertIn("MATCH adult", run("legacy-tags", [tagged]))
            renamed = adult | {"title": "new title"}
            self.assertIn("STALE", run("stale", [renamed], [adult]))
            self.assertFalse((root / "artifacts/releases/stale/manifest.json").exists())

    def test_prepared_release_verifies_snapshot_and_checkpoints_without_building(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            release = root / "artifacts/releases/prepared"
            snapshot = release / "catalog.json"
            product = {"id": "coat", "type": "BOMBER"}
            sync.save(snapshot, [product | {"tags": ["old"]}])
            moda = {key: "fixture" for key in ("model_id", "model_revision", "model_weights_sha256",
                                               "preprocess", "image_loading", "precision")}
            sync.save(root / "configs/models/moda.json", moda)
            manifest = {"releaseId": "prepared", "catalogFile": snapshot.relative_to(root).as_posix(),
                        "catalogSnapshotSha256": worker.sha256(snapshot), "snapshotFields": (*worker.SNAPSHOT_FIELDS, "tags"),
                        "snapshotColorFields": worker.SNAPSHOT_COLOR_FIELDS}
            with patch.object(worker, "ROOT", root):
                for name, component in (
                    ("index", moda), ("similarity", {"indexVersion": worker.sha256(snapshot)}),
                    ("cp", {"checkpointSha256": outfit.CHECKPOINT_SHA}),
                    ("cir", {"checkpointSha256": worker.build_outfit_cir_index.CIR_SHA}),
                ):
                    path = root / "artifacts" / name
                    if name == "similarity":
                        component["indexVersion"] = manifest["indexVersion"]
                    sync.save(path / "manifest.json", component)
                    manifest[f"{name}Directory"] = path.relative_to(root).as_posix()
                    manifest[f"{name}Version"] = worker.sha256(path / "manifest.json")
                sync.save(release / "manifest.json", manifest)
                output = StringIO()
                with redirect_stdout(output):
                    worker.prepare_existing_release(release, "prepared", worker.catalog_inputs([product]))
                self.assertEqual("REUSE prepared", output.getvalue().strip())
                with self.assertRaisesRegex(ValueError, "does not match"):
                    worker.prepare_existing_release(release, "prepared", worker.catalog_inputs([product | {"type": "JACKET"}]))


@unittest.skipUnless(os.getenv("ADMIN_AI_MODEL_TEST") == "1", "uses the local MODA and outfit checkpoints")
class CatalogReleaseTest(unittest.TestCase):
    def test_new_color_images_and_serving_pointer(self):
        with TemporaryDirectory() as temporary, ExitStack() as stack:
            root = Path(temporary)
            for module in (worker, sync, manager, similar):
                stack.enter_context(patch.object(module, "ROOT", root))
            stack.enter_context(patch.object(outfit, "AI", root))
            config = sync.load(AI / "configs/models/moda.json")
            old = root / "artifacts/serving/old"
            old.mkdir(parents=True)
            (root / "configs/models").mkdir(parents=True)
            sync.save(root / "configs/models/moda.json", config)
            sync.save(root / "configs/serving.json", {"indexDirectory":"artifacts/serving/old"})
            Image.new("RGB", (224,224), "green").save(old / "old.png")
            old_row = {"product_id":"old","color_id":"x","image_url":"https://fixture/old.png",
                       "filename":"old.png","relative_path":"artifacts/serving/old/old.png"}
            sync.save(old / "metadata.json", [old_row])
            vector = np.zeros((1, 768), dtype=np.float32)
            vector[0, 0] = 1
            np.save(old / "embeddings.npy", vector)
            sync.save(old / "manifest.json", config | {"shape":[1,768],"product_count":1,"l2_normalized":True,
                "image_sha256":{old_row["relative_path"]:sync.sha256(old/"old.png")},
                "artifact_sha256":{name:sync.sha256(old/name) for name in ["embeddings.npy","metadata.json"]}})
            images, products = {}, []
            for pid, role, kind, color in [("shirt","TOP","SHIRT","red"),("jeans","BOTTOM","JEANS","blue")]:
                buf = BytesIO()
                Image.new("RGB",(224,224),color).save(buf,format="PNG")
                url = "https://fixture/"+pid+".png"
                images[url] = buf.getvalue()
                products.append({"id":pid,"title":pid,"type":kind,"outfitRole":role,"gender":"MALE","genderCode":None,
                                 "outfitEligible":True,"colors":[{"colorId":color,"images":[url]}]})
            catalog = root / "products.json"
            sync.save(catalog,products)
            changed = root / "changed.json"
            sync.save(changed,["shirt","jeans"])
            stack.enter_context(patch.object(sync, "urlopen", side_effect=lambda url,timeout:BytesIO(images[url])))
            stack.enter_context(patch.object(sys, "argv", ["worker","smoke",catalog.as_uri(),"cpu",str(changed)]))
            worker.main()
            self.assertFalse((root/"configs/admin-serving.json").exists())
            selected = sync.load(root / "artifacts/releases/smoke/manifest.json")
            release = root / selected["indexDirectory"]
            self.assertEqual(sync.load(release/"coverage.json")["encodedImages"],2)
            cp = sync.load(root / selected["cpDirectory"] / "manifest.json")
            self.assertEqual((cp["computedEmbeddings"], cp["computedPairs"]), (2, 1))
            self.assertEqual(sync.load(root / selected["cirDirectory"] / "coverage.json")["computedEmbeddings"], 2)
            self.assertEqual(sync.load(root/"artifacts/recommendations/smoke/matrix.json")["productIds"],["jeans","shirt"])

            sync.save(root / "configs/admin-serving.json", selected)
            buf = BytesIO()
            Image.new("RGB", (224, 224), "yellowgreen").save(buf, format="PNG")
            images["https://fixture/green.png"] = buf.getvalue()
            products[0]["colors"].append({"colorId": "green", "colorName": "Green",
                                          "images": ["https://fixture/green.png"]})
            catalog.write_text(json.dumps(products), encoding="utf8")
            changed.write_text(json.dumps(["shirt"]), encoding="utf8")
            next_id = "admin-00000000-0000-4000-8000-000000000001"
            with patch.object(sys, "argv", ["worker", next_id, catalog.as_uri(), "cpu", str(changed)]):
                worker.main()
            candidate = sync.load(root / "artifacts/releases" / next_id / "manifest.json")
            self.assertEqual(sync.load(root / "configs/admin-serving.json")["releaseId"], "smoke")
            cp = sync.load(root / candidate["cpDirectory"] / "manifest.json")
            cir = sync.load(root / candidate["cirDirectory"] / "coverage.json")
            self.assertEqual((cp["computedEmbeddings"], cp["reusedEmbeddings"]), (1, 2))
            self.assertEqual((cp["computedPairs"], cp["reusedPairs"]), (1, 1))
            self.assertEqual((cir["computedEmbeddings"], cir["reusedEmbeddings"]), (1, 2))
            self.assertEqual(sync.load(root / candidate["indexDirectory"] / "coverage.json")["encodedImages"], 1)

            pointer = root / "configs/admin-serving.json"
            with patch.dict(os.environ, {"MODA_INDEX_DIR": str(release), "MODA_DEVICE": "cpu",
                                        "CIR_INDEX_DIR": str(root / selected["cirDirectory"]),
                                        "CIR_DEVICE": "cpu", "CIR_UNCALIBRATED_LOCAL_PREVIEW": "1"}):
                with TestClient(moda_app(root=root)) as moda, TestClient(cir_app(root=root)) as outfit_api:
                    for client, version_field in ((moda, "indexVersion"), (outfit_api, "cirVersion")):
                        response = client.post("/internal/releases/" + next_id)
                        self.assertEqual(response.status_code, 200, response.text)
                        self.assertEqual(response.json()["indexVersion"], candidate[version_field])
                        self.assertEqual(client.get("/health/ready").json()["indexVersion"], selected[version_field])
                    staging = pointer.with_suffix(".test")
                    sync.save(staging, candidate)
                    os.replace(staging, pointer)
                    files = {"image": ("green.png", images["https://fixture/green.png"], "image/png")}
                    image = moda.post("/v1/search/image", files=files)
                    self.assertEqual(image.status_code, 200, image.text)
                    self.assertEqual(image.json()["indexVersion"], candidate["indexVersion"])
                    search = outfit_api.post("/v1/search/image/outfit", files=files, data={"sourceType": "PANTS"})
                    self.assertEqual(search.status_code, 200, search.text)
                    self.assertEqual(search.json()["indexVersion"], candidate["cirVersion"])
                    self.assertTrue(any(row["matchedImage"]["color_id"] == "green" for row in search.json()["items"]))

            # A stopped product leaves the serving bundles, then returns without encoding its unchanged images.
            changed.write_text(json.dumps(["jeans"]), encoding="utf8")
            catalog.write_text(json.dumps([products[0]]), encoding="utf8")
            stop_id = "admin-00000000-0000-4000-8000-000000000002"
            with patch.object(sys, "argv", ["worker", stop_id, catalog.as_uri(), "cpu", str(changed)]):
                worker.main()
            stopped = sync.load(root / "artifacts/releases" / stop_id / "manifest.json")
            self.assertEqual(sync.load(root / stopped["similarityDirectory"] / "matrix.json")["productIds"], ["shirt"])
            pointer.write_text(json.dumps(stopped), encoding="utf8")

            catalog.write_text(json.dumps(products), encoding="utf8")
            restored_id = "admin-00000000-0000-4000-8000-000000000003"
            with patch.object(sys, "argv", ["worker", restored_id, catalog.as_uri(), "cpu", str(changed)]):
                worker.main()
            restored = sync.load(root / "artifacts/releases" / restored_id / "manifest.json")
            self.assertEqual(sync.load(root / restored["similarityDirectory"] / "matrix.json")["productIds"],
                             ["jeans", "shirt"])
            self.assertEqual(sync.load(root / restored["indexDirectory"] / "coverage.json")["encodedImages"], 0)
            self.assertEqual(sync.load(root / restored["cpDirectory"] / "manifest.json")["computedEmbeddings"], 0)
            self.assertEqual(sync.load(root / restored["cirDirectory"] / "coverage.json")["computedEmbeddings"], 0)

            # The newer release shares CP with the first. Collect only unreferenced storage.
            from prune_admin_releases import prune
            first = sync.load(root / "artifacts/releases" / candidate["releaseId"] / "manifest.json")
            restored["cpDirectory"] = first["cpDirectory"]
            restored["cpVersion"] = first["cpVersion"]
            (root / "artifacts/releases" / restored_id / "manifest.json").write_text(json.dumps(restored))
            pointer.write_text(json.dumps(restored | {"previousSelection": stopped}), encoding="utf8")
            prune(root)
            self.assertTrue((root / first["cpDirectory"] / "manifest.json").exists())
            self.assertTrue((root / stopped["indexDirectory"] / "manifest.json").exists())
            self.assertFalse((root / first["indexDirectory"]).exists())
