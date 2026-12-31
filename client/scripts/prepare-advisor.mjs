// Keep the pinned model and matching WASM files on the preview's own origin.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const name = 'mobilenet_v3_small.tflite';
const dir = new URL('../.advisor/', import.meta.url);
const wasm = new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url);
const target = new URL(name, dir);
const url = 'https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_small/float32/1/' + name;
const checksum = 'bbbb4c51a55a53905af1daec995ca1aae355046f8839bb8c9f5ce9271394bc40';
const bytes = process.argv[2] ? await readFile(process.argv[2]) : await readFile(target).catch(async () => {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw Error('Model download failed ' + res.status);
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
});
if (createHash('sha256').update(bytes).digest('hex') !== checksum) throw Error('Unexpected model checksum');
await mkdir(dir, { recursive: true });
await writeFile(target, bytes);
// Some preview links terminate large transfers partway through the body.
// Let Vite fingerprint each small part and bind the complete digest to the app.
const partSize = 96 * 1024;
const assets = [];
function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}
async function pack(id, data) {
  const zipped = gzipSync(data, { level: 9 });
  const chunks = [];
  for (let offset = 0; offset < zipped.length; offset += partSize) {
    const part = zipped.subarray(offset, offset + partSize);
    const file = id + '-' + chunks.length + '.bin';
    await writeFile(new URL(file, dir), part);
    chunks.push('{ url: new URL("./' + file + '", import.meta.url).href, size: ' + part.length + ' }');
  }
  assets.push(id + ': { sha256: "' + sha256(data) + '", chunks: [' + chunks.join(',') + '] }');
}
await pack('model', bytes);
for (const [id, file] of [['simd', 'vision_wasm_internal'], ['basic', 'vision_wasm_nosimd_internal']]) {
  await pack(id + 'Loader', await readFile(new URL(file + '.js', wasm)));
  await pack(id + 'Wasm', await readFile(new URL(file + '.wasm', wasm)));
}
await writeFile(new URL('manifest.ts', dir), 'export default {\n' + assets.join(',\n') + '\n};\n');
