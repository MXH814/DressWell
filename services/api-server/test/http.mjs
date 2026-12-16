import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';

export function requireLocalStack() {
  assert.equal(process.env.DRESSWELL_TEST_ISOLATED, '1', 'Use the disposable API test stack');
  assert.equal(process.env.SUPABASE_URL, 'http://127.0.0.1:55221');
  for (const env of ['DATABASE_URL', 'DIRECT_URL']) {
    const url = new URL(process.env[env]);
    assert.equal(url.host, '127.0.0.1:55222');
    assert.equal(url.pathname, '/postgres');
    assert.equal(url.search, '');
  }
}

// The test client independently checks response schemas, including error
// envelopes, against the source document (not the copy embedded in the build).
const spec = parse(readFileSync(new URL('../../../docs/api/openapi.yaml', import.meta.url), 'utf8'));
const validator = new Ajv2020({ strict: false });
addFormats(validator);
validator.addSchema(spec, 'spec');
const endpoints = new Map();
for (const [template, path] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(path)) {
    if (!op.operationId) continue;
    endpoints.set(op.operationId, {
      ...op, method: method.toUpperCase(), template,
      keyed: op.parameters?.some(p => p.$ref?.endsWith('/IdempotencyKey')),
      success: Number(Object.keys(op.responses).find(k => k.startsWith('2'))),
    });
  }
}

export function testClient(baseUrl) {
  const passed = new Set();
  const times = [];
  async function api(name, options = {}) {
    const op = endpoints.get(name);
    assert.ok(op, 'Unknown operation ' + name);
    const { token, body, path, query, key = op.keyed ? randomUUID() : undefined } = options;
    const pathname = op.template.replace(/\{(\w+)\}/g, (_, field) => encodeURIComponent(path[field]));
    const url = new URL(baseUrl + pathname);
    if (query) url.search = new URLSearchParams(query);
    const start = performance.now();
    const response = await fetch(url, {
      method: op.method, redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: 'Bearer ' + token }),
        ...(key && { 'Idempotency-Key': key }),
      },
      body: JSON.stringify(body),
    });
    const payload = await response.json();
    const elapsed = performance.now() - start;
    times.push({ name, elapsed, status: response.status });
    const error = options.error ?? (response.ok ? undefined : options.allowedConflict);
    const expected = error ? spec['x-error-codes'][error].status : op.success;
    assert.equal(response.status, expected, name + ' returned ' + response.status + ' ' + (payload.error?.code ?? ''));
    const ref = (op.responses[expected] ?? op.responses.default).$ref;
    const check = validator.getSchema('spec' + ref + '/content/application~1json/schema');
    assert.ok(check(payload), name + ' ' + validator.errorsText(check.errors));
    assert.match(response.headers.get('cache-control') ?? '', /private, no-store/);
    assert.equal(response.headers.get('x-request-id'), payload.requestId);
    assert.equal(payload.success, !error, name);
    if (error) {
      assert.equal(payload.error.code, error, name);
      return payload.error;
    }
    passed.add(name);
    return payload.data;
  }
  async function member() {
    const credentials = { email: randomUUID() + '@example.com', password: randomUUID() + 'A1!' };
    const session = await api('register', { body: { ...credentials, displayName: '试搭用户' } });
    assert.equal(session.confirmationRequired, false);
    assert.equal(session.user.role, 'member');
    return {
      credentials, session, userId: session.user.userId, token: session.accessToken,
      call: (name, options) => api(name, { token: session.accessToken, ...options }),
    };
  }
  function report() {
    const missing = [...endpoints.keys()].filter(op => !passed.has(op));
    const values = times.map(t => t.elapsed).sort((a,b) => a-b);
    const percentile = p => Math.round(values[Math.ceil(p * values.length) - 1]);
    console.log('HTTP', times.length, 'requests, successes across', passed.size + '/' + endpoints.size,
      'operations, p50', percentile(0.5), 'ms, p95', percentile(0.95), 'ms, max', percentile(1), 'ms');
    assert.deepEqual(missing, []);
  }
  return { api, member, report };
}

export function imageBytes(name = 'shirt') {
  return readFileSync(new URL('../../../client/src/assets/' + name + '.webp', import.meta.url));
}

export async function putImage({ uploadTarget }, bytes) {
  const { uploadUrl, method, headers } = uploadTarget;
  assert.equal(new URL(uploadUrl).origin, process.env.SUPABASE_URL);
  assert.equal(method, 'PUT');
  assert.equal(Object.keys(headers).some(k => k.toLowerCase() === 'authorization'), false);
  const result = await fetch(uploadUrl, { method, headers, body: bytes, redirect: 'error' });
  assert.equal(result.ok, true, 'direct upload ' + result.status);
  await result.arrayBuffer();
}

export async function verifyRead(ref, bytes) {
  assert.equal(new URL(ref.signedUrl).origin, process.env.SUPABASE_URL);
  assert.ok(Date.parse(ref.expiresAt) > Date.now());
  const response = await fetch(ref.signedUrl, { redirect: 'error' });
  assert.equal(response.status, 200);
  assert.ok(bytes.equals(Buffer.from(await response.arrayBuffer())), 'The photo bytes must match');
}

export async function addGarment(member, name, category, title) {
  const bytes = imageBytes(name);
  const ticket = await member.call('createImageUpload', {
    body: { sourceType: 'wardrobe_photo', contentType: 'image/webp', sizeBytes: bytes.length },
  });
  await putImage(ticket, bytes);
  await member.call('completeImageUpload', { path: { assetId: ticket.assetId } });
  return member.call('createWardrobeItem', {
    body: { category, title, primaryAssetId: ticket.assetId, sceneTags: ['日常'] },
  });
}
