#!/usr/bin/env bash
set -euo pipefail

# DressWell Cloud Initializer & Auto-Deployment Orchestrator for Volcano Engine AIDAP
# Safe & idempotent: can be executed locally (`bash infra/aidap/bootstrap-cloud.sh`)
# or automatically in GitHub Actions when deployment files change on `main`.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export PATH="$HOME/.local/bin:/usr/local/bin:$PATH"
source "$ROOT_DIR/infra/aidap/cli.sh"
source "$ROOT_DIR/infra/aidap/readiness.sh"

REGION="${AIDAP_REGION:-cn-beijing}"
WORKSPACE_ID="${AIDAP_WORKSPACE_ID:-dandy-ivy-2dcdf546}"
BRANCH_ID="${AIDAP_BRANCH_ID:-br-zappy-cow-0c18ba64}"
VPC_ID="${AIDAP_VPC_ID:-vpc-btal8a8il4ao5h0b2tgigkvy}"
SUBNET_ID="${AIDAP_SUBNET_ID:-subnet-btalit2g7nk05h0b2ukv0zec}"
SUSPEND_TIMEOUT="${AIDAP_SUSPEND_TIMEOUT_SECONDS:-300}"
PROFILE_NAME="${VOLC_PROFILE_NAME:-dresswell-ci}"

SUPA_FLAGS=(--region "$REGION" --workdir "$ROOT_DIR")
VE_FLAGS=(--profile "$PROFILE_NAME" --region "$REGION")

# Full deployment runs natively on AIDAP Edge Functions (`supabase/functions/api-proxy`)
# plus PostgreSQL RPCs (`infra/aidap/client-api.sql`) under the unified AIDAP `/api/v1` gateway.
# An explicit separate UPSTREAM_API_BASE_URL remains supported as an optional pass-through mode.
DEPLOY_MODE=infra
if [[ -f "$ROOT_DIR/supabase/functions/api-proxy/client-api.ts" && -f "$ROOT_DIR/infra/aidap/client-api.sql" ]]; then
  DEPLOY_MODE=full
  if [[ -n "${UPSTREAM_API_BASE_URL:-}" ]]; then
    aidap_validate_upstream "${SUPABASE_URL:-https://${BRANCH_ID}.supabase.aidap-global.${REGION}.volces.com}"
  fi
elif [[ -f "$ROOT_DIR/services/api-server/package.json" ]]; then
  DEPLOY_MODE=full
  if [[ "$(uname -s)" != Linux || ! -f "$ROOT_DIR/services/api-server/dist/src/main.js" ]]; then
    echo "::error::External upstream deployment requires a built Linux API bundle." >&2
    exit 1
  fi
  aidap_validate_upstream "${SUPABASE_URL:-https://${BRANCH_ID}.supabase.aidap-global.${REGION}.volces.com}"
fi
RUNTIME_LABEL="aidap-edge-native"
if [[ -n "${UPSTREAM_API_BASE_URL:-}" ]]; then
  RUNTIME_LABEL="external-upstream"
fi
echo "Deployment mode: $DEPLOY_MODE (runtime: $RUNTIME_LABEL)"

if ! ve sts GetCallerIdentity "${VE_FLAGS[@]}" >/dev/null 2>&1; then
  # Fall back to active default profile (e.g. local `dresswell` console-login)
  VE_FLAGS=(--region "$REGION")
elif [[ -z "${VOLCENGINE_ACCESS_KEY:-}" || -z "${VOLCENGINE_SECRET_KEY:-}" ]]; then
  SUPA_FLAGS+=(--profile "$PROFILE_NAME")
fi

log() {
  printf '\n[%s] %s\n' "$(date '+%H:%M:%S')" "$*"
}

# ============================================================================
# 1. Check Billing & Wake AIDAP Workspace + Default Branch
# ============================================================================
: "${MAINTENANCE_API_TOKEN:?Missing MAINTENANCE_API_TOKEN for product imports}"
log "1/8 Checking AIDAP Workspace ($WORKSPACE_ID) & Account Status..."

WS_STATUS="$(ve aidap DescribeWorkspaceDetail --WorkspaceId "$WORKSPACE_ID" "${VE_FLAGS[@]}" --query "Result.Workspace.WorkspaceStatus" --output text)"
echo "Current WorkspaceStatus: $WS_STATUS"

if [[ "$WS_STATUS" == "Closed" ]]; then
  BALANCE_JSON="$(ve billing QueryBalanceAcct "${VE_FLAGS[@]}" 2>/dev/null || echo '{}')"
  AVAIL="$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read() or "{}"); print(d.get("Result",{}).get("AvailableBalance","unknown"))' <<<"$BALANCE_JSON")"
  ARREARS="$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read() or "{}"); print(d.get("Result",{}).get("ArrearsBalance","0"))' <<<"$BALANCE_JSON")"
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    {
      echo "## DressWell AIDAP Cloud Pre-Flight Status"
      echo ""
      echo "- **Volcano Account (\`2131329250\`) Connectivity**: Verified via IAM CI (\`$PROFILE_NAME\`)"
      echo "- **Workspace ID**: \`$WORKSPACE_ID\` (\`Closed\` — Arrears: \`$ARREARS CNY\`, Available: \`$AVAIL CNY\`)"
      echo "- **Action Required**: Top up Volcano Engine account \`2131329250\` so \`AvailableBalance > 0\`, then re-run workflow or push refactored code."
    } >>"$GITHUB_STEP_SUMMARY"
  fi
  echo "::error::AIDAP Workspace $WORKSPACE_ID is currently 'Closed' due to account arrears (AvailableBalance=$AVAIL CNY, ArrearsBalance=$ARREARS CNY). Recharge Volcano Engine account 2131329250 so AvailableBalance > 0, then re-run this workflow." >&2
  exit 2
fi

if [[ "$WS_STATUS" == "Stopped" || "$WS_STATUS" == "Stopping" || "$WS_STATUS" == "Paused" ]]; then
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    {
      echo "## DressWell AIDAP Power Switch Locked (\`$WS_STATUS\`)"
      echo ""
      echo "- AIDAP Workspace \`$WORKSPACE_ID\` is currently locked OFF (\`$WS_STATUS\`) by the Ops Agent."
      echo "- **Action Required**: Ask \`@运维Agent 开启 AIDAP\` in the team group chat, then re-run this workflow."
    } >>"$GITHUB_STEP_SUMMARY"
  fi
  echo "::error::AIDAP Workspace $WORKSPACE_ID is currently locked OFF ($WS_STATUS) by @运维Agent. Ask @运维Agent in the group chat to turn it ON before deploying." >&2
  exit 3
fi

if [[ "$WS_STATUS" == "Suspended" ]]; then
  log "Waking auto-sleeping AIDAP Workspace $WORKSPACE_ID via gateway ping..."
  GATEWAY_WAKE_URL="${SUPABASE_URL:-https://${BRANCH_ID}.supabase.aidap-global.${REGION}.volces.com}"
  curl -sS --max-time 25 "${GATEWAY_WAKE_URL}/api/v1/health/ready" >/dev/null 2>&1 || true
fi

for attempt in $(seq 1 36); do
  WS_STATUS="$(ve aidap DescribeWorkspaceDetail --WorkspaceId "$WORKSPACE_ID" "${VE_FLAGS[@]}" --query "Result.Workspace.WorkspaceStatus" --output text)"
  BR_STATUS="$(
    aidap_cli branches list --workspace-id "$WORKSPACE_ID" "${SUPA_FLAGS[@]}" -o json 2>/dev/null \
      | aidap_branch_status "$BRANCH_ID" || printf 'Unknown\n'
  )"
  echo "  Attempt $attempt/36 -> Workspace=$WS_STATUS, Branch=$BR_STATUS"
  if aidap_target_ready "$WS_STATUS" "$BR_STATUS"; then
    break
  fi
  if [[ "$BR_STATUS" == "NotFound" || "$attempt" == 36 ]]; then
    break
  fi
  sleep 5
done

if ! aidap_target_ready "$WS_STATUS" "$BR_STATUS"; then
  echo "::error::AIDAP target not ready (workspace $WORKSPACE_ID: $WS_STATUS, branch $BRANCH_ID: $BR_STATUS)." >&2
  exit 1
fi

# Link workspace in current workdir for CLI commands that expect linked context
aidap_cli link --workspace-id "$WORKSPACE_ID" "${SUPA_FLAGS[@]}" --yes >/dev/null 2>&1 || true

# ============================================================================
# 2. Ensure Public Endpoint & Idle Auto-Suspend Cost Protection
# ============================================================================
log "2/8 Ensuring Public Endpoint & Idle Auto-Sleep (${SUSPEND_TIMEOUT}s)..."

aidap_cli endpoints enable-public \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  "${SUPA_FLAGS[@]}" --yes >/dev/null 2>&1 || true

aidap_cli projects settings compute \
  --workspace-id "$WORKSPACE_ID" \
  --service-type Supabase \
  --min-cu 0.5 \
  --max-cu 2 \
  --suspend-timeout-seconds "$SUSPEND_TIMEOUT" \
  "${SUPA_FLAGS[@]}" --yes >/dev/null 2>&1 || echo "  Note: Supabase compute auto-sleep setting unchanged or already applied."

aidap_cli projects settings compute \
  --workspace-id "$WORKSPACE_ID" \
  --service-type Database \
  --min-cu 0.25 \
  --max-cu 2 \
  --suspend-timeout-seconds "$SUSPEND_TIMEOUT" \
  "${SUPA_FLAGS[@]}" --yes >/dev/null 2>&1 || echo "  Note: Database compute auto-sleep setting unchanged or already applied."

# Resolve fresh connection secrets in memory from AIDAP Control Plane
eval "$(
  ve aidap DescribeSupabaseDeployEnvVars \
    --WorkspaceId "$WORKSPACE_ID" \
    --BranchId "$BRANCH_ID" \
    "${VE_FLAGS[@]}" | python3 -c '
import json, shlex, sys, urllib.parse
items = json.load(sys.stdin)["Result"]["EnvVars"]
env = {i["Key"]: i["Value"] for i in items}
u = urllib.parse.quote(env["POSTGRES_USER"], safe="")
p = urllib.parse.quote(env["POSTGRES_PASSWORD"], safe="")
h = env["POSTGRES_HOST"]
d = env["POSTGRES_DATABASE"]
db_url = f"postgresql://{u}:{p}@{h}:5432/{d}?sslmode=require&connect_timeout=30"
su = env["SUPABASE_URL"].rstrip("/")
ak = env["SUPABASE_ANON_KEY"]
sk = env["SUPABASE_SERVICE_ROLE_KEY"]
print("export RESOLVED_SUPABASE_URL=" + shlex.quote(su))
print("export RESOLVED_SUPABASE_ANON_KEY=" + shlex.quote(ak))
print("export RESOLVED_SUPABASE_SERVICE_ROLE_KEY=" + shlex.quote(sk))
print("export RESOLVED_DATABASE_URL=" + shlex.quote(db_url))
'
)"

export SUPABASE_URL="${SUPABASE_URL:-$RESOLVED_SUPABASE_URL}"
export SUPABASE_ANON_KEY="${SUPABASE_ANON_KEY:-$RESOLVED_SUPABASE_ANON_KEY}"
export SUPABASE_SERVICE_ROLE_KEY="${SUPABASE_SERVICE_ROLE_KEY:-$RESOLVED_SUPABASE_SERVICE_ROLE_KEY}"
export DATABASE_URL="${DATABASE_URL:-$RESOLVED_DATABASE_URL}"
export DIRECT_URL="${DIRECT_URL:-$DATABASE_URL}"

# ============================================================================
# 3. Apply PostgreSQL Migrations, Storage Buckets & RLS Policies
# ============================================================================
log "3/8 Initializing PostgreSQL Schema, Storage Buckets & RLS Policies..."

BASELINE_SQL="$ROOT_DIR/services/api-server/prisma/migrations/20261130000000_aidap_postgres_foundation/migration.sql"
if [[ ! -f "$BASELINE_SQL" ]]; then
  BASELINE_SQL="$ROOT_DIR/infra/aidap/baseline-schema.sql"
fi
PRISMA_SCHEMA="$ROOT_DIR/services/api-server/prisma/schema.prisma"

USER_TABLE_EXISTS="$(
  aidap_cli db query "SELECT count(*)::int AS cnt FROM pg_tables WHERE schemaname = 'public' AND tablename = 'User';" \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}" -o json | python3 -c '
import json, sys
d = json.load(sys.stdin)
rows = d["rows"] if isinstance(d, dict) else d
print("yes" if int(rows[0]["cnt"]) > 0 else "no")
'
)"

if [[ -f "$PRISMA_SCHEMA" ]]; then
  if [[ "$USER_TABLE_EXISTS" != "yes" && -f "$BASELINE_SQL" ]]; then
    # AIDAP pre-populates `public.health_check`, which triggers Prisma P3005 on initial deploy
    # unless baseline DDL is applied and marked resolved first.
    aidap_cli db query -f "$BASELINE_SQL" \
      --workspace-id "$WORKSPACE_ID" \
      --branch-id "$BRANCH_ID" \
      "${SUPA_FLAGS[@]}" -o json >/dev/null
    USER_TABLE_EXISTS="yes"
  fi
  if [[ "$USER_TABLE_EXISTS" == "yes" ]]; then
    npx --prefix "$ROOT_DIR/services/api-server" prisma migrate resolve \
      --applied 20261130000000_aidap_postgres_foundation \
      --schema "$PRISMA_SCHEMA" >/dev/null 2>&1 || true
  fi
  npx --prefix "$ROOT_DIR/services/api-server" prisma migrate deploy --schema "$PRISMA_SCHEMA"
elif [[ "$USER_TABLE_EXISTS" != "yes" && -f "$BASELINE_SQL" ]]; then
  aidap_cli db query -f "$BASELINE_SQL" \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}" -o json >/dev/null
fi

aidap_cli db query -f "$ROOT_DIR/infra/aidap/product-pool.sql" \
  --workspace-id "$WORKSPACE_ID" --branch-id "$BRANCH_ID" \
  "${SUPA_FLAGS[@]}" -o json >/dev/null

if [[ -f "$ROOT_DIR/infra/aidap/client-api.sql" ]]; then
  aidap_cli db query -f "$ROOT_DIR/infra/aidap/client-api.sql" \
    --workspace-id "$WORKSPACE_ID" --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}" -o json >/dev/null
fi

if [[ -f "$ROOT_DIR/infra/aidap/supabase-storage-policies.sql" ]]; then
  aidap_cli db query -f "$ROOT_DIR/infra/aidap/supabase-storage-policies.sql" \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}" -o json >/dev/null
fi

if [[ -f "$ROOT_DIR/infra/aidap/init-aidap-cloud.sql" ]]; then
  aidap_cli db query -f "$ROOT_DIR/infra/aidap/init-aidap-cloud.sql" \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}" -o json >/dev/null
fi

echo "  Verified Storage Buckets:"
aidap_cli storage buckets list "${SUPA_FLAGS[@]}" -o json | python3 -c '
import json, sys
data = json.loads(sys.stdin.read() or "[]")
items = data if isinstance(data, list) else data.get("buckets", [])
for b in items:
    print("   -", b.get("id") or b.get("name"), "(public=" + str(b.get("public")) + ")")
' || true

# ============================================================================
# 4. Configure Supabase Auth & AIDAP AI Gateway
# ============================================================================
log "4/8 Configuring Supabase Auth (Anonymous + AutoConfirm) & AI Gateway..."

AUTH_PATCH_FILE="$(mktemp)"
cat >"$AUTH_PATCH_FILE" <<'JSON'
{
  "external_anonymous_users_enabled": true,
  "mailer_autoconfirm": true,
  "disable_signup": false
}
JSON
aidap_cli auth config set \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  --from-json "$AUTH_PATCH_FILE" \
  "${SUPA_FLAGS[@]}" >/dev/null 2>&1 || \
aidap_cli auth config set \
  enable_anonymous_users=true \
  mailer_autoconfirm=true \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  "${SUPA_FLAGS[@]}" >/dev/null 2>&1 || true
rm -f "$AUTH_PATCH_FILE"

aidap_cli ai-gateway quota set-default \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  --token-limit 5000000 \
  --image-limit 200 \
  "${SUPA_FLAGS[@]}" >/dev/null 2>&1 || true

# Model requests must never inherit the database administrator credential.
AI_GW_KEY="${AIDAP_AI_GATEWAY_API_KEY:-}"
export VISION_PROVIDER="${VISION_PROVIDER:-aidap_ai_gateway}"
export VISION_MODEL_BASE_URL="${VISION_MODEL_BASE_URL:-${SUPABASE_URL}/v1}"
export VISION_MODEL_NAME="${VISION_MODEL_NAME:-bytedance/doubao-seed-2.0-mini}"
export VISION_MODEL_API_KEY="${VISION_MODEL_API_KEY:-$AI_GW_KEY}"
export CHAT_PROVIDER="${CHAT_PROVIDER:-aidap_ai_gateway}"
export CHAT_MODEL_BASE_URL="${CHAT_MODEL_BASE_URL:-${SUPABASE_URL}/v1}"
export CHAT_MODEL_NAME="${CHAT_MODEL_NAME:-bytedance/doubao-seed-2.0-mini}"
export CHAT_MODEL_API_KEY="${CHAT_MODEL_API_KEY:-$AI_GW_KEY}"

# ============================================================================
# 5. Optional Managed veFaaS Deployment (opt-in via DEPLOY_VEFAAS_API=true)
# ============================================================================
log "5/8 Checking API Compute Runtime Mode..."

DEPLOY_VEFAAS_API="${DEPLOY_VEFAAS_API:-false}"
if [[ "$DEPLOY_VEFAAS_API" == "true" ]]; then
  if [[ -z "${UPSTREAM_API_BASE_URL:-}" ]]; then
    echo "::error::DEPLOY_VEFAAS_API=true requires a valid UPSTREAM_API_BASE_URL." >&2
    exit 1
  fi
  if [[ "$(uname -s)" != Linux || ! -f "$ROOT_DIR/services/api-server/dist/src/main.js" ]]; then
    echo "::error::DEPLOY_VEFAAS_API=true requires a built Linux API bundle." >&2
    exit 1
  fi
fi

if aidap_should_deploy_vefaas "$DEPLOY_MODE" "${UPSTREAM_API_BASE_URL:-}" "$DEPLOY_VEFAAS_API" "$(uname -s)" "$ROOT_DIR/services/api-server/dist/src/main.js"; then
  echo "  DEPLOY_VEFAAS_API=true; syncing managed veFaaS upstream..."
  if [[ -n "${VOLCENGINE_ACCESS_KEY:-}" && -n "${VOLCENGINE_SECRET_KEY:-}" ]]; then
    VOLCENGINE_REGION="$REGION" ve vefaas login --region "$REGION" --yes >/dev/null
  fi
  FUNC_ID="$(aidap_ensure_api_function "${VE_FLAGS[@]}")"
  STAGE_DIR="$(mktemp -d)"
  cp -R "$ROOT_DIR/services/api-server/dist" "$STAGE_DIR/dist"
  cp -R "$ROOT_DIR/services/api-server/prisma" "$STAGE_DIR/prisma"
  cp "$ROOT_DIR/services/api-server/package.json" "$STAGE_DIR/package.json"
  cp -R "$ROOT_DIR/node_modules" "$STAGE_DIR/node_modules"

  cat >"$STAGE_DIR/run.sh" <<'RUNSH'
#!/usr/bin/env bash
set -euo pipefail
export API_SERVER_PORT="${PORT:-8000}"
exec node dist/src/main.js
RUNSH
  chmod +x "$STAGE_DIR/run.sh"

  ZIP_PATH="$(mktemp -u).zip"
  (cd "$STAGE_DIR" && zip -qr "$ZIP_PATH" .)

  ENV_JSON="$(python3 - <<'PY'
import json, os
keys = [
    "NODE_ENV", "DATABASE_URL", "DIRECT_URL", "AIDAP_REGION", "AIDAP_WORKSPACE_ID",
    "AIDAP_BRANCH_ID", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
    "AUTH_PROVIDER", "AUTH_ALLOW_ANONYMOUS", "OBJECT_STORAGE_PROVIDER",
    "SUPABASE_STORAGE_BUCKET_USER_PHOTOS", "SUPABASE_STORAGE_BUCKET_CATALOG_ASSETS",
    "VISION_PROVIDER", "VISION_MODEL_BASE_URL", "VISION_MODEL_NAME", "VISION_MODEL_API_KEY",
    "CHAT_PROVIDER", "CHAT_MODEL_BASE_URL", "CHAT_MODEL_NAME", "CHAT_MODEL_API_KEY",
    "JWT_SECRET", "MAINTENANCE_API_TOKEN",
]
defaults = {
    "NODE_ENV": "production",
    "AUTH_PROVIDER": "supabase",
    "AUTH_ALLOW_ANONYMOUS": "true",
    "OBJECT_STORAGE_PROVIDER": "supabase",
    "SUPABASE_STORAGE_BUCKET_USER_PHOTOS": "dresswell-user-photos",
    "SUPABASE_STORAGE_BUCKET_CATALOG_ASSETS": "dresswell-catalog-assets",
}
envs = [{"Key": "API_SERVER_PORT", "Value": "8000"}]
for k in keys:
    val = os.environ.get(k, defaults.get(k, ""))
    if val:
        envs.append({"Key": k, "Value": val})
print(json.dumps(envs))
PY
)"

  ZIP_BYTES="$(wc -c < "$ZIP_PATH" | tr -d ' ')"
  UPLOAD_URL="$(ve vefaas GetCodeUploadAddress "${VE_FLAGS[@]}" --FunctionId "$FUNC_ID" --ContentLength "$ZIP_BYTES" 2>/dev/null | python3 -c '
import json, sys
res = json.loads(sys.stdin.read() or "{}").get("Result", {})
print(res.get("UploadAddress") or res.get("InnerAddress") or "")
' || true)"
  if [[ -n "$UPLOAD_URL" ]]; then
    curl -fsSL -X PUT -H "Content-Length: $ZIP_BYTES" --upload-file "$ZIP_PATH" "$UPLOAD_URL" >/dev/null
  else
    ve vefaas push --id "$FUNC_ID" --source "$ZIP_PATH" --region "$REGION" --yes
  fi
  UPDATE_BODY="$(python3 -c 'import json,sys; print(json.dumps({"Id": sys.argv[1], "Port": 8000, "Command": "bash ./run.sh", "SourceType": "tos", "Envs": json.loads(sys.argv[2])}))' "$FUNC_ID" "$ENV_JSON")"
  ve vefaas UpdateFunction "${VE_FLAGS[@]}" --body "$UPDATE_BODY" >/dev/null 2>&1 || \
    ve vefaas UpdateFunction "${VE_FLAGS[@]}" --body "$(python3 -c 'import json,sys; print(json.dumps({"Id": sys.argv[1], "Port": 8000, "Command": "bash ./run.sh", "Envs": json.loads(sys.argv[2])}))' "$FUNC_ID" "$ENV_JSON")" >/dev/null
  ve vefaas Release "${VE_FLAGS[@]}" --FunctionId "$FUNC_ID" --RevisionNumber 0 --MinInstance 0 --MaxInstance 10 --Description "GitHub Actions Auto-Release" >/dev/null
  echo "  Released veFaaS function: $FUNC_ID"

  rm -rf "$STAGE_DIR" "$ZIP_PATH"
elif [[ "$DEPLOY_MODE" == full && -n "${UPSTREAM_API_BASE_URL:-}" ]]; then
  echo "  External UPSTREAM_API_BASE_URL configured without DEPLOY_VEFAAS_API=true; skipping veFaaS deployment and configuring Edge forwarding only."
elif [[ "$DEPLOY_MODE" == full ]]; then
  echo "  Pure AIDAP Edge mode active: 37 client API endpoints + product-pool run natively in AIDAP api-proxy."
else
  echo "  Infrastructure only: no API workspace in this checkout."
fi

# ============================================================================
# 6. Deploy AIDAP Edge Functions & Custom Routes
# ============================================================================
log "6/8 Deploying AIDAP Edge Functions & Custom Routes..."

SECRET_FILE="$(mktemp)"
trap 'rm -f "$SECRET_FILE"' EXIT
python3 - "$SECRET_FILE" <<'PY'
import os, sys
target = sys.argv[1]
pairs = {
    "AIDAP_REGION": os.environ.get("AIDAP_REGION", "cn-beijing"),
    "AIDAP_WORKSPACE_ID": os.environ.get("AIDAP_WORKSPACE_ID", "dandy-ivy-2dcdf546"),
    "AIDAP_BRANCH_ID": os.environ.get("AIDAP_BRANCH_ID", "br-zappy-cow-0c18ba64"),
    "DRESSWELL_BUCKET_USER_PHOTOS": os.environ.get("SUPABASE_STORAGE_BUCKET_USER_PHOTOS", "dresswell-user-photos"),
    "DRESSWELL_BUCKET_CATALOG_ASSETS": os.environ.get("SUPABASE_STORAGE_BUCKET_CATALOG_ASSETS", "dresswell-catalog-assets"),
    "UPSTREAM_API_BASE_URL": os.environ.get("UPSTREAM_API_BASE_URL", ""),
    "MAINTENANCE_API_TOKEN": os.environ.get("MAINTENANCE_API_TOKEN", ""),
    "NODE_ENV": "production",
}
for model in ("CHAT", "VISION"):
    for field in ("BASE_URL", "NAME", "API_KEY"):
        key = f"{model}_MODEL_{field}"
        pairs[key] = os.environ.get(key, "")
with open(target, "w", encoding="utf-8") as f:
    for k, v in pairs.items():
        if v is not None:
            clean = str(v).replace("\n", "")
            f.write(f"{k}={clean}\n")
PY

aidap_cli secrets set \
  --env-file "$SECRET_FILE" \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  "${SUPA_FLAGS[@]}" >/dev/null
rm -f "$SECRET_FILE"
trap - EXIT

if [[ -f "$ROOT_DIR/supabase/functions/aidap-health/index.ts" ]]; then
  aidap_cli functions deploy aidap-health \
    --no-verify-jwt \
    --runtime deno \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}"
fi

if [[ -f "$ROOT_DIR/supabase/functions/api-proxy/index.ts" ]]; then
  aidap_cli functions deploy api-proxy \
    --no-verify-jwt \
    --runtime deno \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}"
fi

aidap_cli custom-routes upsert \
  --name dresswell-aidap-health \
  --path /aidap-health \
  --method GET,OPTIONS \
  --target-type edge_function \
  --function-slug aidap-health \
  --strip-path \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  "${SUPA_FLAGS[@]}" >/dev/null

aidap_cli custom-routes upsert \
  --name dresswell-api-v1 \
  --path /api/v1 \
  --method GET,POST,PUT,PATCH,DELETE,OPTIONS \
  --target-type edge_function \
  --function-slug api-proxy \
  --strip-path=false \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  "${SUPA_FLAGS[@]}" >/dev/null

# ============================================================================
# 7. Deploy & Bind Web Frontend (`client/dist`) to AIDAP IGA Pages
# ============================================================================
log "7/8 Deploying & Binding Frontend to AIDAP IGA Pages..."

WEB_DIST="$ROOT_DIR/client/dist"
if [[ ! -d "$WEB_DIST" && -d "$ROOT_DIR/apps/judge-entry-web/dist" ]]; then
  WEB_DIST="$ROOT_DIR/apps/judge-entry-web/dist"
fi
if [[ -d "$WEB_DIST" ]]; then
  WEB_ZIP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/dresswell-web-XXXXXX")"
  WEB_ZIP="$WEB_ZIP_DIR/dresswell-web.zip"
  trap 'rm -rf "$WEB_ZIP_DIR"' EXIT
  python3 - "$WEB_DIST" "$WEB_ZIP" <<'PY'
import os, sys, zipfile

src_dir, out_zip = sys.argv[1], sys.argv[2]
file_count = 0
with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    for root, dirs, files in os.walk(src_dir):
        dirs.sort()
        for name in sorted(files):
            full = os.path.join(root, name)
            rel = os.path.relpath(full, src_dir)
            zf.write(full, arcname=rel)
            file_count += 1
if file_count == 0:
    raise SystemExit(f"::error::Web build directory '{src_dir}' contains no files to archive.")
PY

  UPLOAD_JSON="$(aidap_cli pages upload "$WEB_ZIP" "${SUPA_FLAGS[@]}" -o json)"
  rm -rf "$WEB_ZIP_DIR"
  trap - EXIT
  RESOURCE_ID="$(python3 -c '
import json, sys
d = json.loads(sys.stdin.read() or "{}")
for k in ("ProjectDeployResourceID", "resource_id", "ResourceId", "id"):
    if isinstance(d, dict) and d.get(k):
        print(d[k]); break
' <<<"$UPLOAD_JSON")"

  if [[ -z "$RESOURCE_ID" ]]; then
    echo "::error::Failed to obtain IGA Pages ProjectDeployResourceID from pages upload." >&2
    exit 1
  fi

  # Distinguish "no binding / no project" from query failures; never mask CLI errors as empty JSON.
  if ! BINDING_JSON="$(aidap_cli pages binding --workspace-id "$WORKSPACE_ID" --branch-id "$BRANCH_ID" "${SUPA_FLAGS[@]}" -o json)"; then
    echo "::error::Failed to query IGA Pages binding for workspace '$WORKSPACE_ID' branch '$BRANCH_ID'; aborting to avoid duplicate project creation." >&2
    exit 1
  fi
  PAGES_PROJECT_ID="$(python3 -c '
import json, sys
raw = sys.stdin.read().strip()
if not raw:
    raise SystemExit("::error::Empty output returned by pages binding.")
try:
    d = json.loads(raw)
except json.JSONDecodeError as exc:
    raise SystemExit(f"::error::Invalid JSON returned by pages binding: {exc}")
if not isinstance(d, dict):
    raise SystemExit("::error::Unexpected non-object JSON returned by pages binding.")
if d.get("error") or d.get("Error") or (isinstance(d.get("ResponseMetadata"), dict) and d["ResponseMetadata"].get("Error")):
    raise SystemExit("::error::Error payload returned by pages binding.")
if isinstance(d.get("Result"), dict):
    d = d["Result"]
elif isinstance(d.get("result"), dict):
    d = d["result"]
nested_present = "PagesProject" in d or "project" in d
p = d.get("PagesProject") if "PagesProject" in d else d.get("project") if "project" in d else d
if p is None:
    sys.exit(0)
if not isinstance(p, dict):
    raise SystemExit("::error::Unexpected PagesProject payload returned by pages binding.")
for k in ("PagesProjectID", "PagesProjectId", "ProjectID", "ProjectId", "project_id", "id"):
    v = p.get(k)
    if isinstance(v, str) and v.strip():
        print(v.strip()); sys.exit(0)
if nested_present and len(p) > 0:
    raise SystemExit("::error::pages binding returned a PagesProject object without a valid project ID.")
' <<<"$BINDING_JSON")"

  if [[ -z "$PAGES_PROJECT_ID" ]]; then
    if ! LIST_JSON="$(aidap_cli pages list "${SUPA_FLAGS[@]}" -o json)"; then
      echo "::error::Failed to list existing IGA Pages projects; aborting to avoid duplicate project creation." >&2
      exit 1
    fi
    PAGES_PROJECT_ID="$(python3 -c '
import json, sys
raw = sys.stdin.read().strip()
if not raw:
    raise SystemExit("::error::Empty output returned by pages list.")
try:
    d = json.loads(raw)
except json.JSONDecodeError as exc:
    raise SystemExit(f"::error::Invalid JSON returned by pages list: {exc}")
if isinstance(d, list):
    items = d
elif isinstance(d, dict):
    if d.get("error") or d.get("Error") or (isinstance(d.get("ResponseMetadata"), dict) and d["ResponseMetadata"].get("Error")):
        raise SystemExit("::error::Error payload returned by pages list.")
    container = d.get("Result") if isinstance(d.get("Result"), dict) else d.get("result") if isinstance(d.get("result"), dict) else d
    items = None
    for list_key in ("Projects", "projects", "Items", "items"):
        if list_key in container:
            items = container[list_key]
            break
    if items is None:
        raise SystemExit("::error::Unrecognized JSON structure returned by pages list (missing Projects/projects/Items/items list).")
else:
    raise SystemExit("::error::Unexpected JSON returned by pages list.")
if not isinstance(items, list):
    raise SystemExit("::error::Unexpected Projects list payload returned by pages list.")
name_keys = ("Name", "ProjectName", "PagesProjectName", "name")
id_keys = ("PagesProjectID", "PagesProjectId", "ProjectID", "ProjectId", "project_id", "id")
for p in items:
    if not isinstance(p, dict):
        raise SystemExit("::error::Unexpected non-object project entry returned by pages list.")
    if any(p.get(nk) == "dresswell-web" for nk in name_keys):
        for ik in id_keys:
            v = p.get(ik)
            if isinstance(v, str) and v.strip():
                print(v.strip()); sys.exit(0)
        raise SystemExit("::error::Existing IGA Pages project '\''dresswell-web'\'' found in pages list without a valid project ID.")
' <<<"$LIST_JSON")"

    if [[ -z "$PAGES_PROJECT_ID" ]]; then
      CREATE_JSON="$(aidap_cli pages create dresswell-web --resource-id "$RESOURCE_ID" --no-deploy "${SUPA_FLAGS[@]}" --yes -o json)"
      PAGES_PROJECT_ID="$(python3 -c '
import json, sys
d = json.loads(sys.stdin.read() or "{}")
p = d.get("PagesProject") or d.get("project") or d
for k in ("PagesProjectID", "PagesProjectId", "ProjectID", "ProjectId", "project_id", "id"):
    v = p.get(k) if isinstance(p, dict) else None
    if isinstance(v, str) and v.strip():
        print(v.strip()); break
' <<<"$CREATE_JSON")"
    fi
    if [[ -z "$PAGES_PROJECT_ID" ]]; then
      echo "::error::Failed to resolve or create IGA Pages project 'dresswell-web'." >&2
      exit 1
    fi
    aidap_cli pages bind "$PAGES_PROJECT_ID" \
      --workspace-id "$WORKSPACE_ID" \
      --branch-id "$BRANCH_ID" \
      --framework-prefix VITE_ \
      "${SUPA_FLAGS[@]}" --yes
  fi

  if ! aidap_cli pages sync \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}" --yes; then
    echo "::error::Failed to sync Supabase environment variables to IGA Pages project '$PAGES_PROJECT_ID'." >&2
    exit 1
  fi
  aidap_cli pages deploy "$PAGES_PROJECT_ID" \
    --resource-id "$RESOURCE_ID" \
    "${SUPA_FLAGS[@]}" --yes
  echo "  Deployed IGA Pages project: $PAGES_PROJECT_ID"
else
  echo "  client/dist not present; skipping IGA Pages upload."
fi

# ============================================================================
# 8. Live End-to-End Verification
# ============================================================================
log "8/8 Running Live End-to-End Readiness Verification..."

if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  {
    echo "## DressWell AIDAP Cloud Deployment Summary"
    echo ""
    echo "- **Region**: \`$REGION\`"
    echo "- **Workspace ID**: \`$WORKSPACE_ID\` (\`$WS_STATUS\`, auto-sleep: \`${SUSPEND_TIMEOUT}s\`)"
    echo "- **Branch ID**: \`$BRANCH_ID\` (\`main\`)"
    echo "- **Supabase & Unified API Gateway URL**: \`$SUPABASE_URL\`"
  } >>"$GITHUB_STEP_SUMMARY"
fi

if ! aidap_verify_endpoints "$SUPABASE_URL" "$DEPLOY_MODE"; then
  exit 1
fi
python3 "$ROOT_DIR/infra/aidap/verify-product-pool.py"

log "AIDAP Cloud Initialization & Auto-Deployment Completed Successfully!"
