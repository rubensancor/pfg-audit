import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // A test.only left behind would run alone and leave CI green.
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: 'http://127.0.0.1:5181',
    // The recorrido already done, so it doesn't start over the other tests; its own tests start without it.
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5181', localStorage: [{ name: 'recorrido-hecho', value: 'true' }] }] },
  },
  webServer: {
    command: 'rm -rf .e2e-datos && vite build && node e2e/servidor.ts',
    url: 'http://127.0.0.1:5181',
    env: { PORT: '5181' },
  },
});
