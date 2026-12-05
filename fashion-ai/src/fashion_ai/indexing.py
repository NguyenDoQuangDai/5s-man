"""Read legacy bundles without rewriting them; publish new bundles by model."""
from pathlib import Path

import numpy as np
from PIL import Image

from .io import load, sha256, resolve
from .retrieval import validate_vectors


def load_index(root, directory, config, image_directory=None):
    directory = Path(directory)
    manifest = load(directory / "manifest.json")
    for field in ("model_id", "model_revision"):
        if manifest[field] != config[field]:
            raise ValueError(f"Index/adapter mismatch: {field}")
    for name in ("embeddings.npy", "metadata.json"):
        if sha256(directory / name) != manifest["artifact_sha256"][name]:
            raise ValueError(f"Corrupt index artifact: {name}")
    vectors = np.load(directory / "embeddings.npy", allow_pickle=False)
    records = load(directory / "metadata.json")
    validate_vectors(vectors, len(records))
    if manifest["shape"] != list(vectors.shape) or not manifest["l2_normalized"]:
        raise ValueError("Invalid index shape/normalization declaration")
    identities, paths = set(), set()
    for record in records:
        for key in ("product_id", "color_id", "image_url", "relative_path", "filename"):
            if not isinstance(record.get(key), str) or not record[key].strip():
                raise ValueError(f"Invalid metadata field: {key}")
        identity = tuple(record[key] for key in ("product_id", "color_id", "image_url"))
        declared_path = resolve(root, record["relative_path"])
        path = Path(image_directory) / record["filename"] if image_directory else declared_path
        if identity in identities or path in paths or declared_path.name != record["filename"] or path.name != record["filename"]:
            raise ValueError("Duplicate or inconsistent row mapping")
        identities.add(identity)
        paths.add(path)
        if sha256(path) != manifest["image_sha256"][record["relative_path"]]:
            raise ValueError(f"Changed gallery image: {path}")
        with Image.open(path) as image:
            image.verify()
    if len({r["product_id"] for r in records}) != manifest["product_count"]:
        raise ValueError("Product count mismatch")
    return vectors, records, manifest
