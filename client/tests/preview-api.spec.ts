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
  await page.goto('/#demo');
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
  await page.goto('/#demo');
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

test('generates for a commute and keeps its conditions on shoe swap and wardrobe refresh', async ({ page }) => {
  await connect(page, route => result(route));
  const commute = { occasion: '通勤', manualConditions: ['下雨', '需要步行'] };
  const rainBoots = makeSlot('shoes', 'rain', '雨靴');
  const walking = makeSlot('shoes', 'walk', '防水步行鞋');
  const requests: unknown[] = [];
  await page.route('**/api/v1/outfits/suggestions', route => {
    const body = route.request().postDataJSON();
    requests.push(body);
    return ok(route, {
      slots: [original[0], original[1], body.replacePosition ? walking : rainBoots],
      reasons: [body.replacePosition ? '步行鞋轻便，鞋面防水。' : '雨天通勤建议穿雨靴。'],
      missing: [{ position: 'outerwear', reason: '还缺一件雨衣' }],
    });
  });
  await page.getByText('调整条件').click();
  await page.getByLabel('场合').fill(' 通勤 ');
  await page.getByLabel(/手填条件/).fill(' 下雨 \n\n需要步行 ');
  await page.getByText('生成搭配').click();
  await expect(page.getByText('雨天通勤建议穿雨靴。')).toBeVisible();
  await expect(page.getByText(/还缺一件雨衣/)).toBeVisible();
  expect(requests[0]).toEqual(commute);
  await page.getByText('只换鞋').click();
  await expect(page.getByRole('status')).toContainText('已换上防水步行鞋');
  await expect(page.getByText('步行鞋轻便，鞋面防水。')).toBeVisible();
  expect(requests[1]).toEqual({
    ...commute, replacePosition: 'shoes',
    slots: [original[0], original[1], rainBoots].map(({ position, source, locked }) => ({ position, source, locked })),
  });
  await page.route('**/api/v1/wardrobe/items**', route => {
    const item = { itemId: 'coat', category: 'outerwear', title: '大衣', wearability: 'wearable', image: null };
    return route.request().method() === 'GET'
      ? ok(route, { items: [item], total: 1 }) : ok(route, { ...item, wearability: 'unavailable' });
  });
  await page.getByText('管理衣物').click();
  await page.getByRole('switch').click();
  await expect(page.getByRole('switch')).not.toBeChecked();
  await page.getByText('返回试搭').click();
  await expect(page.getByText('雨天通勤建议穿雨靴。')).toBeVisible();
  expect(requests[2]).toEqual(commute);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('validates conditions and retains a failed draft for retry without losing the last outfit', async ({ page }) => {
  await connect(page, route => result(route));
  const conditions = Array.from({ length: 8 }, (_, i) => '条件' + i);
  const occasion = '课'.repeat(60);
  let calls = 0;
  await page.route('**/api/v1/outfits/suggestions', route => {
    expect(route.request().postDataJSON()).toEqual({ occasion, manualConditions: conditions });
    if (++calls === 1) return fail(route, 503, 'SERVICE_UNAVAILABLE');
    if (calls === 2) return result(route, [{ ...original[0], availability: 'returned' }]);
    return result(route, [original[0]], [{ position: 'shoes', reason: '找不到合适的鞋' }]);
  });
  await page.getByText('调整条件').click();
  const scene = page.getByLabel('场合');
  const manual = page.getByLabel(/手填条件/);
  const submit = page.getByText('生成搭配');
  const status = page.getByRole('status');
  for (const invalid of ['   ', occasion + '堂']) {
    await scene.fill(invalid);
    await submit.click();
    await expect(status).toContainText('填写 1 至 60');
  }
  await scene.fill(occasion);
  for (const invalid of [conditions.concat('第九条').join('\n'), '风'.repeat(61)]) {
    await manual.fill(invalid);
    await submit.click();
    await expect(status).toContainText('最多填写 8 条');
  }
  expect(calls).toBe(0);
  await manual.fill(conditions.join('\n'));
  await submit.click();
  await expect(status).toContainText('暂时不可用');
  await expect(manual).toHaveValue(conditions.join('\n'));
  await submit.click();
  await expect(status).toContainText('不可穿');
  await page.getByText('取消').click();
  await expect(page.getByRole('img', { name: /无脸人台/ })).toHaveAccessibleName(/第一双鞋/);
  await page.getByText('调整条件').click();
  await expect(scene).toHaveValue('日常');
  await scene.fill(occasion);
  await manual.fill(conditions.join('\n'));
  await submit.click();
  await expect(status).toContainText('找不到合适的鞋');
  await page.getByText('获取搭配').click();
  await expect.poll(() => calls).toBe(4);
});

test('replaces the previous explanation and clears private conditions after sign-in expires', async ({ page }) => {
  await connect(page, route => result(route));
  const answers = new Map([
    ['下雨', '通勤有雨，鞋面防水。'],
    ['需要步行', '通勤步行，选择轻便的鞋。'],
  ]);
  await page.route('**/api/v1/outfits/suggestions', route => {
    const { occasion, manualConditions, replacePosition } = route.request().postDataJSON();
    if (replacePosition) return fail(route, 401, 'UNAUTHENTICATED');
    if (occasion === '日常') return result(route);
    expect(occasion).toBe('通勤');
    expect(manualConditions).toHaveLength(1);
    return ok(route, { slots: original, reasons: [answers.get(manualConditions[0])], missing: [] });
  });
  for (const [condition, reason] of answers) {
    await page.getByText('调整条件').click();
    await page.getByLabel('场合').fill('通勤');
    await page.getByLabel(/手填条件/).fill(condition);
    await page.getByText('生成搭配').click();
    await expect(page.getByText(reason)).toBeVisible();
  }
  await expect(page.getByText('通勤有雨，鞋面防水。')).toHaveCount(0);
  await page.getByText('只换鞋').click();
  await expect(page.getByRole('status')).toContainText('请重新登录');
  await page.getByLabel('邮箱').fill('second@example.test');
  await page.getByLabel('密码').fill('test-only');
  await page.getByText('登录并预览').click();
  await page.getByText('调整条件').click();
  await expect(page.getByLabel('场合')).toHaveValue('日常');
  await expect(page.getByLabel(/手填条件/)).toHaveValue('');
});

test('shoe-only responses preserve other gaps until a full outfit is generated', async ({ page }) => {
  await connect(page, route => result(route));
  const topGap = { position: 'top', reason: '衣橱中还没有可穿的上装。' };
  const noShoes = { position: 'shoes', reason: '暂无其他可替换的鞋履，已保留原搭配。' };
  let calls = 0;
  await page.route('**/api/v1/outfits/suggestions', route => {
    const body = route.request().postDataJSON();
    if (!body.replacePosition) {
      return body.occasion === '通勤'
        ? result(route, original.slice(1), [topGap])
        : result(route, original);
    }
    expect(body.slots.map((slot: { position: string }) => slot.position)).toEqual(['bottom', 'shoes']);
    switch (++calls) {
      case 1: return result(route, [original[1], alternate]);
      case 2: return result(route, [original[1], alternate], [noShoes]);
      case 3: return fail(route, 503, 'SERVICE_UNAVAILABLE');
      default: return result(route, original.slice(1), [{ ...topGap, reason: '请补充上装。' }]);
    }
  });
  const generate = async (occasion: string) => {
    await page.getByText('调整条件').click();
    await page.getByLabel('场合').fill(occasion);
    await page.getByText('生成搭配').click();
  };
  await generate('通勤');
  const gap = page.getByText(/衣橱中还没有可穿的上装/);
  const swap = page.getByRole('button', { name: '只换鞋' });
  const status = page.getByRole('status');
  await expect(gap).toBeVisible();
  for (const notice of ['已换上帆布鞋', noShoes.reason, '暂时不可用']) {
    await swap.click();
    await expect(status).toContainText(notice);
    await expect(gap).toBeVisible();
    await expect(page.getByRole('img', { name: /无脸人台/ })).toHaveAccessibleName(/灰裤子、帆布鞋/);
  }
  await swap.click();
  await expect(status).toContainText('已换上第一双鞋');
  await expect(gap).toHaveCount(0);
  await expect(page.getByText(/请补充上装/)).toHaveCount(1);
  await generate('日常');
  await expect(page.getByRole('img', { name: /无脸人台/ })).toHaveAccessibleName(/白衬衫/);
  await expect(page.getByText(/请补充上装/)).toHaveCount(0);
});

for (const code of ['UNAUTHENTICATED', 'TOKEN_EXPIRED']) {
  test('clears the conditions form before showing login after ' + code, async ({ page }) => {
    await connect(page, route => result(route));
    let refreshes = 0;
    await page.route('**/api/v1/auth/refresh', route => {
      refreshes++;
      return fail(route, 401, 'UNAUTHENTICATED');
    });
    await page.route('**/api/v1/outfits/suggestions', route => fail(route, 401, code));
    await page.getByText('调整条件').click();
    await page.getByLabel('场合').fill('周五面试');
    await page.getByLabel(/手填条件/).fill('需要步行');
    await page.getByText('生成搭配').click();
    await expect(page.getByRole('status')).toContainText('请重新登录');
    await expect(page.getByLabel('邮箱')).toHaveValue('');
    await expect(page.getByLabel('密码')).toHaveValue('');
    expect(refreshes).toBe(code === 'TOKEN_EXPIRED' ? 1 : 0);
  });
}

test('reviews parsed conditions, accepts manual corrections and keeps shoe swaps rule-based', async ({ page }) => {
  await connect(page, route => result(route, replacement));
  let parses = 0;
  let generations = 0;
  await page.route('**/outfits/conditions', route => {
    expect(route.request().postDataJSON()).toEqual({ text: '明天通勤要走路' });
    const conditions = ++parses === 1 ? null : { occasion: '通勤', manualConditions: ['步行'] };
    return ok(route, { conditions });
  });
  await page.route('**/outfits/suggestions', route => {
    const body = route.request().postDataJSON();
    if (body.replacePosition) {
      expect(body.useAI).toBeUndefined();
      return result(route, replacement);
    }
    expect(body).toEqual({ occasion: '通勤', manualConditions: ['长途步行'], useAI: true });
    const style = ++generations === 1 ? { strategy: 'ai', aiReason: '白灰搭配简洁' } : { strategy: 'rules' };
    return ok(route, { slots: original, reasons: [], missing: [], ...style });
  });
  await page.getByText('调整条件').click();
  const phrase = page.getByLabel('穿搭需求');
  const notes = page.getByLabel(/手填条件/);
  await notes.fill('已填写');
  await phrase.fill('明天通勤要走路');
  await phrase.press('Enter');
  await expect(page.getByRole('status')).toContainText('未能提取');
  await expect(phrase).toHaveValue('明天通勤要走路');
  await expect(notes).toHaveValue('已填写');
  await page.getByText('AI 提取条件').click();
  await expect(notes).toHaveValue('步行');
  await notes.fill('长途步行');
  await page.getByLabel(/AI 选搭/).check();
  await page.getByText('生成搭配').click();
  await expect(page.getByText(/白灰搭配简洁/)).toBeVisible();
  await page.getByText('只换鞋').click();
  await expect(page.getByRole('list', { name: '当前搭配' })).toContainText('帆布鞋');
  await expect(page.getByText(/白灰搭配简洁/)).toHaveCount(0);
  await page.getByText('调整条件').click();
  await page.getByLabel(/AI 选搭/).check();
  await page.getByText('生成搭配').click();
  await expect(page.getByText(/已按衣橱规则搭配/)).toBeVisible();
});
