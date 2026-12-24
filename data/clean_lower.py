"""Offline triage of lower garments and dresses. Preserve source labels and title evidence."""

import argparse
import hashlib
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

EXCLUDE = re.compile(r"围裙|床裙|桌裙|床围|裤架|裤夹|裤撑|裤腰扣|裤脚贴|裤链|裙撑|裙架|"
                     r"裤带扣|裤挂|改裤长|裤子修改|纸尿裤|拉拉裤|裙子收纳|裤子收纳|裤缝贴")
SPECIAL = re.compile(r"防护服|防护裤|警示|反光作业|雨裤|内裤|(?<!打)底裤|泳裤|泳裙|睡裤|睡裙|"
                     r"宠物|狗狗|连体裤|背带裤|裤袜|安全裤|生理裤|四角裤|平角裤|三角裤")
BUNDLE = re.compile(r"套装|套裙|上下装|(?<!假)(?:[二两三四五六七八九十2-9]|[1-9]\d+)\s*[件条][套装式]|"
                    r"赠送|附送|随赠|[赠送](?:腰带|包包|防尘袋|衣架)")
MULTIPLE = re.compile(r"(?<![假a-zA-Z0-9./~-])(?:[二两三四五六七八九十2-9]|[1-9]\d)\s*[件条](?!纹|形|状|线|码|杠)|"
                      r"(?:各|每款|每件|每条)\s*[￥¥]?\s*\d+(?:\.\d+)?\s*[元块]")
ACCESSORY = re.compile(r"[裤裙]\s*(?:(?:专用|替换|适用)\s*(?:纽扣|扣子)|(?:专用|适用)?\s*(?:防尘罩|防尘袋))\s*(?:[0-9一二两三四五六七八九十]+\s*(?:枚|粒|个|包))?\s*$")
DRESS = re.compile(r"连衣裙|连身裙|连体裙|连衣长裙|连衣短裙")
SKIRT = re.compile(r"半身裙|半截裙|半裙|半身[长短]裙|包臀半身裙")
PANTS = re.compile(r"裤子|长裤|短裤|[三四五六七八九十3-9]分裤|牛仔裤|西装裤|西裤|运动裤|健身裤|休闲裤|"
                   r"阔腿裤|直筒裤|工装裤|瑜伽裤|打底裤|卫裤|束脚裤|喇叭裤|棉裤|速干裤|骑行裤|冲锋裤")
MIXED = re.compile(r"搭配|配裙|配裤|上衣|外套|T恤|卫衣|衬[衣衫]|夹克|冲锋衣|羽绒服|裤腰带|开衫|鞋|防尘袋|[+＋](?!防晒)", re.I)
SIZE = re.compile(r"(?<![a-z0-9])(?:X{0,3}[SL]|M|[2-9]XL)(?![a-z0-9])|均码|"
                  r"(?<!\d)(?:W\d{2}(?:L\d{2})?|[2-4]\d\s*(?:码|英寸)|1[0-9]0码)|"
                  r"(?<!\d)1[2-9]\d/[6-9]\d[ABYC]?(?!\d)|"
                  r"(?<!\d)1[2-9]\d\s*[-~至]\s*1[2-9]\d(?!\d)", re.I)


def text(value):
    return unicodedata.normalize("NFKC", value).strip() if isinstance(value, str) else ""


def source(row):
    key = (row.get("platform"), row.get("externalId"))
    return key if all(isinstance(v, str) and v.strip() and v == v.strip() for v in key) else None


def classify(title, raw):
    """None means outside the screening scope, not a confirmed negative."""
    title = title[:100]
    if "裙" not in title and "裤" not in title:
        return None
    if BUNDLE.search(title) or MULTIPLE.search(title):
        return "review", "bundle"
    if ACCESSORY.search(title) and not re.search(r"附|赠|送|搭配|[+＋]", title):
        return "exclude", "non_target"
    if re.search(r"防尘罩|[配送赠附用裤裙]纽扣(?!设计|装饰|款)", title):
        return "review", "mixed_items"
    if EXCLUDE.search(title):
        remaining = EXCLUDE.sub(" ", title)
        if any(rule.search(remaining) for rule in (DRESS, SKIRT, PANTS)):
            return "review", "mixed_items"
        return "exclude", "non_target"
    if SPECIAL.search(title):
        return "review", "special_use"
    if raw not in ("apparel", "general"):
        return "review", "source_conflict"
    if ("裙" in title and "裤" in title) or MIXED.search(title):
        return "review", "mixed_items"
    if DRESS.search(title):
        if SKIRT.search(title):
            return "review", "mixed_items"
        return "dress", "one_piece"
    if SKIRT.search(title):
        return "bottom", "skirt"
    if PANTS.search(title):
        return "bottom", "pants"
    return "review", "weak_title"


def screen(rows):
    counts = Counter(source(row) for row in rows)
    for index, row in enumerate(rows):
        payload = row.get("rawPayload")
        attrs = payload.get("attributes") if isinstance(payload, dict) else None
        attrs = attrs if isinstance(attrs, dict) else {}
        raw = text(attrs.get("category"))
        title = text(row.get("title"))
        result = classify(title, raw)
        if result is None:
            continue
        decision, reason = result
        key = source(row)
        if not key or counts[key] > 1:
            decision, reason = "review", "duplicate" if key else "invalid_key"
        brands = sorted({text(b) for b in (row.get("brandHint"), attrs.get("brand")) if text(b)})
        sizes = sorted(set(SIZE.findall(title.upper())))
        flags = []
        if raw not in ("apparel", "general"):
            flags.append("source_conflict")
        if len(brands) != 1:
            flags.append("brand_conflict" if brands else "no_brand_hint")
        if not sizes:
            flags.append("no_size_mention")
        yield dict(index=index, platform=row.get("platform"), externalId=row.get("externalId"),
                   title=row.get("title"), rawCategory=raw, decision=decision, reason=reason,
                   category=decision if decision in ("bottom", "dress") else None,
                   brandHints=brands, sizeMentions=sizes, flags=flags, evidence="historical")


def run(snapshot, output):
    with snapshot.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
        stream.seek(0)
        batch = json.load(stream)
    rows = batch["items"]
    if not text(batch.get("batchSource")) or not isinstance(rows, list):
        raise ValueError("Expected batchSource and items")
    output.mkdir(parents=True, exist_ok=False)
    decisions, reasons, flags, subtypes = Counter(), Counter(), Counter(), Counter()
    platforms, labels, samples = defaultdict(Counter), defaultdict(Counter), defaultdict(list)
    with (output / "lower.jsonl").open("w", encoding="utf8", newline="\n") as out:
        for item in screen(rows):
            item["batchSource"] = batch["batchSource"]
            out.write(json.dumps(item, ensure_ascii=False) + "\n")
            platform = item["platform"] or "(missing)"
            decision = item["decision"]
            decisions[decision] += 1
            platforms[platform][decision] += 1
            labels[item["rawCategory"] or "(missing)"][decision] += 1
            if not item["category"]:
                reasons[item["reason"]] += 1
            else:
                subtypes[item["reason"]] += 1
                flags.update(item["flags"])
            seed = f"{platform}:{item['externalId']}:{item['index']}"
            samples[f"{platform}/{decision}"].append((hashlib.sha256(seed.encode()).hexdigest(), item["index"]))
    result = dict(inputSHA256=digest, total=len(rows), screened=sum(decisions.values()),
                  outside=len(rows) - sum(decisions.values()), decisions=decisions,
                  totals=Counter(r.get("platform") or "(missing)" for r in rows),
                  platforms=platforms, subtypes=subtypes, rawLabels=labels, reasons=reasons, candidateFlags=flags,
                  audit={k: [i for _, i in sorted(v)[:4]] for k, v in samples.items()})
    (output / "summary.json").write_text(json.dumps(result, ensure_ascii=False, sort_keys=True,
                                                   indent=2) + "\n", encoding="utf8", newline="\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("output", type=Path, help="new local directory")
    args = parser.parse_args()
    run(args.snapshot, args.output)
