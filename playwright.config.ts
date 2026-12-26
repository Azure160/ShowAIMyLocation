import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

export default defineConfig({
  testDir: './tests/e2e',
  workers: 2,
  use: {
    baseURL: 'http://127.0.0.1:3199',
    locale: 'zh-CN',
    permissions: ['geolocation'],
    launchOptions: {
      executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
    },
  },
  webServer: {
    command: 'npm start',
    url: 'http://127.0.0.1:3199/healthz',
    env: { PORT: '3199', HOST: '127.0.0.1', PUBLIC_ORIGIN: '' },
    reuseExistingServer: false,
  },
});
