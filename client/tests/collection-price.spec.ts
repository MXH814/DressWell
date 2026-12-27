import { expect, test } from '@playwright/test';
import { button, ok, setup, shirt, spec } from './collection';

test('a changed candidate and a saved look use their own verified color and size', async ({ page }) => {
  const requests: string[] = [];
  const changed = { ...shirt, spec: { ...spec, variantId: 'grey-l', color: '灰色', size: 'L' } };
  await setup(page);
  await page.route('**/purchase-candidates/shirt', route => ok(route, changed));
  await page.route('**/price-comparisons', route => {
    const { variantId, couponMode } = route.request().postDataJSON();
    requests.push(variantId);
    return ok(route, { variantId, couponMode, validPlatformCount: 1, mode: 'single_platform',
      validQuotes: [{ quoteId: 'q1', variantId, platform: 'platform_a', shopName: '测试店',
        sourceUrl: 'https://example.test/store', currency: 'CNY', evidence: 'verified', verifiedAt: '2026-12-01T12:00:00Z',
        listPriceMinor: 15900, discountMinor: 0, shippingMinor: 800, payableMinor: 16700, exclusionReasons: [] }],
      excludedQuotes: [], evidenceMode: 'verified_snapshot' });
  });
  await button(page, '待购清单').click();
  await page.getByText('白衬衫').click();
  await button(page, '查这个色码的价格').click();
  await expect(page.locator('.payable strong')).toHaveText('¥167');
  await expect(page.getByText('报价编号 q1')).toHaveCount(0);
  await expect(button(page, '灰色 L')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /返回待购款/ }).click();
  await button(page, '打开已保存搭配').click();
  await page.getByText('面试').click();
  await button(page, '按保存时的规格查价').click();
  await expect(page.locator('.payable strong')).toHaveText('¥167');
  await expect(button(page, '白色 M')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /返回搭配详情/ }).click();
  await expect(page.locator('.pieces')).toContainText('白色 · M');
  expect(requests).toEqual(['grey-l', spec.variantId]);
});

test('manual color and size never trigger a comparison on their own', async ({ page }) => {
  await setup(page);
  await page.route('**/purchase-candidates/shirt', route => ok(route,
    { ...shirt, spec: { ...spec, variantId: null, verification: 'unverified' } }));
  await button(page, '待购清单').click();
  await page.getByText('白衬衫').click();
  await expect(page.getByText(/已核实/)).toHaveCount(0);
  await expect(page.getByText(/待核实/)).toBeVisible();
  await expect(button(page, '查这个色码的价格')).toHaveCount(0);
});
