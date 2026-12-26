import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { fixture } from './fixture.ts';

test('simultaneous claims have exactly one winner and concurrent uploads retain the newest sample', async (t) => {
  const { create, request, grant, origin, sample, tick } = await fixture(t);
  const { manageToken, uploadToken } = await create({ historyEnabled: true });
  const { readToken } = await grant(manageToken, 'recent');
  const { pairToken } = await request('POST', '/pairings', manageToken, {}, 201);
  async function send(path: string, token: string, data: unknown) {
    const res = await fetch(origin + '/api/v1' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(data),
    });
    await res.text();
    return res.status;
  }
  const claims = await Promise.all(
    Array.from({ length: 16 }, () => send('/pairings/claim', pairToken, { name: 'test' })),
  );
  assert.equal(claims.filter((status) => status === 201).length, 1);
  assert.equal(claims.filter((status) => status === 401).length, 15);
  tick(30000);
  const uploads = await Promise.all(
    Array.from({ length: 40 }, (_, i) => send('/location', uploadToken, sample(i, i - 40))),
  );
  assert.ok(uploads.every((x) => [204, 409].includes(x)));
  const { locations } = await request('GET', '/locations', readToken);
  assert.equal(locations[0].latitude, 39);
  assert.ok(locations.length > 0 && locations.length <= 5);
  for (let i = 1; i < locations.length; i++)
    assert.ok(locations[i - 1].sampledAt > locations[i].sampledAt);
});

test('concurrent REST and MCP calls never cross shares, including at the expiry boundary', async (t) => {
  const { create, request, grant, sample, tick, store, origin } = await fixture(t, {
    createLimit: 60,
  });
  const clients = await Promise.all(
    Array.from({ length: 48 }, async (_, i) => {
      const session = await create({ durationMinutes: 1 });
      const { readToken } = await grant(session.manageToken);
      await request('POST', '/location', session.uploadToken, sample(i), 204);
      return readToken;
    }),
  );
  async function verify(expired: boolean) {
    await Promise.all(
      clients.map(async (token, i) => {
        const result = await request('GET', '/location', token, undefined, expired ? 401 : 200);
        if (!expired) assert.equal(result.location.latitude, i);
        const response = await fetch(origin + '/mcp', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'get_latest_location', arguments: {} },
          }),
        });
        assert.equal(response.status, expired ? 401 : 200);
        const data = await response.json();
        if (!expired) assert.equal(data.result.structuredContent.location.latitude, i);
      }),
    );
  }
  tick(59_999);
  await verify(false);
  tick(1);
  await verify(true);
  assert.equal(store.size, 0);
});

test('canonical HTTPS origin is checked against both Host and Origin, including for MCP', async (t) => {
  const publicOrigin = 'https://example.test';
  const { origin } = await fixture(t, { publicOrigin });
  function probe(host: string, from: string) {
    return new Promise<number | undefined>((resolve, reject) => {
      const req = httpRequest(
        origin + '/api/v1/shares',
        {
          method: 'POST',
          headers: { Host: host, Origin: from, 'Content-Type': 'application/json' },
        },
        (res) => {
          assert.equal(res.headers['strict-transport-security'], 'max-age=31536000');
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on('error', reject);
      req.end('{}');
    });
  }
  assert.equal(await probe('example.test', publicOrigin), 201);
  assert.equal(await probe('other.test', publicOrigin), 403);
  assert.equal(await probe('example.test', 'http://example.test'), 403);
  assert.equal(await probe('example.test', 'null'), 403);
  assert.equal((await fetch(origin + '/mcp', { method: 'POST' })).status, 403);
});

test('untrusted X-Forwarded-For does not reset anonymous creation limits', async (t) => {
  const { origin } = await fixture(t, { createLimit: 1 });
  const send = (n: number) =>
    fetch(origin + '/api/v1/shares', {
      method: 'POST',
      body: '{}',
      headers: { 'X-Forwarded-For': '192.0.2.' + n, 'Content-Type': 'application/json' },
    });
  assert.equal((await send(1)).status, 201);
  assert.equal((await send(2)).status, 429);
});
