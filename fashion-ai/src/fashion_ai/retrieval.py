"""Cosine + max image per product; original row order breaks exact ties."""
import numpy as np


def validate_vectors(values, count, dimension=None):
    if values.ndim != 2 or values.shape[0] != count or not values.shape[1]:
        raise ValueError(f"Invalid vector shape: {values.shape}")
    if dimension is not None and values.shape[1] != dimension:
        raise ValueError("Query/index dimension mismatch")
    if values.dtype != np.float32 or not np.isfinite(values).all():
        raise ValueError("Vectors must be finite float32")
    if not np.allclose(np.linalg.norm(values, axis=1), 1.0, atol=1e-5, rtol=0):
        raise ValueError("Vectors must have unit L2 norm")


def rank_products(query, vectors, records, top_k=5):
    if top_k <= 0:
        raise ValueError("top_k must be positive")
    validate_vectors(vectors, len(records))
    validate_vectors(np.asarray(query)[None, :], 1, vectors.shape[1])
    scores = np.clip(vectors @ query, -1.0, 1.0)
    winners = {}
    for index, (record, score) in enumerate(zip(records, scores)):
        pid = record["product_id"]
        if pid not in winners or score > winners[pid][1]:
            winners[pid] = (index, float(score))
    ordered = sorted(winners.values(), key=lambda value: (-value[1], value[0]))[:top_k]
    return [{**records[index], "rank": rank, "image_index": index, "similarity": score}
            for rank, (index, score) in enumerate(ordered, start=1)]
