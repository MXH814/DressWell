import { expect, test } from '@playwright/test';
import { button, ok } from './collection';
import { member } from './member';

test('login keeps the selected garments and unavailable image editing never sends a photo', async ({ page }) => {
  const writes: string[] = [];
  const checks: string[] = [];
  await page.route('https://**/*', route => route.abort());
  page.on('request', req => {
    if (req.method() !== 'GET') writes.push(new URL(req.url()).pathname);
  });
  await page.route('**/api/v1/auth/login', route => ok(route, member('member-access', 'member-refresh')));
  await page.route('**/api/v1/outfits/try-on/capability', route => {
    checks.push(route.request().headers().authorization);
    expect(route.request().postData()).toBeNull();
    return ok(route, { status: 'unsupported', origin: null, model: null });
  });
  await page.goto('/#mix');
  await button(page, '移除弯月单肩包').click();
  await button(page, '登录后四面试穿').click();
  await page.getByLabel('邮箱').fill('member@example.test');
  await page.getByLabel('密码').fill('test-only');
  await button(page, '登录并预览').click();
  await expect(page.getByLabel('我的搭配').getByRole('button')).toHaveCount(3);
  expect(checks).toEqual([]);
  await button(page, '四面试穿').click();
  const dialog = page.getByRole('dialog', { name: '四面试穿' });
  await expect(dialog.getByRole('alert')).toContainText('没有发送照片');
  await expect(dialog.locator('input[type="file"]')).toHaveCount(0);
  await expect(button(page, '生成四面图')).toHaveCount(0);
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await button(page, '重新检查').click();
  await expect(dialog.getByRole('alert')).toContainText('MiniMax');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button(page, '移除弯月单肩包')).toHaveCount(0);
  await expect(button(page, '移除绞花圆领针织衫')).toBeVisible();
  expect(checks).toEqual(['Bearer member-access', 'Bearer member-access']);
  expect(writes).toEqual(['/api/v1/auth/login']);
});
