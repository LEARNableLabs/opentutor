import { topicQueue, enqueueTopicBuild } from './_lib/topic-queue.js';
import { getState, getPipelineAdapter, getSkills } from './_lib/init.js';
import { runTopicBuildStep } from '../lib/core/topic-builds.js';
import { buildMessage } from '../lib/core/topic-service.js';
import { accountGeneration } from '../lib/core/accounts.js';
import { findStudent } from '../lib/core/students.js';
import { adapterFor } from '../lib/core/llm-access.js';

// Private queue-triggered function: vercel.json removes its public HTTP URL.
export default topicQueue.handleNodeCallback(async ({ userId, slug, id, seq }) => {
  const root = await getState();
  const student = userId == null ? null : await findStudent(root, userId);
  if (userId != null && student?.status !== 'active') return;
  const state = await getState(userId, student?.id.startsWith('acct-') ? accountGeneration(student) : undefined);
  const doc = await runTopicBuildStep({ state, getAdapter: (stage) => adapterFor({ state, use: 'custom-topic', stage, host: getPipelineAdapter }), skills: getSkills(), slug, id, seq });
  if (doc && !['ready', 'failed'].includes(doc.status)) await enqueueTopicBuild(buildMessage(state, doc));
}, { retry: () => ({ afterSeconds: 30 }) });
