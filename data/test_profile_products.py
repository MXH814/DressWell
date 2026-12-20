"""Small synthetic inputs for the source-counting rules in product-quality.md."""

import unittest

from profile_products import profile


def row(platform="taobao", external_id="001", **changes):
    return {
        "platform": platform, "externalId": external_id,
        "price": "10.00", "currency": "CNY",
        "rawPayload": {"attributes": {"category": "shoe"}},
        **changes,
    }


def report(*rows):
    return profile({"batchSource": "test", "items": list(rows)})


class ProductProfileTest(unittest.TestCase):
    def test_cross_platform_ids_and_repeated_source_are_separate(self):
        result = report(row(), row("tmall"), row("suning"), row(price="11"), row(external_id="1"))
        self.assertEqual(result["distinctSources"], 4)
        self.assertEqual(result["distinctExternalIds"], 2)
        self.assertEqual(result["duplicateSourceRows"], 1)
        self.assertEqual(result["crossPlatformIds"], 1)
        self.assertEqual(result["sourcesLostUsingIdOnly"], 2)

    def test_missing_keys_are_not_collapsed_into_a_source(self):
        result = report(row(external_id=None), row(external_id=" 001"), row(""), row())
        self.assertEqual(result["invalidKeyRows"], 3)
        self.assertEqual(result["distinctSources"], 1)
        self.assertEqual(result["duplicateSourceRows"], 0)
        self.assertEqual(sum(result["platforms"].values()), 4)

    def test_count_original_labels_even_when_title_disagrees(self):
        result = report(
            row(title="夹克外套", rawPayload={"attributes": {"category": "food"}}),
            row("tmall", rawPayload=None),
        )
        self.assertEqual(result["rawCategories"], {"food": 1, "(missing)": 1})

    def test_price_format_and_currency(self):
        rows = [row(price=p) for p in ("0", "19.9", "199.99", "1.001", "1e2", "１９", 10, None)]
        result = report(*rows, row(currency="USD"))
        self.assertEqual(result["invalidPriceOrCurrencyRows"], 6)

    def test_bad_snapshot_reports_the_problem(self):
        with self.assertRaisesRegex(ValueError, "batchSource"):
            profile({"items": []})
        with self.assertRaisesRegex(ValueError, "items array"):
            report()
        with self.assertRaisesRegex(ValueError, r"items\[1\]"):
            report(row(), None)


if __name__ == "__main__":
    unittest.main()
