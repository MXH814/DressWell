import { expect, test } from '@playwright/test';
import { member } from './member';

for (const confirmationRequired of [true, false]) {
  test('member registration with confirmationRequired=' + confirmationRequired, async ({ page }) => {
    const session = member('access', 'refresh');
    let previews = 0;
    await page.route('**/auth/register', route => {
      expect(route.request().postDataJSON()).toEqual({ email: 'new@example.test', password: 'example-only' });
      return route.fulfill({ json: { success: true, data: { ...session, confirmationRequired } } });
    });
    await page.route('**/outfits/suggestions', route => {
      previews++;
      return route.fulfill({ json: { success: true, data: { slots: [], reasons: [], missing: [] } } });
    });
    await page.goto('/');
    await page.getByRole('button', {name: '登录衣橱'}).click();
    await page.getByText('注册账号').click();
    await page.getByLabel('邮箱').fill('new@example.test');
    await page.getByLabel('密码').fill('example-only');
    await page.getByText('注册并进入衣橱').click();
    if (confirmationRequired) {
      await expect(page.getByRole('status')).toContainText('邮箱确认');
      await expect(page.getByLabel('密码')).toHaveValue('');
      expect(previews).toBe(0);
    } else {
      await expect(page.getByText('管理衣物')).toBeEnabled();
      expect(previews).toBe(1);
    }
  });
}
