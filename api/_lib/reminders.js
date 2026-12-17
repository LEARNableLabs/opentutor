// The daily review-reminder job (#593). A Vercel cron calls it with `Authorization: Bearer
// $CRON_SECRET`, like /api/keepalive; without the secret, or without VAPID keys, it stays shut.
import { getState } from './init.js';
import { bearerMatches } from './keepalive.js';
import { sendDueReminders, webPushSender } from '../../lib/core/review-reminders.js';

// The catalog function may run 60 s (vercel.json); stop claiming well before that, and leave
// room for a claim already made and its send (which times out after 10 s). Counted from the
// start of the request, setup included.
const BUDGET_MS = 40_000;

export function remindersHandler({ getStore = getState, sender = () => webPushSender() } = {}) {
  return async (req, res) => {
    const started = Date.now();
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'Not configured' });
    if (!bearerMatches(req.headers?.authorization, secret)) return res.status(401).json({ error: 'Unauthorized' });
    const send = await sender();
    if (!send) return res.status(200).json({ ok: true, skipped: 'push is not configured' });
    try {
      const result = await sendDueReminders({ root: await getStore(), getState: (id) => getStore(id), send, budgetMs: BUDGET_MS - (Date.now() - started) });
      return res.status(200).json({ ok: true, ...result });
    } catch (err) {
      console.error('[reminders] run failed:', err.message);
      return res.status(503).json({ error: 'Store unavailable' });
    }
  };
}
