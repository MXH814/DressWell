export const product = {
  styleCode: 'DW-101',
  title: '通勤短夹克',
  variants: [
    { variantId: 'black-m', color: '黑色', size: 'M' },
    { variantId: 'black-l', color: '黑色', size: 'L' },
    { variantId: 'grey-m', color: '灰色', size: 'M' },
  ],
};

export type Offer = {
  quoteId: string;
  variantId: string;
  platform: string;
  shopName: string;
  listPriceMinor: number;
  discountMinor: number | null;
  shippingMinor: number | null;
  verifiedAt: string;
  expired?: boolean;
  soldOut?: boolean;
};

const verifiedAt = '2026-12-09T02:00:00Z';
const samples: Offer[] = [
  { quoteId: 'a1', variantId: 'black-m', platform: 'A', shopName: '松林服饰', listPriceMinor: 15900,
    discountMinor: 0, shippingMinor: 800, verifiedAt },
  { quoteId: 'b1', variantId: 'black-m', platform: 'B', shopName: '原色旗舰店', listPriceMinor: 16900,
    discountMinor: 1000, shippingMinor: 0, verifiedAt },
  { quoteId: 'a2', variantId: 'black-m', platform: 'A', shopName: '旧活动', listPriceMinor: 12900,
    discountMinor: 0, shippingMinor: 0, expired: true, verifiedAt },
  { quoteId: 'b2', variantId: 'black-m', platform: 'B', shopName: '北岸衣社', listPriceMinor: 15000,
    discountMinor: null, shippingMinor: null, verifiedAt },
  { quoteId: 'a3', variantId: 'black-l', platform: 'A', shopName: '松林服饰', listPriceMinor: 15900,
    discountMinor: 1000, shippingMinor: 0, verifiedAt },
  { quoteId: 'a4', variantId: 'black-l', platform: 'A', shopName: '拾光女装', listPriceMinor: 15500,
    discountMinor: 0, shippingMinor: 0, verifiedAt },
  { quoteId: 'b3', variantId: 'grey-m', platform: 'B', shopName: '原色旗舰店', listPriceMinor: 13900,
    discountMinor: 0, shippingMinor: 0, soldOut: true, verifiedAt },
];

// Local acceptance fixture. Live comparisons use the API's evaluated quotes.
export function compareSamples(variantId: string, useCoupons: boolean, offers = samples) {
  const valid: (Offer & { payableMinor: number })[] = [];
  const excluded: (Offer & { reasons: string[] })[] = [];
  for (const offer of offers) {
    const reasons = [];
    if (offer.variantId !== variantId) reasons.push('规格不符');
    if (offer.expired) reasons.push('已失效');
    if (offer.soldOut) reasons.push('缺货');
    const discountMinor = useCoupons ? offer.discountMinor : 0;
    if (discountMinor === null) reasons.push('用券资格待核实');
    if (offer.shippingMinor === null) reasons.push('运费待核实');
    if (reasons.length || discountMinor === null || offer.shippingMinor === null) {
      excluded.push({ ...offer, discountMinor, reasons });
      continue;
    }
    const payableMinor = offer.listPriceMinor - discountMinor + offer.shippingMinor;
    valid.push({ ...offer, discountMinor, payableMinor });
  }
  valid.sort((a, b) => a.payableMinor - b.payableMinor || a.quoteId.localeCompare(b.quoteId));
  return { valid, excluded, platformCount: new Set(valid.map(offer => offer.platform)).size };
}
