"""Adapters are loaded lazily; shared evaluation does not require a model package."""
from typing import Protocol
from pathlib import Path
import numpy as np


class ModelAdapter(Protocol):
    def encode_images(self, paths: list[Path], batch_size: int = 1) -> np.ndarray: ...
    def provenance(self) -> dict: ...


def create_adapter(config, device, index_manifest=None):
    if config["adapter"] == "moda":
        from .moda import ModaAdapter
        return ModaAdapter(config, device, index_manifest)
    raise ValueError(f"Adapter not implemented: {config['adapter']}")
