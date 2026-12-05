import csv
import hashlib
import importlib.metadata
import json
from pathlib import Path


def load(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def save(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as handle:
        json.dump(value, handle, ensure_ascii=False, indent=2, allow_nan=False)


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def resolve(root, relative):
    """All persisted asset paths are relative to the configured project root."""
    relative = Path(relative)
    path = (Path(root) / relative).resolve()
    if relative.is_absolute() or not path.is_relative_to(Path(root).resolve()):
        raise ValueError(f"Path escapes project root: {relative}")
    return path


def versions():
    return dict(sorted((d.metadata["Name"].lower(), d.version)
                       for d in importlib.metadata.distributions()))


def write_csv(path, rows, columns):
    with Path(path).open("x", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow({key: json.dumps(value, ensure_ascii=False)
                             if isinstance(value, (dict, list)) else value
                             for key, value in row.items() if key in columns})


def seal(directory):
    directory = Path(directory)
    checksums = {p.relative_to(directory).as_posix(): sha256(p)
                 for p in sorted(directory.rglob("*")) if p.is_file()
                 and p.name not in ("checksums.json", "SEAL.sha256")}
    save(directory / "checksums.json", checksums)
    (directory / "SEAL.sha256").write_text(sha256(directory / "checksums.json") + "\n", encoding="ascii")


def verify_seal(directory):
    directory = Path(directory)
    expected = (directory / "SEAL.sha256").read_text(encoding="ascii").strip()
    if sha256(directory / "checksums.json") != expected:
        raise ValueError(f"Changed checksum manifest: {directory}")
    checksums = load(directory / "checksums.json")
    actual = {p.relative_to(directory).as_posix() for p in directory.rglob("*")
              if p.is_file() and p.name not in ("checksums.json", "SEAL.sha256")}
    if actual != set(checksums):
        raise ValueError(f"Added/missing sealed files: {directory}")
    for relative, digest in checksums.items():
        if sha256(resolve(directory, relative)) != digest:
            raise ValueError(f"Changed sealed file: {relative}")
    return expected
