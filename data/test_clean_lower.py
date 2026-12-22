"""Regression and reconciliation tests for historical lower-garment candidates."""

import json
import tempfile
import unittest
from pathlib import Path

from clean_lower import classify, run, screen

SAMPLE = Path(__file__).with_name("products.sample.json")


def row(title, number="001", platform="tmall"):
    return dict(platform=platform, externalId=number, title=title,
                rawPayload={"attributes": {"category": "general"}})


class LowerTest(unittest.TestCase):
    def test_sample(self):
        items = list(screen(json.loads(SAMPLE.read_bytes())["items"]))
        self.assertEqual([(i["index"], i["decision"]) for i in items],
                         [(39, "review"), (47, "exclude"), (48, "exclude"), (49, "exclude")])
        self.assertEqual(items[0]["reason"], "special_use")
        self.assertTrue(all(i["category"] is None for i in items))

    def test_subtypes(self):
        for title, category, kind in [
            ("男士直筒牛仔裤", "bottom", "pants"), ("弹力打底裤", "bottom", "pants"),
            ("百褶半身裙", "bottom", "skirt"), ("半身长裙", "bottom", "skirt"),
            ("假两件连衣裙", "dress", "one_piece"), ("印花连身裙", "dress", "one_piece")
        ]:
            with self.subTest(title=title):
                self.assertEqual(classify(title, "apparel"), (category, kind))
        self.assertIsNone(classify("夹克", "apparel"))

    def test_ambiguous(self):
        for title in ("短裤上衣套装", "牛仔裤 两条装", "两件式连衣裙", "连衣裙送腰带",
                      "半裙＋开衫", "连衣裙 半身裙", "短裙", "裙裤", "连体裤",
                      "冲锋衣 图3连衣裙", "长裤腰带显瘦牛仔裤", "短裤 平角裤"):
            with self.subTest(title=title):
                item = next(screen([row(title)]))
                self.assertEqual((item["decision"], item["category"]), ("review", None))
        for title in ("床裙", "围裙", "裤子修改", "裤架"):
            self.assertEqual(classify(title, "general")[0], "exclude")
        self.assertEqual(classify("牛仔裤", "shoe"), ("review", "source_conflict"))

    def test_sources(self):
        rows = [row("半身裙"), row("上衣"), row("短裤", platform="taobao"), row("短裤", " ")]
        first, other, invalid = screen(rows)
        self.assertEqual((first["reason"], first["category"]), ("duplicate", None))
        self.assertEqual((other["category"], other["externalId"]), ("bottom", "001"))
        self.assertEqual(invalid["reason"], "invalid_key")

    def test_hints(self):
        product = row("牛仔裤 Ｗ３０Ｌ３２ 30码 XL")
        product["brandHint"] = "A"
        product["rawPayload"]["attributes"]["brand"] = "B"
        item = next(screen([product]))
        self.assertEqual(set(item["sizeMentions"]), {"W30L32", "30码", "XL"})
        self.assertIn("brand_conflict", item["flags"])
        self.assertEqual(item["title"], product["title"])
        self.assertEqual(item["evidence"], "historical")

    def test_reconcile(self):
        with tempfile.TemporaryDirectory() as tmp:
            a, b = Path(tmp) / "a", Path(tmp) / "b"
            run(SAMPLE, a)
            run(SAMPLE, b)
            for name in ("summary.json", "lower.jsonl"):
                self.assertEqual((a / name).read_bytes(), (b / name).read_bytes())
            s = json.loads((a / "summary.json").read_bytes())
            self.assertEqual(sum(s["totals"].values()), 500)
            self.assertEqual(sum(s["decisions"].values()) + s["outside"], 500)
            with self.assertRaises(FileExistsError):
                run(SAMPLE, a)
