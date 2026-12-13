import { test, expect, type Page, type Route } from '@playwright/test';

const item = { itemId: 'coat-1', title: '短夹克', category: 'outerwear', wearability: 'wearable', image: null };
const success = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, json: { success: true, data, error: null, requestId: 'test' } });
const fail = (route: Route) => route.fulfill({ status: 503, json: { success: false, data: null, error: { code: 'SERVICE_UNAVAILABLE' } } });

async function enter(page: Page) {
  await page.route('**/api/v1/auth/login', route => success(route, { accessToken: 'demo', refreshToken: 'refresh' }));
  await page.route('**/api/v1/outfits/suggestions', route => success(route, { slots: [], missing: [], reasons: [] }));
  await page.goto('/');
  await page.getByRole('button', { name: '我的鞋柜' }).click();
  await page.getByText('连接个人衣橱').click();
  await page.getByLabel('邮箱').fill('test@example.test');
  await page.getByLabel('密码').fill('test-only');
  await page.getByText('登录并预览').click();
  await page.getByText('管理衣物').click();
}

test('registers with a photo, retries safely and edits the category', async ({ page }) => {
  let writes = 0;
  let uploads = 0;
  let key: string | undefined;
  await page.route('**/api/v1/wardrobe/items**', route => {
    const request = route.request();
    expect(request.headers().authorization).toBe('Bearer demo');
    if (request.method() === 'GET') return success(route, { items: [], total: 0 });
    if (request.method() === 'PATCH') {
      expect(request.postDataJSON()).toEqual({ category: 'top' });
      return success(route, { ...item, category: 'top' });
    }
    expect(request.postDataJSON()).toEqual({ category: 'outerwear', title: '短夹克', primaryAssetId: 'photo' });
    key ??= request.headers()['idempotency-key'];
    expect(key).toBeTruthy();
    expect(request.headers()['idempotency-key']).toBe(key);
    return ++writes === 1 ? fail(route) : success(route, item, 201);
  });
  await page.route('**/assets/images/upload-url', route => success(route, {
    assetId: 'photo', uploadTarget: { method: 'PUT', uploadUrl: 'https://storage.example.test/put', headers: { 'Content-Type': 'image/webp' } },
  }, 201));
  await page.route('https://storage.example.test/put', route => {
    expect(route.request().headers().authorization).toBeUndefined();
    expect(route.request().method()).toBe('PUT');
    return route.fulfill({ status: ++uploads === 1 ? 403 : 200, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.route('**/assets/images/photo/complete', route => success(route, { assetId: 'photo', uploadStatus: 'uploaded' }));
  await enter(page);
  await expect(page.getByText(/还没有衣物/)).toBeVisible();
  await page.getByText('＋ 登记衣物').click();
  await page.getByLabel('名称').fill('短夹克');
  await page.getByLabel('类别').selectOption('outerwear');
  await page.getByLabel(/照片/).setInputFiles('src/assets/shirt.webp');
  const save = page.getByText('保存衣物');
  await save.click();
  await expect(page.getByRole('status')).toContainText('照片上传失败');
  await save.click();
  await expect(page.getByRole('status')).toContainText('暂时不可用');
  await expect(page.getByLabel('名称')).toHaveValue('短夹克');
  await save.click();
  await page.getByText('短夹克', { exact: true }).click();
  await page.getByLabel('类别').selectOption('top');
  await save.click();
  await expect(page.getByText('上装 · 编辑')).toBeVisible();
  expect(uploads).toBe(2);
  expect(writes).toBe(2);
});

test('keeps unavailable clothes editable and refreshes suggestions after a change', async ({ page }) => {
  const returned = { ...item, itemId: 'returned', title: '已退夹克', wearability: 'returned' };
  await page.route('**/api/v1/wardrobe/items**', route => {
    if (route.request().method() === 'GET') return success(route, { items: [item, returned], total: 2 });
    return success(route, { ...item, ...route.request().postDataJSON() });
  });
  await enter(page);
  const wearable = page.getByRole('switch', { name: '短夹克可穿' });
  await expect(page.getByRole('switch')).toHaveCount(1);
  await expect(page.getByText('已退货')).toBeVisible();
  await wearable.click();
  await expect(wearable).not.toBeChecked();
  await wearable.click();
  await expect(wearable).toBeChecked();
  await wearable.click();
  await expect(wearable).not.toBeChecked();
  const suggestion = page.waitForRequest('**/api/v1/outfits/suggestions');
  await page.getByText('返回试搭').click();
  expect((await suggestion).postDataJSON()).toEqual({ occasion: '日常', manualConditions: [] });
});
