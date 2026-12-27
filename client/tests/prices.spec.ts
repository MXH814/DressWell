import { test, expect } from '@playwright/test';

test('filters by size, updates coupon order and keeps the original outfit', async ({ page }) => {
  await page.goto('/#demo');
  await page.getByRole('button', { name: /只换鞋/ }).click();
  await page.getByRole('button', { name: '同款比价' }).click();
  await expect(page.getByText('课程模拟数据')).toBeVisible();
  const offers = page.getByRole('list', { name: '有效报价' }).getByRole('listitem');
  await expect(offers).toHaveCount(2);
  await expect(offers.first()).toContainText('平台 B');
  await expect(offers.first()).toContainText('¥159');
  await expect(offers.last()).toContainText('¥167');
  await expect(offers.last()).toBeInViewport();
  await page.getByLabel('计算可用券').uncheck();
  await expect(offers.first()).toContainText('平台 A');
  await page.getByLabel('计算可用券').check();
  await page.locator('summary').click();
  await expect(page.getByText(/用券资格待核实/)).toBeVisible();
  await page.getByText('黑色 L', { exact: true }).click();
  await expect(page.getByText(/平台内比价/)).toBeVisible();
  await expect(offers).toHaveCount(2);
  await page.getByText('灰色 M', { exact: true }).click();
  await expect(page.getByText('暂无有效报价')).toBeVisible();
  await expect(offers).toHaveCount(0);
  await expect(page.getByText(/灰色 M · 缺货/)).toBeVisible();
  await page.getByText(/返回试搭/).click();
  await expect(page.getByRole('img', { name: /无脸人台/ })).toHaveAccessibleName(/雾灰运动鞋/);
});

test('a failed style search retains input and removes stale results', async ({ page }) => {
  await page.goto('/#demo');
  await page.getByRole('button', { name: '同款比价' }).click();
  const code = page.getByRole('textbox', { name: '搜索商品' });
  await code.fill('NONE');
  await page.getByText('搜索').click();
  await expect(page.getByRole('status')).toContainText('未找到');
  await expect(code).toHaveValue('NONE');
  await expect(page.getByText('最低到手价')).toHaveCount(0);
  await code.fill('通勤 夹克');
  await code.press('Enter');
  await expect(page.getByText('最低到手价')).toBeVisible();
  await code.fill('dw-101');
  await code.press('Enter');
  await expect(page.getByText('最低到手价')).toBeVisible();
});
