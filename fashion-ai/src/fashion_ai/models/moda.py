"""Pinned MODA image inference. Cached weights only; identical legacy transforms."""
from pathlib import Path
import json

import numpy as np
from PIL import Image, ImageOps
import torch
import torch.nn.functional as F

from ..io import sha256, versions
from ..retrieval import validate_vectors


class ModaAdapter:
    def __init__(self, config, device, index_manifest=None):
        import open_clip
        from huggingface_hub import snapshot_download
        if device == "cuda" and not torch.cuda.is_available():
            raise RuntimeError("CUDA unavailable; no automatic CPU fallback")
        self.config, self.device = config, device
        self.snapshot = Path(snapshot_download(
            repo_id=config["model_id"], revision=config["model_revision"], local_files_only=True,
            allow_patterns=["open_clip_config.json", "open_clip_model.safetensors"]))
        weights_hash = sha256(self.snapshot / "open_clip_model.safetensors")
        if weights_hash != config["model_weights_sha256"]:
            raise ValueError("Cached model weights mismatch")
        self.model, _, self.preprocess = open_clip.create_model_and_transforms(
            f"local-dir:{self.snapshot}", device=device, precision=config["precision"])
        self.model.eval()
        if str(self.preprocess) != config["preprocess"] or config["image_loading"] != "EXIF transpose, then RGB":
            raise ValueError("Preprocessing does not match frozen MODA configuration")
        if index_manifest:
            for field in ("model_id", "model_revision", "model_weights_sha256", "preprocess", "image_loading", "precision"):
                if index_manifest[field] != config[field]:
                    raise ValueError(f"Adapter/index mismatch: {field}")

    def encode_images(self, paths, batch_size=1):
        if batch_size <= 0 or not paths:
            raise ValueError("Nonempty images and positive batch size required")
        chunks = []
        with torch.inference_mode():
            for start in range(0, len(paths), batch_size):
                tensors = []
                for path in paths[start:start + batch_size]:
                    with Image.open(path) as image:
                        tensors.append(self.preprocess(ImageOps.exif_transpose(image).convert("RGB")))
                batch = torch.stack(tensors).to(self.device)
                features = self.model.encode_image(batch).float()
                if not torch.isfinite(features).all() or (features.norm(dim=-1) < 1e-12).any():
                    raise ValueError("Invalid raw image features")
                chunks.append(F.normalize(features, p=2, dim=-1).cpu().numpy())
        result = np.concatenate(chunks, axis=0)
        validate_vectors(result, len(paths))
        return result

    def provenance(self):
        return {key: self.config[key] for key in (
            "model_id", "model_revision", "model_weights_sha256", "precision", "preprocess", "image_loading")} | {
                "adapter": "moda", "device": self.device,
                "model_config": json.loads((self.snapshot / "open_clip_config.json").read_text(encoding="utf-8")),
                "versions": versions()}
