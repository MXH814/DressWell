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
  local id runtime
  runtime="${VEFAAS_API_RUNTIME:-native-node24/v1}"
  id="$(aidap_api_function_id "$@")" || return 1
  if [[ -z "$id" ]]; then
    echo "Creating veFaaS Webserver function dresswell-api (runtime=$runtime)..." >&2
    # Another deployment can create the same function between list and create.
    ve vefaas CreateFunction "$@" --Name dresswell-api --Runtime "$runtime" \
      --Port 8000 --Command "bash ./run.sh" --MemoryMB 2048 --CpuMilli 1000 \
      --CpuStrategy request --RequestTimeout 60 >/dev/null ||
      echo "CreateFunction failed; checking for an existing function." >&2
    id="$(aidap_api_function_id "$@")" || return 1
  fi
  if [[ -z "$id" ]]; then
    echo "::error::Cannot deploy dresswell-api without a veFaaS function ID." >&2
    return 1
  fi
  printf '%s\n' "$id"
}

aidap_upload_api_zip() {
  local zip_path="$1"
  shift
  local tos_json outer_url inner_url
  tos_json="$(
    ve vefaas GenTempTosObjectUrl "$@" \
      --version 2021-03-03 --method POST --force --body '{}'
  )" || return 1
  outer_url="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("Result",{}).get("OuterSourceLocation",""))' <<<"$tos_json")"
  inner_url="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("Result",{}).get("InnerSourceLocation",""))' <<<"$tos_json")"
  if [[ -z "$outer_url" || -z "$inner_url" ]]; then
    echo "::error::veFaaS GenTempTosObjectUrl did not return upload URLs." >&2
    return 1
  fi
  curl --silent --show-error --fail -X PUT --upload-file "$zip_path" "$outer_url" >/dev/null || return 1
  printf '%s\n' "$inner_url"
}

aidap_wait_api_release() {
  local func_id="$1"
  shift
  local max_attempts="${VEFAAS_RELEASE_POLL_ATTEMPTS:-45}"
  local sleep_seconds="${VEFAAS_RELEASE_POLL_SECONDS:-4}"
  local attempt status_json status message
  for attempt in $(seq 1 "$max_attempts"); do
    status_json="$(ve vefaas GetReleaseStatus "$@" --FunctionId "$func_id")" || return 1
    status="$(python3 -c 'import json,sys; print((json.load(sys.stdin).get("Result",{}).get("Status") or "").lower())' <<<"$status_json")"
    message="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("Result",{}).get("StatusMessage") or "")' <<<"$status_json")"
    echo "  Release check $attempt/$max_attempts -> status=$status" >&2
    if [[ "$status" == "done" || "$status" == "succeeded" || "$status" == "success" ]]; then
      return 0
    fi
    if [[ "$status" == "failed" || "$status" == "aborted" || "$status" == "timeout" ]]; then
      echo "::error::veFaaS release for $func_id failed ($status): $message" >&2
      return 1
    fi
    sleep "$sleep_seconds"
  done
  echo "::error::Timed out waiting for veFaaS release of $func_id." >&2
  return 1
}

aidap_apig_running_gateway_id() {
  local gw_name="$1"
  shift
  ve apig ListGateways "$@" | python3 -c '
import json, sys
target = sys.argv[1]
items = json.load(sys.stdin).get("Result", {}).get("Items") or []
for gw in items:
    if gw.get("Name") == target and gw.get("Status") == "Running":
        print(gw.get("Id") or "")
        break
' "$gw_name"
}

aidap_apig_service_domain_from_json() {
  python3 -c '
import json, sys

data = json.load(sys.stdin)
result = data.get("Result") or {}
svc = result.get("GatewayService") or result
candidates = []

def collect(obj):
    if isinstance(obj, str) and obj.strip():
        candidates.append(obj.strip())
    elif isinstance(obj, dict):
        for key in ("Domain", "PublicDomain", "DefaultDomain", "Host", "Url", "URL"):
            val = obj.get(key)
            if isinstance(val, str) and val.strip():
                candidates.append(val.strip())
        for key in ("Domains", "DomainList", "CustomDomains", "DefaultDomains"):
            val = obj.get(key)
            if isinstance(val, list):
                for item in val:
                    collect(item)
    elif isinstance(obj, list):
        for item in obj:
            collect(item)

collect(svc.get("Domains"))
collect(svc.get("DomainSpec"))
collect(svc.get("DefaultDomain"))
collect(svc.get("CustomDomains"))
collect(svc)

# Prefer public non-private domains and https.
filtered = []
for raw in candidates:
    host = raw
    scheme = "https"
    if "://" in host:
        scheme, host = host.split("://", 1)
    host = host.split("/", 1)[0].strip()
    if not host or "." not in host or " " in host:
        continue
    if host.endswith(".ivolces.com") or host.startswith("10.") or host.startswith("172.") or host.startswith("192.168."):
        continue
    filtered.append(f"{scheme}://{host}")

print(filtered[0] if filtered else "")
'
}

aidap_ensure_apig_binding() {
  local func_id="$1"
  local gw_name="$2"
  local region="$3"
  local vpc_id="$4"
  local subnet_id="$5"
  shift 5

  local gw_id svc_id upstream_id route_id attempt status
  gw_id="$(aidap_apig_running_gateway_id "$gw_name" "$@")" || return 1

  if [[ -z "$gw_id" && -n "$vpc_id" && -n "$subnet_id" ]]; then
    echo "  Creating Serverless APIG gateway '$gw_name'..." >&2
    local create_err
    if ! create_err="$(
      ve apig CreateGateway "$@" --body "$(python3 -c 'import json,sys; print(json.dumps({
        "Name": sys.argv[1],
        "Region": sys.argv[2],
        "Type": "serverless",
        "Comments": "DressWell Serverless API Gateway",
        "NetworkSpec": {"VpcId": sys.argv[3], "SubnetIds": [sys.argv[4]]},
      }))' "$gw_name" "$region" "$vpc_id" "$subnet_id")" 2>&1
    )"; then
      echo "::warning::Could not create Serverless APIG gateway '$gw_name': $create_err" >&2
      return 1
    fi
    for attempt in $(seq 1 "${APIG_GATEWAY_POLL_ATTEMPTS:-30}"); do
      gw_id="$(aidap_apig_running_gateway_id "$gw_name" "$@")" || true
      if [[ -n "$gw_id" ]]; then
        break
      fi
      sleep "${APIG_GATEWAY_POLL_SECONDS:-6}"
    done
  fi

  if [[ -z "$gw_id" ]]; then
    echo "::warning::No running APIG gateway '$gw_name' available for veFaaS function $func_id." >&2
    return 1
  fi

  local svc_name="dresswell-api-service"
  local upstream_name="dresswell-api"
  local route_name="dresswell-api-root"

  svc_id="$(
    ve apig ListGatewayServices "$@" --GatewayId "$gw_id" | python3 -c '
import json, sys
want = sys.argv[1]
items = json.load(sys.stdin).get("Result", {}).get("Items") or []
for item in items:
    if item.get("Name") == want or item.get("ServiceName") == want:
        print(item.get("Id") or "")
        break
' "$svc_name"
  )" || return 1
  if [[ -z "$svc_id" ]]; then
    svc_id="$(
      ve apig CreateGatewayService "$@" --body "$(python3 -c 'import json,sys; print(json.dumps({
        "ServiceName": sys.argv[1],
        "GatewayId": sys.argv[2],
        "AuthSpec": {"Enable": False},
        "Protocol": ["HTTP", "HTTPS"],
        "DomainType": "DefaultDomain",
      }))' "$svc_name" "$gw_id")" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("Result",{}).get("Id",""))'
    )" || return 1
  fi
  if [[ -z "$svc_id" ]]; then
    echo "::error::Failed to obtain APIG GatewayService ID on gateway $gw_id." >&2
    return 1
  fi

  upstream_id="$(
    ve apig ListUpstreams "$@" --GatewayId "$gw_id" | python3 -c '
import json, sys
want = sys.argv[1]
items = json.load(sys.stdin).get("Result", {}).get("Items") or []
for item in items:
    if item.get("Name") == want:
        print(item.get("Id") or "")
        break
' "$upstream_name"
  )" || return 1
  if [[ -z "$upstream_id" ]]; then
    upstream_id="$(
      ve apig CreateUpstream "$@" --body "$(python3 -c 'import json,sys; print(json.dumps({
        "Name": sys.argv[1],
        "GatewayId": sys.argv[2],
        "SourceType": "VeFaas",
        "UpstreamSpec": {"VeFaas": {"FunctionId": sys.argv[3]}},
      }))' "$upstream_name" "$gw_id" "$func_id")" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("Result",{}).get("Id",""))'
    )" || return 1
  fi
  if [[ -z "$upstream_id" ]]; then
    echo "::error::Failed to obtain APIG VeFaas Upstream ID on gateway $gw_id." >&2
    return 1
  fi

  route_id="$(
    ve apig20221112 ListRoutes "$@" --GatewayId "$gw_id" --ServiceId "$svc_id" | python3 -c '
import json, sys
want = sys.argv[1]
items = json.load(sys.stdin).get("Result", {}).get("Items") or []
for item in items:
    if item.get("Name") == want:
        print(item.get("Id") or "")
        break
' "$route_name"
  )" || return 1
  if [[ -z "$route_id" ]]; then
    route_id="$(
      ve apig20221112 CreateRoute "$@" --body "$(python3 -c 'import json,sys; print(json.dumps({
        "Name": sys.argv[1],
        "ServiceId": sys.argv[2],
        "Enable": True,
        "UpstreamList": [{"Type": "VeFaas", "UpstreamId": sys.argv[3], "Weight": 100}],
        "MatchRule": {
          "Method": ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
          "Path": {"MatchType": "Prefix", "MatchContent": "/"},
        },
        "AdvancedSetting": {
          "TimeoutSetting": {"Enable": True, "Timeout": 60},
          "CorsPolicySetting": {"Enable": False},
        },
      }))' "$route_name" "$svc_id" "$upstream_id")" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("Result",{}).get("Id",""))'
    )" || return 1
  fi

  local svc_detail public_root
  svc_detail="$(ve apig GetGatewayService "$@" --Id "$svc_id")" || return 1
  public_root="$(aidap_apig_service_domain_from_json <<<"$svc_detail")"
  if [[ -z "$public_root" ]]; then
    echo "::error::APIG GatewayService $svc_id did not expose a public default domain." >&2
    return 1
  fi
  printf '%s\n' "$public_root"
}
