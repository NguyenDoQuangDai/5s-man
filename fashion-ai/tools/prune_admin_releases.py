"""Called by the sole Admin writer under its database advisory lock, after confirmation."""
import json
from pathlib import Path
import re
import shutil


def prune(root):
    artifacts = (root / "artifacts").resolve(strict=True)
    configs = root / "configs"
    current = json.loads((configs / "admin-serving.json").read_text("utf-8"))
    previous = current["previousSelection"]
    baseline = json.loads((configs / "serving.json").read_text("utf-8"))
    if not previous.get("releaseId") and previous != baseline:
        raise ValueError("Unrecognized legacy rollback selection")
    keep = set()
    for selection in (current, previous, baseline):
        fields = ["indexDirectory"]
        if selection.get("releaseId"):
            fields += ["catalogFile", "similarityDirectory", "cpDirectory", "cirDirectory"]
            fields.append("releaseManifest")
            selection = dict(selection, releaseManifest="artifacts/releases/" + selection["releaseId"] + "/manifest.json")
            manifest = json.loads((root / selection["releaseManifest"]).read_text("utf-8"))
            for key in ("releaseId", "indexVersion", "similarityVersion", "cpVersion", "cirVersion",
                        "catalogSnapshotSha256", *fields[:-1]):
                if manifest[key] != selection[key]:
                    raise ValueError("Selection differs from immutable release manifest")
        for field in fields:
            path = (root / selection[field]).resolve(strict=True)
            if not path.is_relative_to(artifacts):
                raise ValueError("Unexpected release path")
            keep.update([path, *path.parents])
    obsolete = []
    for group in ("serving", "recommendations", "releases"):
        parent = artifacts / group
        if parent.resolve(strict=True) != parent:
            raise ValueError("Unexpected release storage location")
        for path in parent.iterdir():
            if re.fullmatch(r"admin-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", path.name):
                if path.resolve(strict=True) != path or not path.is_dir():
                    raise ValueError("Unexpected release directory")
                if path not in keep:
                    obsolete.append(path)
    for path in obsolete:
        shutil.rmtree(path)


if __name__ == "__main__":
    prune(Path(__file__).resolve().parents[1])
