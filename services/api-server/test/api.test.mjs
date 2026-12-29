import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { imageBytes, putImage, requireLocalStack, testClient, verifyRead } from './http.mjs';
import { checkAdvisor } from './advisor.mjs';
import { checkCatalog, checkPrices, insertProduct } from './pricing.mjs';

requireLocalStack();
process.env.PRICE_EVIDENCE_MODE = 'acceptance_fixture';
const externalBase = process.env.DRESSWELL_TEST_API_BASE_URL?.replace(/\/+$/, '');
const { Db } = await import('../dist/src/db.js');

test('DressWell HTTP contract with real Auth, PostgreSQL and private Storage', async t => {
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
  const { api, member, report } = testClient(base);
  const ready = await fetch(base + '/health/ready');
  assert.equal(ready.status, 200);
  assert.equal((await ready.json()).data.status, 'ready');
  const owner = await member();
  const other = await member();
  const { call } = owner;
  const initial = { occasion: '日常', manualConditions: [] };

  await t.test('session contract, rejected input and guest isolation', async () => {
    const samples = await api('listPublicExamples');
    assert.ok(samples.items[0].slots.length);
    await api('listWardrobeItems', { error: 'UNAUTHENTICATED' });
    await api('getMe', { token: 'invalid', error: 'UNAUTHENTICATED' });
    await api('register', { body: { ...owner.credentials, role: 'quote_maintainer' }, error: 'VALIDATION_ERROR' });
    await api('login', { body: { ...owner.credentials, password: 'not-the-password' }, error: 'INVALID_CREDENTIALS' });
    await api('refreshSession', { body: { refreshToken: 'invalid' }, error: 'INVALID_REFRESH_TOKEN' });
    const login = await api('login', { body: owner.credentials });
    assert.equal(login.user.userId, owner.userId);
    const refreshed = await api('refreshSession', { body: { refreshToken: login.refreshToken } });
    assert.equal(refreshed.confirmationRequired, false);
    assert.equal(refreshed.user.role, 'member');
    assert.equal((await api('getMe', { token: refreshed.accessToken })).displayName, '试搭用户');
    await api('logout', { token: refreshed.accessToken });
    await api('refreshSession', { body: { refreshToken: refreshed.refreshToken }, error: 'INVALID_REFRESH_TOKEN' });
    await call('listWardrobeItems', { query: { limit: '51' }, error: 'VALIDATION_ERROR' });
    await call('createWardrobeItem', { key: null, body: { category: 'top' }, error: 'VALIDATION_ERROR' });
    await call('createWardrobeItem', { body: { category: 'top', userId: other.userId }, error: 'VALIDATION_ERROR' });
    await api('parseStylingConditions', { body: { text: '上班' }, error: 'UNAUTHENTICATED' });
    await call('parseStylingConditions', { body: { text: ' ' }, error: 'VALIDATION_ERROR' });
    assert.deepEqual(await call('parseStylingConditions', { body: { text: '雨天步行通勤' } }), { conditions: null });
    await api('getTryOnCapability', { error: 'UNAUTHENTICATED' });
    assert.deepEqual(await call('getTryOnCapability'), { status: 'disabled', model: null, origin: null });
    const advice = { body: { turns: ['上班穿什么'] } };
    await api('stylingAdvice', { ...advice, error: 'UNAUTHENTICATED' });
    assert.deepEqual(await call('stylingAdvice', advice), { reply: null });
    await call('stylingAdvice', { body: { turns: [] }, error: 'VALIDATION_ERROR' });
    await api('discoverProducts', { query: { keyword: '鞋' }, error: 'UNAUTHENTICATED' });
    const matches = await call('discoverProducts', { query: { keyword: '鞋', limit: '5' } });
    assert.ok(matches.items.length <= 5 && matches.items.every(row => row.title.includes('鞋')));
    const empty = await call('suggestOutfit', { body: initial });
    assert.equal(empty.slots.length, 0);
    assert.ok(empty.missing.some(m => m.position === 'shoes'));
  });

  await t.test('advisor visual and text recall, versioned turns and isolation', () => checkAdvisor(db, owner, other));

  const bytes = imageBytes();
  const file = { sizeBytes: bytes.length, contentType: 'image/webp', sourceType: 'wardrobe_photo' };
  const uploadKey = randomUUID();
  const ticket = await call('createImageUpload', { body: file, key: uploadKey });
  const { assetId } = ticket;
  await t.test('signed PUT, completion, replay, batch signing, file validation and ownership', async () => {
    const path = { assetId };
    await call('createImageUpload', { body: { ...file, contentType: 'text/plain' }, error: 'INVALID_IMAGE_TYPE' });
    await call('createImageUpload', { body: { ...file, sizeBytes: 15728641 }, error: 'IMAGE_TOO_LARGE' });
    const retry = await call('createImageUpload', { body: file, key: uploadKey });
    assert.equal(retry.assetId, assetId);
    await call('completeImageUpload', { path, error: 'UPLOAD_NOT_COMPLETE' });
    await call('createWardrobeItem', { body: { category: 'top', primaryAssetId: assetId }, error: 'UPLOAD_NOT_COMPLETE' });
    const recognize = { body: { assetId } };
    await call('recognizeGarment', { ...recognize, error: 'UPLOAD_NOT_COMPLETE' });
    await putImage(ticket, bytes);
    await other.call('completeImageUpload', { path, error: 'RESOURCE_NOT_FOUND' });
    const done = await call('completeImageUpload', { path });
    await verifyRead(done.imageRef, bytes);
    await other.call('recognizeGarment', { ...recognize, error: 'RESOURCE_NOT_FOUND' });
    assert.deepEqual(await call('recognizeGarment', recognize), { garment: null });
    const authenticatedPath = new URL(done.imageRef.signedUrl).pathname.replace('/object/sign/', '/object/authenticated/');
    const direct = await fetch(process.env.SUPABASE_URL + authenticatedPath, {
      headers: { apikey: process.env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + other.token },
    });
    assert.ok([400, 403, 404].includes(direct.status), 'Storage policy must reject the other account');
    await direct.arrayBuffer();
    assert.equal((await call('completeImageUpload', { path })).assetId, assetId);
    const completed = await call('createImageUpload', { body: file, key: uploadKey, error: 'UPLOAD_ALREADY_COMPLETED' });
    assert.equal(completed.details.assetId, assetId);
    const body = { assetIds: [assetId] };
    await other.call('signImageReads', { body, error: 'RESOURCE_NOT_FOUND' });
    await call('signImageReads', { body: { assetIds: [assetId, randomUUID()] }, error: 'RESOURCE_NOT_FOUND' });
    const signed = await call('signImageReads', { body });
    await verifyRead(signed.items[0], bytes);
    const mismatch = await call('createImageUpload', { body: { ...file, sizeBytes: bytes.length + 1 } });
    await putImage(mismatch, bytes);
    await call('completeImageUpload', { path: { assetId: mismatch.assetId }, error: 'UPLOAD_NOT_COMPLETE' });
    const wrong = await call('createImageUpload', { body: { ...file, contentType: 'image/jpeg' } });
    await putImage(wrong, bytes);
    await call('completeImageUpload', { path: { assetId: wrong.assetId }, error: 'INVALID_IMAGE_TYPE' });
  });

  const topBody = { title: '白色衬衫', category: 'top', primaryAssetId: assetId, brand: '示例', sceneTags: ['日常'] };
  const key = randomUUID();
  const [top, replay] = await Promise.all([
    call('createWardrobeItem', { body: topBody, key }),
    call('createWardrobeItem', { body: topBody, key }),
  ]);
  const path = { itemId: top.itemId };
  await t.test('concurrent idempotency and owner-scoped wardrobe reads and patches', async () => {
    assert.equal(top.itemId, replay.itemId);
    await verifyRead(replay.image, bytes);
    assert.equal((await call('listWardrobeItems')).total, 1);
    await call('createWardrobeItem', { body: { ...topBody, size: 'S' }, key, error: 'IDEMPOTENCY_KEY_REUSED' });
    await other.call('createWardrobeItem', { body: topBody, error: 'RESOURCE_NOT_FOUND' });
    await other.call('getWardrobeItem', { path, error: 'RESOURCE_NOT_FOUND' });
    await other.call('updateWardrobeItem', { path, body: { brand: null }, error: 'RESOURCE_NOT_FOUND' });
    const changed = await call('updateWardrobeItem', { path, body: { brand: null, sceneTags: [], status: 'archived' } });
    assert.equal(changed.brand, null);
    assert.deepEqual(changed.sceneTags, []);
    assert.equal(changed.title, topBody.title);
    assert.equal((await call('listWardrobeItems')).total, 0);
    const page = await call('listWardrobeItems', { query: { category: 'top', status: 'archived', limit: 1, offset: 0 } });
    assert.equal(page.items[0].itemId, top.itemId);
    assert.equal((await call('getWardrobeItem', { path })).status, 'archived');
    await call('updateWardrobeItem', { path, body: { status: 'active' } });
  });

  const bottom = await call('createWardrobeItem', { body: { title: '牛仔裤', category: 'bottom' } });
  const shoe = await call('createWardrobeItem', { body: { title: '运动鞋', category: 'shoes', sceneTags: ['需要步行'] } });
  const garment = (row, locked) => ({ position: row.category, source: { type: 'wardrobe', itemId: row.itemId }, locked });
  const draft = { ...initial, slots: [garment(top, true), garment(bottom, true), garment(shoe, false)] };
  const replace = { ...draft, replacePosition: 'shoes' };
  const replacement = await call('createWardrobeItem', { body: { title: '乐福鞋', category: 'shoes' } });
  await t.test('dressing, locked positions, no alternative, private ownership and preview without writes', async () => {
    const recommendation = await call('suggestOutfit', { body: { ...initial, manualConditions: ['需要步行', '下雨'] } });
    assert.equal(recommendation.slots.find(s => s.position === 'shoes').source.itemId, shoe.itemId);
    assert.ok(recommendation.reasons.some(reason => reason.includes('下雨')));
    await call('suggestOutfit', { body: { ...initial, replacePosition: 'shoes' }, error: 'VALIDATION_ERROR' });
    await call('suggestOutfit', { body: { ...draft, slots: [draft.slots[0], draft.slots[0]] }, error: 'VALIDATION_ERROR' });
    await other.call('suggestOutfit', { body: replace, error: 'RESOURCE_NOT_FOUND' });
    await call('suggestOutfit', { body: { ...replace, replacePosition: 'bottom' }, error: 'SLOT_LOCKED' });
    const constrained = await call('suggestOutfit', { body: { ...replace, useAI: true } });
    assert.equal(constrained.strategy, 'rules');
    const swapped = await call('suggestOutfit', { body: replace });
    assert.deepEqual(constrained.slots.map(s => s.source), swapped.slots.map(s => s.source));
    assert.equal(constrained.aiReason, undefined);
    assert.deepEqual(swapped.slots.map(s => s.source.itemId), [top.itemId, bottom.itemId, replacement.itemId]);
    assert.deepEqual(swapped.slots.map(s => s.locked), [true, true, false]);
    await verifyRead(swapped.slots[0].image, bytes);
    const change = wearability => call('updateWardrobeItem', { path: { itemId: replacement.itemId }, body: { wearability } });
    await change('unavailable');
    const fallback = await call('suggestOutfit', { body: replace });
    assert.deepEqual(fallback.slots.map(s => s.source), draft.slots.map(s => s.source));
    assert.equal(fallback.missing[0].position, 'shoes');
    await call('saveOutfit', { body: { ...draft, slots: [garment(replacement, false)] }, error: 'ITEM_NOT_WEARABLE' });
    await change('wearable');
    assert.equal((await call('listOutfits')).total, 0);
  });

  const product = await insertProduct(db);
  await t.test('catalog identity and size comparisons', () => checkCatalog(owner, other, top, product));
  const screen = await call('createImageUpload', { body: { ...file, sourceType: 'candidate_screenshot' } });
  await putImage(screen, bytes);
  await call('completeImageUpload', { path: { assetId: screen.assetId } });
  await call('recognizeGarment', { body: { assetId: screen.assetId }, error: 'RESOURCE_NOT_FOUND' });
  const candidateBody = { title: '试搭上衣', category: 'top', screenshotAssetId: screen.assetId,
    spec: { variantId: product.variantId, color: '灰色' } };
  const candidate = await call('createCandidate', { body: candidateBody });
  const candidatePath = { candidateId: candidate.candidateId };
  const tryOn = { ...draft, slots: [
    { position: 'top', source: { type: 'candidate', ...candidatePath }, locked: true }, ...draft.slots.slice(1),
  ] };
  const saved = await call('saveOutfit', { body: tryOn });
  const outfit = { outfitId: saved.outfitId };

  await t.test('saved snapshots, feedback, locking and optimistic versions', async () => {
    assert.equal(candidate.spec.color, '黑色');
    assert.equal(candidate.spec.verification, 'verified');
    assert.equal((await call('listOutfits')).items[0].outfitId, saved.outfitId);
    await other.call('getOutfit', { path: outfit, error: 'RESOURCE_NOT_FOUND' });
    const updated = await call('updateCandidate', { path: candidatePath, body: { title: '新标题' } });
    assert.equal(updated.spec.variantId, product.variantId);
    const restored = await call('getOutfit', { path: outfit });
    assert.deepEqual(restored.slots.map(s => s.source), tryOn.slots.map(s => s.source));
    assert.equal(restored.slots.find(s => s.position === 'top').snapshot.title, candidateBody.title);
    assert.equal(restored.slots.find(s => s.position === 'top').availability, 'candidate');
    const slotPath = { ...outfit, position: 'shoes' };
    const body = { version: 1, positions: ['shoes', 'top'], text: '步行半小时，左脚有点挤。' };
    await call('createOutfitFeedback', { path: outfit, body });
    await call('updateOutfitSlot', { path: slotPath, body: { version: 1 }, error: 'VALIDATION_ERROR' });
    const lock = () => call('updateOutfitSlot', { path: slotPath, body: { version: 1, locked: true },
      allowedConflict: 'OUTFIT_VERSION_CONFLICT' });
    const results = await Promise.all([lock(), lock()]);
    assert.equal(results.filter(r => r.version === 2).length, 1);
    assert.equal(results.filter(r => r.code === 'OUTFIT_VERSION_CONFLICT').length, 1);
    await call('createOutfitFeedback', { path: outfit, body, error: 'OUTFIT_VERSION_CONFLICT' });
    const replaceShoe = { version: 2, source: garment(replacement, false).source };
    await call('updateOutfitSlot', { path: slotPath, body: replaceShoe, error: 'SLOT_LOCKED' });
    const changed = await call('updateOutfitSlot', { path: slotPath, body: { ...replaceShoe, locked: false } });
    assert.equal(changed.version, 3);
    assert.equal(changed.slots.find(s => s.position === 'shoes').source.itemId, replacement.itemId);
    const feedback = await call('listOutfitFeedback', { path: outfit });
    assert.equal(feedback.items[0].items[0].source.itemId, shoe.itemId);
    assert.equal(feedback.items[0].text, body.text);
    assert.equal(feedback.items[0].outfitVersion, 1);
    await other.call('listOutfitFeedback', { path: outfit, error: 'RESOURCE_NOT_FOUND' });
  });

  await t.test('purchase, concurrent keep, return, history and exclusion from recommendations', async () => {
    const args = { path: candidatePath };
    await call('createCandidate', { body: { category: 'top', title: '无来源' }, error: 'VALIDATION_ERROR' });
    await call('updateCandidate', { ...args, body: { screenshotAssetId: null }, error: 'VALIDATION_ERROR' });
    await other.call('getCandidate', { ...args, error: 'RESOURCE_NOT_FOUND' });
    await call('keepCandidate', { ...args, error: 'CANDIDATE_STATE_CONFLICT' });
    const bought = await call('markCandidatePurchased', args);
    assert.equal(bought.state, 'pending_delivery');
    assert.equal(bought.linkedWardrobeItemId, null);
    assert.equal((await call('listCandidates', { query: { state: 'pending_delivery' } })).total, 1);
    const request = { ...args, key: randomUUID() };
    const [kept, again] = await Promise.all([call('keepCandidate', request), call('keepCandidate', request)]);
    const itemId = kept.wardrobeItem.itemId;
    assert.equal(again.wardrobeItem.itemId, itemId);
    assert.equal(kept.wardrobeItem.color, '黑色');
    await verifyRead(kept.wardrobeItem.image, bytes);
    await call('keepCandidate', { ...args, error: 'CANDIDATE_STATE_CONFLICT' });
    const history = async () => (await call('getOutfit', { path: outfit })).slots.find(s => s.position === 'top');
    const linked = await history();
    assert.equal(linked.source.candidateId, candidate.candidateId);
    assert.equal(linked.linkedWardrobeItemId, itemId);
    assert.equal(linked.availability, 'wearable');
    const returned = await call('returnCandidate', args);
    assert.equal(returned.wardrobeItem.wearability, 'returned');
    assert.equal((await call('getCandidate', args)).state, 'returned');
    assert.equal((await history()).availability, 'returned');
    await call('updateWardrobeItem', { path: { itemId }, body: { wearability: 'wearable' }, error: 'ITEM_NOT_WEARABLE' });
    await call('suggestOutfit', { body: tryOn, error: 'ITEM_NOT_WEARABLE' });
    const suggestion = await call('suggestOutfit', { body: initial });
    assert.ok(!suggestion.slots.some(s => s.source.itemId === itemId));
    const raw = await call('createCandidate', { body: { title: '其他款', category: 'top',
      sourceUrl: 'https://example.com/item', spec: { styleCode: 'unknown' } } });
    assert.equal(raw.spec.verification, 'unverified');
    const direct = { path: { candidateId: raw.candidateId } };
    await call('markCandidatePurchased', direct);
    assert.equal((await call('returnCandidate', direct)).wardrobeItem, null);
    const receipts = await db.writeReceipt.findMany({ where: { userId: owner.userId } });
    assert.ok(!JSON.stringify(receipts).includes('?token='));
  });

  await t.test('quote eligibility, platform count, sorting, evidence and role boundaries', async () => {
    await checkPrices({ db, owner, other, member, product, path, outfit });
  });
  report();
});
