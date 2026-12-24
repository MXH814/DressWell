import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, startSession, withSession, type Session } from '../src/previewApi.ts';
import { member } from './member.ts';

const original = { userId: 'member-1', accessToken: 'old', refreshToken: 'first' };
const expired = () => new ApiError(401, 'TOKEN_EXPIRED', 'expired');
const ok = (data: unknown) => Response.json({ success: true, data });

test('only active member credentials are accepted', async t => {
  const active = member('access', 'refresh');
  const credentials = { email: 'member@example.test', password: 'example' };
  let response: unknown;
  t.mock.method(globalThis, 'fetch', async () => ok(response));
  for (const patch of [
    { confirmationRequired: undefined }, { user: null }, { user: { role: 'member', userId: ' ' } },
    { user: { role: 'guest', userId: 'guest' } }, { expiresIn: 0 }, { expiresIn: 1.5 },
    { tokenType: 'Basic' }, { accessToken: ' ' }, { refreshToken: null },
  ]) {
    response = { ...active, ...patch };
    await assert.rejects(startSession(credentials), /登录|成员/);
  }
});

test('one refresh per session even when an old request expires after rotation', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.equal(path, '/api/v1/auth/refresh');
    const { refreshToken } = JSON.parse(String(init.body));
    calls.push(refreshToken);
    return ok(member('new-' + refreshToken, 'rotated-' + refreshToken));
  });
  const updates: Session[] = [];
  const run = (session: Session) => withSession(session, next => updates.push(next), async token => {
    if (token === 'old') throw expired();
    return token;
  });
  const a = { ...original };
  const b = { ...original, refreshToken: 'other' };
  assert.deepEqual(await Promise.all([run(a), run(a), run(b)]), ['new-first', 'new-first', 'new-other']);
  assert.equal(await run(a), 'new-first');
  assert.deepEqual(calls, ['first', 'other']);
  assert.deepEqual(updates.map(s => s.refreshToken), ['rotated-first', 'rotated-other']);
});

test('failed refresh rejects all waiters without replaying, and a fresh login is independent', async t => {
  const session = { ...original };
  let refreshes = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++refreshes === 1) throw new TypeError('offline');
    return ok(member('new', 'rotated'));
  });
  let attempts = 0;
  const run = (s: Session) => withSession(s, () => {}, async token => {
    attempts++;
    if (token === 'old') throw expired();
    return token;
  });
  await Promise.all([run(session), run(session)].map(p => assert.rejects(p, { status: 401, code: 'UNAUTHENTICATED' })));
  assert.equal(attempts, 2);
  assert.equal(refreshes, 1);
  assert.equal(await run({ ...original }), 'new');
});

test('a second 401 ends retry and unrelated failures do not refresh', async t => {
  const refresh = t.mock.method(globalThis, 'fetch', async () => ok(member('new', 'rotated')));
  for (const code of ['TOKEN_EXPIRED', 'UNAUTHENTICATED']) {
    let attempts = 0;
    await assert.rejects(withSession({ ...original }, () => {}, async () => {
      attempts++;
      throw new ApiError(401, code, 'failed');
    }), { status: 401 });
    assert.equal(attempts, code === 'TOKEN_EXPIRED' ? 2 : 1);
  }
  assert.equal(refresh.mock.callCount(), 1);
});
