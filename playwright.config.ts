import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://127.0.0.1:5181' },
  webServer: {
    command: 'rm -rf .e2e-datos && npm start',
    url: 'http://127.0.0.1:5181',
    env: { PORT: '5181', PFG_AUDIT_CONFIG: 'e2e/config.json' },
  },
});
