"""Serving tests independent of downloaded weights and existing benchmark fixtures."""
from io import BytesIO
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import numpy as np
from PIL import Image
from fastapi.testclient import TestClient
from fashion_ai.api import create_app
from fashion_ai.image_search_service import InvalidImage, validate_image, ranked_response, MAX_BYTES


def png():
    output = BytesIO()
    Image.new("RGB", (12, 12)).save(output, format="PNG")
    return output.getvalue()


class ImageSearchTests(unittest.TestCase):
    def test_winner_image_and_color_travel_together_and_return_all_products(self):
        vectors = np.array([[0, 1], [1, 0], [.6, .8]], dtype=np.float32)
        records = [{"product_id": "A", "color_id": "red", "image_url": "red.jpg"},
                   {"product_id": "A", "color_id": "blue", "image_url": "blue.jpg"},
                   {"product_id": "B", "color_id": "red", "image_url": "b.jpg"}]
        result = ranked_response(vectors[1], vectors, records, "index-v1")
        self.assertEqual(result["indexedProductCount"], 2)
        a, b = result["items"]
        self.assertEqual((a["product_id"], a["matchedImage"]["color_id"], a["matchedImage"]["sourceUrl"]), ("A", "blue", "blue.jpg"))
        self.assertAlmostEqual(a["similarity"], 1)
        self.assertEqual(b["rank"], 2)
        self.assertNotEqual(a["matchedImage"]["imageKey"], b["matchedImage"]["imageKey"])
        self.assertNotIn("relative_path", str(result))
        many = [{"product_id": str(i), "image_url": str(i)} for i in range(30)]
        self.assertEqual(len(ranked_response(vectors[1], np.tile(vectors[1], (30, 1)), many, "v")["items"]), 30)

    def test_tie_uses_first_gallery_image(self):
        v = np.array([[1, 0], [1, 0]], dtype=np.float32)
        records = [{"product_id": "A", "image_url": "first"}, {"product_id": "A", "image_url": "second"}]
        self.assertEqual(ranked_response(v[0], v, records, "v")["items"][0]["matchedImage"]["sourceUrl"], "first")

    def test_validation_rejects_corrupt_mislabeled_oversize_and_animated_files(self):
        validate_image(png(), "image/png")
        for data, mime in [(b"bad", "image/png"), (png(), "image/jpeg"), (b"x" * (MAX_BYTES + 1), "image/png")]:
            with self.assertRaises(InvalidImage): validate_image(data, mime)
        output = BytesIO()
        Image.new("RGB", (12, 12), "red").save(output, format="PNG", save_all=True,
            append_images=[Image.new("RGB", (12, 12), "blue")])
        with self.assertRaises(InvalidImage): validate_image(output.getvalue(), "image/png")

    def test_http_validation_error_and_no_extra_inference(self):
        class FakeService:
            calls = 0
            records = [{"product_id":"item"}, {"product_id":"item"}, {"product_id":"other"}]
            def search(self, data, mime):
                validate_image(data, mime)
                self.calls += 1
                return {"model": "moda", "items": []}
        service = FakeService()
        with TestClient(create_app(lambda: service)) as client:
            self.assertTrue(client.get("/health/ready").json()["ready"])
            self.assertEqual(client.get("/health/ready?productId=item").json()["productImages"], 2)
            self.assertEqual(client.post("/v1/search/image", files={"image": ("q.png", png(), "image/png")}).status_code, 200)
            self.assertEqual(client.post("/v1/search/image", files={"image": ("q.png", b"bad", "image/png")}).status_code, 400)
            self.assertEqual(service.calls, 1)


if __name__ == "__main__":
    unittest.main()
