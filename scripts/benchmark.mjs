// Only run against a dedicated loopback instance. Each worker owns its sessions.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const count = Number(process.argv[2] ?? 500);
const concurrency = Number(process.argv[3] ?? 32);
if (
  !Number.isInteger(count) ||
  count < 1 ||
  count > 5000 ||
  !Number.isInteger(concurrency) ||
  concurrency < 1 ||
  concurrency > 128
) {
  throw Error('Usage: npm run bench -- <sessions 1-5000> <concurrency 1-128>');
}
const base = 'http://127.0.0.1:3902';
const states = Array.from({ length: count }, (_, index) => ({ index }));
const stats = new Map();
async function http(method, path, token, body, status) {
  const start = performance.now();
  const res = await fetch(base + path, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      Accept: 'application/json, text/event-stream',
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? undefined : await res.json();
  assert.equal(res.status, status, method + ' ' + path + ': ' + data?.error);
  return { data, elapsed: performance.now() - start };
}

async function run(label, operation) {
  let next = 0;
  const durations = [];
  const start = performance.now();
  const work = async () => {
    while (next < count) {
      const item = states[next++];
      durations.push(await operation(item));
    }
  };
  const settled = await Promise.allSettled(Array.from({ length: concurrency }, work));
  const failure = settled.find((x) => x.status === 'rejected');
  if (failure) throw failure.reason;
  assert.equal(durations.length, count);
  const wall = performance.now() - start;
  durations.sort((a, b) => a - b);
  const percentile = (p) => Number(durations[Math.ceil(p * count) - 1].toFixed(2));
  stats.set(label, {
    requests: count,
    rps: Math.round((count * 1000) / wall),
    p50_ms: percentile(0.5),
    p95_ms: percentile(0.95),
    p99_ms: percentile(0.99),
  });
}

try {
  await run('create', async (s) => {
    const { data, elapsed } = await http(
      'POST',
      '/api/v1/shares',
      null,
      { durationMinutes: 5 },
      201,
    );
    Object.assign(s, data);
    return elapsed;
  });
  assert.equal(new Set(states.map((s) => s.shareId)).size, count);
  await run('authorize', async (s) => {
    const { data, elapsed } = await http(
      'POST',
      '/api/v1/grants',
      s.manageToken,
      { name: 'benchmark' },
      201,
    );
    s.token = data.readToken;
    return elapsed;
  });
  await run('upload', async (s) => {
    const { elapsed } = await http(
      'POST',
      '/api/v1/location',
      s.uploadToken,
      {
        latitude: s.index / 10000,
        longitude: 0,
        accuracyMeters: 3,
        sampledAt: new Date().toISOString(),
      },
      204,
    );
    return elapsed;
  });
  await run('read (REST)', async (s) => {
    const { data, elapsed } = await http('GET', '/api/v1/location', s.token, null, 200);
    assert.equal(data.location.latitude, s.index / 10000);
    return elapsed;
  });
  await run('read (MCP)', async (s) => {
    const { data, elapsed } = await http(
      'POST',
      '/mcp',
      s.token,
      {
        jsonrpc: '2.0',
        id: s.index + 1,
        method: 'tools/call',
        params: { name: 'get_latest_location', arguments: {} },
      },
      200,
    );
    assert.equal(data.result.structuredContent.location.latitude, s.index / 10000);
    return elapsed;
  });
} finally {
  await run('end', async (s) =>
    s.manageToken ? (await http('DELETE', '/api/v1/share', s.manageToken, null, 204)).elapsed : 0,
  );
}
await run(
  'verify revoked',
  async (s) => (await http('GET', '/api/v1/location', s.token, null, 401)).elapsed,
);
console.log({ sessions: count, concurrency });
console.table(Object.fromEntries(stats));
