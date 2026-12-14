import { JSDOM } from 'jsdom';
import { readFileSync, readdirSync } from 'node:fs';

const { window } = new JSDOM('');
globalThis.window = window;
globalThis.document = window.document;
const { default: mermaid } = await import('mermaid');
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
for (const file of readdirSync('models').filter(f => f.endsWith('.mmd'))) {
  console.log(file);
  await mermaid.parse(readFileSync('models/' + file, 'utf8'));
}
