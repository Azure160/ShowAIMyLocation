import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const origin = new URL(process.argv[2] || 'http://127.0.0.1:3000').origin;
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin))
  throw Error('Use a local test server');

async function call(path, method = 'GET', token, data, status = 200) {
  const response = await fetch(origin + path, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(data && { 'Content-Type': 'application/json' }),
    },
    body: JSON.stringify(data),
  });
  assert.equal(response.status, status, path + ' status');
  if (status === 204) return;
  const contentType = response.headers.get('content-type') ?? '';
  return contentType.includes('application/json') ? response.json() : response.text();
}
assert.deepEqual(await call('/healthz'), { status: 'ok' });
assert.match(await call('/'), /app\.js/);
assert.match(await call('/admin'), /admin\.js/);
for (const asset of ['app.css', 'app.js', 'admin.css', 'admin.js', 'mark.svg', 'signal.svg']) {
  assert.ok((await call('/' + asset)).length > 100);
}
const base = '/api/v1';
const session = await call(base + '/shares', 'POST', null, { durationMinutes: 5 }, 201);
const { manageToken, uploadToken } = session;
const client = new Client({ name: 'release-smoke', version: '1.0' });
try {
  const grant = await call(base + '/grants', 'POST', manageToken, { name: 'Smoke test' }, 201);
  await call(
    base + '/location',
    'POST',
    uploadToken,
    { latitude: 1, longitude: 2, accuracyMeters: 4, sampledAt: new Date().toISOString() },
    204,
  );
  const { location } = await call(base + '/location', 'GET', grant.readToken);
  assert.equal(location.latitude, 1);
  await client.connect(
    new StreamableHTTPClientTransport(new URL('/mcp', origin), {
      requestInit: { headers: { Authorization: 'Bearer ' + grant.readToken } },
    }),
  );
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((t) => t.name),
    ['get_latest_location'],
  );
  const result = await client.callTool({ name: 'get_latest_location' });
  assert.equal(result.structuredContent.location.sampledAt, location.sampledAt);
  await call(base + '/grants/' + grant.id, 'DELETE', manageToken, undefined, 204);
  await call(base + '/location', 'GET', grant.readToken, undefined, 401);
} finally {
  await client.close();
  await call(base + '/share', 'DELETE', manageToken, undefined, 204);
}
console.log('PASS: web, dashboard assets, REST, MCP client, revocation, cleanup');
