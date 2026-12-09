#!/usr/bin/env bash
set -euo pipefail

# Safely publish refactored DressWell code to MXH814/DressWell via Pull Request
# (respecting `main` branch protection + required `repository-checks`), then merge
# to trigger automatic Volcano Engine AIDAP deployment.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TARGET_REMOTE_NAME="${DRESSWELL_REMOTE:-dresswell}"
TARGET_REPO_SLUG="${DRESSWELL_REPO_SLUG:-MXH814/DressWell}"
TARGET_REPO_URL="${DRESSWELL_REPO_URL:-git@github.com:${TARGET_REPO_SLUG}.git}"
BASE_BRANCH="${DRESSWELL_BASE_BRANCH:-main}"
RELEASE_BRANCH="${DRESSWELL_RELEASE_BRANCH:-feat/aidap-app-migration-$(date '+%Y%m%d-%H%M')}"

cd "$ROOT_DIR"

if ! git remote get-url "$TARGET_REMOTE_NAME" >/dev/null 2>&1; then
  git remote add "$TARGET_REMOTE_NAME" "$TARGET_REPO_URL"
else
  git remote set-url "$TARGET_REMOTE_NAME" "$TARGET_REPO_URL"
fi

echo "[push-to-dresswell] Fetching $TARGET_REMOTE_NAME/$BASE_BRANCH..."
git fetch "$TARGET_REMOTE_NAME" "$BASE_BRANCH"

git checkout -B "$RELEASE_BRANCH"

if ! git merge-base HEAD "$TARGET_REMOTE_NAME/$BASE_BRANCH" >/dev/null 2>&1; then
  echo "[push-to-dresswell] Merging history from $TARGET_REMOTE_NAME/$BASE_BRANCH (preserving course docs & checks)..."
  git merge "$TARGET_REMOTE_NAME/$BASE_BRANCH" --allow-unrelated-histories --no-edit -X ours
  for req_path in README.md docs/course.md docs/research-plan.md .github/workflows/check.yml .github/scripts/check_docs.py .github/scripts/test_check_docs.py; do
    if [[ ! -f "$req_path" ]]; then
      git checkout "$TARGET_REMOTE_NAME/$BASE_BRANCH" -- "$req_path" 2>/dev/null || true
    fi
  done
  if ! git diff --cached --quiet || ! git diff --quiet; then
    git add README.md docs .github/workflows/check.yml .github/scripts 2>/dev/null || true
    git commit -m "chore(repo): preserve DressWell course docs and repository checks" || true
  fi
fi

if [[ -f .github/scripts/check_docs.py ]]; then
  echo "[push-to-dresswell] Validating Markdown links via check_docs.py..."
  python3 .github/scripts/check_docs.py
fi

echo "[push-to-dresswell] Pushing branch $RELEASE_BRANCH to $TARGET_REPO_SLUG..."
git push -u "$TARGET_REMOTE_NAME" "$RELEASE_BRANCH"

PR_URL="$(gh pr create -R "$TARGET_REPO_SLUG" \
  --base "$BASE_BRANCH" \
  --head "$RELEASE_BRANCH" \
  --title "feat(dresswell): migrate application to Volcano Engine AIDAP" \
  --body "Migrates refactored DressWell backend, web portal, and Flutter client onto Volcano Engine AIDAP and triggers automatic cloud deployment.")"

echo "[push-to-dresswell] Created PR: $PR_URL"
echo "[push-to-dresswell] Waiting for required checks and merging..."
gh pr checks "$PR_URL" --watch
if gh pr merge "$PR_URL" --merge --delete-branch 2>/dev/null; then
  echo "[push-to-dresswell] Merged into $BASE_BRANCH! Automatic AIDAP deployment is now running."
else
  gh pr merge "$PR_URL" --merge --auto --delete-branch 2>/dev/null || true
  echo "[push-to-dresswell] PR checks passed! Once 1 collaborator approves $PR_URL, merging into $BASE_BRANCH will automatically trigger AIDAP deployment."
fi
