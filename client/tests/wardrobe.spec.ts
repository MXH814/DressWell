import { test, expect, type Page, type Route } from '@playwright/test';
import { member } from './member';

const item = { itemId: 'coat-1', title: '短夹克', category: 'outerwear', wearability: 'wearable', image: null };
const success = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, json: { success: true, data, error: null, requestId: 'test' } });
const fail = (route: Route) => route.fulfill({ status: 503, json: { success: false, data: null, error: { code: 'SERVICE_UNAVAILABLE' } } });

async function enter(page: Page) {
  await page.route('**/api/v1/auth/login', route => success(route, member('demo', 'refresh')));
  await page.route('**/api/v1/outfits/suggestions', route => success(route, { slots: [], missing: [], reasons: [] }));
  await page.goto('/#demo');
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
  await expect(page.getByRole('button', { name: /短夹克.*上装/ })).toBeVisible();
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

test('stores unique tags, preserves them on unrelated edits and explicitly clears them', async ({ page }) => {
  let stored = { ...item, sceneTags: [] as string[] };
  const patches: object[] = [];
  await page.route('**/api/v1/wardrobe/items**', route => {
    const req = route.request();
    if (req.method() === 'GET') return success(route, { items: [], total: 0 });
    const body = req.postDataJSON();
    if (req.method() === 'POST') {
      expect(body).toEqual({ title: '短夹克', category: 'outerwear', sceneTags: ['通勤', '下雨'] });
    } else {
      patches.push(body);
    }
    stored = { ...stored, ...body };
    return success(route, stored, req.method() === 'POST' ? 201 : 200);
  });
  await enter(page);
  await page.getByText('＋ 登记衣物').click();
  await page.getByLabel('名称').fill(item.title);
  await page.getByLabel('类别').selectOption('outerwear');
  const input = page.getByLabel(/场合标签/);
  await input.fill(' 通勤 ');
  await input.press('Enter');
  await input.fill('通勤');
  await page.getByRole('button', { name: '添加', exact: true }).click();
  await expect(page.getByRole('button', { name: '移除标签 通勤' })).toHaveCount(1);
  await input.fill('下雨');
  const save = page.getByText('保存衣物');
  await expect(save).toBeInViewport({ ratio: 1 });
  await save.click();
  await expect(page.getByText('通勤 · 下雨')).toBeVisible();
  const edit = page.getByText(item.title, { exact: true });
  await edit.click();
  await page.getByLabel('类别').selectOption('top');
  await save.click();
  await edit.click();
  await page.getByRole('button', { name: '移除标签 下雨' }).click();
  await page.getByRole('button', { name: '移除标签 通勤' }).click();
  await save.click();
  await expect(edit).toBeVisible();
  expect(patches).toEqual([{ category: 'top' }, { sceneTags: [] }]);
  await expect(page.locator('.tag-summary')).toHaveCount(0);
});

test('rejects tag overflow and reuses the create key only for identical retries', async ({ page }) => {
  const keys: string[] = [];
  await page.route('**/api/v1/wardrobe/items**', route => {
    const req = route.request();
    if (req.method() === 'GET') return success(route, { items: [], total: 0 });
    keys.push(req.headers()['idempotency-key']);
    const tags = req.postDataJSON().sceneTags;
    expect(tags).toHaveLength(keys.length < 3 ? 10 : 9);
    return keys.length < 3 ? fail(route) : success(route, { ...item, sceneTags: tags }, 201);
  });
  await enter(page);
  await page.getByText('＋ 登记衣物').click();
  const input = page.getByLabel(/场合标签/);
  const save = page.getByText('保存衣物');
  await input.fill('长'.repeat(33));
  await save.click();
  await expect(page.getByRole('status')).toContainText('32 个字');
  for (const tag of ['长'.repeat(32), ...Array.from({ length: 9 }, (_, i) => '条件' + i)]) {
    await input.fill(tag);
    await input.press('Enter');
  }
  await input.fill('超出上限');
  await save.click();
  await expect(page.getByRole('status')).toContainText('10 个标签');
  expect(keys).toHaveLength(0);
  await input.clear();
  for (let attempt = 0; attempt < 2; attempt++) {
    await save.click();
    await expect(page.getByRole('status')).toContainText('暂时不可用');
    await expect(page.getByRole('button', { name: /移除标签/ })).toHaveCount(10);
  }
  await page.getByRole('button', { name: '移除标签 条件0' }).click();
  await save.click();
  await expect(page.getByText(item.title, { exact: true })).toBeVisible();
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

test('editing only a tag refreshes the active commute and shows the new recommendation reason', async ({ page }) => {
  let saved = { ...item, sceneTags: ['通勤'] };
  await page.route('**/api/v1/wardrobe/items**', route => {
    const req = route.request();
    if (req.method() === 'GET') return success(route, { items: [saved], total: 1 });
    expect(req.method()).toBe('PATCH');
    expect(req.postDataJSON()).toEqual({ sceneTags: ['通勤', '下雨'] });
    saved = { ...saved, ...req.postDataJSON() };
    return success(route, saved);
  });
  await enter(page);
  await page.getByText('返回试搭').click();
  await page.route('**/api/v1/outfits/suggestions', route => {
    expect(route.request().postDataJSON()).toEqual({ occasion: '通勤', manualConditions: ['下雨'] });
    const reason = saved.sceneTags.includes('下雨') ? '短夹克标有「通勤、下雨」。' : '缺少「下雨」的标签依据。';
    return success(route, { slots: [], reasons: [reason], missing: [] });
  });
  await page.getByText('调整条件').click();
  await page.getByLabel('场合').fill('通勤');
  await page.getByLabel(/手填条件/).fill('下雨');
  await page.getByText('生成搭配').click();
  await expect(page.getByText('缺少「下雨」的标签依据。')).toBeVisible();
  await page.getByText('管理衣物').click();
  await page.getByText(item.title, { exact: true }).click();
  await page.getByLabel(/场合标签/).fill('下雨');
  await page.getByText('保存衣物').click();
  await expect(page.getByText('通勤 · 下雨')).toBeVisible();
  await page.getByText('返回试搭').click();
  await expect(page.getByText('短夹克标有「通勤、下雨」。')).toBeVisible();
});

for (const clearFirst of [false, true]) {
  test('editing after 503 can switch from ' + (clearFirst ? 'clear to preserve' : 'preserve to clear'), async ({ page }) => {
    let stored = { ...item, sceneTags: ['通勤'] };
    const patches: unknown[] = [];
    await page.route('**/api/v1/wardrobe/items**', route => {
      const req = route.request();
      if (req.method() === 'GET') return success(route, { items: [stored], total: 1 });
      expect(req.method()).toBe('PATCH');
      const body = req.postDataJSON();
      patches.push(body);
      if (patches.length === 1) return fail(route);
      stored = { ...stored, ...body };
      return success(route, stored);
    });
    await enter(page);
    const edit = page.getByText(item.title, { exact: true });
    await edit.click();
    await page.getByLabel('类别').selectOption('top');
    const remove = page.getByRole('button', { name: '移除标签 通勤' });
    const save = page.getByText('保存衣物');
    if (clearFirst) await remove.click();
    await save.click();
    await expect(page.getByRole('status')).toContainText('暂时不可用');
    if (clearFirst) await page.getByLabel(/场合标签/).fill('通勤');
    else await remove.click();
    await save.click();
    await expect(edit).toBeVisible();
    const keep = { category: 'top' };
    const clear = { category: 'top', sceneTags: [] };
    expect(patches).toEqual(clearFirst ? [clear, keep] : [keep, clear]);
    expect(stored.sceneTags).toEqual(clearFirst ? ['通勤'] : []);
    await edit.click();
    await expect(remove).toHaveCount(clearFirst ? 1 : 0);
  });
}

test('photo recognition is optional, respects edits and reuses the confirmed upload on a retry', async ({ page }) => {
  let uploads = 0;
  let saves = 0;
  await page.route('**/api/v1/wardrobe/items**', route => {
    const req = route.request();
    if (req.method() === 'GET') return success(route, { items: [], total: 0 });
    expect(req.postDataJSON()).toEqual({ title: '我的夹克', color: '深蓝', category: 'outerwear', primaryAssetId: 'photo2' });
    return ++saves === 1 ? fail(route) : success(route, { ...item, title: '我的夹克', color: '深蓝' }, 201);
  });
  await page.route('**/assets/images/upload-url', route => success(route, {
    assetId: 'photo' + ++uploads,
    uploadTarget: { method: 'PUT', uploadUrl: 'https://storage.example.test/put', headers: {} },
  }, 201));
  await page.route('https://storage.example.test/put', route => route.fulfill({
    status: 200, headers: { 'Access-Control-Allow-Origin': '*' },
  }));
  await page.route('**/assets/images/*/complete', route => success(route, { assetId: 'photo' + uploads, uploadStatus: 'uploaded' }));
  await page.route('**/wardrobe/recognitions', route => {
    expect(route.request().postDataJSON()).toEqual({ assetId: 'photo' + uploads });
    const garment = uploads === 1 ? { title: '衬衫', color: '白色', category: 'top' } : null;
    return success(route, { garment });
  });
  await enter(page);
  await page.getByText('＋ 登记衣物').click();
  await page.getByLabel(/照片/).setInputFiles('src/assets/shirt.webp');
  expect(uploads).toBe(0);
  await page.getByLabel(/自动识别/).check();
  await expect(page.getByLabel('名称')).toHaveValue('衬衫');
  await expect(page.getByLabel('颜色')).toHaveValue('白色');
  await page.getByLabel('名称').fill('我的夹克');
  await page.getByLabel(/照片/).setInputFiles('src/assets/jeans.webp');
  await expect(page.getByRole('status')).toContainText('手动填写');
  await expect(page.getByLabel('颜色')).toHaveValue('');
  await expect(page.getByLabel('名称')).toHaveValue('我的夹克');
  await page.getByLabel('类别').selectOption('outerwear');
  await page.getByLabel('颜色').fill('深蓝');
  await page.getByText('保存衣物').click();
  await expect(page.getByRole('status')).toContainText('暂时不可用');
  await page.getByText('保存衣物').click();
  await expect(page.getByRole('status')).toContainText('已保存');
  expect(uploads).toBe(2);
});
