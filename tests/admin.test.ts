import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { fixture } from './fixture.ts';
import { createApp } from '../server/app.ts';

const adminToken = randomBytes(32).toString('base64url');
const path = '/admin/overview/1';

test('admin is disabled by default and rejects weak or shared credentials', async (t) => {
  const { request } = await fixture(t);
  await request('GET', path, adminToken, undefined, 404);
  assert.throws(() => createApp({ adminToken: 'weak' }));
  assert.throws(() => createApp({ adminToken: 'sal_read_' + adminToken }));
});

test('dashboard is limited to aggregate metrics and a paginated metadata allowlist', async (t) => {
  const { create, request, grant, sample, tick } = await fixture(t, { adminToken });
  const { manageToken, uploadToken } = await create();
  const { readToken } = await grant(manageToken);
  for (const key of [undefined, manageToken, uploadToken, readToken])
    await request('GET', path, key, undefined, 401);
  await request('GET', '/location', adminToken, undefined, 401);
  await request('POST', '/location', uploadToken, sample(23.45678), 204);
  await request('GET', '/location', readToken);
  const { pairToken } = await request('POST', '/pairings', manageToken, {}, 201);
  await request('POST', '/pairings/claim', pairToken, { name: 'private' }, 201);
  const report = await request('GET', path, adminToken);
  assert.deepEqual(
    [
      report.active,
      report.reporting,
      report.grants,
      report.devices,
      report.totalReads,
      report.totalUploads,
    ],
    [1, 1, 1, 1, 1, 1],
  );
  assert.deepEqual(Object.keys(report.sessions[0]).sort(), [
    'createdAt',
    'deviceCount',
    'expiresAt',
    'grantCount',
    'id',
    'lastSampledAt',
  ]);
  assert.doesNotMatch(JSON.stringify(report), /sal_|private|23\.45678|test|latitude|longitude/i);
  tick(300_000);
  assert.equal((await request('GET', path, adminToken)).reporting, 0);
  await Promise.all(Array.from({ length: 22 }, () => create()));
  assert.equal((await request('GET', path, adminToken)).sessions.length, 20);
  assert.equal((await request('GET', '/admin/overview/2', adminToken)).sessions.length, 3);
  tick(86400000);
  assert.equal((await request('GET', path, adminToken)).active, 0);
});

test('admission and emergency disconnect are independent and reject stale confirmations', async (t) => {
  const { create, request, grant } = await fixture(t, { adminToken });
  const a = await create();
  const b = await create();
  const { readToken } = await grant(a.manageToken);
  const { revision } = await request('GET', path, adminToken);
  await request('PATCH', '/admin/admission', adminToken, { paused: true }, 204);
  await request('POST', '/shares', undefined, {}, 503);
  await request('GET', '/location', readToken);
  await request('DELETE', '/admin/sessions/' + a.shareId, adminToken, undefined, 204);
  await request('GET', '/location', readToken, undefined, 401);
  await request('GET', '/share', b.manageToken);
  await request('PATCH', '/admin/admission', adminToken, { paused: false }, 204);
  const c = await create();
  const purge = (body: unknown, status: number) =>
    request('DELETE', '/admin/sessions', adminToken, body, status);
  await purge({ revision }, 400);
  await purge({ revision, confirm: 'DISCONNECT ALL' }, 409);
  const current = await request('GET', path, adminToken);
  assert.equal(current.active, 2);
  assert.deepEqual(await purge({ revision: current.revision, confirm: 'DISCONNECT ALL' }, 200), {
    disconnected: 2,
  });
  await request('GET', '/share', c.manageToken, undefined, 401);
  await request('GET', '/share', b.manageToken, undefined, 401);
  assert.equal((await request('GET', path, adminToken)).active, 0);
});
