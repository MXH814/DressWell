#!/usr/bin/env bash

# On an unlinked runner any one of these variables puts CLI 0.1.39 into Solo
# mode, hiding workspace commands. Only isolate the management subprocess.
aidap_cli() {
  env -u SUPABASE_URL -u SUPABASE_ANON_KEY -u SUPABASE_SERVICE_ROLE_KEY \
    byted-supabase-cli "$@"
}

aidap_api_function_id() {
  ve vefaas ListFunctions "$@" | python3 -c '
import json, sys
items = json.load(sys.stdin)["Result"]["Items"] or []
for fn in items:
    if fn.get("Name") == "dresswell-api":
        print(fn.get("Id") or "")
        break
'
}

aidap_ensure_api_function() {
  local id
  id="$(aidap_api_function_id "$@")" || return 1
  if [[ -z "$id" ]]; then
    echo "Creating veFaaS Webserver function dresswell-api..." >&2
    # Another deployment can create the same function between list and create.
    ve vefaas CreateFunction "$@" --Name dresswell-api --Runtime native/v1 \
      --Port 8000 --Command "bash ./run.sh" --MemoryMB 2048 --CpuMilli 1000 \
      --RequestTimeout 60 --SourceType zip >/dev/null ||
      echo "CreateFunction failed; checking for an existing function." >&2
    id="$(aidap_api_function_id "$@")" || return 1
  fi
  if [[ -z "$id" ]]; then
    echo "::error::Cannot deploy dresswell-api without a veFaaS function ID." >&2
    return 1
  fi
  printf '%s\n' "$id"
}
