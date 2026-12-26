// Dedicated loopback service, shared with the performance test. Uses a real clock.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const base = 'http://127.0.0.1:3902/api/v1';
async function request(path, token, body, expected) {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(response.status, expected, path);
  if (expected !== 204) return response.json();
}

const sample = (latitude) => ({
  latitude,
  longitude: 0,
  accuracyMeters: 1,
  sampledAt: new Date().toISOString(),
});
const entries = await Promise.all(
  Array.from({ length: 32 }, async (_, index) => {
    const s = await request('/shares', null, { durationMinutes: 1 }, 201);
    const g = await request('/grants', s.manageToken, { name: 'Expiry check' }, 201);
    await request('/location', s.uploadToken, sample(index), 204);
    const response = await request('/location', g.readToken, null, 200);
    assert.equal(response.location.latitude, index);
    return { s, g };
  }),
);
console.log('32 distinct samples verified. Waiting for one-minute shares to expire.');
const latest = Math.max(...entries.map(({ s }) => Date.parse(s.expiresAt)));
await delay(latest - Date.now() + 2000);
await Promise.all(
  entries.map(async ({ s, g }) => {
    await request('/location', g.readToken, null, 401);
    await request('/share', s.manageToken, null, 401);
    await request('/location', s.uploadToken, sample(1), 401);
  }),
);
console.log('PASS: 32 expirations, 96 expired credentials rejected.');
