export class ApiProblem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export function invalidField(field: string, message: string): never {
  throw new ApiProblem(400, "VALIDATION_ERROR", message, {
    fields: [{ field, message }],
  });
}

export function notFound(): never {
  throw new ApiProblem(404, "RESOURCE_NOT_FOUND", "资源不存在或不可访问。");
}

export function serviceUnavailable(): never {
  throw new ApiProblem(503, "SERVICE_UNAVAILABLE", "服务暂时不可用，请稍后重试。");
}

export interface Measurement {
  dimension:
    | "chest"
    | "shoulder"
    | "waist"
    | "hip"
    | "sleeve_length"
    | "body_length"
    | "inseam"
    | "foot_length";
  value: number;
  unit: "mm" | "cm" | "in";
  basis: "garment" | "body" | "unknown";
  form: "length" | "circumference" | "flat_width";
}

export interface SizeComparisonDimension {
  dimension: Measurement["dimension"];
  reference: Measurement | null;
  target: Measurement | null;
  status: "comparable" | "incomparable" | "missing";
  deltaCm: number | null;
  reason: string;
}

const IN_CM = { cm: 1, mm: 0.1, in: 2.54 } as const;
const CAN_DOUBLE = new Set(["chest", "waist", "hip"]);

function compareOne(
  reference: Measurement | null,
  target: Measurement | null,
): SizeComparisonDimension {
  const dimension = (reference ?? target)!.dimension;
  const pair = { dimension, reference, target, deltaCm: null };
  if (!reference || !target) {
    return {
      ...pair,
      status: "missing",
      reason: !reference ? "旧衣缺少该项记录。" : "商品缺少该项记录。",
    };
  }
  if (reference.basis !== "garment" || target.basis !== "garment") {
    return {
      ...pair,
      status: "incomparable",
      reason: "需要两边都提供成衣尺寸，人体尺寸或未知口径无法直接比较。",
    };
  }
  const convert = reference.form !== target.form;
  if (
    convert &&
    (!CAN_DOUBLE.has(dimension) ||
      reference.form === "length" ||
      target.form === "length")
  ) {
    return {
      ...pair,
      status: "incomparable",
      reason: "测量形式不一致，无法可靠换算。",
    };
  }
  const cm = (m: Measurement) =>
    m.value * IN_CM[m.unit] * (convert && m.form === "flat_width" ? 2 : 1);
  const deltaCm = Math.round((cm(target) - cm(reference)) * 100) / 100;
  if (!Number.isFinite(deltaCm)) {
    return { ...pair, status: "incomparable", reason: "请核对尺寸数值。" };
  }
  const reason = convert
    ? "平铺宽度乘二换算为围度，统一为厘米后用商品减旧衣。"
    : "测量口径相同，统一为厘米后用商品减旧衣。";
  return { ...pair, status: "comparable", deltaCm, reason };
}

export function compareMeasurements(
  reference: Measurement[],
  target: Measurement[],
): SizeComparisonDimension[] {
  const remaining = new Set(target);
  const pairs = reference.map((left) => {
    const right = target.find(
      (r) =>
        remaining.has(r) &&
        r.dimension === left.dimension &&
        r.form === left.form,
    );
    if (right) remaining.delete(right);
    return { left, right };
  });
  const rows = pairs.map(({ left, right }) => {
    const alternatives = [...remaining].filter(
      (r) => r.dimension === left.dimension,
    );
    const match =
      right ??
      alternatives.find((r) => compareOne(left, r).status === "comparable") ??
      alternatives[0];
    if (match) remaining.delete(match);
    return compareOne(left, match ?? null);
  });
  return [...rows, ...Array.from(remaining, (right) => compareOne(null, right))];
}

export interface QuoteRow {
  id: string;
  productId: string;
  variantId: string | null;
  platform: string;
  shopName: string;
  sourceUrl: string;
  listPriceMinor: string | null;
  shippingMinor: string | null;
  couponMinor: string | null;
  couponCondition: string | null;
  inventory: string;
  status: string;
  evidence: string;
  verifiedAt: string | null;
  validUntil: string | null;
  eligibility: Array<{ eligible: boolean }>;
}

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function toBigIntOrNull(value: string | null): bigint | null {
  if (value === null || value === undefined) return null;
  return BigInt(value);
}

function checkedMinor(value: bigint | null): number | null {
  if (value === null) return null;
  if (value < 0n || value > MAX_SAFE) serviceUnavailable();
  return Number(value);
}

function discountOf(
  row: QuoteRow,
  couponMinor: bigint | null,
  mode: "eligible_only" | "exclude_coupons",
): ["not_applicable" | "eligible" | "ineligible" | "unknown", bigint | null] {
  if (couponMinor === 0n && !row.couponCondition) {
    return ["not_applicable", 0n];
  }
  const eligible = row.eligibility[0]?.eligible;
  const status =
    eligible === true
      ? "eligible"
      : eligible === false
        ? "ineligible"
        : "unknown";
  if (mode === "exclude_coupons" || status === "ineligible") {
    return [status, 0n];
  }
  if (status === "eligible" && couponMinor !== null) {
    return [status, couponMinor];
  }
  return [status, null];
}

export function compareQuotes(
  rows: QuoteRow[],
  variantId: string,
  couponMode: "eligible_only" | "exclude_coupons",
  evidenceMode: "verified_snapshot" | "acceptance_fixture",
  nowIso: string,
) {
  const nowMs = Date.parse(nowIso);
  const validQuotes: Array<Record<string, unknown>> = [];
  const excludedQuotes: Array<Record<string, unknown>> = [];

  for (const row of rows) {
    const reasons: string[] = [];
    const price = toBigIntOrNull(row.listPriceMinor);
    const shipping = toBigIntOrNull(row.shippingMinor);
    const coupon = toBigIntOrNull(row.couponMinor);
    const verifiedAtMs = row.verifiedAt ? Date.parse(row.verifiedAt) : null;
    const validUntilMs = row.validUntil ? Date.parse(row.validUntil) : null;

    if (row.variantId !== variantId) reasons.push("variant_mismatch");
    if (row.inventory === "out_of_stock") reasons.push("out_of_stock");
    if (row.inventory === "unknown") reasons.push("inventory_unknown");
    if (row.status === "invalid") reasons.push("invalidated");
    if (validUntilMs !== null && validUntilMs <= nowMs) {
      reasons.push("expired");
    }
    const wantEvidence =
      evidenceMode === "acceptance_fixture" ? "simulated" : "verified";
    if (
      row.evidence !== wantEvidence ||
      verifiedAtMs === null ||
      verifiedAtMs > nowMs ||
      validUntilMs === null
    ) {
      reasons.push("source_unverified");
    }

    const [couponEligibility, reduction] = discountOf(row, coupon, couponMode);
    if (shipping === null) reasons.push("shipping_unverified");
    if (reduction === null) reasons.push("coupon_unverified");
    const payable =
      price !== null && shipping !== null && reduction !== null
        ? price - reduction + shipping
        : null;
    if (
      price === null ||
      (reduction !== null && reduction > price) ||
      (payable !== null && payable > MAX_SAFE)
    ) {
      reasons.push("price_unverified");
    }

    const snapshot = {
      quoteId: row.id,
      productId: row.productId,
      variantId: row.variantId,
      platform: row.platform,
      shopName: row.shopName,
      sourceUrl: row.sourceUrl,
      currency: "CNY",
      listPriceMinor: checkedMinor(price),
      shippingMinor: checkedMinor(shipping),
      couponMinor: checkedMinor(coupon),
      inventory: row.inventory,
      status: row.status,
      evidence: row.evidence,
      verifiedAt: row.verifiedAt,
      validUntil: row.validUntil,
    };

    const common = {
      ...snapshot,
      couponCondition: row.couponCondition,
      couponEligibility,
      exclusionReasons: reasons,
    };
    if (reasons.length || payable === null) {
      excludedQuotes.push({
        ...common,
        payableMinor: null,
        shippingMinor: checkedMinor(shipping),
        discountMinor: checkedMinor(reduction),
      });
    } else {
      validQuotes.push({
        ...common,
        listPriceMinor: checkedMinor(price),
        discountMinor: checkedMinor(reduction),
        shippingMinor: checkedMinor(shipping),
        payableMinor: checkedMinor(payable),
      });
    }
  }

  validQuotes.sort((a, b) => {
    const diff = (a.payableMinor as number) - (b.payableMinor as number);
    if (diff !== 0) return diff;
    const qa = String(a.quoteId);
    const qb = String(b.quoteId);
    return qa < qb ? -1 : qa > qb ? 1 : 0;
  });

  const validPlatformCount = new Set(
    validQuotes.map((q) => String(q.platform)),
  ).size;
  return {
    variantId,
    evidenceMode,
    evaluatedAt: nowIso,
    couponMode,
    validQuotes,
    excludedQuotes,
    validPlatformCount,
    mode:
      validPlatformCount >= 2
        ? "cross_platform"
        : validPlatformCount === 1
          ? "single_platform"
          : "no_valid_quotes",
  };
}

export interface StylingItem {
  id: string;
  title: string;
  category: string;
  color: string | null;
  size: string | null;
  sceneTags: string[];
  status: string;
  wearability: string;
  primaryAssetId: string | null;
}

const POSITION_LABELS: Record<string, string> = {
  top: "上装",
  bottom: "下装",
  dress: "连衣裙",
  shoes: "鞋履",
  outerwear: "外套",
  accessory: "配饰",
};

function wardrobeSlotFromItem(item: StylingItem) {
  return {
    position: item.category,
    source: { type: "wardrobe", itemId: item.id },
    locked: false,
    snapshot: {
      title: item.title,
      category: item.category,
      color: item.color,
      size: item.size,
    },
    image: item.primaryAssetId
      ? { assetId: item.primaryAssetId, signedUrl: null, expiresAt: null }
      : null,
    availability:
      item.wearability === "returned"
        ? "returned"
        : item.status === "active" && item.wearability === "wearable"
          ? "wearable"
          : "unavailable",
  };
}

export function buildOutfitSuggestion(
  initialSlots: Array<Record<string, unknown>>,
  candidates: StylingItem[],
  input: {
    occasion: string;
    manualConditions: string[];
    replacePosition?: string;
  },
) {
  const slots = [...initialSlots];
  const target = input.replacePosition;
  const current = target
    ? slots.find((s) => s.position === target)
    : undefined;
  if (target && !current) {
    invalidField("replacePosition", "请提交需要替换的原位置。");
  }
  if (current?.locked) {
    throw new ApiProblem(409, "SLOT_LOCKED", "请先解锁要替换的位置。");
  }

  const ranked = candidates
    .map((item) => {
      const tags = new Set(item.sceneTags);
      const matches = [...new Set(input.manualConditions)].filter((c) =>
        tags.has(c),
      );
      const occasion = tags.has(input.occasion);
      const score =
        matches.length * 4 + (occasion ? 2 : 0) + (item.primaryAssetId ? 1 : 0);
      return { item, score, matches, occasion };
    })
    .sort((a, b) => b.score - a.score);

  const best = (position: string) =>
    ranked.find((r) => r.item.category === position);
  const reasons: string[] = [];
  const missing: Array<{ position: string; reason: string }> = [];
  const matched = new Set<string>();

  function select(position: string, optional = false) {
    const candidate = best(position);
    if (optional && (!candidate || candidate.score < 2)) return;
    if (!candidate) {
      const reason = target
        ? "暂无其他可替换的" + POSITION_LABELS[position] + "，已保留原搭配。"
        : "衣橱中还没有可穿的" + POSITION_LABELS[position] + "。";
      missing.push({ position, reason });
      return;
    }
    const { item, matches, occasion } = candidate;
    const next = wardrobeSlotFromItem(item);
    if (target && current) slots[slots.indexOf(current)] = next;
    else slots.push(next);
    matches.forEach((tag) => matched.add(tag));
    const evidence = [
      ...new Set([...(occasion ? [input.occasion] : []), ...matches]),
    ];
    if (evidence.length) {
      reasons.push(item.title + "标有「" + evidence.join("、") + "」。");
    }
  }

  if (target) {
    select(target);
  } else {
    const has = (position: string) => slots.some((s) => s.position === position);
    const dress = best("dress");
    const separates = [best("top"), best("bottom")];
    if (!has("dress")) {
      if (
        !has("top") &&
        !has("bottom") &&
        dress &&
        (separates.some((s) => !s) ||
          dress.score >
            Math.max(...separates.map((s) => s?.score ?? 0)))
      ) {
        select("dress");
      } else {
        if (!has("top")) select("top");
        if (!has("bottom")) select("bottom");
      }
    }
    if (!has("shoes")) select("shoes");
    if (!has("outerwear")) select("outerwear", true);
    if (!has("accessory")) select("accessory", true);
  }

  if (!reasons.length && slots.length) {
    reasons.push(
      target
        ? "已保留其他位置的选择。"
        : "按现有可穿单品组合，场合适配度需试穿确认。",
    );
  }
  const unknown = [...new Set(input.manualConditions)].filter(
    (tag) => !matched.has(tag),
  );
  if (unknown.length) {
    reasons.push(
      "本次推荐缺少「" + unknown.join("、") + "」的标签依据，请自行确认。",
    );
  }
  return { slots, reasons, missing };
}
