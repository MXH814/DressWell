// Run against an isolated checkout of the client with its own npm ci.
// No route interception. Vite proxies requests to a real loopback API.
import assert from 'node:assert/strict';
import { addGarment, testClient } from './http.mjs';
import { api, requireClient, server } from './client.mjs';

const { chromium, expect } = requireClient('@playwright/test');
const client = testClient(api + '/api/v1');

let browser;
try {
  await server.listen();
  const member = await client.member();
  const { credentials } = member;
  browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
  const images = new Set();
  const calls = [];
  let suggestions = 0;
  page.on('request', r => {
    if (r.url().endsWith('/outfits/suggestions')) suggestions++;
  });
  page.on('response', r => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/api/v1/')) calls.push([path, r.status()]);
  });
  page.on('requestfinished', request => {
    if (new URL(request.url()).pathname.includes('/object/sign/')) {
      request.response().then(res => { if (res?.ok()) images.add(request.url()); });
    }
  });
  const button = name => page.getByRole('button', { name, exact: true });
  const status = page.getByRole('status');
  async function preview(label, name, doubleClick = false) {
    const started = performance.now();
    const [res] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/outfits/suggestions') && r.status() === 200),
      doubleClick ? button(name).dblclick() : button(name).click(),
    ]);
    const { data } = await res.json();
    await expect(page.locator('.garments li')).toHaveCount(data.slots.length);
    await expect(status).not.toHaveText('正在读取衣橱…');
    for (const slot of data.slots) {
      await expect(page.locator('.garments')).toContainText(slot.snapshot.title);
      const image = page.locator('[data-slot="' + slot.position + '"] image');
      await expect.poll(() => image.getAttribute('href').then(url =>
        url === slot.image.signedUrl && images.has(url))).toBe(true);
    }
    console.log(label, Math.round(performance.now() - started) + ' ms', data.slots.map(s => s.snapshot.title));
    return data;
  }
  async function signIn(label) {
    await page.goto('http://127.0.0.1:55231/#demo');
    await button('我的鞋柜').click();
    await button('连接个人衣橱').click();
    await page.getByLabel('邮箱').fill(credentials.email);
    await page.getByLabel('密码').fill(credentials.password);
    return preview(label, '登录并预览');
  }
  const empty = await signIn('empty wardrobe');
  assert.equal(empty.slots.length, 0);
  await expect(button('添加衣物')).toBeVisible();
  await button('首页').click();
  await button('退出登录').click();
  await addGarment(member, 'shirt', 'top', '白衬衫');
  await addGarment(member, 'jeans', 'bottom', '原色牛仔裤');
  await addGarment(member, 'sneakers', 'shoes', '白运动鞋');
  const login = page.waitForResponse(r => r.url().endsWith('/auth/login'));
  const initial = await signIn('sign in and preview');
  const { data: session } = await (await login).json();
  assert.equal(initial.slots.length, 3);
  const before = await preview('no alternative', '只换鞋');
  assert.deepEqual(before.slots.map(s => s.source), initial.slots.map(s => s.source));
  assert.ok(before.missing.some(m => m.position === 'shoes'));
  await expect(status).toContainText('保留');
  // If the local Auth instance is running with a short JWT lifetime, exercise
  // the client's actual refresh-and-retry branch using the issued access token.
  if (session.expiresIn <= 90) {
    const { exp } = JSON.parse(Buffer.from(session.accessToken.split('.')[1], 'base64url'));
    await page.waitForFunction(t => Date.now() >= t, exp * 1000 + 1000, { timeout: 95000, polling: 250 });
    member.session.accessToken = (await client.api('login', { body: credentials })).accessToken;
  }
  await addGarment(member, 'loafers', 'shoes', '棕色乐福鞋');
  const after = await preview('replace shoes', '只换鞋');
  await expect(status).toContainText('已换上棕色乐福鞋');
  for (const slot of after.slots) {
    const old = before.slots.find(s => s.position === slot.position);
    if (slot.position === 'shoes') assert.notDeepEqual(slot.source, old.source);
    else {
      assert.deepEqual(slot.source, old.source);
      assert.equal(slot.locked, true);
    }
  }
  const refreshed = session.expiresIn <= 90;
  if (refreshed) {
    assert.deepEqual(calls.slice(-3), [
      ['/api/v1/outfits/suggestions', 401], ['/api/v1/auth/refresh', 200], ['/api/v1/outfits/suggestions', 200],
    ]);
    console.log('Expired token refreshed once, preview retried once');
  }
  assert.equal(calls.filter(([url]) => url.endsWith('/suggestions')).length, refreshed ? 5 : 4);
  assert.ok(calls.slice(0, refreshed ? -3 : undefined).every(([, status]) => status === 200));

  // A different session changes the current shoe while this page is open.
  // The real API returns a conflict. The client must retain its preview.
  await page.setViewportSize({ width: 360, height: 800 });
  const displayed = () => page.locator('.garments li span').allTextContents();
  const last = await displayed();
  assert.equal(last.length, 3);
  const shoeId = after.slots.find(s => s.position === 'shoes').source.itemId;
  const change = wearability => member.call('updateWardrobeItem', {
    path: { itemId: shoeId }, body: { wearability },
  });
  await change('unavailable');
  const conflictStart = performance.now();
  const [conflict] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/outfits/suggestions')),
    button('只换鞋').click(),
  ]);
  assert.equal(conflict.status(), 409);
  assert.equal((await conflict.json()).error.code, 'ITEM_NOT_WEARABLE');
  await expect(status).toContainText('不可穿');
  assert.deepEqual(await displayed(), last);
  console.log('Conflict kept previous preview', Math.round(performance.now() - conflictStart), 'ms');
  await change('wearable');
  await page.context().setOffline(true);
  try {
    const disconnected = performance.now();
    await button('只换鞋').click();
    await expect(status).toContainText('连接失败');
    assert.deepEqual(await displayed(), last);
    console.log('Offline kept previous preview', Math.round(performance.now() - disconnected), 'ms');
  } finally {
    await page.context().setOffline(false);
  }
  const requestsBefore = suggestions;
  await preview('retry after reconnect', '只换鞋', true);
  await expect(status).toContainText('已换上白运动鞋');
  assert.equal(suggestions - requestsBefore, 1, 'A double click must only submit one request');
  assert.equal((await member.call('listOutfits')).total, 0);
  console.log('All signed images loaded, no saved outfits, double click submitted once');
} finally {
  await browser?.close();
  await server.close();
}
