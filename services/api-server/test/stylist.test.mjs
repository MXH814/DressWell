import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseOutfit, memberGatewayConfig, memberModels, parseConditions, recognizeGarment } from '../dist/src/stylist.generated.js';

const config = { endpoint: 'https://model.example.test/v1/chat/completions', model: 'test-model', key: 'fixture' };
const conditions = { occasion: '上班', manualConditions: ['步行'] };
const choices = [{ id: 'private-id-1', title: '衬衫' }, { id: 'private-id-2', title: '夹克' }];
const build = ([item]) => ({
  slots: [{ position: 'top', source: { itemId: item.id }, snapshot: { title: item.title } }],
  reasons: ['原始标签依据'],
});
const response = content => Response.json({choices: [{message: {content: JSON.stringify(content)}}]});

test('disabled models and invalid replies return the rule-based selection', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => { throw new Error('upstream error'); });
  assert.equal(await parseConditions(undefined, '上班'), null);
  assert.equal((await chooseOutfit(undefined, conditions, choices, build)).strategy, 'rules');
  assert.equal(mock.mock.callCount(), 0);
  for (const reply of [() => Promise.reject(new DOMException('timeout', 'TimeoutError')),
    () => new Response('busy', {status: 429}), () => new Response('not json'),
    () => response({number: 9, reason: '未知', occasion:'上班', manualConditions:['']})]) {
    mock.mock.mockImplementation(reply);
    assert.equal(await parseConditions(config, '上班'), null);
    const result = await chooseOutfit(config, conditions, choices, build);
    assert.deepEqual(result, {...build(choices), strategy: 'rules'});
  }
});

test('only an existing combination can be selected, with no private references in model input', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, config.endpoint);
    const request = JSON.parse(options.body);
    assert.equal(request.model, config.model);
    const prompt = JSON.parse(request.messages[1].content);
    assert.deepEqual(prompt.outfits.map(o => o.pieces[0].title), choices.map(item => item.title));
    assert.doesNotMatch(options.body, /private-id|signedUrl|assetId/);
    return response({ number: 2, reason: '夹克配牛仔裤', slots: ['forged'] });
  });
  const result = await chooseOutfit(config, conditions, choices, items => ({
    ...build(items), slots: [{ ...build(items).slots[0], image: { assetId: 'private-id' } }],
  }));
  assert.equal(result.strategy, 'ai');
  assert.equal(result.slots[0].snapshot.title, '夹克');
  assert.deepEqual(result.reasons, ['原始标签依据']);
});

test('vision uses bytes only, rejects imaginary categories and skips large files', async t => {
  const photo = {objectKey:'private-path', mimeType:'image/webp', sizeBytes:3};
  const read = () => new Response('abc', {headers:{'content-type':'image/webp'}});
  const top = {title:'棉衬衫',color:'白色',category:'top'};
  const mock = t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.doesNotMatch(options.body, /private-path/);
    assert.match(options.body, /data:image\/webp;base64,YWJj/);
    return response(top);
  });
  assert.equal(await recognizeGarment(config, {...photo, sizeBytes: 9000000}, read), null);
  assert.equal(mock.mock.callCount(), 0);
  assert.deepEqual(await recognizeGarment(config, photo, read), top);
  mock.mock.mockImplementation(() => response({...top, category:'made-up'}));
  assert.equal(await recognizeGarment(config, photo, read), null);
});

test('extracts editable conditions and ignores unrelated fields in the model reply', async t => {
  t.mock.method(globalThis, 'fetch', async () => response({
    occasion: ' 上班 ', manualConditions: ['步行', ' 步行 '], useAI: true,
  }));
  assert.deepEqual(await parseConditions(config, '步行上班'), conditions);
});

test('member models bind each request to its own AIDAP origin', async t => {
  const branch = 'https://br-check.supabase.aidap-global.cn-beijing.volces.com';
  const legacy = { CHAT_MODEL_BASE_URL: 'https://other.example.test', CHAT_MODEL_API_KEY: 'fixture',
    VISION_MODEL_BASE_URL: 'https://other.example.test', VISION_MODEL_API_KEY: 'fixture' };
  const disabled = memberModels(name => legacy[name]);
  assert.equal(disabled, undefined);
  const settings = { ...legacy, DRESSWELL_MEMBER_MODELS: 'true', VISION_MODEL_NAME: 'vision-model' };
  const env = { supabaseUrl: branch, serviceRoleKey: 'admin', anonKey: 'anon',
    memberModels: memberModels(name => settings[name]) };
  for (const kind of ['chat', 'vision']) {
    assert.equal(memberGatewayConfig({ ...env, memberModels: disabled }, 'member', 'member-a', kind), undefined);
    for (const invalid of ['', ' ', 'anon', 'admin']) {
      assert.equal(memberGatewayConfig(env, 'member', invalid, kind), undefined);
    }
    assert.equal(memberGatewayConfig(env, 'quote_maintainer', 'member-a', kind), undefined);
    assert.equal(memberGatewayConfig(env, undefined, 'member-a', kind), undefined);
  }
  assert.deepEqual(memberGatewayConfig(env, 'member', 'member-a', 'vision'),
    { endpoint: branch + '/v1/chat/completions', model: 'vision-model', key: 'member-a' });
  for (const invalid of [branch + '.invalid', branch + '/v1', branch.replace('https:', 'http:'),
    'https://model.example.test', branch + '@example.test', branch + '?redirect=external']) {
    assert.equal(memberGatewayConfig({ ...env, supabaseUrl: invalid }, 'member', 'member-a', 'chat'), undefined);
  }
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, branch + '/v1/chat/completions');
    assert.equal(init.redirect, 'error');
    seen.push(init.headers.Authorization);
    assert.deepEqual(JSON.parse(init.body).thinking, {type: 'disabled'});
    return response(conditions);
  });
  const both = await Promise.all(['member-a','member-b'].map(token =>
    parseConditions(memberGatewayConfig(env, 'member', token, 'chat'), '上班步行')));
  assert.deepEqual(both, [conditions,conditions]);
  assert.deepEqual(seen, ['Bearer member-a','Bearer member-b']);
});
