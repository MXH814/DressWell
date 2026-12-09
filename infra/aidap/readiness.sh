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
}
