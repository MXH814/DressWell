-- DressWell AIDAP Cloud Security, Storage Buckets, and Row-Level Security Initialization
-- Idempotent: safe to run repeatedly during CI/CD deployments.
-- Target Workspace: dandy-ivy-2dcdf546 (cn-beijing, Branch: main / br-zappy-cow-0c18ba64)

-- ============================================================================
-- 0. Idempotent Schema Reconciliation (for pre-initialized AIDAP branches)
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public."WardrobeItem"') IS NOT NULL THEN
    ALTER TABLE public."WardrobeItem" ALTER COLUMN "primaryAssetId" DROP NOT NULL;
    ALTER TABLE public."WardrobeItem" ADD COLUMN IF NOT EXISTS "notes" TEXT;
    ALTER TABLE public."WardrobeItem" DROP CONSTRAINT IF EXISTS "WardrobeItem_primaryAssetId_fkey";
    ALTER TABLE public."WardrobeItem"
      ADD CONSTRAINT "WardrobeItem_primaryAssetId_fkey"
      FOREIGN KEY ("primaryAssetId") REFERENCES public."ImageAsset"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF to_regclass('public."QueryImagePreprocessSnapshot"') IS NOT NULL THEN
    ALTER TABLE public."QueryImagePreprocessSnapshot" ALTER COLUMN "assetId" DROP NOT NULL;
    ALTER TABLE public."QueryImagePreprocessSnapshot" DROP CONSTRAINT IF EXISTS "QueryImagePreprocessSnapshot_assetId_fkey";
    ALTER TABLE public."QueryImagePreprocessSnapshot"
      ADD CONSTRAINT "QueryImagePreprocessSnapshot_assetId_fkey"
      FOREIGN KEY ("assetId") REFERENCES public."ImageAsset"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF to_regclass('public."ImageAsset"') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS "ImageAsset_ownerUserId_deletedAt_createdAt_idx"
      ON public."ImageAsset"("ownerUserId", "deletedAt", "createdAt");
  END IF;
END
$$;

-- ============================================================================
-- 1. Private Storage Buckets
-- ============================================================================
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

-- ============================================================================
-- 2. Storage Object RLS Policies (SELECT + INSERT + UPDATE + DELETE)
--    UPDATE is required for Supabase Storage upsert uploads.
-- ============================================================================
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

-- ============================================================================
-- 3. Enable Row-Level Security on All Public Application Tables
--    (Backend Prisma `postgres` and Supabase `service_role` bypass RLS;
--     `anon` and `authenticated` PostgREST Data API access is locked down.)
-- ============================================================================
DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'User',
    'ImageAsset',
    'WardrobeItem',
    'QuerySession',
    'QueryImagePreprocessSnapshot',
    'ProductProfileSnapshot',
    'SessionTurn',
    'ConversationMessage',
    'ConversationSummary',
    'UserProfileBlock',
    'UserProfileIndex',
    'UserMemoryProposal',
    'UserMemoryAuditLog',
    'FilterSnapshot',
    'CandidateSnapshot',
    'CandidateItem',
    'SessionCartItem',
    'CandidatePaginationCursor',
    'ProductImportBatch',
    'ProductPoolStatsSnapshot',
    'ProductImportChange',
    'Product',
    'ProductTagAudit',
    'ProductImageEmbedding',
    'ExternalSnapshot',
    'FallbackSnapshot',
    'WriteReceipt',
    'CatalogProduct',
    'ProductVariant',
    'PurchaseCandidate',
    'Outfit',
    'OutfitSlot',
    'TryOnFeedback',
    'PriceQuote',
    'CouponEligibility',
    'QuoteStatusChange'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    END IF;
  END LOOP;
END
$$;

-- ============================================================================
-- 4. Owner-Scoped PostgREST Policies for Core User Tables
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public."User"') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "dresswell_users_select_own" ON public."User"';
    EXECUTE 'CREATE POLICY "dresswell_users_select_own" ON public."User" FOR SELECT TO authenticated USING ("authUserId" = (SELECT auth.uid()::text))';
  END IF;

  IF to_regclass('public."ImageAsset"') IS NOT NULL AND to_regclass('public."User"') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "dresswell_image_assets_select_own" ON public."ImageAsset"';
    EXECUTE $pol$
      CREATE POLICY "dresswell_image_assets_select_own"
      ON public."ImageAsset" FOR SELECT
      TO authenticated
      USING (
        "ownerUserId" IN (
          SELECT "id" FROM public."User" WHERE "authUserId" = (SELECT auth.uid()::text)
        )
      )
    $pol$;
  END IF;

  IF to_regclass('public."WardrobeItem"') IS NOT NULL AND to_regclass('public."User"') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "dresswell_wardrobe_select_own" ON public."WardrobeItem"';
    EXECUTE $pol$
      CREATE POLICY "dresswell_wardrobe_select_own"
      ON public."WardrobeItem" FOR SELECT
      TO authenticated
      USING (
        "userId" IN (
          SELECT "id" FROM public."User" WHERE "authUserId" = (SELECT auth.uid()::text)
        )
      )
    $pol$;
  END IF;

  IF to_regclass('public."Product"') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "dresswell_products_read_catalog" ON public."Product"';
    EXECUTE $pol$
      CREATE POLICY "dresswell_products_read_catalog"
      ON public."Product" FOR SELECT
      TO anon, authenticated
      USING ("tagStatus" IN ('verified', 'completed'))
    $pol$;
  END IF;
END
$$;

-- ============================================================================
-- 5. Sanitized Ops Readiness Snapshot RPC (service_role only, zero PII)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.dresswell_ops_readiness()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_tables INT := 0;
  v_rls_tables INT := 0;
  v_unprotected TEXT[] := ARRAY[]::TEXT[];
  v_storage_policies INT := 0;
  v_users INT := 0;
  v_products INT := 0;
  v_products_ready INT := 0;
  v_wardrobe INT := 0;
  v_sessions INT := 0;
  v_assets INT := 0;
BEGIN
  SELECT
    count(*)::INT,
    count(*) FILTER (WHERE c.relrowsecurity)::INT,
    COALESCE(array_agg(c.relname ORDER BY c.relname) FILTER (WHERE NOT c.relrowsecurity), ARRAY[]::TEXT[])
  INTO v_total_tables, v_rls_tables, v_unprotected
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
    AND c.relname NOT LIKE '\_%'
    AND c.relname <> 'health_check';

  SELECT count(*)::INT INTO v_storage_policies
  FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'dresswell_%';

  IF to_regclass('public."User"') IS NOT NULL THEN
    EXECUTE 'SELECT count(*)::INT FROM public."User"' INTO v_users;
  END IF;
  IF to_regclass('public."Product"') IS NOT NULL THEN
    EXECUTE 'SELECT count(*)::INT, count(*) FILTER (WHERE "tagStatus" IN (''verified'', ''completed''))::INT FROM public."Product"'
      INTO v_products, v_products_ready;
  END IF;
  IF to_regclass('public."WardrobeItem"') IS NOT NULL THEN
    EXECUTE 'SELECT count(*)::INT FROM public."WardrobeItem"' INTO v_wardrobe;
  END IF;
  IF to_regclass('public."QuerySession"') IS NOT NULL THEN
    EXECUTE 'SELECT count(*)::INT FROM public."QuerySession"' INTO v_sessions;
  END IF;
  IF to_regclass('public."ImageAsset"') IS NOT NULL THEN
    EXECUTE 'SELECT count(*)::INT FROM public."ImageAsset" WHERE "deletedAt" IS NULL' INTO v_assets;
  END IF;

  RETURN jsonb_build_object(
    'publicTablesTotal', v_total_tables,
    'publicTablesRlsEnabled', v_rls_tables,
    'unprotectedPublicTables', v_unprotected,
    'storageRlsPolicies', v_storage_policies,
    'counts', jsonb_build_object(
      'users', v_users,
      'productsTotal', v_products,
      'productsVerified', v_products_ready,
      'wardrobeItems', v_wardrobe,
      'sessions', v_sessions,
      'activeImageAssets', v_assets
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.dresswell_ops_readiness() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dresswell_ops_readiness() TO service_role, postgres;
