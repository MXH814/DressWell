import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { requireLocalStack, testClient } from './http.mjs';
import { insertProduct, quoteFactory } from './pricing.mjs';

requireLocalStack();
delete process.env.PRICE_EVIDENCE_MODE;
const externalBase = process.env.DRESSWELL_TEST_API_BASE_URL?.replace(/\/+$/, '');
const { Db } = await import('../dist/src/db.js');

test('default price evidence rejects historical offers and hides simulated rows', async t => {
  let db;
  let base;
  if (externalBase) {
    db = new Db();
    t.after(() => db.$disconnect());
    base = externalBase;
  } else {
    const { createApp } = await import('../dist/src/app.js');
    const app = await createApp();
    t.after(() => app.close());
    await app.listen(0, '127.0.0.1');
    db = app.get(Db);
    base = await app.getUrl() + '/api/v1';
  }
  const product = await insertProduct(db);
  const make = quoteFactory(product);
  const { items } = JSON.parse(readFileSync(new URL('../../../data/products.sample.json', import.meta.url)));
  // Supply unverified search hits to a disposable comparison. No sample has a
  // verified match to the target specification or a known verification time.
  const history = items.map(row => {
    assert.equal(row.currency, 'CNY');
    const [whole, fraction = ''] = row.price.split('.');
    const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
    return make(row.platform + '-' + row.externalId, {
      variantId: null, platform: row.platform, shopName: row.shopName ?? '', sourceUrl: row.productUrl,
      inventory: row.stockStatus, listPriceMinor: minor, evidence: 'historical',
      shippingMinor: null, couponMinor: null, verifiedAt: null, validUntil: null,
    });
  });
  await db.priceQuote.createMany({ data: [...history, make('simulated')] });
  const { member } = testClient(base);
  const owner = await member();
  const started = performance.now();
  const data = await owner.call('comparePrices', { body: { variantId: product.variantId } });
  console.log('Historical sample', items.length, 'records, loopback HTTP and validation',
    Math.round(performance.now() - started), 'ms');
  assert.equal(data.evidenceMode, 'verified_snapshot');
  assert.equal(data.mode, 'no_valid_quotes');
  assert.equal(data.validPlatformCount, 0);
  assert.equal(data.validQuotes.length, 0);
  assert.equal(data.excludedQuotes.length, items.length);
  for (const q of data.excludedQuotes) {
    assert.equal(q.evidence, 'historical');
    assert.equal(q.payableMinor, null);
    assert.ok(q.exclusionReasons.includes('source_unverified'));
    assert.ok(q.exclusionReasons.includes('variant_mismatch'));
  }
});
