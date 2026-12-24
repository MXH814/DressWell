import { test, expect, type Page, type Route } from '@playwright/test';
import { member } from './member';

const item = { itemId: 'coat-1', title: '短夹克', category: 'outerwear', wearability: 'wearable', image: null };
const success = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, json: { success: true, data, error: null, requestId: 'test' } });
const fail = (route: Route) => route.fulfill({ status: 503, json: { success: false, data: null, error: { code: 'SERVICE_UNAVAILABLE' } } });

async function enter(page: Page) {
  await page.route('**/api/v1/auth/login', route => success(route, member('demo', 'refresh')));
  await page.route('**/api/v1/outfits/suggestions', route => success(route, { slots: [], missing: [], reasons: [] }));
  await page.goto('/');
  await page.getByRole('button', { name: '我的鞋柜' }).click();
  await page.getByText('连接个人衣橱').click();
  await page.getByLabel('邮箱').fill('test@example.test');
  await page.getByLabel('密码').fill('test-only');
  await page.getByText('登录并预览').click();
  await page.getByText('管理衣物').click();
}

test('retries an expired create with the same body and idempotency key', async ({ page }) => {
  const writes: { body: string | null; key: string; authorization: string }[] = [];
  await page.route('**/api/v1/auth/refresh', route => success(route, member('new', 'rotated')));
  await page.route('**/api/v1/wardrobe/items**', route => {
    const req = route.request();
    if (req.method() === 'GET') return success(route, { items: [], total: 0 });
    const headers = req.headers();
    writes.push({ body: req.postData(), key: headers['idempotency-key'], authorization: headers.authorization });
    if (writes.length === 1) return route.fulfill({
      status: 401, json: { success: false, error: { code: 'TOKEN_EXPIRED' } },
    });
    return success(route, item, 201);
  });
  await enter(page);
  await page.getByText('＋ 登记衣物').click();
  await page.getByLabel('名称').fill(item.title);
  await page.getByLabel('类别').selectOption(item.category);
  await page.getByText('保存衣物').click();
  await expect(page.getByRole('status')).toContainText('已保存');
  expect(writes).toHaveLength(2);
  expect(writes[0].key).toBeTruthy();
  expect(writes[0].body).toContain(item.title);
  expect(writes[0].authorization).toBe('Bearer demo');
  expect(writes[1]).toEqual({ ...writes[0], authorization: 'Bearer new' });
});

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

for (const insertion of ['first', 'last']) {
  test('paging after creation when the server places the new item ' + insertion, async ({ page }) => {
    const records = Array.from({ length: 21 }, (_, i) => ({
      ...item, itemId: 'id-' + (i + 1), title: '衣物 ' + (i + 1),
    }));
    const added = { ...item, itemId: 'id-22', title: '新外套' };
    const offsets: number[] = [];
    await page.route('**/api/v1/wardrobe/items**', route => {
      const request = route.request();
      if (request.method() === 'POST') {
        if (insertion === 'first') records.unshift(added);
        else records.push(added);
        return success(route, added, 201);
      }
      const query = new URL(request.url()).searchParams;
      const offset = Number(query.get('offset'));
      const limit = Number(query.get('limit'));
      offsets.push(offset);
      return success(route, { items: records.slice(offset, offset + limit), total: records.length, limit, offset });
    });
    await enter(page);
    const names = page.locator('.rack strong');
    await expect(names).toHaveCount(20);
    await page.getByText('＋ 登记衣物').click();
    await page.getByLabel('名称').fill(added.title);
    await page.getByLabel('类别').selectOption('outerwear');
    await page.getByText('保存衣物').click();
    await expect(names).toHaveCount(21);
    const more = page.getByRole('button', { name: '加载更多' });
    await more.click();
    await expect(page.getByRole('status')).toBeEmpty();
    expect(offsets).toEqual([0, 20]);
    expect((await names.allTextContents()).sort()).toEqual(records.map(record => record.title).sort());
    await expect(more).toHaveCount(0);
  });
}

test('retries a failed page at the same offset and counts raw rows before deduplication', async ({ page }) => {
  const offsets: number[] = [];
  const second = { ...item, itemId: 'second', title: '衬衫' };
  const third = { ...item, itemId: 'third', title: '风衣' };
  await page.route('**/api/v1/wardrobe/items**', route => {
    const offset = Number(new URL(route.request().url()).searchParams.get('offset'));
    offsets.push(offset);
    if (offsets.length === 2) return fail(route);
    const items = offset === 0 ? [item] : offset === 1 ? [item, second] : [third];
    return success(route, { items, offset, limit: 20, total: 4 });
  });
  await enter(page);
  const more = page.getByRole('button', { name: '加载更多' });
  await more.click();
  await expect(page.getByRole('status')).toContainText('暂时不可用');
  await expect(page.locator('.rack strong')).toHaveCount(1);
  await more.click();
  await expect(page.locator('.rack strong')).toHaveCount(2);
  await more.click();
  await expect(page.locator('.rack strong')).toHaveText(['短夹克', '衬衫', '风衣']);
  expect(offsets).toEqual([0, 1, 1, 3]);
  await expect(more).toHaveCount(0);
});
