#!/usr/bin/env bash
set -euo pipefail

# Install Volcano Engine CLIs (`byted-supabase-cli` + `ve`) with checksum verification
# and check non-interactive AK/SK authentication when running in CI.

source "$(dirname "${BASH_SOURCE[0]}")/cli.sh"

INSTALL_DIR="${VE_INSTALL_DIR:-$HOME/.local/bin}"
VE_VERSION="${VE_VERSION:-2.0.2}"
VE_BASE_URL="${VOLCENGINE_CLI_DOWNLOAD_BASE_URL:-https://cloudcache.volccdn.com/ve}"
REGION="${AIDAP_REGION:-cn-beijing}"
WORKSPACE_ID="${AIDAP_WORKSPACE_ID:-dandy-ivy-2dcdf546}"
PROFILE_NAME="${VOLC_PROFILE_NAME:-dresswell-ci}"

mkdir -p "$INSTALL_DIR"
export PATH="$INSTALL_DIR:$PATH"

if ! command -v byted-supabase-cli >/dev/null 2>&1; then
  echo "[install-volc-clis] Installing @byted-supabase/cli..."
  npm install -g @byted-supabase/cli@0.1.39
fi

if ! command -v ve >/dev/null 2>&1; then
  OS_RAW="$(uname -s)"
  ARCH_RAW="$(uname -m)"
  case "$OS_RAW" in
    Darwin) OS_NAME="darwin" ;;
    Linux) OS_NAME="linux" ;;
    *) echo "Unsupported OS: $OS_RAW" >&2; exit 1 ;;
  esac
  case "$ARCH_RAW" in
    x86_64|amd64) ARCH_NAME="amd64" ;;
    aarch64|arm64) ARCH_NAME="arm64" ;;
    *) echo "Unsupported CPU architecture: $ARCH_RAW" >&2; exit 1 ;;
  esac

  ARCHIVE="volcengine-cli_${VE_VERSION}_${OS_NAME}_${ARCH_NAME}.zip"
  SUMS="volcengine-cli_${VE_VERSION}_SHA256SUMS"
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' EXIT

  echo "[install-volc-clis] Downloading $ARCHIVE..."
  curl -fsSL --retry 3 -o "$TMP_DIR/$ARCHIVE" "$VE_BASE_URL/v${VE_VERSION}/$ARCHIVE"
  curl -fsSL --retry 3 -o "$TMP_DIR/$SUMS" "$VE_BASE_URL/v${VE_VERSION}/$SUMS"

  EXPECTED_SHA="$(awk -v want="$ARCHIVE" '$2 == want || $2 == "*"want { print tolower($1); exit }' "$TMP_DIR/$SUMS")"
  if command -v sha256sum >/dev/null 2>&1; then
    ACTUAL_SHA="$(sha256sum "$TMP_DIR/$ARCHIVE" | awk '{print tolower($1)}')"
  else
    ACTUAL_SHA="$(shasum -a 256 "$TMP_DIR/$ARCHIVE" | awk '{print tolower($1)}')"
  fi
  if [[ -z "$EXPECTED_SHA" || "$EXPECTED_SHA" != "$ACTUAL_SHA" ]]; then
    echo "Checksum verification failed for $ARCHIVE" >&2
    exit 1
  fi

  python3 -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$TMP_DIR/$ARCHIVE" "$TMP_DIR/out"
  install -m 0755 "$TMP_DIR/out/ve" "$INSTALL_DIR/ve"
fi

echo "[install-volc-clis] byted-supabase-cli: $(byted-supabase-cli --version 2>/dev/null || echo installed)"
echo "[install-volc-clis] ve: $(ve --version)"

if [[ -n "${VOLCENGINE_ACCESS_KEY:-}" && -n "${VOLCENGINE_SECRET_KEY:-}" ]]; then
  ve configure set \
    --profile "$PROFILE_NAME" \
    --mode ak \
    --region "$REGION" \
    --access-key "$VOLCENGINE_ACCESS_KEY" \
    --secret-key "$VOLCENGINE_SECRET_KEY" >/dev/null
  ve configure profile --profile "$PROFILE_NAME" >/dev/null 2>&1 || true

  # The runner has no linked branch yet. Use the workspace ID and environment credentials.
  (
    unlinked_dir="$(mktemp -d)"
    trap 'rm -rf "$unlinked_dir"' EXIT
    started_at="$(python3 -c 'import time; print(time.monotonic_ns())')"
    if ! VOLCENGINE_REGION="$REGION" aidap_cli branches list \
      --workspace-id "$WORKSPACE_ID" --region "$REGION" --workdir "$unlinked_dir" -o json >/dev/null; then
      echo "[install-volc-clis] Could not list branches in workspace '$WORKSPACE_ID' using the CI credentials." >&2
      exit 1
    fi
    elapsed_ms="$(python3 -c 'import sys, time; print((time.monotonic_ns() - int(sys.argv[1])) // 1000000)' "$started_at")"
    echo "[install-volc-clis] Verified AIDAP workspace access (${elapsed_ms} ms)."
  )

  VOLCENGINE_REGION="$REGION" ve vefaas login --region "$REGION" >/dev/null 2>&1 || true
  echo "[install-volc-clis] Configured CLI profile '$PROFILE_NAME' in region '$REGION'."
fi
