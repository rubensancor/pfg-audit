import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // A test.only left behind would run alone and leave CI green.
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: 'http://127.0.0.1:5181',
    // The bienvenida already passed, so its window doesn't cover the other tests; its own tests start without it.
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5181', localStorage: [{ name: 'bienvenida-hecha', value: 'true' }] }] },
  },
  projects: [
    // Starting the recorrido resets the one memoria de ejemplo on the shared server, so these never run at the same time.
    { name: 'memoria de ejemplo', testMatch: /(recorrido|bienvenida)\.spec\.ts/, workers: 1 },
    { name: 'resto', testIgnore: /(recorrido|bienvenida)\.spec\.ts/ },
  ],
  webServer: {
    command: 'rm -rf .e2e-datos && vite build && node e2e/servidor.ts',
    url: 'http://127.0.0.1:5181',
    env: { PORT: '5181' },
  },
});
