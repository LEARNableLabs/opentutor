/**
 * Socratic lesson endpoint — stateful multi-turn conversation.
 *
 * POST { topicSlug }          → starts lesson, returns first question; with one in
 *                                progress, returns where it stands (`resumed: true`)
 * POST { topicSlug, answer }  → continues lesson, returns next step; where the response said
 *                                `askConfidence`, may add `confidence`, 1 to 5 (#210)
 * POST { topicSlug, lessonId, step, hint: true } → gives a clue for the current step
 * POST { topicSlug, lessonId, step, visual: true } → illustrates the current step (#533)
 * POST { topicSlug, lessonId, step, recover: true, answer? } → checks the saved outcome
 *
 * Active lesson state stored in KV (SQLite or Supabase).
 */

import { getState, getAdapter, getSkills } from './_lib/init.js';
import { readsJson } from './_lib/body.js';
import { authenticateRequest, authFailure } from './_lib/auth.js';
import { adapterFor, turnText, KeyRequired } from '../lib/core/llm-access.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';

// Preserve the original named exports for callers outside this repo (#521).
export { lessonTurn, readActiveLessonView } from '../lib/core/lesson-turn.js';

export default function lesson(req, res) {
  const requestStartedAt = performance.now();
  return readsJson(() => handler(req, res, requestStartedAt))(req, res);
}

async function handler(req, res, requestStartedAt) {
  res.setHeader?.('Cache-Control','private, no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const auth = await authenticateRequest(req, getState);
  if (!auth.ok) {
    const { status, body } = authFailure(auth);
    return res.status(status).json(body);
  }

  try {
    const state = await getState(auth.userId, auth.account?.generation);
    const body = req.body || {};
    if (body.answer !== null && body.answer !== undefined) {
      const text = turnText(body.answer);
      if (text === null) return res.status(400).json({ error: 'An answer must be text of 1 to 4,000 characters.' });
      body.answer = text;
    }
    // Resolved only when the turn needs the model, so resuming a lesson never meets the
    // trial check (#159). A refusal is a 402 here, and an error event once streaming.
    const ctx = { state, skills: getSkills(), timeZone: req.headers?.['x-time-zone'], getAdapter: (use) => adapterFor({ state, use, host: getAdapter }) };

    if (!String(req.headers?.accept || '').includes('text/event-stream')) {
      const { status, body: out } = await lessonTurn(ctx, body, { requestStartedAt });
      return res.status(status).json(out);
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    // Headers are out: every failure from here on is an event, never a second status.
    try {
      const { status, body: out } = await lessonTurn(ctx, body, { requestStartedAt, onToken: (t) => send('token', t) });
      send(status === 200 ? 'done' : 'error', out);
    } catch (err) {
      if (!(err instanceof KeyRequired)) console.error('[lesson]', err.message);
      // A reply the provider rejected is withdrawn from the screen too (#54).
      const failure = { error: 'The tutor is unavailable right now. Please try again.', ...(err.rejected && { discard: true }) };
      send('error', err instanceof KeyRequired ? err.body : failure);
    }
    res.end();
  } catch (err) {
    if (err instanceof KeyRequired) return res.status(402).json(err.body);
    console.error('[lesson]', err.message);
    res.status(500).json({ error: 'The tutor is unavailable right now. Please try again.' });
  }
}
