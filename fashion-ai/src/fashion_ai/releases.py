"""Prepare checked immutable serving data and follow the committed Admin selection."""
import os
from pathlib import Path
import re
import threading

from fastapi import HTTPException

from .io import load, sha256


class ReleaseSelection:
    def __init__(self, root, component, baseline, version, loader):
        self.root = Path(root)
        self.component = component
        self.baseline = baseline
        self.version = version
        self.loader = loader
        self.loaded = {version(baseline): baseline}
        self.lock = threading.Lock()
        self.pointer = self.root / "configs/admin-serving.json"
        self.selection = None
        self.stamp = None

    def prepare(self, release):
        if not re.fullmatch(r"admin-[a-f0-9-]{36}", release):
            raise HTTPException(400, "Invalid AI release")
        try:
            candidate = load(self.root / "artifacts/releases" / release / "manifest.json")
            if candidate["releaseId"] != release:
                raise ValueError("AI release identity mismatch")
            return self.select(candidate)
        except (OSError, ValueError, KeyError) as error:
            raise HTTPException(503, "Cannot prepare AI release") from error

    def current(self):
        # A Windows atomic replacement may retain the same timestamp. Include the file identity.
        with self.lock:
            try:
                stat = self.pointer.stat()
            except FileNotFoundError:
                self.selection = None
                self.stamp = None
                return self.baseline
            stamp = (stat.st_ino, stat.st_mtime_ns, stat.st_size)
            if stamp != self.stamp:
                self.selection = load(self.pointer)
                self.stamp = stamp
            selected = self.selection
        return self.select(selected)

    def select(self, selected):
        index_version = selected.get(self.component + "Version")
        if not index_version:
            return self.baseline
        with self.lock:
            if index_version not in self.loaded:
                base = (self.root / "artifacts").resolve()
                directory = (self.root / selected[self.component + "Directory"]).resolve()
                if not directory.is_relative_to(base) or sha256(directory / "manifest.json") != index_version:
                    raise ValueError("Invalid AI index path or checksum")
                loaded = self.loader(directory, index_version)
                if self.version(loaded) != index_version:
                    raise ValueError("Loaded AI index version mismatch")
                self.loaded[index_version] = loaded
                # Keep the baseline and the two most recently loaded versions.
                if len(self.loaded) > 3:
                    del self.loaded[next(key for key in self.loaded if key != self.version(self.baseline))]
            return self.loaded[index_version]


def cir_calibration(root, version):
    versioned = Path(root) / "configs/cir-calibrations" / (version + ".json")
    return versioned if versioned.is_file() else os.getenv("CIR_CALIBRATION_FILE")
