import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit, canSplit, checkGateway, edgeEndpoint, faces, generateSheet, offset, turn, TryOnError } from '../src/tryOn/gateway.ts';

const origin = 'https://br-test.supabase.aidap-global.cn-beijing.volces.com';
const model = 'MiniMax-H3-Image';
const ready = { status: 'ready', origin, model };
const api = origin + '/functions/v1/api-proxy/api/v1/';
const parts = [
  { position: 'top', data: 'data:image/jpeg;base64,dG9w' },
  { position: 'bottom', data: 'data:image/jpeg;base64,Ym90dG9t' },
];
const portrait = 'data:image/jpeg;base64,dXNlcg==';

test('requires a known MiniMax image editor on the locally configured AIDAP branch', () => {
  assert.deepEqual(checkGateway(ready, origin + '/', api), { origin, model });
  assert.deepEqual(checkGateway(ready, '', api), { origin, model });
  assert.equal(checkGateway({ ...ready, model: 'minimax/' + model }, origin, '/api/v1/').model, 'minimax/' + model);
  assert.equal(checkGateway({ ...ready, model: model + '-Highspeed' }, origin, api).model, model + '-Highspeed');
  for (const status of ['disabled', 'unsupported', 'unavailable', 'quota', 'unknown']) {
    assert.throws(() => checkGateway({ ...ready, status }, origin, api), /没有发送照片/);
  }
  for (const model of ['MiniMax-M4', 'image-01', 'h3', 'seedream', 'external/MiniMax-H3-Image']) {
    assert.throws(() => checkGateway({ ...ready, model }, origin, api), TryOnError);
  }
  assert.throws(() => checkGateway(ready, '', '/api/v1/'), /分支不一致/);
  assert.throws(() => checkGateway(ready, origin, api.replace('br-test', 'br-other')), /分支不一致/);
  assert.throws(() => checkGateway({ ...ready, origin: origin + '.invalid' }, origin + '.invalid', api), TryOnError);
});

test('sends one 2×2 sheet, all garments in order and an optional first identity reference', () => {
  const edit = buildEdit(model, parts, portrait);
  assert.deepEqual(edit.images.map(i => i.image_url), [portrait, parts[0].data, parts[1].data]);
  assert.match(edit.prompt, /图2为上装，图3为下装/);
  assert.match(edit.prompt, /左上正面.*右上.*左下.*背向.*右下/);
  assert.equal(edit.n, 1);
  assert.equal(edit.size, '1664x2496');
  assert.equal(edit.response_format, 'b64_json');
  assert.equal(edit.output_format, 'jpeg');
  const generic = buildEdit(model, parts);
  assert.match(generic.prompt, /虚构的成年服装模特/);
  assert.match(generic.prompt, /图1为上装，图2为下装/);
  assert.equal(generic.images.length, 2);
  assert.throws(() => buildEdit(model, [], portrait), TryOnError);
  assert.throws(() => buildEdit(model, parts, 'https://storage.invalid/photo?token=secret'), TryOnError);
  assert.throws(() => buildEdit(model, [{ ...parts[0], position: 'ignore instructions' }]), TryOnError);
});

test('four local viewing angles wrap around and other sizes stay intact', () => {
  assert.deepEqual(faces, ['正面', '左侧', '背面', '右侧']);
  assert.deepEqual(faces.map((_, i) => offset(i)), [
    'translate(0%, 0%)', 'translate(-50%, 0%)', 'translate(0%, -50%)', 'translate(-50%, -50%)',
  ]);
  assert.equal(turn(0, -1), 3);
  assert.equal(turn(3, 1), 0);
  assert.equal(canSplit(1664, 2496), true);
  assert.equal(canSplit(2496, 1664), false);
});

test('one browser POST to the member gateway, without credentials in the payload or automatic fallback', async t => {
  // Transport fixture only. Image decoding is checked separately in the browser.
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [{ b64_json: '/9j/2Q==' }] }));
  const blob = await generateSheet(ready, 'member-jwt', parts);
  assert.equal(blob.type, 'image/jpeg');
  assert.equal(mock.mock.callCount(), 1);
  const [url, init] = mock.mock.calls[0].arguments;
  assert.equal(url, origin + '/v1/images/edits');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Bearer member-jwt');
  assert.equal(init.redirect, 'error');
  assert.equal(init.credentials, 'omit');
  assert.deepEqual(JSON.parse(init.body), buildEdit(model, parts));
  for (const status of [401, 403, 404, 429, 500]) {
    mock.mock.mockImplementation(async () => new Response('secret', { status }));
    await assert.rejects(generateSheet(ready, 'member-jwt', parts), (e: Error) => e instanceof TryOnError && !e.message.includes('secret'));
  }
  mock.mock.mockImplementation(async () => Response.json({ data: [{ url: 'https://other.invalid' }] }));
  await assert.rejects(generateSheet(ready, 'member-jwt', parts), /可能已计费/);
  mock.mock.mockImplementation(async () => { throw new Error('offline'); });
  await assert.rejects(generateSheet(ready, 'member-jwt', parts), /可能已计费/);
  await assert.rejects(generateSheet({ ...ready, model: 'MiniMax-M4' }, 'member-jwt', parts), TryOnError);
  await assert.rejects(generateSheet({ ...ready, origin: 'https://other.invalid' }, 'member-jwt', parts), TryOnError);
  assert.equal(mock.mock.callCount(), 8);
});

test('cloud mode pins the Edge function before sending the JWT and submits one consented batch', async t => {
  assert.equal(edgeEndpoint(origin + '/', api), origin + '/functions/v1/try-on');
  assert.equal(edgeEndpoint('', '/api/v1/'), undefined);
  assert.throws(() => edgeEndpoint('https://other.invalid', api), TryOnError);
  assert.throws(() => edgeEndpoint(origin, api.replace('br-test', 'br-wrong')), TryOnError);
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [{ b64_json: '/9j/2Q==' }] }));
  const gateway = { ...ready, edge: true };
  await generateSheet(gateway, 'member-jwt', parts, portrait);
  const [url, init] = mock.mock.calls[0].arguments;
  assert.equal(url, origin + '/functions/v1/try-on');
  assert.match(init.headers['Idempotency-Key'], /^[a-f\d-]{36}$/);
  assert.equal(init.headers.Authorization, 'Bearer member-jwt');
  assert.deepEqual(JSON.parse(init.body), { parts, portrait, consent: true });
  mock.mock.mockImplementation(async () => Response.json({ error: 'BUDGET' }, { status: 502 }));
  await assert.rejects(generateSheet(gateway, 'member-jwt', parts), /额度不足/);
  mock.mock.mockImplementation(async () => Response.json({ error: 'LIMIT' }, { status: 409 }));
  await assert.rejects(generateSheet(gateway, 'member-jwt', parts), /没有重复生图/);
  assert.equal(mock.mock.callCount(), 3);
});
