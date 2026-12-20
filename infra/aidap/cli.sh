#!/usr/bin/env bash

# On an unlinked runner any one of these variables puts CLI 0.1.39 into Solo
# mode, hiding workspace commands. Only isolate the management subprocess.
aidap_cli() {
  env -u SUPABASE_URL -u SUPABASE_ANON_KEY -u SUPABASE_SERVICE_ROLE_KEY \
    byted-supabase-cli "$@"
}

aidap_api_function_record() {
  ve vefaas ListFunctions "$@" | python3 -c '
import json, sys
items = json.load(sys.stdin).get("Result", {}).get("Items") or []
for fn in items:
    if fn.get("Name") == "dresswell-api":
        print(json.dumps({
            "Id": fn.get("Id") or "",
            "Runtime": fn.get("Runtime") or "",
            "CpuStrategy": fn.get("CpuStrategy") or "",
        }))
        break
else:
    print("{}")
'
}

aidap_api_function_id() {
  aidap_api_function_record "$@" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("Id") or "")'
}

aidap_verify_api_function_spec() {
  local func_id="$1"
  local expected_runtime="$2"
  local expected_cpu_strategy="$3"
  local list_record="$4"
  shift 4

  local detail_json
  detail_json="$(ve vefaas GetFunction "$@" --Id "$func_id" 2>/dev/null || printf '%s\n' "$list_record")"
  python3 -c '
import json, sys

func_id, expected_runtime, expected_cpu_strategy, list_raw = sys.argv[1:5]
try:
    detail = json.load(sys.stdin)
except Exception:
    detail = {}
res = detail.get("Result") if isinstance(detail, dict) and isinstance(detail.get("Result"), dict) else detail
if not isinstance(res, dict):
    res = {}
try:
    listed = json.loads(list_raw) if list_raw else {}
except Exception:
    listed = {}

runtime = str(res.get("Runtime") or listed.get("Runtime") or "").strip()
cpu_strategy = str(res.get("CpuStrategy") if res.get("CpuStrategy") is not None else listed.get("CpuStrategy") or "").strip().lower()
want_cpu = expected_cpu_strategy.strip().lower()

errors = []
rt_display = runtime or "<empty>"
cpu_display = cpu_strategy or "<empty>"
if runtime != expected_runtime:
    errors.append(f"Runtime={rt_display!r} (expected {expected_runtime!r})")
# veFaaS CreateFunction with CpuStrategy="request" may return "" or "request" on readback;
# reject any explicit non-request policy such as "always" (and reject unknown non-empty strategies).
if want_cpu == "request":
    if cpu_strategy not in ("", "request"):
        errors.append(f"CpuStrategy={cpu_strategy!r} (expected request)")
elif cpu_strategy != want_cpu:
    errors.append(f"CpuStrategy={cpu_display!r} (expected {expected_cpu_strategy!r})")

if errors:
    sys.stderr.write(
        f"::error::Existing veFaaS function dresswell-api ({func_id}) does not match deployment spec: "
        + "; ".join(errors)
        + ". veFaaS UpdateFunction cannot change Runtime or CpuStrategy in place. "
        + f"Migration steps: (1) unbind/delete APIG triggers referencing {func_id}; "
        + f"(2) delete the legacy function (`ve vefaas DeleteFunction --Id {func_id}`); "
        + "(3) re-run this deployment so dresswell-api is recreated with "
        + f"Runtime={expected_runtime} and CpuStrategy={expected_cpu_strategy}.\n"
    )
    sys.exit(1)
' "$func_id" "$expected_runtime" "$expected_cpu_strategy" "$list_record" <<<"$detail_json"
}

aidap_ensure_api_function() {
  local record id runtime cpu_strategy
  runtime="${VEFAAS_API_RUNTIME:-native-node24/v1}"
  cpu_strategy="${VEFAAS_API_CPU_STRATEGY:-request}"
  record="$(aidap_api_function_record "$@")" || return 1
  id="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("Id") or "")' <<<"$record")"
  if [[ -z "$id" ]]; then
    echo "Creating veFaaS Webserver function dresswell-api (runtime=$runtime, cpuStrategy=$cpu_strategy)..." >&2
    # Another deployment can create the same function between list and create.
    ve vefaas CreateFunction "$@" --Name dresswell-api --Runtime "$runtime" \
      --Port 8000 --Command "bash ./run.sh" --MemoryMB 2048 --CpuMilli 1000 \
      --CpuStrategy "$cpu_strategy" --RequestTimeout 60 >/dev/null ||
      echo "CreateFunction failed; checking for an existing function." >&2
    record="$(aidap_api_function_record "$@")" || return 1
    id="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("Id") or "")' <<<"$record")"
  fi
  if [[ -z "$id" ]]; then
    echo "::error::Cannot deploy dresswell-api without a veFaaS function ID." >&2
    return 1
  fi
  aidap_verify_api_function_spec "$id" "$runtime" "$cpu_strategy" "$record" "$@" || return 1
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

aidap_apig_upstream_matches() {
  local expected_func_id="$1"
  python3 -c '
import json, sys

want_fn = sys.argv[1]
data = json.load(sys.stdin)
res = data.get("Result") if isinstance(data, dict) else {}
up = res.get("Upstream") if isinstance(res, dict) and isinstance(res.get("Upstream"), dict) else res
if not isinstance(up, dict):
    sys.exit(1)
source_type = str(up.get("SourceType") or "")
spec = up.get("UpstreamSpec") or {}
vefaas_spec = spec.get("VeFaas") if isinstance(spec, dict) else {}
actual_fn = str((vefaas_spec or {}).get("FunctionId") or "")
if source_type == "VeFaas" and actual_fn == want_fn:
    sys.exit(0)
st_display = source_type or "<empty>"
fn_display = actual_fn or "<empty>"
sys.stderr.write(
    f"APIG Upstream mismatch: SourceType={st_display}, FunctionId={fn_display} (expected VeFaas / {want_fn})\n"
)
sys.exit(1)
' "$expected_func_id"
}

aidap_apig_route_matches() {
  local expected_upstream_id="$1"
  python3 -c '
import json, sys

want_up = sys.argv[1]
want_methods = {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}
data = json.load(sys.stdin)
res = data.get("Result") if isinstance(data, dict) else {}
route = res.get("Route") if isinstance(res, dict) and isinstance(res.get("Route"), dict) else res
if not isinstance(route, dict):
    sys.exit(1)

errors = []
enabled = route.get("Enable")
if enabled is not True:
    errors.append(f"Enable={enabled!r} (expected True)")

upstreams = route.get("UpstreamList") or []
valid_up = (
    isinstance(upstreams, list)
    and len(upstreams) == 1
    and isinstance(upstreams[0], dict)
    and upstreams[0].get("UpstreamId") == want_up
    and int(upstreams[0].get("Weight", 0) or 0) == 100
)
if not valid_up:
    errors.append(f"UpstreamList={upstreams!r} (expected single UpstreamId={want_up} with Weight=100)")

match_rule = route.get("MatchRule") or {}
path = match_rule.get("Path") if isinstance(match_rule, dict) else {}
if not isinstance(path, dict) or path.get("MatchType") != "Prefix" or path.get("MatchContent") != "/":
    errors.append(f"Path={path!r} (expected Prefix /)")

methods = match_rule.get("Method") if isinstance(match_rule, dict) else None
actual_methods = {str(m).upper() for m in methods} if isinstance(methods, list) else set()
if not want_methods.issubset(actual_methods):
    errors.append(f"Methods={sorted(actual_methods)} (must include {sorted(want_methods)})")

if errors:
    sys.stderr.write("APIG Route mismatch: " + "; ".join(errors) + "\n")
    sys.exit(1)
sys.exit(0)
' "$expected_upstream_id"
}

aidap_ensure_apig_binding() {
  local func_id="$1"
  local gw_name="$2"
  local region="$3"
  local vpc_id="$4"
  local subnet_id="$5"
  shift 5

  local gw_id svc_id upstream_id route_id attempt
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

  local upstream_item upstream_detail
  upstream_item="$(
    ve apig ListUpstreams "$@" --GatewayId "$gw_id" | python3 -c '
import json, sys
want = sys.argv[1]
items = json.load(sys.stdin).get("Result", {}).get("Items") or []
for item in items:
    if item.get("Name") == want:
        print(json.dumps({"Result": {"Upstream": item}}))
        break
else:
    print("{}")
' "$upstream_name"
  )" || return 1
  upstream_id="$(python3 -c 'import json,sys; d=json.load(sys.stdin); print((d.get("Result") or {}).get("Upstream",{}).get("Id",""))' <<<"$upstream_item")"
  if [[ -z "$upstream_id" ]]; then
    upstream_id="$(
      ve apig CreateUpstream "$@" --body "$(python3 -c 'import json,sys; print(json.dumps({
        "Name": sys.argv[1],
        "GatewayId": sys.argv[2],
        "SourceType": "VeFaas",
        "UpstreamSpec": {"VeFaas": {"FunctionId": sys.argv[3]}},
      }))' "$upstream_name" "$gw_id" "$func_id")" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("Result",{}).get("Id",""))'
    )" || return 1
    if [[ -z "$upstream_id" ]]; then
      echo "::error::Failed to obtain APIG VeFaas Upstream ID on gateway $gw_id." >&2
      return 1
    fi
  else
    upstream_detail="$(ve apig GetUpstream "$@" --Id "$upstream_id" 2>/dev/null || printf '%s\n' "$upstream_item")"
    if ! aidap_apig_upstream_matches "$func_id" <<<"$upstream_detail" 2>/dev/null; then
      echo "  Reconciling APIG Upstream $upstream_id to VeFaas function $func_id..." >&2
      ve apig UpdateUpstream "$@" --body "$(python3 -c 'import json,sys; print(json.dumps({
        "Id": sys.argv[1],
        "Name": sys.argv[2],
        "SourceType": "VeFaas",
        "UpstreamSpec": {"VeFaas": {"FunctionId": sys.argv[3]}},
      }))' "$upstream_id" "$upstream_name" "$func_id")" >/dev/null || {
        echo "::error::Failed to update APIG Upstream $upstream_id to VeFaas function $func_id." >&2
        return 1
      }
      upstream_detail="$(ve apig GetUpstream "$@" --Id "$upstream_id")" || return 1
      if ! aidap_apig_upstream_matches "$func_id" <<<"$upstream_detail"; then
        echo "::error::APIG Upstream $upstream_id still does not target VeFaas function $func_id after update." >&2
        return 1
      fi
    fi
  fi

  local route_item route_detail
  route_item="$(
    ve apig20221112 ListRoutes "$@" --GatewayId "$gw_id" --ServiceId "$svc_id" | python3 -c '
import json, sys
want = sys.argv[1]
items = json.load(sys.stdin).get("Result", {}).get("Items") or []
for item in items:
    if item.get("Name") == want:
        print(json.dumps({"Result": {"Route": item}}))
        break
else:
    print("{}")
' "$route_name"
  )" || return 1
  route_id="$(python3 -c 'import json,sys; d=json.load(sys.stdin); print((d.get("Result") or {}).get("Route",{}).get("Id",""))' <<<"$route_item")"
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
    if [[ -z "$route_id" ]]; then
      echo "::error::Failed to obtain APIG Route ID on service $svc_id." >&2
      return 1
    fi
  else
    route_detail="$(ve apig20221112 GetRoute "$@" --Id "$route_id" 2>/dev/null || printf '%s\n' "$route_item")"
    if ! aidap_apig_route_matches "$upstream_id" <<<"$route_detail" 2>/dev/null; then
      echo "  Reconciling APIG Route $route_id on service $svc_id..." >&2
      ve apig20221112 UpdateRoute "$@" --body "$(python3 -c 'import json,sys; print(json.dumps({
        "Id": sys.argv[1],
        "Name": sys.argv[2],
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
      }))' "$route_id" "$route_name" "$upstream_id")" >/dev/null || {
        echo "::error::Failed to update APIG Route $route_id on service $svc_id." >&2
        return 1
      }
      route_detail="$(ve apig20221112 GetRoute "$@" --Id "$route_id")" || return 1
      if ! aidap_apig_route_matches "$upstream_id" <<<"$route_detail"; then
        echo "::error::APIG Route $route_id still does not match required binding after update." >&2
        return 1
      fi
    fi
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
