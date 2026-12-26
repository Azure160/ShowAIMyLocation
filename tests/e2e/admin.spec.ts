import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { createApp } from '../../server/app.ts';
import { ShareStore } from '../../server/store.ts';

test('operator signs in, freezes creation, confirms disconnect and exits', async ({ page }) => {
  const adminToken = randomBytes(32).toString('base64url');
  const store = new ShareStore();
  const server = createApp({ store, adminToken, webRoot: resolve('dist/web') }).listen(
    0,
    '127.0.0.1',
  );
  try {
    await once(server, 'listening');
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('missing test address');
    store.create(5, false);
    const btn = (name: string) => page.getByRole('button', { name, exact: true });
    await page.goto('http://127.0.0.1:' + addr.port + '/admin');
    await page.getByLabel('部署者密钥').fill(adminToken);
    await btn('进入面板').click();
    await expect(page.getByText('活跃会话')).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.length + localStorage.length)).toBe(0);
    await btn('暂停新建').click();
    await expect(btn('恢复新建')).toBeVisible();
    await btn('全部断开').click();
    await expect(btn('确认断开')).toBeDisabled();
    await page.getByLabel(/请输入/).fill('全部断开');
    await btn('确认断开').click();
    await expect(page.getByText('当前没有活跃会话')).toBeVisible();
    expect(store.size).toBe(0);
    await btn('退出').click();
    await expect(page.getByLabel('部署者密钥')).toHaveValue('');
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
