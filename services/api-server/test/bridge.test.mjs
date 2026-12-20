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
    skippedInvalidQuotes: 0,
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

test('verified imports preserve maintenance decisions, evidence and atomicity', async t => {
  const app = await createApp();
  t.after(() => app.close());
  await app.listen(0, '127.0.0.1');
  const db = app.get(Db);
  const { member } = testClient(await app.getUrl() + '/api/v1');
  const buyer = await member();

  function sample() {
    const id = randomUUID();
    const variant = { id: randomUUID(), color: '黑色', size: 'M' };
    const quote = {
      id: randomUUID(), color: variant.color, size: variant.size, platform: 'tmall',
      shopName: '核验店', sourceUrl: 'https://example.com/offer', inventory: 'in_stock',
      listPrice: '10.00', shipping: '0.00', coupon: '1.00', eligibleUserIds: [buyer.userId],
      verifiedAt: new Date(Date.now() - 60_000), validUntil: new Date(Date.now() + 3600_000),
    };
    const item = { id, styleCode: id, title: '核验款', category: 'dress', variants: [variant], quotes: [quote] };
    const sync = () => syncVerifiedCatalogBundle(db, { items: [item] });
    const compare = () => buyer.call('comparePrices', { body: { variantId: variant.id } });
    return { item, quote, variant, sync, compare };
  }

  await t.test('invalidation is final for this ID, including repeated imports and invalidations', async () => {
    const { quote, sync, compare } = sample();
    const maintainer = await member();
    await db.user.update({ where: { id: maintainer.userId }, data: { role: 'quote_maintainer' } });
    await sync();
    assert.equal((await compare()).mode, 'single_platform');
    const path = { quoteId: quote.id };
    const body = { status: 'invalid', reason: '店铺报价已撤回' };
    const original = await maintainer.call('invalidateQuote', { path, body });
    assert.equal(original.history.length, 1);
    assert.equal((await sync()).skippedInvalidQuotes, 1);
    quote.listPrice = '6.00';
    quote.eligibleUserIds = [];
    assert.equal((await sync()).quotesSynced, 0);
    const after = await compare();
    assert.equal(after.mode, 'no_valid_quotes');
    assert.equal(after.excludedQuotes[0].listPriceMinor, 1000);
    assert.equal(after.excludedQuotes[0].couponEligibility, 'eligible');
    assert.ok(after.excludedQuotes[0].exclusionReasons.includes('invalidated'));
    assert.deepEqual(await maintainer.call('invalidateQuote', { path, body }), original);
    quote.id = randomUUID();
    quote.eligibleUserIds = [buyer.userId];
    await sync();
    assert.deepEqual((await compare()).validQuotes.map(q => q.quoteId), [quote.id]);
  });

  await t.test('eligibility is replaced per quote, including omitted, empty and conflicting lists', async () => {
    const { quote, sync, compare } = sample();
    const other = sample();
    await other.sync();
    await sync();
    assert.equal((await compare()).validQuotes[0].payableMinor, 900);
    quote.coupon = '5.00';
    quote.eligibleUserIds = [];
    await sync();
    const changed = await compare();
    assert.equal(changed.mode, 'no_valid_quotes');
    assert.ok(changed.excludedQuotes[0].exclusionReasons.includes('coupon_unverified'));
    assert.equal((await other.compare()).validQuotes[0].payableMinor, 900);
    quote.ineligibleUserIds = [buyer.userId];
    await sync();
    assert.equal((await compare()).validQuotes[0].payableMinor, 1000);
    quote.eligibleUserIds = [buyer.userId];
    await assert.rejects(sync, /Conflicting coupon eligibility/);
    assert.equal((await compare()).validQuotes[0].payableMinor, 1000);
    delete quote.ineligibleUserIds;
    await sync();
    assert.equal((await compare()).validQuotes[0].payableMinor, 500);
    delete quote.eligibleUserIds;
    await sync();
    assert.equal((await compare()).excludedQuotes[0].couponEligibility, 'unknown');
  });

  await t.test('catalog imports round-trip the OpenAPI garment categories', async () => {
    const { item, sync } = sample();
    const path = { productId: item.id };
    for (const category of ['top', 'bottom', 'outerwear', 'dress', 'shoes', 'accessory', 'other']) {
      item.category = category;
      await sync();
      assert.equal((await buyer.call('getProduct', { path })).category, category);
    }
    item.category = 'one_piece';
    await assert.rejects(sync, /Unsupported garment category/);
    assert.equal((await buyer.call('getProduct', { path })).category, 'other');
  });

  await t.test('a bad second source rolls back the first item, coupon and pool tag', async () => {
    const good = sample();
    const bad = sample();
    const ref = { platform: 'tmall', externalId: randomUUID() };
    const pool = await db.product.create({ data: {
      ...ref, id: randomUUID(), title: '待核验来源', stockStatus: 'in_stock', priceAmount: '10.00',
      productUrl: good.quote.sourceUrl, tagStatus: 'pending',
    } });
    good.quote.poolRef = ref;
    const bundle = { requirePoolMatch: true, items: [good.item, bad.item] };
    await assert.rejects(
      () => syncVerifiedCatalogBundle(db, { ...bundle, requirePoolMatch: 'true' }),
      /requirePoolMatch must be a boolean/,
    );
    for (const [source, message] of [
      [undefined, /requires poolRef/],
      [{ platform: 'tmall' }, /poolRef.externalId/],
      [{ ...ref, externalId: randomUUID() }, /not found/],
      [{ ...ref, platform: 'vipshop' }, /platform does not match/],
    ]) {
      bad.quote.poolRef = source;
      await assert.rejects(() => syncVerifiedCatalogBundle(db, bundle), message);
      assert.equal(await db.catalogProduct.count({ where: { id: { in: [good.item.id, bad.item.id] } } }), 0);
      assert.equal(await db.productVariant.count({ where: { productId: good.item.id } }), 0);
      assert.equal(await db.priceQuote.count({ where: { id: good.quote.id } }), 0);
      assert.equal(await db.couponEligibility.count({ where: { quoteId: good.quote.id } }), 0);
      assert.deepEqual(await db.product.findUnique({ where: { id: pool.id } }), pool);
    }
  });

  await t.test('unverified pool projections preserve verified measurements while explicit verified updates apply', async () => {
    const { item, quote, variant, sync } = sample();
    const ref = { platform: 'tmall', externalId: randomUUID() };
    await db.product.create({
      data: {
        ...ref,
        id: randomUUID(),
        title: '历史池夹克',
        stockStatus: 'in_stock',
        priceAmount: '169.00',
        productUrl: quote.sourceUrl,
        tagStatus: 'pending',
      },
    });
    // Seed a matching verified quote ID matching pool-${productId}-${platform}-${externalId}
    // so --project-pool also hits skippedVerifiedQuotes = 1 as in the review scenario.
    quote.id = `pool-${item.id}-${ref.platform}-${ref.externalId}`;
    variant.measurements = [
      { dimension: 'chest', basis: 'garment', form: 'circumference', unit: 'cm', value: 108 },
    ];
    await sync();

    const oldShirt = await buyer.call('createWardrobeItem', {
      body: { title: '参照旧上衣', category: 'top', color: '黑色', size: 'M' },
    });
    await buyer.call('putWardrobeMeasurements', {
      path: { itemId: oldShirt.itemId },
      body: {
        items: [{ dimension: 'chest', basis: 'garment', form: 'circumference', unit: 'cm', value: 106 }],
      },
    });

    const compareSizes = (variantId = variant.id) =>
      buyer.call('compareSizes', { body: { itemId: oldShirt.itemId, variantId } });

    const initial = await compareSizes();
    assert.deepEqual(
      initial.dimensions.map(d => [d.dimension, d.status, d.deltaCm]),
      [['chest', 'comparable', 2]],
    );

    // 1. Historical pool projection omitting measurements must NOT erase verified 108 cm.
    const projOmitted = await projectPoolCandidatesToCatalog(db, {
      product: {
        id: item.id,
        styleCode: item.styleCode,
        title: item.title,
        category: item.category,
        variants: [{ id: variant.id, color: variant.color, size: variant.size }],
      },
      poolKeys: [ref],
    });
    assert.equal(projOmitted.skippedVerifiedQuotes, 1);
    assert.deepEqual(await compareSizes(), initial);

    // 2. Historical pool projection supplying different measurements (or altered title) must NOT overwrite verified data,
    //    nor inject unverified measurements onto a brand-new skeleton variant.
    const unverifiedVariantId = randomUUID();
    await projectPoolCandidatesToCatalog(db, {
      product: {
        id: item.id,
        styleCode: item.styleCode,
        title: '未核实标题不应覆盖已核实款',
        category: item.category,
        variants: [
          {
            id: variant.id,
            color: variant.color,
            size: variant.size,
            measurements: [{ dimension: 'chest', basis: 'garment', form: 'circumference', unit: 'cm', value: 120 }],
          },
          {
            id: unverifiedVariantId,
            color: '白色',
            size: 'L',
            measurements: [{ dimension: 'chest', basis: 'garment', form: 'circumference', unit: 'cm', value: 130 }],
          },
        ],
      },
      poolKeys: [ref],
    });
    assert.equal((await buyer.call('getProduct', { path: { productId: item.id } })).title, '核验款');
    assert.deepEqual(await compareSizes(), initial);
    const unverifiedCompare = await compareSizes(unverifiedVariantId);
    assert.deepEqual(
      unverifiedCompare.dimensions.map(d => [d.dimension, d.status, d.deltaCm]),
      [['chest', 'missing', null]],
    );

    // 3. Explicit verified measurement update (112 cm) MUST take effect; omitted measurements in later verified quote sync preserves 112 cm.
    variant.measurements = [
      { dimension: 'chest', basis: 'garment', form: 'circumference', unit: 'cm', value: 112 },
    ];
    await sync();
    const updated = await compareSizes();
    assert.deepEqual(
      updated.dimensions.map(d => [d.dimension, d.status, d.deltaCm]),
      [['chest', 'comparable', 6]],
    );

    delete variant.measurements;
    quote.listPrice = '12.00';
    await sync();
    assert.deepEqual(await compareSizes(), updated);

    variant.measurements = [{ dimension: 'chest', basis: 'garment', form: 'circumference', unit: 'cm', value: 0 }];
    await assert.rejects(sync, /Invalid measurements/);
    assert.deepEqual(await compareSizes(), updated);

    variant.measurements = [];
    await sync();
    const cleared = await compareSizes();
    assert.deepEqual(
      cleared.dimensions.map(d => [d.dimension, d.status, d.deltaCm]),
      [['chest', 'missing', null]],
    );
  });

  await t.test('interleaved historical projection never overwrites a concurrently committed verified quote', async () => {
    const { item, quote, variant, compare } = sample();
    const ref = { platform: 'tmall', externalId: randomUUID() };
    const staleUrl = 'https://example.com/stale-pool-offer';
    const verifiedUrl = 'https://example.com/verified-159-offer';
    await db.product.create({
      data: {
        ...ref,
        id: randomUUID(),
        title: '旧历史池快照',
        stockStatus: 'out_of_stock',
        priceAmount: '9.00',
        shopName: '旧池店铺',
        productUrl: staleUrl,
        tagStatus: 'pending',
      },
    });
    const sharedQuoteId = `pool-${item.id}-${ref.platform}-${ref.externalId}`;
    quote.id = sharedQuoteId;
    quote.shopName = '核验旗舰店';
    quote.sourceUrl = verifiedUrl;
    quote.listPrice = '159.00';
    quote.shipping = '0.00';
    quote.coupon = '0.00';
    quote.inventory = 'in_stock';
    quote.poolRef = ref;

    // 1. Seed initial historical quote at 9 CNY.
    const initialProj = await projectPoolCandidatesToCatalog(db, {
      product: {
        id: item.id,
        styleCode: item.styleCode,
        title: item.title,
        category: item.category,
        variants: [{ id: variant.id, color: variant.color, size: variant.size }],
      },
      poolKeys: [ref],
    });
    assert.equal(initialProj.projectedHistoricalQuotes, 1);
    assert.equal(initialProj.skippedVerifiedQuotes, 0);

    // 2. Interleave two real PostgreSQL transactions: pause historical projection after it reads the pool row
    //    (when the quote is still historical 9 CNY), commit the verified 159 CNY sync in a second transaction,
    //    then resume the historical projection write.
    let reachedPoolRead;
    let allowProjectionWrite;
    const poolReadReady = new Promise(resolve => { reachedPoolRead = resolve; });
    const projectionCanProceed = new Promise(resolve => { allowProjectionWrite = resolve; });

    const interleavedDb = {
      $transaction(fn) {
        return db.$transaction(async tx => {
          const wrappedTx = new Proxy(tx, {
            get(target, prop, receiver) {
              if (prop !== 'product') return Reflect.get(target, prop, receiver);
              return new Proxy(target.product, {
                get(pTarget, pProp, pReceiver) {
                  if (pProp !== 'findMany') return Reflect.get(pTarget, pProp, pReceiver);
                  return async (...args) => {
                    const rows = await pTarget.findMany(...args);
                    reachedPoolRead();
                    await projectionCanProceed;
                    return rows;
                  };
                },
              });
            },
          });
          return fn(wrappedTx);
        });
      },
    };

    const staleProjectionPromise = projectPoolCandidatesToCatalog(interleavedDb, {
      product: {
        id: item.id,
        styleCode: item.styleCode,
        title: item.title,
        category: item.category,
        variants: [{ id: variant.id, color: variant.color, size: variant.size }],
      },
      poolKeys: [ref],
    });

    await poolReadReady;
    const verifiedSync = await syncVerifiedCatalogBundle(db, { requirePoolMatch: true, items: [item] });
    assert.equal(verifiedSync.quotesSynced, 1);
    allowProjectionWrite();

    const projResult = await staleProjectionPromise;
    assert.equal(projResult.projectedHistoricalQuotes, 0);
    assert.equal(projResult.skippedVerifiedQuotes, 1);

    const persisted = await db.priceQuote.findUnique({ where: { id: sharedQuoteId } });
    assert.ok(persisted);
    assert.equal(persisted.evidence, 'verified');
    assert.equal(persisted.listPriceMinor, 15900n);
    assert.equal(persisted.shopName, '核验旗舰店');
    assert.equal(persisted.sourceUrl, verifiedUrl);
    assert.equal(persisted.inventory, 'in_stock');

    const compared = await compare();
    assert.equal(compared.mode, 'single_platform');
    assert.equal(compared.validQuotes.length, 1);
    assert.equal(compared.validQuotes[0].quoteId, sharedQuoteId);
    assert.equal(compared.validQuotes[0].payableMinor, 15900);
    assert.equal(compared.validQuotes[0].shopName, '核验旗舰店');
    assert.equal(compared.validQuotes[0].sourceUrl, verifiedUrl);
  });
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
