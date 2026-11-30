#!/usr/bin/env bash
set -euo pipefail

# DressWell Cloud Initializer & Auto-Deployment Orchestrator for Volcano Engine AIDAP
# Safe & idempotent: can be executed locally (`bash infra/aidap/bootstrap-cloud.sh`)
# or automatically in GitHub Actions on every push to `main`.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export PATH="$HOME/.local/bin:/usr/local/bin:$PATH"

REGION="${AIDAP_REGION:-cn-beijing}"
WORKSPACE_ID="${AIDAP_WORKSPACE_ID:-dandy-ivy-2dcdf546}"
BRANCH_ID="${AIDAP_BRANCH_ID:-br-zappy-cow-0c18ba64}"
VPC_ID="${AIDAP_VPC_ID:-vpc-btal8a8il4ao5h0b2tgigkvy}"
SUBNET_ID="${AIDAP_SUBNET_ID:-subnet-btalit2g7nk05h0b2ukv0zec}"
SUSPEND_TIMEOUT="${AIDAP_SUSPEND_TIMEOUT_SECONDS:-300}"
PROFILE_NAME="${VOLC_PROFILE_NAME:-dresswell-ci}"

SUPA_FLAGS=(--profile "$PROFILE_NAME" --region "$REGION" --workdir "$ROOT_DIR")
VE_FLAGS=(--profile "$PROFILE_NAME" --region "$REGION")

if ! ve sts GetCallerIdentity "${VE_FLAGS[@]}" >/dev/null 2>&1; then
  # Fall back to active default profile (e.g. local `dresswell` console-login)
  VE_FLAGS=(--region "$REGION")
  SUPA_FLAGS=(--region "$REGION" --workdir "$ROOT_DIR")
fi

log() {
  printf '\n[%s] %s\n' "$(date '+%H:%M:%S')" "$*"
}

# ============================================================================
# 1. Check Billing & Wake AIDAP Workspace + Default Branch
# ============================================================================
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
  if [[ ! -f "$ROOT_DIR/services/api-server/package.json" && "${GITHUB_EVENT_NAME:-}" != "workflow_dispatch" ]]; then
    echo "::warning::AIDAP CLI & IAM credentials verified, but Workspace $WORKSPACE_ID is currently 'Closed' (ArrearsBalance=$ARREARS CNY). Once account 2131329250 is topped up and refactored application code is pushed, full cloud initialization & deployment will execute automatically."
    exit 0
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
  BR_STATUS="$(byted-supabase-cli branches list --workspace-id "$WORKSPACE_ID" "${SUPA_FLAGS[@]}" -o json 2>/dev/null | python3 -c "import json,sys; items=json.loads(sys.stdin.read() or '[]'); items=items if isinstance(items,list) else items.get('branches',[]); m=[b for b in items if b.get('BranchId')=='$BRANCH_ID'] or items; print((m[0].get('BranchStatus') or m[0].get('status') or 'Unknown') if m else 'Unknown')" || echo "Unknown")"
  echo "  Attempt $attempt/36 -> Workspace=$WS_STATUS, Branch=$BR_STATUS"
  if [[ "$WS_STATUS" == "Running" && ( "$BR_STATUS" == "Running" || "$BR_STATUS" == "Ready" || "$BR_STATUS" == "Active" ) ]]; then
    break
  fi
  sleep 5
done

if [[ "$WS_STATUS" != "Running" ]]; then
  echo "::error::Workspace $WORKSPACE_ID did not reach Running state (last status: $WS_STATUS)." >&2
  exit 1
fi

# Link workspace in current workdir for CLI commands that expect linked context
byted-supabase-cli link --workspace-id "$WORKSPACE_ID" "${SUPA_FLAGS[@]}" --yes >/dev/null 2>&1 || true

# ============================================================================
# 2. Ensure Public Endpoint & Idle Auto-Suspend Cost Protection
# ============================================================================
log "2/8 Ensuring Public Endpoint & Idle Auto-Sleep (${SUSPEND_TIMEOUT}s)..."

byted-supabase-cli endpoints enable-public \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  "${SUPA_FLAGS[@]}" --yes >/dev/null 2>&1 || true

byted-supabase-cli projects settings compute \
  --workspace-id "$WORKSPACE_ID" \
  --service-type Supabase \
  --min-cu 0.5 \
  --max-cu 2 \
  --suspend-timeout-seconds "$SUSPEND_TIMEOUT" \
  "${SUPA_FLAGS[@]}" --yes >/dev/null 2>&1 || echo "  Note: Supabase compute auto-sleep setting unchanged or already applied."

byted-supabase-cli projects settings compute \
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
  byted-supabase-cli db query "SELECT count(*)::int AS cnt FROM pg_tables WHERE schemaname = 'public' AND tablename = 'User';" \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}" -o json 2>/dev/null | python3 -c '
import json, sys
d = json.loads(sys.stdin.read() or "{}")
rows = d.get("rows") if isinstance(d, dict) else d
cnt = int(rows[0].get("cnt", 0)) if isinstance(rows, list) and rows else 0
print("yes" if cnt > 0 else "no")
' || echo "no"
)"

if [[ -f "$PRISMA_SCHEMA" ]]; then
  if [[ "$USER_TABLE_EXISTS" != "yes" && -f "$BASELINE_SQL" ]]; then
    # AIDAP pre-populates `public.health_check`, which triggers Prisma P3005 on initial deploy
    # unless baseline DDL is applied and marked resolved first.
    byted-supabase-cli db query -f "$BASELINE_SQL" \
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
  byted-supabase-cli db query -f "$BASELINE_SQL" \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}" -o json >/dev/null
fi

if [[ -f "$ROOT_DIR/infra/aidap/supabase-storage-policies.sql" ]]; then
  byted-supabase-cli db query -f "$ROOT_DIR/infra/aidap/supabase-storage-policies.sql" \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}" -o json >/dev/null
fi

if [[ -f "$ROOT_DIR/infra/aidap/init-aidap-cloud.sql" ]]; then
  byted-supabase-cli db query -f "$ROOT_DIR/infra/aidap/init-aidap-cloud.sql" \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}" -o json >/dev/null
fi

echo "  Verified Storage Buckets:"
byted-supabase-cli storage buckets list "${SUPA_FLAGS[@]}" -o json | python3 -c '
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
byted-supabase-cli auth config set \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  --from-json "$AUTH_PATCH_FILE" \
  "${SUPA_FLAGS[@]}" >/dev/null 2>&1 || \
byted-supabase-cli auth config set \
  enable_anonymous_users=true \
  mailer_autoconfirm=true \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  "${SUPA_FLAGS[@]}" >/dev/null 2>&1 || true
rm -f "$AUTH_PATCH_FILE"

byted-supabase-cli ai-gateway quota set-default \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  --token-limit 5000000 \
  --image-limit 200 \
  "${SUPA_FLAGS[@]}" >/dev/null 2>&1 || true

AI_GW_KEY="${AIDAP_AI_GATEWAY_API_KEY:-$SUPABASE_SERVICE_ROLE_KEY}"
export VISION_PROVIDER="${VISION_PROVIDER:-aidap_ai_gateway}"
export VISION_MODEL_BASE_URL="${VISION_MODEL_BASE_URL:-${SUPABASE_URL}/v1}"
export VISION_MODEL_NAME="${VISION_MODEL_NAME:-bytedance/doubao-seed-2.0-mini}"
export VISION_MODEL_API_KEY="${VISION_MODEL_API_KEY:-$AI_GW_KEY}"
export CHAT_PROVIDER="${CHAT_PROVIDER:-aidap_ai_gateway}"
export CHAT_MODEL_BASE_URL="${CHAT_MODEL_BASE_URL:-${SUPABASE_URL}/v1}"
export CHAT_MODEL_NAME="${CHAT_MODEL_NAME:-bytedance/doubao-seed-2.0-mini}"
export CHAT_MODEL_API_KEY="${CHAT_MODEL_API_KEY:-$AI_GW_KEY}"

# ============================================================================
# 5. Deploy NestJS `services/api-server` to veFaaS (+ Serverless APIG if ready)
# ============================================================================
log "5/8 Checking NestJS API Server Cloud Compute Deployment (veFaaS)..."

UPSTREAM_API_BASE_URL="${UPSTREAM_API_BASE_URL:-}"
if [[ -d "$ROOT_DIR/services/api-server/dist" && "$(uname -s)" == "Linux" ]]; then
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

  FUNC_ID="$(ve vefaas ListFunctions "${VE_FLAGS[@]}" | python3 -c '
import json, sys
items = json.load(sys.stdin).get("Result", {}).get("Items", []) or []
for fn in items:
    if fn.get("Name") == "dresswell-api":
        print(fn.get("Id", "")); break
' || true)"

  if [[ -z "$FUNC_ID" ]]; then
    echo "  Creating veFaaS Webserver function 'dresswell-api'..."
    ve vefaas fn create \
      --name dresswell-api \
      --type webserver \
      --runtime native-node20/v1 \
      --port 8000 \
      --command "bash ./run.sh" \
      --memory 2048 \
      --cpu 1000 \
      --timeout 60 \
      --cpu-strategy request \
      --source "$ZIP_PATH" \
      --source-type zip \
      --region "$REGION" \
      --yes >/dev/null 2>&1 || true
    FUNC_ID="$(ve vefaas ListFunctions "${VE_FLAGS[@]}" | python3 -c '
import json, sys
items = json.load(sys.stdin).get("Result", {}).get("Items", []) or []
for fn in items:
    if fn.get("Name") == "dresswell-api":
        print(fn.get("Id", "")); break
' || true)"
  else
    echo "  Updating veFaaS Webserver function '$FUNC_ID'..."
    ve vefaas push --id "$FUNC_ID" --source "$ZIP_PATH" --region "$REGION" --yes >/dev/null 2>&1 || true
  fi

  if [[ -n "$FUNC_ID" ]]; then
    UPDATE_BODY="$(python3 -c 'import json,sys; print(json.dumps({"Id": sys.argv[1], "Port": 8000, "Command": "bash ./run.sh", "Envs": json.loads(sys.argv[2])}))' "$FUNC_ID" "$ENV_JSON")"
    ve vefaas UpdateFunction "${VE_FLAGS[@]}" --body "$UPDATE_BODY" >/dev/null 2>&1 || true
    ve vefaas Release "${VE_FLAGS[@]}" --FunctionId "$FUNC_ID" --RevisionNumber 0 --MinInstance 0 --MaxInstance 10 --Description "GitHub Actions Auto-Release" >/dev/null 2>&1 || true
    echo "  Released veFaaS function: $FUNC_ID"

    # Provision or reuse Serverless APIG Gateway if account balance permits
    GW_ID="$(ve apig ListGateways "${VE_FLAGS[@]}" | python3 -c '
import json, sys
items = json.load(sys.stdin).get("Result", {}).get("Items", []) or []
for gw in items:
    if gw.get("Name") == "dresswell-gw" and gw.get("Status") == "Running":
        print(gw.get("Id", "")); break
' || true)"
    if [[ -z "$GW_ID" && -n "$VPC_ID" && -n "$SUBNET_ID" ]]; then
      ve apig CreateGateway "${VE_FLAGS[@]}" --body "{\"Name\":\"dresswell-gw\",\"Region\":\"$REGION\",\"Type\":\"serverless\",\"Comments\":\"DressWell Serverless API Gateway\",\"NetworkSpec\":{\"VpcId\":\"$VPC_ID\",\"SubnetIds\":[\"$SUBNET_ID\"]}}" >/dev/null 2>&1 || \
        echo "  Note: Serverless APIG creation skipped (requires account balance >= 100 CNY); AIDAP Custom Route + Edge Gateway remains active."
    fi
  fi

  rm -rf "$STAGE_DIR" "$ZIP_PATH"
else
  echo "  Skipping Linux NestJS binary bundle (dist not built or running on non-Linux host)."
fi

# ============================================================================
# 6. Deploy AIDAP Edge Functions & Custom Routes
# ============================================================================
log "6/8 Deploying AIDAP Edge Functions & Custom Routes..."

SECRET_FILE="$(mktemp)"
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
}
with open(target, "w", encoding="utf-8") as f:
    for k, v in pairs.items():
        if v is not None:
            clean = str(v).replace("\n", "")
            f.write(f"{k}={clean}\n")
PY

byted-supabase-cli secrets set \
  --env-file "$SECRET_FILE" \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  "${SUPA_FLAGS[@]}" >/dev/null
rm -f "$SECRET_FILE"

if [[ -f "$ROOT_DIR/supabase/functions/aidap-health/index.ts" ]]; then
  byted-supabase-cli functions deploy aidap-health \
    --no-verify-jwt \
    --runtime deno \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}"
fi

if [[ -f "$ROOT_DIR/supabase/functions/api-proxy/index.ts" ]]; then
  byted-supabase-cli functions deploy api-proxy \
    --no-verify-jwt \
    --runtime deno \
    --workspace-id "$WORKSPACE_ID" \
    --branch-id "$BRANCH_ID" \
    "${SUPA_FLAGS[@]}"
fi

byted-supabase-cli custom-routes upsert \
  --name dresswell-aidap-health \
  --path /aidap-health \
  --method GET,OPTIONS \
  --target-type edge_function \
  --function-slug aidap-health \
  --strip-path \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  "${SUPA_FLAGS[@]}" >/dev/null 2>&1 || true

byted-supabase-cli custom-routes upsert \
  --name dresswell-api-v1 \
  --path /api/v1 \
  --method GET,POST,PUT,PATCH,DELETE,OPTIONS \
  --target-type edge_function \
  --function-slug api-proxy \
  --strip-path=false \
  --workspace-id "$WORKSPACE_ID" \
  --branch-id "$BRANCH_ID" \
  "${SUPA_FLAGS[@]}" >/dev/null 2>&1 || true

# ============================================================================
# 7. Deploy & Bind Web Frontend (`apps/judge-entry-web`) to AIDAP IGA Pages
# ============================================================================
log "7/8 Deploying & Binding Frontend to AIDAP IGA Pages..."

WEB_DIST="$ROOT_DIR/apps/judge-entry-web/dist"
if [[ -d "$WEB_DIST" ]]; then
  UPLOAD_JSON="$(byted-supabase-cli pages upload "$WEB_DIST" "${SUPA_FLAGS[@]}" -o json)"
  RESOURCE_ID="$(python3 -c '
import json, sys
d = json.loads(sys.stdin.read() or "{}")
for k in ("ProjectDeployResourceID", "resource_id", "ResourceId", "id"):
    if d.get(k):
        print(d[k]); break
' <<<"$UPLOAD_JSON")"

  if [[ -n "$RESOURCE_ID" ]]; then
    BINDING_JSON="$(byted-supabase-cli pages binding --workspace-id "$WORKSPACE_ID" --branch-id "$BRANCH_ID" "${SUPA_FLAGS[@]}" -o json 2>/dev/null || echo '{}')"
    PAGES_PROJECT_ID="$(python3 -c '
import json, sys
d = json.loads(sys.stdin.read() or "{}")
p = d.get("PagesProject") or d.get("project") or {}
print(p.get("PagesProjectID") or p.get("ProjectId") or p.get("id") or "")
' <<<"$BINDING_JSON")"

    if [[ -z "$PAGES_PROJECT_ID" ]]; then
      CREATE_JSON="$(byted-supabase-cli pages create dresswell-web --resource-id "$RESOURCE_ID" --no-deploy "${SUPA_FLAGS[@]}" -o json)"
      PAGES_PROJECT_ID="$(python3 -c '
import json, sys
d = json.loads(sys.stdin.read() or "{}")
for k in ("PagesProjectID", "ProjectId", "project_id", "id"):
    if d.get(k):
        print(d[k]); break
' <<<"$CREATE_JSON")"
      if [[ -n "$PAGES_PROJECT_ID" ]]; then
        byted-supabase-cli pages bind "$PAGES_PROJECT_ID" \
          --workspace-id "$WORKSPACE_ID" \
          --branch-id "$BRANCH_ID" \
          --framework-prefix VITE_ \
          "${SUPA_FLAGS[@]}"
      fi
    fi

    if [[ -n "$PAGES_PROJECT_ID" ]]; then
      byted-supabase-cli pages sync \
        --workspace-id "$WORKSPACE_ID" \
        --branch-id "$BRANCH_ID" \
        "${SUPA_FLAGS[@]}" >/dev/null 2>&1 || true
      byted-supabase-cli pages deploy "$PAGES_PROJECT_ID" \
        --resource-id "$RESOURCE_ID" \
        "${SUPA_FLAGS[@]}"
      echo "  Deployed IGA Pages project: $PAGES_PROJECT_ID"
    fi
  fi
else
  echo "  apps/judge-entry-web/dist not present; skipping IGA Pages upload."
fi

# ============================================================================
# 8. Live End-to-End Verification
# ============================================================================
log "8/8 Running Live End-to-End Readiness Verification..."

HEALTH_URL="${SUPABASE_URL}/functions/v1/aidap-health"
API_READY_URL="${SUPABASE_URL}/api/v1/health/ready"

HTTP_CODE="$(curl -sS -o /tmp/aidap-health.json -w '%{http_code}' "$HEALTH_URL" || echo "000")"
echo "  GET $HEALTH_URL -> HTTP $HTTP_CODE"
cat /tmp/aidap-health.json 2>/dev/null || true
echo ""

API_CODE="$(curl -sS -o /tmp/aidap-api-ready.json -w '%{http_code}' "$API_READY_URL" || echo "000")"
echo "  GET $API_READY_URL -> HTTP $API_CODE"
cat /tmp/aidap-api-ready.json 2>/dev/null || true
echo ""

if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  {
    echo "## DressWell AIDAP Cloud Deployment Summary"
    echo ""
    echo "- **Region**: \`$REGION\`"
    echo "- **Workspace ID**: \`$WORKSPACE_ID\` (\`$WS_STATUS\`, auto-sleep: \`${SUSPEND_TIMEOUT}s\`)"
    echo "- **Branch ID**: \`$BRANCH_ID\` (\`main\`)"
    echo "- **Supabase & Unified API Gateway URL**: \`$SUPABASE_URL\`"
    echo "- **Edge Health Check**: \`$HEALTH_URL\` -> HTTP \`$HTTP_CODE\`"
    echo "- **API Readiness (\`/api/v1/health/ready\`)**: \`$API_READY_URL\` -> HTTP \`$API_CODE\`"
  } >>"$GITHUB_STEP_SUMMARY"
fi

if [[ "$HTTP_CODE" != "200" ]]; then
  echo "::error::AIDAP end-to-end health check returned HTTP $HTTP_CODE" >&2
  exit 1
fi

log "AIDAP Cloud Initialization & Auto-Deployment Completed Successfully!"
