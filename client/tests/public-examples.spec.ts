import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const imageUrl = 'data:image/webp;base64,' + readFileSync('src/assets/shirt.webp').toString('base64');
const first = { exampleId: 'a', title: '雨天通勤', occasion: '通勤', slots: [
  { position: 'top', title: '白衬衫', imageUrl },
] };
const second = { exampleId: 'b', title: '周末散步', occasion: '休闲', slots: [
  { position: 'shoes', title: '球鞋', imageUrl: 'https://public.example.test/shoes.webp' },
] };
const envelope = (items: unknown[]) => ({ success: true, requestId: 'guest', data: { items }, error: null });

test('anonymous examples use only the public endpoint and preserve the local outfit', async ({ page }) => {
  await page.context().addCookies([{ name: 'test-session', value: 'private', url: 'http://127.0.0.1:4173/' }]);
  const paths: string[] = [];
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    paths.push(new URL(request.url()).pathname);
    const headers = await request.allHeaders();
    expect(headers.authorization).toBeUndefined();
    expect(headers.cookie).toBeUndefined();
    expect(request.method()).toBe('GET');
    await route.fulfill({ json: envelope([first, second]) });
  });
  await page.route(second.slots[0].imageUrl, route => route.fulfill({ status: 404 }));
  await page.goto('/#demo');
  await page.getByRole('button', { name: /只换鞋/ }).click();
  await page.getByRole('button', { name: /公开示例/ }).click();
  await expect(page.getByRole('img', { name: '雨天通勤，白衬衫' })).toBeVisible();
  await expect(page.getByRole('button', { name: '上一套' })).toBeDisabled();
  await page.getByRole('button', { name: '下一套' }).click();
  await expect(page.getByText('球鞋', { exact: true })).toBeVisible();
  await expect(page.getByText('部分单品图片加载失败')).toBeVisible();
  await expect(page.getByRole('button', { name: '下一套' })).toBeDisabled();
  await page.getByRole('button', { name: '上一套' }).click();
  await expect(page.getByText('部分单品图片加载失败')).toHaveCount(0);
  await page.getByText(/返回试搭/).click();
  await expect(page.getByRole('img', { name: /无脸人台/ })).toHaveAccessibleName(/雾灰运动鞋/);
  expect(paths).toEqual(['/api/v1/public/examples']);
});

test('empty or failed responses allow retry and never show private detail', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/v1/public/examples', route => {
    switch (++calls) {
      case 1: return route.fulfill({ json: envelope([]) });
      case 2: return route.fulfill({ status: 503, json: { error: { message: 'internal detail' } } });
      case 3: return route.fulfill({ json: envelope([{ ...first, slots: [null] }]) });
      case 4: return route.fulfill({ json: envelope([{ ...first, slots: [
        { ...first.slots[0], imageUrl: 'https://example.test/api/v1/wardrobe/items/private' },
      ] }]) });
      default: return route.fulfill({ json: envelope([first]) });
    }
  });
  await page.goto('/#demo');
  await page.getByRole('button', { name: /公开示例/ }).click();
  const retry = page.getByRole('button', { name: '重新加载' });
  await expect(page.getByRole('status')).toContainText('暂时没有');
  for (let i = 0; i < 3; i++) {
    await retry.click();
    await expect(page.getByRole('status')).toContainText('无法加载');
    await expect(page.getByText('internal detail')).toHaveCount(0);
  }
  await retry.click();
  await expect(page.getByRole('heading', { name: '雨天通勤' })).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
