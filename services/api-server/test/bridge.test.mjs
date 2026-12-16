import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { requireLocalStack, testClient } from './http.mjs';

requireLocalStack();
delete process.env.PRICE_EVIDENCE_MODE;

const { createApp } = await import('../dist/src/app.js');
const { Db } = await import('../dist/src/db.js');
const {
  parseMinorCny,
  projectPoolCandidatesToCatalog,
  seedDw101AcceptanceFixture,
  syncVerifiedCatalogBundle,
} = await import('../dist/src/catalog/bridge.js');

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(err => (err ? reject(err) : resolve(port)));
    });
  });
}

test('parseMinorCny converts CNY decimal strings to exact minor units without float drift', () => {
  assert.equal(parseMinorCny('0'), 0n);
  assert.equal(parseMinorCny('0.01'), 1n);
  assert.equal(parseMinorCny('19.9'), 1990n);
  assert.equal(parseMinorCny('159.00'), 15900n);
  assert.equal(parseMinorCny('1299.95', 'CNY'), 129995n);
  for (const bad of ['', '-1', '12.345', '12.', '.50', 'NaN', ' 10.00']) {
    assert.throws(() => parseMinorCny(bad));
  }
  assert.throws(() => parseMinorCny('10.00', 'USD'));
});

test('catalog bridge separates unverified Product pool rows from verified specification quotes', async t => {
  const app = await createApp();
  t.after(() => app.close());
  await app.listen(0, '127.0.0.1');
  const db = app.get(Db);
  const baseUrl = await app.getUrl() + '/api/v1';
  const { member } = testClient(baseUrl);
  const buyer = await member();

  const { items } = JSON.parse(readFileSync(new URL('../../../data/products.sample.json', import.meta.url), 'utf8'));
  const byPlatform = new Map();
  for (const item of items) {
    if (!byPlatform.has(item.platform)) byPlatform.set(item.platform, item);
  }
  const sampleRows = ['tmall', 'vipshop', 'taobao', 'suning', 'xianyu'].map(p => byPlatform.get(p));
  const runSuffix = randomUUID().slice(0, 8);
  const seededPoolKeys = [];

  for (const row of sampleRows) {
    const externalId = `${row.externalId}-${runSuffix}`;
    seededPoolKeys.push({ platform: row.platform, externalId });
    await db.product.create({
      data: {
        id: `prd_${randomUUID()}`,
        platform: row.platform,
        externalId,
        title: row.title,
        priceAmount: row.price,
        priceValue: Number(row.price),
        currency: row.currency,
        stockStatus: row.stockStatus,
        shopName: row.shopName ?? '',
        shopType: row.shopType ?? null,
        productUrl: row.productUrl,
        sourceImageUrl: row.imageUrl ?? null,
        brand: row.brandHint ?? null,
        tagStatus: 'pending',
        rawPayload: row.rawPayload ?? {},
      },
    });
  }

  const productId = `cat-bridge-${runSuffix}`;
  const styleCode = `DW-POOL-${runSuffix}`;
  const blackMId = `var-bm-${runSuffix}`;
  const greyMId = `var-gm-${runSuffix}`;
  const catalogDef = {
    id: productId,
    styleCode,
    brand: 'DressWell 核验样本',
    title: '轻便通勤夹克',
    category: 'outerwear',
    variants: [
      {
        id: blackMId,
        color: '深绿',
        size: 'M',
        measurements: [
          { dimension: 'chest', basis: 'garment', form: 'circumference', unit: 'cm', value: 110 },
          { dimension: 'shoulder', basis: 'garment', form: 'length', unit: 'cm', value: 46 },
        ],
      },
      { id: greyMId, color: '浅卡其', size: 'M' },
    ],
  };

  // 1. Project all 5 raw pool snapshots as historical candidates; none may become valid quotes.
  const projected = await projectPoolCandidatesToCatalog(db, {
    product: catalogDef,
    poolKeys: seededPoolKeys,
  });
  assert.equal(projected.matchedPoolRows, 5);
  assert.equal(projected.projectedHistoricalQuotes, 5);

  const beforeVerify = await buyer.call('comparePrices', { body: { variantId: blackMId } });
  assert.equal(beforeVerify.evidenceMode, 'verified_snapshot');
  assert.equal(beforeVerify.mode, 'no_valid_quotes');
  assert.equal(beforeVerify.validQuotes.length, 0);
  assert.equal(beforeVerify.excludedQuotes.length, 5);
  for (const excluded of beforeVerify.excludedQuotes) {
    assert.equal(excluded.evidence, 'historical');
    assert.ok(excluded.exclusionReasons.includes('source_unverified'));
    assert.ok(excluded.exclusionReasons.includes('variant_mismatch'));
  }

  // 2. Sync two human-verified cross-platform offers (tmall + vipshop) for 深绿 M,
  //    confirming idempotent replay and Product.tagStatus transition to 'verified'.
  const now = Date.now();
  const verifiedAt = new Date(now - 5 * 60_000).toISOString();
  const validUntil = new Date(now + 2 * 3600_000).toISOString();
  const bundle = {
    requirePoolMatch: true,
    items: [
      {
        ...catalogDef,
        quotes: [
          {
            id: `vq-tmall-${runSuffix}`,
            color: '深绿',
            size: 'M',
            platform: 'tmall',
            shopName: sampleRows[0].shopName || '天猫核验店',
            sourceUrl: sampleRows[0].productUrl,
            listPrice: '399.00',
            coupon: '30.00',
            couponCondition: '满 300 减 30 会员券',
            shipping: '0.00',
            inventory: 'in_stock',
            verifiedAt,
            validUntil,
            poolRef: seededPoolKeys[0],
            eligibleUserIds: [buyer.userId],
          },
          {
            id: `vq-vipshop-${runSuffix}`,
            color: '深绿',
            size: 'M',
            platform: 'vipshop',
            shopName: sampleRows[1].shopName || '唯品会核验店',
            sourceUrl: sampleRows[1].productUrl,
            listPrice: '379.00',
            coupon: '0.00',
            shipping: '8.00',
            inventory: 'in_stock',
            verifiedAt,
            validUntil,
            poolRef: seededPoolKeys[1],
          },
        ],
      },
    ],
  };

  const firstSync = await syncVerifiedCatalogBundle(db, bundle);
  assert.deepEqual(firstSync, {
    productsSynced: 1,
    variantsSynced: 2,
    quotesSynced: 2,
    poolRowsMarkedVerified: 2,
  });
  const replaySync = await syncVerifiedCatalogBundle(db, bundle);
  assert.equal(replaySync.quotesSynced, 2);

  const verifiedCount = await db.product.count({
    where: {
      OR: seededPoolKeys,
      tagStatus: 'verified',
      modelLine: styleCode,
    },
  });
  assert.equal(verifiedCount, 2);
  const pendingCount = await db.product.count({
    where: {
      OR: seededPoolKeys,
      tagStatus: 'pending',
    },
  });
  assert.equal(pendingCount, 3);

  // 3. Verify HTTP catalog search, size comparison, and cross-platform price comparison.
  const search = await buyer.call('findProductsByStyleCode', { query: { styleCode } });
  assert.equal(search.total, 1);
  assert.equal(search.items[0].productId, productId);

  const jacket = await buyer.call('createWardrobeItem', {
    body: { title: '合身旧夹克', category: 'outerwear', color: '深绿', size: 'M' },
  });
  await buyer.call('putWardrobeMeasurements', {
    path: { itemId: jacket.itemId },
    body: {
      items: [
        { dimension: 'chest', basis: 'garment', form: 'circumference', unit: 'cm', value: 106 },
        { dimension: 'shoulder', basis: 'garment', form: 'length', unit: 'cm', value: 45 },
      ],
    },
  });
  const sizes = await buyer.call('compareSizes', {
    body: { itemId: jacket.itemId, variantId: blackMId },
  });
  assert.deepEqual(
    sizes.dimensions.map(d => [d.dimension, d.status, d.deltaCm]),
    [
      ['chest', 'comparable', 4],
      ['shoulder', 'comparable', 1],
    ],
  );

  const afterVerify = await buyer.call('comparePrices', { body: { variantId: blackMId } });
  assert.equal(afterVerify.evidenceMode, 'verified_snapshot');
  assert.equal(afterVerify.mode, 'cross_platform');
  assert.equal(afterVerify.validPlatformCount, 2);
  assert.deepEqual(
    afterVerify.validQuotes.map(q => [q.platform, q.payableMinor]),
    [
      ['tmall', 36900],
      ['vipshop', 38700],
    ],
  );
  assert.equal(afterVerify.excludedQuotes.length, 5);

  const withoutCoupons = await buyer.call('comparePrices', {
    body: { variantId: blackMId, couponMode: 'exclude_coupons' },
  });
  assert.deepEqual(
    withoutCoupons.validQuotes.map(q => [q.platform, q.payableMinor]),
    [
      ['vipshop', 38700],
      ['tmall', 39900],
    ],
  );
});

test('DW-101 acceptance fixture is isolated to acceptance_fixture mode and matches v0.2 scenarios', async t => {
  const defaultApp = await createApp();
  t.after(() => defaultApp.close());
  await defaultApp.listen(0, '127.0.0.1');
  const db = defaultApp.get(Db);
  const defaultBase = await defaultApp.getUrl() + '/api/v1';
  const { member } = testClient(defaultBase);
  const demoUser = await member();

  const fixture = await seedDw101AcceptanceFixture(db, { eligibleUserIds: [demoUser.userId] });
  assert.equal(fixture.styleCode, 'DW-101');

  // Default verified_snapshot server hides simulated DW-101 quotes completely.
  const hiddenInDefault = await demoUser.call('comparePrices', {
    body: { variantId: fixture.variants.blackM },
  });
  assert.equal(hiddenInDefault.evidenceMode, 'verified_snapshot');
  assert.equal(hiddenInDefault.mode, 'no_valid_quotes');
  assert.equal(hiddenInDefault.validQuotes.length, 0);
  assert.equal(hiddenInDefault.excludedQuotes.length, 0);

  // Isolated acceptance_fixture server exposes the three v0.2 course comparison modes.
  const port = await freePort();
  const child = spawn(process.execPath, [new URL('../dist/src/main.js', import.meta.url).pathname], {
    env: {
      ...process.env,
      PRICE_EVIDENCE_MODE: 'acceptance_fixture',
      API_SERVER_HOST: '127.0.0.1',
      API_SERVER_PORT: String(port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    child.kill();
  });

  const fixtureBase = `http://127.0.0.1:${port}/api/v1`;
  let ready = false;
  for (let i = 0; i < 30; i += 1) {
    try {
      const res = await fetch(`${fixtureBase}/health/ready`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      // Wait for child server listener.
    }
    await new Promise(r => setTimeout(r, 200));
  }
  assert.ok(ready, 'acceptance_fixture API server did not become ready');

  const fixtureClient = testClient(fixtureBase);
  const token = demoUser.token;

  const blackM = await fixtureClient.api('comparePrices', {
    token,
    body: { variantId: fixture.variants.blackM },
  });
  assert.equal(blackM.evidenceMode, 'acceptance_fixture');
  assert.equal(blackM.mode, 'cross_platform');
  assert.equal(blackM.validPlatformCount, 2);
  assert.deepEqual(
    blackM.validQuotes.map(q => [q.quoteId, q.payableMinor]),
    [
      ['dw101-b1', 15900],
      ['dw101-a1', 16700],
    ],
  );

  const blackL = await fixtureClient.api('comparePrices', {
    token,
    body: { variantId: fixture.variants.blackL },
  });
  assert.equal(blackL.mode, 'single_platform');
  assert.equal(blackL.validPlatformCount, 1);
  assert.deepEqual(
    blackL.validQuotes.map(q => [q.quoteId, q.payableMinor]),
    [
      ['dw101-a3', 14900],
      ['dw101-a4', 15500],
    ],
  );

  const greyM = await fixtureClient.api('comparePrices', {
    token,
    body: { variantId: fixture.variants.greyM },
  });
  assert.equal(greyM.mode, 'no_valid_quotes');
  assert.equal(greyM.validPlatformCount, 0);
  assert.ok(greyM.excludedQuotes.find(q => q.quoteId === 'dw101-b3')?.exclusionReasons.includes('out_of_stock'));
});
