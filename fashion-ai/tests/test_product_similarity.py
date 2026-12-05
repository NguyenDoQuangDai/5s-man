import importlib.util
from pathlib import Path
import unittest
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("builder", ROOT / "tools/build_product_similarity.py")
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)
from fashion_ai.retrieval import rank_products


class ProductSimilarityTests(unittest.TestCase):
    def test_block_boundary_matches_full_signed_reduction(self):
        rng=np.random.default_rng(12);v=rng.normal(size=(275,16)).astype(np.float32);v/=np.linalg.norm(v,axis=1,keepdims=True)
        records=[{'product_id':str(i%31)} for i in range(len(v))]
        ids,actual=builder.product_matrix(v,records);full=np.clip(v@v.T,-1,1)
        expected=np.array([[full[np.ix_([i for i,r in enumerate(records) if r['product_id']==a],[i for i,r in enumerate(records) if r['product_id']==b])].max() for b in ids] for a in ids])
        np.testing.assert_allclose(actual,expected,atol=1e-6)
    def test_signed_max_matches_every_source_image_search(self):
        vectors = np.array([[1, 0], [.6, .8], [-1, 0], [0, -1]], dtype=np.float32)
        records = [{"product_id": pid} for pid in ("A", "A", "B", "C")]
        ids, matrix = builder.product_matrix(vectors, records)
        for i, source in enumerate(ids):
            expected = {pid: -1.0 for pid in ids}
            for q, record in zip(vectors, records):
                if record["product_id"] == source:
                    for result in rank_products(q, vectors, records, top_k=len(ids)):
                        expected[result["product_id"]] = max(expected[result["product_id"]], result["similarity"])
            np.testing.assert_allclose(matrix[i], [expected[pid] for pid in ids], atol=1e-6)
        self.assertLess(matrix[0, 1], 0)
        np.testing.assert_allclose(matrix, matrix.T)

    def test_invalid_vectors_are_rejected(self):
        for vectors in (np.array([[2, 0]], dtype=np.float32), np.array([[np.nan, 0]], dtype=np.float32)):
            with self.assertRaises(ValueError):
                builder.product_matrix(vectors, [{"product_id": "a"}])

    def test_output_must_be_new_and_outside_protected_indexes(self):
        with self.assertRaises(ValueError):
            builder.build(ROOT / "data/embeddings", ROOT / "data/embeddings", [])


if __name__ == "__main__":
    unittest.main()
