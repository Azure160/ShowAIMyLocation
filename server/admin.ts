import { createHash, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { ApiError, type ShareStore } from './store.ts';

const hash = (value: string) => createHash('sha256').update(value).digest();

export function adminRouter(store: ShareStore, secret: string) {
  if (!/^[A-Za-z0-9._~+/=-]{32,256}$/.test(secret) || secret.startsWith('sal_')) {
    throw new Error('Provide a separate random ADMIN_TOKEN of 32-256 bearer characters');
  }
  const expected = hash(secret);
  const router = Router();
  router.use((req, _res, next) => {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '';
    if (!timingSafeEqual(hash(token), expected)) throw new ApiError(401, 'admin_unauthorized');
    next();
  });
  router.get('/overview/:page', (req, res) => {
    const page = z.coerce.number().int().min(1).max(100_000).parse(req.params.page);
    res.json(store.overview(page));
  });
  router.patch('/admission', (req, res) => {
    const { paused } = z.strictObject({ paused: z.boolean() }).parse(req.body);
    store.pauseCreation(paused);
    res.sendStatus(204);
  });
  router.delete('/sessions/:id', (req, res) => {
    store.disconnect(z.uuid().parse(req.params.id));
    res.sendStatus(204);
  });
  router.delete('/sessions', (req, res) => {
    const { revision } = z
      .strictObject({ confirm: z.literal('DISCONNECT ALL'), revision: z.uuid() })
      .parse(req.body);
    res.json({ disconnected: store.disconnectAll(revision) });
  });
  return router;
}
