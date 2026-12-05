"""Build versioned, offline CP rankings. Input is an exported catalog and local images."""

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import gzip
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
import unicodedata



AI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AI / "src"))

from fashion_ai.embedding_cache import EmbeddingCache
from fashion_ai.outfit_model import load_outfit_model
CHECKPOINT = "compatibillity_clip_best.pth"
CHECKPOINT_SHA = "fb33e811c223278856dd7b04ce53fe67ffbca12e5b896ca99c8aab47cd45a4dc"
UPPER = {"TOP", "OUTERWEAR"}
GENDERS = {"MALE", "FEMALE", "UNISEX"}
TYPES = {
    "SHIRT": "shirt", "TSHIRT": "t-shirt", "POLO": "polo shirt", "TANK": "tank top",
    "KNIT": "knit top", "THERMAL": "thermal top", "SWEATSHIRT": "sweatshirt",
    "JACKET": "jacket", "BOMBER": "jacket", "PUFFER": "puffer jacket", "BLAZER": "blazer",
    "SUN_PROTECTION": "sun protection jacket", "WINDBREAKER": "windbreaker",
    "TROUSERS": "trousers", "SHORTS": "shorts", "JEANS": "jeans", "SKIRT": "skirt",
}
COLORS = {
    "den": "black", "trang": "white", "ghi": "grey", "xam": "grey", "do": "red",
    "hong": "pink", "nau": "brown", "be": "beige", "kem": "cream", "navy": "navy",
    "xanh than": "navy", "tim than": "navy", "xanh reu": "olive",
    "xanh la": "green", "xanh duong": "blue", "vang": "yellow", "tim": "purple",
    "cam": "orange",
}


def plain(value):
    value = (value or "").lower().replace("đ", "d")
    return "".join(c for c in unicodedata.normalize("NFD", value) if not unicodedata.combining(c))


def resolve(product):
    """Review the broad outfit role independently of storefront category navigation."""
    role, kind = product.get("outfitRole"), product.get("type")
    slug = product.get("categorySlug") or ""
    title = plain(product.get("title")).strip()
    original_gender = product.get("genderCode")
    genders = {"nam": "MALE", "male": "MALE", "nu": "FEMALE", "female": "FEMALE", "unisex": "UNISEX"}
    gender = genders.get(plain(original_gender)) or genders.get(plain(product.get("gender")))
    gender_title = re.sub(r"\b(?:viet nam|nam tinh|nu tinh)\b", "", title)
    explicit_gender = re.match(r"^(?:ao|quan|chan vay|vay|dam)\s+.{0,38}?\b(nam|nu)\b", gender_title)
    if re.search(r"\bunisex\b", title):
        gender = "UNISEX"
    elif explicit_gender and not re.search(r"\b(?:nam nu|nu nam)\b", gender_title):
        gender = {"nam": "MALE", "nu": "FEMALE"}[explicit_gender[1]]

    if slug.startswith("quan-lot") or re.match(r"^(?:combo\s+\d+\s+)?(?:quan lot|quan sip|ao lot)\b", title):
        role, kind = "UNDERWEAR", "UNDERWEAR"
    elif slug.startswith("tat-") or re.match(r"^(?:tat|that lung|giay)\b", title):
        role, kind = "ACCESSORY", None
    elif role != "SET" and re.match(r"^(?:ao so mi|so mi)\b", title):
        role, kind = "TOP", "SHIRT"
    elif role != "SET" and re.match(r"^quan jeans?\b", title):
        role, kind = "BOTTOM", "JEANS"
    elif role is None:
        if slug.startswith(("bo-", "do-bo-")):
            role = "SET"
        elif slug.startswith(("ao-khoac-", "ao-phao-", "ao-chong-nang-")):
            role = "OUTERWEAR"
            kind = "PUFFER" if slug.startswith("ao-phao-") else "SUN_PROTECTION" if slug.startswith("ao-chong-nang-") else "JACKET"
        elif slug.startswith(("quan-", "chan-vay-")):
            role = "BOTTOM"
            kind = "SKIRT" if slug.startswith("chan-vay-") else "SHORTS" if "-short-" in slug else "TROUSERS"
        elif slug.startswith("ao-"):
            role = "TOP"
            kind = next((label for prefix, label in (
                ("ao-polo", "POLO"), ("ao-ba-lo-", "TANK"), ("ao-ni-", "SWEATSHIRT"),
                ("ao-giu-nhiet-", "THERMAL"), ("ao-len-", "KNIT"),
            ) if slug.startswith(prefix)), "TSHIRT")
        elif slug.startswith(("vay-", "dam-")):
            role = "ONE_PIECE"

    eligible = role in UPPER | {"BOTTOM"} and gender in GENDERS
    return {"role": role, "gender": gender, "eligible": eligible}, kind


def image_candidates(product, color, metadata, caches):
    from sync_serving_index import cache_name, gallery

    records = gallery([{"id": product["id"], "colors": [color]}], "http://127.0.0.1", "color-only")
    indexed = metadata.get((product["id"], color["colorId"]), {})
    for record in sorted(records, key=lambda r: "/69x0/" in r["image_url"]):
        for path in (*indexed.get(record["image_url"], []),
                     *(cache / cache_name(record) for cache in caches)):
            if path.is_file():
                yield path, record["image_url"]


@dataclass(frozen=True)
class VariantInput:
    path: Path
    description: str
    url: str
    role: str
    key: str

    def item(self, item_id):
        from PIL import Image, ImageOps
        from src.data.datatypes import FashionItem

        with Image.open(self.path) as source:
            image = ImageOps.exif_transpose(source).convert("RGB")
        return FashionItem(item_id=item_id, category=self.role, image=image, description=self.description)


def variant_input(product, color, kind, taxonomy, metadata, caches):
    from PIL import Image

    for path, url in image_candidates(product, color, metadata, caches):
        try:
            with Image.open(path) as source:
                if min(source.size) < 150:
                    continue
            with path.open("rb") as source:
                digest = hashlib.file_digest(source, "sha256").hexdigest()
        except OSError:
            continue
        color_name = plain(color.get("colorName")).removeprefix("mau sac:").strip()
        color_word = next((COLORS[k] for k in sorted(COLORS, key=len, reverse=True)
                           if color_name == k or color_name.startswith(k + " ")), "")
        parts = (taxonomy["gender"].lower(), TYPES.get(kind, taxonomy["role"].lower()), color_word)
        description = " ".join(filter(None, parts))
        role = taxonomy["role"]
        key = hashlib.sha256(json.dumps([digest, role, description]).encode()).hexdigest()
        return VariantInput(path, description, url, role, key)
    return None


def load_variant(product, color, kind, taxonomy, metadata, caches):
    from PIL import Image, ImageOps

    selected = variant_input(product, color, kind, taxonomy, metadata, caches)
    if selected is not None:
        with Image.open(selected.path) as source:
            return ImageOps.exif_transpose(source).convert("RGB"), selected.description, selected.url
    return None


def catalog_inputs(products, indexes, caches):
    metadata = defaultdict(lambda: defaultdict(list))
    for index in indexes:
        for row in json.loads((index / "metadata.json").read_text(encoding="utf-8-sig")):
            metadata[row["product_id"], row["color_id"]][row["image_url"]].append(AI / row["relative_path"])
    audit, jobs = {}, []
    for product in sorted(products, key=lambda row: row["id"]):
        taxonomy, kind = resolve(product)
        entry = taxonomy | {
            "previousRole": product.get("outfitRole"), "previousGender": product.get("genderCode"),
            "previousEligible": product.get("outfitEligible"), "categorySlug": product.get("categorySlug"),
        }
        audit[product["id"]] = entry
        if taxonomy["eligible"]:
            jobs.extend((product, color, kind, entry) for color in sorted(
                product.get("colors", []), key=lambda row: row["colorId"]))
    entries, missing = [], []
    with ThreadPoolExecutor(max_workers=8) as pool:
        prepared = pool.map(lambda job: variant_input(*job, metadata, caches), jobs)
        for (product, color, _, taxonomy), selected in zip(jobs, prepared):
            identity = {"productId": product["id"], "colorId": color["colorId"]}
            if selected is None:
                missing.append(identity)
            else:
                entries.append((identity | taxonomy, selected))
    if len({(row["productId"], row["colorId"]) for row, _ in entries}) != len(entries):
        raise ValueError("Duplicate outfit product colors")
    return audit, entries, missing


def encode_variants(entries, directory, load_model, method, batch_size):
    import numpy as np
    import torch

    cache = EmbeddingCache(directory)
    vectors = {}
    missing = {}
    for _, selected in entries:
        if selected.key not in vectors and selected.key not in missing:
            cached = cache.read(selected.key)
            if cached is None:
                missing[selected.key] = selected
            else:
                vectors[selected.key] = cached
    if missing:
        model = load_model()
        inputs = list(missing.values())
        with torch.inference_mode():
            for offset in range(0, len(inputs), batch_size):
                batch = inputs[offset:offset + batch_size]
                values = getattr(model, method)([selected.item(offset + i) for i, selected in enumerate(batch)])
                if isinstance(values, torch.Tensor):
                    values = values.cpu().numpy()
                values = np.asarray(values, dtype=np.float32)
                if values.ndim != 2 or len(values) != len(batch) or not np.isfinite(values).all():
                    raise ValueError("Invalid outfit model embeddings")
                for selected, value in zip(batch, values):
                    cache.write(selected.key, value)
                    vectors[selected.key] = value
    return [vectors[selected.key] for _, selected in entries], len(missing)


def load_model(device):
    return load_outfit_model(CHECKPOINT, CHECKPOINT_SHA, device)


def score_pairs(model, features, left, right):
    """Batched equivalent of predict_score for exactly two unpadded items."""
    import torch

    inputs = torch.stack((features[left], features[right]), dim=1)
    token = torch.cat((model.task_emb, model.predict_emb)).expand(len(left), 1, -1)
    sequence = torch.cat((token, inputs), dim=1)
    return model.predict_ffn(model._style_enc_forward(sequence, None)[:, 0, :]).flatten()


def rank_groups(load_model, features, variants, keys, batch_size, device, previous):
    import numpy as np
    import torch

    rankings, groups, score_cache = {}, {}, {}
    count = computed = 0
    model = tensor = None
    for gender in sorted(GENDERS):
        left = np.array([i for i, row in enumerate(variants) if row["gender"] == gender and row["role"] in UPPER])
        right = np.array([i for i, row in enumerate(variants) if row["gender"] == gender and row["role"] == "BOTTOM"])
        pairs = len(left) * len(right)
        groups[gender] = {"upperColors": len(left), "bottomColors": len(right), "scoredPairs": pairs}
        if not pairs:
            continue
        left_keys, right_keys = keys[left], keys[right]
        values = np.full((len(left), len(right)), np.nan, dtype=np.float32)
        prefix = gender + "_"
        if prefix + "scores" in previous:
            previous_left = {key: i for i, key in enumerate(previous[prefix + "left"])}
            previous_right = {key: i for i, key in enumerate(previous[prefix + "right"])}
            matching_left = [(i, previous_left[key]) for i, key in enumerate(left_keys) if key in previous_left]
            matching_right = [(i, previous_right[key]) for i, key in enumerate(right_keys) if key in previous_right]
            if matching_left and matching_right:
                new_left, old_left = zip(*matching_left)
                new_right, old_right = zip(*matching_right)
                values[np.ix_(new_left, new_right)] = previous[prefix + "scores"][np.ix_(old_left, old_right)]
        missing = np.flatnonzero(np.isnan(values))
        if missing.size and model is None:
            model = load_model()
            tensor = torch.from_numpy(np.stack(features)).to(device)
        for offset in range(0, len(missing), batch_size):
            indices = missing[offset:offset + batch_size]
            a = torch.as_tensor(left[indices // len(right)], device=device)
            b = torch.as_tensor(right[indices % len(right)], device=device)
            values.flat[indices] = score_pairs(model, tensor, a, b).cpu().numpy()
        if not np.isfinite(values).all():
            raise ValueError(f"Non-finite CP score for {gender}")
        for origins, targets, scores in ((left, right, values), (right, left, values.T)):
            for origin, row in zip(origins, scores):
                order = np.argsort(-row, kind="stable")
                rankings[int(origin)] = targets[order].tolist()
        count += pairs
        computed += len(missing)
        score_cache.update({prefix + "scores": values, prefix + "left": left_keys, prefix + "right": right_keys})
    return rankings, groups, count, computed, score_cache


def dump(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def build(args):
    import numpy as np
    import torch

    snapshot = args.catalog.read_bytes()
    products = json.loads(snapshot.decode("utf-8-sig"))
    if len({p["id"] for p in products}) != len(products):
        raise ValueError("Duplicate product IDs in catalog")
    audit, entries, missing = getattr(args, "prepared", None) or catalog_inputs(products, args.index, args.cache)
    if missing and not args.allow_missing_images:
        raise ValueError(f"Missing eligible color images: {missing}")
    torch.set_num_threads(4)
    model = None

    def get_model():
        nonlocal model
        if model is None:
            model = load_model(args.device)
        return model

    variants = [{field: row[field] for field in ("productId", "colorId", "role", "gender")}
                | {"image": selected.url} for row, selected in entries]
    keys = np.array([selected.key for _, selected in entries], dtype="U64")
    previous = {}
    previous_dir = getattr(args, "previous", None)
    if previous_dir and (previous_dir / "pair-scores.npz").is_file():
        pair_path = previous_dir / "pair-scores.npz"
        prior = json.loads((previous_dir / "manifest.json").read_bytes())
        if prior.get("checkpointSha256") == CHECKPOINT_SHA:
            with pair_path.open("rb") as source:
                if hashlib.file_digest(source, "sha256").hexdigest() != prior.get("pairScoresSha256"):
                    raise ValueError("Invalid cached CP pair scores")
            with np.load(pair_path, allow_pickle=False) as data:
                previous = dict(data)
    embeddings, encoded = encode_variants(entries, getattr(args, "embedding_cache", None), get_model,
                                         "precompute_clip_embedding", args.image_batch)
    with torch.inference_mode():
        rankings, groups, count, computed, score_cache = rank_groups(
            get_model, embeddings, variants, keys, args.pair_batch, args.device, previous)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output.parent) as temp:
        stage = Path(temp) / "bundle"
        stage.mkdir()
        dump(stage / "variants.json", variants)
        dump(stage / "taxonomy-audit.json", audit)
        np.savez(stage / "pair-scores.npz", **score_cache)
        manifest = {
            "formatVersion": 1, "model": "outfit-transformer-cp", "checkpointSha256": CHECKPOINT_SHA,
            "catalogSha256": hashlib.sha256(snapshot).hexdigest(), "catalogProducts": len(products),
            "eligibleColors": len(entries) + len(missing), "encodedColors": len(variants), "scoredPairs": count,
            "computedEmbeddings": encoded, "reusedEmbeddings": len(entries) - encoded,
            "computedPairs": computed, "reusedPairs": count - computed,
            "groups": groups, "missingImages": missing,
            "roles": dict(Counter(row["role"] or "UNKNOWN" for row in audit.values())),
        }
        by_product = defaultdict(dict)
        for origin, ranking in rankings.items():
            row = variants[origin]
            by_product[row["productId"]][row["colorId"]] = ranking
        for product_id, rows in by_product.items():
            name = hashlib.sha256(product_id.encode()).hexdigest()
            with gzip.open(stage / f"{name}.json.gz", "wt", encoding="utf-8") as target:
                json.dump(rows, target, separators=(",", ":"))
        files = {}
        for path in stage.iterdir():
            with path.open("rb") as source:
                files[path.name] = hashlib.file_digest(source, "sha256").hexdigest()
        manifest["pairScoresSha256"] = files["pair-scores.npz"]
        manifest["files"] = files
        dump(stage / "manifest.json", manifest)
        stage.rename(args.output)
    print(f"CP: {encoded} encoded, {len(entries) - encoded} reused, {computed}/{count} pairs computed", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--index", type=Path, action="append", default=[])
    parser.add_argument("--cache", type=Path, action="append", default=[])
    parser.add_argument("--device", default="cuda")
    parser.add_argument("--image-batch", type=int, default=12)
    parser.add_argument("--pair-batch", type=int, default=256)
    parser.add_argument("--allow-missing-images", action="store_true")
    options = parser.parse_args()
    if options.output.exists() or min(options.image_batch, options.pair_batch) < 1:
        parser.error("Provide a new output directory and positive batch sizes")
    build(options)
