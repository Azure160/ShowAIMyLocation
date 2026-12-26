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
    const first = store.create(5, false);
    const second = store.create(5, false);
    const btn = (name: string) => page.getByRole('button', { name, exact: true });
    await page.goto('http://127.0.0.1:' + addr.port + '/admin');
    await page.getByLabel('部署者密钥').fill(adminToken);
    await btn('进入面板').click();
    await expect(page.getByText('活跃会话')).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.length + localStorage.length)).toBe(0);
    await page.setViewportSize({ width: 320, height: 660 });
    const row = page.getByRole('row').filter({ hasText: first.shareId.slice(0, 8) });
    await expect(row).toContainText('暂无');
    const disconnect = row.getByRole('button', { name: /断开会话/ });
    await disconnect.scrollIntoViewIfNeeded();
    await expect(disconnect).toBeInViewport({ ratio: 1 });
    const hasOverflow = await page.evaluate(() =>
      [document.documentElement, document.querySelector('.table-wrap')!].some(
        (el) => el.scrollWidth > el.clientWidth,
      ),
    );
    expect(hasOverflow).toBe(false);
    await disconnect.click();
    await expect(page.getByRole('dialog')).toContainText(first.shareId);
    await btn('确认断开').click();
    await expect(row).toHaveCount(0);
    expect(store.status(second.manageToken).shareId).toBe(second.shareId);
    await page.setViewportSize({ width: 1280, height: 820 });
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
