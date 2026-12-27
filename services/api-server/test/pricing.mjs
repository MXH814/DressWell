import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const chest = { dimension: 'chest', basis: 'garment', form: 'flat_width', unit: 'cm', value: 57 };
const shoulder = { dimension: 'shoulder', basis: 'garment', form: 'length', unit: 'in', value: 16 };
const waist = { dimension: 'waist', basis: 'garment', form: 'circumference', unit: 'cm', value: 84 };

export async function insertProduct(db) {
  const id = randomUUID();
  const variantId = randomUUID();
  const grey = randomUUID();
  const styleCode = 'DW-' + id;
  const measurements = [
    { ...chest, value: 114, form: 'circumference' },
    { ...shoulder, value: 415, unit: 'mm' },
    { ...waist, basis: 'body' },
  ];
  await db.catalogProduct.create({ data: {
    id, styleCode, brand: '课程样本', title: '通勤上衣', category: 'top',
    variants: { create: [{ id: variantId, color: '黑色', size: 'M', measurements }, { id: grey, color: '灰色', size: 'M' }] },
  } });
  return { id, variantId, grey, styleCode };
}

export async function checkCatalog(owner, other, item, product) {
  const { call } = owner;
  const { styleCode, variantId } = product;
  const found = await call('findProductsByStyleCode', { query: { styleCode, brand: '课程样本' } });
  assert.equal(found.items[0].productId, product.id);
  const partial = await call('findProductsByStyleCode', { query: { styleCode: '课程 ' + styleCode.slice(-12), match: 'keywords' } });
  assert.ok(partial.items.some(row => row.productId === product.id && row.styleCode === styleCode));
  const none = await call('findProductsByStyleCode', { query: { styleCode: styleCode.slice(0, -3) } });
  assert.equal(none.total, 0);
  assert.equal(none.styleCode, styleCode.slice(0, -3));
  const detail = await call('getProduct', { path: { productId: product.id } });
  assert.equal(detail.variants.find(v => v.variantId === variantId).color, '黑色');
  const path = { itemId: item.itemId };
  const items = [chest, shoulder, waist, { ...shoulder, dimension: 'sleeve_length' }];
  await call('putWardrobeMeasurements', { path, body: { items: [chest, chest] }, error: 'VALIDATION_ERROR' });
  await call('putWardrobeMeasurements', { path, body: { items } });
  assert.deepEqual((await call('getWardrobeMeasurements', { path })).items, items);
  await other.call('compareSizes', { body: { ...path, variantId }, error: 'RESOURCE_NOT_FOUND' });
  const result = await call('compareSizes', { body: { ...path, variantId } });
  assert.deepEqual(result.dimensions.map(row => [row.status, row.deltaCm]), [
    ['comparable', 0], ['comparable', 0.86], ['incomparable', null], ['missing', null],
  ]);
  await call('putWardrobeMeasurements', { path, body: { items: [] } });
  assert.deepEqual((await call('getWardrobeMeasurements', { path })).items, []);
}

export function quoteFactory(product) {
  const now = Date.now();
  return (suffix, overrides) => ({
    id: product.id + '-' + suffix, productId: product.id, variantId: product.variantId,
    platform: 'platform_a', shopName: '模拟店铺 ' + suffix, sourceUrl: 'https://example.com/' + suffix,
    listPriceMinor: 15900, shippingMinor: 800, couponMinor: 0, inventory: 'in_stock', evidence: 'simulated',
    verifiedAt: new Date(now - 60000), validUntil: new Date(now + 3600000), ...overrides,
  });
}

export async function checkPrices({ db, owner, other, member, product, path, outfit }) {
  const quote = quoteFactory(product);
  const { variantId } = product;
  const a = quote('a');
  const b = quote('b', { platform: 'platform_b', listPriceMinor: 16900, couponMinor: 1000,
    couponCondition: '专享券', shippingMinor: 0 });
  const others = Array.from({ length: 98 }, (_, index) => quote(String(index), {
    listPriceMinor: 13900,
    ...[{ variantId: product.grey }, { inventory: 'out_of_stock' }, { validUntil: new Date(Date.now() - 5000) }][index % 3],
  }));
  await db.priceQuote.createMany({ data: [a, b, ...others] });
  const members = [owner, ...await Promise.all(Array.from({ length: 4 }, () => member()))];
  await db.couponEligibility.createMany({ data: members.map(m => ({
    quoteId: b.id, userId: m.userId, eligible: true, validUntil: b.validUntil,
  })) });
  const compare = (m = owner, options) => m.call('comparePrices', { body: { variantId, ...options } });
  const validated = async m => {
    const started = performance.now();
    const result = await compare(m);
    const ms = performance.now() - started;
    assert.equal(result.evidenceMode, 'acceptance_fixture');
    assert.equal(result.mode, 'cross_platform');
    assert.equal(result.validPlatformCount, 2);
    assert.equal(result.excludedQuotes.length, 98);
    assert.equal(result.validQuotes[0].sourceUrl, b.sourceUrl);
    assert.deepEqual(result.validQuotes.map(q => [q.quoteId, q.payableMinor]), [[b.id, 15900], [a.id, 16700]]);
    assert.deepEqual(new Set(result.excludedQuotes.flatMap(q => q.exclusionReasons)),
      new Set(['variant_mismatch', 'out_of_stock', 'expired']));
    return ms;
  };
  await validated(owner);
  const timings = [];
  for (let i = 0; i < 4; i++) timings.push(...await Promise.all(members.map(validated)));
  timings.sort((a, b) => a - b);
  console.log('100 snapshot rows, warm-up then 5 sessions x 4, loopback HTTP p95', Math.round(timings[18]),
    'ms, max', Math.round(timings[19]), 'ms, <=2000 ms', timings.filter(ms => ms <= 2000).length + '/20');
  assert.ok(timings[18] <= 2000);
  const missing = await compare(other);
  assert.equal(missing.mode, 'single_platform');
  assert.deepEqual(missing.excludedQuotes.find(q => q.quoteId === b.id).exclusionReasons, ['coupon_unverified']);
  await db.couponEligibility.create({ data: {
    quoteId: b.id, userId: other.userId, eligible: false, validUntil: b.validUntil,
  } });
  const ineligible = await compare(other);
  assert.equal(ineligible.validQuotes[1].discountMinor, 0);
  assert.equal(ineligible.validQuotes[1].couponEligibility, 'ineligible');
  assert.deepEqual((await compare(owner, { couponMode: 'exclude_coupons' })).validQuotes.map(q => q.payableMinor),
    [16700, 16900]);
  const tied = quote('a2');
  const incomplete = quote('incomplete', { inventory: 'unknown', listPriceMinor: null, shippingMinor: null });
  const fakeHistory = quote('history', { evidence: 'historical' });
  await db.priceQuote.createMany({ data: [tied, incomplete, fakeHistory] });
  const admin = await member();
  const args = { path: { quoteId: b.id } };
  const invalidation = { ...args, body: { status: 'invalid', reason: '店铺链接已失效' }, key: randomUUID() };
  await owner.call('getQuoteForMaintenance', { ...args, error: 'FORBIDDEN' });
  await owner.call('invalidateQuote', { ...invalidation, error: 'FORBIDDEN' });
  await db.user.update({ where: { id: admin.userId }, data: { role: 'quote_maintainer' } });
  assert.equal((await admin.call('getMe')).role, 'quote_maintainer');
  await admin.call('getWardrobeItem', { path, error: 'FORBIDDEN' });
  await admin.call('getOutfit', { path: outfit, error: 'FORBIDDEN' });
  const before = await admin.call('getQuoteForMaintenance', args);
  assert.equal(before.history.length, 0);
  const result = await admin.call('invalidateQuote', invalidation);
  assert.deepEqual((await admin.call('invalidateQuote', invalidation)), result);
  assert.equal(result.history[0].reason, invalidation.body.reason);
  assert.equal(result.quote.status, 'invalid');
  const samePlatform = await compare();
  assert.equal(samePlatform.mode, 'single_platform');
  assert.equal(samePlatform.validPlatformCount, 1);
  assert.deepEqual(samePlatform.validQuotes.map(q => q.quoteId), [a.id, tied.id]);
  assert.ok(!samePlatform.excludedQuotes.some(q => q.quoteId === fakeHistory.id));
  assert.deepEqual(new Set(samePlatform.excludedQuotes.find(q => q.quoteId === incomplete.id).exclusionReasons),
    new Set(['shipping_unverified', 'inventory_unknown', 'price_unverified']));
  for (const row of [a, tied]) {
    await admin.call('invalidateQuote', { path: { quoteId: row.id }, body: invalidation.body });
  }
  assert.equal((await compare()).mode, 'no_valid_quotes');
}
