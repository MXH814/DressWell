import { expect, test, type Page } from '@playwright/test';
import { button, checkWidth, fail, ok } from './collection';
import { member } from './member';

const staff = { ...member('staff', 'staff-key'), user: { userId: 'maintainer', role: 'quote_maintainer' } };
const at = '2026-12-10T03:00:00Z';
const quote = {
  quoteId: 'b', variantId: 'black-m', platform: 'platform_b', shopName: '乙店', sourceUrl: 'https://example.test/b',
  status: 'active', currency: 'CNY', listPriceMinor: 16900, inventory: 'in_stock', evidence: 'simulated',
  verifiedAt: at, validUntil: null,
};
const reason = '已核对，商家下架此规格';
const removed = {
  quote: { ...quote, status: 'invalid' },
  history: [{ changeId: 'h', fromStatus: 'active', toStatus: 'invalid', reason, changedAt: at }],
};

async function login(page: Page, session = staff) {
  await page.route('**/auth/login', route => ok(route, session));
  await page.goto('/');
  await button(page, '登录衣橱').click();
  await button(page, '报价维护入口').click();
  await page.getByLabel('邮箱').fill('maintainer@example.test');
  await page.getByLabel('密码').fill('test-only');
  await button(page, '登录报价维护').click();
}

async function search(page: Page, id = 'b') {
  await page.getByLabel('报价编号').fill(id);
  await button(page, '查询报价').click();
}

test('maintenance checks the role first and never opens a wardrobe', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/v1/')) calls.push(request.url()); });
  await login(page, member('member', 'token'));
  await expect(page.getByRole('status')).toContainText('请使用报价维护者账号');
  await expect(page.getByLabel('报价编号')).toHaveCount(0);
  await button(page, '返回成员登录').click();
  await expect(page.getByLabel('密码')).toHaveValue('');
  expect(calls.map(url => new URL(url).pathname)).toEqual(['/api/v1/auth/login']);
});

test('invalidating a quote requires confirmation and keeps the receipt key after a lost response', async ({ page }) => {
  const keys: string[] = [];
  await page.route('**/price-quotes/b', route => ok(route, keys.length ? removed : { quote, history: [] }));
  await page.route('**/price-quotes/b/status', route => {
    const req = route.request();
    expect(req.method()).toBe('PATCH');
    expect(req.headers().authorization).toBe('Bearer staff');
    expect(req.postDataJSON()).toEqual({ status: 'invalid', reason });
    keys.push(req.headers()['idempotency-key']);
    return keys.length === 1 ? route.abort() : ok(route, removed);
  });
  await login(page);
  await search(page);
  await expect(page.getByRole('link')).toHaveAttribute('href', quote.sourceUrl);
  await expect(page.getByText('课程模拟数据', { exact: false })).toBeVisible();
  await expect(button(page, '撤下报价')).toBeDisabled();
  await page.getByLabel('失效原因').fill('  ' + reason);
  await button(page, '撤下报价').click();
  await button(page, '返回修改').click();
  expect(keys).toEqual([]);
  await button(page, '撤下报价').click();
  await button(page, '确认撤下').click();
  await expect(page.getByRole('status')).toContainText('连接失败');
  await button(page, '确认撤下').click();
  await expect(page.locator('article')).toHaveText(new RegExp(reason));
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  await button(page, '查询报价').click();
  await expect(page.locator('article')).toHaveCount(1);
  await expect(button(page, '撤下报价')).toHaveCount(0);
  await checkWidth(page);
  await page.getByRole('button', { name: /退出维护/ }).click();
  await expect(button(page, '登录并预览')).toBeVisible();
  await expect(page.getByLabel('密码')).toHaveValue('');
});

test('a changed lookup clears the previous record, and mismatched receipts cannot confirm a removal', async ({ page }) => {
  await page.route('**/price-quotes/b', route => ok(route, { quote, history: [] }));
  await page.route('**/price-quotes/b/status', route =>
    ok(route, { ...removed, quote: { ...removed.quote, quoteId: 'a' } }));
  await page.route('**/price-quotes/a', route => fail(route, 404, 'RESOURCE_NOT_FOUND'));
  await login(page);
  await search(page);
  await page.getByLabel('失效原因').fill(reason);
  await button(page, '撤下报价').click();
  await button(page, '确认撤下').click();
  await expect(page.getByRole('status')).toContainText('重新查询');
  await search(page, 'a');
  await expect(page.getByRole('status')).toContainText('没有找到');
  await expect(button(page, '确认撤下')).toHaveCount(0);
  await expect(page.getByRole('link')).toHaveCount(0);
});

for (const sameRole of [true, false]) {
  test('maintenance token rotation requires the same identity and role, match = ' + sameRole, async ({ page }) => {
    let reads = 0;
    await page.route('**/auth/refresh', route => ok(route,
      sameRole ? { ...staff, accessToken: 'renewed' } : member('renewed', 'member-key', 'maintainer')));
    await page.route('**/price-quotes/b', route => {
      if (++reads === 1) return fail(route, 401, 'TOKEN_EXPIRED');
      expect(route.request().headers().authorization).toBe('Bearer renewed');
      return ok(route, removed);
    });
    await login(page);
    await search(page);
    if (sameRole) await expect(page.locator('article')).toHaveCount(1);
    else await expect(button(page, '登录报价维护')).toBeVisible();
    expect(reads).toBe(sameRole ? 2 : 1);
  });
}
