"""Synthetic, offline examples for the shoe snapshot rules."""

import unittest

from clean_shoes import candidates


def row(title, platform="tmall", **changes):
    return {
        "platform": platform, "externalId": "001", "title": title,
        "price": "199.90", "currency": "CNY",
        "rawPayload": {"attributes": {"category": "shoe"}}, **changes,
    }


def run_rows(*items):
    return list(candidates({"batchSource": "example", "items": list(items)}))


class ShoeTest(unittest.TestCase):
    def test_box_mentioned_vs_box_sold(self):
        shoe, box = run_rows(row("跑鞋带原装鞋盒和备用鞋带"), row("单卖鞋盒 运动鞋", "suning"))
        self.assertEqual(shoe["decision"], "shoes")
        self.assertEqual(box["decision"], "exclude")
        self.assertIsNone(box["typeCandidate"])

    def test_insoles_and_ambiguous_goods(self):
        for title in ("适配男皮鞋鞋垫", "适用于篮球鞋带", "鞋油礼盒"):
            self.assertEqual(run_rows(row(title))[0]["decision"], "exclude")
        for title in ("鞋垫长度26cm", "带鞋防护服", "求购一双跑鞋", ""):
            self.assertEqual(run_rows(row(title))[0]["decision"], "review")

    def test_multiple_signals(self):
        item = run_rows(row("Nike耐克 Air Force 1 帆布板鞋 低帮 DD8959-100 38-40码"))[0]
        self.assertEqual(item["brandCandidates"], ["Nike"])
        self.assertEqual(item["modelCandidates"], ["DD8959-100"])
        self.assertEqual(item["seriesMentions"], ["AIR FORCE 1"])
        self.assertEqual(item["typeCandidate"], "skate")
        self.assertEqual(item["sizeMentions"], ["38-40码"])
        self.assertIn("size_multiple_or_range", item["flags"])
        self.assertEqual(item["evidence"], "historical")

    def test_type_and_brand_disagreement(self):
        item = row("耐克足球鞋", brandHint="PUMA")
        item["rawPayload"]["attributes"]["shoeType"] = "running"
        result = run_rows(item)[0]
        self.assertEqual(result["rawType"], "running")
        self.assertIsNone(result["typeCandidate"])
        self.assertIn("type_conflict", result["flags"])
        self.assertIn("brand_conflict", result["flags"])

    def test_same_number_different_platform_and_duplicate(self):
        a = row("皮鞋")
        b = row("运动鞋", "taobao")
        self.assertEqual([r["decision"] for r in run_rows(a, b)], ["shoes", "shoes"])
        results = run_rows(a, b, row("板鞋"))
        self.assertEqual([r["decision"] for r in results], ["review", "shoes", "review"])
        self.assertEqual(results[0]["reason"], "duplicate_source")

    def test_price_flag_and_no_inferred_size(self):
        for price, flag in [("0", "low_price"), ("5.00", "low_price"),
                            ("1e2", "invalid_price_or_currency"), (None, "invalid_price_or_currency")]:
            item = run_rows(row("adidas跑鞋 JR9551", price=price))[0]
            self.assertIn(flag, item["flags"])
            self.assertIn("size_missing", item["flags"])
            self.assertEqual(item["modelCandidates"], ["JR9551"])

    def test_only_candidates_preserve_input_index(self):
        result = run_rows(row("短袖", rawPayload=None, externalId="002"),
                          row("儿童羽毛球鞋贴地飞行", externalId="003"))
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["index"], 1)
        self.assertEqual(result[0]["typeCandidate"], "badminton")


if __name__ == "__main__":
    unittest.main()
