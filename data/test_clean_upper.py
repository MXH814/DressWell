"""Upper-garment triage: offline regression and reconciliation checks."""

import json
import tempfile
import unittest
from pathlib import Path

from clean_upper import classify, run, screen

SAMPLE = Path(__file__).with_name("products.sample.json")


def row(title, platform="tmall", number="001"):
    return dict(title=title, platform=platform, externalId=number,
                rawPayload={"attributes": {"category": "general"}})


class UpperTest(unittest.TestCase):
    def test_quality_examples(self):
        rows = json.loads(SAMPLE.read_bytes())["items"]
        result = {r["index"]: r for r in screen(rows)}
        self.assertEqual(result[29]["category"], "top")
        self.assertEqual(result[65]["reason"], "top_outer_conflict")
        self.assertEqual(result[99]["reason"], "source_conflict")
        self.assertIsNone(result[99]["category"])

    def test_garments(self):
        for name, expected in [("休闲夹克上衣", "outerwear"), ("纯棉t恤 支持鉴定", "top"),
                               ("西装上衣", "outerwear"), ("半拉链套头卫衣", "top"),
                               ("全开襟拉链卫衣", "review"), ("长袖", "review"),
                               ("衬衫外套", "review"), ("冲锋衣+收纳袋", "review"),
                               ("短袖上衣短裤套装", "review"), ("保暖衣 均码/套", "review"),
                               ("防护马甲", "review"), ("短袖连衣裙", "exclude"),
                               ("大衣衣架", "exclude"), ("专业鉴定卫衣", "exclude")]:
            with self.subTest(name=name):
                self.assertEqual(classify(name, "apparel")[0], expected)
        self.assertIsNone(classify("运动鞋", "shoe"))

    def test_raw_labels(self):
        for label in ("food", "electronics", "shoe", ""):
            self.assertEqual(classify("新款衬衫", label), ("review", "source_conflict"))

    def test_source_scope(self):
        rows = [row("冲锋衣"), row("衣柜"), row("卫衣", "taobao"), row("T恤", number=" ")]
        a, b, c = screen(rows)
        self.assertEqual(a["reason"], "duplicate")
        self.assertEqual((b["decision"], b["externalId"]), ("top", "001"))
        self.assertEqual(c["reason"], "invalid_key")

    def test_evidence(self):
        r = row("短袖衬衣 S M XL 款号AB1234")
        r["brandHint"] = "A"
        r["rawPayload"]["attributes"]["brand"] = "B"
        item = next(screen([r]))
        self.assertEqual(item["sizeMentions"], ["M", "S", "XL"])
        self.assertIn("brand_conflict", item["flags"])
        self.assertEqual(item["evidence"], "historical")

    def test_repeatable(self):
        with tempfile.TemporaryDirectory() as tmp:
            a, b = Path(tmp) / "a", Path(tmp) / "b"
            run(SAMPLE, a)
            run(SAMPLE, b)
            for name in ("summary.json", "upper.jsonl"):
                self.assertEqual((a / name).read_bytes(), (b / name).read_bytes())
            report = json.loads((a / "summary.json").read_bytes())
            self.assertEqual(sum(report["decisions"].values()) + report["outside"], 500)
            with self.assertRaises(FileExistsError):
                run(SAMPLE, a)
