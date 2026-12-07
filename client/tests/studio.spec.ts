import { expect, test } from '@playwright/test';

test.beforeEach(async ({page}) => { await page.goto('/'); });

test('swap changes the visible shoes and preserves the locked garment layers', async ({ page }) => {
  const model = page.getByRole('img', { name: /无脸人台/ });
  const top = model.locator('[data-slot="top"]');
  const trousers = model.locator('[data-slot="trousers"]');
  const imageOf = async (slot: typeof top) => {
    const bounds = await slot.boundingBox();
    if (!bounds) throw new Error('Garment is not visible');
    return page.screenshot({ clip: bounds });
  };
  const topBefore = await imageOf(top);
  // The pant hems overlap the shoes. Check the locked jeans image separately from the feet.
  const jeansSource = await trousers.getAttribute('href');
  const before = await model.screenshot();
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: /只换鞋/ }).click();
  await expect(model).toHaveAccessibleName(/雾灰运动鞋/);
  await expect(model.locator('[data-slot="shoes"]')).toHaveAttribute('data-id','sneakers');
  await expect(top).toHaveAttribute('data-id','shirt');
  await expect(trousers).toHaveAttribute('data-id','jeans');
  expect(await trousers.getAttribute('href')).toBe(jeansSource);
  expect((await imageOf(top)).equals(topBefore)).toBe(true);
  expect((await model.screenshot()).equals(before)).toBe(false);
});

for (const status of ['暂不可穿', '已退货']) {
  test(status + ' is excluded and the empty result keeps the outfit', async ({ page }) => {
    await page.getByRole('button', { name:'我的鞋柜' }).click();
    await page.getByLabel('雾灰运动鞋状态').selectOption({ label:status });
    await page.getByRole('button', { name:'完成' }).click();
    await page.getByRole('button', { name:/只换鞋/ }).click();
    await expect(page.getByRole('status')).toContainText('暂无可替换的鞋');
    await expect(page.getByRole('img', { name:/无脸人台/ })).toHaveAccessibleName(/黑色乐福鞋/);
    await page.getByRole('button', { name:'我的鞋柜' }).click();
    await page.getByLabel('雾灰运动鞋状态').selectOption({ label:'可穿' });
    await page.getByRole('button', { name:'完成' }).click();
    await page.getByRole('button', { name:/只换鞋/ }).click();
    await expect(page.getByRole('status')).toContainText('已换上雾灰运动鞋');
  });
}
