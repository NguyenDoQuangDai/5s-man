"""Independent loopback service for image-based complementary item retrieval."""

from contextlib import asynccontextmanager
from copy import copy
from dataclasses import dataclass
import hashlib
from io import BytesIO
import json
import logging
import math
import os
from pathlib import Path
import threading
from typing import Literal

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse
import numpy as np
from PIL import Image, ImageOps
from starlette.concurrency import run_in_threadpool

from .image_search_service import InvalidImage, MAX_BYTES, validate_image
from .outfit_model import CIR_CHECKPOINT, CIR_SHA, load_outfit_model

from .releases import ReleaseSelection, cir_calibration

MODEL = "outfit-transformer-cir"
UPPER = {"TOP", "OUTERWEAR"}
ROLES = UPPER | {"BOTTOM"}
GENDERS = {"MALE": "men", "FEMALE": "women", "UNISEX": "unisex"}
TYPES = {"TOP": "top", "OUTERWEAR": "jacket", "PANTS": "trousers", "SKIRT": "skirt"}
SourceType = Literal["TOP", "OUTERWEAR", "PANTS", "SKIRT"]
Gender = Literal["MALE", "FEMALE", "UNISEX"]
log = logging.getLogger(__name__)


@dataclass(frozen=True)
class CirIndex:
    version: str
    rows: list
    vectors: np.ndarray
    products: int

    @classmethod
    def load(cls, directory):
        raw = (directory / "manifest.json").read_bytes()
        manifest = json.loads(raw)
        if (manifest["formatVersion"], manifest["model"], manifest["metric"], manifest["checkpointSha256"]) != (
                1, MODEL, "squared_l2", CIR_SHA):
            raise ValueError("Unexpected CIR index format")
        files = {name: (directory / name).read_bytes() for name in ("vectors.npy", "variants.json")}
        if any(hashlib.sha256(data).hexdigest() != manifest["files"].get(name) for name, data in files.items()):
            raise ValueError("CIR index checksum mismatch")
        rows = json.loads(files["variants.json"])
        vectors = np.load(BytesIO(files["vectors.npy"]), allow_pickle=False)
        identities = {(row["productId"], row["colorId"]) for row in rows}
        products = len({product_id for product_id, _ in identities})
        if (len(identities) != len(rows) or len(rows) != manifest["variants"]
                or products != manifest["products"] or vectors.dtype != np.float32
                or vectors.shape != (len(rows), 128) or not np.isfinite(vectors).all()
                or any(not all(row.get(field) for field in ("productId", "colorId", "sourceUrl"))
                       or not {"categorySlug", "previousRole", "previousGender", "previousEligible"} <= row.keys()
                       or type(row["previousEligible"]) is not bool
                       or row["role"] not in ROLES or row["gender"] not in GENDERS for row in rows)):
            raise ValueError("Invalid CIR index rows or vectors")
        return cls(hashlib.sha256(raw).hexdigest(), rows, vectors, products)


def direction(source_type):
    return "upperToBottom" if source_type in UPPER else "bottomToUpper"


def rank_variants(index, query, source_type, gender, cutoff):
    target_roles = {"BOTTOM"} if direction(source_type) == "upperToBottom" else UPPER
    eligible = np.array([i for i, row in enumerate(index.rows)
                         if row["role"] in target_roles and (gender is None or row["gender"] == gender)], dtype=np.intp)
    diff = index.vectors[eligible] - query
    distances = np.einsum("ij,ij->i", diff, diff)
    ordered = sorted(zip(eligible, distances), key=lambda pair: (
        pair[1], index.rows[pair[0]]["productId"], index.rows[pair[0]]["colorId"]))
    results = []
    for idx, distance in ordered:
        if cutoff is not None and distance > cutoff:
            break
        row = index.rows[idx]
        results.append({
            "productId": row["productId"], "role": row["role"], "gender": row["gender"],
            "categorySlug": row["categorySlug"], "previousRole": row["previousRole"],
            "previousGender": row["previousGender"], "previousEligible": row["previousEligible"],
            "distance": float(distance), "rank": len(results) + 1,
            "matchedImage": {"imageKey": f"cir:{index.version}:{idx}", "sourceUrl": row["sourceUrl"],
                             "color_id": row["colorId"]},
        })
    return results


def load_cutoffs(path, version):
    if path is None:
        return None
    calibration = json.loads(Path(path).read_text(encoding="utf-8"))
    values = {name: float(calibration["maxSquaredDistance"][name])
              for name in ("upperToBottom", "bottomToUpper")}
    if calibration["indexVersion"] != version or any(not math.isfinite(value) or value < 0 for value in values.values()):
        raise ValueError("Invalid calibration for this CIR index")
    return values


class OutfitCir:
    def __init__(self, directory, device, calibration=None, allow_preview=False):
        import torch

        self.index = CirIndex.load(directory)
        self.cutoffs = load_cutoffs(calibration, self.index.version)
        if self.cutoffs is None and not allow_preview:
            raise ValueError("CIR requires calibrated thresholds or an explicit local preview")
        torch.set_num_threads(4)
        self.model = load_outfit_model(CIR_CHECKPOINT, CIR_SHA, device)

    def search(self, data, mime, source_type, gender):
        import torch
        from src.data.datatypes import FashionComplementaryQuery, FashionItem

        validate_image(data, mime)
        with Image.open(BytesIO(data)) as photo:
            image = ImageOps.exif_transpose(photo).convert("RGB")
        category = source_type if source_type in UPPER else "BOTTOM"
        item = FashionItem(item_id=0, category=category, image=image,
                           description=TYPES[source_type])
        with torch.inference_mode():
            query = self.model.embed_query([FashionComplementaryQuery(outfit=[item], category="Unknown")]).cpu().numpy()[0]
        if query.shape != (128,) or not np.isfinite(query).all():
            raise ValueError("Invalid CIR query vector")
        cutoff = None if self.cutoffs is None else self.cutoffs[direction(source_type)]
        return {"model": MODEL, "indexVersion": self.index.version, "indexedProductCount": self.index.products,
                "cutoff": cutoff, "items": rank_variants(self.index, query, source_type, gender, None)}


def create_app(factory=None, root=None):
    root = root or Path(__file__).resolve().parents[2]

    @asynccontextmanager
    async def lifespan(app):
        app.state.cir = await run_in_threadpool(factory or (lambda: OutfitCir(
            Path(os.getenv("CIR_INDEX_DIR", str(root / "artifacts/outfit-cir/catalog-1682"))),
            os.getenv("CIR_DEVICE", "cpu"), os.getenv("CIR_CALIBRATION_FILE"),
            os.getenv("CIR_UNCALIBRATED_LOCAL_PREVIEW") == "1")))
        if factory is None:
            baseline = app.state.cir

            def load_release(directory, version):
                cir = copy(baseline)
                cir.index = CirIndex.load(directory)
                cir.cutoffs = load_cutoffs(cir_calibration(root, version), version)
                if cir.cutoffs is None and os.getenv("CIR_UNCALIBRATED_LOCAL_PREVIEW") != "1":
                    raise ValueError("CIR requires matching calibration")
                return cir

            app.state.releases = ReleaseSelection(root, "cir", baseline, lambda cir: cir.index.version, load_release)
        yield

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None)
    gate = threading.Lock()

    def current():
        releases = getattr(app.state, "releases", None)
        return releases.current() if releases else app.state.cir

    @app.post("/internal/releases/{release}")
    def prepare(release: str):
        cir = app.state.releases.prepare(release)
        return {"ready": True, "indexVersion": cir.index.version}

    @app.get("/health/ready")
    def ready(productId: str = None):
        cir = current()
        coverage = {"productVariants": sum(row["productId"] == productId for row in cir.index.rows)} if productId else {}
        return {"ready": True, "calibrated": cir.cutoffs is not None, "indexVersion": cir.index.version,
                "indexedProductCount": cir.index.products, "indexedVariantCount": len(cir.index.rows), **coverage}

    @app.post("/v1/search/image/outfit")
    async def search(image: UploadFile = File(...), sourceType: SourceType = Form(...), gender: Gender | None = Form(None)):
        if not gate.acquire(blocking=False):
            await image.close()
            return JSONResponse(status_code=503, content={"code": "AI_BUSY"})
        try:
            data = await image.read(MAX_BYTES + 1)
            if len(data) > MAX_BYTES:
                return JSONResponse(status_code=413, content={"code": "IMAGE_TOO_LARGE"})
            return await run_in_threadpool(lambda: current().search(data, image.content_type, sourceType, gender))
        except InvalidImage:
            return JSONResponse(status_code=400, content={"code": "INVALID_IMAGE"})
        except Exception:
            log.exception("CIR inference failed")
            return JSONResponse(status_code=503, content={"code": "AI_UNAVAILABLE"})
        finally:
            await image.close()
            gate.release()

    return app


app = create_app()
