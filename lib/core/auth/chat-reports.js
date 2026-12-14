import { randomUUID } from 'node:crypto';
import { listStudents } from '../students.js';

const PREFIX = 'chat-report:';
const DAILY_LIMIT = 3;

export async function reportChatReply(state, { reply } = {}) {
  if (typeof reply !== 'string' || !reply.trim() || reply.length > 32_000) {
    return { status: 400, body: { error: 'A reply of 1 to 32,000 characters is required.' } };
  }

  const at = new Date().toISOString();
  // #514: The report is the slot claim. A single insert commits both, even across instances.
  // The scoped workspace also keeps the report subject to normal student deletion.
  const value = JSON.stringify({ id: randomUUID(), at, reply });
  for (let slot = 1; slot <= DAILY_LIMIT; slot++) {
    const key = `${PREFIX}${at.slice(0, 10)}:${slot}`;
    await state.insertKV(key, value);
    if (await state.readKV(key) === value) return { status: 201, body: { ok: true } };
  }
  return { status: 429, body: { error: 'You’ve reached today’s report limit. Try again tomorrow.' } };
}

export async function readChatReports(store) {
  const students = await listStudents(store);
  const reports = [];
  for (const studentId of [null, ...students.map(({ id }) => id)]) {
    const state = studentId == null ? store : store.forStudent(studentId);
    try {
      for (const { value } of await state.listKV(PREFIX)) {
        const { at, reply } = JSON.parse(value);
        reports.push({ studentId, at, reply });
      }
    } finally {
      if (state !== store) state.close?.();
    }
  }
  reports.sort((a, b) => b.at.localeCompare(a.at));
  return { reports };
}
