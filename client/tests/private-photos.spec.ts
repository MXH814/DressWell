import { expect, test, type Page } from '@playwright/test';
import { button, fail, jeans, list, login, ok, old, own, shoes, summary } from './collection';
import { member } from './member';

const pending = (assetId: string) => ({ assetId, signedUrl: null, expiresAt: null });
const signed = (assetId: string) => ({
  assetId, signedUrl: 'https://images.example.test/renewed/' + assetId, expiresAt: '2099-01-01T00:00:00Z',
});
const expired = { ...signed('top'), signedUrl: 'https://images.example.test/expired', expiresAt: '2000-01-01T00:00:00Z' };
const preview = [
  { ...own(old), image: expired }, { ...own(jeans), image: pending('bottom') }, own(shoes),
];
const pixel = { contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>' };
async function images(page: Page) {
  const urls: string[] = [];
  await page.route('**/auth/login', route => ok(route, member('member-access', 'member-refresh')));
  await page.route('**/outfits/suggestions', route => ok(route, { slots: preview, reasons: [], missing: [] }));
  await page.route('https://images.example.test/**', route => {
    urls.push(route.request().url());
    expect(route.request().headers().authorization).toBeUndefined();
    return route.fulfill(pixel);
  });
  return urls;
}

test('expired and unsigned photos refresh once by ID, irrespective of return order', async ({ page }) => {
  const urls = await images(page);
  const batches: string[][] = [];
  await page.route('**/assets/images/signed-urls', route => {
    const request = route.request();
    expect(request.headers().authorization).toBe('Bearer member-access');
    expect(request.method()).toBe('POST');
    batches.push(request.postDataJSON().assetIds);
    return ok(route, { items: [signed('top'), signed('bottom')] });
  });
  await login(page);
  await expect(page.locator('[data-slot=top] image')).toHaveAttribute('href', signed('top').signedUrl);
  await expect(page.locator('[data-slot=bottom] image')).toHaveAttribute('href', signed('bottom').signedUrl);
  expect(batches.map(batch => batch.sort())).toEqual([['bottom', 'top']]);
  expect(urls).not.toContain(expired.signedUrl);
});

for (const kind of ['forbidden', 'mismatch']) {
  test('a rejected batch never shows a partial response: ' + kind, async ({ page }) => {
    const urls = await images(page);
    let calls = 0;
    await page.route('**/assets/images/signed-urls', route => {
      calls++;
      return kind === 'forbidden' ? fail(route, 404, 'RESOURCE_NOT_FOUND') :
        ok(route, { items: [signed('top'), signed('another-user')] });
    });
    const settled = page.waitForResponse('**/assets/images/signed-urls');
    await login(page);
    await settled;
    await expect(page.locator('.garments')).toContainText('牛仔裤');
    await expect(page.locator('[data-slot] image')).toHaveCount(0);
    expect(calls).toBe(1);
    expect(urls).toEqual([]);
  });
}

test('saved previews deduplicate and split requests into groups of at most 50', async ({ page }) => {
  await images(page);
  await page.route('**/outfits/suggestions', route => ok(route, { slots: [own(shoes)], reasons: [], missing: [] }));
  const rows = Array.from({ length: 20 }, (_, i) => ({ ...summary, outfitId: 'look-' + i,
    previews: [0, 1, 2].map(offset => pending(String((3 * i + offset) % 51))) }));
  await page.route('**/outfits?*', route => ok(route, list(rows)));
  const calls: string[][] = [];
  await page.route('**/assets/images/signed-urls', route => {
    const ids = route.request().postDataJSON().assetIds;
    calls.push(ids);
    return ok(route, { items: ids.map(signed) });
  });
  await login(page);
  await button(page, '已保存搭配').click();
  await expect(page.locator('.saved-row img')).toHaveCount(60);
  expect(calls.map(batch => batch.length).sort((a,b) => a-b)).toEqual([1, 50]);
  expect(new Set(calls.flat()).size).toBe(51);
});

test('a failed image read refreshes once, then falls back to the item name without a request loop', async ({ page }) => {
  const urls = await images(page);
  await page.route('**/outfits/suggestions', route => ok(route, { slots: [own(shoes)], reasons: [], missing: [] }));
  await page.route('**/wardrobe/items?*', route => ok(route, list([{ ...old, image: signed('photo') }])));
  let refreshes = 0;
  await page.route('**/assets/images/signed-urls', route => {
    refreshes++;
    return ok(route, { items: [{ ...signed('photo'), signedUrl: signed('photo').signedUrl + '?fresh' }] });
  });
  await page.route('https://images.example.test/**', route => {
    urls.push(route.request().url());
    return route.fulfill({ status: 403, body: '' });
  });
  await login(page);
  await button(page, '管理衣物').click();
  await expect.poll(() => urls.length).toBe(2);
  await expect(page.locator('.rack img')).toHaveCount(0);
  await expect(page.locator('.rack')).toContainText('旧衬衫');
  expect(refreshes).toBe(1);
});
