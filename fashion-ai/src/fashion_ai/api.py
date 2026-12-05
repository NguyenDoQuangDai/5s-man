"""Internal HTTP entry point. Run with uvicorn fashion_ai.api:app --app-dir src."""
from contextlib import asynccontextmanager
from copy import copy
import logging
import os
from pathlib import Path
import threading

from fastapi import FastAPI, File, UploadFile
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .image_search_service import ImageSearchService, InvalidImage, MAX_BYTES

from .indexing import load_index
from .io import load
from .releases import ReleaseSelection

log = logging.getLogger(__name__)


def create_app(factory=None, root=None):
    root = root or Path(__file__).resolve().parents[2]

    @asynccontextmanager
    async def lifespan(app):
        app.state.search = await run_in_threadpool(factory or (lambda: ImageSearchService(
            root, os.getenv("MODA_INDEX_DIR"), os.getenv("MODA_DEVICE", "cpu"))))
        if factory is None:
            baseline = app.state.search

            def load_release(directory, version):
                service = copy(baseline)
                config = load(root / "configs/models/moda.json")
                service.vectors, service.records, manifest = load_index(root, directory, config)
                for key in ("model_weights_sha256", "preprocess", "image_loading", "precision"):
                    if manifest.get(key, "fp32" if key == "precision" else None) != config[key]:
                        raise ValueError("Incompatible MODA serving release")
                service.indexed_product_count = len({row["product_id"] for row in service.records})
                service.catalog_snapshot_sha256 = manifest.get("catalog_snapshot_sha256")
                service.index_version = version
                return service

            app.state.releases = ReleaseSelection(root, "index", baseline, lambda service: service.index_version, load_release)
        yield
        app.state.search = None

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None)
    gate = threading.Lock()

    def current():
        releases = getattr(app.state, "releases", None)
        return releases.current() if releases else getattr(app.state, "search", None)

    @app.post("/internal/releases/{release}")
    def prepare(release: str):
        service = app.state.releases.prepare(release)
        return {"ready": True, "indexVersion": service.index_version}

    @app.get("/health/ready")
    def ready(productId: str = None):
        service = current()
        coverage = {}
        if service is not None and productId:
            coverage["productImages"] = sum(row["product_id"] == productId for row in service.records)
        return {**coverage, "ready": service is not None,
                "indexVersion": getattr(service, 'index_version', None),
                "indexedProductCount": getattr(service, 'indexed_product_count', None),
                "catalogSnapshotSha256": getattr(service, 'catalog_snapshot_sha256', None)}

    @app.post("/v1/search/image")
    async def search(image: UploadFile = File(...)):
        if not gate.acquire(blocking=False):
            await image.close()
            return JSONResponse(status_code=503, content={"code": "AI_BUSY", "message": "MODA đang bận."})
        try:
            data = await image.read(MAX_BYTES + 1)
            if len(data) > MAX_BYTES:
                return JSONResponse(status_code=413, content={"code": "IMAGE_TOO_LARGE", "message": "Ảnh vượt quá 5 MB."})
            return await run_in_threadpool(lambda: current().search(data, image.content_type))
        except InvalidImage as error:
            return JSONResponse(status_code=400, content={"code": "INVALID_IMAGE", "message": str(error)})
        except Exception:
            log.exception("MODA inference failed")
            return JSONResponse(status_code=503, content={"code": "AI_UNAVAILABLE", "message": "MODA chưa sẵn sàng."})
        finally:
            await image.close()
            gate.release()

    return app


app = create_app()
