import { expect, test, type Page } from '@playwright/test';
import { button, ok } from './collection';
import { member } from './member';

async function signIn(page: Page) {
  await page.route('**/auth/login', route => ok(route, member('member-access','member-refresh')));
  await page.route('**/outfits/suggestions', route => ok(route, { slots:[], missing:[], reasons:[] }));
  await page.getByLabel('邮箱').fill('shopper@example.test');
  await page.getByLabel('密码').fill('test-only');
  await button(page, '登录并预览').click();
}

test('discovery offers immediate try-on, replacement and favorites without a login', async ({ page }) => {
  await page.goto('/');
  await button(page,'收藏翻领短款夹克').click();
  await button(page,'我的收藏').click();
  await button(page,'试搭翻领短款夹克').click();
  await expect(button(page,'移除翻领短款夹克')).toBeVisible();
  await button(page,'换上双排扣长风衣').click();
  await expect(button(page,'移除双排扣长风衣')).toBeVisible();
  await expect(button(page,'移除翻领短款夹克')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('search by brand and product name, resume the selected product after login', async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await button(page,'选购').click();
  await page.getByLabel('搜索商品').fill('阿迪 跑鞋');
  await button(page,'搜索').click();
  await expect(page.getByRole('heading',{name:'阿迪 跑鞋'})).toBeVisible();
  const cards = page.locator('.merch');
  await expect(cards.first()).toContainText(/阿迪|adidas/i);
  await cards.first().locator('.inspect').click();
  const name = await page.getByRole('dialog').getByRole('heading').innerText();
  await button(page,'登录后加入待购').click();
  await signIn(page);
  await expect(page.getByRole('dialog')).toContainText(name);
  await expect(button(page,'加入待购清单')).toBeVisible();
  await button(page,'关闭').click();
  await page.reload();
  await button(page,'我的衣橱').click();
  await button(page,'添加衣物').click();
  await expect(page.getByLabel('名称')).toBeVisible();
  await page.getByText('取消').click();
  await button(page,'首页').click();
  await button(page,'退出登录').click();
  await page.reload();
  await expect(button(page,'登录衣橱')).toBeVisible();
});

test('price lookup accepts a product name and offers confirmed color and size', async ({page}) => {
  const garment = { productId:'jacket',title:'短夹克',brand:'山光',styleCode:'JK-801' };
  await page.route('**/catalog/products?*',route=>{
    const query = new URL(route.request().url()).searchParams;
    expect(query.get('styleCode')).toBe(garment.title);
    expect(query.get('match')).toBe('keywords');
    return ok(route,{styleCode:garment.title,offset:0,total:1,items:[garment]});
  });
  await page.route('**/catalog/products/jacket',route=>ok(route,{...garment,variants:[{variantId:'black',color:'黑色',size:'M'}]}));
  await page.goto('/');
  await expect(button(page,'AI 搭配师')).toHaveCount(0);
  await button(page,'查价格').click();
  await signIn(page);
  await page.getByLabel('搜索商品').fill(garment.title);
  await button(page,'搜索').click();
  await expect(button(page,'黑色 M')).toBeVisible();
  await expect(page.getByLabel('搜索商品')).not.toHaveValue('JK-801');
});
