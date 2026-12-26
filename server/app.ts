import { isIP } from 'node:net';
import express, { type Request, type Response, type NextFunction } from 'express';
import { adminRouter } from './admin.ts';
import { handleMcp } from './mcp.ts';
import { z } from 'zod';
import { ApiError, ShareStore } from './store.ts';

export interface Options {
  store?: ShareStore;
  adminToken?: string;
  publicOrigin?: string;
  trustProxy?: boolean;
  createLimit?: number;
  requestLimit?: number;
  webRoot?: string;
}

const name = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u);
const createSchema = z.strictObject({
  durationMinutes: z.int().min(1).max(1440).default(240),
  historyEnabled: z.boolean().default(false),
});
const sampleSchema = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  coordinateSystem: z.literal('WGS84').default('WGS84'),
  accuracyMeters: z.number().min(0).max(100_000),
  sampledAt: z.iso.datetime({ offset: true }),
});
const historySchema = z.strictObject({ historyEnabled: z.boolean() });
const grantSchema = z.strictObject({ name, scope: z.enum(['latest', 'recent']).default('latest') });
const deviceSchema = z.strictObject({ name });
const cancelSchema = z.strictObject({ pairToken: z.string().max(100) });

export function bearer(req: Request) {
  const match = /^Bearer (sal_[a-z]+_[A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization ?? '');
  if (!match) throw new ApiError(401, 'invalid_or_expired');
  return match[1]!;
}

function throttle(limit: number) {
  const buckets = new Map<string, number>();
  let resetAt = Date.now() + 60_000;
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (now >= resetAt) {
      resetAt = now + 60_000;
      buckets.clear();
    }
    const ip = req.ip && isIP(req.ip) ? req.ip : 'unknown';
    const count = buckets.get(ip) ?? 0;
    if (count >= limit || (!count && buckets.size >= 50_000)) {
      res.set('Retry-After', String(Math.ceil((resetAt - now) / 1000)));
      throw new ApiError(429, 'rate_limited');
    }
    buckets.set(ip, count + 1);
    next();
  };
}

export function createApp(options: Options = {}) {
  const store = options.store ?? new ShareStore();
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.set('query parser', false);
  if (options.trustProxy) app.set('trust proxy', 1);
  const origin = options.publicOrigin ? new URL(options.publicOrigin) : null;
  if (origin && (origin.protocol !== 'https:' || origin.origin !== options.publicOrigin)) {
    throw new Error('PUBLIC_ORIGIN must be a canonical HTTPS origin without a trailing slash');
  }
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'geolocation=(self), microphone=(), camera=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy':
        "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'; img-src 'self' data:",
    });
    if (origin) res.set('Strict-Transport-Security', 'max-age=31536000');
    if (req.path === '/healthz') return next();
    const host = req.get('host')?.toLowerCase();
    const validHost = origin
      ? host === origin.host
      : /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host ?? '');
    const expected = origin?.origin ?? 'http://' + host;
    if (!validHost || (req.headers.origin !== undefined && req.headers.origin !== expected)) {
      throw new ApiError(403, 'origin_denied');
    }
    next();
  });
  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));

  app.use(throttle(options.requestLimit ?? 600));
  app.use((req, _res, next) => {
    if (['POST', 'PATCH', 'PUT'].includes(req.method) && !req.is('application/json')) {
      throw new ApiError(415, 'json_required');
    }
    next();
  });
  app.use(express.json({ limit: '16kb', inflate: false }));

  if (options.adminToken) {
    app.use('/api/v1/admin', throttle(60), adminRouter(store, options.adminToken));
  }
  const api = express.Router();
  api.post('/shares', throttle(options.createLimit ?? 30), (req, res) => {
    const { durationMinutes, historyEnabled } = createSchema.parse(req.body);
    res.status(201).json(store.create(durationMinutes, historyEnabled));
  });
  api.get('/share', (req, res) => res.json(store.status(bearer(req))));
  api.patch('/share', (req, res) => {
    res.json(store.history(bearer(req), historySchema.parse(req.body).historyEnabled));
  });
  api.delete('/share', (req, res) => {
    store.end(bearer(req));
    res.sendStatus(204);
  });
  api.post('/grants', (req, res) => {
    const { name, scope } = grantSchema.parse(req.body);
    res.status(201).json(store.grant(bearer(req), name, scope));
  });
  api.delete('/grants/:id', (req, res) => {
    store.revoke(bearer(req), req.params.id);
    res.sendStatus(204);
  });
  api.post('/pairings', (req, res) => {
    z.strictObject({}).parse(req.body);
    res.status(201).json(store.pair(bearer(req)));
  });
  api.delete('/pairings', (req, res) => {
    store.cancelPair(bearer(req), cancelSchema.parse(req.body).pairToken);
    res.sendStatus(204);
  });
  api.post('/pairings/claim', (req, res) => {
    res.status(201).json(store.claim(bearer(req), deviceSchema.parse(req.body).name));
  });
  api.delete('/devices/:id', (req, res) => {
    store.detach(bearer(req), req.params.id);
    res.sendStatus(204);
  });
  api.post('/location', (req, res) => {
    store.upload(bearer(req), sampleSchema.parse(req.body));
    res.sendStatus(204);
  });
  api.get('/location', (req, res) => res.json(store.read(bearer(req))));
  api.get('/locations', (req, res) => res.json(store.read(bearer(req), true)));
  app.use('/api/v1', api);

  app.post('/mcp', (req, res) => handleMcp(req, res, store, bearer(req)));
  app.all('/mcp', (_req, res) => res.set('Allow', 'POST').sendStatus(405));

  if (options.webRoot) {
    const root = options.webRoot;
    app.get('/admin', (_req, res) => res.sendFile('admin.html', { root }));
    app.use(express.static(options.webRoot, { etag: false, lastModified: false, redirect: false }));
  }
  app.use((_req, res) => res.status(404).json({ error: 'not_found' }));
  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) {
      if (error.status === 401) res.set('WWW-Authenticate', 'Bearer');
      return res.status(error.status).json({ error: error.code });
    }
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'invalid_input' });
    const status = (error as { status?: number })?.status;
    if (status && [400, 413, 415].includes(status)) {
      return res.status(status).json({ error: 'invalid_body' });
    }
    // Do not print request bodies, authorization headers or location data.
    console.error('Unexpected request failure');
    res.status(500).json({ error: 'internal_error' });
  });
  return app;
}
