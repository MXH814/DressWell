type Part = { url: string; size: number };
type Asset = { sha256: string; chunks: Part[] };

async function readPart({ url, size }: Part) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        redirect: 'error', signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw Error('资源加载失败');
      const bytes = await res.arrayBuffer();
      if (bytes.byteLength !== size) throw Error('文件传输不完整');
      return bytes;
    } catch (error) {
      if (attempt >= 5) throw error;
      // Stagger retries after a shared connection drops. Preserve resumable browser cache entries.
      await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1) + Math.random() * 150));
    }
  }
}

// Never run a partially delivered loader or mix a cached model with different WASM assets.
export async function readAsset({ chunks, sha256 }: Asset) {
  const parts = new Array<ArrayBuffer>(chunks.length);
  let next = 0;
  async function worker() {
    while (next < chunks.length) {
      const index = next++;
      parts[index] = await readPart(chunks[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, worker));
  const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  const hex = Array.from(digest, v => v.toString(16).padStart(2, '0')).join('');
  if (hex !== sha256) throw Error('资源校验未通过');
  return new Uint8Array(buffer);
}
