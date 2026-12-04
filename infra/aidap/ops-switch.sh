#!/usr/bin/env bash
set -euo pipefail

# Exclusive AIDAP Power Switch for the DressWell Group-Chat Ops Agent (`dresswell-ops-bot`)
# Usage:
#   bash infra/aidap/ops-switch.sh status
#   bash infra/aidap/ops-switch.sh on      # Turn ON (Stopped/Suspended -> Running + Ready)
#   bash infra/aidap/ops-switch.sh off     # Hard OFF (Running/Suspended -> Stopped; blocks auto-wake)
#   bash infra/aidap/ops-switch.sh sleep   # Soft Sleep (Running -> Suspended; wakes on HTTP traffic)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export PATH="$HOME/.local/bin:/usr/local/bin:$PATH"

ACTION="${1:-status}"
REGION="${VOLCENGINE_REGION:-${AIDAP_REGION:-cn-beijing}}"
WORKSPACE_ID="${AIDAP_WORKSPACE_ID:-dandy-ivy-2dcdf546}"
BRANCH_ID="${AIDAP_BRANCH_ID:-br-zappy-cow-0c18ba64}"
SUPABASE_URL="${SUPABASE_URL:-https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com}"
OPS_PROFILE="${OPS_PROFILE_NAME:-dresswell-ops-bot}"

if ! command -v ve >/dev/null 2>&1 || ! command -v byted-supabase-cli >/dev/null 2>&1; then
  VOLC_PROFILE_NAME="$OPS_PROFILE" bash "$ROOT_DIR/infra/aidap/install-volc-clis.sh" >/dev/null
fi

if [[ -n "${VOLCENGINE_ACCESS_KEY:-}" && -n "${VOLCENGINE_SECRET_KEY:-}" ]]; then
  ve configure set \
    --profile "$OPS_PROFILE" \
    --mode ak \
    --region "$REGION" \
    --access-key "$VOLCENGINE_ACCESS_KEY" \
    --secret-key "$VOLCENGINE_SECRET_KEY" >/dev/null
  byted-supabase-cli configure set \
    --profile "$OPS_PROFILE" \
    --access-key "$VOLCENGINE_ACCESS_KEY" \
    --secret-key "$VOLCENGINE_SECRET_KEY" \
    --region "$REGION" >/dev/null
fi

VE_ARGS=(--profile "$OPS_PROFILE" --region "$REGION")
SUPA_ARGS=(--profile "$OPS_PROFILE" --region "$REGION")

get_ws_status() {
  ve aidap DescribeWorkspaceDetail --WorkspaceId "$WORKSPACE_ID" "${VE_ARGS[@]}" --query "Result.Workspace.WorkspaceStatus" --output text
}

get_br_status() {
  byted-supabase-cli branches list --workspace-id "$WORKSPACE_ID" "${SUPA_ARGS[@]}" -o json 2>/dev/null | python3 -c "
import json, sys
items = json.loads(sys.stdin.read() or '[]')
items = items if isinstance(items, list) else items.get('branches', [])
m = [b for b in items if b.get('BranchId') == '$BRANCH_ID'] or items
print((m[0].get('BranchStatus') or m[0].get('status') or 'Unknown') if m else 'Unknown')
" || echo "Unknown"
}

case "$ACTION" in
  status)
    WS="$(get_ws_status)"
    BR="$(get_br_status)"
    python3 - <<PY
import json
ws = "$WS"
br = "$BR"
meaning = {
    "Running": "运行中（正常提供服务，闲置 5 分钟自动进入休眠省电）",
    "Suspended": "自动休眠打盹中（已开启状态，有接口请求约 6 秒自动唤醒，闲置零算力费）",
    "Stopped": "人工硬关停（完全锁死停机，外部流量与 CI 均无法唤醒，零费用）",
    "Stopping": "正在关停中...",
    "Starting": "正在启动中...",
    "Closed": "账户欠费关停（需管理员给火山引擎账号 2131329250 充值）",
}.get(ws, ws)
print(json.dumps({
    "workspaceId": "$WORKSPACE_ID",
    "branchId": "$BRANCH_ID",
    "workspaceStatus": ws,
    "branchStatus": br,
    "summary": meaning,
    "endpoint": "$SUPABASE_URL",
}, ensure_ascii=False, indent=2))
PY
    ;;

  on|start|wake)
    WS="$(get_ws_status)"
    if [[ "$WS" == "Closed" ]]; then
      echo "ERROR: AIDAP 实例处于欠费关停 (Closed) 状态，请联系管理员充值火山引擎账号 2131329250。" >&2
      exit 2
    fi
    if [[ "$WS" == "Stopping" ]]; then
      echo "实例正在关停过渡中，等待变为 Stopped 后再启动..."
      for _ in $(seq 1 25); do
        WS="$(get_ws_status)"
        [[ "$WS" != "Stopping" ]] && break
        sleep 3
      done
    fi
    if [[ "$WS" == "Stopped" || "$WS" == "Paused" ]]; then
      byted-supabase-cli projects start --workspace-id "$WORKSPACE_ID" "${SUPA_ARGS[@]}" --yes >/dev/null
    elif [[ "$WS" == "Suspended" ]]; then
      curl -sS --max-time 20 "${SUPABASE_URL}/api/v1/health/ready" >/dev/null 2>&1 || \
        byted-supabase-cli projects wake --workspace-id "$WORKSPACE_ID" "${SUPA_ARGS[@]}" --yes >/dev/null 2>&1 || true
    fi
    for _ in $(seq 1 30); do
      WS="$(get_ws_status)"
      BR="$(get_br_status)"
      if [[ "$WS" == "Running" && ( "$BR" == "Ready" || "$BR" == "Running" || "$BR" == "Active" ) ]]; then
        break
      fi
      sleep 3
    done
    "$0" status
    ;;

  off|stop)
    WS="$(get_ws_status)"
    if [[ "$WS" == "Stopped" ]]; then
      "$0" status
      exit 0
    fi
    if [[ "$WS" == "Closed" ]]; then
      echo "ERROR: AIDAP 实例当前处于欠费关停 (Closed) 状态。" >&2
      exit 2
    fi
    byted-supabase-cli projects stop --workspace-id "$WORKSPACE_ID" "${SUPA_ARGS[@]}" --yes >/dev/null
    # Wait ~2s for async state transition to begin, then poll until Stopped
    sleep 3
    for _ in $(seq 1 30); do
      WS="$(get_ws_status)"
      if [[ "$WS" == "Stopped" ]]; then
        break
      fi
      sleep 3
    done
    "$0" status
    ;;

  sleep|suspend)
    WS="$(get_ws_status)"
    if [[ "$WS" == "Running" ]]; then
      byted-supabase-cli projects sleep --workspace-id "$WORKSPACE_ID" "${SUPA_ARGS[@]}" --yes >/dev/null
      sleep 3
      for _ in $(seq 1 20); do
        WS="$(get_ws_status)"
        [[ "$WS" == "Suspended" ]] && break
        sleep 3
      done
    fi
    "$0" status
    ;;

  *)
    echo "Usage: bash infra/aidap/ops-switch.sh [status|on|off|sleep]" >&2
    exit 1
    ;;
esac
