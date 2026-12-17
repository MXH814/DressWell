"""Classify shoe candidates in a local DressWell snapshot. No network access."""

import argparse
import hashlib
import json
import re
import unicodedata
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path

# Specific uses take precedence over generic style words such as 休闲.
KINDS = {
    "football": "足球鞋|足球战靴",
    "basketball": "篮球鞋|篮球战靴",
    "badminton": "羽毛球鞋",
    "tennis": "网球鞋",
    "table_tennis": "乒乓球鞋",
    "hiking": "登山鞋|徒步鞋",
    "running": "跑步鞋|跑鞋|跑步运动鞋|慢跑鞋|越野跑鞋|马拉松鞋",
    "skate": "板鞋",
    "boot": "靴子|短靴|长靴|长筒靴|马丁靴|雪地靴|踝靴|雨靴|冬靴|皮靴|高筒靴",
    "sandal": "凉鞋|沙滩鞋",
    "slipper": "拖鞋|一脚蹬拖|人字拖",
    "heel": "高跟鞋|细跟鞋|粗跟鞋",
    "loafer": "乐福鞋|豆豆鞋",
    "mary_jane": "玛丽珍",
    "canvas": "帆布鞋",
    "leather": "皮鞋",
    "trainer": "训练鞋|健身鞋|综训鞋",
    "outdoor": "户外鞋|涉水鞋|溯溪鞋|两栖鞋",
    "track": "钉鞋",
    "ballet": "芭蕾鞋|芭蕾舞鞋",
    "roller": "滑轮鞋|暴走鞋|轮滑鞋",
    "casual": "休闲鞋|老爹鞋|德训鞋|小白鞋|单鞋|阿甘鞋",
    "sport": "运动鞋|球鞋|赛车鞋",
}
BRANDS = {
    "Nike": "耐克|nike|耐吉", "Air Jordan": "air jordan|飞人乔丹",
    "adidas": "阿迪达斯|adidas", "PUMA": "彪马|puma",
    "Skechers": "斯凯奇|skechers", "Reebok": "锐步|reebok",
    "ASICS": "亚瑟士|asics", "Salomon": "萨洛蒙|salomon",
    "Vans": "万斯|vans", "Warrior": "回力|warrior",
    "ERKE": "鸿星尔克|erke", "361 Degrees": "361度|361 degrees",
    "Feiyue": "飞跃|feiyue", "ANTA": "安踏|anta",
    "New Balance": "new *balance", "On": "昂跑",
    "Under Armour": "安德玛|under *armour", "Li-Ning": "李宁|li[- ]?ning",
    "Xtep": "特步|xtep", "FILA": "斐乐|fila", "PEAK": "(?<!奥林)匹克|peak",
    "Saucony": "索康尼|saucony", "Converse": "匡威|converse",
    "HOKA": "霍卡|hoka", "Belle": "百丽|belle", "Aokang": "奥康|aokang",
    "Daphne": "达芙妮|daphne", "Mizuno": "美津浓|mizuno",
    "Red Dragonfly": "红蜻蜓", "Hotwind": "热风|hotwind", "Josiny": "卓诗尼|josiny",
    "Brooks": "布鲁克斯|brooks", "Decathlon": "迪卡侬|decathlon",
}
BRAND_RULES = {brand: re.compile(r"(?<![a-z])(?:" + expr + r")(?![a-z])", re.I)
               for brand, expr in BRANDS.items()}
TYPE_RULES = {kind: re.compile(expr) for kind, expr in KINDS.items()}
# Only capture explicit size mentions. Do not turn a model number into a size.
SIZE = re.compile(r"(?<![\d.])(?:(?:[1-4]\d|50)(?:\.5)?\s*[-~至到/、,]\s*)?"
                  r"(?:[1-4]\d|50)(?:\.5)?\s*码|"
                  r"(?<![A-Z])(?:EUR?|US|UK)\s*\d{1,2}(?:\.5)?(?![\d.])", re.I)
CODE = re.compile(r"(?<![A-Z0-9])(?:[A-Z]{2}\d{4}-\d{3}|[A-Z]{2}\d{4}|"
                  r"\d{6}-\d{3}|\d{6}-\d{2}|\d{12}-\d{2})(?![A-Z0-9-])")
NAMED_CODE = re.compile(r"(?:款号|货号|型号)[:： ]*([A-Z0-9][A-Z0-9-]{4,18})(?![A-Z0-9-])")
SERIES = re.compile(r"(?<![a-z])(?:Air\s*Force\s*1|Air\s*Max\s*\d{2,3}|Air\s*Jordan\s*\d{1,2})(?!\d)", re.I)
ACCESSORY = re.compile(r"鞋垫|鞋带|鞋盒|(?<!缤果)鞋柜|鞋架|鞋油|鞋刷|鞋撑|鞋拔|鞋贴(?!地)|鞋胶|鞋套(?!装|脚)")
FOOTWEAR = re.compile(r"(?:男|女|童|儿童|休闲|运动|帆布|皮|跑步|跑|球|板|拖|凉|单|正装|"
                      r"高跟|低帮|老爹|工装|小白|布|登山|舞蹈|网面|平底|训练|旅游|健步|"
                      r"棉|户外|两栖|涉水|沙滩|工作|室内|阿甘|钉|女款|男款|薄底|T头|赛车|"
                      r"玛丽珍|马丁|熊猫|高帮|厚底|松糕|面包|健身|综训|气垫|滑轮|暴走|轮滑|芭蕾|舞|"
                      r"洞洞|溯溪|德训|乐福|徒步|马拉松|通勤|软底|豆豆|渔夫|护士|新|双)"
                      r"鞋(?!垫|盒|柜|架|油|刷|撑|拔|贴(?!地)|胶)|鞋子|靴(?!筒|垫|盒)")


def clean_text(value):
    return unicodedata.normalize("NFKC", value).strip() if isinstance(value, str) else ""


def attributes(row):
    raw = row.get("rawPayload")
    attrs = raw.get("attributes") if isinstance(raw, dict) else None
    return attrs if isinstance(attrs, dict) else {}


def source(row):
    key = row.get("platform"), row.get("externalId")
    return key if all(isinstance(v, str) and v.strip() and v == v.strip() for v in key) else None


def classify_laces(head, start, shoe):
    """Disambiguate the first 鞋带 when there is no earlier independent shoe."""
    tail = head[start + 2:]
    # 跑鞋带原盒 means a shoe with its box, even if spare laces are listed.
    overlap = shoe and shoe.end() == start + 1
    if overlap and re.match(r"(?:原装)?(?:原盒|鞋盒|吊牌|备用鞋带|赠品)|标有盒", tail):
        return "shoes", shoe[0]
    if re.match(r".{0,8}(?:[一二两三四五十0-9]+[副双对条]装|替换鞋带)", tail):
        return "exclude", "accessory_only"
    if shoe and re.search(r"(?:免系|不用系|无需系|免|无)$", head[:start]):
        return "shoes", shoe[0]
    if re.search(r"适配|适用于|替换鞋带", head):
        return "exclude", "accessory_only"
    if overlap:
        # 双鞋带 can describe the design of a separate shoe named later.
        for other in FOOTWEAR.finditer(tail):
            if not tail.startswith("带", other.end()):
                return "shoes", other[0]
    if shoe and re.search(r"鞋底|鞋面|鞋舌|穿过|穿着|吊牌|原盒|鞋盒|\d{2}码|亮灯|发光|带有", head):
        return "shoes", shoe[0]
    return "review", "accessory_or_shoe"


def classify(title):
    """Return disposition and the evidence used to make that decision."""
    head = title[:60]
    if not head:
        return "review", "missing_title"
    if re.search(r"^(?:求购|求一双|收一双|补差价|仅展示|定金链接)|下水裤|防护服|鞋服套装", head):
        return "review", "unclear_offer"
    if re.search(r"(?:只卖|单卖|单出|只出|仅售|仅卖)(?:原装)?(?:鞋盒|鞋垫|鞋带)|^(?:\()?卖鞋盒", head):
        return "exclude", "accessory_only"
    if re.search(r"^(适配|适用于).{0,26}鞋[垫带]", head):
        return "exclude", "accessory_only"
    if re.search(r"研报合集|行业深度报告|鞋油礼盒", head):
        return "exclude", "non_footwear"
    part = ACCESSORY.search(head[:26])
    shoe = FOOTWEAR.search(head)
    # In 运动鞋带, 鞋 ends the shoe name and also starts 鞋带. Word order
    # alone cannot distinguish an accessory from a shoe sold with extras.
    if part and part[0] == "鞋带" and (not shoe or shoe.end() > part.start()):
        return classify_laces(head, part.start(), shoe)
    if not part and shoe and head.startswith("鞋带", shoe.end() - 1):
        return classify_laces(head, shoe.end() - 1, shoe)
    if part and (not shoe or part.start() <= shoe.start()):
        before = head[:part.start()]
        if not re.search(r"(?:无|有|附|带|送|没|不含|清理|清空|清)$", before):
            if re.search(r"鞋盒两个|鞋盒空盒|空鞋盒", head):
                return "exclude", "accessory_only"
            if part[0] in ("鞋垫", "鞋带") and re.search(
                r"适配|适用|替换|鞋垫.{0,10}鞋垫|原装鞋垫|防臭鞋垫|鞋垫.{0,10}吸汗", head
            ):
                return "exclude", "accessory_only"
            return "review", "accessory_or_shoe"
    if shoe:
        return "shoes", shoe[0]
    return "review", "weak_title"


def brand_info(title, row, attrs):
    hints = {clean_text(v) for v in (row.get("brandHint"), attrs.get("brand")) if clean_text(v)}
    names = {brand for brand, pattern in BRAND_RULES.items() if pattern.search(title)}
    hint_only = bool(hints) and not names
    for hint in hints:
        names.add(next((b for b, pattern in BRAND_RULES.items()
                        if pattern.fullmatch(hint) or b.casefold() == hint.casefold()), hint))
    return sorted(names), hint_only


def clean_row(index, row, batch, duplicates):
    attrs = attributes(row)
    title = clean_text(row.get("title"))
    head = title[:100]
    compact = re.sub(r"\s+", "", head)
    decision, reason = classify(compact)
    key = source(row)
    if not key or key in duplicates:
        decision, reason = "review", "duplicate_source" if key else "invalid_source"
    if row.get("currency") != "CNY" or not isinstance(row.get("price"), str) or not re.fullmatch(
        r"[0-9]{1,12}(?:\.[0-9]{1,2})?", row["price"]
    ):
        price_flag = "invalid_price_or_currency"
    elif Decimal(row["price"]) <= 5:
        price_flag = "low_price"
    else:
        price_flag = None

    raw_kind = clean_text(attrs.get("shoeType"))
    kinds = [k for k, pattern in TYPE_RULES.items() if pattern.search(compact)]
    brands, hint_only = brand_info(head, row, attrs)
    sizes = sorted({re.sub(r"\s+", "", m.upper()) for m in SIZE.findall(head)})
    model_line = clean_text(attrs.get("modelLine")).upper()
    codes = set(CODE.findall(head.upper()) + NAMED_CODE.findall(head.upper()))
    if CODE.fullmatch(model_line):
        codes.add(model_line)
    series = sorted(set(m.upper() for m in SERIES.findall(head)))
    flags = []
    kind = None
    if decision == "shoes":
        # Material and general style terms can coexist with a more specific use.
        broad = {"sport", "casual", "trainer", "canvas", "leather", "outdoor"}
        precise = [k for k in kinds if k not in broad]
        if len(precise) > 1 or (raw_kind and precise and raw_kind not in precise
                                and raw_kind not in broad):
            flags.append("type_conflict")
        elif kinds:
            kind = (precise or kinds)[0]
            if raw_kind and kind != raw_kind:
                flags.append("type_difference")
        elif raw_kind in KINDS:
            kind = raw_kind
            flags.append("type_hint_only")
        else:
            flags.append("type_missing")
        if len(brands) != 1:
            flags.append("brand_conflict" if brands else "brand_missing")
        elif hint_only:
            flags.append("brand_hint_only")
        if len(codes) != 1:
            flags.append("model_multiple" if codes else "model_missing")
        if not sizes:
            flags.append("size_missing")
        elif len(sizes) > 1 or re.search(r"\d\s*[-~至到/、,]\s*\d+(?:\.5)?码", compact):
            flags.append("size_multiple_or_range")
    if price_flag:
        flags.append(price_flag)
    return {
        "batchSource": batch, "index": index, "platform": row.get("platform"),
        "externalId": row.get("externalId"), "title": row.get("title"),
        "price": row.get("price"), "currency": row.get("currency"),
        "stockStatus": row.get("stockStatus"), "rawCategory": "shoe",
        "decision": decision, "reason": reason, "rawType": raw_kind or None,
        "typeCandidate": kind, "typeMatches": kinds, "brandHints": [row.get("brandHint"), attrs.get("brand")],
        "brandCandidates": brands, "modelCandidates": sorted(codes), "seriesMentions": series,
        "sizeMentions": sizes, "flags": flags, "evidence": "historical",
    }


def candidates(batch):
    if not clean_text(batch.get("batchSource")) or not isinstance(batch.get("items"), list):
        raise ValueError("Expected batchSource and items")
    counts = Counter()
    for index, row in enumerate(batch["items"]):
        if not isinstance(row, dict):
            raise ValueError(f"items[{index}] must be an object")
        key = source(row)
        if key:
            counts[key] += 1
    duplicates = {key for key, n in counts.items() if n > 1}
    for i, row in enumerate(batch["items"]):
        if attributes(row).get("category") == "shoe":
            yield clean_row(i, row, batch["batchSource"], duplicates)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("output", type=Path, help="new local output directory")
    args = parser.parse_args()
    with args.snapshot.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
        stream.seek(0)
        batch = json.load(stream)
    args.output.mkdir(parents=True, exist_ok=False)
    totals, flags, kinds, missing, reasons = (Counter() for _ in range(5))
    groups = defaultdict(list)
    platforms = defaultdict(Counter)
    with (args.output / "shoes.jsonl").open("w", encoding="utf-8", newline="\n") as out:
        for item in candidates(batch):
            out.write(json.dumps(item, ensure_ascii=False) + "\n")
            platform, status = item["platform"], item["decision"]
            totals[status] += 1
            if status != "shoes":
                reasons[item["reason"]] += 1
            platforms[platform or "(missing)"][status] += 1
            flags.update(item["flags"])
            if status == "shoes":
                kinds[item["typeCandidate"] or "(unknown)"] += 1
            if not item["rawType"]:
                missing["initial"] += 1
                missing["candidate" if item["typeCandidate"] else status] += 1
            rank = hashlib.sha256(f"{platform}:{item['externalId']}:{item['index']}".encode()).hexdigest()
            groups[(platform or "(missing)", status)].append((rank, item["index"]))
    audit = {f"{p}/{s}": [i for _, i in sorted(group)[:4]]
             for (p, s), group in groups.items()}
    report = {"sha256": digest, "total": sum(totals.values()), "decisions": totals,
              "platforms": platforms, "flags": flags, "types": kinds,
              "missingRawType": missing, "reviewAndExclusionReasons": reasons,
              "auditIndices": audit}
    (args.output / "summary.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8", newline="\n"
    )


if __name__ == "__main__":
    main()
