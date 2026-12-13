"""Read-only checks. Never interpret user-supplied text as shell commands."""

import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

# Only these PRs were already open when #98 was created.
LEGACY = {69: 68, 71: 70, 78: 77, 91: 90, 95: 92, 96: 94, 97: 93}
BRANCH = re.compile(
    r"(?:feat|fix|docs|test|ci|chore|refactor|perf|build|codex)/([1-9]\d*)-[a-z0-9]+(?:-[a-z0-9]+)*"
)
TAGS = {"task", "bug", "documentation", "story", "change-request", "enhancement"}
CLOSE = re.compile(r"(?im)^[ \t]*(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)[ \t]+#([1-9]\d*)(?!\w)")
HEADINGS = ("关联 Issue 与变更目的", "验证方式与实际结果", "AI 参与与人工把关")


def api(path, payload=None, method=None):
    args = ["gh", "api", "repos/" + os.environ["GITHUB_REPOSITORY"] + "/" + path]
    if method:
        args += ["--method", method]
    if payload is not None:
        args += ["--input", "-"]
    data = subprocess.check_output(
        args, input=json.dumps(payload).encode() if payload is not None else None, timeout=60
    )
    return json.loads(data) if data.strip() else None


def pages(path):
    for page in range(1, 101):
        result = api(path + ("&" if "?" in path else "?") + f"per_page=100&page={page}")
        yield from result
        if len(result) < 100:
            return
    raise RuntimeError("Pagination limit exceeded")


def clean(body):
    text = re.sub(r"<!--.*?-->", "", body or "", flags=re.S)
    return re.sub(r"(?ms)^" + chr(96) * 3 + r".*?^" + chr(96) * 3 + r".*?$", "", text).replace("\r", "")


def links(body):
    return [int(n) for n in CLOSE.findall(clean(body))]


def milestone(item):
    return (item.get("milestone") or {}).get("number")


def issue_errors(item):
    if "pull_request" in item:
        return ["引用的编号是 PR，请填写任务 Issue"]
    errors = []
    if not item.get("assignees"):
        errors.append("缺少负责人 Assignees")
    if not milestone(item):
        errors.append("缺少里程碑 Milestone")
    tags = {x["name"] for x in item["labels"]}
    if not tags & TAGS:
        errors.append("缺少类型标签（task、bug、documentation、story、change-request 或 enhancement）")
    if not clean(item.get("body")).strip():
        errors.append("缺少任务说明")
    if "story" in tags and not all(
        k in clean(item["body"]).lower() for k in ("作为", "以便", "given", "when", "then")
    ):
        errors.append("故事需写清用户目标、价值和 Given/When/Then")
    return errors


def validate(pr, issue, commits):
    n = pr["number"]
    task = issue["number"]
    errors = issue_errors(issue)
    if issue["state"] != "open":
        errors.append("任务已关闭，请关联当前未完成的任务")
    if issue["created_at"] > pr["created_at"]:
        errors.append("任务晚于 PR，请先建 Issue 再开 PR")
    if milestone(pr) != milestone(issue):
        errors.append(f"PR 的 Milestone 应和 #{task} 一致")
    if links(pr["body"]) != [task]:
        errors.append("请用独立的一行 Closes #任务号 关联一个主任务")
    if n in LEGACY:
        if LEGACY[n] != task:
            errors.append("过渡 PR 与原任务不符")
        return errors
    match = BRANCH.fullmatch(pr["head"]["ref"])
    if not match or int(match[1]) != task:
        errors.append(f"请使用 feat/{task}-short-name 等分支名，编号应与任务一致")
    for c in commits:
        if len(c["parents"]) < 2 and c["commit"]["author"]["date"] < issue["created_at"]:
            errors.append("发现早于任务的开发提交 " + c["sha"][:8] + "，请核实来源，不要改写时间")
            break
    body = clean(pr["body"])
    if not re.search(rf"(?im)^Closes #{task}[ \t]*$", body):
        errors.append(f"请单独写一行 Closes #{task}")
    for h in HEADINGS:
        section = re.search(r"(?ms)^## " + re.escape(h) + r"[ \t]*\n(.*?)(?=^## |\Z)", body)
        if not section or not CLOSE.sub("", section[1]).strip():
            errors.append("请按 PR 模板填写 " + h)
    return errors


def check_pr(number):
    pr = api(f"pulls/{number}")
    refs = links(pr["body"])
    if len(refs) != 1:
        sys.exit("请在 PR 正文中填写一个 Closes #任务号，上层故事另写 Refs #编号。")
    issue = api(f"issues/{refs[0]}")
    # The metadata workflow may still be assigning the milestone.
    for _ in range(5):
        if milestone(pr) or not milestone(issue):
            break
        time.sleep(3)
        pr = api(f"pulls/{number}")
    commits = list(pages(f"pulls/{number}/commits"))
    if len(commits) != pr["commits"]:
        sys.exit("提交列表不完整，请拆分过大的 PR")
    errors = validate(pr, issue, commits)
    if errors:
        sys.exit("\n".join(errors))
    print(f"PR #{number} -> Issue #{refs[0]}, milestone {milestone(issue)}")


def scope(paths):
    common = {".github/workflows/check.yml", ".github/scripts/policy.py"}
    return {
        "client": any(
            p.startswith("client/") or p in common | {".github/workflows/client.yml"} for p in paths
        ),
        "aidap": any(
            p.startswith(("infra/aidap/", "supabase/", "services/api-server/"))
            or p in common | {".github/workflows/check-aidap.yml", ".github/workflows/deploy-aidap.yml"}
            for p in paths
        ),
    }


def git(*args):
    return subprocess.check_output(["git", *args]).decode("utf-8", "replace")


def changes(event):
    if "pull_request" in event:
        pr = event["pull_request"]
        diff = pr["base"]["sha"] + "..." + pr["head"]["sha"]
    else:
        old = event["before"]
        if set(old) == {"0"}:
            old = "origin/" + event["repository"]["default_branch"]
            diff = old + "..." + event["after"]
        else:
            diff = old + ".." + event["after"]
    try:
        return scope(git("diff", "--name-only", "--no-renames", "-z", diff).split("\0"))
    except subprocess.CalledProcessError:
        return {"client": True, "aidap": True}


def gate(results, flags):
    for name, job in results.items():
        expected = "skipped" if flags.get(name) == "false" else "success"
        if job["result"] != expected:
            raise ValueError(f"{name}: {job['result']}, expected {expected}")
    if set(results) != {"checks", "scope", "client", "aidap"} or any(
        flags.get(name) not in ("true", "false") for name in ("aidap", "client")
    ):
        raise ValueError("Incomplete quality gate")


if __name__ == "__main__":
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    if sys.argv[1] == "scope":
        with open(os.environ["GITHUB_OUTPUT"], "a") as output:
            for name, run in changes(event).items():
                print(f"{name}={str(run).lower()}", file=output)
    elif sys.argv[1] == "gate":
        jobs = json.loads(os.environ["RESULTS"])
        gate(jobs, jobs["scope"]["outputs"])
        if "pull_request" in event:
            check_pr(event["number"])
        elif os.environ["GITHUB_REF_TYPE"] == "branch":
            name = os.environ["GITHUB_REF_NAME"]
            if name != event["repository"]["default_branch"]:
                match = BRANCH.fullmatch(name)
                if not match and name not in (
                    "docs/client-api-contract",
                    "fix/aidap-shared-cli-profile",
                ):
                    sys.exit("分支格式应为 类型/任务号-简短说明")
                if match:
                    item = api("issues/" + match[1])
                    errors = issue_errors(item)
                    if item["state"] != "open" or errors:
                        sys.exit("请检查分支对应任务是否开放及信息是否完整 " + str(errors))
