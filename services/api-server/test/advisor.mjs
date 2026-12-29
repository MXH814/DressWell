import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { insertProduct, quoteFactory } from './pricing.mjs';

export async function checkAdvisor(db, { call }, other) {
  const prefix = randomUUID();
  const model = 'mobilenet-v3-small-1';
  const vector = [1, ...Array(1023).fill(0)];
  const image = { model, vector, box: [0, 0, 1, 1] };
  const text = '按相似度找';
  const ask = (body, options) => call('submitAdvisorTurn', { body, ...options });
  const invalid = { error: 'VALIDATION_ERROR' };
  await ask({ text, image: { ...image, box: [0.2, 0, 1, 1] } }, invalid);
  await ask({ text, image: { ...image, vector: [1] } }, invalid);
  await ask({ text, image: { ...image, vector: vector.map(() => 0) } }, invalid);
  await ask({ text, image, advisor: { patch: {} } }, invalid);
  await ask({ text, image }, { error: 'ADVISOR_INDEX_EMPTY' });
  const products = [159.99, 97.5, 89, 72].map((priceValue, i) => ({
    id: prefix + i, platform: 'taobao', title: '黑色跑步鞋 ' + prefix + i, currency: 'CNY',
    priceAmount: priceValue.toFixed(2), priceValue, stockStatus: 'unknown',
    productUrl: 'https://item.taobao.com/' + prefix + i,
    sourceImageUrl: 'https://img.alicdn.com/' + prefix + i,
  }));
  const catalog = await insertProduct(db);
  const quote = quoteFactory(catalog);
  const offer = { platform: 'taobao', sourceUrl: products[0].productUrl, evidence: 'verified' };
  await db.product.createMany({ data: products });
  try {
    await db.priceQuote.createMany({ data: [
      quote('matching', offer),
      quote('wrong-platform', { ...offer, platform: 'tmall', variantId: catalog.grey }),
      quote('simulated', { ...offer, evidence: 'simulated', variantId: catalog.grey }),
      quote('expired', { ...offer, validUntil: new Date(Date.now() - 1000), variantId: catalog.grey }),
    ] });
    await db.productImageEmbedding.createMany({ data: products.map((p, i) => ({
      id: p.id, productId: p.id, provider: 'mediapipe', modelName: i === 2 ? 'wrong' : model,
      sourceImageUrl: i === 3 ? 'https://img.alicdn.com/outdated' : p.sourceImageUrl,
      dimension: 1024, embeddingKind: 'visual', vector: i === 1 ? [0.6, 0.8, ...Array(1022).fill(0)] : vector,
    })) });
    const key = randomUUID();
    const first = await ask({ text, image }, { key });
    assert.deepEqual(first.products.map(p => p.priceMinor), [15999, 9750]);
    assert.deepEqual(first.products[0].variants, [{ variantId: catalog.variantId, color: '黑色', size: 'M' }]);
    assert.deepEqual(first.products[1].variants, []);
    assert.equal(JSON.stringify(first).includes('"vector"'), false);
    const previousSnapshotId = first.snapshotId;
    const path = { snapshotId: previousSnapshotId };
    await other.call('getAdvisorSnapshot', { path, error: 'RESOURCE_NOT_FOUND' });
    await other.call('submitAdvisorTurn', { body: { text, previousSnapshotId }, error: 'RESOURCE_NOT_FOUND' });
    await ask({ text: '第三双', previousSnapshotId }, invalid);
    await ask({ text, image, previousSnapshotId }, invalid);
    await ask({ text: '预算100', image }, { key, error: 'IDEMPOTENCY_KEY_REUSED' });

    const updates = await Promise.all([0, 1].map(() => ask({
      text: '第二双，黑色42码，最多两百元，不用券，便宜优先', previousSnapshotId,
    }, { allowedConflict: 'ADVISOR_SNAPSHOT_STALE' })));
    assert.equal(updates.filter(r => r.code === 'ADVISOR_SNAPSHOT_STALE').length, 1);
    const next = updates.find(r => r.turn === 2);
    assert.equal(next.sessionId, first.sessionId);
    assert.deepEqual(next.selected, [first.products[1]]);
    assert.deepEqual(next.products.map(p => p.priceMinor), [9750, 15999]);
    assert.equal(next.filters.coupons, false);
    assert.equal(next.filters.size, '42');
    assert.equal(next.filters.color, 'black');
    assert.equal(next.filters.maxMinor, 20000);
    const last = await ask({ previousSnapshotId: next.snapshotId, text: '第二双，不超过100元' });
    assert.deepEqual(last.selected, [first.products[0]]);
    assert.equal(last.filters.size, '42');
    assert.equal(last.products.length, 1);
    assert.equal(last.filters.minMinor, undefined);
    assert.equal(await db.queryImagePreprocessSnapshot.count({ where: { sessionId: first.sessionId } }), 1);
    assert.deepEqual(await call('getAdvisorSnapshot', { path }), first);
    assert.deepEqual(await ask({ text, image }, { key }), first);
    const cheap = await ask({ text: '淘宝黑色跑步鞋，价格从低到高，70到100元' });
    assert.equal(cheap.visual, false);
    assert.ok(cheap.products.length > 0);
    assert.ok(cheap.products.every(p => p.priceMinor >= 7000 && p.priceMinor <= 10000));
    const none = await ask({ previousSnapshotId: last.snapshotId, text: '换一批' });
    assert.deepEqual(none.products, []);
  } finally {
    await db.priceQuote.deleteMany({ where: { productId: catalog.id } });
    await db.productVariant.deleteMany({ where: { productId: catalog.id } });
    await db.catalogProduct.delete({ where: { id: catalog.id } });
    await db.product.deleteMany({ where: { id: { startsWith: prefix } } });
  }
}
