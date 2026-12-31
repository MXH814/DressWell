import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

// Keep the locked SVG layers on the same raster path before and after the shoe repaint.
test.use({ launchOptions: { args: ['--disable-gpu-rasterization'] } });

test.beforeEach(async ({page}) => { await page.goto('/#demo'); });

async function captureOutfit(page: Page, name: string) {
  const model = page.getByRole('img', { name: /无脸人台/ });
  const modelBox = await model.boundingBox();
  const shoeBox = await model.locator('[data-slot="shoes"]').boundingBox();
  if (!modelBox || !shoeBox) throw new Error('Mannequin or shoes are hidden');

  // Decoding the source file can finish before Chrome paints the final SVG image.
  // Sample this state until consecutive visible frames agree, before comparing the swap.
  const capture = () => page.screenshot({ animations: 'disabled', scale: 'css' });
  let screenshot = await capture();
  let pixels = PNG.sync.read(screenshot);
  let matchingFrames = 0;
  await expect.poll(async () => {
    screenshot = await capture();
    const next = PNG.sync.read(screenshot);
    matchingFrames = next.data.equals(pixels.data) ? matchingFrames + 1 : 0;
    pixels = next;
    return matchingFrames;
  }, { timeout: 5000, intervals: [100, 150, 250], message: name + ' did not settle' }).toBe(3);
  await writeFile(test.info().outputPath(name + '.png'), screenshot);
  const left = Math.ceil(modelBox.x);
  const width = Math.floor(modelBox.x + modelBox.width) - left;

  function rows(top: number, bottom: number) {
    const region = new PNG({ width, height: bottom - top });
    PNG.bitblt(pixels, region, left, top, width, region.height, 0, 0);
    return region;
  }

  // The trousers overlap the shoes. Treat their shared hemline as part of the feet.
  return {
    modelBox,
    locked: rows(Math.ceil(modelBox.y), Math.floor(shoeBox.y)),
    feet: rows(Math.floor(shoeBox.y), Math.floor(modelBox.y + modelBox.height)),
  };
}

test('swap changes the visible shoes and preserves the locked garment layers', async ({ page }) => {
  const model = page.getByRole('img', { name: /无脸人台/ });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.querySelectorAll<SVGImageElement>('.mannequin image'), layer => {
      const image = new Image();
      image.src = layer.href.baseVal;
      return image.decode();
    }));
  });
  const before = await captureOutfit(page, 'before-swap');
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: /只换鞋/ }).click();
  await expect(model).toHaveAccessibleName(/雾灰运动鞋/);
  await expect(model.locator('[data-slot="shoes"]')).toHaveAttribute('data-id', 'sneakers');
  await expect(model.locator('[data-slot="top"]')).toHaveAttribute('data-id', 'shirt');
  await expect(model.locator('[data-slot="trousers"]')).toHaveAttribute('data-id', 'jeans');
  const after = await captureOutfit(page, 'after-swap');
  expect(after.modelBox).toEqual(before.modelBox);
  function changedPixels(a: PNG, b: PNG) {
    expect([b.width, b.height]).toEqual([a.width, a.height]);
    return pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0.05 });
  }

  expect(changedPixels(before.locked, after.locked), 'Locked garments must look the same').toBe(0);
  expect(changedPixels(before.feet, after.feet), 'Swapping shoes must visibly change the feet').toBeGreaterThan(50);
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
