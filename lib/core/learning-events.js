import { randomUUID } from 'node:crypto';

export const LEARNING_IDLE_MS = 30 * 60_000;

export function learningEvent(event, id, data, now = Date.now()) {
  return { id, event, occurred_at: new Date(now).toISOString(), data };
}

async function record(write) {
  try {
    await write();
  } catch {
    // #299: A missing migration or telemetry outage cannot interrupt learning or sign-in.
    console.error('[learning-events] Could not record learning events.');
  }
}

export function recordLearningEvents(state, ...rows) {
  if (!state.recordLearningEvents || !rows.length) return;
  return record(() => state.recordLearningEvents(rows));
}

export function recordWebSession(getRoot, userId, { signedIn = false, generation } = {}) {
  return record(async () => {
    const root = await getRoot();
    if (!root.recordLearningEvents) return;
    const state = userId == null ? root : root.forStudent(userId, generation);
    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const session = (id, first_of_day) =>
      learningEvent('session_started', id, { surface: 'web', first_of_day }, now);
    // #299: The unique daily key decides the first session even when sign-ins race.
    const first = await state.recordLearningEvents([session(`session:${day}`, true)]);
    if (!first && signedIn) await state.recordLearningEvents([session(randomUUID(), false)]);
  });
}
