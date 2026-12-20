import type { PrismaClient } from '@prisma/client';
import type { Tx } from '../db';
import { garmentCategories, validMeasurements, type Schema } from '../http/contract';

const MAX_MINOR = BigInt(Number.MAX_SAFE_INTEGER);
const PLATFORM_RE = /^[a-z][a-z0-9_-]*$/;
const INVENTORIES = new Set(['in_stock', 'out_of_stock', 'unknown']);

export interface CatalogVariantSkeletonInput {
  id: string;
  color: string;
  size: string;
}

export interface CatalogVariantInput extends CatalogVariantSkeletonInput {
  measurements?: Schema['Measurement'][];
}

export interface PoolProjectionProductInput {
  id: string;
  styleCode: string;
  brand?: string | null;
  title: string;
  category: Schema['GarmentCategory'];
  variants: CatalogVariantSkeletonInput[];
}

export interface CatalogProductInput extends Omit<PoolProjectionProductInput, 'variants'> {
  variants: CatalogVariantInput[];
}

export interface VerifiedQuoteInput {
  id: string;
  color: string;
  size: string;
  platform: string;
  shopName: string;
  sourceUrl: string;
  listPrice?: string;
  listPriceMinor?: number | bigint;
  shipping?: string;
  shippingMinor?: number | bigint;
  coupon?: string;
  couponMinor?: number | bigint;
  couponCondition?: string | null;
  inventory: 'in_stock' | 'out_of_stock' | 'unknown';
  verifiedAt: string | Date;
  validUntil: string | Date;
  poolRef?: { platform: string; externalId: string };
  eligibleUserIds?: string[];
  ineligibleUserIds?: string[];
}

export interface VerifiedCatalogItem extends CatalogProductInput {
  quotes: VerifiedQuoteInput[];
}

export interface VerifiedCatalogBundle {
  requirePoolMatch?: boolean;
  items: VerifiedCatalogItem[];
}

export interface PoolProjectionInput {
  product: PoolProjectionProductInput;
  poolKeys?: { platform: string; externalId: string }[];
  brand?: string;
  modelLine?: string;
  keyword?: string;
  limit?: number;
}

export function parseMinorCny(amount: string, currency = 'CNY'): bigint {
  if (currency !== 'CNY') {
    throw new Error(`Unsupported currency "${currency}"; only CNY is supported`);
  }
  if (typeof amount !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(amount)) {
    throw new Error(`Invalid CNY decimal string "${String(amount)}"`);
  }
  const [whole = '0', fraction = ''] = amount.split('.');
  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (minor < 0n || minor > MAX_MINOR) {
    throw new Error(`CNY minor amount out of safe range: ${amount}`);
  }
  return minor;
}

function resolveMinor(decimalValue: string | undefined, minorValue: number | bigint | undefined, field: string): bigint {
  if (decimalValue !== undefined && minorValue !== undefined) {
    const parsed = parseMinorCny(decimalValue);
    const explicit = typeof minorValue === 'bigint' ? minorValue : BigInt(minorValue);
    if (parsed !== explicit) {
      throw new Error(`Mismatched ${field} (${decimalValue}) vs ${field}Minor (${String(minorValue)})`);
    }
    return parsed;
  }
  if (decimalValue !== undefined) return parseMinorCny(decimalValue);
  if (typeof minorValue === 'bigint') {
    if (minorValue < 0n || minorValue > MAX_MINOR) throw new Error(`Invalid ${field}Minor`);
    return minorValue;
  }
  if (typeof minorValue === 'number' && Number.isSafeInteger(minorValue) && minorValue >= 0) {
    return BigInt(minorValue);
  }
  throw new Error(`Missing or invalid ${field} / ${field}Minor`);
}

function parseTimestamp(value: string | Date, field: string): Date {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid timestamp for ${field}: ${String(value)}`);
  return date;
}

function validateProductInput(product: PoolProjectionProductInput, validateVariantMeasurements = false) {
  if (!product.id.trim() || !product.styleCode.trim() || !product.title.trim()) {
    throw new Error('CatalogProduct requires non-empty id, styleCode, and title');
  }
  if (!garmentCategories.has(product.category)) {
    throw new Error(`Unsupported garment category: ${product.category}`);
  }
  if (!Array.isArray(product.variants) || product.variants.length === 0) {
    throw new Error(`CatalogProduct ${product.styleCode} requires at least one variant`);
  }
  const seenKeys = new Set<string>();
  for (const v of product.variants as CatalogVariantInput[]) {
    if (!v.id.trim() || !v.color.trim() || !v.size.trim()) {
      throw new Error(`Variant on ${product.styleCode} requires non-empty id, color, and size`);
    }
    const key = `${v.color}\u0000${v.size}`;
    if (seenKeys.has(key)) {
      throw new Error(`Duplicate variant (${v.color}, ${v.size}) on ${product.styleCode}`);
    }
    seenKeys.add(key);
    if (validateVariantMeasurements && v.measurements !== undefined && !validMeasurements(v.measurements)) {
      throw new Error(`Invalid measurements on variant (${v.color}, ${v.size}) of ${product.styleCode}`);
    }
  }
}

// Unverified pool projection may only register missing product/variant skeletons with empty measurements.
// It never overwrites existing CatalogProduct metadata or existing ProductVariant measurements.
async function ensurePoolProductSkeleton(
  tx: Tx,
  product: PoolProjectionProductInput,
): Promise<Map<string, string>> {
  validateProductInput(product, false);
  await tx.catalogProduct.upsert({
    where: { id: product.id },
    create: {
      id: product.id,
      styleCode: product.styleCode,
      brand: product.brand ?? null,
      title: product.title,
      category: product.category,
    },
    update: {},
  });

  const variantMap = new Map<string, string>();
  for (const variant of product.variants) {
    const saved = await tx.productVariant.upsert({
      where: { productId_color_size: { productId: product.id, color: variant.color, size: variant.size } },
      create: {
        id: variant.id,
        productId: product.id,
        color: variant.color,
        size: variant.size,
        measurements: [],
      },
      update: {},
    });
    variantMap.set(`${variant.color}\u0000${variant.size}`, saved.id);
  }
  return variantMap;
}

async function upsertCatalogProductAndVariants(
  tx: Tx,
  product: CatalogProductInput,
): Promise<Map<string, string>> {
  validateProductInput(product, true);
  await tx.catalogProduct.upsert({
    where: { id: product.id },
    create: {
      id: product.id,
      styleCode: product.styleCode,
      brand: product.brand ?? null,
      title: product.title,
      category: product.category,
    },
    update: {
      styleCode: product.styleCode,
      brand: product.brand ?? null,
      title: product.title,
      category: product.category,
    },
  });

  const variantMap = new Map<string, string>();
  for (const variant of product.variants) {
    const hasMeasurements = variant.measurements !== undefined;
    const measurements = hasMeasurements ? JSON.parse(JSON.stringify(variant.measurements)) : undefined;
    const saved = await tx.productVariant.upsert({
      where: { productId_color_size: { productId: product.id, color: variant.color, size: variant.size } },
      create: {
        id: variant.id,
        productId: product.id,
        color: variant.color,
        size: variant.size,
        measurements: measurements ?? [],
      },
      update: hasMeasurements ? { measurements } : {},
    });
    variantMap.set(`${variant.color}\u0000${variant.size}`, saved.id);
  }
  return variantMap;
}

export async function projectPoolCandidatesToCatalog(db: PrismaClient, input: PoolProjectionInput) {
  const limit = Math.min(Math.max(input.limit ?? 200, 1), 500);
  if (!input.poolKeys?.length && !input.brand && !input.modelLine && !input.keyword) {
    throw new Error('Pool projection requires poolKeys, brand, modelLine, or keyword filter');
  }

  return db.$transaction(async tx => {
    const variantMap = await ensurePoolProductSkeleton(tx, input.product);
    const rows = input.poolKeys?.length
      ? await tx.product.findMany({
          where: {
            OR: input.poolKeys.map(k => ({ platform: k.platform, externalId: k.externalId })),
          },
          orderBy: [{ platform: 'asc' }, { externalId: 'asc' }],
          take: limit,
        })
      : await tx.product.findMany({
          where: {
            ...(input.brand ? { brand: input.brand } : {}),
            ...(input.modelLine ? { modelLine: input.modelLine } : {}),
            ...(input.keyword ? { title: { contains: input.keyword, mode: 'insensitive' } } : {}),
          },
          orderBy: [{ platform: 'asc' }, { id: 'asc' }],
          take: limit,
        });

    let projected = 0;
    let skippedVerified = 0;
    for (const row of rows) {
      const suffix = row.externalId ? `${row.platform}-${row.externalId}` : row.id;
      const quoteId = `pool-${input.product.id}-${suffix}`;
      let listPriceMinor: bigint | null = null;
      try {
        listPriceMinor = parseMinorCny(row.priceAmount, row.currency);
      } catch {
        listPriceMinor = null;
      }
      const inventory = INVENTORIES.has(row.stockStatus) ? row.stockStatus : 'unknown';
      const platform = PLATFORM_RE.test(row.platform) ? row.platform : 'other';
      const historicalData = {
        platform,
        shopName: row.shopName ?? '',
        sourceUrl: row.productUrl,
        listPriceMinor,
        inventory,
      };
      // Guard at write time so a concurrent verified import cannot be overwritten by a stale historical projection.
      const inserted = await tx.priceQuote.createMany({
        data: [{
          id: quoteId,
          productId: input.product.id,
          variantId: null,
          ...historicalData,
          shippingMinor: null,
          couponMinor: null,
          couponCondition: null,
          status: 'active',
          evidence: 'historical',
          verifiedAt: null,
          validUntil: null,
        }],
        skipDuplicates: true,
      });
      if (!inserted.count) {
        const updated = await tx.priceQuote.updateMany({
          where: { id: quoteId, evidence: 'historical' },
          data: historicalData,
        });
        if (!updated.count) {
          skippedVerified += 1;
          continue;
        }
      }
      projected += 1;
    }

    return {
      productId: input.product.id,
      styleCode: input.product.styleCode,
      variantsCount: variantMap.size,
      matchedPoolRows: rows.length,
      projectedHistoricalQuotes: projected,
      skippedVerifiedQuotes: skippedVerified,
    };
  });
}

async function poolSource(tx: Tx, quote: VerifiedQuoteInput, required: boolean) {
  const ref = quote.poolRef;
  if (!ref) {
    if (required) throw new Error(`Quote ${quote.id} requires poolRef`);
    return null;
  }
  if (ref.platform !== quote.platform) {
    throw new Error(`Pool platform does not match quote ${quote.id}`);
  }
  if (typeof ref.externalId !== 'string' || !ref.externalId.trim()) {
    throw new Error(`Quote ${quote.id} requires a non-empty poolRef.externalId`);
  }
  const row = await tx.product.findUnique({
    where: { platform_externalId: { platform: quote.platform, externalId: ref.externalId } },
    select: { id: true },
  });
  if (required && !row) {
    throw new Error(`Pool product (${ref.platform}, ${ref.externalId}) not found for quote ${quote.id}`);
  }
  return row;
}

// Both lists form a complete snapshot for this quote. Omitted users are unknown.
function couponSnapshot(quote: VerifiedQuoteInput, validUntil: Date) {
  const { eligibleUserIds = [], ineligibleUserIds = [] } = quote;
  if (!Array.isArray(eligibleUserIds) || !Array.isArray(ineligibleUserIds)) {
    throw new Error(`Invalid coupon eligibility lists on quote ${quote.id}`);
  }
  const eligible = new Set(eligibleUserIds);
  const ineligible = new Set(ineligibleUserIds);
  if ([...eligible].some(id => ineligible.has(id))) {
    throw new Error(`Conflicting coupon eligibility on quote ${quote.id}`);
  }
  return [
    ...[...eligible].map(userId => ({ quoteId: quote.id, userId, eligible: true, validUntil })),
    ...[...ineligible].map(userId => ({ quoteId: quote.id, userId, eligible: false, validUntil })),
  ];
}

export async function syncVerifiedCatalogBundle(db: PrismaClient, bundle: VerifiedCatalogBundle) {
  if (bundle.requirePoolMatch !== undefined && typeof bundle.requirePoolMatch !== 'boolean') {
    throw new Error('requirePoolMatch must be a boolean');
  }
  if (!Array.isArray(bundle.items) || bundle.items.length === 0) {
    throw new Error('VerifiedCatalogBundle requires at least one item');
  }

  return db.$transaction(async tx => {
    let productsSynced = 0;
    let variantsSynced = 0;
    let quotesSynced = 0;
    let skippedInvalidQuotes = 0;
    let poolRowsMarkedVerified = 0;

    for (const item of bundle.items) {
      const variantMap = await upsertCatalogProductAndVariants(tx, item);
      productsSynced += 1;
      variantsSynced += variantMap.size;

      for (const quote of item.quotes) {
        if (!quote.id.trim() || !quote.shopName.trim() || !quote.sourceUrl.trim()) {
          throw new Error(`Quote on ${item.styleCode} requires non-empty id, shopName, and sourceUrl`);
        }
        if (!PLATFORM_RE.test(quote.platform)) {
          throw new Error(`Invalid platform slug "${quote.platform}" on quote ${quote.id}`);
        }
        if (!INVENTORIES.has(quote.inventory)) {
          throw new Error(`Invalid inventory "${quote.inventory}" on quote ${quote.id}`);
        }
        const variantId = variantMap.get(`${quote.color}\u0000${quote.size}`);
        if (!variantId) {
          throw new Error(`Quote ${quote.id} references unknown variant (${quote.color}, ${quote.size}) on ${item.styleCode}`);
        }
        const listPriceMinor = resolveMinor(quote.listPrice, quote.listPriceMinor, 'listPrice');
        const shippingMinor = resolveMinor(quote.shipping, quote.shippingMinor, 'shipping');
        const couponMinor = quote.coupon === undefined && quote.couponMinor === undefined
          ? 0n
          : resolveMinor(quote.coupon, quote.couponMinor, 'coupon');
        if (couponMinor > listPriceMinor) {
          throw new Error(`Coupon exceeds list price on quote ${quote.id}`);
        }
        const verifiedAt = parseTimestamp(quote.verifiedAt, 'verifiedAt');
        const validUntil = parseTimestamp(quote.validUntil, 'validUntil');
        if (validUntil <= verifiedAt) {
          throw new Error(`Quote ${quote.id} validUntil must be strictly after verifiedAt`);
        }

        const pool = await poolSource(tx, quote, bundle.requirePoolMatch === true);
        const eligibility = couponSnapshot(quote, validUntil);
        const data = {
          productId: item.id, variantId, platform: quote.platform, shopName: quote.shopName,
          sourceUrl: quote.sourceUrl, listPriceMinor, shippingMinor, couponMinor,
          couponCondition: quote.couponCondition ?? null, inventory: quote.inventory,
          evidence: 'verified', verifiedAt, validUntil,
        };

        // Filter at write time so a concurrent invalidation cannot be undone by a replay.
        // The successful insert/update also serializes replacement of this quote's eligibility.
        const inserted = await tx.priceQuote.createMany({
          data: [{ id: quote.id, ...data }], skipDuplicates: true,
        });
        if (!inserted.count) {
          const updated = await tx.priceQuote.updateMany({ where: { id: quote.id, status: 'active' }, data });
          if (!updated.count) {
            skippedInvalidQuotes += 1;
            continue;
          }
        }
        quotesSynced += 1;
        await tx.couponEligibility.deleteMany({ where: { quoteId: quote.id } });
        if (eligibility.length) await tx.couponEligibility.createMany({ data: eligibility });
        if (pool) {
          await tx.product.update({
            where: { id: pool.id },
            data: { tagStatus: 'verified', brand: item.brand ?? undefined, category: item.category, modelLine: item.styleCode },
          });
          poolRowsMarkedVerified += 1;
        }
      }
    }

    return { productsSynced, variantsSynced, quotesSynced, skippedInvalidQuotes, poolRowsMarkedVerified };
  });
}

export const DW101_FIXTURE_IDS = {
  productId: 'cat-dw-101',
  styleCode: 'DW-101',
  variants: {
    blackM: 'dw101-black-m',
    blackL: 'dw101-black-l',
    greyM: 'dw101-grey-m',
  },
} as const;

export async function seedDw101AcceptanceFixture(
  db: PrismaClient,
  options: { eligibleUserIds?: string[]; now?: Date } = {},
) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('DW-101 simulated acceptance fixture is disabled in production.');
  }
  const now = options.now ?? new Date();
  const verifiedAt = new Date(now.getTime() - 10 * 60_000);
  const validUntil = new Date(now.getTime() + 24 * 3600_000);
  const expiredUntil = new Date(now.getTime() - 3600_000);

  const mMeasurements: Schema['Measurement'][] = [
    { dimension: 'chest', basis: 'garment', form: 'circumference', unit: 'cm', value: 108 },
    { dimension: 'shoulder', basis: 'garment', form: 'length', unit: 'cm', value: 45 },
    { dimension: 'body_length', basis: 'garment', form: 'length', unit: 'cm', value: 64 },
    { dimension: 'sleeve_length', basis: 'garment', form: 'length', unit: 'cm', value: 60 },
  ];
  const lMeasurements: Schema['Measurement'][] = [
    { dimension: 'chest', basis: 'garment', form: 'circumference', unit: 'cm', value: 112 },
    { dimension: 'shoulder', basis: 'garment', form: 'length', unit: 'cm', value: 46.5 },
    { dimension: 'body_length', basis: 'garment', form: 'length', unit: 'cm', value: 66 },
    { dimension: 'sleeve_length', basis: 'garment', form: 'length', unit: 'cm', value: 61.5 },
  ];

  return db.$transaction(async tx => {
    const variantMap = await upsertCatalogProductAndVariants(tx, {
      id: DW101_FIXTURE_IDS.productId,
      styleCode: DW101_FIXTURE_IDS.styleCode,
      brand: '课程样本',
      title: '通勤短夹克',
      category: 'outerwear',
      variants: [
        { id: DW101_FIXTURE_IDS.variants.blackM, color: '黑色', size: 'M', measurements: mMeasurements },
        { id: DW101_FIXTURE_IDS.variants.blackL, color: '黑色', size: 'L', measurements: lMeasurements },
        { id: DW101_FIXTURE_IDS.variants.greyM, color: '灰色', size: 'M', measurements: mMeasurements },
      ],
    });

    const blackM = variantMap.get('黑色\u0000M')!;
    const blackL = variantMap.get('黑色\u0000L')!;
    const greyM = variantMap.get('灰色\u0000M')!;

    const quotes = [
      {
        id: 'dw101-a1', variantId: blackM, platform: 'platform_a', shopName: '松林服饰',
        sourceUrl: 'https://example.com/dw101/a1', listPriceMinor: 15900n, couponMinor: 0n,
        couponCondition: null, shippingMinor: 800n, inventory: 'in_stock', validUntil,
      },
      {
        id: 'dw101-b1', variantId: blackM, platform: 'platform_b', shopName: '原色旗舰店',
        sourceUrl: 'https://example.com/dw101/b1', listPriceMinor: 16900n, couponMinor: 1000n,
        couponCondition: '专享券', shippingMinor: 0n, inventory: 'in_stock', validUntil,
      },
      {
        id: 'dw101-a2', variantId: blackM, platform: 'platform_a', shopName: '旧活动',
        sourceUrl: 'https://example.com/dw101/a2', listPriceMinor: 12900n, couponMinor: 0n,
        couponCondition: null, shippingMinor: 0n, inventory: 'in_stock', validUntil: expiredUntil,
      },
      {
        id: 'dw101-b2', variantId: blackM, platform: 'platform_b', shopName: '北岸衣社',
        sourceUrl: 'https://example.com/dw101/b2', listPriceMinor: 15000n, couponMinor: 500n,
        couponCondition: '店铺券待核实', shippingMinor: null, inventory: 'in_stock', validUntil,
      },
      {
        id: 'dw101-a3', variantId: blackL, platform: 'platform_a', shopName: '松林服饰',
        sourceUrl: 'https://example.com/dw101/a3', listPriceMinor: 15900n, couponMinor: 1000n,
        couponCondition: '专享券', shippingMinor: 0n, inventory: 'in_stock', validUntil,
      },
      {
        id: 'dw101-a4', variantId: blackL, platform: 'platform_a', shopName: '拾光女装',
        sourceUrl: 'https://example.com/dw101/a4', listPriceMinor: 15500n, couponMinor: 0n,
        couponCondition: null, shippingMinor: 0n, inventory: 'in_stock', validUntil,
      },
      {
        id: 'dw101-b3', variantId: greyM, platform: 'platform_b', shopName: '原色旗舰店',
        sourceUrl: 'https://example.com/dw101/b3', listPriceMinor: 13900n, couponMinor: 0n,
        couponCondition: null, shippingMinor: 0n, inventory: 'out_of_stock', validUntil,
      },
    ];

    for (const q of quotes) {
      await tx.priceQuote.upsert({
        where: { id: q.id },
        create: {
          ...q,
          productId: DW101_FIXTURE_IDS.productId,
          status: 'active',
          evidence: 'simulated',
          verifiedAt,
        },
        update: {
          ...q,
          productId: DW101_FIXTURE_IDS.productId,
          status: 'active',
          evidence: 'simulated',
          verifiedAt,
        },
      });
    }

    for (const userId of options.eligibleUserIds ?? []) {
      for (const quoteId of ['dw101-b1', 'dw101-a3']) {
        await tx.couponEligibility.upsert({
          where: { quoteId_userId: { quoteId, userId } },
          create: { quoteId, userId, eligible: true, validUntil },
          update: { eligible: true, validUntil },
        });
      }
    }

    return {
      productId: DW101_FIXTURE_IDS.productId,
      styleCode: DW101_FIXTURE_IDS.styleCode,
      variants: { blackM, blackL, greyM },
    };
  });
}
