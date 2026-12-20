# DressWell × Volcano Engine AIDAP — Team & AI Agent Operations Guide

> **How to use with Cursor / Claude Code / Codex**:
> Teammates can attach or reference `@infra/aidap/AGENT_GUIDE.md` in any AI coding conversation. This runbook gives an AI Agent the complete cloud topology, CLI commands, secret/database/deployment workflows, repository rules, and troubleshooting playbook without guessing.

---

## 1. Cloud Topology & Fixed Identifiers

| Resource | Identifier / Endpoint | Notes |
| --- | --- | --- |
| **GitHub Repository** | `MXH814/DressWell` | Default branch is **`main`** (protected: PR + `repository-checks` + 1 review required) |
| **Volcano Engine Region** | `cn-beijing` | Account ID `2131329250` |
| **AIDAP Workspace** | `dandy-ivy-2dcdf546` | Name: `Supabase-e9en57`, Engine: `Supabase_1_24` |
| **AIDAP Default Branch** | `br-zappy-cow-0c18ba64` | Branch name: `main` |
| **Idle Auto-Sleep** | `SuspendTimeoutSeconds = 300` | Sleeps after **5 minutes** of inactivity; wakes in ~12–15s |
| **Unified Gateway URL (`SUPABASE_URL`)** | `https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com` | Hosts Auth (`/auth/v1`), Storage (`/storage/v1`), PostgREST (`/rest/v1`), Edge Functions (`/functions/v1`), Custom Routes (`/aidap-health`, `/api/v1`) |
| **AI Gateway Base URL** | `https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com/v1` | OpenAI-compatible (`/chat/completions`), default model `bytedance/doubao-seed-2.0-mini` |
| **PostgreSQL Direct Host** | `cp-bloom-spark-8d817c20.pg7.aidap-global.cn-beijing.volces.com:5432` | Database `postgres`, user `postgres`, `sslmode=require` |
| **Storage Private Buckets** | `dresswell-user-photos`, `dresswell-catalog-assets` | Private (`public=false`), `15 MB` limit, `jpeg/png/webp/heic/heif`, RLS enabled |
| **Exclusive Power-Switch IAM** | `dresswell-ops-bot` | **Only** group-chat `@运维Agent` can start/stop AIDAP (see [`OPS_AGENT_GUIDE.md`](./OPS_AGENT_GUIDE.md)) |
| **CI IAM Sub-Account** | `dresswell-ci` | Auto-deploy CI user; **explicitly denied** `StartWorkspace` / `StopWorkspace` / `DeleteWorkspace` |
| **Cloud VPC / Subnet** | `vpc-btal8a8il4ao5h0b2tgigkvy` / `subnet-btalit2g7nk05h0b2ukv0zec` | `cn-beijing` |

---

## 2. Red Lines for AI Agents (Read Before Acting)

1. **Never print or commit plaintext secrets**: Never echo `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` passwords, `VOLCENGINE_SECRET_KEY`, `JWT_SECRET`, or `~/.volcengine/config.json` in chat, logs, or tracked files. Only `SUPABASE_ANON_KEY` is client-public.
2. **Use `byted-supabase-cli`, NOT upstream `supabase` CLI or `bytedcli aidap`**:
   - Install/verify CLIs via `bash infra/aidap/install-volc-clis.sh` (binaries live in `~/.local/bin`; ensure `export PATH="$HOME/.local/bin:$PATH"`).
3. **NEVER run `byted-supabase-cli pages fast create`**: `pages fast create` **always creates a brand-new billable Supabase workspace**. Always reuse `--workspace-id dandy-ivy-2dcdf546 --branch-id br-zappy-cow-0c18ba64`.
4. **Respect `MXH814/DressWell` branch protection & `check_docs.py`**:
   - Default branch is **`main`** (not `master`). Direct pushes to `main` are rejected (`GH006`). Always create a feature branch + Pull Request.
   - Every push/PR runs `.github/scripts/check_docs.py`, which fails if `README.md`, `docs/course.md`, or `docs/research-plan.md` is missing, if any `.md` file is empty, or if any relative Markdown link (even inside inline code blocks!) points to a non-existent file. Always verify with `python3 .github/scripts/check_docs.py`.
5. **Keep RLS enabled on all `public` tables**: Never disable RLS on `public.*` tables; `anon` has access to `/rest/v1/*`. Backend Prisma (`postgres`) and `service_role` bypass RLS automatically.

---

## 3. How Automatic Deployment Works

Workflow file: `/.github/workflows/deploy-aidap.yml` (**Deploy to Volcano Engine AIDAP**)

- **Triggers**:
  1. Automatic trigger whenever a PR is merged (or pushed) into **`main`** (or `master`), except pure doc changes (`docs/**`, `README.md`).
  2. Manual one-click trigger in GitHub → **Actions** → **Deploy to Volcano Engine AIDAP** → **Run workflow** (`workflow_dispatch`).
- **Execution Pipeline (`infra/aidap/bootstrap-cloud.sh`)**:
  1. Checks `WorkspaceStatus`; automatically wakes `dandy-ivy-2dcdf546` if `Suspended` and waits until `Workspace=Running` & `Branch=Ready`.
  2. Ensures public endpoint access and `300s` idle auto-sleep (`0.5–2 CU`).
  3. Runs `prisma migrate deploy` against AIDAP PostgreSQL + executes `supabase-storage-policies.sql` and `init-aidap-cloud.sql` (buckets + RLS).
  4. Ensures Supabase Auth (`external_anonymous_users_enabled=true`, `mailer_autoconfirm=true`) and AI Gateway daily quota (`5,000,000` tokens).
  5. Bundles production runtime dependencies (`npm ci --omit=dev` + Linux Prisma query engine) & releases `services/api-server` to Volcano Engine `veFaaS` (`dresswell-api`, runtime `native-node24/v1`, scale-to-zero `CpuStrategy=request`, `MinInstance=0`) via `GenTempTosObjectUrl`, waits for `GetReleaseStatus=done`, and automatically provisions/binds Serverless APIG (`dresswell-gw` -> `GatewayService` -> `VeFaas Upstream` -> `/` `Route`) to populate `UPSTREAM_API_BASE_URL` when not explicitly supplied (Serverless APIG creation requires Volcano Engine account `2131329250` balance >= `100 CNY`).
  6. Syncs Edge Function secrets, deploys `aidap-health` and `api-proxy`, and upserts Custom Routes `/aidap-health` and `/api/v1`.
  7. Uploads, binds (`pages bind`), syncs env vars (`pages sync`), and deploys `client/dist` to AIDAP IGA Pages (`dresswell-web`).
  8. Verifies both health endpoints, `/api/v1/public/examples` through the gateway, product totals by platform and maintenance-token checks.

---

## 4. Common Operations

### 4.1 How to Add or Rotate Secrets & Environment Variables

Depending on who consumes the variable, update the corresponding target(s):

1. **GitHub Actions CI/CD (Source of truth for automated deployments)**:
   - Sensitive secret (API keys, tokens, DB URLs) — pipe via stdin so it never appears in shell history:
     ```bash
     printf '%s' "$NEW_SECRET_VALUE" | gh secret set MY_NEW_SECRET -R MXH814/DressWell
     ```
   - Non-sensitive configuration variable:
     ```bash
     gh variable set MY_NEW_CONFIG --body "some_value" -R MXH814/DressWell
     ```
2. **Wire into Backend (`services/api-server`) or Edge Functions**:
   - In `.github/workflows/deploy-aidap.yml`: add `MY_NEW_SECRET: ${{ secrets.MY_NEW_SECRET }}` under `env:`.
   - If **NestJS (`veFaaS`)** needs it at runtime: add `"MY_NEW_SECRET"` to the `keys = [...]` list in Step 5 of `infra/aidap/bootstrap-cloud.sh`.
   - If **Supabase Edge Functions (`supabase/functions/*`)** need it at runtime:
     - Note: Edge Function secret names **cannot start with `SUPABASE_`** (use `DRESSWELL_*` instead).
     - Immediate hot-update via CLI (requires workspace `Running`):
       ```bash
       export PATH="$HOME/.local/bin:$PATH"
       byted-supabase-cli secrets set MY_NEW_SECRET="$VALUE" \
         --workspace-id dandy-ivy-2dcdf546 \
         --branch-id br-zappy-cow-0c18ba64
       ```
     - Persist across CI deploys by adding it to `pairs = {...}` in Step 6 of `infra/aidap/bootstrap-cloud.sh`.

---

### 4.2 How to Write Data or Change Schema in PostgreSQL

> **Important — `Suspended` vs `Stopped`**:
> - If AIDAP is **`Suspended`** (normal 5-min idle auto-sleep while ON), any plain HTTP request wakes it automatically in ~6s:
>   ```bash
>   curl -sS --max-time 25 https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com/api/v1/health/ready
>   ```
> - If AIDAP is **`Stopped`** (hard-locked OFF), neither teammates nor `dresswell-ci` have IAM permission to start it (`AccessDenied`). Ask `@运维Agent 开启 AIDAP` in the team group chat (backed by [`OPS_AGENT_GUIDE.md`](./OPS_AGENT_GUIDE.md)).

There are **3 supported ways** to write data or modify schema:

1. **Method A — Import product snapshots through the gateway**

   The Edge function handles the three routes below directly, even when the client API has
   a separate upstream. Use the gateway origin from section 1 as `--base-url` with the existing
   local importer. Set only `MAINTENANCE_API_TOKEN` via the private local environment.
   Never send database credentials or a service-role key to the importer.

   | Route under `/api/v1/product-pool` | Access | Expected result |
   | --- | --- | --- |
   | `GET /stats` | Public | `data.totalProducts`, `searchableProducts` and `platformGroups` |
   | `POST /import` | `x-maintenance-token` | Committed `data.batchId` and counts |
   | `GET /batches/{batchId}` | `x-maintenance-token` | The same immutable batch result or HTTP 404 |

   Send UTF-8 JSON in the [sample format](../../data/README.md) with `batchSource` and
   1–500 items per request (up to 2 MiB). Preserve source prices as decimal strings, links,
   stock and `rawPayload`. Imported items start pending. This operation does not fetch
   images, create embeddings or verify current prices.

   - Split the source in stable order. One transaction upserts by `platform + externalId`,
     preserving product IDs and curated tags. Duplicate keys within a request return HTTP 400.
   - Save the input range and batch ID. Check `status=completed`, `failedCount=0` and
     `insertedCount + updatedCount = succeededCount = totalCount`. Only inserts raise the pool total.
   - On timeout or 5xx, look up the batch if known. Otherwise retry the identical source,
     item order and content with backoff. Replays return the original result without overwriting
     later changes. Correct a 400/413 before resubmitting. Stop on 403 and check the token.
   - A database error rolls back products and batch together. Automatic deployments use
     read-only probes. Full sample uploads in CI run only against a disposable database.
     For the first real import into an empty pool, the manual deployment option
     `import_first_five` takes one unchanged record per platform from the verified source.
     It defaults to off. Re-import these keys normally in the full run and count them as updates.

2. **Method B — Schema Changes & Migrations via Prisma (Recommended for table/column changes)**
   1. Edit `services/api-server/prisma/schema.prisma`.
   2. Generate a new migration SQL file under `services/api-server/prisma/migrations/<timestamp>_<name>/migration.sql`:
      ```bash
      node scripts/with-root-env.mjs npx --prefix services/api-server prisma migrate dev --name add_my_feature
      ```
   3. If you added a **new table** in `public`, also add its table name to the RLS `tables TEXT[]` array in [`init-aidap-cloud.sql`](./init-aidap-cloud.sql) so PostgREST RLS stays enabled!
   4. Commit & merge to `main` — GitHub Actions automatically runs `prisma migrate deploy` on cloud PostgreSQL.

3. **Method C — Direct SQL / Ad-Hoc Data Seed via `byted-supabase-cli db query` (Great for AI Agents & quick verification)**
   Works over HTTPS management API even without local `psql`:
   ```bash
   export PATH="$HOME/.local/bin:$PATH"

   # Inline SQL query (returns JSON)
   byted-supabase-cli db query \
     "SELECT count(*)::int AS user_count FROM public.\"User\";" \
     --workspace-id dandy-ivy-2dcdf546 \
     --branch-id br-zappy-cow-0c18ba64 \
     -o json

   # Execute a .sql seed file
   byted-supabase-cli db query \
     -f path/to/seed.sql \
     --workspace-id dandy-ivy-2dcdf546 \
     --branch-id br-zappy-cow-0c18ba64 \
     -o json
   ```
   *(Developers can also open a visual table browser locally via `node scripts/with-root-env.mjs npx --prefix services/api-server prisma studio`.)*

---

### 4.3 Local Teammate Onboarding

1. **Install Volcano & AIDAP CLIs**:
   ```bash
   bash infra/aidap/install-volc-clis.sh
   export PATH="$HOME/.local/bin:$PATH"
   ```
2. **Authenticate CLI** (either browser SSO if granted Volcano IAM access, or CI/dev AK/SK shared via team password manager):
   ```bash
   # Option A: Browser login
   byted-supabase-cli login --region cn-beijing

   # Option B: AK/SK profile
   byted-supabase-cli configure set --profile dresswell-dev --access-key <AK> --secret-key <SK> --region cn-beijing
   ```
3. **Link Workspace & Pull Local `.env`**:
   - Copy `.env.example` to `.env` (`.env` is gitignored) and fill `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or fetch them via:
     ```bash
     ve aidap DescribeSupabaseDeployEnvVars --WorkspaceId dandy-ivy-2dcdf546 --BranchId br-zappy-cow-0c18ba64 --region cn-beijing
     ```

---

## 5. AI Agent Troubleshooting Playbook

When a teammate reports an error, follow this symptom-to-fix table:

| Symptom / Error | Root Cause | Diagnostic & Fix Commands |
| --- | --- | --- |
| **`HTTP 503: {"message":"workspace or branch is not ready"}`** or `OperationDenied_BranchNotReady` | Either auto-sleeping (`Suspended` after 5 min idle) or hard-locked OFF (`Stopped` by `@运维Agent`) | 1. Check status: `ve aidap DescribeWorkspaceDetail --WorkspaceId dandy-ivy-2dcdf546 --region cn-beijing --query "Result.Workspace.WorkspaceStatus"`<br>2. If `Suspended`: send any HTTP GET (`curl -sS --max-time 25 https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com/api/v1/health/ready`) — wakes in ~6s.<br>3. If `Stopped`: ask `@运维Agent 开启 AIDAP` in the group chat (only `dresswell-ops-bot` has `StartWorkspace` / `StopWorkspace` IAM permission). |
| **`WorkspaceStatus: "Closed"`** or `OperationDenied_InvalidWorkspaceStatus` on `projects start` | Volcano Engine account `2131329250` has `AvailableBalance <= 0` (arrears > 2h shuts workspace down; > 7d deletes it!) | 1. Check balance (root profile): `ve billing QueryBalanceAcct --region cn-beijing`<br>2. Top up account `2131329250` so `AvailableBalance > 0`; workspace recovers to `Suspended`/`Running`, then run `bash infra/aidap/bootstrap-cloud.sh` (which also re-enables public endpoints). |
| **GitHub push rejected: `GH006: Protected branch update failed for refs/heads/main`** | `MXH814/DressWell` protects `main` (requires PR + `repository-checks` + 1 collaborator review) | Never push directly to `main`. Push a feature branch (`git checkout -b feat/... && git push -u origin HEAD`), open a PR (`gh pr create`), wait for `repository-checks`, and request 1 review (or use `bash infra/aidap/push-to-dresswell.sh`). |
| **CI `repository-checks` fails in `check_docs.py`** | Broken relative link in any `.md` file, empty `.md` file, or deleted `README.md` / `docs/course.md` / `docs/research-plan.md` | Run `python3 .github/scripts/check_docs.py` locally before pushing. Fix relative paths or wrap code/route paths in backticks `` `/api/v1` `` instead of Markdown links. |
| **Prisma `P3005: The database schema is not empty`** | AIDAP pre-creates `public.health_check`, so an unbaselined DB looks non-empty to Prisma | Mark baseline applied: `npx --prefix services/api-server prisma migrate resolve --applied 20261130000000_aidap_postgres_foundation`, then run `prisma migrate deploy` (`bootstrap-cloud.sh` automates this). |
| **`secrets set` skips `SUPABASE_*` variable** | Edge Functions reserve the `SUPABASE_*` prefix (auto-injected by platform) | Rename custom Edge Function secrets to `DRESSWELL_*` (e.g., `DRESSWELL_BUCKET_USER_PHOTOS`). |
| **AI Gateway `/v1/chat/completions` returns `401 Unauthorized` or quota exceeded** | Called with `AnonKey` instead of `ServiceRoleKey` / user JWT, or daily token quota is `0` | 1. Backend must pass `SUPABASE_SERVICE_ROLE_KEY` as `Bearer` token.<br>2. Check/raise quota: `byted-supabase-cli ai-gateway quota set-default --workspace-id dandy-ivy-2dcdf546 --branch-id br-zappy-cow-0c18ba64 --token-limit 5000000 --image-limit 200`. |
| **Mobile iOS photo upload rejected (`415` or `413`)** | Bucket MIME list missing `image/heic`/`image/heif` or size > `15 MB` | Re-apply [`init-aidap-cloud.sql`](./init-aidap-cloud.sql): `byted-supabase-cli db query -f infra/aidap/init-aidap-cloud.sql --workspace-id dandy-ivy-2dcdf546 --branch-id br-zappy-cow-0c18ba64`. |
| **Storage `upsert` upload fails with `403 new row violates row-level security policy`** | Supabase Storage `upsert` requires `SELECT` + `INSERT` + **`UPDATE`** policies on `storage.objects` | Re-apply [`init-aidap-cloud.sql`](./init-aidap-cloud.sql), which defines `dresswell_user_photos_update_own`. |
| **Quick Full-Stack Cloud Health Diagnostic** | Verify DB, Auth, Storage, AI Gateway, and API proxy in one shot | `curl -sS https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com/functions/v1/aidap-health \| python3 -m json.tool`<br>and check Edge Function logs via:<br>`byted-supabase-cli functions logs aidap-health --workspace-id dandy-ivy-2dcdf546` |
