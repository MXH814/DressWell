import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseOutfit, modelConfig, parseConditions, recognizeGarment } from '../dist/src/stylist.generated.js';

const config = { endpoint: 'https://model.example.test/v1/chat/completions', model: 'test-model', key: 'fixture' };
const conditions = { occasion: '上班', manualConditions: ['步行'] };
const choices = [{ id: 'private-id-1', title: '衬衫' }, { id: 'private-id-2', title: '夹克' }];
const build = ([item]) => ({
  slots: [{ position: 'top', source: { itemId: item.id }, snapshot: { title: item.title } }],
  reasons: ['原始标签依据'],
});
const response = content => Response.json({choices: [{message: {content: JSON.stringify(content)}}]});

test('missing credentials, non-HTTPS remote endpoints and invalid replies fail closed', async t => {
  assert.equal(modelConfig(() => undefined, 'CHAT'), undefined);
  const env = {CHAT_MODEL_API_KEY: 'fixture', CHAT_MODEL_BASE_URL: 'http://example.test'};
  assert.equal(modelConfig(k => env[k], 'CHAT'), undefined);
  env.CHAT_MODEL_BASE_URL = 'https://example.test/v1';
  env.SUPABASE_SERVICE_ROLE_KEY = env.CHAT_MODEL_API_KEY;
  assert.equal(modelConfig(k => env[k], 'CHAT'), undefined);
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
  const env = { CHAT_MODEL_BASE_URL: 'https://model.example.test/v1/', CHAT_MODEL_API_KEY: 'fixture', CHAT_MODEL_NAME: 'test-model' };
  assert.deepEqual(modelConfig(k => env[k], 'CHAT'), config);
  t.mock.method(globalThis, 'fetch', async () => response({
    occasion: ' 上班 ', manualConditions: ['步行', ' 步行 '], useAI: true,
  }));
  assert.deepEqual(await parseConditions(config, '步行上班'), conditions);
});
