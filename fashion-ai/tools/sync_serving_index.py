"""Audit live catalog coverage or build a NEW serving index with frozen MODA.

Does not write to the database, datasets, model configs, or benchmark bundles.
Unchanged image vectors are reused only after verifying the downloaded content hash.
"""
import hashlib
from io import BytesIO
import json
import os
import re
from pathlib import Path
import sys
import tempfile
import time
from urllib.parse import urljoin, urlparse
from urllib.request import urlopen

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from fashion_ai.image_search_service import MAX_BYTES, FORMATS, PRODUCT_GALLERY_COLOR, validate_image
from fashion_ai.indexing import load_index
from fashion_ai.io import load, save, sha256
from fashion_ai.models.moda import ModaAdapter
from fashion_ai.retrieval import validate_vectors


def gallery(products, base_url, policy="all"):
    records, identities = [], set()
    for product in products:
        pid = product["id"]
        groups = [(None, [product.get("coverImage"), *(product.get("generalImages") or [])])]
        if policy == "color-only" or isinstance(policy, set) and pid not in policy: groups=[]
        for color in product.get("colors") or []:
            if not color.get("colorId") or color["colorId"] == PRODUCT_GALLERY_COLOR:
                raise ValueError(f"Missing/reserved color ID in product {pid}")
            groups.append((color["colorId"], [color.get("coverImage"), *(color.get("images") or [])]))
        for color_id, urls in groups:
            originals = {urlparse(u).path: u for u in urls if u and
                         urlparse(u).scheme == 'https' and urlparse(u).netloc == 'static.5sfashion.vn'}
            for source in urls:
                if not source: continue
                identity = (pid, color_id, source)
                if identity in identities: continue
                identities.add(identity)
                download_url = urljoin(base_url, source)
                wrapped = re.fullmatch(r'https://[^/]+\.e\.cdneverest\.net/fast/69x0/[^/]+/static\.5sfashion\.vn(/storage/[^?#]+)', source)
                if wrapped and wrapped.group(1) in originals:
                    download_url = originals[wrapped.group(1)]
                if urlparse(download_url).scheme not in {"http", "https"}:
                    raise ValueError(f"Unsupported catalog image URL for {pid}")
                records.append({"product_id": pid, "product_title": product.get("title", ""),
                    "color_id": color_id or PRODUCT_GALLERY_COLOR, "image_url": source,
                    "download_url": download_url})
    return records


def cache_name(record):
    key = (record['product_id'], record['color_id'], record['image_url'])
    if record.get('download_url') != record['image_url']:
        key += (record['download_url'],)
    return hashlib.sha256(json.dumps(key).encode()).hexdigest()+'.image'


def coverage(products, records, existing):
    indexed = {r["product_id"] for r in existing}
    live = {p["id"] for p in products}
    old_images = {(r["product_id"], r.get("color_id") or PRODUCT_GALLERY_COLOR, r["image_url"]) for r in existing}
    current_images = {(r["product_id"], r["color_id"], r["image_url"]) for r in records}
    return {"catalogProducts": len(live), "indexedProducts": len(indexed),
        "productsWithoutEmbedding": sorted(live - indexed), "indexedProductsMissingFromCatalog": sorted(indexed - live),
        "newOrChangedImageMappings": len(current_images - old_images),
        "staleImageMappings": len(old_images - current_images)}


def snapshot_hash(products):
    snapshot = sorted((p['id'], sorted((c['colorId'], c.get('coverImage') or '',
                      sorted(u for u in c.get('images') or [] if u))
                      for c in p.get('colors') or [])) for p in products)
    return hashlib.sha256(json.dumps(snapshot, ensure_ascii=False,
                                    separators=(",", ":")).encode()).hexdigest()


def require_complete(products, records, skipped):
    ids = [p['id'] for p in products]
    if any(not isinstance(pid, str) or not pid for pid in ids) or len(ids) != len(set(ids)):
        raise ValueError('Catalog must contain unique, nonempty product IDs')
    missing = set(ids) - {r['product_id'] for r in records}
    if skipped or missing:
        raise ValueError(f'Incomplete index: {len(skipped)} missing images; missing products: {sorted(missing)}')


def build(products, records, output, old_dir, device, offline=False, cache=None, exclusions=None,
          changed_products=None, general_ids=None, embedding_cache=None, reuse_unchanged_urls=False):
    output = output.resolve()
    serving_root = (ROOT / "artifacts/serving").resolve()
    if not output.is_relative_to(serving_root) or output == serving_root or output.exists():
        raise ValueError("Choose a NEW output directory under fashion-ai/artifacts/serving/.")
    output.parent.mkdir(parents=True, exist_ok=True)
    config = load(ROOT / "configs/models/moda.json")
    old_vectors, old_records, old_manifest = load_index(ROOT, old_dir, config)
    for field in ("model_weights_sha256", "preprocess", "image_loading", "precision"):
        if old_manifest.get(field, "fp32" if field == "precision" else None) != config[field]:
            raise ValueError(f"Existing index does not match frozen MODA: {field}")
    old_lookup = {(r["product_id"], r["color_id"], r["image_url"]): i for i, r in enumerate(old_records)}
    old_content = {old_manifest["image_sha256"][row["relative_path"]]: i for i, row in enumerate(old_records)}
    from fashion_ai.embedding_cache import EmbeddingCache
    vector_cache = EmbeddingCache(embedding_cache)
    adapter = None
    reused = 0
    skipped=[]
    exclusions = exclusions or {}
    excluded = []
    with tempfile.TemporaryDirectory(prefix=".moda-build-", dir=output.parent) as temporary:
        stage = Path(temporary) / "bundle"
        (stage / "images").mkdir(parents=True)
        rows, vectors, hashes = [], [], {}
        pending=[]
        content_rows = {}
        duplicate_rows = {}
        encoded = 0
        def flush_pending():
            nonlocal adapter, encoded
            if not pending:return
            if adapter is None:adapter=ModaAdapter(config,device)
            batch=adapter.encode_images([p for _,p in pending],batch_size=8)
            for (position,_),value in zip(pending,batch):vectors[position]=value
            encoded += len(batch)
            pending.clear()
        for record in records:
            key = (record["product_id"], record["color_id"], record["image_url"])
            reason = exclusions.get((*key, record["download_url"]), exclusions.get(record["download_url"]))
            if reason is not None:
                excluded.append(record | {"reason": reason})
                continue
            cached=old_lookup.get(key)
            cache_path=Path(cache)/cache_name(record) if cache else None
            if (changed_products is not None and (reuse_unchanged_urls or record['product_id'] not in changed_products)
                    and cached is not None and old_records[cached].get('encoding_source_url', record['image_url']) == record['download_url']):
                data = (ROOT / old_records[cached]['relative_path']).read_bytes()
            elif offline:
                if cache_path and cache_path.exists():data=cache_path.read_bytes()
                elif cached is not None and record['download_url']==record['image_url']:data=(ROOT/old_records[cached]['relative_path']).read_bytes()
                else:skipped.append(record);continue
            else:
                cache_path=Path(cache)/cache_name(record) if cache else None
                if cache_path and cache_path.exists():data=cache_path.read_bytes()
                else:
                    from urllib.error import HTTPError,URLError
                    for attempt in range(3):
                        try:
                            time.sleep(.3)
                            with urlopen(record['download_url'],timeout=20) as response:data=response.read(MAX_BYTES+1)
                            break
                        except HTTPError as ex:
                            raise RuntimeError(f"HTTP {ex.code}: product={key[0]}, color={key[1]}, image={record['download_url']}") from ex
                        except (URLError,TimeoutError):
                            if attempt==2:raise
                            time.sleep(2**attempt)
                    if cache_path:
                        cache_path.parent.mkdir(parents=True,exist_ok=True);cache_path.write_bytes(data)
            with Image.open(BytesIO(data)) as image:
                mime = FORMATS.get(image.format)
            validate_image(data, mime)
            digest = hashlib.sha256(data).hexdigest()
            filename = hashlib.sha256(json.dumps(key).encode()).hexdigest() + ".image"
            path = stage / "images" / filename
            path.write_bytes(data)
            relative = (output / "images" / filename).relative_to(ROOT).as_posix()
            old_row = old_content.get(digest)
            if old_row is not None:
                vector = old_vectors[old_row]
                reused += 1
            elif digest in content_rows:
                vector = None
                duplicate_rows[len(vectors)] = content_rows[digest]
            else:
                vector = vector_cache.read(digest)
                if vector is None:
                    pending.append((len(vectors), path))
                else:
                    reused += 1
            content_rows.setdefault(digest, len(vectors))
            vectors.append(vector)
            if len(pending)>=8:flush_pending()
            rows.append({k: v for k, v in record.items() if k != "download_url"} | {'encoding_source_url':record['download_url']} |
                        {"filename": filename, "relative_path": relative})
            hashes[relative] = digest
            if len(rows)%100==0:print(f'indexed={len(rows)} reused={reused} encoded={encoded}',flush=True)
        flush_pending()
        for row, original in duplicate_rows.items():
            vectors[row] = vectors[original]
        require_complete(products, rows, skipped)
        if not rows and products:
            raise ValueError("Catalog contains no indexable images")
        values = np.stack(vectors).astype(np.float32) if rows else old_vectors[:0].copy()
        validate_vectors(values, len(rows))
        np.save(stage / "embeddings.npy", values, allow_pickle=False)
        save(stage / "metadata.json", rows)
        manifest = {k: config[k] for k in ("model_id", "model_revision", "model_weights_sha256", "preprocess", "image_loading", "precision")}
        manifest.update({"catalog_snapshot_sha256": snapshot_hash(products), "snapshot_format": "product-color-images-v1", "shape": list(values.shape), "dtype": "float32", "l2_normalized": True,
            "gallery_policy":"color-only" if all(r['color_id']!=PRODUCT_GALLERY_COLOR for r in rows) else "all",
            "product_count": len({r["product_id"] for r in rows}), "image_sha256": hashes,
            "row_mapping": "embeddings[i] corresponds to metadata[i]",
            "artifact_sha256": {name: sha256(stage / name) for name in ("embeddings.npy", "metadata.json")}})
        if general_ids is not None:
            manifest["general_gallery_ids"] = sorted(general_ids)
        save(stage / "catalog.json", products)
        save(stage / 'excluded-images.json', excluded)
        manifest['excluded_images_sha256'] = sha256(stage / 'excluded-images.json')
        save(stage / "manifest.json", manifest)
        save(stage / 'coverage.json', coverage(products, records, rows) |
             {'reusedImages': reused, 'encodedImages': encoded, 'duplicateContentMappings': len(duplicate_rows),
              'offline': offline, 'excludedImageCount': len(excluded), 'complete': True})
        # Publish a new version only. Running services keep their current immutable bundle.
        load_index(ROOT, stage, config, image_directory=stage / 'images')
        for digest in old_content.keys() - content_rows.keys():
            vector_cache.write(digest, old_vectors[old_content[digest]])
        os.rename(stage, output)
    load_index(ROOT, output, config)
    return output
