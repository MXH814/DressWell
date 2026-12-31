// Run from client after npm run build. This isolates UI + pricing cost, without Auth or PostgreSQL.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { member } from '../tests/member.ts';
import { compareQuotes } from '../../supabase/functions/api-proxy/domain.ts';

const product = { productId: 'coat', styleCode: 'DW-19', title: '夹克', brand: '样例' };
const variants = ['黑色', '灰色'].map((color, i) => ({ variantId: i ? 'grey' : 'black', color, size: 'M' }));
const quote = {
  productId: product.productId, variantId: 'black', platform: 'platform_a',
  listPriceMinor: '15900', shippingMinor: '800', couponMinor: '0', couponCondition: null,
  status: 'active', inventory: 'in_stock', evidence: 'simulated', eligibility: [],
  verifiedAt: '2026-12-30T00:00:00Z', validUntil: '2027-01-01T00:00:00Z',
};
const rows = Array.from({ length: 100 }, (_, i) => ({
  ...quote, id: String(i), shopName: '店' + i, sourceUrl: 'https://example.test/' + i,
  ...(i === 0 ? {} : i === 1 ? {
    platform: 'platform_b', listPriceMinor: '16900', shippingMinor: '0',
    couponMinor: '1000', couponCondition: '专享券', eligibility: [{ eligible: true }],
  } : { listPriceMinor: '13900', ...[
    { variantId: 'grey' }, { inventory: 'out_of_stock' }, { validUntil: quote.verifiedAt },
  ][i % 3] }),
}));

// Use HTTP for each price query so the response goes through Chrome's network emulation.
const hits = new Map();
const server = await preview({
  preview: { host: '127.0.0.1', port: 0 },
  plugins: [{
    name: 'uc19-local-snapshot',
    configurePreviewServer({ middlewares }) {
      middlewares.use('/api/v1/price-comparisons', async (req, res) => {
        try {
          const session = req.headers.authorization;
          assert(hits.has(session));
          assert.equal(req.method, 'POST');
          let body = '';
          for await (const chunk of req) body += chunk;
          const { variantId, couponMode } = JSON.parse(body);
          assert.equal(variantId, 'black');
          assert.equal(couponMode, 'eligible_only');
          const data = compareQuotes(rows, variantId, couponMode, 'acceptance_fixture', '2026-12-31T00:00:00Z');
          assert.equal(data.excludedQuotes.length, 98);
          hits.set(session, hits.get(session) + 1);
          const requestId = 'S' + session.slice(-1) + '-' + hits.get(session);
          res.writeHead(200, {
            'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Request-Id': requestId,
          });
          res.end(JSON.stringify({ success: true, data }));
        } catch (error) {
          res.writeHead(400).end(String(error));
        }
      });
    },
  }],
});

async function prepare(browser, index) {
  const id = 'fixture-' + index;
  hits.set('Bearer ' + id, 0);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  // A dist built for a shared gateway must never send the test login there.
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  page.setDefaultTimeout(10000);
  const mock = (path, data) => page.route('**/api/v1/' + path, route =>
    route.fulfill({ json: { success: true, data } }));
  await mock('auth/login', member(id, 'refresh-' + id, id));
  await mock('outfits/suggestions', { slots: [], missing: [], reasons: ['样例'] });
  await mock('catalog/products?*', { styleCode: product.styleCode, offset: 0, total: 1, items: [product] });
  await mock('catalog/products/coat', { ...product, variants });
  await page.goto(origin + '/#demo');
  await page.getByRole('button', { name: '我的鞋柜' }).click();
  await page.getByText('连接个人衣橱').click();
  await page.getByLabel('邮箱').fill(id + '@example.test');
  await page.getByLabel('密码').fill('fixture-only');
  await page.getByText('登录并预览').click();
  await page.getByText('同款比价').click();
  await page.getByLabel('搜索商品').fill(product.styleCode);
  await page.getByText('搜索', { exact: true }).click();
  await page.getByText('黑色 M').waitFor();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 50, downloadThroughput: 20e6 / 8, uploadThroughput: 5e6 / 8,
  });
  return page;
}

async function query(page, requestId) {
  const previous = await page.locator('ol[aria-label="有效报价"]').elementHandles();
  const button = page.getByText(previous.length ? '刷新报价' : '黑色 M');
  await button.evaluate(el => el.addEventListener('click', () => {
    performance.clearMarks('query');
    performance.mark('query');
  }, { once: true, capture: true }));
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/price-comparisons')),
    button.click(),
  ]);
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-request-id'], requestId);
  if (previous.length) {
    assert.equal(await previous[0].evaluate(el => el.isConnected), false, 'stale list');
    await previous[0].dispose();
  }
  const offers = page.locator('ol[aria-label="有效报价"] li');
  await offers.nth(1).waitFor();
  const result = await offers.evaluateAll(async items => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return {
      ms: performance.now() - performance.getEntriesByName('query')[0].startTime,
      values: items.map(item => {
        const a = item.querySelector('a'), price = item.querySelector('.payable strong');
        return [a.checkVisibility() && price.checkVisibility(), price.innerText, a.innerText, a.href];
      }),
    };
  });
  assert.deepEqual(result.values, [
    [true, '¥159', '平台 B · 店1', rows[1].sourceUrl], [true, '¥167', '平台 A · 店0', rows[0].sourceUrl],
  ]);
  return result.ms;
}

let browser;
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
  console.log('Chrome', browser.version(), 'local HTTP fixture, simulated sessions');
  const pages = await Promise.all(Array.from({ length: 5 }, (_, i) => prepare(browser, i)));
  await query(pages[0], 'S0-1');
  const times = [];
  for (let round = 1; round <= 4; round++) {
    const ids = pages.map((_, i) => 'S' + i + '-' + (i === 0 ? round + 1 : round));
    const values = await Promise.all(pages.map((page, i) => query(page, ids[i])));
    console.log('round', round, 'ms', values.map((ms, i) => ids[i] + '=' + Math.ceil(ms)));
    times.push(...values);
  }
  assert.deepEqual([...hits.values()], [5, 4, 4, 4, 4]);
  const fast = times.filter(ms => ms <= 2000).length;
  console.log('within 2s', fast, '/20, max ms', Math.ceil(Math.max(...times)));
  assert(fast >= 19 && Math.max(...times) <= 10000);
} finally {
  await browser?.close();
  await server.close();
}
