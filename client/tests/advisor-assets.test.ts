import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import { readAsset } from '../src/advisorAssets.ts';
import { request } from '../src/previewApi.ts';

test('recover missing model parts in order and refuse corrupt code before use', async t => {
  const data = Buffer.from('public model bytes');
  const compressed = gzipSync(data);
  const chunks = [compressed.subarray(0, 4), compressed.subarray(4, 14), compressed.subarray(14)];
  const manifest = {
    sha256: createHash('sha256').update(data).digest('hex'),
    chunks: chunks.map((part, i) => ({ url: String(i), size: part.length })),
  };
  const tries = [0,0,0];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const i = Number(url);
    if (++tries[i] === 1) {
      if (i === 0) return new Response(chunks[i].subarray(0, 2), {status: 200});
      if (i === 1) throw new TypeError('interrupted');
    }
    return new Response(chunks[i]);
  });
  assert.deepEqual(await readAsset(manifest), new Uint8Array(data));
  assert.deepEqual(tries, [2,2,1]);
  await assert.rejects(readAsset({ ...manifest, sha256: 'corrupt' }), /校验/);
});

test('retry an interrupted GET once, never duplicate a mutation', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => {
    calls.push(init.method!);
    if (calls.length === 2) return Response.json({ success: true, data: { items: [] } });
    throw new TypeError('connection reset');
  });
  assert.deepEqual(await request('wardrobe/items', undefined, 'member', 'GET'), { items: [] });
  await assert.rejects(request('outfits', {}, 'member', 'POST', 'key'), TypeError);
  await assert.rejects(request('outfits', undefined, 'member', 'GET'), TypeError);
  assert.deepEqual(calls, ['GET','GET','POST','GET','GET']);
});
