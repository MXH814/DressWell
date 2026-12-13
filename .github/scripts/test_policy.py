import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from metadata import inherit, inspect_issue
from sync_board import sync
from policy import check_closing_tasks, gate, issue_errors, links, scope, validate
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

    def test_inline_closing_references(self):
        for text in (
            "This also fixes #99.",
            "另外 RESOLVED: #99。",
            "Closes MXH814/DressWell#99",
            "fix https://github.com/MXH814/DressWell/issues/99",
        ):
            with self.subTest(text=text):
                body = self.pr["body"] + "\n" + text
                self.assertEqual(links(body), [98, 99])
                self.assertTrue(validate(dict(self.pr, body=body), self.issue, []))
        self.assertFalse(links("Refs #1, prefixes #2, fixes other/repo#3, resolves #4abc"))
        inline = self.pr["body"].replace("Closes #98", "This closes #98")
        self.assertTrue(validate(dict(self.pr, body=inline), self.issue, []))

    def test_markdown_examples(self):
        tick = chr(96)
        for example in (
            "~~~text\nCloses #99\n~~~",
            "   ~~~~\r\n~~~\r\nCloses #99\r\n~~~~~",
            tick * 4 + "\n" + tick * 3 + "\nCloses #99\n" + tick * 4,
            "~~~\n" + tick * 3 + "\nCloses #99\n~~~",
            "> ~~~\n> Closes #99\n> ~~~",
            "<!--\n~~~\nCloses #99\n-->",
            "~~~\n<!--\nCloses #99\n~~~",
            "Example " + tick + "Closes #99" + tick,
            "    Closes #99",
        ):
            with self.subTest(example=example):
                self.assertEqual(links(example + "\nCloses #98"), [98])
                fake = self.pr["body"].replace("Closes #98", example.replace("#99", "#98"))
                self.assertTrue(validate(dict(self.pr, body=fake), self.issue, []))
        self.assertFalse(links("~~~python\nCloses #98"))

    @patch("policy.subprocess.check_output")
    def test_github_closing_list(self, run):
        repo = "MXH814/DressWell"
        base = dict(ref="main", repo=dict(full_name=repo, default_branch="main"))
        pr = dict(self.pr, base=base)
        item = dict(number=98, repository=dict(nameWithOwner=repo))
        for items in (
            [item],
            [],
            [item, dict(item, number=100)],
            [dict(item, repository=dict(nameWithOwner="other/repo"))],
        ):
            data = {"repository": {"pullRequest": {"closingIssuesReferences": {"nodes": items}}}}
            run.return_value = json.dumps({"data": data})
            if items == [item]:
                check_closing_tasks(pr, 98)
            else:
                with self.assertRaises(SystemExit):
                    check_closing_tasks(pr, 98)
        run.reset_mock()
        check_closing_tasks(dict(pr, base=dict(base, ref="feature")), 98)
        run.assert_not_called()

    @patch("metadata.pages")
    @patch("metadata.api")
    def test_bot_updates_its_own_comment(self, api, pages):
        marker = "<!-- dresswell-issue-check -->"
        comments = [dict(id=1, user={"login": "someone"}, body=marker)]
        pages.side_effect = lambda path: comments if path.endswith("/comments") else []
        inspect_issue(dict(self.issue, milestone=None))
        self.assertEqual(api.call_args.args[0], "issues/98/comments")
        original = api.call_args.args[1]["body"]
        self.assertIn("Milestone", original)
        comments.append(dict(id=2, user={"login": "github-actions[bot]"}, body=original))
        marked = dict(self.issue, labels=[{"name": "task"}, {"name": "needs-info"}])
        api.reset_mock()
        inspect_issue(dict(marked, milestone=None))
        api.assert_not_called()
        inspect_issue(dict(marked, assignees=[]))
        new = api.call_args.args[1]["body"]
        api.assert_called_once_with("issues/comments/2", {"body": new}, "PATCH")
        self.assertIn("Assignees", new)
        self.assertNotIn("Milestone", new)
        comments[-1]["body"] = new
        inspect_issue(marked)
        api.assert_any_call("issues/98/labels/needs-info", method="DELETE")
        self.assertIn("已补齐", api.call_args.args[1]["body"])
        inspect_issue(dict(marked, state="closed"))
        self.assertIn("已关闭", api.call_args.args[1]["body"])

    @patch("sync_board.batch")
    @patch("sync_board.subprocess.check_output", return_value=b"[]")
    @patch("sync_board.pages")
    @patch("sync_board.graphql")
    def test_board_ignores_examples(self, graphql, pages, run, batch):
        options = [dict(id=x, name=x) for x in ("Todo", "In Review")]
        graphql.return_value = {"node": {"field": dict(id="status", options=options)}}
        issues = [dict(id=str(n), number=n, state="OPEN") for n in (1, 2, 3, 4)]
        pr = dict(
            id="pr",
            state="OPEN",
            headRefName="feat/1-test",
            isDraft=False,
            reviewDecision=None,
            body="Closes #1\n<!--\nCloses #2\n-->\n~~~\nCloses #3\n~~~\n"
            + chr(96) * 3
            + "\nCloses #4\n"
            + chr(96) * 3,
        )
        cards = [dict(id="card" + i["id"], content=i, status={"name": "Todo"}) for i in [*issues, pr]]
        pages.side_effect = [cards, issues, [pr]]
        sync(True)
        ops = batch.call_args.args[0]
        self.assertEqual(len(ops), 2)
        self.assertIn('itemId:"card1"', str(ops))
        self.assertIn('itemId:"cardpr"', str(ops))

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
