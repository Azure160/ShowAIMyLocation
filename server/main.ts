import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from './app.ts';
import { ShareStore } from './store.ts';

function setting(name: string, fallback: number, max = 100_000) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new Error('Invalid ' + name);
  return value;
}

const store = new ShareStore(Date.now, setting('MAX_SHARES', 10_000));
if (process.env.ADMIN_TOKEN_FILE && process.env.ADMIN_TOKEN)
  throw new Error('Choose one admin credential source');
const adminToken = process.env.ADMIN_TOKEN_FILE
  ? readFileSync(process.env.ADMIN_TOKEN_FILE, 'utf8').trim()
  : process.env.ADMIN_TOKEN;
if (process.env.ADMIN_TOKEN_FILE && !adminToken) throw new Error('Empty ADMIN_TOKEN_FILE');
const app = createApp({
  adminToken,
  store,
  publicOrigin: process.env.PUBLIC_ORIGIN,
  trustProxy: process.env.TRUST_PROXY === '1',
  createLimit: setting('CREATE_LIMIT', 30),
  requestLimit: setting('REQUEST_LIMIT', 600),
  webRoot: resolve('dist/web'),
});
const port = setting('PORT', 3000, 65535);
const server = app.listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log('ShowAIMyLocation listening on port ' + port);
});
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.timeout = 20_000;
setInterval(() => store.sweep(), 1000).unref();
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    server.close();
    setTimeout(() => server.closeAllConnections(), 5000).unref();
  });
}
