"""Validate or select an immutable MODA bundle. Restart the service after activation."""
import hashlib
import json
from urllib.request import urlopen
from sync_serving_index import ROOT, gallery, require_complete, snapshot_hash, load_index, load, sha256


def validate(directory, catalog_url, current=None):
    directory = directory.resolve()
    if not directory.is_relative_to((ROOT/'artifacts/serving').resolve()):
        raise ValueError('Serving index must be inside artifacts/serving')
    _, records, manifest = load_index(ROOT, directory, load(ROOT/'configs/models/moda.json'))
    snapshot = load(directory/'catalog.json')
    if current is None:
        with urlopen(catalog_url, timeout=20) as response:
            current = json.load(response)
    digest = snapshot_hash(snapshot)
    current_digest = snapshot_hash(current)
    if manifest.get('snapshot_format') is None:
        # The first bundle sealed the complete API response.
        def full_hash(products):
            return hashlib.sha256(json.dumps(products, sort_keys=True, ensure_ascii=False,
                                             separators=(',', ':')).encode()).hexdigest()
        digest, current_digest = full_hash(snapshot), full_hash(current)
    if manifest.get('catalog_snapshot_sha256') != digest or current_digest != digest:
        raise ValueError('Catalog drift: rebuild against current catalog before activation')
    policy = set(manifest['general_gallery_ids']) if 'general_gallery_ids' in manifest else manifest.get('gallery_policy', 'color-only')
    expected = gallery(snapshot, catalog_url, policy)
    key = lambda row: (row['product_id'], row['color_id'], row['image_url'])
    exclusions_file = directory/'excluded-images.json'
    if manifest.get('excluded_images_sha256') and manifest['excluded_images_sha256'] != sha256(exclusions_file):
        raise ValueError('Corrupt excluded image list')
    excluded = load(exclusions_file)
    expected_by_key = {key(row):row for row in expected}
    for row in excluded:
        if not row.get('reason') or expected_by_key.get(key(row), {}).get('download_url') != row.get('download_url'):
            raise ValueError('Invalid or duplicate excluded image mapping')
        expected_by_key.pop(key(row))
    missing = set(expected_by_key)-set(map(key, records))
    require_complete(snapshot, records, missing)
    if set(map(key, records))-set(expected_by_key):
        raise ValueError('Stale image mappings in candidate')
    if any(row.get('encoding_source_url') != expected_by_key[key(row)]['download_url'] for row in records):
        raise ValueError('Stale image encoding source in candidate')
    colors = {(p['id'], c['colorId']) for p in snapshot for c in p.get('colors', [])}
    indexed_colors = {(r['product_id'], r['color_id']) for r in records}
    return {'indexDirectory':directory.relative_to(ROOT).as_posix(),
            'indexVersion':sha256(directory/'manifest.json'), 'catalogSnapshotSha256':digest,
            'indexedProductCount':len({r['product_id'] for r in records}),
            'indexedImageCount':len(records), 'catalogColorCount':len(colors),
            'colorsWithoutImages':sorted(colors-indexed_colors), 'excludedImageCount':len(excluded)}
