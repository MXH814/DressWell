import { expect, test, type Page } from '@playwright/test';
import { button, checkWidth, fail, jeans, list, look, ok, own, setup, shirt, shoes } from './collection';

const pending = { ...shirt, state: 'pending_delivery' };
const kept = { ...shirt, state: 'kept', linkedWardrobeItemId: 'owned' };
const owned = { itemId: 'owned', wearability: 'wearable', title: shirt.title, category: shirt.category, image: null };

async function openCandidate(page: Page) {
  await button(page, '待购清单').click();
  await page.getByText('白衬衫').click();
}

async function openLook(page: Page) {
  await button(page, '已保存搭配').click();
  await page.getByText('面试').click();
}

test('a purchase does not create an item, keep retries preserve the key and a later return refreshes the preview',
  async ({ page }) => {
    await setup(page);
    const steps: string[] = [];
    const keys: string[] = [];
    await page.route('**/purchase-candidates/shirt/*', route => {
      const req = route.request();
      const action = req.url().split('/').pop()!;
      expect(req.method()).toBe('POST');
      expect(req.headers()['idempotency-key']).toBeTruthy();
      expect(req.postData()).toBeNull();
      steps.push(action);
      keys.push(req.headers()['idempotency-key']);
      if (action === 'mark-purchased') return ok(route, pending);
      if (action === 'keep') return steps.length === 2 ? route.abort() : ok(route, { candidate: kept, wardrobeItem: owned });
      return ok(route, { candidate: { ...kept, state: 'returned' }, wardrobeItem: { ...owned, wearability: 'returned' } });
    });
    await openCandidate(page);
    await expect(button(page, '留用入橱')).toHaveCount(0);
    await button(page, '标记已买待收').click();
    await button(page, '取消').click();
    expect(steps).toEqual([]);
    await button(page, '标记已买待收').click();
    await button(page, '确认已购买').click();
    await expect(page.getByText('已买待收', { exact: true })).toBeVisible();
    await button(page, '留用入橱').click();
    await button(page, '确认留用').click();
    await expect(page.getByRole('status')).toContainText('连接失败');
    await button(page, '确认留用').click();
    await expect(page.getByText('已留用', { exact: true })).toBeVisible();
    await expect(button(page, '留用入橱')).toHaveCount(0);
    await button(page, '登记退货').click();
    await button(page, '确认退货').click();
    await expect(page.getByText('已退货', { exact: true })).toBeVisible();
    await expect(button(page, '登记退货')).toHaveCount(0);
    expect(steps).toEqual(['mark-purchased', 'keep', 'keep', 'return']);
    expect(keys[1]).toBe(keys[2]);
    expect(new Set(keys).size).toBe(3);
    await checkWidth(page);
    await page.route('**/outfits/suggestions', route => ok(route, { slots: [own(jeans), own(shoes)], missing: [], reasons: ['已刷新'] }));
    await page.getByRole('button', { name: /待购清单/ }).click();
    await page.getByRole('button', { name: /返回试搭/ }).click();
    await expect(page.getByText('已刷新')).toBeVisible();
    await expect(page.getByText('原搭配')).toHaveCount(0);
  });

test('a conflict re-reads the candidate before direct return, which has no wardrobe link', async ({ page }) => {
  await setup(page);
  let reads = 0;
  await page.route('**/purchase-candidates/shirt', route => ok(route, ++reads === 1 ? shirt : pending));
  await page.route('**/purchase-candidates/shirt/mark-purchased', route => fail(route, 409, 'CANDIDATE_STATE_CONFLICT'));
  await page.route('**/purchase-candidates/shirt/return', route =>
    ok(route, { candidate: { ...pending, state: 'returned' }, wardrobeItem: null }));
  await openCandidate(page);
  await button(page, '标记已买待收').click();
  await button(page, '确认已购买').click();
  await expect(page.getByRole('status')).toContainText('已重新读取');
  expect(reads).toBe(2);
  await button(page, '登记退货').click();
  await button(page, '确认退货').click();
  await expect(page.getByText('已退货', { exact: true })).toBeVisible();
  await expect(button(page, '用我的衣物试搭')).toHaveCount(0);
});

test('rejects a keep receipt for a different item and never shows false success', async ({ page }) => {
  await setup(page);
  await page.route('**/purchase-candidates/shirt', route => ok(route, pending));
  await page.route('**/purchase-candidates/shirt/keep', route =>
    ok(route, { candidate: kept, wardrobeItem: { ...owned, itemId: 'something-else' } }));
  await openCandidate(page);
  await button(page, '留用入橱').click();
  await button(page, '确认留用').click();
  await expect(page.getByRole('status')).toContainText('未能核对');
  await expect(page.getByText('已买待收', { exact: true })).toBeVisible();
});

const other = { ...shoes, itemId: 'another', title: '乐福鞋' };
const switched = { ...look, version: 2, slots: [look.slots[0], own(jeans), own(other)] };

test('feedback survives a shoe change with its original pieces and version', async ({ page }) => {
  await setup(page);
  const keys: string[] = [];
  const note = { feedbackId: 'note-1', outfitId: look.outfitId, outfitVersion: 1, text: '裤脚蹭地',
    createdAt: '2026-12-25T01:01:00Z', items: [own(jeans), own(shoes)] };
  await page.route('**/outfits/look-1/feedback?*', route => ok(route, list(keys.length ? [note] : [])));
  await page.route('**/outfits/look-1/feedback', route => {
    const req = route.request();
    keys.push(req.headers()['idempotency-key']);
    expect(req.postDataJSON()).toEqual({ positions: ['bottom', 'shoes'], version: 1, text: note.text });
    return keys.length === 1 ? fail(route) : ok(route, note, 201);
  });
  await page.route('**/wardrobe/items?*', route => ok(route, list([shoes, other])));
  await page.route('**/outfits/look-1/slots/shoes', route => {
    const req = route.request();
    expect(req.method()).toBe('PATCH');
    expect(req.postDataJSON()).toEqual({ version: 1, locked: false, source: { type: 'wardrobe', itemId: 'another' } });
    return ok(route, switched);
  });
  await openLook(page);
  await button(page, '试穿反馈').click();
  await button(page, '牛仔裤').click();
  await button(page, '帆布鞋').click();
  await page.getByLabel('试穿感受').fill(note.text);
  await button(page, '保存反馈').click();
  await expect(page.getByRole('status')).toContainText('暂时不可用');
  await button(page, '保存反馈').click();
  await expect(page.locator('article')).toHaveCount(1);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  await page.getByRole('button', { name: /搭配详情/ }).click();
  await button(page, '更换鞋履').click();
  await page.getByRole('button', { name: /乐福鞋/ }).click();
  await button(page, '保存换鞋结果').click();
  await expect(page.locator('.pieces')).toContainText('乐福鞋');
  await button(page, '试穿反馈').click();
  await expect(page.locator('article')).toContainText('牛仔裤、帆布鞋');
  await expect(page.locator('article')).not.toContainText('乐福鞋');
  await expect(page.locator('article')).toContainText(note.text);
  await checkWidth(page);
});

test('a stale feedback version never replays against different shoes', async ({ page }) => {
  await setup(page);
  let writes = 0, reads = 0;
  await page.route('**/outfits/look-1', route => ok(route, ++reads === 1 ? look : switched));
  await page.route('**/outfits/look-1/feedback?*', route => ok(route, list([])));
  await page.route('**/outfits/look-1/feedback', route => { writes++; return fail(route, 409, 'OUTFIT_VERSION_CONFLICT'); });
  await openLook(page);
  await button(page, '试穿反馈').click();
  await button(page, '帆布鞋').click();
  await page.getByLabel('试穿感受').fill('偏小');
  await button(page, '保存反馈').click();
  await expect(page.getByText(/反馈未写入/)).toBeVisible();
  await expect(page.locator('.pieces')).toContainText('乐福鞋');
  await button(page, '试穿反馈').click();
  await expect(page.getByLabel('试穿感受')).toHaveValue('偏小');
  await expect(button(page, '乐福鞋')).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, '保存反馈')).toBeDisabled();
  expect(writes).toBe(1);
  expect(reads).toBe(2);
});

test('a lost return receipt still invalidates the preview when leaving without a retry', async ({ page }) => {
  await setup(page);
  await page.route('**/purchase-candidates/shirt', route => ok(route, kept));
  await page.route('**/purchase-candidates/shirt/return', route => route.abort());
  await page.route('**/outfits/suggestions', route => ok(route,
    { slots: [own(jeans), own(shoes)], missing: [], reasons: ['已重新核对衣橱'] }));
  await openCandidate(page);
  await button(page, '登记退货').click();
  await button(page, '确认退货').click();
  await expect(page.getByRole('status')).toContainText('连接失败');
  await page.getByRole('button', { name: /待购清单/ }).click();
  await page.getByRole('button', { name: /返回试搭/ }).click();
  await expect(page.getByText('已重新核对衣橱')).toBeVisible();
  await expect(page.getByText('原搭配')).toHaveCount(0);
});
