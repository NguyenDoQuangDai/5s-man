"""Derive a signed MODA product matrix from validated existing vectors; no encoder."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys
import tempfile
from urllib.request import urlopen

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from fashion_ai.indexing import load_index
from fashion_ai.io import load, save, sha256
from fashion_ai.retrieval import validate_vectors


def product_matrix(vectors, records, previous=None, unchanged=()):
    validate_vectors(vectors, len(records))
    ids = sorted({r["product_id"] for r in records})
    if any(not isinstance(pid, str) or not pid.strip() for pid in ids):
        raise ValueError("Nonempty product IDs required")
    if not ids:
        return ids, np.empty((0, 0), dtype=np.float32)
    # Same float32 dot/clip as retrieval.rank_products. Preserve negative cosine.
    positions = {pid: i for i, pid in enumerate(ids)}
    codes = np.array([positions[row["product_id"]] for row in records])
    matrix = np.full((len(ids), len(ids)), -np.inf, dtype=np.float32)
    if previous is not None and unchanged:
        old_positions = {pid: i for i, pid in enumerate(previous["productIds"])}
        retained = sorted(set(unchanged).intersection(old_positions, positions))
        if retained:
            old = [old_positions[pid] for pid in retained]
            new = [positions[pid] for pid in retained]
            matrix[np.ix_(new, new)] = np.asarray(previous["scores"], dtype=np.float32)[np.ix_(old, old)]
        changed = np.flatnonzero(~np.isin(codes, [positions[pid] for pid in retained]))
    else:
        changed = np.arange(len(records))
    for start in range(0, len(changed), 256):
        selected = changed[start:start + 256]
        for other in range(0,len(records),256):
            scores = np.clip(vectors[selected] @ vectors[other:other + 256].T, -1.0, 1.0)
            np.maximum.at(matrix, (codes[selected, None], codes[None, other:other + 256]), scores)
            np.maximum.at(matrix, (codes[None, other:other + 256], codes[selected, None]), scores)
    if not np.isfinite(matrix).all() or not np.allclose(matrix, matrix.T, atol=1e-6):
        raise ValueError("Invalid product matrix")
    if not np.allclose(np.diag(matrix), 1, atol=1e-5):
        raise ValueError("Invalid diagonal")
    return ids, matrix


def image_hashes(index):
    from collections import defaultdict

    hashes = load(index / "manifest.json")["image_sha256"]
    by_product = defaultdict(set)
    for row in load(index / "metadata.json"):
        by_product[row["product_id"]].add(hashes[row["relative_path"]])
    return by_product


def build(index, output, products, old_index=None, old_matrix=None):
    output = Path(output).resolve()
    allowed = (ROOT / "artifacts/recommendations").resolve()
    if not output.is_relative_to(allowed) or output == allowed or output.exists():
        raise ValueError("Choose a NEW directory under artifacts/recommendations")
    config = load(ROOT / "configs/models/moda.json")
    vectors, records, manifest = load_index(ROOT, index, config)
    for field in ("model_weights_sha256", "preprocess", "image_loading", "precision"):
        default = "fp32" if field == "precision" else None
        if manifest.get(field, default) != config[field]:
            raise ValueError(f"Source index does not match frozen MODA: {field}")
    previous = None
    unchanged = set()
    if old_index is not None and old_matrix is not None and (old_matrix / "manifest.json").is_file():
        prior = load(old_matrix / "manifest.json")
        matrix_file = old_matrix / "matrix.json"
        if prior["indexVersion"] == sha256(old_index / "manifest.json") and prior["matrixSha256"] == sha256(matrix_file):
            previous = load(matrix_file)
            old_hashes = image_hashes(old_index)
            unchanged = {pid for pid, hashes in image_hashes(index).items() if hashes == old_hashes.get(pid)}
    ids, matrix = product_matrix(vectors, records, previous, unchanged)
    live = {p["id"] for p in products}
    coverage = {"catalogProducts": len(live), "indexedProducts": len(ids),
                "productsWithoutEmbedding": sorted(live - set(ids)),
                "indexedProductsMissingFromCatalog": sorted(set(ids) - live)}
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".similarity-", dir=output.parent) as temp:
        stage = Path(temp) / "bundle"
        stage.mkdir()
        save(stage / "matrix.json", {"productIds": ids, "scores": matrix.tolist()})
        save(stage / "manifest.json", {"formatVersion": 1, "modelId": config["model_id"],
             "modelRevision": config["model_revision"], "indexVersion": sha256(Path(index) / "manifest.json"),
             "createdAt": datetime.now(timezone.utc).isoformat(),
             "similarity": "signed_cosine_max_image_pairs", "scoreRange": [-1, 1],
             "matrixSha256": sha256(stage / "matrix.json"), "productCount": len(ids),
             "imageCount": len(records), "coverage": coverage,
             "sourceHashes": {name: sha256(Path(index) / name) for name in ("manifest.json", "metadata.json", "embeddings.npy")},
             "encoderCalls": 0})
        os.rename(stage, output)
    return coverage


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--index", type=Path, default=ROOT / load(ROOT / "configs/serving.json")["indexDirectory"])
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--catalog-url", default="http://127.0.0.1:8080/api/products/ai-catalog")
    args = parser.parse_args()
    with urlopen(args.catalog_url, timeout=30) as response:
        products = json.load(response)
    print(json.dumps(build(args.index, args.output, products), indent=2))
