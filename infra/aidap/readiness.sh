#!/usr/bin/env bash

# These gates are shared by bootstrap-cloud.sh and its CI regression checks.
aidap_branch_status() {
  python3 -c '
import json, sys

branches = json.load(sys.stdin)
if isinstance(branches, dict):
    branches = branches.get("branches", [])
target_id = sys.argv[1]
for branch in branches:
    if branch.get("BranchId") == target_id:
        print(branch.get("BranchStatus") or branch.get("status") or "Unknown")
        break
else:
    print("NotFound")
' "$1"
}

aidap_target_ready() {
  [[ "$1" == "Running" && ( "$2" == "Running" || "$2" == "Ready" || "$2" == "Active" ) ]]
}

aidap_probe_http() {
  local code
  if code="$(curl --silent --show-error --connect-timeout 5 --max-time 20 \
    --output /dev/null --write-out '%{http_code}' "$1")"; then
    printf '%s\n' "$code"
  else
    printf '000\n'
  fi
}

aidap_validate_upstream() {
  python3 - "$1" <<'PYTHON'
import os, sys
from urllib.parse import urlsplit

raw = os.getenv("UPSTREAM_API_BASE_URL", "")
try:
    url = urlsplit(raw)
    gateway = urlsplit(sys.argv[1])
    def endpoint(value):
        return value.hostname, value.port or (443 if value.scheme == "https" else 80)
    valid = (url.scheme in ("https", "http") and url.hostname and url.username is None
             and not url.query and not url.fragment and not url.path.rstrip("/").endswith("/api/v1")
             and not any(c.isspace() for c in raw)
             and endpoint(url) != endpoint(gateway))
except ValueError:
    valid = False
if not valid:
    raise SystemExit("::error::Set UPSTREAM_API_BASE_URL to a separate API service root without /api/v1.")
PYTHON
}

aidap_verify_public_examples() {
  curl --silent --show-error --fail --connect-timeout 5 --max-time 20 \
    "$1/api/v1/public/examples" | python3 -c '
import json, sys
try:
    result = json.load(sys.stdin)
    items = result["data"]["items"]
    valid = (result["success"] is True and isinstance(items, list)
             and any(item.get("exampleId") == "everyday-denim"
                     and isinstance(item.get("slots"), list) and item["slots"] for item in items))
except (ValueError, KeyError, TypeError, AttributeError):
    valid = False
if not valid:
    raise SystemExit("::error::Gateway did not return the DressWell public outfit example.")
'
}

# Separate gateway forwarding target (`UPSTREAM_API_BASE_URL`) from managed veFaaS publishing
# (`DEPLOY_VEFAAS_API=true`). Pure AIDAP Edge and external pre-hosted upstream URLs both skip veFaaS.
aidap_should_deploy_vefaas() {
  local deploy_mode="$1"
  local upstream_url="${2:-}"
  local deploy_vefaas="${3:-false}"
  local os_name="${4:-$(uname -s)}"
  local bundle_path="${5:-}"
  [[ "$deploy_mode" == full && "$deploy_vefaas" == "true" && -n "$upstream_url" && "$os_name" == Linux && -f "$bundle_path" ]]
}

aidap_verify_endpoints() {
  local base_url="$1" edge_url api_url edge_code api_code
  edge_url="$base_url/functions/v1/aidap-health"
  api_url="$base_url/api/v1/health/ready"
  edge_code="$(aidap_probe_http "$edge_url")"
  api_code="$(aidap_probe_http "$api_url")"
  printf '  GET %s -> HTTP %s\n  GET %s -> HTTP %s\n' \
    "$edge_url" "$edge_code" "$api_url" "$api_code"

  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    printf -- '- **Edge health**: HTTP %s\n- **API readiness**: HTTP %s\n' \
      "$edge_code" "$api_code" >>"$GITHUB_STEP_SUMMARY"
  fi

  if [[ "$edge_code" != "200" || "$api_code" != "200" ]]; then
    printf '::error::AIDAP readiness failed (Edge HTTP %s, API HTTP %s).\n' \
      "$edge_code" "$api_code" >&2
    return 1
  fi
  if [[ "${2:-infra}" == full ]]; then
    aidap_verify_public_examples "$base_url" || return 1
    echo "  GET /api/v1/public/examples -> verified DressWell API response"
  fi
}
