import { expect, test, type Page, type Route } from '@playwright/test';
import { member } from './member';

const styleCode = 'AB + 01';
const product = { productId: 'coat', styleCode, title: '通勤夹克', brand: '松林' };
const variants = [
  { variantId: 'black', color: '黑色', size: 'M' },
  { variantId: 'grey', color: '灰色', size: 'M' },
];
const quote = {
  quoteId: 'a', variantId: 'black', platform: 'platform_a', shopName: '甲店', currency: 'CNY',
  listPriceMinor: 15900, shippingMinor: 0, discountMinor: 1000, payableMinor: 14900,
  verifiedAt: '2026-12-25T01:00:00Z', sourceUrl: 'https://example.com/shop', evidence: 'verified', exclusionReasons: [],
};
const result = {
  variantId: 'black', couponMode: 'eligible_only', evidenceMode: 'verified_snapshot', mode: 'single_platform',
  validPlatformCount: 1, validQuotes: [quote], excludedQuotes: [],
};
const ok = (route: Route, data: unknown) => route.fulfill({ json: { success: true, data } });
const fail = (route: Route, status: number) => route.fulfill({ status, json: { success: false, error: { code: 'UNAVAILABLE' } } });

async function openPrices(page: Page) {
  await page.route('**/auth/login', route => ok(route, member('member-access', 'member-refresh')));
  await page.route('**/outfits/suggestions', route => ok(route, { slots: [], missing: [], reasons: ['个人搭配'] }));
  await page.route('**/catalog/products/coat', route => ok(route, { ...product, variants }));
  await page.goto('/#demo');
  await page.getByRole('button', { name: '我的鞋柜' }).click();
  await page.getByText('连接个人衣橱').click();
  await page.getByLabel('邮箱').fill('member@example.test');
  await page.getByLabel('密码').fill('test-only');
  await page.getByText('登录并预览').click();
  await page.getByText('同款比价').click();
  await page.getByLabel('搜索商品').fill(styleCode);
  await page.getByText('搜索', { exact: true }).click();
}

test('a member selects a match, checks price sources and clears obsolete results', async ({ page }) => {
  await page.route('**/catalog/products?*', route => {
    const query = new URL(route.request().url()).searchParams;
    const offset = Number(query.get('offset'));
    const code = query.get('styleCode');
    if (code === '未知') return ok(route, { styleCode: code, offset, total: 0, items: [] });
    expect(code).toBe(styleCode);
    const other = { ...product, productId: 'other', brand: '另一品牌' };
    return ok(route, { styleCode, offset, total: 2, items: [offset ? product : other] });
  });
  await page.route('**/price-comparisons', route => {
    expect(route.request().headers().authorization).toBe('Bearer member-access');
    const { variantId, couponMode } = route.request().postDataJSON();
    if (variantId === 'grey') return ok(route, { ...result, variantId, couponMode, mode: 'no_valid_quotes',
      validPlatformCount: 0, validQuotes: [], excludedQuotes: [{ ...quote, payableMinor: null, verifiedAt: null,
        listPriceMinor: null, discountMinor: 0, exclusionReasons: ['variant_mismatch', 'expired', 'source_unverified', 'price_unverified'] }] });
    const other = { ...quote, quoteId: 'b', shopName: '乙店', listPriceMinor: 15500, discountMinor: 0, payableMinor: 15500 };
    const validQuotes = couponMode === 'eligible_only' ? [quote, other] : [other, { ...quote, discountMinor: 0, payableMinor: 15900 }];
    return ok(route, { ...result, couponMode, validQuotes });
  });
  await openPrices(page);
  await page.getByText('加载更多').click();
  await page.getByLabel('匹配商品').selectOption('coat');
  await page.getByText('黑色 M').click();
  await expect(page.getByText(/仅一个平台/)).toBeVisible();
  const prices = page.locator('.payable strong');
  await expect(prices).toHaveText(['¥149', '¥155']);
  await expect(page.getByRole('link', { name: /甲店/ })).toHaveAttribute('href', quote.sourceUrl);
  await page.getByLabel('计算可用券').uncheck();
  await expect(prices).toHaveText(['¥155', '¥159']);
  await page.getByText('灰色 M').click();
  await expect(page.getByText('暂无有效报价')).toBeVisible();
  await expect(prices).toHaveCount(0);
  await expect(page.getByText(/已失效、来源待核实、标价待核实/)).toBeVisible();
  await expect(page.getByText('标价 待核实')).toBeVisible();
  await expect(page.getByText('优惠 ¥0 · 运费 ¥0')).toBeVisible();
  await page.getByLabel('搜索商品').fill('未知');
  await expect(page.locator('details')).toHaveCount(0);
  await page.getByLabel('搜索商品').press('Enter');
  await expect(page.getByRole('status')).toContainText('未找到');
  await expect(page.getByLabel('搜索商品')).toHaveValue('未知');
  await page.getByText('返回试搭').click();
  await expect(page.getByText('个人搭配')).toBeVisible();
});

test('excluded quotes keep known shipping or discount without ranking another platform', async ({ page }) => {
  await page.route('**/catalog/products?*', route => ok(route, { styleCode, total: 1, offset: 0, items: [product] }));
  const excluded = { ...quote, platform: 'platform_b', payableMinor: null };
  await page.route('**/price-comparisons', route => ok(route, { ...result, excludedQuotes: [
    { ...excluded, quoteId: 'b', shopName: '乙店', shippingMinor: 800, discountMinor: null, exclusionReasons: ['coupon_unverified'] },
    { ...excluded, quoteId: 'c', shopName: '丙店', shippingMinor: null, discountMinor: 1000, exclusionReasons: ['shipping_unverified'] },
  ] }));
  await openPrices(page);
  await page.getByText('黑色 M').click();
  await page.locator('summary').click();
  const rows = page.locator('details li');
  const shipping = rows.filter({ hasText: '乙店' });
  const discount = rows.filter({ hasText: '丙店' });
  await expect(shipping.getByText('优惠 待核实 · 运费 ¥8')).toBeVisible();
  await expect(shipping).toContainText('用券资格待核实');
  await expect(discount.getByText('优惠 ¥10 · 运费 待核实')).toBeVisible();
  await expect(discount).toContainText('运费待核实');
  await expect(page.getByText(/仅一个平台/)).toBeVisible();
  await expect(page.locator('.payable strong')).toHaveText(['¥149']);
  await expect(page.locator('details')).not.toContainText('到手价');
});

test('P06 keeps unknown costs out of ranking and shows zero discount when coupons are off', async ({ page }) => {
  await page.route('**/catalog/products?*', route => ok(route, { styleCode, total: 1, offset: 0, items: [product] }));
  await page.route('**/price-comparisons', route => {
    const { couponMode } = route.request().postDataJSON();
    const coupons = couponMode === 'eligible_only';
    const low = { ...quote, quoteId: 'b', platform: 'platform_b', shopName: '乙店', listPriceMinor: 13900,
      shippingMinor: null, discountMinor: coupons ? null : 0, payableMinor: null,
      exclusionReasons: coupons ? ['shipping_unverified', 'coupon_unverified'] : ['shipping_unverified'] };
    const valid = coupons ? quote : { ...quote, discountMinor: 0, payableMinor: 15900 };
    return ok(route, { ...result, couponMode, validQuotes: [valid], excludedQuotes: [low] });
  });
  await openPrices(page);
  await page.getByText('黑色 M').click();
  await page.locator('summary').click();
  const row = page.locator('details li');
  await expect(row).toContainText('标价 ¥139');
  await expect(row).toContainText('优惠 待核实 · 运费 待核实');
  await expect(row).toContainText('运费待核实、用券资格待核实');
  await expect(page.locator('.payable strong')).toHaveText(['¥149']);
  await page.getByLabel('计算可用券').uncheck();
  await expect(page.locator('.payable strong')).toHaveText(['¥159']);
  await page.locator('summary').click();
  await expect(row.getByText('优惠 ¥0 · 运费 待核实')).toBeVisible();
  await expect(row.getByText('黑色 M · 运费待核实', { exact: true })).toBeVisible();
  await expect(row).not.toContainText('用券资格待核实');
});

test('refresh rejects stale prices and never falls back to local samples on failure or expiry', async ({ page }) => {
  await page.route('**/catalog/products?*', route => ok(route, { styleCode, total: 1, offset: 0, items: [product] }));
  let requests = 0;
  await page.route('**/price-comparisons', route => {
    requests++;
    if (requests === 1) return ok(route, result);
    if (requests === 2) return fail(route, 503);
    if (requests === 3) return ok(route, { ...result, variantId: 'grey' });
    if (requests === 4) return ok(route, { ...result, evidenceMode: 'acceptance_fixture', mode: 'cross_platform',
      validPlatformCount: 2, validQuotes: [{ ...quote, evidence: 'simulated' },
        { ...quote, evidence: 'simulated', platform: 'platform_b', quoteId: 'b' }] });
    return fail(route, 401);
  });
  await openPrices(page);
  await page.getByText('黑色 M').click();
  await expect(page.getByText('最低到手价')).toBeVisible();
  const refresh = page.getByText('刷新报价');
  await refresh.click();
  await expect(page.getByRole('status')).toContainText('查询失败');
  await expect(page.getByText('最低到手价')).toHaveCount(0);
  await expect(page.getByText('课程模拟数据')).toHaveCount(0);
  await refresh.click();
  await expect(page.getByRole('status')).toContainText('不符');
  await expect(page.getByText('最低到手价')).toHaveCount(0);
  await refresh.click();
  await expect(page.getByText('课程模拟数据')).toBeVisible();
  await expect(page.getByText(/跨平台比价 · 2/)).toBeVisible();
  await refresh.click();
  await expect(page.getByLabel('邮箱')).toHaveValue('');
  await expect(page.getByText('最低到手价')).toHaveCount(0);
});
