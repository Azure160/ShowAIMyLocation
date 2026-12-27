import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

// Test a running container without starting a second server with host-built assets.
const port = process.env.SAL_TEST_PORT;
if (port && (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535))
  throw new Error('SAL_TEST_PORT must be a local port from 1 to 65535');

export default defineConfig({
  testDir: './tests/e2e',
  workers: 2,
  use: {
    baseURL: 'http://127.0.0.1:' + (port || '3199'),
    locale: 'zh-CN',
    permissions: ['geolocation'],
    launchOptions: {
      executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
    },
  },
  webServer: port
    ? undefined
    : {
        command: 'npm start',
        url: 'http://127.0.0.1:3199/healthz',
        env: { PORT: '3199', HOST: '127.0.0.1', PUBLIC_ORIGIN: '' },
        reuseExistingServer: false,
      },
});
