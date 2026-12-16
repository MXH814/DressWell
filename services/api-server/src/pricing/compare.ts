import type { CouponEligibility, PriceQuote } from '@prisma/client';
import type { Schema } from '../http/contract';

type Quote = PriceQuote & { eligibility: Pick<CouponEligibility, 'eligible'>[] };
type View = Schema['QuoteView'];
type Result = Schema['PriceComparison'];
type Reason = Schema['QuoteExclusionReason'];

export function snapshot(row: PriceQuote): Schema['QuoteSnapshot'] {
  return {
    quoteId: row.id, variantId: row.variantId, platform: row.platform, shopName: row.shopName,
    sourceUrl: row.sourceUrl, currency: 'CNY',
    listPriceMinor: row.listPriceMinor === null ? null : Number(row.listPriceMinor),
    inventory: row.inventory as View['inventory'], status: row.status as View['status'],
    evidence: row.evidence as View['evidence'],
    verifiedAt: row.verifiedAt?.toISOString() ?? null, validUntil: row.validUntil?.toISOString() ?? null,
  };
}

function discount(row: Quote, mode: Schema['CouponMode']): [View['couponEligibility'], bigint | null] {
  if (mode === 'exclude_coupons' || row.couponMinor === 0n) return ['not_applicable', 0n];
  const eligible = row.eligibility[0]?.eligible;
  if (eligible === false) return ['ineligible', 0n];
  if (eligible === true && row.couponMinor !== null) return ['eligible', row.couponMinor];
  return ['unknown', null];
}

export function compareQuotes(
  rows: Quote[], variantId: string, couponMode: Schema['CouponMode'],
  evidenceMode: Result['evidenceMode'], now: Date,
): Result {
  const validQuotes: Result['validQuotes'] = [];
  const excludedQuotes: Result['excludedQuotes'] = [];
  for (const row of rows) {
    const reasons: Reason[] = [];
    const { listPriceMinor: price, shippingMinor: shipping } = row;
    if (row.variantId !== variantId) reasons.push('variant_mismatch');
    if (row.inventory === 'out_of_stock') reasons.push('out_of_stock');
    if (row.inventory === 'unknown') reasons.push('inventory_unknown');
    if (row.status === 'invalid') reasons.push('invalidated');
    if (row.validUntil && row.validUntil <= now) reasons.push('expired');
    const evidence = evidenceMode === 'acceptance_fixture' ? 'simulated' : 'verified';
    if (row.evidence !== evidence || !row.verifiedAt || row.verifiedAt > now || !row.validUntil) {
      reasons.push('source_unverified');
    }
    const [couponEligibility, reduction] = discount(row, couponMode);
    if (shipping === null) reasons.push('shipping_unverified');
    if (reduction === null) reasons.push('coupon_unverified');
    const payable = price !== null && shipping !== null && reduction !== null ? price - reduction + shipping : null;
    if (price === null || (reduction !== null && reduction > price) ||
        (payable !== null && payable > BigInt(Number.MAX_SAFE_INTEGER))) reasons.push('price_unverified');
    const common = {
      ...snapshot(row), couponCondition: row.couponCondition, couponEligibility, exclusionReasons: reasons,
    };
    if (reasons.length || payable === null) {
      excludedQuotes.push({ ...common, payableMinor: null,
        shippingMinor: shipping === null ? null : Number(shipping),
        discountMinor: reduction === null ? null : Number(reduction) });
    } else {
      validQuotes.push({ ...common, listPriceMinor: Number(price), discountMinor: Number(reduction),
        shippingMinor: Number(shipping), payableMinor: Number(payable) });
    }
  }
  validQuotes.sort((a, b) =>
    a.payableMinor - b.payableMinor || (a.quoteId < b.quoteId ? -1 : a.quoteId > b.quoteId ? 1 : 0));
  const validPlatformCount = new Set(validQuotes.map(q => q.platform)).size;
  return {
    variantId, evidenceMode, evaluatedAt: now.toISOString(), couponMode, validQuotes, excludedQuotes, validPlatformCount,
    mode: validPlatformCount >= 2 ? 'cross_platform' : validPlatformCount === 1 ? 'single_platform' : 'no_valid_quotes',
  };
}
