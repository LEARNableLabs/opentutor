import { accountGeneration } from '../accounts.js';
import { listStudents } from '../students.js';
import { readTopicBuild, runTopicBuildStep, BuildBusyError } from '../topic-builds.js';
import { adapterFor } from '../llm-access.js';

// Jobs live in SQLite; the timer only wakes the worker. Restarting the web
// process scans the same rows and resumes interrupted work after its lease.
export function startLocalBuildWorker({ state, adapter, skills, interval = 2000 }) {
  let timer, stopped = false;
  async function tick() {
    try {
      for (const student of [null, ...await listStudents(state)]) {
        const scoped = student == null ? state : state.forStudent(student.id,
          student.id.startsWith('acct-') ? accountGeneration(student) : undefined);
        for (const slug of await scoped.listGeneratedTopics()) {
          if (stopped) return;
          const doc = await readTopicBuild(scoped, slug);
          if (!doc || ['ready', 'failed'].includes(doc.status)) continue;
          try { await runTopicBuildStep({ state: scoped, getAdapter: (stage) => adapterFor({ state: scoped, use: 'custom-topic', stage, host: () => adapter }), skills, slug, id: doc.id, seq: doc.seq }); }
          catch (err) { if (!(err instanceof BuildBusyError)) console.error('[local-build]', err.message); }
        }
      }
    } catch (err) { console.error('[local-build]', err.message); }
    finally { if (!stopped) { timer = setTimeout(tick, interval); timer.unref(); } }
  }
  timer = setTimeout(tick, interval); timer.unref();
  return { enqueue: async () => {}, stop() { stopped = true; clearTimeout(timer); } };
}
