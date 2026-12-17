import { getState, getAdapter as getHostAdapter } from './_lib/init.js';
import { adapterFor, KeyRequired } from '../lib/core/llm-access.js';
import { dailyGreeting } from '../lib/core/greeting.js';
import { readsJson } from './_lib/body.js';
import { authenticateRequest, authFailure } from './_lib/auth.js';
import { userView } from '../lib/core/welcome.js';
import { learnerRequest } from '../lib/core/learner-record.js';
import { preferencesRequest } from '../lib/core/onboarding-profile.js';
import { pushRequest } from '../lib/core/review-reminders.js';

export default readsJson(handler);

async function handler(req, res) {
  res.setHeader?.('Cache-Control','private, no-store');

  const auth = await authenticateRequest(req, getState);
  if (!auth.ok) {
    const { status, body } = authFailure(auth);
    return res.status(status).json(body);
  }
  try {
    const state = await getState(auth.userId, auth.account?.generation);
    const params = new URL(req.url || '/api/user', 'http://localhost').searchParams;

    // #211: the learner record, which a profile save must never be mistaken for.
    if ((req.query?.learner ?? params.get('learner')) != null) {
      const sent = req.method === 'POST' ? req.body : undefined; // nothing else carries one
      const { status, body } = await learnerRequest(state, { method: req.method, body: sent, timeZone: req.headers['x-time-zone'] });
      return res.status(status).json(body);
    }

    // #560: explicit teaching preferences stored in USER.md, distinct from inferred observations.
    if ((req.query?.preferences ?? params.get('preferences')) != null) {
      const sent = req.method === 'POST' ? req.body : undefined;
      const { status, body } = await preferencesRequest(state, { method: req.method, body: sent });
      return res.status(status).json(body);
    }

    // #593: review reminders by Web Push. The index row the daily job reads is in the unnamed store.
    if ((req.query?.push ?? params.get('push')) != null) {
      const sent = req.method === 'POST' ? req.body : undefined;
      const endpoint = req.query?.endpoint ?? params.get('endpoint') ?? undefined;
      // Legacy tokens only: an account's writes are already fenced by its workspace generation.
      const stillSignedIn = auth.userId && !auth.account ? async () => (await authenticateRequest(req, getState)).userId === auth.userId : undefined;
      const { status, body } = await pushRequest({ state, root: await getState(), userId: auth.userId }, { method: req.method, body: sent, endpoint, stillSignedIn });
      return res.status(status).json(body);
    }

    if (req.method === 'GET') {
      // #279: asked for after the page shows the welcome, so a model call never holds it up.
      const greeting = req.query?.greeting ?? params.get('greeting');
      if (greeting) {
        const getAdapter = () => adapterFor({ state, use: 'greeting', host: getHostAdapter });
        return res.status(200).json({ greeting: await dailyGreeting({ state, account: auth.account, getAdapter }) });
      }
      return res.status(200).json(await userView(state, auth.account));
    }

    if (req.method === 'POST') {
      const data = req.body;
      const profile = buildUserProfile(data);
      await state.writeUser(profile);
      return res.status(200).json({ ok: true });
    }

    res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof KeyRequired) return res.status(402).json(err.body);
    // Database error text stays in the log, not the browser (#144).
    console.error('[user]', err.message);
    res.status(500).json({ error: req.method === 'POST' ? 'Could not save your profile.' : 'Could not load your profile.' });
  }
}

function buildUserProfile(data) {
  return [
    '# Student Profile',
    '',
    '## Identity',
    `- **Name:** ${data.name || ''}`,
    `- **What to call them:** ${data.nickname || data.name || ''}`,
    `- **Timezone:** ${data.timezone || ''}`,
    `- **Educational level:** ${data.level || ''}`,
    '',
    '## Learning Style',
    `- **Prefers:** ${data.learningApproach || ''}`,
    `- **Modality:** ${data.modality || ''}`,
    `- **Pace:** ${data.pace || 'steady'}`,
    `- **Depth:** ${data.depth || ''}`,
    '',
    '## Preferences',
    `- **Tone:** ${data.tone || 'casual'}`,
    `- **Session length:** ${data.sessionLength || 'medium'}`,
    '',
    '## Context',
    data.context || '',
  ].join('\n');
}
