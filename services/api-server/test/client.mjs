import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { requireLocalStack } from './http.mjs';

requireLocalStack();
// Vite checks the real path of imported assets against its project root (e.g. /tmp on macOS).
const root = realpathSync(process.env.CLIENT_DIR);
export const requireClient = createRequire(resolve(root, 'package.json'));
const { createServer } = await import(pathToFileURL(requireClient.resolve('vite')));
export const api = 'http://127.0.0.1:' + Number(process.env.API_SERVER_PORT);
export const server = await createServer({ root, configFile: false, envFile: false, server: {
  host: '127.0.0.1', port: 55231, strictPort: true, proxy: { '/api/v1': api },
} });

if (process.argv[2] === '--serve') {
  await server.listen();
  server.printUrls();
}
