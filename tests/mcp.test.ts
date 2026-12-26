import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { fixture } from './fixture.ts';

async function connect(t: TestContext, origin: string, readToken: string) {
  const client = new Client({ name: 'acceptance-client', version: '1.0' });
  const transport = new StreamableHTTPClientTransport(new URL('/mcp', origin), {
    requestInit: { headers: { Authorization: 'Bearer ' + readToken } },
  });
  t.after(() => client.close());
  await client.connect(transport);
  return client;
}

test('official MCP client initializes, lists scoped tools and reads the same data as REST', async (t) => {
  const { create, grant, request, origin, sample, tick } = await fixture(t);
  const { manageToken: m, uploadToken: u } = await create({ historyEnabled: true });
  const latest = await grant(m);
  const recent = await grant(m, 'recent');
  const one = await connect(t, origin, latest.readToken);
  const five = await connect(t, origin, recent.readToken);
  assert.deepEqual(
    (await one.listTools()).tools.map((x) => x.name),
    ['get_latest_location'],
  );
  assert.deepEqual((await five.listTools()).tools.map((x) => x.name).sort(), [
    'get_latest_location',
    'get_recent_locations',
  ]);
  const empty = await one.callTool({ name: 'get_latest_location' });
  assert.deepEqual(empty.structuredContent, { location: null, message: '暂无位置数据' });
  for (let i = 0; i < 6; i++) {
    await request('POST', '/location', u, sample(i), 204);
    tick(5000);
  }
  const latestCall = await one.callTool({ name: 'get_latest_location' });
  const historyCall = await five.callTool({ name: 'get_recent_locations' });
  assert.deepEqual(
    latestCall.structuredContent,
    await request('GET', '/location', latest.readToken),
  );
  assert.deepEqual(
    historyCall.structuredContent,
    await request('GET', '/locations', recent.readToken),
  );
  assert.deepEqual(historyCall.content, [
    { type: 'text', text: JSON.stringify(historyCall.structuredContent) },
  ]);
  const denied = await one.callTool({ name: 'get_recent_locations' });
  assert.equal(denied.isError, true);
  assert.equal(denied.structuredContent, undefined);
  await request('PATCH', '/share', m, { historyEnabled: false });
  assert.deepEqual(
    (await five.listTools()).tools.map((x) => x.name),
    ['get_latest_location'],
  );
  await request('DELETE', '/grants/' + latest.id, m, undefined, 204);
  await assert.rejects(one.callTool({ name: 'get_latest_location' }));
  tick(86400000);
  await assert.rejects(five.listTools());
});

test('MCP transport rejects other roles, foreign origins and persistent streams', async (t) => {
  const { create, origin, grant } = await fixture(t);
  const { manageToken, uploadToken } = await create();
  const { readToken } = await grant(manageToken);
  for (const [token, expected] of [
    [null, 401],
    [manageToken, 403],
    [uploadToken, 403],
    [readToken, 403],
  ]) {
    const res = await fetch(origin + '/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: 'Bearer ' + token }),
        ...(token === readToken && { Origin: 'https://other.example' }),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(res.status, expected);
  }
  assert.equal((await fetch(origin + '/mcp')).status, 405);
});

test('MCP rejects batches and cannot obtain another scope through tool arguments', async (t) => {
  const { create, grant, origin, store } = await fixture(t);
  const s = await create({ historyEnabled: true });
  const latest = await grant(s.manageToken);
  const recent = await grant(s.manageToken, 'recent');
  const envelope = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
  const batch = await fetch(origin + '/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: 'Bearer ' + latest.readToken,
    },
    body: JSON.stringify([envelope, { ...envelope, id: 2 }]),
  });
  assert.equal(batch.status, 400);
  assert.deepEqual(await batch.json(), { error: 'batch_not_supported' });
  const client = await connect(t, origin, latest.readToken);
  const result = await client.callTool({
    name: 'get_latest_location',
    arguments: { readToken: recent.readToken, scope: 'recent' },
  });
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent, undefined);
  assert.equal(store.overview(1).totalReads, 0);
});
