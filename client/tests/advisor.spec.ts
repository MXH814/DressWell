import { test, expect, type Route } from '@playwright/test';
import { member } from './member';

test('typed follow-up keeps the visible pair and preview does not collect', async ({ page }) => {
  const ok = (route: Route, data: unknown) => route.fulfill({
    json: { success: true, requestId: 'test', data, error: null },
  });
  const products = [23611,34900].map((priceMinor, i) => ({
    productId: 'p' + i, title: '黑色跑步鞋 ' + i, platform: 'taobao', priceMinor,
    image: null, shop: null, url: 'https://item.taobao.com/item.htm?id=' + i,
    capturedAt: null, similarity: null, variants: [],
  }));
  const snapshotId = 'e9fc8711-840b-4b4d-a2b4-8e247d1c12ec';
  let turns = 0;
  let saves = 0;
  await page.route('**/api/v1/auth/login', route => ok(route, member('session', 'refresh')));
  await page.route('**/api/v1/outfits/suggestions', route => ok(route, { slots: [], reasons: [], missing: [] }));
  await page.route('**/api/v1/purchase-candidates', route => { saves++; return ok(route, { candidateId: 'c' }); });
  await page.route('**/api/v1/advisor-turns', route => {
    const body = route.request().postDataJSON();
    expect(route.request().headers()['idempotency-key']).toBeTruthy();
    expect(body).toEqual(turns === 0 ? { text: '跑步鞋' } :
      { text: '前两双，最多300元，不用券', previousSnapshotId: snapshotId });
    turns++;
    return ok(route, { sessionId: 's', snapshotId, turn: turns, visual: false,
      products: turns === 1 ? products : products.slice(0, 1), selected: turns === 1 ? [] : products,
      filters: turns === 1 ? {} : { coupons: false, maxMinor: 30000 } });
  });
  await page.goto('/?advisor=1');
  await page.getByLabel('邮箱').fill('advisor@example.test');
  await page.getByLabel('密码').fill('test-only');
  await page.getByRole('button', { name: '登录并预览' }).click();
  await page.getByLabel('搜款要求').fill('跑步鞋');
  await page.getByRole('button', { name: '搜款', exact: true }).click();
  await expect(page.getByText('第 2 款')).toBeVisible();
  await page.getByLabel('搜款要求').fill('前两双，最多300元，不用券');
  await page.getByRole('button', { name: '发送' }).click();
  await expect(page.getByText('高 ¥112.89')).toBeVisible();
  await expect(page.getByText('超预算 ¥49')).toBeVisible();
  await page.getByRole('button', { name: '仅预览' }).first().click();
  await expect(page.getByText('仅本机预览，未保存搭配。')).toBeVisible();
  expect(saves).toBe(0);
  await page.getByRole('button', { name: '收藏到待购' }).first().click();
  await expect(page.getByText('已存入待购')).toBeVisible();
  expect(saves).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('an interrupted entry module retries before sign-in', async ({ page }) => {
  let tries = 0;
  await page.route('**/assets/index-*.js', route => ++tries === 1 ? route.abort('connectionreset') : route.continue());
  await page.goto('/?advisor=1');
  await expect(page.getByLabel('邮箱')).toBeVisible({ timeout: 8000 });
  expect(tries).toBe(2);
});

test('the standard wardrobe opens search without special links', async ({ page }) => {
  const ok = (route: Route, data: unknown) => route.fulfill({ json: { success: true, requestId: 'test', data, error: null } });
  await page.route('**/api/v1/auth/login', route => ok(route, member('session', 'refresh')));
  await page.route('**/api/v1/outfits/suggestions', route => ok(route, { slots: [], reasons: [], missing: [] }));
  await page.goto('/');
  await page.getByRole('button', { name: '登录衣橱' }).click();
  await page.getByLabel('邮箱').fill('advisor@example.test');
  await page.getByLabel('密码').fill('test-only');
  await page.getByRole('button', { name: '登录并预览' }).click();
  await page.getByRole('button', { name: '拍照搜款' }).click();
  await expect(page.getByLabel('搜款要求')).toBeVisible();
  await page.getByRole('button', { name: '我的衣橱' }).click();
  await expect(page.getByRole('button', { name: '管理衣物' })).toBeVisible();
});

test('camera hands the original photo to local search without uploading it for recognition', async ({ page }) => {
  const ok = (route: Route, data: unknown) => route.fulfill({ json: { success: true, requestId: 'test', data, error: null } });
  await page.route('**/api/v1/auth/login', route => ok(route, member('session', 'refresh')));
  await page.route('**/api/v1/outfits/suggestions', route => ok(route, { slots: [], reasons: [], missing: [] }));
  const uploads: string[] = [];
  page.on('request', request => {
    if (/\/api\/v1\/(assets\/images|wardrobe\/recognitions)/.test(request.url())) uploads.push(request.method());
  });
  await page.goto('/');
  await page.getByRole('button', { name: '拍照比价' }).click();
  await page.getByLabel('邮箱').fill('advisor@example.test');
  await page.getByLabel('密码').fill('test-only');
  await page.getByRole('button', { name: '登录并预览' }).click();
  await page.getByLabel('从相册选择').setInputFiles('src/assets/jacket.webp');
  await page.getByRole('button', { name: '用这张图搜相似款' }).click();
  const image = page.getByAltText('待搜图片');
  await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await page.getByRole('button', { name: '中央区域' }).click();
  await expect(page.getByRole('button', { name: '搜款', exact: true })).toBeEnabled();
  expect(uploads).toHaveLength(0);
  await page.getByRole('button', { name: '我的衣橱' }).click();
  await expect(page.getByRole('button', { name: '待购清单' })).toBeEnabled();
});
