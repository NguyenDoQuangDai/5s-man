from io import BytesIO
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from fashion_ai.io import sha256
from fashion_ai.indexing import load_index
spec = importlib.util.spec_from_file_location("sync_serving", ROOT / "tools/sync_serving_index.py")
sync = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)


class ServingSyncTests(unittest.TestCase):
    def test_incomplete_and_duplicate_catalogs_cannot_publish(self):
        with self.assertRaises(ValueError): sync.require_complete([{'id':'A'}], [], [])
        with self.assertRaises(ValueError): sync.require_complete([{'id':'A'}], [{'product_id':'A'}], [{}])
        with self.assertRaises(ValueError): sync.require_complete([{'id':'A'}, {'id':'A'}], [{'product_id':'A'}], [])
        sync.require_complete([{'id':'A'}], [{'product_id':'A'}], [])

    def test_snapshot_detects_mapping_and_content_metadata_changes(self):
        self.assertNotEqual(sync.snapshot_hash([{'id':'A','colors':[]}]),
                            sync.snapshot_hash([{'id':'A','colors':[{'colorId':'red'}]}]))
    def test_color_only_omits_product_gallery_without_losing_color_identity(self):
        rows=sync.gallery([{'id':'A','coverImage':'/general','generalImages':['/detail'],'colors':[{'colorId':'blue','images':['/color','/color']}]}],'https://store.test','color-only')
        self.assertEqual(1,len(rows));self.assertEqual(('A','blue','/color'),(rows[0]['product_id'],rows[0]['color_id'],rows[0]['image_url']))
    def test_same_color_ids_are_scoped_by_product_and_missing_products_are_reported(self):
        products = [{"id": "A", "colors": [{"colorId": "blue", "images": ["/a.png"]}]},
                    {"id": "B", "colors": [{"colorId": "blue", "images": ["/b.png"]}]}]
        rows = sync.gallery(products, "http://localhost/api/search")
        self.assertEqual(len(rows), 2)
        report = sync.coverage(products, rows, [{"product_id": "A", "color_id": "blue", "image_url": "/a.png"}])
        self.assertEqual(report["productsWithoutEmbedding"], ["B"])

    def test_new_bundle_reuses_verified_vectors_and_keeps_old_bundle_unchanged(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            old = root / "data/embeddings"; old.mkdir(parents=True)
            (root / "configs/models").mkdir(parents=True)
            config = {"model_id": "test", "model_revision": "v1", "model_weights_sha256": "weights",
                      "preprocess": "frozen", "image_loading": "EXIF transpose, then RGB", "precision": "fp32"}
            (root / "configs/models/moda.json").write_text(json.dumps(config))
            output = BytesIO(); Image.new("RGB", (4, 4)).save(output, "PNG"); image = output.getvalue()
            (old / "old.png").write_bytes(image)
            rows = [{"product_id": "A", "color_id": "blue", "image_url": "https://cdn/a.png",
                     "filename": "old.png", "relative_path": "data/embeddings/old.png"}]
            (old / "metadata.json").write_text(json.dumps(rows))
            np.save(old / "embeddings.npy", np.array([[1, 0]], dtype=np.float32))
            manifest = config | {"shape": [1, 2], "l2_normalized": True, "product_count": 1,
                "image_sha256": {rows[0]["relative_path"]: sha256(old / "old.png")},
                "artifact_sha256": {name: sha256(old / name) for name in ("embeddings.npy", "metadata.json")}}
            (old / "manifest.json").write_text(json.dumps(manifest))
            before = {p.name: sha256(p) for p in old.iterdir()}
            products = [{"id": "A", "colors": [{"colorId": "blue", "images": ["https://cdn/a.png"]}]}]
            records = sync.gallery(products, "http://localhost/api/search")
            final = root / "artifacts/serving/new-version"
            with patch.object(sync, "ROOT", root), patch.object(sync, "urlopen", return_value=BytesIO(image)), patch.object(sync, "ModaAdapter") as adapter:
                sync.build(products, records, final, old, "cpu")
                adapter.assert_not_called()
            values, rebuilt, _ = load_index(root, final, config)
            self.assertEqual(values.tolist(), [[1, 0]])
            self.assertEqual(rebuilt[0]["image_url"], "https://cdn/a.png")
            self.assertEqual(json.loads((final / "coverage.json").read_text())["reusedImages"], 1)
            self.assertEqual({p.name: sha256(p) for p in old.iterdir()}, before)


if __name__ == "__main__": unittest.main()
