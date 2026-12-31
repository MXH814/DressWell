import { request } from './previewApi';
import type { product } from './prices';

export type Summary = { productId: string; title: string; brand: string | null; styleCode: string };
export type CatalogPage = { items: Summary[]; total: number };
export type Product = typeof product & { productId?: string };
type Variant = Product['variants'][number];

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export async function findProducts(token: string, styleCode: string, offset: number): Promise<CatalogPage> {
  const query = new URLSearchParams({ styleCode, match: 'keywords', offset: String(offset), limit: '20' });
  const page = await request('catalog/products?' + query, undefined, token, 'GET');
  if (page.styleCode !== styleCode || page.offset !== offset || !Number.isSafeInteger(page.total) ||
      !Array.isArray(page.items) || page.total < offset + page.items.length ||
      (!page.items.length && offset < page.total) || !page.items.every((item: Summary) =>
        text(item?.productId) && text(item.styleCode) && text(item.title) &&
        (item.brand === null || typeof item.brand === 'string'))) {
    throw new Error('商品列表有误，请重新查询。');
  }
  return page;
}

export async function getProduct(token: string, item: Summary): Promise<Product> {
  const data = await request('catalog/products/' + encodeURIComponent(item.productId), undefined, token, 'GET');
  if (data.productId !== item.productId || data.styleCode !== item.styleCode || !text(data.title) ||
      !Array.isArray(data.variants) || !data.variants.every((v: Variant) => text(v?.variantId) && text(v.color) && text(v.size))) {
    throw new Error('商品规格有误，请重新查询。');
  }
  return data;
}

const reasons = {
  variant_mismatch: '规格不符', out_of_stock: '缺货', inventory_unknown: '库存待核实',
  expired: '已失效', invalidated: '已失效', coupon_unverified: '用券资格待核实',
  shipping_unverified: '运费待核实', price_unverified: '标价待核实', source_unverified: '来源待核实',
};

export type Quote = {
  quoteId: string;
  variantId: string | null;
  platform: string;
  shopName: string;
  sourceUrl?: string;
  verifiedAt: string | null;
  listPriceMinor: number | null;
  discountMinor: number | null;
  shippingMinor: number | null;
};
export type Prices = {
  valid: (Quote & { payableMinor: number })[];
  excluded: (Quote & { reasons: string[] })[];
  platformCount: number;
  simulated?: boolean;
};

type ResponseQuote = Quote & {
  sourceUrl: string;
  currency: string;
  evidence: string;
  payableMinor: number | null;
  exclusionReasons: (keyof typeof reasons)[];
};

function amount(value: number | null): value is number {
  return value !== null && Number.isSafeInteger(value) && value >= 0;
}

function validSource(row: ResponseQuote) {
  return text(row?.quoteId) && text(row.platform) && typeof row.shopName === 'string' && row.currency === 'CNY' &&
    text(row.sourceUrl) && /^https?:\/\//.test(row.sourceUrl) && URL.canParse(row.sourceUrl) &&
    (row.verifiedAt === null || (text(row.verifiedAt) && Number.isFinite(Date.parse(row.verifiedAt)))) &&
    Array.isArray(row.exclusionReasons);
}

export async function getPrices(token: string, variantId: string, coupons: boolean): Promise<Prices> {
  const couponMode = coupons ? 'eligible_only' : 'exclude_coupons';
  const data = await request('price-comparisons', { variantId, couponMode }, token);
  const { validQuotes, excludedQuotes, evidenceMode } = data;
  const simulated = evidenceMode === 'acceptance_fixture';
  const invalid = new Error('报价与当前规格或核价条件不符，请刷新报价。');
  if (data.variantId !== variantId || data.couponMode !== couponMode ||
      (!simulated && evidenceMode !== 'verified_snapshot') || !Array.isArray(validQuotes) || !Array.isArray(excludedQuotes)) {
    throw invalid;
  }
  const valid = validQuotes.map((row: ResponseQuote, index) => {
    if (!validSource(row) || row.variantId !== variantId || row.exclusionReasons.length || !row.verifiedAt ||
        row.evidence !== (simulated ? 'simulated' : 'verified') || !amount(row.listPriceMinor) ||
        !amount(row.discountMinor) || !amount(row.shippingMinor) || !amount(row.payableMinor) ||
        (index > 0 && validQuotes[index - 1].payableMinor > row.payableMinor)) throw invalid;
    return { ...row, payableMinor: row.payableMinor };
  });
  const excluded = excludedQuotes.map((row: ResponseQuote) => {
    if (!validSource(row) || !row.exclusionReasons.length || row.payableMinor !== null ||
        ![row.listPriceMinor, row.discountMinor, row.shippingMinor].every(value => value === null || amount(value))) {
      throw invalid;
    }
    const labels = row.exclusionReasons.map(reason => Object.hasOwn(reasons, reason) ? reasons[reason] : '待核实');
    return { ...row, reasons: [...new Set(labels)] };
  });
  const platformCount = new Set(valid.map(row => row.platform)).size;
  const mode = platformCount > 1 ? 'cross_platform' : platformCount === 1 ? 'single_platform' : 'no_valid_quotes';
  if (platformCount !== data.validPlatformCount || mode !== data.mode) throw invalid;
  return { valid, excluded, platformCount, simulated };
}
