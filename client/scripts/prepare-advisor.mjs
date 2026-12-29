// Keep the pinned model and matching WASM files on the preview's own origin.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';

const name = 'mobilenet_v3_small.tflite';
const dir = new URL('../public/advisor-model/', import.meta.url);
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
for (const file of await readdir(wasm)) {
  if (/^vision_wasm_(nosimd_)?internal\.(js|wasm)$/.test(file)) await copyFile(new URL(file, wasm), new URL(file, dir));
}
