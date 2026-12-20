import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { requireLocalStack, testClient } from './http.mjs';
import { insertProduct, quoteFactory } from './pricing.mjs';

requireLocalStack();
const edgeBase = process.env.DRESSWELL_EDGE_API_BASE_URL?.replace(/\/+$/, '');
const nestBase = process.env.DRESSWELL_NEST_API_BASE_URL?.replace(/\/+$/, '');

if (!edgeBase || !nestBase) {
  test.skip('edge-parity requires DRESSWELL_EDGE_API_BASE_URL and DRESSWELL_NEST_API_BASE_URL', () => {});
} else {
  const { Db } = await import('../dist/src/db.js');

  test('Edge and NestJS parity: zero-coupon condition pricing, OpenAPI boundaries, and snapshot-consistent reads', async t => {
    const db = new Db();
    t.after(() => db.$disconnect());
    const edge = testClient(edgeBase);
    const nest = testClient(nestBase);

    const owner = await nest.member();
    const callNest = (op, opts = {}) => nest.api(op, { token: owner.token, ...opts });
    const callEdge = (op, opts = {}) => edge.api(op, { token: owner.token, ...opts });

    // 1. Zero-coupon offer with non-empty couponCondition and empty eligibility must be ranked identically on both runtimes.
    await t.test('zero-coupon quote with couponCondition stays valid and cross_platform on both NestJS and Edge', async () => {
      const product = await insertProduct(db);
      const make = quoteFactory(product);
      const quoteA = make('zero-cond-a', {
        platform: 'platform_a',
        listPriceMinor: 15900n,
        shippingMinor: 0n,
        couponMinor: 0n,
        couponCondition: '无需领券',
      });
      const quoteB = make('plain-b', {
        platform: 'platform_b',
        listPriceMinor: 16700n,
        shippingMinor: 0n,
        couponMinor: 0n,
        couponCondition: null,
      });
      await db.priceQuote.createMany({ data: [quoteA, quoteB] });

      for (const couponMode of ['eligible_only', 'exclude_coupons']) {
        const nestRes = await callNest('comparePrices', { body: { variantId: product.variantId, couponMode } });
        const edgeRes = await callEdge('comparePrices', { body: { variantId: product.variantId, couponMode } });

        assert.equal(nestRes.mode, 'cross_platform');
        assert.equal(edgeRes.mode, 'cross_platform');
        assert.equal(nestRes.validPlatformCount, 2);
        assert.equal(edgeRes.validPlatformCount, 2);
        assert.deepEqual(
          edgeRes.validQuotes.map(q => [q.quoteId, q.payableMinor, q.couponEligibility, q.discountMinor]),
          nestRes.validQuotes.map(q => [q.quoteId, q.payableMinor, q.couponEligibility, q.discountMinor]),
        );
        assert.deepEqual(
          edgeRes.validQuotes.map(q => [q.quoteId, q.payableMinor, q.couponEligibility]),
          [
            [quoteA.id, 15900, 'not_applicable'],
            [quoteB.id, 16700, 'not_applicable'],
          ],
        );
        assert.equal(edgeRes.excludedQuotes.length, 0);
        assert.equal(nestRes.excludedQuotes.length, 0);
      }
    });

    // 2. OpenAPI request validation boundary parity between NestJS (Ajv) and Edge (generated contract).
    await t.test('valid boundary inputs and out-of-range inputs produce identical status and error codes', async () => {
      // 7-char password: rejected on register (minLength 8), passes validation on login (minLength 1 -> reaches auth -> INVALID_CREDENTIALS).
      await nest.api('register', { body: { email: `short-${randomUUID()}@example.com`, password: '1234567' }, error: 'VALIDATION_ERROR' });
      await edge.api('register', { body: { email: `short-${randomUUID()}@example.com`, password: '1234567' }, error: 'VALIDATION_ERROR' });
      await nest.api('login', { body: { email: owner.credentials.email, password: '1234567' }, error: 'INVALID_CREDENTIALS' });
      await edge.api('login', { body: { email: owner.credentials.email, password: '1234567' }, error: 'INVALID_CREDENTIALS' });
      await nest.api('login', { body: { email: owner.credentials.email, password: '' }, error: 'VALIDATION_ERROR' });
      await edge.api('login', { body: { email: owner.credentials.email, password: '' }, error: 'VALIDATION_ERROR' });

      // Non-BMP Unicode characters (surrogate pairs): 41 and 80 code points are valid; 81 code points fail.
      const title41 = '🧥'.repeat(41);
      const title80 = '🧥'.repeat(80);
      const title81 = '🧥'.repeat(81);
      const itemNest41 = await callNest('createWardrobeItem', { body: { category: 'outerwear', title: title41 } });
      const itemEdge41 = await callEdge('createWardrobeItem', { body: { category: 'outerwear', title: title41 } });
      assert.equal(itemNest41.title, title41);
      assert.equal(itemEdge41.title, title41);

      const itemNest80 = await callNest('createWardrobeItem', { body: { category: 'outerwear', title: title80 } });
      const itemEdge80 = await callEdge('createWardrobeItem', { body: { category: 'outerwear', title: title80 } });
      assert.equal(itemNest80.title, title80);
      assert.equal(itemEdge80.title, title80);

      await callNest('createWardrobeItem', { body: { category: 'outerwear', title: title81 }, error: 'VALIDATION_ERROR' });
      await callEdge('createWardrobeItem', { body: { category: 'outerwear', title: title81 }, error: 'VALIDATION_ERROR' });

      // Long refreshToken (> 4096 chars) has no maxLength in OpenAPI -> passes validation, fails in GoTrue as INVALID_REFRESH_TOKEN.
      const longRefresh = 'r'.repeat(5000);
      await nest.api('refreshSession', { body: { refreshToken: longRefresh }, error: 'INVALID_REFRESH_TOKEN' });
      await edge.api('refreshSession', { body: { refreshToken: longRefresh }, error: 'INVALID_REFRESH_TOKEN' });

      // Long https sourceUrl (> 2048 chars) has no maxLength in OpenAPI -> accepted by both; non-http scheme rejected by both.
      const longUrl = 'https://example.com/item/' + 'a'.repeat(2500);
      const candNest = await callNest('createCandidate', { body: { title: '长链接候选', category: 'top', sourceUrl: longUrl } });
      const candEdge = await callEdge('createCandidate', { body: { title: '长链接候选', category: 'top', sourceUrl: longUrl } });
      assert.equal(candNest.sourceUrl, longUrl);
      assert.equal(candEdge.sourceUrl, longUrl);

      await callNest('createCandidate', { body: { title: '非法协议', category: 'top', sourceUrl: 'ftp://example.com/x' }, error: 'VALIDATION_ERROR' });
      await callEdge('createCandidate', { body: { title: '非法协议', category: 'top', sourceUrl: 'ftp://example.com/x' }, error: 'VALIDATION_ERROR' });

      // Image upload special error codes.
      await callNest('createImageUpload', { body: { contentType: 'text/plain', sizeBytes: 100, sourceType: 'wardrobe_photo' }, error: 'INVALID_IMAGE_TYPE' });
      await callEdge('createImageUpload', { body: { contentType: 'text/plain', sizeBytes: 100, sourceType: 'wardrobe_photo' }, error: 'INVALID_IMAGE_TYPE' });
      await callNest('createImageUpload', { body: { contentType: 'image/webp', sizeBytes: 15728641, sourceType: 'wardrobe_photo' }, error: 'IMAGE_TOO_LARGE' });
      await callEdge('createImageUpload', { body: { contentType: 'image/webp', sizeBytes: 15728641, sourceType: 'wardrobe_photo' }, error: 'IMAGE_TOO_LARGE' });
    });

    // 3. Snapshot consistency for STABLE dresswell_api_read under concurrent writes in separate PostgreSQL transactions.
    await t.test('STABLE dresswell_api_read keeps pagination total/items and quote/history consistent under concurrent writes', async () => {
      // Verify PostgreSQL catalog volatility metadata: dresswell_api_read MUST be STABLE ('s'), dresswell_api_call VOLATILE ('v').
      const meta = await db.$queryRaw`
        SELECT proname, provolatile::text AS vol
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND proname IN ('dresswell_api_read', 'dresswell_api_call')
        ORDER BY proname
      `;
      assert.deepEqual(meta, [
        { proname: 'dresswell_api_call', vol: 'v' },
        { proname: 'dresswell_api_read', vol: 's' },
      ]);

      // Create a fresh user and run concurrent wardrobe writes + paginated Edge reads to verify
      // no read ever observes total < items.length or inconsistent total vs items count.
      const reader = await edge.member();
      const totalWrites = 18;
      let done = false;

      const writerTask = (async () => {
        for (let i = 0; i < totalWrites; i++) {
          await reader.call('createWardrobeItem', {
            body: { category: 'top', title: `并发衣橱-${i}` },
          });
        }
        done = true;
      })();

      let observedReads = 0;
      const readerTask = (async () => {
        while (!done || observedReads < 10) {
          const page = await reader.call('listWardrobeItems', { query: { limit: 50, offset: 0 } });
          assert.equal(
            page.total,
            page.items.length,
            `Snapshot skew detected: total=${page.total} vs items.length=${page.items.length}`,
          );
          observedReads += 1;
          if (done && page.total === totalWrites) break;
        }
      })();

      await Promise.all([writerTask, readerTask]);
      assert.ok(observedReads >= 5);

      // Verify concurrent quote invalidation vs getQuoteForMaintenance never observes invalid status with empty history
      // (or active status with non-empty history).
      const maintainer = await edge.member();
      await db.user.update({ where: { id: maintainer.userId }, data: { role: 'quote_maintainer' } });
      const prod = await insertProduct(db);
      const q = quoteFactory(prod)('concurrent-inv');
      await db.priceQuote.create({ data: q });

      const [invResult, ...reads] = await Promise.all([
        maintainer.call('invalidateQuote', { path: { quoteId: q.id }, body: { status: 'invalid', reason: '并发失效校验' } }),
        ...Array.from({ length: 8 }, () => maintainer.call('getQuoteForMaintenance', { path: { quoteId: q.id } })),
      ]);
      assert.equal(invResult.quote.status, 'invalid');
      assert.equal(invResult.history.length, 1);
      for (const r of reads) {
        if (r.quote.status === 'invalid') {
          assert.equal(r.history.length, 1, 'Invalid quote must include its status change history in the same snapshot');
        } else {
          assert.equal(r.history.length, 0, 'Active quote must not have invalidation history');
        }
      }

      // Deterministic two-transaction READ COMMITTED snapshot test using an advisory lock barrier
      // (zero timing flake):
      // 1. Writer connection acquires pg_advisory_xact_lock(lockKey1, lockKey2) on a pinned transaction.
      // 2. Reader connection runs a single READ COMMITTED SELECT that evaluates:
      //    (a) STABLE `dresswell_api_read` BEFORE blocking on `pg_advisory_lock_shared`,
      //    (b) `pg_advisory_lock_shared` (blocks until writer commits & releases barrier),
      //    (c) STABLE `dresswell_api_read` AFTER the concurrent commit, inside the SAME outer statement.
      //    Use `pg_backend_pid()` on readerDb + wait on `pg_locks` for that exact pid (`granted = false`).
      // 3. Writer commits a new WardrobeItem on an independent transaction, then releases the barrier.
      // 4. Because `dresswell_api_read` is STABLE, PostgreSQL reuses the outer statement snapshot so
      //    both `before_wait` and `after_wait` observe total=0, items=[] (whereas VOLATILE would observe 1).
      const isolated = await edge.member();
      const actorJson = JSON.stringify({
        userId: isolated.userId,
        role: 'member',
        authUserId: 'snapshot-test',
      });
      const readInputJson = JSON.stringify({ query: { limit: 50, offset: 0 } });
      const lockKey1 = 74185;
      const lockKey2 = 29631;
      const barrierDb = new Db();
      t.after(() => barrierDb.$disconnect());
      const readerDb = new Db();
      t.after(() => readerDb.$disconnect());
      await Promise.all([barrierDb.$queryRaw`SELECT 1`, readerDb.$queryRaw`SELECT 1`]);

      let releaseBarrier;
      const barrierReady = new Promise(resolve => { releaseBarrier = resolve; });
      let letWriterRelease;
      const canReleaseBarrier = new Promise(resolve => { letWriterRelease = resolve; });

      const barrierTx = barrierDb.$transaction(async tx => {
        await tx.$queryRaw`SELECT (pg_advisory_xact_lock(${lockKey1}::int, ${lockKey2}::int))::text AS locked`;
        releaseBarrier();
        await canReleaseBarrier;
      }, { timeout: 15000 });
      await barrierReady;

      const slowReadPromise = readerDb.$queryRaw`
        SELECT
          public.dresswell_api_read('listWardrobeItems', ${actorJson}::jsonb, ${readInputJson}::jsonb) AS before_wait,
          (pg_advisory_lock_shared(${lockKey1}::int, ${lockKey2}::int))::text AS waited,
          public.dresswell_api_read('listWardrobeItems', ${actorJson}::jsonb, ${readInputJson}::jsonb) AS after_wait,
          pg_advisory_unlock_shared(${lockKey1}::int, ${lockKey2}::int) AS unlocked
      `;
      // Trigger Prisma's lazy thenable so the query is actually dispatched immediately!
      void slowReadPromise.then(() => {}, () => {});

      // Wait until reader is actually waiting on our advisory lock (guarantees outer snapshot is already taken).
      let waiting = false;
      for (let i = 0; i < 80; i++) {
        const waiters = await db.$queryRaw`
          SELECT pid FROM pg_locks
          WHERE locktype = 'advisory'
            AND classid = ${lockKey1}::oid
            AND objid = ${lockKey2}::oid
            AND granted = false
        `;
        if (waiters.length > 0) {
          waiting = true;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.ok(waiting, 'Expected reader statement to be blocked on advisory lock barrier');

      // Commit a new WardrobeItem on a separate transaction while reader is paused mid-statement.
      await db.wardrobeItem.create({
        data: {
          id: randomUUID(),
          userId: isolated.userId,
          title: '双事务并发插入衣物',
          category: 'top',
          status: 'active',
          wearability: 'wearable',
        },
      });

      // Release the advisory lock so reader evaluates `after_wait` inside the same outer statement.
      letWriterRelease();
      await barrierTx;

      const [row] = await slowReadPromise;
      assert.equal(row.before_wait.data.total, 0);
      assert.equal(row.before_wait.data.items.length, 0);
      assert.equal(row.after_wait.data.total, 0);
      assert.equal(row.after_wait.data.items.length, 0);

      // A subsequent HTTP request immediately sees the committed row consistently in both total and items.
      const afterCommit = await isolated.call('listWardrobeItems', { query: { limit: 50, offset: 0 } });
      assert.equal(afterCommit.total, 1);
      assert.equal(afterCommit.items.length, 1);
    });
  });
}
