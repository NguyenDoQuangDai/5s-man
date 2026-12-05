"""Reuse verified model inputs across immutable catalog releases."""
import os
from pathlib import Path
import tempfile

import numpy as np


class EmbeddingCache:
    def __init__(self, directory):
        self.directory = Path(directory) if directory is not None else None

    def read(self, key):
        if self.directory is not None:
            path = self.directory / (key + ".npy")
            if path.is_file():
                value = np.load(path, allow_pickle=False)
                if value.dtype != np.float32 or value.ndim != 1 or not np.isfinite(value).all():
                    raise ValueError(f"Invalid cached embedding: {key}")
                return value
        return None

    def write(self, key, value):
        if self.directory is None:
            return
        self.directory.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=self.directory) as temp:
            staged = Path(temp) / "vector.npy"
            np.save(staged, np.asarray(value, dtype=np.float32), allow_pickle=False)
            os.replace(staged, self.directory / (key + ".npy"))
