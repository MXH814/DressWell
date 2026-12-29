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

test('chat carries the previous answer into follow-up questions and can apply the outfit brief', async ({page}) => {
  const responses = ['可以穿衬衫。','配一双乐福鞋。'];
  const turns: string[][] = [];
  await page.route('**/outfits/advice', route => {
    turns.push(route.request().postDataJSON().turns);
    return ok(route,{reply:responses[turns.length-1]});
  });
  await page.route('**/outfits/conditions', route => ok(route,{conditions:{occasion:'答辩',manualConditions:['正式']}}));
  await page.goto('/');
  await button(page,'AI 搭配师').click();
  await signIn(page);
  for (const [i,line] of ['答辩穿什么','鞋子呢'].entries()) {
    await page.getByLabel('聊天消息').fill(line);
    await button(page,'发送').click();
    await expect(page.getByText(responses[i])).toBeVisible();
  }
  expect(turns[1]).toEqual(['答辩穿什么',responses[0],'鞋子呢']);
  await button(page,'用我的衣橱生成搭配').click();
  await expect(page.getByText('答辩 · 正式')).toBeVisible();
  await expect(button(page,'添加衣物')).toBeEnabled();
});

test('photo lookup keeps the scanned SKU internal and offers confirmed color and size', async ({page}) => {
  await page.route('**/assets/images/upload-url', route => ok(route,{assetId:'photo',uploadTarget:{
    method:'PUT',uploadUrl:'https://storage.example.test/upload',headers:{} }}));
  await page.route('https://storage.example.test/upload', route => route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'}}));
  await page.route('**/assets/images/photo/complete',route=>ok(route,{assetId:'photo',uploadStatus:'uploaded'}));
  await page.route('**/wardrobe/recognitions',route=>ok(route,{garment:{title:'短夹克',category:'outerwear',color:'黑色',styleCode:'JK-801'}}));
  const garment = { productId:'jacket',title:'短夹克',brand:'山光',styleCode:'JK-801' };
  await page.route('**/catalog/products?*',route=>{
    const query = new URL(route.request().url()).searchParams;
    expect(query.get('styleCode')).toBe(garment.styleCode);
    return ok(route,{styleCode:garment.styleCode,offset:0,total:1,items:[garment]});
  });
  await page.route('**/catalog/products/jacket',route=>ok(route,{...garment,variants:[{variantId:'black',color:'黑色',size:'M'}]}));
  await page.goto('/');
  await button(page,'拍照比价').click();
  await signIn(page);
  await page.getByLabel('从相册选择').setInputFiles('src/assets/jacket.webp');
  await button(page,'发送给 AI 识别').click();
  await expect(page.getByLabel('搜索商品')).toHaveValue('短夹克');
  await button(page,'同款比价').click();
  await expect(button(page,'黑色 M')).toBeVisible();
  await expect(page.getByLabel('搜索商品')).not.toHaveValue('JK-801');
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
  await expect(button(page,'拍照比价')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button(page,'查价格').click();
  await signIn(page);
  await page.getByLabel('搜索商品').fill(garment.title);
  await button(page,'搜索').click();
  await expect(button(page,'黑色 M')).toBeVisible();
  await expect(page.getByLabel('搜索商品')).not.toHaveValue('JK-801');
});
