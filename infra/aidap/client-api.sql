-- Service-only transactional RPCs for DressWell 35-operation client API.
-- Runs as SECURITY INVOKER so existing RLS and privileges apply; only service_role may execute.
-- Read operations live in STABLE `dresswell_api_read` (single snapshot across every statement in
-- the function under PostgreSQL READ COMMITTED, plus single-SQL CTE pagination).
-- Write operations live in VOLATILE `dresswell_api_call` with User FOR UPDATE row locking,
-- WriteReceipt SHA-256 idempotency, and multi-table atomicity inside PostgreSQL.
BEGIN;

CREATE OR REPLACE FUNCTION public.dresswell_err(
  p_status int,
  p_code text,
  p_message text,
  p_details jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'ok', false,
    'status', p_status,
    'code', p_code,
    'message', p_message,
    'details', p_details
  )
$$;

CREATE OR REPLACE FUNCTION public.dresswell_ok(p_data jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT jsonb_build_object('ok', true, 'data', p_data)
$$;

CREATE OR REPLACE FUNCTION public.dresswell_image_ref(p_asset_id text)
RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_asset_id IS NULL THEN NULL
    ELSE jsonb_build_object('assetId', p_asset_id, 'signedUrl', NULL, 'expiresAt', NULL)
  END
$$;

CREATE OR REPLACE FUNCTION public.dresswell_iso(p_ts timestamptz)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_ts IS NULL THEN NULL
    ELSE to_char(p_ts AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  END
$$;

CREATE OR REPLACE FUNCTION public.dresswell_item_view(r public."WardrobeItem")
RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'itemId', r.id,
    'title', r.title,
    'category', r.category,
    'brand', r.brand,
    'color', r.color,
    'size', r.size,
    'sceneTags', to_jsonb(coalesce(r."sceneTags", ARRAY[]::text[])),
    'notes', r.notes,
    'status', r.status,
    'wearability', r.wearability,
    'image', public.dresswell_image_ref(r."primaryAssetId"),
    'createdAt', public.dresswell_iso(r."createdAt"),
    'updatedAt', public.dresswell_iso(r."updatedAt")
  )
$$;

CREATE OR REPLACE FUNCTION public.dresswell_candidate_view(r public."PurchaseCandidate")
RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'candidateId', r.id,
    'title', r.title,
    'category', r.category,
    'sourceUrl', r."sourceUrl",
    'screenshot', public.dresswell_image_ref(r."screenshotAssetId"),
    'spec', r.spec,
    'state', r.state,
    'linkedWardrobeItemId', r."linkedWardrobeItemId",
    'createdAt', public.dresswell_iso(r."createdAt"),
    'updatedAt', public.dresswell_iso(r."updatedAt")
  )
$$;

CREATE OR REPLACE FUNCTION public.dresswell_quote_snapshot(r public."PriceQuote")
RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'quoteId', r.id,
    'productId', r."productId",
    'variantId', r."variantId",
    'platform', r.platform,
    'shopName', r."shopName",
    'sourceUrl', r."sourceUrl",
    'currency', 'CNY',
    'listPriceMinor', CASE WHEN r."listPriceMinor" IS NULL THEN NULL ELSE to_jsonb(r."listPriceMinor") END,
    'shippingMinor', CASE WHEN r."shippingMinor" IS NULL THEN NULL ELSE to_jsonb(r."shippingMinor") END,
    'couponMinor', CASE WHEN r."couponMinor" IS NULL THEN NULL ELSE to_jsonb(r."couponMinor") END,
    'inventory', r.inventory,
    'status', r.status,
    'evidence', r.evidence,
    'verifiedAt', public.dresswell_iso(r."verifiedAt"),
    'validUntil', public.dresswell_iso(r."validUntil")
  )
$$;

CREATE OR REPLACE FUNCTION public.dresswell_item_availability(p_status text, p_wearability text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_wearability = 'returned' THEN 'returned'
    WHEN p_status = 'active' AND p_wearability = 'wearable' THEN 'wearable'
    ELSE 'unavailable'
  END
$$;

CREATE OR REPLACE FUNCTION public.dresswell_outfit_detail(p_user_id text, p_outfit_id text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_outfit public."Outfit"%ROWTYPE;
  v_slots jsonb := '[]'::jsonb;
  v_previews jsonb := '[]'::jsonb;
  v_rec record;
  v_slot jsonb;
  v_avail text;
  v_asset_count int := 0;
BEGIN
  SELECT * INTO v_outfit
  FROM public."Outfit"
  WHERE "userId" = p_user_id AND id = p_outfit_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  FOR v_rec IN
    SELECT s.*,
           w.status AS w_status, w.wearability AS w_wearability,
           c.state AS c_state, c."linkedWardrobeItemId" AS c_linked_item_id,
           cw.status AS cw_status, cw.wearability AS cw_wearability
    FROM public."OutfitSlot" s
    LEFT JOIN public."WardrobeItem" w ON w."userId" = s."userId" AND w.id = s."itemId"
    LEFT JOIN public."PurchaseCandidate" c ON c."userId" = s."userId" AND c.id = s."candidateId"
    LEFT JOIN public."WardrobeItem" cw ON cw."userId" = c."userId" AND cw.id = c."linkedWardrobeItemId"
    WHERE s."userId" = p_user_id AND s."outfitId" = p_outfit_id
    ORDER BY s.ordinal ASC
  LOOP
    IF v_rec."assetId" IS NOT NULL AND v_asset_count < 3 THEN
      v_previews := v_previews || jsonb_build_array(public.dresswell_image_ref(v_rec."assetId"));
      v_asset_count := v_asset_count + 1;
    END IF;

    IF v_rec."candidateId" IS NOT NULL THEN
      IF v_rec.c_state = 'returned' THEN
        v_avail := 'returned';
      ELSIF v_rec.c_state = 'kept' THEN
        v_avail := public.dresswell_item_availability(v_rec.cw_status, v_rec.cw_wearability);
      ELSE
        v_avail := 'candidate';
      END IF;
      v_slot := jsonb_build_object(
        'position', v_rec.position,
        'locked', v_rec.locked,
        'snapshot', v_rec.snapshot,
        'image', public.dresswell_image_ref(v_rec."assetId"),
        'source', jsonb_build_object('type', 'candidate', 'candidateId', v_rec."candidateId"),
        'availability', v_avail,
        'candidateState', v_rec.c_state
      );
      IF v_rec.c_linked_item_id IS NOT NULL THEN
        v_slot := v_slot || jsonb_build_object('linkedWardrobeItemId', v_rec.c_linked_item_id);
      END IF;
    ELSE
      v_avail := public.dresswell_item_availability(v_rec.w_status, v_rec.w_wearability);
      v_slot := jsonb_build_object(
        'position', v_rec.position,
        'locked', v_rec.locked,
        'snapshot', v_rec.snapshot,
        'image', public.dresswell_image_ref(v_rec."assetId"),
        'source', jsonb_build_object('type', 'wardrobe', 'itemId', v_rec."itemId"),
        'availability', v_avail
      );
    END IF;
    v_slots := v_slots || jsonb_build_array(v_slot);
  END LOOP;

  RETURN jsonb_build_object(
    'outfitId', v_outfit.id,
    'occasion', v_outfit.occasion,
    'version', v_outfit.version,
    'savedAt', public.dresswell_iso(v_outfit."savedAt"),
    'updatedAt', public.dresswell_iso(v_outfit."updatedAt"),
    'previews', v_previews,
    'manualConditions', to_jsonb(coalesce(v_outfit."manualConditions", ARRAY[]::text[])),
    'slots', v_slots
  );
END
$$;

-- Helper: resolve input OutfitSlotInput[] against owner's current rows.
-- Returns {ok: true, data: {slots: [...], physicalIds: [...]}} or {ok: false, ...}
CREATE OR REPLACE FUNCTION public.dresswell_resolve_slots(
  p_user_id text,
  p_input jsonb
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_elem jsonb;
  v_pos text;
  v_src jsonb;
  v_src_type text;
  v_locked boolean;
  v_seen_pos text[] := ARRAY[]::text[];
  v_seen_phys text[] := ARRAY[]::text[];
  v_phys text;
  v_item public."WardrobeItem"%ROWTYPE;
  v_cand public."PurchaseCandidate"%ROWTYPE;
  v_linked public."WardrobeItem"%ROWTYPE;
  v_avail text;
  v_slot jsonb;
  v_slots jsonb := '[]'::jsonb;
  v_snapshot jsonb;
  v_spec jsonb;
BEGIN
  IF p_input IS NULL OR jsonb_typeof(p_input) <> 'array' THEN
    RETURN public.dresswell_ok(jsonb_build_object('slots', '[]'::jsonb, 'physicalIds', '[]'::jsonb));
  END IF;

  FOR v_elem IN SELECT value FROM jsonb_array_elements(p_input)
  LOOP
    v_pos := v_elem->>'position';
    v_src := v_elem->'source';
    v_src_type := v_src->>'type';
    v_locked := coalesce((v_elem->>'locked')::boolean, false);

    IF v_pos = ANY(v_seen_pos) THEN
      RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '同一位置只能选择一件。',
        jsonb_build_object('fields', jsonb_build_array(jsonb_build_object('field', 'slots', 'message', '同一位置只能选择一件。'))));
    END IF;
    v_seen_pos := array_append(v_seen_pos, v_pos);

    IF v_src_type = 'wardrobe' THEN
      SELECT * INTO v_item FROM public."WardrobeItem"
      WHERE "userId" = p_user_id AND id = v_src->>'itemId';
      IF NOT FOUND THEN
        RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
      END IF;
      v_avail := public.dresswell_item_availability(v_item.status, v_item.wearability);
      IF v_avail IN ('unavailable', 'returned') THEN
        RETURN public.dresswell_err(409, 'ITEM_NOT_WEARABLE', '所选单品当前不可穿，请重新选择。');
      END IF;
      IF v_item.category <> v_pos THEN
        RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '单品类别与位置不一致。',
          jsonb_build_object('fields', jsonb_build_array(jsonb_build_object('field', 'slots', 'message', '单品类别与位置不一致。'))));
      END IF;
      v_phys := v_item.id;
      v_slot := jsonb_build_object(
        'position', v_item.category,
        'source', jsonb_build_object('type', 'wardrobe', 'itemId', v_item.id),
        'locked', v_locked,
        'snapshot', jsonb_build_object(
          'title', v_item.title,
          'category', v_item.category,
          'color', v_item.color,
          'size', v_item.size
        ),
        'image', public.dresswell_image_ref(v_item."primaryAssetId"),
        'availability', v_avail
      );
    ELSE
      SELECT * INTO v_cand FROM public."PurchaseCandidate"
      WHERE "userId" = p_user_id AND id = v_src->>'candidateId';
      IF NOT FOUND THEN
        RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
      END IF;
      IF v_cand.state = 'returned' THEN
        v_avail := 'returned';
      ELSIF v_cand.state = 'kept' THEN
        SELECT * INTO v_linked FROM public."WardrobeItem"
        WHERE "userId" = p_user_id AND id = v_cand."linkedWardrobeItemId";
        v_avail := public.dresswell_item_availability(v_linked.status, v_linked.wearability);
      ELSE
        v_avail := 'candidate';
      END IF;
      IF v_avail IN ('unavailable', 'returned') THEN
        RETURN public.dresswell_err(409, 'ITEM_NOT_WEARABLE', '所选单品当前不可穿，请重新选择。');
      END IF;
      IF v_cand.category <> v_pos THEN
        RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '单品类别与位置不一致。',
          jsonb_build_object('fields', jsonb_build_array(jsonb_build_object('field', 'slots', 'message', '单品类别与位置不一致。'))));
      END IF;
      v_phys := v_cand."linkedWardrobeItemId";
      v_spec := v_cand.spec;
      v_snapshot := jsonb_build_object(
        'title', v_cand.title,
        'category', v_cand.category,
        'color', CASE WHEN v_spec IS NOT NULL THEN v_spec->>'color' ELSE NULL END,
        'size', CASE WHEN v_spec IS NOT NULL THEN v_spec->>'size' ELSE NULL END
      );
      IF v_spec IS NOT NULL THEN
        v_snapshot := v_snapshot || jsonb_build_object('candidateSpec', v_spec);
      END IF;
      v_slot := jsonb_build_object(
        'position', v_cand.category,
        'source', jsonb_build_object('type', 'candidate', 'candidateId', v_cand.id),
        'locked', v_locked,
        'snapshot', v_snapshot,
        'image', public.dresswell_image_ref(v_cand."screenshotAssetId"),
        'availability', v_avail,
        'candidateState', v_cand.state
      );
      IF v_cand."linkedWardrobeItemId" IS NOT NULL THEN
        v_slot := v_slot || jsonb_build_object('linkedWardrobeItemId', v_cand."linkedWardrobeItemId");
      END IF;
    END IF;

    IF v_phys IS NOT NULL THEN
      IF v_phys = ANY(v_seen_phys) THEN
        RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '同一件衣物只能使用一次。',
          jsonb_build_object('fields', jsonb_build_array(jsonb_build_object('field', 'slots', 'message', '同一件衣物只能使用一次。'))));
      END IF;
      v_seen_phys := array_append(v_seen_phys, v_phys);
    END IF;

    v_slots := v_slots || jsonb_build_array(v_slot);
  END LOOP;

  RETURN public.dresswell_ok(jsonb_build_object('slots', v_slots, 'physicalIds', to_jsonb(v_seen_phys)));
END
$$;

-- The caller has already locked this member and checked the idempotency key.
-- Never accept a client-supplied rank list, query plan, price or candidate.
CREATE OR REPLACE FUNCTION public.dresswell_advisor_turn(
  owner_id text, body jsonb, plan jsonb
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  sid text := gen_random_uuid()::text;
  snap text := gen_random_uuid()::text;
  previous jsonb := '{}';
  last_turn int := 0;
  turn_no int := 1;
  filters jsonb;
  aliases jsonb;
  selected jsonb := '[]';
  excluded jsonb := '[]';
  candidate jsonb;
  hits jsonb;
  answer jsonb;
  n int;
  vec float8[];
  box float8[];
  model constant text := 'mobilenet-v3-small-1';
BEGIN
  IF body ? 'previousSnapshotId' THEN
    SELECT s.id, s."currentTurnIndex", c."turnIndex", c."appliedFilter"
      INTO sid, last_turn, turn_no, previous
    FROM public."CandidateSnapshot" c JOIN public."QuerySession" s ON s.id = c."sessionId"
    WHERE c.id = body->>'previousSnapshotId' AND s."userId" = owner_id
      AND s."entrySource" = 'product_advisor' AND s.status = 'active';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '找不到该次搜款。');
    END IF;
    IF turn_no <> last_turn THEN
      RETURN public.dresswell_err(409, 'ADVISOR_SNAPSHOT_STALE', '结果已更新，请重新搜款后选择。');
    END IF;
    IF body ? 'image' THEN
      RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '更换图片需要发起新的搜款。');
    END IF;
    turn_no := turn_no + 1;
    IF (previous#>>'{view,visual}')::boolean THEN
      SELECT q."embeddingVector" INTO vec FROM public."QueryImagePreprocessSnapshot" q
        WHERE q."sessionId" = sid AND q."embeddingModel" = model AND q."embeddingProvider" = 'mediapipe';
      IF vec IS NULL THEN
        RETURN public.dresswell_err(409, 'ADVISOR_SNAPSHOT_STALE', '请重新选择图片。');
      END IF;
    END IF;
  ELSIF body ? 'image' THEN
    vec := ARRAY(SELECT v::float8 FROM jsonb_array_elements_text(body#>'{image,vector}') v);
    box := ARRAY(SELECT v::float8 FROM jsonb_array_elements_text(body#>'{image,box}') v);
    IF body#>>'{image,model}' IS DISTINCT FROM model OR cardinality(vec) <> 1024
       OR abs((SELECT sum(v*v) FROM unnest(vec) v) - 1) > 0.002
       OR cardinality(box) <> 4 OR box[3] < 0.02 OR box[4] < 0.02
       OR box[1]+box[3] > 1.000001 OR box[2]+box[4] > 1.000001 THEN
      RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '图片特征或选框无效，请重新选取。');
    END IF;
  END IF;

  IF (plan->>'reset')::boolean THEN
    filters := '{}';
    aliases := '{}';
  ELSE
    filters := coalesce(previous#>'{view,filters}', '{}');
    aliases := coalesce(previous->'aliases', '{}');
    excluded := coalesce(previous->'excluded', '[]');
    IF NOT (plan->>'clear')::boolean AND jsonb_array_length(plan->'ranks') = 0 THEN
      selected := coalesce(previous#>'{view,selected}', '[]');
    END IF;
  END IF;
  filters := jsonb_strip_nulls(filters || (plan->'patch'));
  IF (filters->>'minMinor')::bigint > (filters->>'maxMinor')::bigint THEN
    RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '最低价超过了最高价，请重新设置预算。');
  END IF;
  IF (plan->'patch') ? 'brand' THEN
    aliases := aliases || jsonb_build_object('brand', plan->>'brandPattern');
  END IF;
  IF (plan->'patch') ? 'color' THEN
    aliases := aliases || jsonb_build_object('color', plan->>'colorPattern');
  END IF;
  IF (plan->>'changeBatch')::boolean THEN
    SELECT excluded || coalesce(jsonb_agg(p->>'productId'), '[]') INTO excluded
      FROM jsonb_array_elements(previous#>'{view,products}') p;
    selected := '[]';
  END IF;
  FOR n IN SELECT value::int FROM jsonb_array_elements_text(plan->'ranks') LOOP
    candidate := (previous#>'{view,products}')->(n - 1);
    IF n IS NULL OR n < 1 OR candidate IS NULL THEN
      RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '上轮列表没有这一项，请按显示的序号选择。');
    END IF;
    IF (plan->>'remove')::boolean THEN
      excluded := excluded || jsonb_build_array(candidate->>'productId');
    ELSE
      selected := selected || jsonb_build_array(candidate);
    END IF;
  END LOOP;

  -- The local indexer L2-normalizes catalogue vectors. Exact dot product on
  -- the compatible subset avoids requiring pgvector on a cloned workspace.
  -- Restrict price sorting to visually close neighbours for visual requests.
  IF vec IS NOT NULL AND NOT EXISTS (
    SELECT FROM public."ProductImageEmbedding" e JOIN public."Product" p ON p.id = e."productId"
    WHERE e.provider = 'mediapipe' AND e."modelName" = model AND e.dimension = 1024
      AND cardinality(e.vector) = 1024 AND e."embeddingKind" = 'visual'
      AND e."sourceImageUrl" = p."sourceImageUrl"
  ) THEN
    RETURN public.dresswell_err(503, 'ADVISOR_INDEX_EMPTY', '当前没有匹配版本的商品图索引，可先用文字搜款。');
  END IF;

  WITH scored AS MATERIALIZED (
    SELECT e."productId", e."sourceImageUrl", max((
      SELECT sum(q * v) FROM unnest(vec, e.vector) f(q, v)
    )) AS similarity
    FROM public."ProductImageEmbedding" e
    WHERE vec IS NOT NULL AND e.provider = 'mediapipe' AND e."modelName" = model
      AND e."embeddingKind" = 'visual' AND e.dimension = 1024 AND cardinality(e.vector) = 1024
    GROUP BY e."productId", e."sourceImageUrl"
  ), matching AS (
    SELECT p.id, p.title, p.platform, p."productUrl", p."sourceImageUrl", p."shopName",
      p."rawPayload"->>'capturedAt' AS captured, round(p."priceValue"::numeric * 100) AS minor,
      e.similarity, p."updatedAt"
    FROM public."Product" p LEFT JOIN scored e ON p.id = e."productId" AND p."sourceImageUrl" = e."sourceImageUrl"
    WHERE (vec IS NULL OR e.similarity IS NOT NULL)
      AND p.currency = 'CNY' AND p."priceValue" BETWEEN 0.01 AND 99999999
      AND p."productUrl" ~ '^https?://[^/[:space:]]+' AND btrim(p.title) <> ''
      AND NOT (excluded ? p.id)
      AND (NOT filters ? 'platform' OR p.platform = filters->>'platform')
      AND (NOT filters ? 'keyword' OR strpos(lower(p.title), lower(filters->>'keyword')) > 0)
      AND (NOT filters ? 'brand' OR concat_ws(' ',p.brand,p.title,p."rawPayload"#>>'{attributes,brand}') ~* (aliases->>'brand'))
      AND (NOT filters ? 'color' OR p."colorFamily" = filters->>'color'
        OR concat_ws(' ',p.colorway,p.title,p."rawPayload"#>>'{attributes,color}') ~* (aliases->>'color'))
      AND round(p."priceValue"::numeric * 100) BETWEEN coalesce((filters->>'minMinor')::bigint,0)
        AND coalesce((filters->>'maxMinor')::bigint,9999999900)
    ORDER BY e.similarity DESC NULLS LAST, p."updatedAt" DESC, p.id
    LIMIT CASE WHEN vec IS NOT NULL THEN 60 END
  ), shortlist AS (
    SELECT m.*, row_number() OVER (ORDER BY
      CASE WHEN filters->>'sort' = 'price_asc' THEN minor END,
      CASE WHEN filters->>'sort' = 'price_desc' THEN minor END DESC,
      similarity DESC NULLS LAST, "updatedAt" DESC, id) AS rank
    FROM matching m ORDER BY rank LIMIT 12
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'productId', m.id, 'title', m.title, 'url', m."productUrl", 'image', m."sourceImageUrl",
    'priceMinor', m.minor, 'platform', m.platform, 'shop', m."shopName", 'capturedAt', m.captured,
    'similarity', round(m.similarity::numeric, 5),
    -- A raw external SKU or similar picture is insufficient evidence of a variant.
    'variants', coalesce((
      SELECT jsonb_agg(jsonb_build_object('variantId', v.id, 'size', v.size, 'color', v.color) ORDER BY v.id)
      FROM public."ProductVariant" v WHERE EXISTS (
        SELECT FROM public."PriceQuote" q WHERE q."variantId" = v.id AND q."productId" = v."productId"
        AND q."sourceUrl" = m."productUrl" AND q.platform = m.platform AND q.status = 'active'
        AND q.evidence = 'verified' AND q."verifiedAt" <= now() AND q."validUntil" > now()
      )
    ), '[]'::jsonb)
  ) ORDER BY rank), '[]') INTO hits FROM shortlist m;

  answer := jsonb_build_object('sessionId', sid, 'snapshotId', snap, 'turn', turn_no,
    'visual', vec IS NOT NULL, 'filters', filters, 'selected', selected, 'products', hits);
  IF turn_no = 1 THEN
    INSERT INTO public."QuerySession"(id, "userId", status, stage, "entrySource", "currentTurnIndex")
      VALUES (sid, owner_id, 'active', 'results', 'product_advisor', turn_no);
    IF vec IS NOT NULL THEN
      INSERT INTO public."QueryImagePreprocessSnapshot"(id, "sessionId", "selectedBox", "selectionSource",
        status, "embeddingProvider", "embeddingModel", "embeddingDimension", "embeddingVector")
        VALUES (gen_random_uuid()::text, sid, jsonb_build_object('x',box[1],'y',box[2],'width',box[3],'height',box[4]),
          'device', 'ready', 'mediapipe', model, 1024, vec);
    END IF;
  ELSE
    UPDATE public."QuerySession" SET "currentTurnIndex" = turn_no, "lastActiveAt" = now() WHERE id = sid;
  END IF;
  INSERT INTO public."SessionTurn"(id, "sessionId", "turnIndex", message, "parsedFilter")
    VALUES (gen_random_uuid()::text, sid, turn_no, body->>'text', plan->'patch');
  INSERT INTO public."CandidateSnapshot"(id, "sessionId", "turnIndex", "appliedFilter")
    VALUES (snap, sid, turn_no, jsonb_build_object('view', answer, 'aliases', aliases, 'excluded', excluded));
  RETURN public.dresswell_ok(answer);
END
$$;

REVOKE ALL ON FUNCTION public.dresswell_advisor_turn(text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dresswell_advisor_turn(text, jsonb, jsonb) TO service_role;

-- Read-only STABLE dispatcher: PostgreSQL reuses the calling query's single snapshot across
-- all statements inside a STABLE function, preventing count/items or parent/child snapshot skew
-- under READ COMMITTED. Paginated queries also compute total + items within a single SQL CTE.
CREATE OR REPLACE FUNCTION public.dresswell_api_read(
  p_op text,
  p_actor jsonb,
  p_input jsonb
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user_id text := p_actor->>'userId';
  v_evidence_mode text := coalesce(p_input->>'evidenceMode', 'verified_snapshot');
  v_path jsonb := coalesce(p_input->'path', '{}'::jsonb);
  v_query jsonb := coalesce(p_input->'query', '{}'::jsonb);
  v_body jsonb := coalesce(p_input->'body', '{}'::jsonb);
  v_limit int := coalesce((v_query->>'limit')::int, 20);
  v_offset int := coalesce((v_query->>'offset')::int, 0);
  v_asset public."ImageAsset"%ROWTYPE;
  v_item public."WardrobeItem"%ROWTYPE;
  v_cand public."PurchaseCandidate"%ROWTYPE;
  v_variant public."ProductVariant"%ROWTYPE;
  v_product public."CatalogProduct"%ROWTYPE;
  v_quote public."PriceQuote"%ROWTYPE;
  v_outfit jsonb;
  v_resolved jsonb;
  v_items jsonb;
  v_total int;
  v_hist jsonb;
  v_now timestamptz := now();
BEGIN
  IF p_op = 'getAdvisorSnapshot' THEN
    SELECT c."appliedFilter"->'view' INTO v_items
    FROM public."CandidateSnapshot" c JOIN public."QuerySession" s ON s.id = c."sessionId"
    WHERE c.id = v_path->>'snapshotId' AND s."userId" = v_user_id AND s."entrySource" = 'product_advisor';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '找不到该次搜款。');
    END IF;
    RETURN public.dresswell_ok(v_items);
  ELSIF p_op = 'getAssetForUpload' THEN
    SELECT * INTO v_asset FROM public."ImageAsset"
    WHERE id = v_path->>'assetId' AND "ownerUserId" = v_user_id AND "deletedAt" IS NULL;
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    RETURN public.dresswell_ok(jsonb_build_object(
      'id', v_asset.id, 'objectKey', v_asset."objectKey", 'mimeType', v_asset."mimeType",
      'sourceType', v_asset."sourceType", 'sizeBytes', v_asset."sizeBytes", 'uploadStatus', v_asset."uploadStatus", 'bucketName', v_asset."bucketName"
    ));

  ELSIF p_op = 'listWardrobeItems' THEN
    WITH matched AS (
      SELECT * FROM public."WardrobeItem"
      WHERE "userId" = v_user_id
        AND status = coalesce(v_query->>'status', 'active')
        AND (v_query->>'category' IS NULL OR category = v_query->>'category')
        AND (v_query->>'wearability' IS NULL OR wearability = v_query->>'wearability')
    ),
    paged AS (
      SELECT public.dresswell_item_view(r) AS view_row
      FROM matched r
      ORDER BY r."createdAt" DESC, r.id DESC
      LIMIT v_limit OFFSET v_offset
    )
    SELECT (SELECT count(*)::int FROM matched),
           coalesce((SELECT jsonb_agg(view_row) FROM paged), '[]'::jsonb)
    INTO v_total, v_items;
    RETURN public.dresswell_ok(jsonb_build_object('items', v_items, 'total', v_total, 'limit', v_limit, 'offset', v_offset));

  ELSIF p_op = 'getWardrobeItem' THEN
    SELECT * INTO v_item FROM public."WardrobeItem"
    WHERE "userId" = v_user_id AND id = v_path->>'itemId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    RETURN public.dresswell_ok(public.dresswell_item_view(v_item));

  ELSIF p_op = 'getWardrobeMeasurements' THEN
    SELECT * INTO v_item FROM public."WardrobeItem"
    WHERE "userId" = v_user_id AND id = v_path->>'itemId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    RETURN public.dresswell_ok(jsonb_build_object('items', coalesce(v_item.measurements, '[]'::jsonb)));

  ELSIF p_op = 'suggestOutfitContext' THEN
    v_resolved := public.dresswell_resolve_slots(v_user_id, v_body->'slots');
    IF NOT coalesce((v_resolved->>'ok')::boolean, false) THEN
      RETURN v_resolved;
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'title', r.title, 'category', r.category, 'color', r.color, 'size', r.size,
      'sceneTags', to_jsonb(coalesce(r."sceneTags", ARRAY[]::text[])),
      'status', r.status, 'wearability', r.wearability, 'primaryAssetId', r."primaryAssetId"
    )), '[]'::jsonb) INTO v_items
    FROM (
      SELECT id, title, category, color, size, "sceneTags", status, wearability, "primaryAssetId"
      FROM public."WardrobeItem"
      WHERE "userId" = v_user_id AND status = 'active' AND wearability = 'wearable'
        AND (
          CASE WHEN v_body->>'replacePosition' IS NOT NULL
            THEN category = v_body->>'replacePosition'
            ELSE category <> 'other'
          END
        )
        AND NOT (id = ANY(ARRAY(SELECT jsonb_array_elements_text(v_resolved->'data'->'physicalIds'))))
      ORDER BY "createdAt" DESC, id DESC
    ) r;
    RETURN public.dresswell_ok(jsonb_build_object(
      'slots', v_resolved->'data'->'slots',
      'candidates', v_items
    ));

  ELSIF p_op = 'listOutfits' THEN
    WITH matched AS (
      SELECT * FROM public."Outfit" WHERE "userId" = v_user_id
    ),
    paged AS (
      SELECT jsonb_build_object(
        'outfitId', o.id,
        'occasion', o.occasion,
        'version', o.version,
        'savedAt', public.dresswell_iso(o."savedAt"),
        'updatedAt', public.dresswell_iso(o."updatedAt"),
        'previews', coalesce((
          SELECT jsonb_agg(public.dresswell_image_ref(a."assetId"))
          FROM (
            SELECT s."assetId" FROM public."OutfitSlot" s
            WHERE s."userId" = o."userId" AND s."outfitId" = o.id AND s."assetId" IS NOT NULL
            ORDER BY s.ordinal ASC LIMIT 3
          ) a
        ), '[]'::jsonb)
      ) AS view_row
      FROM matched o
      ORDER BY o."savedAt" DESC, o.id DESC
      LIMIT v_limit OFFSET v_offset
    )
    SELECT (SELECT count(*)::int FROM matched),
           coalesce((SELECT jsonb_agg(view_row) FROM paged), '[]'::jsonb)
    INTO v_total, v_items;
    RETURN public.dresswell_ok(jsonb_build_object('items', v_items, 'total', v_total, 'limit', v_limit, 'offset', v_offset));

  ELSIF p_op = 'getOutfit' THEN
    v_outfit := public.dresswell_outfit_detail(v_user_id, v_path->>'outfitId');
    IF v_outfit IS NULL THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    RETURN public.dresswell_ok(v_outfit);

  ELSIF p_op = 'listOutfitFeedback' THEN
    PERFORM 1 FROM public."Outfit" WHERE id = v_path->>'outfitId' AND "userId" = v_user_id;
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    WITH matched AS (
      SELECT * FROM public."TryOnFeedback" WHERE "outfitId" = v_path->>'outfitId'
    ),
    paged AS (
      SELECT jsonb_build_object(
        'feedbackId', f.id, 'outfitId', f."outfitId", 'outfitVersion', f."outfitVersion",
        'text', f.text, 'items', f.items, 'createdAt', public.dresswell_iso(f."createdAt")
      ) AS view_row
      FROM matched f
      ORDER BY f."createdAt" DESC, f.id DESC
      LIMIT v_limit OFFSET v_offset
    )
    SELECT (SELECT count(*)::int FROM matched),
           coalesce((SELECT jsonb_agg(view_row) FROM paged), '[]'::jsonb)
    INTO v_total, v_items;
    RETURN public.dresswell_ok(jsonb_build_object('items', v_items, 'total', v_total, 'limit', v_limit, 'offset', v_offset));

  ELSIF p_op = 'listCandidates' THEN
    WITH matched AS (
      SELECT * FROM public."PurchaseCandidate"
      WHERE "userId" = v_user_id AND (v_query->>'state' IS NULL OR state = v_query->>'state')
    ),
    paged AS (
      SELECT public.dresswell_candidate_view(c) AS view_row
      FROM matched c
      ORDER BY c."createdAt" DESC, c.id DESC
      LIMIT v_limit OFFSET v_offset
    )
    SELECT (SELECT count(*)::int FROM matched),
           coalesce((SELECT jsonb_agg(view_row) FROM paged), '[]'::jsonb)
    INTO v_total, v_items;
    RETURN public.dresswell_ok(jsonb_build_object('items', v_items, 'total', v_total, 'limit', v_limit, 'offset', v_offset));

  ELSIF p_op = 'getCandidate' THEN
    SELECT * INTO v_cand FROM public."PurchaseCandidate"
    WHERE "userId" = v_user_id AND id = v_path->>'candidateId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    RETURN public.dresswell_ok(public.dresswell_candidate_view(v_cand));

  ELSIF p_op = 'discoverProducts' THEN
    WITH matched AS (
      SELECT id, title, platform, "priceValue", "productUrl", "sourceImageUrl"
      FROM public."Product"
      WHERE currency = 'CNY' AND "priceValue" > 0 AND "stockStatus" = 'in_stock'
        AND jsonb_array_length(p_input->'terms') > 0
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(p_input->'terms') AS term(words)
          WHERE NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(term.words) AS word(token)
            WHERE strpos(lower(concat_ws(' ', title, brand, "colorFamily", "modelLine")), word.token) > 0
          )
        )
    ), paged AS (
      SELECT * FROM matched ORDER BY "priceValue", id LIMIT v_limit OFFSET v_offset
    )
    SELECT (SELECT count(*)::int FROM matched),
           coalesce((SELECT jsonb_agg(to_jsonb(paged) ORDER BY "priceValue", id) FROM paged), '[]'::jsonb)
    INTO v_total, v_items;
    RETURN public.dresswell_ok(jsonb_build_object('items', v_items, 'total', v_total, 'limit', v_limit, 'offset', v_offset));

  ELSIF p_op = 'findProductsByStyleCode' THEN
    WITH matched AS (
      SELECT * FROM public."CatalogProduct" product
      WHERE (CASE WHEN v_query->>'match' = 'keywords' THEN
        jsonb_array_length(p_input->'terms') > 0 AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(p_input->'terms') AS term(words)
          WHERE NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(term.words) AS word(token)
            WHERE strpos(lower(concat_ws(' ', product.title, product.brand, product."styleCode")), word.token) > 0
              OR EXISTS (SELECT 1 FROM public."ProductVariant" variant
                WHERE variant."productId" = product.id AND strpos(lower(variant.color), word.token) > 0)
          )
        ) ELSE "styleCode" = v_query->>'styleCode' END)
        AND (v_query->>'brand' IS NULL OR brand = v_query->>'brand')
    ),
    paged AS (
      SELECT jsonb_build_object(
        'productId', p.id, 'styleCode', p."styleCode", 'title', p.title,
        'category', p.category, 'brand', p.brand
      ) AS view_row
      FROM matched p
      ORDER BY p.id ASC
      LIMIT v_limit OFFSET v_offset
    )
    SELECT (SELECT count(*)::int FROM matched),
           coalesce((SELECT jsonb_agg(view_row) FROM paged), '[]'::jsonb)
    INTO v_total, v_items;
    RETURN public.dresswell_ok(jsonb_build_object(
      'styleCode', v_query->>'styleCode', 'items', v_items, 'total', v_total, 'limit', v_limit, 'offset', v_offset
    ));

  ELSIF p_op = 'getProduct' THEN
    SELECT * INTO v_product FROM public."CatalogProduct" WHERE id = v_path->>'productId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'variantId', v.id, 'color', v.color, 'size', v.size
    ) ORDER BY v.id ASC), '[]'::jsonb) INTO v_items
    FROM public."ProductVariant" v WHERE v."productId" = v_product.id;
    RETURN public.dresswell_ok(jsonb_build_object(
      'productId', v_product.id, 'styleCode', v_product."styleCode", 'title', v_product.title,
      'category', v_product.category, 'brand', v_product.brand, 'variants', v_items
    ));

  ELSIF p_op = 'compareSizesContext' THEN
    SELECT * INTO v_item FROM public."WardrobeItem"
    WHERE "userId" = v_user_id AND id = v_body->>'itemId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    SELECT * INTO v_variant FROM public."ProductVariant" WHERE id = v_body->>'variantId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    RETURN public.dresswell_ok(jsonb_build_object(
      'itemMeasurements', coalesce(v_item.measurements, '[]'::jsonb),
      'variantMeasurements', coalesce(v_variant.measurements, '[]'::jsonb)
    ));

  ELSIF p_op = 'comparePricesContext' THEN
    SELECT * INTO v_variant FROM public."ProductVariant" WHERE id = v_body->>'variantId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id,
      'productId', q."productId",
      'variantId', q."variantId",
      'platform', q.platform,
      'shopName', q."shopName",
      'sourceUrl', q."sourceUrl",
      'listPriceMinor', CASE WHEN q."listPriceMinor" IS NULL THEN NULL ELSE q."listPriceMinor"::text END,
      'shippingMinor', CASE WHEN q."shippingMinor" IS NULL THEN NULL ELSE q."shippingMinor"::text END,
      'couponMinor', CASE WHEN q."couponMinor" IS NULL THEN NULL ELSE q."couponMinor"::text END,
      'couponCondition', q."couponCondition",
      'inventory', q.inventory,
      'status', q.status,
      'evidence', q.evidence,
      'verifiedAt', public.dresswell_iso(q."verifiedAt"),
      'validUntil', public.dresswell_iso(q."validUntil"),
      'eligibility', coalesce((
        SELECT jsonb_agg(jsonb_build_object('eligible', ce.eligible))
        FROM public."CouponEligibility" ce
        WHERE ce."quoteId" = q.id AND ce."userId" = v_user_id AND ce."validUntil" > v_now
      ), '[]'::jsonb)
    ) ORDER BY q.id ASC), '[]'::jsonb) INTO v_items
    FROM public."PriceQuote" q
    WHERE q."productId" = v_variant."productId"
      AND (
        (v_evidence_mode = 'acceptance_fixture' AND q.evidence = 'simulated')
        OR (v_evidence_mode <> 'acceptance_fixture' AND q.evidence IN ('verified', 'historical'))
      );
    RETURN public.dresswell_ok(jsonb_build_object(
      'now', public.dresswell_iso(v_now),
      'quotes', v_items
    ));

  ELSIF p_op = 'getQuoteForMaintenance' THEN
    SELECT * INTO v_quote FROM public."PriceQuote"
    WHERE id = v_path->>'quoteId'
      AND (
        (v_evidence_mode = 'acceptance_fixture' AND evidence = 'simulated')
        OR (v_evidence_mode <> 'acceptance_fixture' AND evidence IN ('verified', 'historical'))
      );
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'changeId', h.id, 'fromStatus', 'active', 'toStatus', 'invalid',
      'reason', h.reason, 'changedAt', public.dresswell_iso(h."changedAt")
    ) ORDER BY h."changedAt" ASC), '[]'::jsonb) INTO v_hist
    FROM public."QuoteStatusChange" h WHERE h."quoteId" = v_quote.id;
    RETURN public.dresswell_ok(jsonb_build_object(
      'quote', public.dresswell_quote_snapshot(v_quote),
      'history', v_hist
    ));

  ELSE
    RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '未找到该资源。');
  END IF;
END
$$;

-- Write-only VOLATILE dispatcher: serializes owner writes with SELECT ... FOR UPDATE on User
-- and persists WriteReceipt idempotency records inside the same transaction.
CREATE OR REPLACE FUNCTION public.dresswell_api_call(
  p_op text,
  p_actor jsonb,
  p_input jsonb
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user_id text := p_actor->>'userId';
  v_role text := p_actor->>'role';
  v_auth_uid text := p_actor->>'authUserId';
  v_key_text text := p_input->>'idempotencyKey';
  v_key uuid;
  v_fp text := p_input->>'fingerprint';
  v_receipt public."WriteReceipt"%ROWTYPE;
  v_bucket text := coalesce(p_input->>'bucket', 'dresswell-user-photos');
  v_evidence_mode text := coalesce(p_input->>'evidenceMode', 'verified_snapshot');
  v_path jsonb := coalesce(p_input->'path', '{}'::jsonb);
  v_body jsonb := coalesce(p_input->'body', '{}'::jsonb);
  v_locked_uid text;
  v_result jsonb;
  v_id text;
  v_asset public."ImageAsset"%ROWTYPE;
  v_item public."WardrobeItem"%ROWTYPE;
  v_cand public."PurchaseCandidate"%ROWTYPE;
  v_variant public."ProductVariant"%ROWTYPE;
  v_product public."CatalogProduct"%ROWTYPE;
  v_outfit jsonb;
  v_resolved jsonb;
  v_slots jsonb;
  v_source_url text;
  v_screenshot_id text;
  v_title text;
  v_category text;
  v_prior_spec jsonb;
  v_new_spec jsonb;
  v_variant_id text;
  v_curr_slot jsonb;
  v_new_locked boolean;
  v_rep_resolved jsonb;
  v_rep_slot jsonb;
  v_phys_check text[];
  v_s jsonb;
  v_pid text;
  v_fb_items jsonb;
  v_pos text;
  v_fb public."TryOnFeedback"%ROWTYPE;
  v_quote public."PriceQuote"%ROWTYPE;
  v_hist jsonb;
  v_updated int;
BEGIN
  -- Owner row lock & idempotency receipt check for write operations
  IF p_op <> 'completeImageUpload' THEN
    SELECT id INTO v_locked_uid
    FROM public."User"
    WHERE id = v_user_id AND role = v_role AND status = 'active'
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;

    IF v_key_text IS NOT NULL AND v_key_text <> '' THEN
      v_key := v_key_text::uuid;
      SELECT * INTO v_receipt
      FROM public."WriteReceipt"
      WHERE "userId" = v_user_id AND operation = p_op AND key = v_key;
      IF FOUND THEN
        IF v_receipt.fingerprint <> v_fp THEN
          RETURN public.dresswell_err(409, 'IDEMPOTENCY_KEY_REUSED', '同一幂等键已用于不同的操作内容。');
        END IF;
        RETURN public.dresswell_ok(v_receipt.result);
      END IF;
    END IF;
  END IF;

  IF p_op = 'submitAdvisorTurn' THEN
    v_result := public.dresswell_advisor_turn(v_user_id, v_body, p_input->'advisor');
    IF NOT (v_result->>'ok')::boolean THEN RETURN v_result; END IF;
    v_result := v_result->'data';
  -- ======================== ASSETS ========================
  ELSIF p_op = 'createImageUpload' THEN
    v_id := gen_random_uuid()::text;
    INSERT INTO public."ImageAsset" (
      id, "ownerUserId", "assetGroupId", "variantType", "sourceType",
      "mimeType", "sizeBytes", "bucketGroup", "bucketName", "uploadStatus",
      "objectKey", "updatedAt"
    ) VALUES (
      v_id, v_user_id, v_id, 'original', v_body->>'sourceType',
      v_body->>'contentType', (v_body->>'sizeBytes')::int, 'user_photos', v_bucket,
      'pending_upload', 'users/' || v_auth_uid || '/' || v_id, now()
    );
    v_result := jsonb_build_object('assetId', v_id);

  ELSIF p_op = 'completeImageUpload' THEN
    SELECT * INTO v_asset FROM public."ImageAsset"
    WHERE id = v_path->>'assetId' AND "ownerUserId" = v_user_id
      AND "bucketName" = v_bucket AND "deletedAt" IS NULL;
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    IF coalesce((v_body->>'markUploaded')::boolean, false) AND v_asset."uploadStatus" <> 'uploaded' THEN
      UPDATE public."ImageAsset"
      SET "uploadStatus" = 'uploaded', "updatedAt" = now()
      WHERE id = v_asset.id AND "ownerUserId" = v_user_id AND "bucketName" = v_bucket AND "deletedAt" IS NULL;
    END IF;
    RETURN public.dresswell_ok(jsonb_build_object(
      'assetId', v_asset.id,
      'uploadStatus', 'uploaded',
      'imageRef', public.dresswell_image_ref(v_asset.id)
    ));

  -- ======================== WARDROBE ========================
  ELSIF p_op = 'createWardrobeItem' THEN
    IF v_body->>'primaryAssetId' IS NOT NULL THEN
      SELECT * INTO v_asset FROM public."ImageAsset"
      WHERE id = v_body->>'primaryAssetId' AND "ownerUserId" = v_user_id
        AND "sourceType" = 'wardrobe_photo' AND "deletedAt" IS NULL AND "bucketName" = v_bucket;
      IF NOT FOUND THEN
        RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
      END IF;
      IF v_asset."uploadStatus" <> 'uploaded' THEN
        RETURN public.dresswell_err(409, 'UPLOAD_NOT_COMPLETE', '请先完成图片上传。');
      END IF;
    END IF;
    v_category := v_body->>'category';
    v_title := coalesce(v_body->>'title', CASE v_category
      WHEN 'top' THEN '上装' WHEN 'bottom' THEN '下装' WHEN 'outerwear' THEN '外套'
      WHEN 'dress' THEN '连衣裙' WHEN 'shoes' THEN '鞋' WHEN 'accessory' THEN '配饰'
      ELSE '其他单品' END);
    v_id := gen_random_uuid()::text;
    INSERT INTO public."WardrobeItem" (
      id, "userId", "primaryAssetId", title, category, brand, color, size,
      "sceneTags", notes, "updatedAt"
    ) VALUES (
      v_id, v_user_id, v_body->>'primaryAssetId', v_title, v_category,
      v_body->>'brand', v_body->>'color', v_body->>'size',
      coalesce(ARRAY(SELECT jsonb_array_elements_text(v_body->'sceneTags')), ARRAY[]::text[]),
      v_body->>'notes', now()
    ) RETURNING * INTO v_item;
    v_result := public.dresswell_item_view(v_item);

  ELSIF p_op = 'updateWardrobeItem' THEN
    SELECT * INTO v_item FROM public."WardrobeItem"
    WHERE "userId" = v_user_id AND id = v_path->>'itemId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    IF v_item.wearability = 'returned' AND v_body ? 'wearability' THEN
      RETURN public.dresswell_err(409, 'ITEM_NOT_WEARABLE', '已退货衣物无法重新设为可穿。');
    END IF;
    IF v_body ? 'primaryAssetId' AND v_body->>'primaryAssetId' IS NOT NULL
       AND v_body->>'primaryAssetId' IS DISTINCT FROM v_item."primaryAssetId" THEN
      SELECT * INTO v_asset FROM public."ImageAsset"
      WHERE id = v_body->>'primaryAssetId' AND "ownerUserId" = v_user_id
        AND "sourceType" = 'wardrobe_photo' AND "deletedAt" IS NULL AND "bucketName" = v_bucket;
      IF NOT FOUND THEN
        RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
      END IF;
      IF v_asset."uploadStatus" <> 'uploaded' THEN
        RETURN public.dresswell_err(409, 'UPLOAD_NOT_COMPLETE', '请先完成图片上传。');
      END IF;
    END IF;
    UPDATE public."WardrobeItem" SET
      "primaryAssetId" = CASE WHEN v_body ? 'primaryAssetId' THEN v_body->>'primaryAssetId' ELSE "primaryAssetId" END,
      title = CASE WHEN v_body ? 'title' THEN v_body->>'title' ELSE title END,
      category = CASE WHEN v_body ? 'category' THEN v_body->>'category' ELSE category END,
      brand = CASE WHEN v_body ? 'brand' THEN v_body->>'brand' ELSE brand END,
      color = CASE WHEN v_body ? 'color' THEN v_body->>'color' ELSE color END,
      size = CASE WHEN v_body ? 'size' THEN v_body->>'size' ELSE size END,
      "sceneTags" = CASE WHEN v_body ? 'sceneTags' THEN coalesce(ARRAY(SELECT jsonb_array_elements_text(v_body->'sceneTags')), ARRAY[]::text[]) ELSE "sceneTags" END,
      notes = CASE WHEN v_body ? 'notes' THEN v_body->>'notes' ELSE notes END,
      status = CASE WHEN v_body ? 'status' THEN v_body->>'status' ELSE status END,
      wearability = CASE WHEN v_body ? 'wearability' THEN v_body->>'wearability' ELSE wearability END,
      "updatedAt" = now()
    WHERE id = v_item.id AND "userId" = v_user_id
    RETURNING * INTO v_item;
    v_result := public.dresswell_item_view(v_item);

  ELSIF p_op = 'putWardrobeMeasurements' THEN
    SELECT * INTO v_item FROM public."WardrobeItem"
    WHERE "userId" = v_user_id AND id = v_path->>'itemId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    UPDATE public."WardrobeItem"
    SET measurements = coalesce(v_body->'items', '[]'::jsonb), "updatedAt" = now()
    WHERE id = v_item.id AND "userId" = v_user_id;
    v_result := jsonb_build_object('items', coalesce(v_body->'items', '[]'::jsonb));

  -- ======================== OUTFITS ========================
  ELSIF p_op = 'saveOutfit' THEN
    v_resolved := public.dresswell_resolve_slots(v_user_id, v_body->'slots');
    IF NOT coalesce((v_resolved->>'ok')::boolean, false) THEN
      RETURN v_resolved;
    END IF;
    v_slots := v_resolved->'data'->'slots';
    v_id := gen_random_uuid()::text;
    INSERT INTO public."Outfit" (id, "userId", occasion, "manualConditions", "updatedAt")
    VALUES (
      v_id, v_user_id, v_body->>'occasion',
      coalesce(ARRAY(SELECT jsonb_array_elements_text(v_body->'manualConditions')), ARRAY[]::text[]),
      now()
    );
    INSERT INTO public."OutfitSlot" (
      "userId", "outfitId", ordinal, position, locked, "itemId", "candidateId", snapshot, "assetId"
    )
    SELECT v_user_id, v_id, (idx - 1)::smallint,
           s->>'position', (s->>'locked')::boolean,
           CASE WHEN s->'source'->>'type' = 'wardrobe' THEN s->'source'->>'itemId' ELSE NULL END,
           CASE WHEN s->'source'->>'type' = 'candidate' THEN s->'source'->>'candidateId' ELSE NULL END,
           s->'snapshot',
           CASE WHEN s->'image' IS NOT NULL AND jsonb_typeof(s->'image') = 'object' THEN s->'image'->>'assetId' ELSE NULL END
    FROM jsonb_array_elements(v_slots) WITH ORDINALITY AS t(s, idx);
    v_result := public.dresswell_outfit_detail(v_user_id, v_id);

  ELSIF p_op = 'updateOutfitSlot' THEN
    v_outfit := public.dresswell_outfit_detail(v_user_id, v_path->>'outfitId');
    IF v_outfit IS NULL THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    IF (v_outfit->>'version')::int <> (v_body->>'version')::int THEN
      RETURN public.dresswell_err(409, 'OUTFIT_VERSION_CONFLICT', '搭配已更新，请重新读取。');
    END IF;
    SELECT s INTO v_curr_slot FROM jsonb_array_elements(v_outfit->'slots') AS s
    WHERE s->>'position' = v_path->>'position' LIMIT 1;
    IF v_curr_slot IS NULL THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    v_new_locked := CASE WHEN v_body ? 'locked' THEN (v_body->>'locked')::boolean ELSE (v_curr_slot->>'locked')::boolean END;
    IF v_body ? 'source' AND (v_curr_slot->>'locked')::boolean AND v_new_locked THEN
      RETURN public.dresswell_err(409, 'SLOT_LOCKED', '请先解锁要替换的位置。');
    END IF;
    IF v_body ? 'source' THEN
      v_rep_resolved := public.dresswell_resolve_slots(v_user_id, jsonb_build_array(jsonb_build_object(
        'position', v_path->>'position',
        'source', v_body->'source',
        'locked', v_new_locked
      )));
      IF NOT coalesce((v_rep_resolved->>'ok')::boolean, false) THEN
        RETURN v_rep_resolved;
      END IF;
      v_rep_slot := v_rep_resolved->'data'->'slots'->0;
      v_phys_check := ARRAY[]::text[];
      FOR v_s IN SELECT value FROM jsonb_array_elements(v_outfit->'slots')
      LOOP
        IF v_s->>'position' = v_path->>'position' THEN
          v_s := v_rep_slot;
        END IF;
        v_pid := CASE WHEN v_s->'source'->>'type' = 'wardrobe' THEN v_s->'source'->>'itemId' ELSE v_s->>'linkedWardrobeItemId' END;
        IF v_pid IS NOT NULL THEN
          IF v_pid = ANY(v_phys_check) THEN
            RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '同一件衣物只能使用一次。',
              jsonb_build_object('fields', jsonb_build_array(jsonb_build_object('field', 'slots', 'message', '同一件衣物只能使用一次。'))));
          END IF;
          v_phys_check := array_append(v_phys_check, v_pid);
        END IF;
      END LOOP;
      UPDATE public."OutfitSlot" SET
        locked = v_new_locked,
        "itemId" = CASE WHEN v_rep_slot->'source'->>'type' = 'wardrobe' THEN v_rep_slot->'source'->>'itemId' ELSE NULL END,
        "candidateId" = CASE WHEN v_rep_slot->'source'->>'type' = 'candidate' THEN v_rep_slot->'source'->>'candidateId' ELSE NULL END,
        snapshot = v_rep_slot->'snapshot',
        "assetId" = CASE WHEN v_rep_slot->'image' IS NOT NULL AND jsonb_typeof(v_rep_slot->'image') = 'object' THEN v_rep_slot->'image'->>'assetId' ELSE NULL END
      WHERE "outfitId" = v_path->>'outfitId' AND position = v_path->>'position' AND "userId" = v_user_id;
    ELSE
      UPDATE public."OutfitSlot" SET locked = v_new_locked
      WHERE "outfitId" = v_path->>'outfitId' AND position = v_path->>'position' AND "userId" = v_user_id;
    END IF;
    UPDATE public."Outfit" SET version = version + 1, "updatedAt" = now()
    WHERE id = v_path->>'outfitId' AND "userId" = v_user_id;
    v_result := public.dresswell_outfit_detail(v_user_id, v_path->>'outfitId');

  ELSIF p_op = 'createOutfitFeedback' THEN
    v_outfit := public.dresswell_outfit_detail(v_user_id, v_path->>'outfitId');
    IF v_outfit IS NULL THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    IF (v_outfit->>'version')::int <> (v_body->>'version')::int THEN
      RETURN public.dresswell_err(409, 'OUTFIT_VERSION_CONFLICT', '搭配已更新，请重新读取。');
    END IF;
    v_fb_items := '[]'::jsonb;
    FOR v_pos IN SELECT jsonb_array_elements_text(v_body->'positions')
    LOOP
      SELECT s INTO v_curr_slot FROM jsonb_array_elements(v_outfit->'slots') AS s
      WHERE s->>'position' = v_pos LIMIT 1;
      IF v_curr_slot IS NULL THEN
        RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '反馈位置应属于当前搭配。',
          jsonb_build_object('fields', jsonb_build_array(jsonb_build_object('field', 'positions', 'message', '反馈位置应属于当前搭配。'))));
      END IF;
      v_fb_items := v_fb_items || jsonb_build_array(jsonb_build_object(
        'position', v_pos,
        'source', v_curr_slot->'source',
        'snapshot', v_curr_slot->'snapshot'
      ));
    END LOOP;
    INSERT INTO public."TryOnFeedback" (id, "outfitId", "outfitVersion", text, items)
    VALUES (gen_random_uuid()::text, v_path->>'outfitId', (v_body->>'version')::int, v_body->>'text', v_fb_items)
    RETURNING * INTO v_fb;
    v_result := jsonb_build_object(
      'feedbackId', v_fb.id, 'outfitId', v_fb."outfitId", 'outfitVersion', v_fb."outfitVersion",
      'text', v_fb.text, 'items', v_fb.items, 'createdAt', public.dresswell_iso(v_fb."createdAt")
    );

  -- ======================== CANDIDATES ========================
  ELSIF p_op IN ('createCandidate', 'updateCandidate') THEN
    IF p_op = 'updateCandidate' THEN
      SELECT * INTO v_cand FROM public."PurchaseCandidate"
      WHERE "userId" = v_user_id AND id = v_path->>'candidateId';
      IF NOT FOUND THEN
        RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
      END IF;
      IF v_cand.state NOT IN ('saved_candidate', 'pending_delivery') THEN
        RETURN public.dresswell_err(409, 'CANDIDATE_STATE_CONFLICT', '候选状态已变更，请重新读取。');
      END IF;
      v_source_url := CASE WHEN v_body ? 'sourceUrl' THEN v_body->>'sourceUrl' ELSE v_cand."sourceUrl" END;
      v_screenshot_id := CASE WHEN v_body ? 'screenshotAssetId' THEN v_body->>'screenshotAssetId' ELSE v_cand."screenshotAssetId" END;
      v_title := coalesce(v_body->>'title', v_cand.title);
      v_category := coalesce(v_body->>'category', v_cand.category);
      v_prior_spec := v_cand.spec;
    ELSE
      v_source_url := v_body->>'sourceUrl';
      v_screenshot_id := v_body->>'screenshotAssetId';
      v_title := v_body->>'title';
      v_category := v_body->>'category';
      v_prior_spec := NULL;
    END IF;

    IF v_source_url IS NULL AND v_screenshot_id IS NULL THEN
      RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '请保留商品链接或截图。',
        jsonb_build_object('fields', jsonb_build_array(jsonb_build_object('field', 'sourceUrl', 'message', '请保留商品链接或截图。'))));
    END IF;
    IF v_body ? 'screenshotAssetId' AND v_body->>'screenshotAssetId' IS NOT NULL THEN
      SELECT * INTO v_asset FROM public."ImageAsset"
      WHERE id = v_body->>'screenshotAssetId' AND "ownerUserId" = v_user_id
        AND "sourceType" = 'candidate_screenshot' AND "deletedAt" IS NULL AND "bucketName" = v_bucket;
      IF NOT FOUND THEN
        RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
      END IF;
      IF v_asset."uploadStatus" <> 'uploaded' THEN
        RETURN public.dresswell_err(409, 'UPLOAD_NOT_COMPLETE', '请先完成图片上传。');
      END IF;
    END IF;

    IF NOT (v_body ? 'spec') THEN
      v_new_spec := v_prior_spec;
    ELSIF v_body->'spec' IS NULL OR jsonb_typeof(v_body->'spec') = 'null' THEN
      v_new_spec := NULL;
    ELSIF v_body->'spec'->>'variantId' IS NOT NULL THEN
      SELECT * INTO v_variant FROM public."ProductVariant" WHERE id = v_body->'spec'->>'variantId';
      IF NOT FOUND THEN
        RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
      END IF;
      SELECT * INTO v_product FROM public."CatalogProduct" WHERE id = v_variant."productId";
      IF v_product.category <> v_category THEN
        RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '品类与已核对的规格不一致。',
          jsonb_build_object('fields', jsonb_build_array(jsonb_build_object('field', 'category', 'message', '品类与已核对的规格不一致。'))));
      END IF;
      v_new_spec := jsonb_build_object(
        'variantId', v_variant.id,
        'styleCode', v_product."styleCode",
        'color', v_variant.color,
        'size', v_variant.size,
        'verification', 'verified'
      );
    ELSE
      v_new_spec := jsonb_build_object(
        'variantId', NULL,
        'verification', 'unverified',
        'styleCode', coalesce(v_body->'spec'->>'styleCode', v_prior_spec->>'styleCode'),
        'color', coalesce(v_body->'spec'->>'color', v_prior_spec->>'color'),
        'size', coalesce(v_body->'spec'->>'size', v_prior_spec->>'size')
      );
    END IF;

    IF p_op = 'updateCandidate' AND NOT (v_body ? 'spec') AND v_new_spec IS NOT NULL
       AND v_new_spec->>'variantId' IS NOT NULL AND v_category <> v_cand.category THEN
      SELECT p.* INTO v_product FROM public."ProductVariant" pv
      JOIN public."CatalogProduct" p ON p.id = pv."productId"
      WHERE pv.id = v_new_spec->>'variantId';
      IF NOT FOUND THEN
        RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
      END IF;
      IF v_product.category <> v_category THEN
        RETURN public.dresswell_err(400, 'VALIDATION_ERROR', '品类与已核对的规格不一致。',
          jsonb_build_object('fields', jsonb_build_array(jsonb_build_object('field', 'category', 'message', '品类与已核对的规格不一致。'))));
      END IF;
    END IF;

    v_variant_id := CASE WHEN v_new_spec IS NOT NULL THEN v_new_spec->>'variantId' ELSE NULL END;

    IF p_op = 'createCandidate' THEN
      INSERT INTO public."PurchaseCandidate" (
        id, "userId", title, category, "sourceUrl", "screenshotAssetId", "variantId", spec, "updatedAt"
      ) VALUES (
        gen_random_uuid()::text, v_user_id, v_title, v_category, v_source_url, v_screenshot_id, v_variant_id, v_new_spec, now()
      ) RETURNING * INTO v_cand;
    ELSE
      UPDATE public."PurchaseCandidate" SET
        title = v_title, category = v_category, "sourceUrl" = v_source_url,
        "screenshotAssetId" = v_screenshot_id, "variantId" = v_variant_id, spec = v_new_spec, "updatedAt" = now()
      WHERE id = v_cand.id AND "userId" = v_user_id
      RETURNING * INTO v_cand;
    END IF;
    v_result := public.dresswell_candidate_view(v_cand);

  ELSIF p_op = 'markCandidatePurchased' THEN
    SELECT * INTO v_cand FROM public."PurchaseCandidate"
    WHERE "userId" = v_user_id AND id = v_path->>'candidateId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    IF v_cand.state <> 'saved_candidate' THEN
      RETURN public.dresswell_err(409, 'CANDIDATE_STATE_CONFLICT', '候选状态已变更，请重新读取。');
    END IF;
    UPDATE public."PurchaseCandidate" SET state = 'pending_delivery', "updatedAt" = now()
    WHERE id = v_cand.id AND "userId" = v_user_id
    RETURNING * INTO v_cand;
    v_result := public.dresswell_candidate_view(v_cand);

  ELSIF p_op = 'keepCandidate' THEN
    SELECT * INTO v_cand FROM public."PurchaseCandidate"
    WHERE "userId" = v_user_id AND id = v_path->>'candidateId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    IF v_cand.state <> 'pending_delivery' THEN
      RETURN public.dresswell_err(409, 'CANDIDATE_STATE_CONFLICT', '候选状态已变更，请重新读取。');
    END IF;
    v_id := gen_random_uuid()::text;
    INSERT INTO public."WardrobeItem" (
      id, "userId", title, category, "primaryAssetId", color, size, attributes, "updatedAt"
    ) VALUES (
      v_id, v_user_id, v_cand.title, v_cand.category, v_cand."screenshotAssetId",
      CASE WHEN v_cand.spec IS NOT NULL THEN v_cand.spec->>'color' ELSE NULL END,
      CASE WHEN v_cand.spec IS NOT NULL THEN v_cand.spec->>'size' ELSE NULL END,
      CASE WHEN v_cand.spec IS NOT NULL THEN jsonb_build_object('candidateSpec', v_cand.spec) ELSE '{}'::jsonb END,
      now()
    ) RETURNING * INTO v_item;
    UPDATE public."PurchaseCandidate"
    SET state = 'kept', "linkedWardrobeItemId" = v_item.id, "updatedAt" = now()
    WHERE id = v_cand.id AND "userId" = v_user_id
    RETURNING * INTO v_cand;
    v_result := jsonb_build_object(
      'candidate', public.dresswell_candidate_view(v_cand),
      'wardrobeItem', public.dresswell_item_view(v_item)
    );

  ELSIF p_op = 'returnCandidate' THEN
    SELECT * INTO v_cand FROM public."PurchaseCandidate"
    WHERE "userId" = v_user_id AND id = v_path->>'candidateId';
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    IF v_cand.state NOT IN ('pending_delivery', 'kept') THEN
      RETURN public.dresswell_err(409, 'CANDIDATE_STATE_CONFLICT', '候选状态已变更，请重新读取。');
    END IF;
    IF v_cand."linkedWardrobeItemId" IS NOT NULL THEN
      UPDATE public."WardrobeItem" SET wearability = 'returned', "updatedAt" = now()
      WHERE id = v_cand."linkedWardrobeItemId" AND "userId" = v_user_id
      RETURNING * INTO v_item;
    END IF;
    UPDATE public."PurchaseCandidate" SET state = 'returned', "updatedAt" = now()
    WHERE id = v_cand.id AND "userId" = v_user_id
    RETURNING * INTO v_cand;
    v_result := jsonb_build_object(
      'candidate', public.dresswell_candidate_view(v_cand),
      'wardrobeItem', CASE WHEN v_cand."linkedWardrobeItemId" IS NOT NULL THEN public.dresswell_item_view(v_item) ELSE NULL END
    );

  -- ======================== QUOTE MAINTENANCE ========================
  ELSIF p_op = 'invalidateQuote' THEN
    UPDATE public."PriceQuote"
    SET status = 'invalid'
    WHERE id = v_path->>'quoteId'
      AND status = 'active'
      AND (
        (v_evidence_mode = 'acceptance_fixture' AND evidence = 'simulated')
        OR (v_evidence_mode <> 'acceptance_fixture' AND evidence IN ('verified', 'historical'))
      );
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated > 0 THEN
      INSERT INTO public."QuoteStatusChange" (id, "userId", "quoteId", reason)
      VALUES (gen_random_uuid()::text, v_user_id, v_path->>'quoteId', v_body->>'reason');
    END IF;
    SELECT * INTO v_quote FROM public."PriceQuote"
    WHERE id = v_path->>'quoteId'
      AND (
        (v_evidence_mode = 'acceptance_fixture' AND evidence = 'simulated')
        OR (v_evidence_mode <> 'acceptance_fixture' AND evidence IN ('verified', 'historical'))
      );
    IF NOT FOUND THEN
      RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'changeId', h.id, 'fromStatus', 'active', 'toStatus', 'invalid',
      'reason', h.reason, 'changedAt', public.dresswell_iso(h."changedAt")
    ) ORDER BY h."changedAt" ASC), '[]'::jsonb) INTO v_hist
    FROM public."QuoteStatusChange" h WHERE h."quoteId" = v_quote.id;
    v_result := jsonb_build_object(
      'quote', public.dresswell_quote_snapshot(v_quote),
      'history', v_hist
    );

  ELSE
    RETURN public.dresswell_err(404, 'RESOURCE_NOT_FOUND', '未找到该资源。');
  END IF;

  -- Persist WriteReceipt for keyed writes inside the same transaction
  IF p_op <> 'completeImageUpload' AND v_key IS NOT NULL THEN
    INSERT INTO public."WriteReceipt" ("userId", operation, key, fingerprint, result)
    VALUES (v_user_id, p_op, v_key, v_fp, v_result);
  END IF;

  RETURN public.dresswell_ok(v_result);
END
$$;

REVOKE ALL ON FUNCTION
  public.dresswell_err(int, text, text, jsonb),
  public.dresswell_ok(jsonb),
  public.dresswell_image_ref(text),
  public.dresswell_iso(timestamptz),
  public.dresswell_item_view(public."WardrobeItem"),
  public.dresswell_candidate_view(public."PurchaseCandidate"),
  public.dresswell_quote_snapshot(public."PriceQuote"),
  public.dresswell_item_availability(text, text),
  public.dresswell_outfit_detail(text, text),
  public.dresswell_resolve_slots(text, jsonb),
  public.dresswell_api_read(text, jsonb, jsonb),
  public.dresswell_api_call(text, jsonb, jsonb)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.dresswell_err(int, text, text, jsonb),
  public.dresswell_ok(jsonb),
  public.dresswell_image_ref(text),
  public.dresswell_iso(timestamptz),
  public.dresswell_item_view(public."WardrobeItem"),
  public.dresswell_candidate_view(public."PurchaseCandidate"),
  public.dresswell_quote_snapshot(public."PriceQuote"),
  public.dresswell_item_availability(text, text),
  public.dresswell_outfit_detail(text, text),
  public.dresswell_resolve_slots(text, jsonb),
  public.dresswell_api_read(text, jsonb, jsonb),
  public.dresswell_api_call(text, jsonb, jsonb)
TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
