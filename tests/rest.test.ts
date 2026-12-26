import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.ts';
import { ApiError, ShareStore } from '../server/store.ts';

test('separate authorities, no data response, query-time age and exact fields', async (t) => {
  const { request, create, grant, sample, tick } = await fixture(t);
  const { manageToken: m, uploadToken: u, historyEnabled } = await create();
  assert.equal(historyEnabled, false);
  const { readToken: r } = await grant(m);
  assert.deepEqual(await request('GET', '/location', r), {
    location: null,
    message: '暂无位置数据',
  });
  for (const token of [m, u, r]) {
    if (token !== u) await request('POST', '/location', token, sample(), 403);
    if (token !== r) await request('GET', '/location', token, undefined, 403);
    if (token !== m) {
      await request('GET', '/share', token, undefined, 403);
      await request('DELETE', '/share', token, undefined, 403);
      await request('POST', '/grants', token, { name: 'other' }, 403);
      await request('PATCH', '/share', token, { historyEnabled: true }, 403);
      await request('POST', '/pairings', token, {}, 403);
    }
  }
  await request('PATCH', '/share', m, { durationMinutes: 99 }, 400);
  await request('GET', '/locations', r, undefined, 403);
  await request('POST', '/grants', m, { name: 'test', scope: 'recent' }, 409);
  const point = sample();
  await request('POST', '/location', u, point, 204);
  tick(17999);
  assert.deepEqual(await request('GET', '/location', r), {
    location: { ...point, ageSeconds: 17 },
  });
  tick(1);
  assert.equal((await request('GET', '/location', r)).location.ageSeconds, 18);
  assert.ok(!JSON.stringify(await request('GET', '/share', m)).includes('sal_'));
});

test('retention and AI history are separate opt-ins, downgrades are durable', async (t) => {
  const { create, grant, request, sample, tick } = await fixture(t);
  const { manageToken: m, uploadToken: u } = await create();
  const latest = await grant(m);
  async function send(n: number) {
    tick(1000);
    await request('POST', '/location', u, sample(n), 204);
  }
  await send(1);
  await send(2);
  await request('PATCH', '/share', m, { historyEnabled: true });
  const { readToken: r } = await grant(m, 'recent');
  assert.equal((await request('GET', '/locations', r)).locations.length, 1);
  for (let i = 3; i <= 8; i++) await send(i);
  await request('GET', '/locations', latest.readToken, undefined, 403);
  const { locations } = await request('GET', '/locations', r);
  assert.deepEqual(
    locations.map((s: { latitude: number }) => s.latitude),
    [8, 7, 6, 5, 4],
  );
  assert.deepEqual(
    locations.map((s: { ageSeconds: number }) => s.ageSeconds),
    [0, 1, 2, 3, 4],
  );
  await request('PATCH', '/share', m, { historyEnabled: false });
  await request('PATCH', '/share', m, { historyEnabled: true });
  await request('GET', '/locations', r, undefined, 403);
  assert.equal((await request('GET', '/location', r)).location.latitude, 8);
  const fresh = await grant(m, 'recent');
  assert.equal((await request('GET', '/locations', fresh.readToken)).locations.length, 1);
});

test('a delayed or invalid sample cannot replace a newer record', async (t) => {
  const { create, grant, request, sample, tick } = await fixture(t);
  const { manageToken, uploadToken } = await create();
  const { readToken } = await grant(manageToken);
  const old = sample(2);
  tick(10_000);
  const head = sample(4);
  await request('POST', '/location', uploadToken, head, 204);
  for (const stale of [old, head]) {
    const res = await request('POST', '/location', uploadToken, stale, 409);
    assert.equal(res.error, 'stale_sample');
  }
  for (const invalid of [sample(2, 30001), sample(2, -10001)]) {
    await request('POST', '/location', uploadToken, invalid, 422);
  }
  for (const extra of [
    { latitude: 91 },
    { longitude: -181 },
    { accuracyMeters: -1 },
    { coordinateSystem: 'other' },
    { latitude: '1' },
    { address: 'x' },
    { sampledAt: '2026-01-01' },
    { sampledAt: '2026-02-31T12:00:00Z' },
  ]) {
    await request('POST', '/location', uploadToken, { ...head, ...extra }, 400);
  }
  assert.equal((await request('GET', '/location', readToken)).location.latitude, 4);
});

test('revocation, separate shares, explicit end and exact expiry invalidate credentials', async (t) => {
  const { create, grant, request, sample, tick, store } = await fixture(t);
  const a = await create({ durationMinutes: 1 });
  const b = await create();
  const [x, y, z] = await Promise.all([
    grant(a.manageToken),
    grant(a.manageToken),
    grant(b.manageToken),
  ]);
  await request('POST', '/location', a.uploadToken, sample(), 204);
  assert.equal((await request('GET', '/location', z.readToken)).location, null);
  await request('DELETE', '/grants/' + x.id, b.manageToken, undefined, 404);
  await request('DELETE', '/grants/' + x.id, a.manageToken, undefined, 204);
  await request('GET', '/location', x.readToken, undefined, 401);
  tick(59_999);
  assert.equal((await request('GET', '/location', y.readToken)).location.ageSeconds, 59);
  tick(1);
  await request('GET', '/location', y.readToken, undefined, 401);
  await request('GET', '/share', a.manageToken, undefined, 401);
  await request('POST', '/location', a.uploadToken, sample(), 401);
  assert.equal(store.size, 1);
  await request('DELETE', '/share', b.manageToken, undefined, 204);
  assert.equal(store.size, 0);
  await create();
  await request('GET', '/location', z.readToken, undefined, 401);
  tick(86400000);
  store.sweep();
  assert.equal(store.size, 0);
});

test('pair codes are one-time, replaceable, cancellable and bounded by expiry', async (t) => {
  const { create, request, tick } = await fixture(t);
  const { manageToken } = await create();
  const pair = async () => (await request('POST', '/pairings', manageToken, {}, 201)).pairToken;
  const claim = (token: string) =>
    request('POST', '/pairings/claim', token, { name: 'phone' }, 401);
  const a = await pair();
  const b = await pair();
  await claim(a);
  await request('DELETE', '/pairings', manageToken, { pairToken: b }, 204);
  await claim(b);
  const c = await pair();
  tick(120000);
  await claim(c);
  const d = await pair();
  await request('POST', '/pairings/claim', d, { name: 'phone' }, 201);
  await claim(d);
});

test('phone to APK handoff invalidates the old device and preserves AI grants', async (t) => {
  const { create, grant, request, sample } = await fixture(t);
  const { manageToken, shareId } = await create();
  const { readToken } = await grant(manageToken);
  async function pair(token: string) {
    const { pairToken } = await request('POST', '/pairings', token, {}, 201);
    return request('POST', '/pairings/claim', pairToken, { name: 'phone' }, 201);
  }
  const phone = await pair(manageToken);
  assert.equal(phone.manageToken, undefined);
  await request('POST', '/grants', phone.deviceToken, { name: 'x' }, 403);
  await request('POST', '/location', phone.deviceToken, sample(), 403);
  const apk = await pair(phone.deviceToken);
  assert.equal(apk.shareId, shareId);
  assert.equal(apk.devices.length, 1);
  await request('POST', '/location', phone.uploadToken, sample(), 401);
  await request('GET', '/share', phone.deviceToken, undefined, 401);
  await request('POST', '/location', apk.uploadToken, sample(), 204);
  assert.equal((await request('GET', '/location', readToken)).location.latitude, 1);
  const pending = await request('POST', '/pairings', apk.deviceToken, {}, 201);
  await request('DELETE', '/devices/' + apk.devices[0].id, manageToken, undefined, 204);
  await request('POST', '/pairings/claim', pending.pairToken, { name: 'phone' }, 401);
  await request('GET', '/share', apk.deviceToken, undefined, 401);
  const last = await pair(manageToken);
  await request('DELETE', '/share', last.deviceToken, undefined, 204);
  await request('GET', '/location', readToken, undefined, 401);
});

test('untrusted origin, malformed inputs, oversized bodies, bearer in URL and floods are denied', async (t) => {
  const { origin, create, request } = await fixture(t, { createLimit: 3 });
  const { manageToken } = await create();
  const endpoint = origin + '/api/v1/share';
  const denied = await fetch(endpoint, {
    headers: { Origin: 'https://other.example', Authorization: 'Bearer ' + manageToken },
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  assert.equal((await fetch(endpoint + '?token=' + manageToken)).status, 401);
  assert.equal((await fetch(endpoint + 's', { method: 'POST', body: '{}' })).status, 415);
  await request('POST', '/grants', manageToken, { name: 'x'.repeat(17000) }, 413);
  await request('POST', '/shares', undefined, { durationMinutes: 0 }, 400);
  await request('POST', '/shares', undefined, { durationMinutes: 1441 }, 400);
  await request('POST', '/shares', undefined, {}, 429);
});

test('bounded storage recovers after cleanup without activity', () => {
  let now = 1;
  const store = new ShareStore(() => now, 1);
  store.create(1, false);
  assert.throws(
    () => store.create(1, false),
    (e) => e instanceof ApiError && e.status === 503,
  );
  now += 60000;
  store.sweep();
  assert.equal(store.size, 0);
  store.create(1, false);
});

test('grant and device limits release capacity on revocation and allow in-place transfer', async (t) => {
  const { create, request, grant } = await fixture(t);
  const { manageToken } = await create();
  const grants = await Promise.all(Array.from({ length: 16 }, () => grant(manageToken)));
  assert.equal(new Set(grants.map((g) => g.readToken)).size, 16);
  const failure = await request('POST', '/grants', manageToken, { name: 'overflow' }, 409);
  assert.equal(failure.error, 'grant_limit');
  await request('DELETE', '/grants/' + grants[0].id, manageToken, undefined, 204);
  await grant(manageToken);
  await request('GET', '/location', grants[0].readToken, undefined, 401);

  async function pair(token: string) {
    const { pairToken } = await request('POST', '/pairings', token, {}, 201);
    return request('POST', '/pairings/claim', pairToken, { name: 'device' }, 201);
  }
  const first = await pair(manageToken);
  for (let i = 0; i < 3; i++) await pair(manageToken);
  assert.equal((await request('POST', '/pairings', manageToken, {}, 409)).error, 'device_limit');
  const next = await pair(first.deviceToken);
  assert.equal(next.devices.length, 4);
  await request('GET', '/share', first.deviceToken, undefined, 401);
  await request('DELETE', '/devices/' + next.devices[0].id, manageToken, undefined, 204);
  assert.equal((await pair(manageToken)).devices.length, 4);
});

test('client errors and information endpoints never echo secrets or location payloads', async (t) => {
  const { create, origin, request } = await fixture(t);
  const { manageToken, uploadToken } = await create();
  const bad = await fetch(origin + '/api/v1/location', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + uploadToken },
    body: '{"latitude":12.34567,"value":"' + manageToken,
  });
  assert.equal(bad.status, 400);
  assert.deepEqual(await bad.json(), { error: 'invalid_body' });
  assert.equal(bad.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(bad.headers.get('cache-control'), 'no-store');
  assert.equal(bad.headers.get('x-frame-options'), 'DENY');
  const health = await fetch(origin + '/healthz');
  assert.deepEqual(await health.json(), { status: 'ok' });
  for (const name of [' ', 'x'.repeat(41), 'a\u202Eb', 'a\nb']) {
    await request('POST', '/grants', manageToken, { name }, 400);
  }
});
