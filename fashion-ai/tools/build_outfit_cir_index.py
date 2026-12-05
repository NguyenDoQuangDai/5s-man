"""Build a versioned CIR index from the catalog and verified local color images."""

import argparse
import hashlib
import json
from pathlib import Path
import sys
import tempfile

import numpy as np
import torch

from build_outfit_compatibility import AI, catalog_inputs, dump, encode_variants

sys.path.insert(0, str(AI / "src"))
from fashion_ai.outfit_model import CIR_CHECKPOINT, CIR_SHA, load_outfit_model


def seed_legacy_vectors(previous, snapshot, indexes, caches, vector_cache):
    if previous is None or snapshot is None or vector_cache is None or not snapshot.is_file():
        return
    from fashion_ai.embedding_cache import EmbeddingCache
    from fashion_ai.outfit_cir import CirIndex

    if not (previous / "manifest.json").is_file():
        return
    manifest = json.loads((previous / "manifest.json").read_bytes())
    data = snapshot.read_bytes()
    if manifest.get("catalogSha256") != hashlib.sha256(data).hexdigest():
        return
    old = CirIndex.load(previous)
    _, entries, _ = catalog_inputs(json.loads(data), indexes, caches)
    inputs = {(row["productId"], row["colorId"]): (row, selected) for row, selected in entries}
    # The initial CIR bundle has no per-variant input keys. Only use bytes still
    # verifiable against the archived index, with the original catalog and resolver.
    archived_images = {}
    for index in indexes:
        recorded = json.loads((index / "manifest.json").read_bytes()).get("image_sha256", {})
        for relative_path, digest in recorded.items():
            archived_images[(AI / relative_path).resolve()] = digest
    cache = EmbeddingCache(vector_cache)
    for row, vector in zip(old.rows, old.vectors):
        entry = inputs.get((row["productId"], row["colorId"]))
        if entry and entry[1].url == row["sourceUrl"] and all(
            entry[0][field] == row[field] for field in ("role", "gender")
        ):
            key = entry[1].key
            if row.get("inputKey") is not None:
                if row["inputKey"] != key:
                    continue
            else:
                path = entry[1].path.resolve()
                digest = archived_images.get(path)
                if digest is None:
                    continue
                with path.open("rb") as source:
                    if hashlib.file_digest(source, "sha256").hexdigest() != digest:
                        continue
            if cache.read(key) is None:
                cache.write(key, vector)


def build(args):
    snapshot = args.catalog.read_bytes()
    products = json.loads(snapshot)
    if len(products) != len({row["id"] for row in products}):
        raise ValueError("Duplicate catalog product ID")
    _, entries, missing = getattr(args, "prepared", None) or catalog_inputs(products, args.index, args.cache)
    if missing:
        raise ValueError(f"Missing images for CIR product colors: {missing}")
    torch.set_num_threads(4)
    vectors, encoded = encode_variants(
        entries, getattr(args, "embedding_cache", None),
        lambda: load_outfit_model(CIR_CHECKPOINT, CIR_SHA, args.device), "embed_item", args.batch_size)
    rows = [{field: row[field] for field in ("productId", "colorId", "role", "gender", "categorySlug",
                                              "previousRole", "previousGender", "previousEligible")}
            | {"sourceUrl": selected.url, "inputKey": selected.key} for row, selected in entries]
    values = np.asarray(vectors, dtype=np.float32).reshape(-1, 128)
    if values.shape != (len(rows), 128) or not np.isfinite(values).all():
        raise ValueError("Invalid CIR vectors")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output.parent) as temp:
        stage = Path(temp) / "bundle"
        stage.mkdir()
        dump(stage / "variants.json", rows)
        np.save(stage / "vectors.npy", values, allow_pickle=False)
        dump(stage / "manifest.json", {
            "formatVersion": 1, "model": "outfit-transformer-cir", "metric": "squared_l2",
            "checkpointSha256": CIR_SHA, "catalogSha256": hashlib.sha256(snapshot).hexdigest(),
            "variants": len(rows), "products": len({row["productId"] for row in rows}),
            "files": {name: hashlib.sha256((stage / name).read_bytes()).hexdigest()
                      for name in ("variants.json", "vectors.npy")},
        })
        dump(stage / "coverage.json", {"computedEmbeddings": encoded, "reusedEmbeddings": len(rows) - encoded})
        stage.rename(args.output)
    print(f"CIR: {encoded} encoded, {len(rows) - encoded} reused", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--index", type=Path, action="append", default=[])
    parser.add_argument("--cache", type=Path, action="append", default=[])
    parser.add_argument("--device", default="cuda")
    parser.add_argument("--batch-size", type=int, default=12)
    options = parser.parse_args()
    if options.output.exists() or options.batch_size < 1:
        parser.error("Provide a new output directory and a positive batch size")
    build(options)
