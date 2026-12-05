"""Serving adapter only: frozen MODA inference and the existing max-image ranking."""
import hashlib
from io import BytesIO
from pathlib import Path
import tempfile
import warnings

from PIL import Image, UnidentifiedImageError

from .indexing import load_index
from .io import load, sha256
from .models.moda import ModaAdapter
from .retrieval import rank_products

MAX_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 25_000_000
FORMATS = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
PRODUCT_GALLERY_COLOR = "__product_gallery__"


class InvalidImage(ValueError):
    pass


def validate_image(data, content_type):
    if not data or len(data) > MAX_BYTES:
        raise InvalidImage("Ảnh phải có dung lượng từ 1 byte đến 5 MB.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(data)) as image:
                if image.format not in FORMATS or FORMATS[image.format] != content_type:
                    raise InvalidImage("Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP đúng định dạng.")
                if image.width * image.height > MAX_PIXELS or getattr(image, "n_frames", 1) != 1:
                    raise InvalidImage("Chọn ảnh tĩnh không vượt quá 25 megapixel.")
                image.verify()
            with Image.open(BytesIO(data)) as image:
                image.load()
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError,
            Image.DecompressionBombWarning) as error:
        raise InvalidImage("Không thể đọc ảnh. Vui lòng chọn ảnh khác.") from error


def ranked_response(query, vectors, records, index_version):
    count = len({record["product_id"] for record in records})
    results = rank_products(query, vectors, records, top_k=max(1, count))
    return {
        "model": "moda", "indexVersion": index_version, "indexedProductCount": count,
        "items": [{
            "product_id": result["product_id"], "similarity": result["similarity"],
            "rank": result["rank"], "matchedImage": {
                "imageKey": hashlib.sha256(
                    f"{index_version}:{result['image_index']}".encode()).hexdigest(),
                "sourceUrl": result["image_url"],
                "color_id": None if result.get("color_id") == PRODUCT_GALLERY_COLOR else result.get("color_id"),
            },
        } for result in results],
    }


class ImageSearchService:
    def __init__(self, root, index_dir=None, device="cpu"):
        root = Path(root).resolve()
        config = load(root / "configs/models/moda.json")
        directory = Path(index_dir) if index_dir else root / config["index_dir"]
        self.vectors, self.records, manifest = load_index(root, directory, config)
        # Legacy bundles omit precision. The frozen legacy encoder is explicitly fp32.
        checked = dict(manifest)
        checked.setdefault("precision", "fp32")
        self.adapter = ModaAdapter(config, device, checked)
        self.index_version = sha256(directory / "manifest.json")
        self.indexed_product_count = len({r['product_id'] for r in self.records})
        self.catalog_snapshot_sha256 = manifest.get('catalog_snapshot_sha256')

    def search(self, data, content_type):
        validate_image(data, content_type)
        # Windows requires closing the temporary handle before Pillow opens it.
        with tempfile.TemporaryDirectory(prefix="moda-query-") as directory:
            path = Path(directory) / "query"
            path.write_bytes(data)
            query = self.adapter.encode_images([path], batch_size=1)[0]
        return ranked_response(query, self.vectors, self.records, self.index_version)
