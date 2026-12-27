import { expect, test } from '@playwright/test';
import { button, checkWidth, fail, jeans, list, login, look, ok, setup, shirt, shoes, spec, summary } from './collection';

test('selects a verified variant, retries a lost save once and restores the saved pieces after a fresh login', async ({ page }) => {
  await setup(page);
  const product = { productId: 'p1', styleCode: spec.styleCode, title: shirt.title, category: shirt.category, brand: '山光' };
  await page.route('**/catalog/products?*', route => {
    const code = new URL(route.request().url()).searchParams.get('styleCode');
    return ok(route, { styleCode: code, ...list(code === spec.styleCode ? [product] : []) });
  });
  await page.route('**/catalog/products/p1', route => ok(route, { ...product, variants: [spec] }));
  await page.route('**/purchase-candidates', route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({ title: shirt.title, category: 'top', sourceUrl: shirt.sourceUrl,
      spec: { variantId: spec.variantId } });
    expect(route.request().headers()['idempotency-key']).toBeTruthy();
    return ok(route, shirt, 201);
  });
  const keys: string[] = [];
  await page.route('**/api/v1/outfits', route => {
    const req = route.request();
    expect(req.headers().authorization).toBe('Bearer member-access');
    expect(req.postDataJSON()).toEqual({ occasion: '面试', manualConditions: ['需要步行'],
      slots: look.slots.map(({ position, locked, source }) => ({ position, locked, source })) });
    keys.push(req.headers()['idempotency-key']);
    return keys.length === 1 ? route.abort('connectionreset') : ok(route, look, 201);
  });
  await button(page, '待购清单').click();
  await page.getByText('添加待购款', { exact: false }).click();
  await page.getByLabel('商品链接').fill(shirt.sourceUrl);
  await page.getByLabel('搜索商品', { exact: true }).fill('查不到');
  await button(page, '查找商品').click();
  await expect(page.getByRole('status')).toContainText('没找到');
  await expect(page.getByLabel('搜索商品', { exact: true })).toHaveValue('查不到');
  await page.getByLabel('搜索商品', { exact: true }).fill(spec.styleCode);
  await button(page, '查找商品').click();
  await page.getByLabel('选择商品').selectOption('p1');
  await button(page, '白色 M').click();
  await checkWidth(page);
  await button(page, '保存待购款').click();
  await expect(page.getByRole('link', { name: /查看原商品/ })).toHaveAttribute('href', shirt.sourceUrl);
  await button(page, '用我的衣物试搭').click();
  await expect(page.getByText('已退的鞋')).toHaveCount(0);
  await expect(page.getByText('晾晒中')).toHaveCount(0);
  await expect(page.getByText('旧衬衫')).toHaveCount(0);
  await page.getByLabel('场合').fill('面试');
  await page.getByLabel('搭配条件').fill('需要步行');
  await checkWidth(page);
  await button(page, '保存这套搭配').click();
  await expect(page.getByRole('status')).toContainText('连接失败');
  await expect(page.getByLabel('场合')).toHaveValue('面试');
  await button(page, '保存这套搭配').click();
  await expect(page.getByText('保存的单品')).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);

  await page.goto('/');
  await button(page, '退出登录').click();
  await login(page);
  await button(page, '已保存搭配').click();
  await expect(page.getByRole('button', { name: /面试/ })).toHaveCount(1);
  await page.getByRole('button', { name: /面试/ }).click();
  await expect(page.locator('.pieces li')).toHaveCount(3);
  await expect(page.locator('.pieces')).toContainText('保存时规格 · 白色 · M · 已核实');
  await expect(page.locator('.pieces')).toContainText('候选 · 待购');
  await expect(page.locator('.pieces')).toContainText('牛仔裤');
  await expect(page.locator('.pieces')).toContainText('帆布鞋');
  await expect(page.getByText('需要步行')).toBeVisible();
  await checkWidth(page);
});

test('uploads a screenshot only once and keeps manual sizes unverified across create retries', async ({ page }) => {
  await setup(page);
  let uploads = 0;
  const keys: string[] = [];
  await page.route('**/assets/images/upload-url', route => {
    expect(route.request().postDataJSON().sourceType).toBe('candidate_screenshot');
    return ok(route, { assetId: 'asset1', uploadTarget: { method: 'PUT', uploadUrl: 'https://files.example.test/upload', headers: {} } }, 201);
  });
  await page.route('https://files.example.test/upload', route => {
    expect(route.request().headers().authorization).toBeUndefined();
    uploads++;
    return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.route('**/assets/images/asset1/complete', route => ok(route, { assetId: 'asset1', uploadStatus: 'uploaded' }));
  await page.route('**/purchase-candidates', route => {
    const body = route.request().postDataJSON();
    expect(body).toEqual({ title: '白衬衫', category: 'top', sourceUrl: null, screenshotAssetId: 'asset1', spec: { size: 'L' } });
    keys.push(route.request().headers()['idempotency-key']);
    if (keys.length === 1) return fail(route);
    return ok(route, { ...shirt, sourceUrl: null, screenshot: { assetId: 'asset1', signedUrl: null, expiresAt: null },
      spec: { styleCode: null, size: 'L', color: null, verification: 'unverified', variantId: null } }, 201);
  });
  await button(page, '待购清单').click();
  await page.getByText(/添加待购款/).click();
  await page.getByLabel('衣物名称').fill(shirt.title);
  await page.getByLabel('尺码', { exact: true }).fill('L');
  await button(page, '保存待购款').click();
  await expect(page.getByRole('status')).toContainText('截图');
  await page.getByLabel('商品截图').setInputFiles('src/assets/shirt.webp');
  await button(page, '保存待购款').click();
  await expect(page.getByRole('status')).toContainText('暂时不可用');
  await button(page, '保存待购款').click();
  await expect(page.getByText(/L · 待核实/)).toBeVisible();
  expect(uploads).toBe(1);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  await expect(button(page, '尺码对照')).toHaveCount(0);
  await checkWidth(page);
});

test('preserves other measurements, separates fit from interview advice and refuses a mismatched comparison', async ({ page }) => {
  await setup(page);
  const unchanged = { dimension: 'body_length', value: 645, unit: 'mm', basis: 'garment', form: 'length' };
  const width = { dimension: 'chest', value: 57, unit: 'cm', basis: 'garment', form: 'flat_width' };
  const chest = { ...width, value: 114, form: 'circumference' };
  const readable = { dimension: 'chest', status: 'comparable', reference: width, target: chest, deltaCm: 0,
    reason: '平铺宽度乘二换算为围度，统一为厘米后用商品减旧衣。' };
  await page.route('**/wardrobe/items/old/measurements', route => {
    if (route.request().method() === 'GET') return ok(route, { items: [unchanged] });
    const body = route.request().postDataJSON();
    expect(route.request().method()).toBe('PUT');
    expect(body.items).toEqual([unchanged, width]);
    return ok(route, body);
  });
  let round = 0;
  await page.route('**/size-comparisons', route => {
    expect(route.request().postDataJSON()).toEqual({ itemId: 'old', variantId: spec.variantId });
    const result = { itemId: 'old', variantId: spec.variantId, dimensions: [readable], tryOnNotes: [] };
    round++;
    if (round === 1) return ok(route, result);
    if (round === 2) return ok(route, { ...result, tryOnNotes: ['请叠穿再试。', '透光性请靠窗确认。'] });
    if (round === 3) return ok(route, { ...result, tryOnNotes: ['请叠穿再试。'], dimensions: [
      { ...readable, target: { ...chest, basis: 'body' }, status: 'incomparable', deltaCm: null, reason: '人体尺寸无法直接比较。' },
      { dimension: 'shoulder', status: 'missing', deltaCm: null, reason: '旧衣缺少该项记录。',
        reference: null, target: { ...unchanged, dimension: 'shoulder' } },
    ] });
    return ok(route, { ...result, variantId: 'other' });
  });
  await button(page, '已保存搭配').click();
  await page.getByRole('button', { name: /面试/ }).click();
  await button(page, '对照保存时的尺码').click();
  await page.getByLabel('合身的旧衣').selectOption('old');
  await button(page, '编辑旧衣尺寸').click();
  await page.getByText(/添加尺寸/).click();
  await page.getByLabel('数值 2').fill('57');
  await checkWidth(page);
  await button(page, '保存旧衣尺寸').click();
  const compare = button(page, '对照这件旧衣');
  await compare.click();
  await expect(page.getByText(/一致 · 相差 0 cm/)).toBeVisible();
  await expect(page.getByText(/平铺宽度乘二/)).toBeVisible();
  await expect(page.getByText('57 cm × 2 = 114 cm')).toBeVisible();
  await expect(page.getByText(/肩宽、袖长待核对/)).toBeVisible();
  await expect(page.getByRole('complementary')).toContainText('透光性待确认');
  await compare.click();
  await expect(page.getByRole('complementary')).toContainText('靠窗');
  await expect(page.getByText(/透光性/)).toHaveCount(1);
  await compare.click();
  await expect(page.getByRole('complementary')).toContainText('叠穿');
  await expect(page.getByRole('complementary')).toContainText('透光性待确认');
  await expect(page.getByText('胸围 · 不可比较')).toBeVisible();
  await expect(page.getByText('肩宽 · 待补充')).toBeVisible();
  await expect(page.getByText(/相差 0/)).toHaveCount(0);
  await compare.click();
  await expect(page.getByRole('status')).toContainText('不符');
  await expect(page.getByText('尺寸结果')).toHaveCount(0);
});

test('keeps the first page after a network failure, de-duplicates by id and never displays another look', async ({ page }) => {
  await setup(page);
  let tries = 0;
  const first = Array.from({ length: 9 }, (_, i) => ({ ...summary, outfitId: 'a-' + i, occasion: '通勤 ' + i }));
  await page.route('**/outfits?*', route => {
    const offset = Number(new URL(route.request().url()).searchParams.get('offset'));
    if (!offset) return ok(route, { ...list(first), total: 11 });
    expect(offset).toBe(9);
    return ++tries === 1 ? fail(route) : ok(route, { ...list([first[8], summary]), total: 11, offset });
  });
  let calls = 0;
  await page.route('**/outfits/look-1', route => {
    if (++calls === 1) return ok(route, { ...look, outfitId: 'unrelated' });
    if (calls === 2) return ok(route, { ...look, slots: [{ ...look.slots[0], candidateState: undefined }] });
    return fail(route, 401, 'UNAUTHENTICATED');
  });
  await button(page, '已保存搭配').click();
  await button(page, '加载更多').click();
  await expect(page.getByRole('status')).toContainText('暂时不可用');
  await button(page, '加载更多').click();
  await expect(page.getByRole('button', { name: /通勤/ })).toHaveCount(9);
  const choose = page.getByRole('button', { name: /面试/ });
  await choose.click();
  await expect(page.getByRole('status')).toContainText('不匹配');
  await choose.click();
  await expect(page.getByRole('status')).toContainText('缺失');
  await expect(page.getByText('白衬衫')).toHaveCount(0);
  await choose.click();
  await expect(page.getByLabel('邮箱')).toBeVisible();
  await expect(page.getByText(/通勤 1/)).toHaveCount(0);
});

test('edits manual fields without keeping an old verification or overwriting a saved snapshot', async ({ page }) => {
  await setup(page);
  const edited = { ...shirt, spec: { ...spec, variantId: null, size: 'L', verification: 'unverified' } };
  await page.route('**/purchase-candidates/shirt', route => {
    if (route.request().method() === 'GET') return ok(route, shirt);
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON().spec).toEqual({ styleCode: spec.styleCode, color: spec.color, size: 'L' });
    return ok(route, edited);
  });
  await button(page, '待购清单').click();
  await page.getByText('白衬衫').click();
  await button(page, '编辑待购款').click();
  await page.getByLabel('尺码', { exact: true }).fill('L');
  await button(page, '保存待购款').click();
  await expect(page.getByText(/L · 待核实/)).toBeVisible();
  await expect(button(page, '尺码对照')).toHaveCount(0);
  await page.getByRole('button', { name: /待购清单/ }).click();
  await page.getByRole('button', { name: /返回试搭/ }).click();
  await button(page, '已保存搭配').click();
  await page.getByText('面试').click();
  await expect(page.getByText(/保存时规格 · 白色 · M · 已核实/)).toBeVisible();
});

test('does not silently drop a preview item on a later wardrobe page', async ({ page }) => {
  await setup(page);
  const pieces = [ { itemId: 'old', category: 'top', title: '旧衬衫' }, { itemId: 'pants', category: 'bottom', title: '牛仔裤' },
    { itemId: 'shoes', category: 'shoes', title: '帆布鞋' } ].map(i => ({ ...i, wearability: 'wearable', image: null }));
  await page.route('**/wardrobe/items?*', route => {
    const offset = Number(new URL(route.request().url()).searchParams.get('offset'));
    return ok(route, { ...list(pieces.slice(offset, offset + 2)), offset, total: 3 });
  });
  await button(page, '保存当前搭配').click();
  await expect(page.getByText(/鞋履尚未加载/)).toBeVisible();
  await expect(button(page, '保存这套搭配')).toBeDisabled();
  await button(page, '加载更多').click();
  await expect(button(page, '保存这套搭配')).toBeEnabled();
  await expect(page.getByRole('group', { name: '本套单品' })).toContainText('帆布鞋');
  await page.getByRole('button', { name: /返回试搭/ }).click();
  await expect(page.getByText('原搭配')).toBeVisible();
});

test('a missing shoe is identified, and unavailable items cannot be saved silently', async ({ page }) => {
  await setup(page);
  await page.route('**/wardrobe/items?*', route => ok(route, list([jeans, { ...shoes, wearability: 'unavailable' }])));
  await button(page, '待购清单').click();
  await page.getByText('白衬衫').click();
  await button(page, '用我的衣物试搭').click();
  await expect(page.getByText(/暂无可穿的鞋履/)).toBeVisible();
  await expect(page.locator('.wardrobe-grid')).not.toContainText('帆布鞋');
  await expect(button(page, '保存这套搭配')).toBeDisabled();
  await button(page, '移除不可用的位置').click();
  await expect(button(page, '保存这套搭配')).toBeEnabled();
  await checkWidth(page);
});
