-- Service-only RPCs. Keep the existing table RLS and run as the caller.
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS "Product_platform_externalId_key"
  ON public."Product" ("platform", "externalId");

CREATE OR REPLACE FUNCTION public.dresswell_product_pool_stats()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'totalProducts', coalesce(sum(n), 0),
    'searchableProducts', coalesce(sum(ready), 0),
    'platformGroups', coalesce(jsonb_agg(
      jsonb_build_object('platform', platform, 'count', n) ORDER BY n DESC, platform
    ), '[]'::jsonb)
  )
  FROM (
    SELECT platform, count(*) AS n,
           count(*) FILTER (WHERE "tagStatus" IN ('verified', 'completed')) AS ready
    FROM public."Product" GROUP BY platform
  ) AS platforms
$$;

CREATE OR REPLACE FUNCTION public.dresswell_import_products(payload jsonb)
RETURNS SETOF public."ProductImportBatch"
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  -- JSONB canonicalizes object keys. Source, item order and content identify a batch.
  batch_id text := 'pib_' || encode(sha256(convert_to(payload::text, 'UTF8')), 'hex');
  n integer := jsonb_array_length(payload->'items');
  inserted integer;
  affected integer;
BEGIN
  IF n IS NULL OR n NOT BETWEEN 1 AND 500 OR coalesce(payload->>'batchSource', '') = '' THEN
    RAISE EXCEPTION 'Invalid product batch' USING ERRCODE = '22023';
  END IF;

  -- A competing retry waits for the original transaction. No partial batch
  -- is visible and replaying an older batch never overwrites newer snapshots.
  INSERT INTO public."ProductImportBatch" (id, "batchSource", status, "totalCount")
    VALUES (batch_id, payload->>'batchSource', 'processing', n)
    ON CONFLICT (id) DO NOTHING;

  IF FOUND THEN
    WITH incoming AS MATERIALIZED (
      SELECT 'prd_' || gen_random_uuid()::text AS proposed_id, item
      FROM jsonb_array_elements(payload->'items') AS items(item)
    ), written AS (
      INSERT INTO public."Product" (
        id, "importBatchId", platform, "externalId", title, "priceAmount", "priceValue",
        currency, "stockStatus", "shopName", "shopType", "productUrl", "sourceImageUrl",
        brand, "rawPayload", "updatedAt"
      )
      SELECT proposed_id, batch_id, item->>'platform', item->>'externalId', item->>'title',
             item->>'price', (item->>'price')::double precision, item->>'currency',
             item->>'stockStatus', item->>'shopName', item->>'shopType', item->>'productUrl',
             item->>'imageUrl', item->>'brandHint', coalesce(item->'rawPayload', '{}'), now()
      FROM incoming ORDER BY item->>'platform', item->>'externalId'
      ON CONFLICT (platform, "externalId") DO UPDATE SET
        "importBatchId" = EXCLUDED."importBatchId", title = EXCLUDED.title,
        "priceAmount" = EXCLUDED."priceAmount", "priceValue" = EXCLUDED."priceValue",
        currency = EXCLUDED.currency, "stockStatus" = EXCLUDED."stockStatus",
        "shopName" = EXCLUDED."shopName", "shopType" = EXCLUDED."shopType",
        "productUrl" = EXCLUDED."productUrl", "sourceImageUrl" = EXCLUDED."sourceImageUrl",
        "rawPayload" = EXCLUDED."rawPayload", "updatedAt" = now()
      RETURNING id, platform, "externalId"
    )
    SELECT count(*), count(*) FILTER (WHERE w.id = i.proposed_id)
    INTO affected, inserted
    FROM written w JOIN incoming i
      ON w.platform = i.item->>'platform' AND w."externalId" = i.item->>'externalId';

    IF affected <> n THEN
      RAISE EXCEPTION 'Incomplete product import';
    END IF;
    UPDATE public."ProductImportBatch" SET
      status = 'completed', "succeededCount" = affected,
      "rawMetadata" = jsonb_build_object('insertedCount', inserted, 'updatedCount', affected - inserted)
    WHERE id = batch_id;
  END IF;

  RETURN QUERY SELECT * FROM public."ProductImportBatch" WHERE id = batch_id;
END
$$;

REVOKE EXECUTE ON FUNCTION public.dresswell_product_pool_stats(),
  public.dresswell_import_products(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dresswell_product_pool_stats(),
  public.dresswell_import_products(jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
