-- AIDAP Supabase Private Photo Storage Buckets & RLS Policies
-- Target Workspace: dandy-ivy-2dcdf546 (cn-beijing, Branch: main / br-zappy-cow-0c18ba64)
-- Execute ONLY after workspace & branch are started and authorized.

-- 1. Private bucket for user query photos, crops, wardrobe items, and try-on photos
--    15 MB limit + iOS HEIC/HEIF + JPEG/PNG/WebP MIME types
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'dresswell-user-photos',
  'dresswell-user-photos',
  false,
  15728640,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Private-by-default bucket for catalog / imported product assets
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'dresswell-catalog-assets',
  'dresswell-catalog-assets',
  false,
  15728640,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 3. Row-Level Security policies for direct authenticated user access under users/{auth.uid()}/...
-- Note: Backend service_role requests bypass RLS automatically and enforce ownership in AssetsService.

DROP POLICY IF EXISTS "dresswell_user_photos_select_own" ON storage.objects;
CREATE POLICY "dresswell_user_photos_select_own"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'dresswell-user-photos'
  AND (storage.foldername(name))[1] = 'users'
  AND (storage.foldername(name))[2] = auth.uid()::text
);

DROP POLICY IF EXISTS "dresswell_user_photos_insert_own" ON storage.objects;
CREATE POLICY "dresswell_user_photos_insert_own"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'dresswell-user-photos'
  AND (storage.foldername(name))[1] = 'users'
  AND (storage.foldername(name))[2] = auth.uid()::text
);

DROP POLICY IF EXISTS "dresswell_user_photos_update_own" ON storage.objects;
CREATE POLICY "dresswell_user_photos_update_own"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id = 'dresswell-user-photos'
  AND (storage.foldername(name))[1] = 'users'
  AND (storage.foldername(name))[2] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'dresswell-user-photos'
  AND (storage.foldername(name))[1] = 'users'
  AND (storage.foldername(name))[2] = auth.uid()::text
);

DROP POLICY IF EXISTS "dresswell_user_photos_delete_own" ON storage.objects;
CREATE POLICY "dresswell_user_photos_delete_own"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'dresswell-user-photos'
  AND (storage.foldername(name))[1] = 'users'
  AND (storage.foldername(name))[2] = auth.uid()::text
);
