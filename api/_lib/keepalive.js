// A daily Vercel cron calls this so the free-tier Supabase project is never idle long
// enough to pause (#346). A paused project stops resolving, and every signed-in route
// fails while the public pages still look healthy. One read is enough activity.
//
// Vercel sends `Authorization: Bearer $CRON_SECRET` with each cron request. Without the
// secret configured the route stays closed, so it is never an open door to the database.
import { timingSafeEqual } from 'node:crypto';
import { modelCallCutoff } from '../../lib/core/model-calls.js';
import { getState } from './init.js';

export function bearerMatches(header, secret) {
  const got = Buffer.from(String(header || ''));
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export function keepaliveHandler({ getStore = () => getState() } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'Not configured' });
    if (!bearerMatches(req.headers?.authorization, secret)) return res.status(401).json({ error: 'Unauthorized' });
    try {
      const store = await getStore();
      await store.readKV('keepalive');
      // #298: Expire usage even on days when nobody calls the model.
      try { await store.pruneModelCalls?.(modelCallCutoff()); }
      catch { console.error('[model-calls] Could not prune expired calls.'); }
      return res.status(200).json({ ok: true });
    } catch (err) {
      console.error('[keepalive] store read failed:', err.message);
      return res.status(503).json({ error: 'Store unavailable' });
    }
  };
}
