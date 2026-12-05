"""Load the pinned FashionCLIP OutfitTransformer checkpoints from local assets."""

import hashlib
from pathlib import Path
import sys
from unittest.mock import patch

STUDY = Path(__file__).resolve().parents[2] / "models/outfit-transformer"
CIR_CHECKPOINT = "complementary_clip_best.pth"
CIR_SHA = "1a41ef5eba2ce0e6fda0469941b139e21c7d092c8bc14a43d3c2bf238cd0a886"


def load_outfit_model(checkpoint, expected_sha, device):
    import torch
    from transformers import CLIPConfig, CLIPTextModelWithProjection, CLIPVisionModelWithProjection

    path = STUDY / "checkpoints" / checkpoint
    with path.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != expected_sha:
            raise ValueError("Unexpected OutfitTransformer checkpoint hash")
    config_dir = STUDY / "fashion-clip-config"
    config = CLIPConfig.from_pretrained(config_dir, local_files_only=True)
    for directory in (STUDY / "deps", STUDY / "upstream"):
        if str(directory) not in sys.path:
            sys.path.insert(0, str(directory))
    from src.models.outfit_clip_transformer import OutfitCLIPTransformer, OutfitCLIPTransformerConfig

    state = torch.load(path, map_location="cpu", weights_only=True)
    with (
        patch.object(CLIPVisionModelWithProjection, "from_pretrained",
                     classmethod(lambda cls, *_a, **_kw: cls(config.vision_config))),
        patch.object(CLIPTextModelWithProjection, "from_pretrained",
                     classmethod(lambda cls, *_a, **_kw: cls(config.text_config))),
    ):
        model = OutfitCLIPTransformer(OutfitCLIPTransformerConfig(
            **(state["config"] | {"item_enc_clip_model_name": str(config_dir)})))
    model.load_state_dict({k.removeprefix("module."): v for k, v in state["model"].items()}, strict=True)
    return model.eval().to(device)
