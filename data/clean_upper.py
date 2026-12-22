"""Offline triage of upper garments. Preserve source labels and title evidence."""

import argparse
import hashlib
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

TOP = re.compile(r"T[- ]?[恤桖]|体恤衫|衬衫|衬衣|卫衣|针织衫|毛衣|羊[毛绒]衫|打底衫|"
                 r"雪纺衫|蕾丝衫|POLO衫|汗衫|短袖衫|长袖衫|背心|上衣|保暖衣|速干衣", re.I)
OUTER = re.compile(r"夹克|茄克|外套|风衣|大衣|羽绒服|羽绒衣|羽绒袄|冲锋衣|防晒衣|防晒服|皮肤衣|"
                   r"棉服|棉衣|棉袄|皮衣|西服上衣|西装上衣|西装外衣|开衫|棒球服|牛仔服|马甲")
WEAK = re.compile(r"短袖|长袖|半袖|吊带|POLO|西服|西装(?!裤)|打底衣|工作服", re.I)
OTHER = re.compile(r"裤|裙|连体衣|连体服|连体式|连身衣|连身服")
# Require garment names around "+" so UPF50+ and fabric blends stay single items.
GARMENT = f"(?:{TOP.pattern}|{OUTER.pattern}|{OTHER.pattern}|长袖|短袖|半袖)"
GARMENT_PAIR = re.compile(rf"{GARMENT}\s*[+＋]\s*[^+＋【】,，]{{0,8}}{GARMENT}", re.I)
BUNDLE = re.compile(r"套装|上下装|(?:[2-9]|[1-9]\d+|[二两三四五六七八九十]+)\s*件[套装]|[+/＋]裤|上衣[+和配]下装|"
                    r"(?:/|\s)\s*(?:1|一)?套(?:\s|$)|保暖衣.{0,5}套(?!头)")
NOISE = re.compile(r"专业鉴定|鉴定需要|玩家鉴定|真假鉴别|代购服务|洗衣液|洗涤剂|干洗服务|衣架|防尘罩|防尘袋|"
                   r"去球器|毛衣链|羽绒服补丁|修补贴|纽扣配件|手机壳|抱枕|背心袋")
SPECIAL = re.compile(r"(?:反光|安全|防护服?\s*|工作)(?:背心|马甲)|救生|防弹|防刺|文胸|内衣|雨衣|"
                     r"收纳袋|宠物|狗衣|犬用|袖套(?!头)")
SIZE = re.compile(r"(?<![a-z0-9])(?:X{0,3}[SL]|M|[2-9]XL)(?![a-z0-9])|均码|"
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
    top, outer, weak = (rule.findall(title) for rule in (TOP, OUTER, WEAK))
    if not (top or outer or weak):
        return None
    if re.search(r"(?:赠|送)\s*(?:衣架|防尘袋)", title):
        return "review", "bundle"
    if NOISE.search(title) and not re.search(r"附送|赠送|随赠", title):
        return "exclude", "service_or_accessory"
    if BUNDLE.search(title) or GARMENT_PAIR.search(title):
        return "review", "bundle"
    if SPECIAL.search(title):
        return "review", "special_use"
    if OTHER.search(title):
        if not top and not outer:
            return "exclude", "other_garment"
        return "review", "mixed_garments"
    if raw not in ("apparel", "general"):
        return "review", "source_conflict"
    if (outer and set(top) - {"上衣"}) or (not outer and top and re.search(r"全开襟|全拉链|拉链开衫", title)):
        return "review", "top_outer_conflict"
    if not outer and "卫衣" in top and "拉链" in title and not re.search(r"半拉链|半开襟|套头", title):
        return "review", "top_outer_conflict"
    if outer:
        return "outerwear", outer[0]
    if top:
        return "top", top[0]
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
                   category=decision if decision in ("top", "outerwear") else None,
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
    decisions, reasons, flags = Counter(), Counter(), Counter()
    platforms, labels, samples = defaultdict(Counter), defaultdict(Counter), defaultdict(list)
    with (output / "upper.jsonl").open("w", encoding="utf8", newline="\n") as out:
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
                flags.update(item["flags"])
            seed = f"{platform}:{item['externalId']}:{item['index']}"
            samples[f"{platform}/{decision}"].append((hashlib.sha256(seed.encode()).hexdigest(), item["index"]))
    result = dict(inputSHA256=digest, total=len(rows), screened=sum(decisions.values()),
                  outside=len(rows) - sum(decisions.values()), decisions=decisions,
                  platforms=platforms, rawLabels=labels, reasons=reasons, candidateFlags=flags,
                  audit={k: [i for _, i in sorted(v)[:4]] for k, v in samples.items()})
    (output / "summary.json").write_text(json.dumps(result, ensure_ascii=False, sort_keys=True,
                                                   indent=2) + "\n", encoding="utf8", newline="\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("output", type=Path, help="new local directory")
    args = parser.parse_args()
    run(args.snapshot, args.output)
