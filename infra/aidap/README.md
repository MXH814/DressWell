# DressWell — Volcano Engine AIDAP Cloud Setup & Auto-Deployment

This directory contains the idempotent cloud initialization SQL, CLI installers, and deployment automation connecting **DressWell** (`MXH814/DressWell`) to **Volcano Engine AIDAP (Supabase Edition)**.

## 1. Bound Cloud Resources (`cn-beijing`)

- **Volcano Engine Account ID**: `2131329250`
- **AIDAP Workspace ID**: `dandy-ivy-2dcdf546` (`Supabase-e9en57`, `Supabase_1_24`)
- **Default Branch**: `br-zappy-cow-0c18ba64` (`main`)
- **Unified Supabase & API Endpoint**: `https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com`
- **AI Gateway Endpoint**: `https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com/v1` (`bytedance/doubao-seed-2.0-mini`)
- **PostgreSQL Host**: `cp-bloom-spark-8d817c20.pg7.aidap-global.cn-beijing.volces.com:5432` (`sslmode=require`)
- **Dedicated VPC & Subnet**: `vpc-btal8a8il4ao5h0b2tgigkvy` / `subnet-btalit2g7nk05h0b2ukv0zec`
- **CI IAM Sub-Account**: `dresswell-ci` (least-privilege policies for AIDAP, veFaaS, APIG, TOS, CR, VPC, STS)
- **Private Storage Buckets**:
  - `dresswell-user-photos` (`8 MB` limit, `image/jpeg`, `image/png`, `image/webp`)
  - `dresswell-catalog-assets` (`10 MB` limit, `image/jpeg`, `image/png`, `image/webp`)

## 2. Included Automation Files

- [`init-aidap-cloud.sql`](./init-aidap-cloud.sql) — Idempotent bucket setup, Storage RLS (`SELECT`, `INSERT`, `UPDATE`, `DELETE`), and `public` schema RLS lockdown.
- [`install-volc-clis.sh`](./install-volc-clis.sh) — Installs `@byted-supabase/cli` and `ve` with SHA-256 verification and configures CI credentials.
- [`bootstrap-cloud.sh`](./bootstrap-cloud.sh) — End-to-end cloud orchestrator: wakes AIDAP workspace, enables public endpoint + `600s` idle auto-sleep, runs Prisma/SQL migrations, configures Auth + AI Gateway quota, deploys veFaaS/Pages, deploys Edge Functions (`aidap-health`, `api-proxy`) + Custom Routes (`/aidap-health`, `/api/v1`), and verifies live readiness.
- [`push-to-dresswell.sh`](./push-to-dresswell.sh) — Safely merges `MXH814/DressWell` (`main`) history without overwriting existing `docs/` and pushes refactored code to trigger automatic deployment.

## 3. Client Build Parameters (`mobile-flutter`)

```bash
flutter run \
  --dart-define=ENABLE_BACKEND=true \
  --dart-define=API_BASE_URL=https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com \
  --dart-define=SUPABASE_URL=https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com \
  --dart-define=SUPABASE_ANON_KEY=$SUPABASE_ANON_KEY \
  --dart-define=PREFER_SIGNED_UPLOAD=true
```
