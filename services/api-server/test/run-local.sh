#!/usr/bin/env bash
# Usage: npm run api:selftest [-- --serve | --recovery]
set -euo pipefail
umask 077

root="$(cd "$(dirname "$0")/../../.." && pwd)"
mode="${1:-}"
if [[ "$mode" == --recovery ]]; then
  CLIENT_DIR="${CLIENT_DIR:-$root/client}"
elif [[ -n "$mode" && "$mode" != --serve ]]; then
  echo "Usage: npm run api:selftest [-- --serve | --recovery]" >&2
  exit 2
fi
docker info >/dev/null
if [[ -n "${CLIENT_DIR:-}" ]]; then
  CLIENT_DIR="$(cd "$CLIENT_DIR" && pwd)"
  test -f "$CLIENT_DIR/src/PersonalPreview.tsx"
fi
scratch="$(mktemp -d /tmp/dresswell-http.XXXXXXXX)"
project="dresswell-http-$(node -p 'require("crypto").randomUUID().slice(0,12)')"
stack="$scratch/stack"
server_pid=
edge_pid=
client_pid=
started=
network=
export SUPABASE_TELEMETRY_DISABLED=1 NODE_ENV=test
serve_evidence_mode="${PRICE_EVIDENCE_MODE:-}"
unset DRESSWELL_MEMBER_MODELS DATABASE_URL DIRECT_URL SUPABASE_URL SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY \
  SUPABASE_STORAGE_BUCKET_USER_PHOTOS UPSTREAM_API_BASE_URL PRICE_EVIDENCE_MODE

function cleanup_dresswell_http() {
  for pid in "$client_pid" "$edge_pid" "$server_pid"; do
    if [[ -n "$pid" ]]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done
  if [[ -n "$started" ]]; then
    if ! "$cli" stop --workdir "$stack" --no-backup >/dev/null 2>&1; then
      echo "Could not remove disposable Docker project $project" >&2
    fi
  fi
  if [[ -n "$network" ]]; then
    docker network rm "$network" >/dev/null 2>&1 || true
  fi
  rm -rf -- "$scratch"
}
trap cleanup_dresswell_http EXIT
trap 'exit 130' INT TERM

# Copy only source files. Never read a developer's .env, cloud project or linked database.
mkdir -p "$stack/supabase" "$scratch/app"/{services/api-server,client/src,docs/api,infra/aidap,data}
cd "$root"
cp package.json package-lock.json "$scratch/app/"
cp -R services/api-server/{package.json,copy-resources.mjs,tsconfig.json,prisma,src,test} "$scratch/app/services/api-server/"
cp -R client/src/assets "$scratch/app/client/src/"
mkdir -p "$scratch/app/supabase/functions/api-proxy"
cp supabase/functions/api-proxy/{stylist,search,advisor}.ts "$scratch/app/supabase/functions/api-proxy/"
cp docs/api/openapi.yaml "$scratch/app/docs/api/"
cp infra/aidap/{baseline-schema.sql,client-api.sql,init-aidap-cloud.sql} "$scratch/app/infra/aidap/"
cp data/products.sample.json "$scratch/app/data/"
cd "$scratch/app"
cli="${SUPABASE_BIN:-$(command -v supabase || true)}"
if [[ -z "$cli" ]]; then
  package="@supabase/cli-$(node -p 'process.platform+"-"+process.arch')"
  npm install --prefix "$scratch/tools" --no-audit --no-fund --prefer-offline --ignore-scripts "$package@2.99.0"
  cli="$scratch/tools/node_modules/$package/bin/supabase-go"
fi
npm ci --no-audit --no-fund --prefer-offline
npm --workspace services/api-server run prisma:generate
npm run api:build

cat >"$stack/supabase/config.toml" <<TOML
project_id = "$project"
[api]
port = 55221
schemas = ["public"]
[db]
port = 55222
shadow_port = 55220
major_version = 17
[db.seed]
enabled = false
[auth]
jwt_expiry = ${LOCAL_JWT_SECONDS:-3600}
[auth.email]
enable_signup = true
enable_confirmations = false
[auth.rate_limit]
sign_in_sign_ups = 1000
token_refresh = 1000
email_sent = 1000
[storage]
enabled = true
file_size_limit = "15MiB"
TOML
docker network create --driver bridge --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 "$project" >/dev/null
network="$project"
started=1
"$cli" start --network-id "$network" --workdir "$stack" \
  -x realtime,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor >/dev/null
"$cli" status --workdir "$stack" -o env >"$scratch/local.env"
source "$scratch/local.env"
export SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY"
export DATABASE_URL="$DB_URL" DIRECT_URL="$DB_URL" API_SERVER_HOST=127.0.0.1 API_SERVER_PORT=55230
export DRESSWELL_TEST_ISOLATED=1
node --input-type=module -e 'import {requireLocalStack} from "./services/api-server/test/http.mjs"; requireLocalStack()'
npm --workspace services/api-server run prisma:deploy
docker exec -i "supabase_db_$project" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d postgres \
  <infra/aidap/client-api.sql
docker exec -i "supabase_db_$project" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d postgres \
  <infra/aidap/init-aidap-cloud.sql
npm run api:test

if [[ -n "${CLIENT_DIR:-}" || "$mode" == --serve ]]; then
  if [[ "$serve_evidence_mode" == "acceptance_fixture" ]]; then
    export PRICE_EVIDENCE_MODE=acceptance_fixture
  fi
  node services/api-server/dist/src/main.js &
  server_pid=$!
  function await_dresswell_ready() {
    curl --silent --fail --retry 12 --retry-delay 1 --retry-connrefused --max-time 6 \
      "http://127.0.0.1:$API_SERVER_PORT/api/v1/health/ready" >/dev/null
  }
  await_dresswell_ready
  kill -0 "$server_pid"
  if command -v deno >/dev/null; then
    # Keep relative imports beside the temporary Edge entry point.
    cp "$root"/supabase/functions/api-proxy/*.ts "$scratch/"
    sed 's/^Deno.serve(async/Deno.serve({hostname: "127.0.0.1", port: 55232}, async/' \
      "$root/supabase/functions/api-proxy/index.ts" >"$scratch/edge.ts"
    UPSTREAM_API_BASE_URL=http://127.0.0.1:55230 DENO_DIR="$scratch/deno" deno run \
      --allow-env=DRESSWELL_MEMBER_MODELS,VISION_MODEL_NAME,CHAT_MODEL_NAME,UPSTREAM_API_BASE_URL,SUPABASE_URL,SUPABASE_ANON_KEY,SUPABASE_SERVICE_ROLE_KEY,DRESSWELL_BUCKET_USER_PHOTOS,SUPABASE_STORAGE_BUCKET_USER_PHOTOS,PRICE_EVIDENCE_MODE,NODE_ENV,MAINTENANCE_API_TOKEN \
      --allow-net=127.0.0.1:55221,127.0.0.1:55230,127.0.0.1:55232 "$scratch/edge.ts" &
    edge_pid=$!
    export API_SERVER_PORT=55232
    await_dresswell_ready
    kill -0 "$edge_pid"
  fi
fi

if [[ -n "${CLIENT_DIR:-}" ]]; then
  mkdir -p "$scratch/client" "$scratch/supabase/functions/api-proxy"
  cp "$root/supabase/functions/api-proxy/search.ts" "$scratch/supabase/functions/api-proxy/"
  cp -R "$CLIENT_DIR"/{package.json,package-lock.json,index.html,src,tsconfig.json} "$scratch/client/"
  (cd "$scratch/client" && npm ci --no-audit --no-fund --prefer-offline)
  if [[ -f "$CLIENT_DIR/scripts/prepare-advisor.mjs" ]]; then
    mkdir -p "$scratch/client/scripts"
    cp "$CLIENT_DIR/scripts/prepare-advisor.mjs" "$scratch/client/scripts/"
    model="$CLIENT_DIR/.advisor/mobilenet_v3_small.tflite"
    [[ -f "$model" ]] || model=""
    node "$scratch/client/scripts/prepare-advisor.mjs" "$model"
  fi
  if [[ "$mode" == --recovery ]]; then
    CLIENT_DIR="$scratch/client" node services/api-server/test/recovery.mjs
  else
    CLIENT_DIR="$scratch/client" node services/api-server/test/preview.mjs
  fi
fi
if [[ "$mode" == --serve ]]; then
  node services/api-server/test/seed.mjs "$scratch/member.json"
  if [[ -n "${CLIENT_DIR:-}" ]]; then
    CLIENT_DIR="$scratch/client" node services/api-server/test/client.mjs --serve &
    client_pid=$!
    curl --silent --fail --retry 8 --retry-delay 1 --retry-connrefused --max-time 5 \
      http://127.0.0.1:55231/ >/dev/null
    kill -0 "$client_pid"
    echo "Client http://127.0.0.1:55231/"
  fi
  echo "API http://127.0.0.1:$API_SERVER_PORT/api/v1"
  echo "Temporary login $scratch/member.json"
  echo "Ctrl+C stops the local stack and removes the account and all test data."
  wait "$server_pid"
fi
