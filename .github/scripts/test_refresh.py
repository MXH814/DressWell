from unittest import TestCase
from unittest.mock import call, patch

from metadata import refresh


class RefreshTests(TestCase):
    def setUp(self):
        self.pr = {
            "number": 99,
            "state": "open",
            "head": {"sha": "abc"},
            "base": {"ref": "main"},
            "body": "Closes #98",
        }
        self.list_runs = "actions/workflows/check.yml/runs?event=pull_request&head_sha=abc&per_page=100"
        self.rerun = call("actions/runs/42/rerun", {}, "POST")
        self.api = self.enterContext(patch("metadata.api"))
        self.sleep = self.enterContext(patch("metadata.time.sleep"))

    @staticmethod
    def runs(status, run_id=42):
        return {
            "workflow_runs": [
                {"id": 100, "pull_requests": [{"number": 101}], "status": "completed"},
                {"id": run_id, "pull_requests": [{"number": 99}], "status": status},
                {"id": 40, "pull_requests": [{"number": 99}], "status": "completed"},
            ]
        }

    def test_active_check_gets_one_followup_after_completion(self):
        self.api.side_effect = [self.runs("in_progress"), self.runs("completed"), self.pr, {}]
        refresh(self.pr)
        self.assertEqual(
            self.api.call_args_list,
            [
                call(self.list_runs),
                call(self.list_runs),
                call("pulls/99"),
                self.rerun,
            ],
        )
        self.sleep.assert_called_once()

    def test_current_head_is_checked_even_for_completed_run(self):
        self.api.side_effect = [self.runs("completed"), self.pr, {}]
        refresh(self.pr)
        self.assertEqual(self.api.call_args_list, [call(self.list_runs), call("pulls/99"), self.rerun])
        self.sleep.assert_not_called()

    def test_queued_or_replaced_run_uses_latest_matching_run(self):
        self.api.side_effect = [
            self.runs("queued", 41),
            self.runs("in_progress"),
            self.runs("completed"),
            self.pr,
            {},
        ]
        refresh(self.pr)
        self.assertEqual(self.api.call_args_list[-2:], [call("pulls/99"), self.rerun])
        self.assertEqual(self.sleep.call_count, 2)

    def test_no_rerun_for_new_head_or_unrelated_task(self):
        for update in (
            {"head": {"sha": "def"}},
            {"state": "closed"},
            {"body": "Closes #7"},
            {"base": {"ref": "dev"}},
        ):
            with self.subTest(update=update):
                self.api.reset_mock()
                self.api.side_effect = [
                    self.runs("in_progress"),
                    self.runs("completed"),
                    self.pr | update,
                ]
                refresh(self.pr)
                self.assertEqual(
                    self.api.call_args_list,
                    [call(self.list_runs), call(self.list_runs), call("pulls/99")],
                )

    def test_unrelated_runs_are_never_restarted(self):
        self.api.return_value = {"workflow_runs": self.runs("completed")["workflow_runs"][:1]}
        with self.assertRaisesRegex(RuntimeError, "#99"):
            refresh(self.pr)
        self.assertEqual(self.api.call_args_list, [call(self.list_runs)] * 4)

    def test_long_running_check_fails_visibly_without_premature_rerun(self):
        self.api.return_value = self.runs("in_progress")
        with self.assertRaisesRegex(TimeoutError, "#99"):
            refresh(self.pr)
        self.assertNotIn(self.rerun, self.api.call_args_list)
        self.assertGreater(self.sleep.call_count, 0)
