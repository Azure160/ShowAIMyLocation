import { test, expect, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
const jsQR: typeof import('jsqr').default = createRequire(import.meta.url)('jsqr');

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

for (const [path, control] of [
  ['/', '创建共享'],
  ['/admin', '进入面板'],
] as const) {
  test(`browser renders ${path} without startup errors`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    expect((await page.pageErrors()).map((error) => error.message)).toEqual([]);
    await expect(button(page, control)).toBeVisible();
  });
}

async function create(page: Page) {
  await page.goto('/');
  await button(page, '创建共享').click();
  await expect(page.getByRole('heading', { name: '共享已创建' })).toBeVisible();
  // Chromium attaches the mock timestamp when setGeolocation is called.
  // A sample taken before this share existed must not be accepted.
  await page.context().setGeolocation({ latitude: 1.234, longitude: 2.345, accuracy: 15 });
}

async function grant(page: Page) {
  await button(page, '授权 AI 助手').click();
  await page.getByLabel('助手名称').fill('旅行助手');
  await button(page, '生成只读密钥').click();
  const key = await page.getByLabel('只读密钥', { exact: true }).inputValue();
  await button(page, '完成').click();
  return { Authorization: 'Bearer ' + key };
}

test('one-shot upload, grant, read and revoke using only the local origin', async ({
  page,
  request,
  baseURL,
}) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await create(page);
  expect(requests.some((url) => url.endsWith('/location'))).toBe(false);
  await button(page, '发送一次').click();
  await expect(page.getByText(/本机上次精度/)).toBeVisible();
  const headers = await grant(page);
  expect(await (await request.get('/api/v1/location', { headers })).json()).toMatchObject({
    location: { latitude: 1.234, accuracyMeters: 15 },
  });
  expect((await request.get('/api/v1/locations', { headers })).status()).toBe(403);
  await page.reload();
  await expect(page.getByText('旅行助手')).toBeVisible();
  await button(page, '撤销').click();
  await button(page, '确认撤销').click();
  await expect(page.getByText('旅行助手')).toHaveCount(0);
  expect((await request.get('/api/v1/location', { headers })).status()).toBe(401);
  expect(requests.every((url) => url.startsWith(baseURL + '/') && !url.includes('sal_'))).toBe(
    true,
  );
});

test('a second browser decodes a one-time QR fragment and explicitly confirms before sending', async ({
  page,
  browser,
  request,
}) => {
  await create(page);
  const headers = await grant(page);
  await button(page, '手机扫码 / 切换到 Android').click();
  const image = await page
    .getByAltText('一次性设备配对二维码')
    .evaluate(async (el: HTMLImageElement) => {
      await el.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = el.naturalWidth;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(el, 0, 0);
      return {
        pixels: Array.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data),
        size: canvas.width,
      };
    });
  const code = jsQR(new Uint8ClampedArray(image.pixels), image.size, image.size);
  expect(code).toBeTruthy();
  const phone = await browser.newPage({
    viewport: { width: 375, height: 780 },
    geolocation: { latitude: 3, longitude: 4, accuracy: 10 },
    permissions: ['geolocation'],
  });
  await phone.goto(code!.data);
  await expect(button(phone, '确认配对')).toBeVisible();
  expect(phone.url()).not.toContain('sal_');
  await button(phone, '确认配对').click();
  await expect(phone.getByText('旅行助手')).toBeVisible();
  expect(await (await request.get('/api/v1/location', { headers })).json()).toMatchObject({
    location: null,
  });
  await expect(button(phone, '授权 AI 助手')).toHaveCount(0);
  await button(phone, '发送一次').click();
  await expect(phone.getByText(/最近采样/)).toBeVisible();
  expect(await (await request.get('/api/v1/location', { headers })).json()).toMatchObject({
    location: { longitude: 4 },
  });
  await expect(page.getByText('设备已配对')).toBeVisible({ timeout: 10000 });
  await expect(page.getByAltText('一次性设备配对二维码')).toHaveCount(0);
  await phone.close();
});

test('hidden document suspends watches and offline stop retries on reconnect', async ({
  page,
  context,
  request,
}) => {
  await create(page);
  const headers = await grant(page);
  await button(page, '持续上报').click();
  await expect(page.getByText(/最近采样/)).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByText('后台暂停')).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByText('持续上报中')).toBeVisible();
  await context.setOffline(true);
  await button(page, '结束共享').click();
  await button(page, '确认结束').click();
  await expect(page.getByText(/服务器尚未确认撤销/)).toBeVisible();
  expect((await request.get('/api/v1/location', { headers })).status()).toBe(200);
  await context.setOffline(false);
  await expect(page.getByText(/服务器已确认结束/)).toBeVisible();
  expect((await request.get('/api/v1/location', { headers })).status()).toBe(401);
});

test('location errors stay visible and permission denial stops recurring fixes', async ({
  page,
  context,
}) => {
  await context.clearPermissions();
  await create(page);
  await button(page, '持续上报').click();
  await expect(page.getByRole('alert')).toHaveText(/定位权限/);
  await expect(page.getByText('未持续上报')).toBeVisible();
});

test('custom duration and retention controls remain usable on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  await button(page, '自定义').click();
  await page.getByRole('spinbutton').fill('10');
  await page.getByRole('switch').click();
  await button(page, '创建共享').click();
  await expect(page.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  await button(page, '授权 AI 助手').click();
  await expect(page.getByRole('radio', { name: '最近 5 条' })).toBeEnabled();
  await button(page, '关闭').click();
  await page.getByRole('switch').click();
  await button(page, '确认关闭').click();
  await expect(page.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('connection prompt includes only the current read key after consent and respects scope', async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await create(page);
  await button(page, '授权 AI 助手').click();
  await page.getByLabel('助手名称').fill('助手');
  await button(page, '生成只读密钥').click();
  const key = await page.getByLabel('只读密钥', { exact: true }).inputValue();
  await button(page, '复制接入 Prompt').click();
  await expect(button(page, '已复制')).toBeVisible();
  const safe = await page.evaluate(() => navigator.clipboard.readText());
  expect(safe).toContain(baseURL + '/mcp');
  expect(safe).toContain(baseURL + '/api/v1/location');
  expect(safe).toContain('SAL_READ_TOKEN');
  expect(safe).not.toMatch(/sal_|get_recent_locations/);
  await page.getByRole('checkbox').check();
  await button(page, '复制含密钥的 Prompt').click();
  await expect(button(page, '已复制')).toBeVisible();
  const direct = await page.evaluate(() => navigator.clipboard.readText());
  expect(direct.includes('Bearer ' + key)).toBe(true);
  expect(direct).not.toMatch(/sal_(upload|manage|device|pair)_/);
});
