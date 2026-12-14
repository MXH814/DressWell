"""Validate the SRS, story, class and sequence links without network access."""

import re
from pathlib import Path


def check(root=Path(".")):
    def read(file):
        return (root / file).read_text(encoding="utf-8")

    srs = re.findall(r"^\| (N?FR-\d+) \| (UC-\d+) \|", read("docs/requirements-srs.md"), re.M)
    classes = set(re.findall(r"^\s*class (\w+)", read("models/class-diagram.mmd"), re.M))
    seen, issues = set(), set()
    if not srs or len(set(srs)) != len(srs):
        raise ValueError("Empty or duplicate SRS rows")
    for line in read("docs/requirements-traceability.md").splitlines():
        if not line.startswith("| US-"):
            continue
        story, req, use, _, task, _, _, domain, sequence, state = map(
            str.strip, line.strip("|").split("|")
        )
        uc = "UC-" + story.removeprefix("US-")
        if (req, uc) not in srs or uc in seen or not use.startswith(f"[{uc}]("):
            raise ValueError(f"{story}: inconsistent or duplicate SRS mapping")
        seen.add(uc)
        ref = re.fullmatch(r"\[#(\d+)\]\(https://github\.com/MXH814/DressWell/issues/\1\)", task)
        if not ref or task in issues:
            raise ValueError(f"{story}: missing, mismatched or duplicate Issue link")
        issues.add(task)
        names = set(re.findall(r"\x60(\w+)\x60", domain))
        if not names or names - classes:
            raise ValueError(f"{story}: invalid domain classes {names - classes}")
        for cell in (domain, sequence, state):
            targets = re.findall(r"\(\.\./(models/[\w-]+\.mmd)\?plain=1#L(\d+)(?:-L(\d+))?\)", cell)
            if len(targets) != cell.count(".mmd"):
                raise ValueError(f"{story}: missing Mermaid line reference")
            for path, start, end in targets:
                src = read(path).splitlines()
                a, b = int(start), int(end or start)
                if not 1 <= a <= b <= len(src):
                    raise ValueError(f"{story}: invalid range {path}:{a}-{b}")
                if path.endswith("-sequence.mmd") and uc not in "\n".join(src[a - 1 : b]):
                    raise ValueError(f"{story}: missing {uc} in {path}:{a}-{b}")
    if len(seen) != len(srs):
        raise ValueError(f"Missing matrix entries: {set(u for _, u in srs) - seen}")
    print(f"Checked {len(seen)} use cases, {len(issues)} story links and {len(classes)} classes")


if __name__ == "__main__":
    check()
