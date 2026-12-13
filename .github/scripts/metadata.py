"""Use the trusted default branch to manage metadata only."""

import json
import os
import time
from pathlib import Path
from policy import api, issue_errors, links, milestone, pages

POLL_SECONDS = 20
MAX_WAIT_SECONDS = 30 * 60


def inherit(pr, task):
    if not milestone(pr) and milestone(task) and "pull_request" not in task:
        api(f"issues/{pr['number']}", {"milestone": milestone(task)}, "PATCH")


def refresh(pr):
    """Wait for the latest matching check, then revalidate its target before rerunning."""
    number = pr["number"]
    sha = pr["head"]["sha"]
    path = f"actions/workflows/check.yml/runs?event=pull_request&head_sha={sha}&per_page=100"
    # An active run may already have read the old Issue data. Never rerun an
    # older completed attempt while a newer attempt is queued or running.
    for elapsed in range(0, MAX_WAIT_SECONDS + 1, POLL_SECONDS):
        if elapsed:
            time.sleep(POLL_SECONDS)
        run = next(
            (
                r
                for r in api(path)["workflow_runs"]
                if any(p["number"] == number for p in r["pull_requests"])
            ),
            None,
        )
        if run is None:
            # Allow the initial PR check a minute to appear in the runs API.
            if elapsed < 60:
                continue
            raise RuntimeError(f"No matching check for PR #{number}. Check the PR in Actions.")
        if run["status"] == "completed":
            break
    else:
        raise TimeoutError(f"Check still active for PR #{number}. Retry the metadata workflow.")

    current = api(f"pulls/{number}")
    if (
        current["state"] != "open"
        or current["head"]["sha"] != sha
        or current["base"]["ref"] != pr["base"]["ref"]
        or links(current["body"]) != links(pr["body"])
    ):
        print(f"PR #{number} changed. Skipping obsolete run {run['id']}.")
        return
    api(f"actions/runs/{run['id']}/rerun", {}, "POST")


def inspect_issue(issue):
    path = f"issues/{issue['number']}"
    errors = issue_errors(issue) if issue["state"] == "open" else []
    marked = any(label["name"] == "needs-info" for label in issue["labels"])
    if errors and not marked:
        api(path + "/labels", {"labels": ["needs-info"]})
    if not errors and marked:
        api(path + "/labels/needs-info", method="DELETE")
    marker = "<!-- dresswell-issue-check -->"
    existing = next(
        (
            c
            for c in pages(path + "/comments")
            if c["user"]["login"] == "github-actions[bot]" and (c["body"] or "").startswith(marker)
        ),
        None,
    )
    if errors:
        message = "请补充以下任务信息，补齐后自动移除 needs-info 标签。\n\n- " + "\n- ".join(errors)
    elif issue["state"] == "open":
        message = "任务信息已补齐。"
    else:
        message = "任务已关闭，停止缺项提示。"
    body = marker + "\n" + message
    if existing and existing["body"] != body:
        api(f"issues/comments/{existing['id']}", {"body": body}, "PATCH")
    elif not existing and errors:
        api(path + "/comments", {"body": body})
    for pr in pages("pulls?state=open&base=main"):
        if links(pr["body"]) == [issue["number"]]:
            inherit(pr, issue)
            refresh(pr)


if __name__ == "__main__":
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    if "issue" in event:
        inspect_issue(api(f"issues/{event['issue']['number']}"))
    else:
        pr = api(f"pulls/{event['number']}")
        refs = links(pr["body"])
        if len(refs) == 1:
            inherit(pr, api(f"issues/{refs[0]}"))
