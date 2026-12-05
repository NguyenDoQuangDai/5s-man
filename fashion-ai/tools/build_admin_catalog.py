"""Build an immutable catalog release. The Admin worker alone publishes it."""
import argparse
from pathlib import Path
from types import SimpleNamespace
from urllib.request import urlopen
import json
import re

from sync_serving_index import ROOT, build, gallery, load
from manage_serving_index import validate
from fashion_ai.io import save, sha256
import build_product_similarity
import build_outfit_cir_index
import build_outfit_compatibility


SNAPSHOT_FIELDS = ("title", "type", "gender", "categorySlug", "outfitRole", "genderCode", "outfitEligible",
                   "generalImages", "coverImage", "categoryName", "categoryCode", "ageGroup",
                   "taxonomyVersion", "slug")
SNAPSHOT_COLOR_FIELDS = ("colorName", "coverImage", "images")


def catalog_inputs(products):
    return {p["id"]: ({key: p.get(key) for key in SNAPSHOT_FIELDS},
                      snapshot_colors(p)) for p in products}


def snapshot_colors(product):
    colors = product.get("colors") or []
    mapped = {color["colorId"]: tuple(color.get(key) for key in SNAPSHOT_COLOR_FIELDS) for color in colors}
    if len(mapped) != len(colors):
        raise ValueError(f"Duplicate color IDs for {product['id']}")
    return mapped


def outfit_inputs(products):
    selected = {}
    for product in products:
        taxonomy, garment = build_outfit_compatibility.resolve(product)
        if taxonomy["eligible"]:
            prompt = build_outfit_compatibility.TYPES.get(garment, taxonomy["role"].lower())
            selected[product["id"]] = (taxonomy, prompt, product.get("categorySlug"), product.get("outfitRole"),
                                       product.get("genderCode"), product.get("outfitEligible"), snapshot_colors(product))
    return selected


def prepare_existing_release(release_dir, release, inputs):
    manifest = load(release_dir / "manifest.json")
    snapshot = release_dir / "catalog.json"
    fields = manifest.get("snapshotFields")
    if (manifest.get("releaseId") != release
            or manifest.get("catalogFile") != snapshot.relative_to(ROOT).as_posix()
            or not isinstance(fields, list)
            or [field for field in fields if field != "tags"] != list(SNAPSHOT_FIELDS)
            or manifest.get("snapshotColorFields") != list(SNAPSHOT_COLOR_FIELDS)
            or manifest.get("catalogSnapshotSha256") != sha256(snapshot)):
        raise ValueError("Invalid prepared catalog release")
    products = load(snapshot)
    prepared = catalog_inputs(products)
    if len(prepared) != len(products) or inputs != prepared:
        raise ValueError("Prepared release does not match the current catalog")

    artifact_root = (ROOT / "artifacts").resolve()
    bundles = {}
    for name in ("index", "similarity", "cp", "cir"):
        directory = (ROOT / manifest[f"{name}Directory"]).resolve()
        component = directory / "manifest.json"
        if not directory.is_relative_to(artifact_root) or sha256(component) != manifest[f"{name}Version"]:
            raise ValueError(f"Invalid prepared {name} manifest")
        bundles[name] = load(component)
    moda = load(ROOT / "configs/models/moda.json")
    if any(bundles["index"].get(key) != moda[key] for key in ("model_id", "model_revision", "model_weights_sha256",
                                                          "preprocess", "image_loading", "precision")):
        raise ValueError("Prepared MODA release uses incompatible model inputs")
    if (bundles["similarity"].get("indexVersion") != manifest["indexVersion"]
            or bundles["cp"].get("checkpointSha256") != build_outfit_compatibility.CHECKPOINT_SHA
            or bundles["cir"].get("checkpointSha256") != build_outfit_cir_index.CIR_SHA):
        raise ValueError("Prepared release uses an incompatible index or checkpoint")
    print("REUSE " + release, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("release")
    parser.add_argument("catalog_url")
    parser.add_argument("device")
    parser.add_argument("changed_products", type=Path)
    parser.add_argument("--reuse-existing", action="store_true")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", args.release):
        raise ValueError("Invalid release identifier")
    if args.reuse_existing and not re.fullmatch(r"admin-[a-f0-9-]{36}", args.release):
        raise ValueError("Prepared release must use the Admin release identifier format")
    release_dir = ROOT / "artifacts/releases" / args.release
    with urlopen(args.catalog_url, timeout=30) as response:
        products = [{key: value for key, value in product.items() if key != "tags"}
                    for product in json.load(response)]
    inputs = catalog_inputs(products)
    if len(inputs) != len(products):
        raise ValueError("Duplicate catalog product IDs")
    if args.reuse_existing:
        prepare_existing_release(release_dir, args.release, inputs)
        return

    pointer = ROOT / "configs/admin-serving.json"
    previous = load(pointer if pointer.exists() else ROOT / "configs/serving.json")
    previous_dir = ROOT / previous["indexDirectory"]
    old_catalog_file = (ROOT / previous["catalogFile"]) if "catalogFile" in previous else previous_dir / "catalog.json"
    old_products = load(old_catalog_file) if old_catalog_file.is_file() else []
    old_inputs = catalog_inputs(old_products)
    if (previous.get("releaseId") and inputs == old_inputs
            and previous.get("snapshotFields") == list(SNAPSHOT_FIELDS)
            and previous.get("snapshotColorFields") == list(SNAPSHOT_COLOR_FIELDS)):
        print("MATCH " + previous["releaseId"], flush=True)
        return

    # Product edits outside the submitted batch are included from the same committed snapshot.
    changes = set(load(args.changed_products))
    changes.update(pid for pid, value in inputs.items() if old_inputs.get(pid) != value)
    indexed = load(previous_dir / "metadata.json")
    general_ids = {row["product_id"] for row in indexed if row["color_id"] == "__product_gallery__"} & inputs.keys()
    old_by_id = {product["id"]: product for product in old_products}
    for product in products:
        old = old_by_id.get(product["id"])
        if not old or any(old.get(k) != product.get(k) for k in ("coverImage", "generalImages")):
            general_ids.add(product["id"])
    records = gallery(products, args.catalog_url, general_ids)
    old_mappings = {(row["product_id"], row["color_id"], row["image_url"],
                     row.get("encoding_source_url", row["image_url"])) for row in indexed}
    excluded_file = previous_dir / "excluded-images.json"
    old_excluded = load(excluded_file) if excluded_file.is_file() else []
    exclusions = {(row["product_id"], row["color_id"], row["image_url"], row["download_url"]): row["reason"]
                  for row in old_excluded}
    old_mappings.update((row["product_id"], row["color_id"], row["image_url"], row["download_url"])
                        for row in old_excluded)
    new_mappings = {(row["product_id"], row["color_id"], row["image_url"], row["download_url"]) for row in records}
    old_titles = {row["product_id"]: row.get("product_title") for row in indexed}
    changes &= {row[0] for row in new_mappings - old_mappings}
    cache_root = ROOT / "artifacts/embedding-cache"
    moda_config = load(ROOT / "configs/models/moda.json")
    old_matrix = ROOT / previous.get("similarityDirectory", "artifacts/recommendations/catalog-1682-product-detail")
    old_cp = ROOT / previous.get("cpDirectory", "artifacts/outfit-compatibility/catalog-1682-cp")
    old_cir = ROOT / previous.get("cirDirectory", "artifacts/outfit-cir/catalog-1682")
    # Prior dynamic Admin bundles kept the matrix and CP at separate legacy paths.
    if "releaseId" not in previous and pointer.is_file():
        old_matrix = ROOT / "artifacts/recommendations" / previous_dir.name
        old_cp = previous_dir / "outfit"

    directory = previous_dir
    if old_mappings != new_mappings or not old_catalog_file.is_file() or any(
        pid in old_titles and old_titles[pid] != p.get("title", "") for pid, p in
        ((p["id"], p) for p in products)
    ):
        print("STAGE IMAGE", flush=True)
        directory = ROOT / "artifacts/serving" / args.release
        build(products, records, directory, previous_dir, args.device, exclusions=exclusions,
              changed_products=changes, general_ids=general_ids,
              embedding_cache=cache_root / ("moda-v1-" + moda_config["model_weights_sha256"]),
              reuse_unchanged_urls=True)

    matrix = old_matrix
    if directory != previous_dir or not (matrix / "manifest.json").is_file():
        print("STAGE SIMILAR", flush=True)
        matrix = ROOT / "artifacts/recommendations" / args.release
        build_product_similarity.build(directory, matrix, products, previous_dir, old_matrix)

    release_dir.mkdir(parents=True)
    snapshot = release_dir / "catalog.json"
    save(snapshot, products)
    recovered = ROOT / "artifacts/outfit-compatibility/recovered-images"
    outfit_changed = outfit_inputs(products) != outfit_inputs(old_products)
    cp, cir = old_cp, old_cir
    update_cp = outfit_changed or not (cp / "manifest.json").is_file()
    update_cir = outfit_changed or not (cir / "manifest.json").is_file()
    if update_cp or update_cir:
        prepared = build_outfit_compatibility.catalog_inputs(products, [directory], [recovered])
        if update_cp:
            print("STAGE OUTFIT", flush=True)
            cp = release_dir / "cp"
            build_outfit_compatibility.build(SimpleNamespace(
                catalog=snapshot, output=cp, prepared=prepared, previous=old_cp,
                embedding_cache=cache_root / ("cp-v1-" + build_outfit_compatibility.CHECKPOINT_SHA),
                device=args.device, image_batch=12, pair_batch=256, allow_missing_images=False))
        if update_cir:
            print("STAGE CIR", flush=True)
            cir = release_dir / "cir"
            cir_cache = cache_root / ("cir-v1-" + build_outfit_cir_index.CIR_SHA)
            if "cirDirectory" not in previous:
                build_outfit_cir_index.seed_legacy_vectors(
                    old_cir, ROOT / "artifacts/outfit-compatibility/catalog-nam-nu.json",
                    [previous_dir], [recovered], cir_cache)
            build_outfit_cir_index.build(SimpleNamespace(
                catalog=snapshot, output=cir, prepared=prepared, embedding_cache=cir_cache,
                device=args.device, batch_size=12))

    print("STAGE VALIDATE", flush=True)
    with urlopen(args.catalog_url, timeout=30) as response:
        current = json.load(response)
    if inputs != catalog_inputs(current):
        print("STALE", flush=True)
        return
    if directory != previous_dir:
        validate(directory, args.catalog_url, current)
    save(release_dir / "manifest.json", {
        "releaseId": args.release,
        "catalogFile": snapshot.relative_to(ROOT).as_posix(),
        "catalogSnapshotSha256": sha256(snapshot),
        "snapshotFields": SNAPSHOT_FIELDS,
        "snapshotColorFields": SNAPSHOT_COLOR_FIELDS,
        "indexDirectory": directory.relative_to(ROOT).as_posix(),
        "indexVersion": sha256(directory / "manifest.json"),
        "similarityDirectory": matrix.relative_to(ROOT).as_posix(),
        "similarityVersion": sha256(matrix / "manifest.json"),
        "cpDirectory": cp.relative_to(ROOT).as_posix(),
        "cpVersion": sha256(cp / "manifest.json"),
        "cirDirectory": cir.relative_to(ROOT).as_posix(),
        "cirVersion": sha256(cir / "manifest.json"),
    })


if __name__ == "__main__":
    main()
