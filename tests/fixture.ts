import { once } from 'node:events';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, type Options } from '../server/app.ts';
import { ShareStore } from '../server/store.ts';

export async function fixture(t: TestContext, options: Options = {}) {
  let time = Date.UTC(2026, 0, 1);
  const store = options.store ?? new ShareStore(() => time);
  const server = createApp({ store, ...options }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert(address && typeof address === 'object');
  const origin = 'http://127.0.0.1:' + address.port;
  async function request(
    method: string,
    path: string,
    token?: string,
    body?: unknown,
    status = 200,
  ) {
    const response = await fetch(origin + '/api/v1' + path, {
      method,
      headers: {
        ...(token && { authorization: 'Bearer ' + token }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      body: JSON.stringify(body),
    });
    const data = response.status === 204 ? null : await response.json();
    assert.equal(response.status, status, method + ' ' + path + ': ' + data?.error);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return data;
  }
  return {
    origin,
    store,
    request,
    tick: (ms: number) => {
      time += ms;
    },
    sample: (latitude = 1, delta = 0) => ({
      latitude,
      longitude: 2,
      accuracyMeters: 3,
      coordinateSystem: 'WGS84' as const,
      sampledAt: new Date(time + delta).toISOString(),
    }),
    create: (body = {}) => request('POST', '/shares', undefined, body, 201),
    grant: (token: string, scope = 'latest') =>
      request('POST', '/grants', token, { name: 'test', scope }, 201),
  };
}
