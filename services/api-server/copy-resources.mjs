import { copyFileSync, mkdirSync } from 'node:fs';

// Compile the same provider adapter as the deployed Edge Function.
copyFileSync('../../supabase/functions/api-proxy/stylist.ts', 'src/stylist.generated.ts');
mkdirSync('dist', { recursive: true });
copyFileSync('../../docs/api/openapi.yaml', 'dist/openapi.yaml');
mkdirSync('dist/examples', { recursive: true });
for (const filename of ['shirt.webp', 'jeans.webp', 'sneakers.webp']) {
  copyFileSync('../../client/src/assets/' + filename, 'dist/examples/' + filename);
}
