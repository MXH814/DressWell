import { expect, type Page, type Route } from '@playwright/test';
import { member } from './member';

export const spec = { styleCode: 'AB + 01', variantId: 'shirt-m', color: '白色', size: 'M', verification: 'verified' };
export const shirt = {
  candidateId: 'shirt', title: '白衬衫', category: 'top', sourceUrl: 'https://example.test/shirt',
  screenshot: null, state: 'saved_candidate', linkedWardrobeItemId: null, spec,
};
export const jeans = { itemId: 'pants', title: '牛仔裤', category: 'bottom', wearability: 'wearable', image: null };
export const shoes = { ...jeans, itemId: 'shoes', category: 'shoes', title: '帆布鞋' };
export const old = { ...jeans, itemId: 'old', category: 'top', title: '旧衬衫' };
export function own(item: typeof jeans) {
  return { position: item.category, source: { type: 'wardrobe', itemId: item.itemId }, locked: item.category !== 'shoes',
    snapshot: { title: item.title, category: item.category, color: null, size: null }, image: null, availability: 'wearable' };
}
export const candidateSlot = {
  position: 'top', source: { type: 'candidate', candidateId: 'shirt' }, locked: true, candidateState: 'saved_candidate',
  availability: 'candidate', image: null, snapshot: { title: '白衬衫', category: 'top', color: '白色', size: 'M', candidateSpec: spec },
};
export const summary = { outfitId: 'look-1', occasion: '面试', version: 1, savedAt: '2026-12-23T03:00:00Z',
  updatedAt: '2026-12-23T03:00:00Z', previews: [] };
export const look = { ...summary, manualConditions: ['需要步行'], slots: [candidateSlot, own(jeans), own(shoes)] };
export const list = (items: unknown[]) => ({ items, total: items.length, limit: 20, offset: 0 });
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const ok = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, json: { success: true, data, error: null, requestId: 'test' } });
export const fail = (route: Route, status = 503, code = 'SERVICE_UNAVAILABLE') =>
  route.fulfill({ status, json: { success: false, data: null, error: { code, message: code }, requestId: 'test' } });

export async function login(page: Page) {
  await page.goto('/#demo');
  await button(page, '我的鞋柜').click();
  await button(page, '连接个人衣橱').click();
  await page.getByLabel('邮箱').fill('member@example.test');
  await page.getByLabel('密码').fill('test-only');
  await button(page, '登录并预览').click();
  await expect(button(page, '待购清单')).toBeEnabled();
}

export async function setup(page: Page) {
  await page.route('**/api/v1/auth/login', route => ok(route, member('member-access', 'member-refresh')));
  await page.route('**/api/v1/outfits/suggestions', route =>
    ok(route, { slots: [own(old), own(jeans), own(shoes)], missing: [], reasons: ['原搭配'] }));
  await page.route('**/api/v1/wardrobe/items?*', route => ok(route, list([old, jeans, shoes,
    { ...shoes, title: '已退的鞋', itemId: 'bad', wearability: 'returned' },
    { ...jeans, title: '晾晒中', itemId: 'wet', wearability: 'unavailable' }])));
  await page.route('**/api/v1/purchase-candidates?*', route => ok(route, list([shirt])));
  await page.route('**/api/v1/purchase-candidates/shirt', route => ok(route, shirt));
  await page.route('**/api/v1/outfits?*', route => ok(route, list([summary])));
  await page.route('**/api/v1/outfits/look-1', route => ok(route, look));
  await login(page);
}

export async function checkWidth(page: Page) {
  const overflowing = await page.locator('.collection-body').evaluate(element =>
    element.scrollWidth > element.clientWidth + 1 || document.body.scrollWidth > innerWidth + 1);
  expect(overflowing).toBe(false);
}
