import { member } from './member';
import { expect, test, type Page, type Route } from '@playwright/test';
import type { Slot } from '../src/previewApi';

const makeSlot = (position: string, id: string, title: string) => ({
  position, source: { type: 'wardrobe' as const, itemId: id }, locked: position !== 'shoes',
  availability: 'wearable', snapshot: { title, category: position, color: null, size: null },
  image: { assetId: id, signedUrl: 'https://images.example.test/' + id, expiresAt: '2099-01-01T00:00:00Z' },
});
const original = [
  makeSlot('top', 'top-12', '白衬衫'), makeSlot('bottom', 'pants-91', '灰裤子'),
  makeSlot('shoes', 'shoe-92', '第一双鞋'),
];
const alternate = makeSlot('shoes', 'shoe-27', '帆布鞋');
const replacement = [original[0], original[1], alternate];

const ok = (route: Route, data: unknown) =>
  route.fulfill({ json: { success: true, requestId: 'test', data, error: null } });
const result = (route: Route, slots: Slot[] = original, missing: { position: string; reason: string }[] = []) =>
  ok(route, { slots, reasons: [], missing });
const fail = (route: Route, status: number, code: string) => route.fulfill({
  status, json: { success: false, requestId: 'test', data: null, error: { code, message: code } },
});

async function connect(page: Page, swap: (route: Route) => Promise<void>, initial: Slot[] = original) {
  await page.route('https://images.example.test/**', route => {
    expect(route.request().headers().authorization).toBeUndefined();
    if (route.request().url().endsWith('?signature=expired')) return route.fulfill({ status: 403, body: '' });
    return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="gray"/></svg>' });
  });
  await page.route('**/api/v1/auth/login', route => ok(route, member('test-access', 'test-refresh')));
  await page.route('**/api/v1/outfits/suggestions', async route => {
    const req = route.request();
    expect(req.method()).toBe('POST');
    const body = req.postDataJSON();
    if (body.replacePosition) return swap(route);
    expect(req.headers().authorization).toBe('Bearer test-access');
    expect(body).toEqual({ occasion: '日常', manualConditions: [] });
    return result(route, initial);
  });
  await page.goto('/');
  await page.getByRole('button', { name: '我的鞋柜' }).click();
  await page.getByRole('button', { name: '连接个人衣橱' }).click();
  await page.getByLabel('邮箱').fill('member@example.test');
  await page.getByLabel('密码').fill('test-only');
  await page.getByRole('button', { name: '登录并预览' }).click();
  await expect(page.getByRole('img', { name: /无脸人台/ })).toHaveAccessibleName(/第一双鞋/);
}

test('requires confirmation and a member account before requesting private data', async ({ page }) => {
  const active = member('access', 'refresh');
  const replies = [
    { ...active, confirmationRequired: true, accessToken: null, refreshToken: null, expiresIn: null },
    { ...active, user: { ...active.user, role: 'quote_maintainer' } },
    active,
  ];
  let previews = 0;
  await page.route('**/api/v1/auth/login', route => ok(route, replies.shift()));
  await page.route('**/api/v1/outfits/suggestions', route => {
    previews++;
    return result(route, []);
  });
  await page.goto('/');
  await page.getByRole('button', { name: '我的鞋柜' }).click();
  await page.getByRole('button', { name: '连接个人衣橱' }).click();
  await page.getByLabel('邮箱').fill('member@example.test');
  await page.getByLabel('密码').fill('test-only');
  const signIn = page.getByRole('button', { name: '登录并预览' });
  for (const message of ['邮箱确认', '成员账号']) {
    await signIn.click();
    await expect(page.getByRole('status')).toContainText(message);
    await expect(page.getByText('管理衣物')).toHaveCount(0);
    expect(previews).toBe(0);
  }
  await signIn.click();
  await expect(page.getByText('管理衣物')).toBeEnabled();
  expect(previews).toBe(1);
});

test('a different member on refresh clears the outfit without retrying the swap', async ({ page }) => {
  let swaps = 0;
  await page.route('**/api/v1/auth/refresh', route => ok(route, member('other', 'other-refresh', 'member-2')));
  await connect(page, route => {
    swaps++;
    return fail(route, 401, 'TOKEN_EXPIRED');
  });
  await page.getByRole('button', { name: '只换鞋' }).click();
  await expect(page.getByRole('status')).toContainText('重新登录');
  await expect(page.getByLabel('邮箱')).toBeVisible();
  await expect(page.locator('[data-slot] image')).toHaveCount(0);
  await expect(page.getByText('第一双鞋')).toHaveCount(0);
  expect(swaps).toBe(1);
});

test('replaces only shoes using the full current draft, including on the next swap', async ({ page }) => {
  let count = 0;
  await connect(page, async route => {
    const slots = count++ === 0 ? original : replacement;
    expect(route.request().postDataJSON()).toEqual({
      occasion: '日常', manualConditions: [], replacePosition: 'shoes',
      slots: slots.map(({ position, source, locked }) => ({ position, source, locked })),
    });
    await result(route, count === 1 ? replacement : original);
  });
  const swap = page.getByRole('button', { name: '只换鞋' });
  const form = page.getByRole('img', { name: /无脸人台/ });
  await swap.click();
  await expect(form).toHaveAccessibleName('无脸人台，白衬衫、灰裤子、帆布鞋');
  await expect(form.locator('[data-slot="shoes"] image')).toHaveAttribute('href', alternate.image.signedUrl);
  await expect(form.locator('[data-slot="top"] image')).toHaveAttribute('href', original[0].image.signedUrl);
  await swap.click();
  await expect(form).toHaveAccessibleName(/第一双鞋/);
  expect(count).toBe(2);
});

test('keeps the last outfit on missing shoes, service failure and a changed locked item', async ({ page }) => {
  let calls = 0;
  await connect(page, async route => {
    switch (++calls) {
      case 1: return result(route, original, [{ position: 'shoes', reason: '没有可穿的替代鞋' }]);
      case 2: return fail(route, 503, 'UPSTREAM_API_NOT_BOUND');
      case 3: return result(route, [makeSlot('top', 'other', '其他上装'), original[1], alternate]);
      default: return result(route, replacement);
    }
  });
  const swap = page.getByRole('button', { name: '只换鞋' });
  for (const notice of ['没有可穿的替代鞋', '衣橱服务暂时不可用', '已保留原搭配']) {
    await swap.click();
    await expect(page.getByRole('status')).toContainText(notice);
    await expect(page.getByRole('img', { name: /无脸人台/ })).toHaveAccessibleName(/白衬衫、灰裤子、第一双鞋/);
  }
  await swap.click();
  await expect(page.getByRole('status')).toContainText('已换上帆布鞋');
});

test('rejects changed photos on retained items without fetching them and allows retry', async ({ page }) => {
  const wrongImage = makeSlot('bottom', 'unrelated-photo', '其他照片').image;
  const wrongRequests: string[] = [];
  page.on('request', request => {
    if (request.url() === wrongImage.signedUrl) wrongRequests.push(request.url());
  });
  const [top, pants, shoes] = original;
  const missing = [{ position: 'shoes', reason: '没有替代鞋' }];
  const invalid = [
    { slots: [top, { ...pants, image: wrongImage }, alternate], missing: [] },
    { slots: [{ ...top, image: wrongImage }, pants, shoes], missing },
    { slots: [top, pants, { ...shoes, image: wrongImage }], missing },
    { slots: [top, { ...pants, image: null }, alternate], missing: [] },
    { slots: [top, { ...pants, image: { ...wrongImage, assetId: '' } }, alternate], missing: [] },
    { slots: [top, pants, { ...alternate, image: { signedUrl: wrongImage.signedUrl, expiresAt: null } }], missing: [] },
  ];
  let calls = 0;
  await connect(page, route => {
    const data = invalid[calls++];
    return data ? ok(route, { ...data, reasons: [] }) : result(route, replacement);
  });
  const swap = page.getByRole('button', { name: '只换鞋' });
  const form = page.getByRole('img', { name: /无脸人台/ });
  for (const [index, data] of invalid.entries()) {
    await swap.click();
    await expect(page.getByRole('status'), JSON.stringify(data)).toContainText('重试');
    expect(calls).toBe(index + 1);
    await expect(form).toHaveAccessibleName('无脸人台，白衬衫、灰裤子、第一双鞋');
    for (const slot of original) {
      await expect(form.locator('[data-slot="' + slot.position + '"] image')).toHaveAttribute('href', slot.image.signedUrl);
    }
  }
  await swap.click();
  await expect(page.getByRole('status')).toContainText('已换上帆布鞋');
  expect(wrongRequests).toEqual([]);
});

test('keeps a photo-free locked item and a photo awaiting a signature', async ({ page }) => {
  const [top, pants, shoes] = original;
  const noPhoto = { ...top, image: null };
  const unsigned = { ...pants, image: { assetId: pants.image.assetId, signedUrl: null, expiresAt: null } };
  await connect(page, route => result(route, [noPhoto, pants, alternate]), [noPhoto, unsigned, shoes]);
  const form = page.getByRole('img', { name: /无脸人台/ });
  await expect(form.locator('image')).toHaveCount(1);
  await page.getByRole('button', { name: '只换鞋' }).click();
  await expect(page.getByRole('status')).toContainText('已换上帆布鞋');
  await expect(form.locator('[data-slot="top"] image')).toHaveCount(0);
  await expect(form.locator('[data-slot="bottom"] image')).toHaveAttribute('href', pants.image.signedUrl);
});

test('renews an expired session and retries the same preview once', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/v1/auth/refresh', route => {
    expect(route.request().postDataJSON()).toEqual({ refreshToken: 'test-refresh' });
    return ok(route, member('test-new', 'test-rotated'));
  });
  await connect(page, route => {
    if (++attempts === 1) return fail(route, 401, 'TOKEN_EXPIRED');
    expect(route.request().headers().authorization).toBe('Bearer test-new');
    return result(route, replacement);
  });
  await page.getByRole('button', { name: '只换鞋' }).click();
  await expect(page.getByRole('status')).toContainText('已换上帆布鞋');
  expect(attempts).toBe(2);
});

for (const missingShoes of [false, true]) {
  test('refreshes the locked item image with ' + (missingShoes ? 'no replacement' : 'new shoes'), async ({ page }) => {
    const top = original[0];
    const signedTop = (signature: string) => ({
      ...top, image: { ...top.image, signedUrl: top.image.signedUrl + '?signature=' + signature },
    });
    const expired = signedTop('expired');
    const fresh = signedTop('fresh');
    const oldImage = page.waitForResponse(expired.image.signedUrl);
    await connect(page, route => result(route,
      [fresh, original[1], missingShoes ? original[2] : alternate],
      missingShoes ? [{ position: 'shoes', reason: '没有替代鞋' }] : [],
    ), [expired, ...original.slice(1)]);
    expect((await oldImage).status()).toBe(403);
    const form = page.getByRole('img', { name: /无脸人台/ });
    const newImage = page.waitForResponse(fresh.image.signedUrl);
    await page.getByRole('button', { name: '只换鞋' }).click();
    expect((await newImage).status()).toBe(200);
    await expect(form).toHaveAccessibleName('无脸人台，白衬衫、灰裤子、' + (missingShoes ? '第一双鞋' : '帆布鞋'));
    await expect(form.locator('[data-slot="top"] image')).toHaveAttribute('href', fresh.image.signedUrl);
  });
}
