import { getState, getPipelineAdapter, getSkills } from './_lib/init.js';
import { readsJson } from './_lib/body.js';
import { authenticateRequest, authFailure } from './_lib/auth.js';
import { normalizeTopicRequest } from '../lib/core/topic-builds.js';
import { addTopic } from '../lib/core/topic-service.js';
import { enqueueTopicBuild } from './_lib/topic-queue.js';
import { adapterFor, KeyRequired } from '../lib/core/llm-access.js';
import { RequestError } from '../lib/core/errors.js';

export default readsJson(handler);

async function handler(req, res) {
  res.setHeader?.('Cache-Control','private, no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const auth = await authenticateRequest(req, getState);
  if (!auth.ok) {
    const { status, body } = authFailure(auth);
    return res.status(status).json(body);
  }
  try {
    normalizeTopicRequest(req.body);
    const state = await getState(auth.userId, auth.account?.generation);
    const result = await addTopic({ state, getAdapter: () => adapterFor({ state, use: 'custom-topic', host: getPipelineAdapter }), skills: getSkills(), enqueue: enqueueTopicBuild }, req.body || {});
    return res.status(result.lessonCount ? 200 : 202).json(result);
  } catch (err) {
    if (err instanceof KeyRequired) return res.status(402).json(err.body);
    if (err instanceof RequestError) return res.status(err.status).json({ error: err.message });
    // Anything else stays in the log, however its text reads (#144).
    console.error('[add-topic]', err.message);
    return res.status(503).json({ error: 'Could not schedule the curriculum. Please try adding the topic again.' });
  }
}
