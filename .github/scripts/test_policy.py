from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from metadata import inherit
from policy import gate, issue_errors, links, scope, validate
from trace import check


class PolicyTests(unittest.TestCase):
    def setUp(self):
        self.issue = dict(
            number=98,
            state="open",
            labels=[{"name": "task"}],
            body="目标",
            assignees=["a"],
            created_at="2026-12-12",
            milestone={"number": 1},
        )
        self.pr = dict(
            number=100,
            created_at="2026-12-13",
            milestone={"number": 1},
            head={"ref": "ci/98-quality-gate"},
            body="""## 关联 Issue 与变更目的
Closes #98
Refs #14
增加 CI
## 验证方式与实际结果
运行单测，全部通过
## AI 参与与人工把关
未使用 AI""",
        )

    def test_new_pr(self):
        self.assertEqual(validate(self.pr, self.issue, []), [])
        self.assertTrue(validate(dict(self.pr, head={"ref": "fix/99-check"}), self.issue, []))
        self.assertTrue(validate(dict(self.pr, milestone=None), self.issue, []))
        self.assertTrue(validate(self.pr, dict(self.issue, state="closed"), []))
        self.assertTrue(validate(self.pr, dict(self.issue, created_at="2027-01-01"), []))
        commit = {"sha": "abc", "parents": [{}], "commit": {"author": {"date": "2026-11-01"}}}
        self.assertTrue(validate(self.pr, self.issue, [commit]))
        self.assertFalse(validate(self.pr, self.issue, [dict(commit, parents=[{}, {}])]))

    def test_pr_template(self):
        self.assertEqual(
            links("<!--\nCloses #1\n-->\n" + chr(96) * 3 + "\nCloses #2\n" + chr(96) * 3 + "\nRefs #3"),
            [],
        )
        blank = self.pr["body"].replace("未使用 AI", "<!-- 未使用 AI -->")
        self.assertTrue(validate(dict(self.pr, body=blank), self.issue, []))
        self.assertTrue(validate(dict(self.pr, body=blank + "\nFixes #99"), self.issue, []))

    def test_transition(self):
        item = dict(self.issue, number=68)
        pr = dict(self.pr, body="Closes #68", number=69, head={"ref": "fix/legacy"})
        self.assertFalse(validate(pr, item, []))
        self.assertTrue(validate(pr, dict(item, assignees=[]), []))
        self.assertTrue(validate(dict(pr, number=100), item, []))

    def test_required_fields(self):
        for field in ("assignees", "milestone", "labels", "body"):
            self.assertTrue(issue_errors(dict(self.issue, **{field: []})))
        self.assertTrue(issue_errors(dict(self.issue, labels=[{"name": "story"}])))
        self.assertTrue(issue_errors(dict(self.issue, pull_request={})))

    @patch("metadata.api")
    def test_inherit_only_when_missing(self, api):
        inherit(self.pr, self.issue)
        api.assert_not_called()
        inherit(dict(self.pr, milestone=None), self.issue)
        api.assert_called_once_with("issues/100", {"milestone": 1}, "PATCH")

    def test_gate(self):
        self.assertFalse(any(scope(["docs/x.md"]).values()))
        self.assertTrue(all(scope(["client/a", "supabase/b"]).values()))
        jobs = {name: {"result": "success"} for name in ("checks", "scope", "aidap", "client")}
        flags = dict(client="true", aidap="true")
        gate(jobs, flags)
        for bad in ("failure", "cancelled", "skipped"):
            jobs["client"]["result"] = bad
            with self.assertRaises(ValueError):
                gate(jobs, flags)
        gate(jobs, dict(flags, client="false"))
        with self.assertRaises(ValueError):
            gate(jobs, {})

    def test_trace(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "models").mkdir()
            (root / "docs").mkdir()
            (root / "models/class-diagram.mmd").write_text("class User {")
            (root / "docs/requirements-srs.md").write_text("| FR-01 | UC-01 |")
            path = root / "docs/requirements-traceability.md"
            row = (
                "| US-01 | FR-01 | [UC-01](url) | x | [#14](https://github.com/MXH814/DressWell/issues/14) | a | b | "
                + chr(96)
                + "User"
                + chr(96)
                + " | - | - |"
            )
            path.write_text(row)
            check(root)
            for bad in (row.replace("User", "Missing"), row.replace("/14", "/15"), row + "\n" + row):
                path.write_text(bad)
                with self.assertRaises(ValueError):
                    check(root)
