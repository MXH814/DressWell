"""Use the trusted default branch to manage metadata only."""

import json
import os
from pathlib import Path
from policy import api, issue_errors, links, milestone, pages


def inherit(pr, task):
    if not milestone(pr) and milestone(task) and "pull_request" not in task:
        api(f"issues/{pr['number']}", {"milestone": milestone(task)}, "PATCH")


def refresh(pr):
    sha = pr["head"]["sha"]
    runs = api(f"actions/workflows/check.yml/runs?event=pull_request&head_sha={sha}&per_page=100")
    for run in runs["workflow_runs"]:
        if not any(p["number"] == pr["number"] for p in run["pull_requests"]):
            continue
        if run["status"] == "completed":
            api(f"actions/runs/{run['id']}/rerun", {}, "POST")
        return
    print(f"::warning::No matching PR run for #{pr['number']}. Check the PR manually.")


def inspect_issue(issue):
    path = f"issues/{issue['number']}"
    errors = issue_errors(issue) if issue["state"] == "open" else []
    marked = any(label["name"] == "needs-info" for label in issue["labels"])
    if errors and not marked:
        api(path + "/labels", {"labels": ["needs-info"]})
    if errors:
        marker = "<!-- dresswell-issue-check -->"
        if not any(
            c["user"]["login"] == "github-actions[bot]" and marker in c["body"]
            for c in pages(path + "/comments")
        ):
            api(
                path + "/comments",
                {
                    "body": marker
                    + "\n请补充以下任务信息，补齐后自动移除 needs-info 标签。\n\n- "
                    + "\n- ".join(errors)
                },
            )
    elif marked:
        api(path + "/labels/needs-info", method="DELETE")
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
