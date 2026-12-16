"""Read-only milestone and contribution snapshot, plus draft release notes."""

from collections import Counter
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path
import re
from policy import milestone, pages

TEAM = ("MXH814", "Chloeee-fish", "xieluyao60-coder", "yuyu-yu-yu", "fangluyang7-debug")


def safe(title):
    return re.sub(r"([\\\x60*_\[\]|])", r"\\\1", escape(" ".join(title.split())))[:200]


def report():
    now = datetime.now(timezone(timedelta(hours=8)))
    items = list(pages("issues?state=all"))
    issues = [i for i in items if "pull_request" not in i]
    prs = [i for i in items if i.get("pull_request", {}).get("merged_at")]
    opened = Counter(i["user"]["login"] for i in issues)
    merged = Counter(p["user"]["login"] for p in prs)
    changes = Counter(
        c["author"]["login"] for c in pages("commits?sha=main") if len(c["parents"]) < 2 and c["author"]
    )
    out = [
        f"# DressWell 进度 · {now:%Y-%m-%d %H:%M}（北京时间）",
        "",
        "按 GitHub 账号累计统计。提交仅计 main 上能识别作者的非合并提交。合入数按 PR 作者计，10 个为学期目标。",
        "",
        "| 成员 | 创建 Issue | 提交 | 合入 PR | 距 10 个还差 |",
        "|---|---:|---:|---:|---:|",
    ]
    for u in TEAM:
        out.append(f"| {u} | {opened[u]} | {changes[u]} | {merged[u]} | {max(0, 10 - merged[u])} |")
    out += [
        "",
        "## 里程碑",
        "",
        "完成数仅统计已关闭且未标为放弃的 Issue，包含过程任务。功能交付仍需验收。",
        "",
    ]
    notes = ["# 版本说明草稿", "", "按里程碑汇总已合入的 PR，发布前请核实实际交付内容与部署结果。"]
    for m in pages("milestones?state=all&sort=due_on&direction=asc"):
        rows = [
            i for i in issues if milestone(i) == m["number"] and i.get("state_reason") != "not_planned"
        ]
        todo = [i for i in rows if i["state"] == "open"]
        due = (m.get("due_on") or "")[:10]
        late = "（逾期）" if due and due < now.date().isoformat() and todo else ""
        title = safe(m["title"])
        out.append(
            f"- [{title}]({m['html_url']}) · {due or '未排期'}{late} · 完成 {len(rows) - len(todo)}/{len(rows)}"
        )
        notes += ["", "## " + title, ""]
        group = [p for p in prs if milestone(p) == m["number"]]
        notes += [f"- [#{p['number']}]({p['html_url']}) {safe(p['title'])}" for p in group] or [
            "暂无合入记录。"
        ]
    out += ["", "## 需要补充信息的开放任务", ""]
    out += [
        f"- [#{i['number']}]({i['html_url']}) {safe(i['title'])}"
        for i in issues
        if i["state"] == "open"
        and (
            not i["assignees"] or not milestone(i) or any(t["name"] == "needs-info" for t in i["labels"])
        )
    ] or ["无。"]
    return "\n".join(out) + "\n", "\n".join(notes) + "\n"


if __name__ == "__main__":
    import sys

    dest = Path(sys.argv[1])
    dest.mkdir(parents=True, exist_ok=True)
    summary, drafts = report()
    (dest / "progress.md").write_text(summary, encoding="utf-8")
    (dest / "release-notes.md").write_text(drafts, encoding="utf-8")
