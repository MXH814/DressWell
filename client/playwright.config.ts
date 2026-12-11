import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  use: { baseURL: 'http://127.0.0.1:4173', channel: process.env.CHROME_CHANNEL },
  projects: [
    { name: 'small-phone', use: { viewport: { width:320, height:568 } } },
    { name: 'phone', use: { viewport: { width:390, height:844 } } },
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
  },
});
