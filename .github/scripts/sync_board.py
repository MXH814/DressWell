"""Sync the private course project from a trusted checkout via gh (project scope)."""

import argparse
import json
import re
import shutil
import os
import subprocess
from pathlib import Path

PROJECT = "PVT_kwHODsbprs4BsckH"
REPO = "MXH814/DressWell"
GH = (
    r"C:\Program Files\GitHub CLI\gh.exe"
    if os.name == "nt" and Path(r"C:\Program Files\GitHub CLI\gh.exe").is_file()
    else shutil.which("gh") or "gh"
)


def graphql(query):
    raw = subprocess.check_output([GH, "api", "graphql", "-f", "query=" + query], timeout=90)
    result = json.loads(raw)
    if result.get("errors"):
        raise RuntimeError(result["errors"][0]["message"])
    return result["data"]


def pages(field, fields, project=False):
    cursor = "null"
    prefix = (
        f'node(id:"{PROJECT}"){{... on ProjectV2 {{'
        if project
        else 'repository(owner:"MXH814",name:"DressWell"){'
    )
    while True:
        query = (
            prefix
            + field
            + "(first:100,after:"
            + cursor
            + "){nodes{"
            + fields
            + "} pageInfo{endCursor hasNextPage}}}"
        )
        data = graphql("query{" + query + ("}}" if project else "}"))
        page = data["node" if project else "repository"][field.split("(")[0]]
        yield from page["nodes"]
        if not page["pageInfo"]["hasNextPage"]:
            break
        cursor = json.dumps(page["pageInfo"]["endCursor"])


def batch(operations):
    for k in range(0, len(operations), 10):
        fields = [f"m{i}:{op}" for i, op in enumerate(operations[k : k + 10])]
        yield from graphql("mutation{" + " ".join(fields) + "}").values()


def sync(apply):
    field = graphql(
        'query{node(id:"'
        + PROJECT
        + '"){...on ProjectV2{field(name:"Status"){...on ProjectV2SingleSelectField{id options{id name}}}}}}'
    )["node"]["field"]
    choices = {o["name"]: o["id"] for o in field["options"]}
    cards = {
        x["content"]["id"]: x
        for x in pages(
            "items",
            """id isArchived
      content{...on Issue{id} ...on PullRequest{id}}
      status:fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}""",
            True,
        )
        if x.get("content") and "id" in x["content"]
    }
    issues = list(pages("issues", "id number state"))
    prs = list(pages("pullRequests", "id number body state isDraft reviewDecision headRefName"))
    active = {}
    status = {}
    priority = ["Todo", "In Progress", "In Review", "Changes Requested"]
    for pr in prs:
        if pr["state"] != "OPEN":
            status[pr["id"]] = "Done"
            continue
        value = (
            "Changes Requested"
            if pr["reviewDecision"] == "CHANGES_REQUESTED"
            else "In Progress"
            if pr["isDraft"]
            else "In Review"
        )
        status[pr["id"]] = value
        for ref in re.findall(
            r"(?im)^\s*(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)\s+#(\d+)\b", pr["body"] or ""
        ):
            number = int(ref)
            active[number] = max(active.get(number, "Todo"), value, key=priority.index)
    branches = json.loads(
        subprocess.check_output(
            [GH, "api", "--paginate", "--slurp", f"repos/{REPO}/branches?per_page=100"], timeout=90
        )
    )
    used = {p["headRefName"] for p in prs}
    for page in branches:
        for b in page:
            match = re.match(r"^[a-z]+/(\d+)-", b["name"])
            if match and b["name"] not in used:
                active.setdefault(int(match[1]), "In Progress")
    for issue in issues:
        old = (cards.get(issue["id"], {}).get("status") or {}).get("name")
        fallback = "In Progress" if old == "In Progress" else "Todo"
        status[issue["id"]] = (
            "Done" if issue["state"] == "CLOSED" else active.get(issue["number"], fallback)
        )
    if not set(status.values()) <= choices.keys():
        raise RuntimeError("Missing Status option")
    missing = [i for i in status if i not in cards]
    print(f"Tracked {len(status)}, missing {len(missing)}", flush=True)
    if apply:
        ops = [
            f'addProjectV2ItemById(input:{{projectId:"{PROJECT}",contentId:"{i}"}}){{item{{id content{{...on Issue{{id}} ...on PullRequest{{id}}}}}}}}'
            for i in missing
        ]
        for entry in batch(ops):
            card = entry["item"]
            cards[card["content"]["id"]] = card
    changes = []
    for key, target in status.items():
        card = cards.get(key)
        if not card or card.get("isArchived") or (card.get("status") or {}).get("name") == target:
            continue
        changes.append(
            'updateProjectV2ItemFieldValue(input:{projectId:"%s",itemId:"%s",fieldId:"%s",value:{singleSelectOptionId:"%s"}}){clientMutationId}'
            % (PROJECT, card["id"], field["id"], choices[target])
        )
    print(f"Status updates {len(changes)}", flush=True)
    if apply:
        list(batch(changes))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--log", type=Path)
    args = parser.parse_args()
    if args.log:
        import sys
        from datetime import datetime

        sys.stdout = sys.stderr = args.log.open("w", encoding="utf-8")
        print(datetime.now().isoformat(), flush=True)
    sync(args.apply)
    print("OK")
