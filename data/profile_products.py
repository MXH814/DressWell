"""Read a local product-pool snapshot and print aggregate source statistics."""

import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path


def text(value):
    return isinstance(value, str) and bool(value.strip()) and "\0" not in value


def profile(batch):
    if not isinstance(batch, dict) or not text(batch.get("batchSource")):
        raise ValueError("expected a non-empty batchSource")
    items = batch.get("items")
    if not isinstance(items, list) or not items:
        raise ValueError("expected a non-empty items array")

    platforms = Counter()
    categories = Counter()
    sources = set()
    ids = set()
    repeated_ids = set()
    duplicates = 0
    invalid_keys = 0
    invalid_prices = 0
    for index, row in enumerate(items):
        if not isinstance(row, dict):
            raise ValueError(f"items[{index}] must be an object")
        platform = row.get("platform")
        external_id = row.get("externalId")
        platforms[platform if text(platform) else "(missing)"] += 1
        raw = row.get("rawPayload")
        attrs = raw.get("attributes") if isinstance(raw, dict) else None
        category = attrs.get("category") if isinstance(attrs, dict) else None
        categories[category if text(category) else "(missing)"] += 1
        price = row.get("price")
        if (row.get("currency") != "CNY" or not isinstance(price, str)
                or not re.fullmatch(r"[0-9]{1,12}(\.[0-9]{1,2})?", price)):
            invalid_prices += 1

        # Never merge rows with absent or whitespace-padded identifiers.
        if any(not text(v) or v.strip() != v for v in (platform, external_id)):
            invalid_keys += 1
            continue
        key = (platform, external_id)
        if key in sources:
            duplicates += 1
            continue
        if external_id in ids:
            repeated_ids.add(external_id)
        sources.add(key)
        ids.add(external_id)

    return {
        "batchSource": batch["batchSource"],
        "rows": len(items),
        "platforms": dict(platforms),
        "rawCategories": dict(categories),
        "invalidKeyRows": invalid_keys,
        "duplicateSourceRows": duplicates,
        "distinctSources": len(sources),
        "distinctExternalIds": len(ids),
        "crossPlatformIds": len(repeated_ids),
        "sourcesLostUsingIdOnly": len(sources) - len(ids),
        "invalidPriceOrCurrencyRows": invalid_prices,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    args = parser.parse_args()
    try:
        with args.snapshot.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
            stream.seek(0)
            result = profile(json.load(stream))
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    print(json.dumps({"sha256": digest, **result}, indent=2, sort_keys=True, ensure_ascii=False))


if __name__ == "__main__":
    main()
