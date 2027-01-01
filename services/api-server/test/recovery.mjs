// UC-22: a fresh browser process on every reopen, with the same local account and data.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { addGarment, imageBytes, testClient } from './http.mjs';
import { api, requireClient, server } from './client.mjs';

const { chromium, expect } = requireClient('@playwright/test');
const occasion = '下周四面试';
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function prepare() {
  const member = await testClient(api + '/api/v1').member();
  await addGarment(member, 'shirt', 'top', '日常上衣');
  const jeans = await addGarment(member, 'jeans', 'bottom', '原色牛仔裤');
  const shoes = await addGarment(member, 'loafers', 'shoes', '棕色乐福鞋');
  const slots = [jeans, shoes].map(item => ({
    position: item.category, source: { type: 'wardrobe', itemId: item.itemId }, locked: false,
  }));
  for (let i = 1; i <= 9; i++) {
    await member.call('saveOutfit', { body: { occasion: '日常 ' + i, manualConditions: [], slots } });
  }
  return member;
}

// Use one CDP session for throttling and disconnects. A second session can change
// navigator.onLine while requests still succeed under the original throttle.
function setNetwork(network, offline) {
  return network.send('Network.emulateNetworkConditions', {
    offline, latency: 50, downloadThroughput: 2_500_000, uploadThroughput: 625_000,
  });
}

async function disconnect({ page, network }) {
  await setNetwork(network, true);
  const offline = await page.evaluate(async () => {
    try {
      await fetch('/api/v1/health/ready', { cache: 'no-store' });
      return false;
    } catch (error) {
      return !navigator.onLine && error instanceof TypeError;
    }
  });
  assert.ok(offline, 'Expected a disconnected browser and a failed HTTP request');
}

async function login(browser, credentials) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
  const network = await page.context().newCDPSession(page);
  await network.send('Network.enable');
  await setNetwork(network, false);
  await page.goto(server.resolvedUrls.local[0] + '#closet');
  await page.getByLabel('邮箱').fill(credentials.email);
  await page.getByLabel('密码').fill(credentials.password);
  await button(page, '登录并预览').click();
  await expect(button(page, '已保存搭配')).toBeEnabled();
  return { page, network };
}

async function clickForData(control, method, path) {
  const [response] = await Promise.all([
    control.page().waitForResponse(r => r.request().method() === method && new URL(r.url()).pathname === '/api/v1/' + path),
    control.click(),
  ]);
  assert.ok(response.ok(), method + ' ' + path + ' returned ' + response.status());
  return (await response.json()).data;
}

async function saveTarget(page) {
  await button(page, '待购清单').click();
  await button(page, '＋ 添加待购款').click();
  await page.getByLabel('衣物名称').fill('面试衬衫');
  await page.getByLabel('商品截图').setInputFiles({ name: 'shirt.webp', mimeType: 'image/webp', buffer: imageBytes() });
  await page.getByLabel('颜色', { exact: true }).fill('白色');
  await page.getByLabel('尺码', { exact: true }).fill('M');
  await button(page, '保存待购款').click();
  await button(page, '用我的衣物试搭').click();
  await page.getByLabel('场合').fill(occasion);
  await page.getByLabel('搭配条件').fill('需要步行');
  await expect(page.getByRole('group', { name: '本套单品' }).locator('strong')).toHaveCount(3);
  const saved = await clickForData(button(page, '保存这套搭配'), 'POST', 'outfits');
  await checkDisplay(page);
  return saved;
}

// Signed URLs can rotate between sessions. Compare the stored image identity per position.
function snapshot(look) {
  return {
    outfitId: look.outfitId, occasion: look.occasion, manualConditions: look.manualConditions,
    slots: look.slots.map(({ position, source, locked, availability, candidateState, snapshot, image }) => ({
      position, source, locked, availability, candidateState, snapshot, assetId: image.assetId,
    })).sort((a, b) => a.position.localeCompare(b.position)),
  };
}

async function checkDisplay(page) {
  await expect(page.getByRole('heading', { name: occasion, exact: true })).toBeVisible();
  const pieces = page.locator('.pieces li');
  await expect(pieces).toHaveCount(3);
  const shirt = pieces.filter({ hasText: '面试衬衫' });
  await expect(shirt.getByText('候选 · 待购 · 未入橱')).toBeInViewport();
  await expect(shirt.getByText('保存时规格 · 白色 · M · 待核实')).toBeInViewport();
  for (const name of ['原色牛仔裤', '棕色乐福鞋']) {
    await expect(pieces.filter({ hasText: name }).getByText('我的衣橱 · 可穿')).toBeInViewport();
  }
  // A cached image can finish loading before the page shows it.
  await page.waitForFunction(() => {
    const images = [...document.querySelectorAll('.pieces li img')];
    return images.length === 3 && images.every(img => img.complete && img.naturalWidth > 0 &&
      img.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
  });
  for (const piece of await pieces.all()) {
    const image = piece.locator('img');
    await expect(image).toBeVisible();
    await expect(image).toBeInViewport({ timeout: 30_000 });
  }
}

async function recover(page, saved, round) {
  const start = performance.now();
  const list = await clickForData(button(page, '已保存搭配'), 'GET', 'outfits');
  assert.equal(list.total, 10);
  assert.equal(list.items.length, 10);
  assert.equal(list.items.filter(row => row.outfitId === saved.outfitId).length, 1);
  const row = page.getByRole('button', { name: occasion });
  await expect(row).toHaveCount(1);
  const detail = await clickForData(row, 'GET', 'outfits/' + saved.outfitId);
  assert.deepEqual(snapshot(detail), snapshot(saved));
  await checkDisplay(page);
  const elapsed = performance.now() - start;
  assert.ok(elapsed <= 30_000, 'UC-22 exceeded 30 seconds');
  console.log('UC-22 round', round, 'of 3: one match in ten, three pieces verified,', Math.ceil(elapsed), 'ms');
}

async function retry(session, saved) {
  const { page, network } = session;
  const reload = button(page, '重新读取搭配');
  await disconnect(session);
  await reload.click();
  await expect(page.getByRole('status')).toContainText('连接失败');
  await checkDisplay(page);
  await setNetwork(network, false);
  const result = await clickForData(reload, 'GET', 'outfits/' + saved.outfitId);
  assert.deepEqual(snapshot(result), snapshot(saved));
  await expect(page.getByRole('status')).toBeEmpty();
  await checkDisplay(page);
  console.log('UC-22 offline detail retained, retry matched saved outfit');
}

const launch = () => chromium.launch({ channel: process.env.BROWSER_CHANNEL });
let browser;
try {
  await server.listen();
  const member = await prepare();
  browser = await launch();
  let session = await login(browser, member.credentials);
  const saved = await saveTarget(session.page);
  assert.equal((await member.call('listOutfits')).total, 10);
  for (let round = 1; round <= 3; round++) {
    await disconnect(session);
    await delay(10_100);
    await browser.close();
    browser = await launch();
    session = await login(browser, member.credentials);
    await recover(session.page, saved, round);
  }
  await retry(session, saved);
} finally {
  await browser?.close();
  await server.close();
}
