# DressWell — AIDAP Backend & Private Photo Storage Guide

This directory contains the SQL policies and operational runbook for deploying the refactored `services/api-server` foundation onto **ByteDance AIDAP (Supabase PostgreSQL 17 + GoTrue Auth + Private Storage)** for DressWell (supporting iOS, Flutter, and Web clients).

## 1. Confirmed AIDAP Workspace Target (`cn-beijing`)

- **Workspace ID**: `dandy-ivy-2dcdf546` (`Supabase-e9en57`, spec `Supabase_1_24`)
- **Default Branch**: `br-zappy-cow-0c18ba64` (`main`)
- **Supabase REST / Auth / Storage Endpoint**:
  `https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com`

## 2. Cloud Activation & Schema Deployment Steps (Run Only When Authorized)

1. **Start AIDAP Workspace / Branch** via `byted-supabase-cli --profile dresswell --region cn-beijing` or AIDAP Console.
2. **Configure `.env` / deployment secrets**:
   - `DATABASE_URL`: AIDAP transaction pooler PostgreSQL URI (`?pgbouncer=true&connection_limit=10&sslmode=require`)
   - `DIRECT_URL`: AIDAP direct PostgreSQL URI (`?sslmode=require`)
   - `SUPABASE_URL`: `https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com`
   - `SUPABASE_ANON_KEY`: Workspace anon key
   - `SUPABASE_SERVICE_ROLE_KEY`: Workspace service_role key (server-side only, never shipped to iOS/mobile clients)
   - `SUPABASE_JWT_SECRET`: Workspace JWT secret (optional when JWKS RS256/ES256 is active; supported alongside JWKS + `/auth/v1/user` verification)
   - `AUTH_PROVIDER=supabase`
   - `OBJECT_STORAGE_PROVIDER=supabase`
3. **Apply Prisma PostgreSQL Migration**:
   ```bash
   npm --workspace services/api-server run prisma:deploy
   ```
4. **Provision Private Storage Buckets & RLS Policies**:
   Execute `infra/aidap/supabase-storage-policies.sql` in the AIDAP SQL Editor or via `prisma db execute --file ../../infra/aidap/supabase-storage-policies.sql --schema prisma/schema.prisma`.
   - Creates private bucket `dresswell-user-photos` (`public = false`, 15 MB limit, `image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/heif`).
   - Creates private bucket `dresswell-catalog-assets` (`public = false`, 15 MB limit).
   - Enforces `storage.objects` RLS (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) scoped strictly to `users/{auth.uid()}/...`.

## 3. Multi-Client / iOS Server API Highlights

- **Auth & Account Lifecycle**:
  - Accepts native Supabase iOS SDK JWTs (`Sign in with Apple`, Email, Phone OTP, Anonymous) via `Authorization: Bearer <access_token>` and auto-provisions local `User` rows on first request.
  - Also exposes `/api/v1/auth/register`, `/api/v1/auth/login`, `/api/v1/auth/anonymous`, `/api/v1/auth/refresh`, `/api/v1/auth/logout`.
  - `/api/v1/users/me` (`GET`, `PATCH`, and **`DELETE` for Apple App Store Guideline 5.1.1(v) account deletion + private storage object purge**).
- **Private Photo Storage (`publicUrl = null` everywhere)**:
  - **2-step direct upload (recommended for iOS)**:
    1. `POST /api/v1/assets/images/upload-url` (`contentType: "image/heic" | "image/heif" | "image/jpeg" | "image/png" | "image/webp"`) -> returns short-lived `PUT` `uploadUrl` + `headers` scoped to `users/{auth.uid()}/...`.
    2. Client `PUT`s raw photo bytes directly to Supabase Storage.
    3. `POST /api/v1/assets/images/:assetId/complete` (idempotent on mobile retries; verifies object existence & size ceiling via `HEAD`).
  - **Multipart upload fallback**: `POST /api/v1/assets/images`.
  - **Short-lived signed read URLs** (`Cache-Control: private, no-store`, strict owner verification):
    - Single: `GET /api/v1/assets/images/:assetId/signed-url`
    - Batch (up to 50 assets in 1 request for iOS grids): `POST /api/v1/assets/images/signed-urls`
    - List user uploads: `GET /api/v1/assets/images`
    - Delete photo + storage object: `DELETE /api/v1/assets/images/:assetId`
  - **EXIF Orientation Normalization**: Server-side subject cropper (`sharp.rotate()`) normalizes iPhone portrait EXIF orientation (5..8) before extracting bounding boxes.
- **Sessions & DressWell Wardrobe**:
  - `POST /api/v1/sessions` / `POST /api/v1/sessions/text` (`entrySource: "ios_app"` supported; text sessions no longer create fake `ImageAsset` rows).
  - `POST /api/v1/sessions/:sessionId/claim` transfers anonymous session + photo ownership after user sign-in.
  - `/api/v1/wardrobe/items` (`GET`, `POST`, `GET /:itemId`, `PATCH /:itemId`, `DELETE /:itemId`, `POST /:itemId/outfit-suggestions`).

## 4. Team & AI Agent Cloud Operations Runbook

- **[`AGENT_GUIDE.md`](./AGENT_GUIDE.md)** — Full team & AI Agent handbook (drop `@infra/aidap/AGENT_GUIDE.md` directly into Cursor / Claude Code / Codex): covers CI/CD auto-deployment, adding/rotating secrets, writing/importing data into PostgreSQL, daily maintenance, and the complete troubleshooting playbook.
- **[`OPS_AGENT_GUIDE.md`](./OPS_AGENT_GUIDE.md)** & **[`ops-switch.sh`](./ops-switch.sh)** — Exclusive group-chat `@运维Agent` handbook & power-switch CLI (`status | on | off | sleep`) backed by isolated IAM sub-account `dresswell-ops-bot`.
- **[`bootstrap-cloud.sh`](./bootstrap-cloud.sh)** — Idempotent cloud initializer & deployer invoked automatically by GitHub Actions (`.github/workflows/deploy-aidap.yml`) on `main`.
- **[`push-to-dresswell.sh`](./push-to-dresswell.sh)** — Safe PR release helper for `MXH814/DressWell`.
