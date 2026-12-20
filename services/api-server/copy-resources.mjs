import { copyFileSync, mkdirSync } from 'node:fs';

copyFileSync('../../docs/api/openapi.yaml', 'dist/openapi.yaml');
mkdirSync('dist/examples', { recursive: true });
for (const filename of ['shirt.webp', 'jeans.webp', 'sneakers.webp']) {
  copyFileSync('../../client/src/assets/' + filename, 'dist/examples/' + filename);
}
