#!/usr/bin/env bash
set -euo pipefail

# Safely sync refactored DressWell code to git@github.com:MXH814/DressWell.git
# while preserving MXH814/DressWell's existing `docs/` & `data/` history (never force-overwriting).

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TARGET_REMOTE_NAME="${DRESSWELL_REMOTE:-dresswell}"
TARGET_REPO_URL="${DRESSWELL_REPO_URL:-https://github.com/MXH814/DressWell.git}"
TARGET_BRANCH="${DRESSWELL_BRANCH:-main}"

cd "$ROOT_DIR"

if ! git remote get-url "$TARGET_REMOTE_NAME" >/dev/null 2>&1; then
  git remote add "$TARGET_REMOTE_NAME" "$TARGET_REPO_URL"
else
  git remote set-url "$TARGET_REMOTE_NAME" "$TARGET_REPO_URL"
fi

echo "[push-to-dresswell] Fetching $TARGET_REMOTE_NAME/$TARGET_BRANCH..."
git fetch "$TARGET_REMOTE_NAME" "$TARGET_BRANCH"

if ! git merge-base HEAD "$TARGET_REMOTE_NAME/$TARGET_BRANCH" >/dev/null 2>&1; then
  echo "[push-to-dresswell] Merging unrelated history from $TARGET_REMOTE_NAME/$TARGET_BRANCH (preserving docs/ & check.yml)..."
  git merge "$TARGET_REMOTE_NAME/$TARGET_BRANCH" --allow-unrelated-histories --no-edit -X ours
  # Ensure required course documents from MXH814/DressWell exist
  for req_path in docs/course.md docs/research-plan.md .github/workflows/check.yml .github/scripts/check_docs.py .github/scripts/test_check_docs.py; do
    if [[ ! -f "$req_path" ]]; then
      git checkout "$TARGET_REMOTE_NAME/$TARGET_BRANCH" -- "$req_path" 2>/dev/null || true
    fi
  done
  if ! git diff --cached --quiet || ! git diff --quiet; then
    git add docs .github/workflows/check.yml .github/scripts 2>/dev/null || true
    git commit -m "chore(repo): preserve DressWell course docs and repository checks" || true
  fi
fi

if [[ -f .github/scripts/check_docs.py ]]; then
  echo "[push-to-dresswell] Validating Markdown links via check_docs.py..."
  python3 .github/scripts/check_docs.py
fi

echo "[push-to-dresswell] Pushing HEAD to $TARGET_REMOTE_NAME/$TARGET_BRANCH..."
git push "$TARGET_REMOTE_NAME" "HEAD:$TARGET_BRANCH"
echo "[push-to-dresswell] Done! GitHub Actions workflow 'Deploy to Volcano Engine AIDAP' is now triggered."
