/**
 * Provisioning (#80) — create, list, inspect and decommission students.
 *
 *   GET    /api/admin/students          every student on this instance
 *   GET    /api/admin/students?id=alice one student's progress
 *   POST   /api/admin/students          { userId, name? }
 *   PATCH  /api/admin/students?id=...&action=reenable restores an admin-disabled account (#131)
 *   DELETE /api/admin/students?id=alice removes them and everything they wrote
 *
 * Behind OPENTUTOR_ADMIN_PASSWORD, which is deliberately not the password
 * students use — see api/_lib/admin-auth.js.
 */

import { issueStudentToken } from '../../lib/core/student-auth.js';
import { getState } from '../_lib/init.js';
import { readsJson } from '../_lib/body.js';
import { checkAdmin, adminFailure, adminSessionAction, handleAdminSession } from '../_lib/admin-auth.js';
import { listStudents, findStudent, provisionStudent, decommissionStudent, reenableAccount } from '../../lib/core/students.js';
import { readCostReport } from '../../lib/core/cost-report.js';
import { readLearningReport } from '../../lib/core/learning-report.js';
import { readChatReports } from '../../lib/core/chat-reports.js';
import { RequestError } from '../../lib/core/errors.js';

const idFrom = (req) => req.query?.id ?? new URL(req.url || '/', 'http://x').searchParams.get('id');
const actionFrom = (req) => req.query?.action ?? new URL(req.url || '/', 'http://x').searchParams.get('action');

const reportFrom = (req) => req.query?.view ?? new URL(req.url || '/', 'http://x').searchParams.get('view');
const studentHandler = readsJson(handler);
export default (req, res) => {
  const action = actionFrom(req);
  if (adminSessionAction(action)) return handleAdminSession(req, res, action);
  const report = reportFrom(req);
  return ['cost', 'learning', 'reports'].includes(report) ? handler(req, res, report) : studentHandler(req, res);
};

async function handler(req, res, report) {
  res.setHeader?.('Cache-Control', 'private, no-store');
  const auth = checkAdmin(req);
  if (!auth.ok) {
    const { status, body } = adminFailure(auth);
    return res.status(status).json(body);
  }

  if (report) {
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
    try {
      if (report === 'reports') return res.status(200).json(await readChatReports(await getState()));
      const readReport = report === 'learning' ? readLearningReport : readCostReport;
      return res.status(200).json(await readReport(await getState()));
    } catch {
      if (report === 'reports') {
        console.error('[chat-report] Could not read reply reports.');
        return res.status(500).json({ error: 'Could not load reply reports.' });
      }
      if (report === 'learning') {
        console.error('[learning-events] Could not read learning report.');
        return res.status(500).json({ error: 'Could not load learning activity.' });
      }
      console.error('[model-calls] Could not read cost report.');
      return res.status(500).json({ error: 'Could not load model call costs.' });
    }
  }

  try {
    const store = await getState();
    const id = idFrom(req);

    if (req.method === 'GET') {
      if (!id) return res.status(200).json({ students: await listStudents(store, { includeDisabled: true }) });

      const student = await findStudent(store, id);
      if (!student) return res.status(404).json({ error: `Student ${id} not found` });
      if (student.status === 'disabled') return res.status(200).json(student);
      return res.status(200).json(await statsFor(store, student));
    }

    if (req.method === 'POST') {
      const { userId, name } = req.body || {};
      if (!userId) return res.status(400).json({ error: 'userId is required' });

      const student = await provisionStudent(store, userId, { name });
      return res.status(201).json({ ...student, token: await issueStudentToken(store, student.id) });
    }

    if (req.method === 'PATCH') {
      if (!id) return res.status(400).json({ error: 'id is required' });
      if (actionFrom(req) === 'reenable') return res.status(200).json(await reenableAccount(store, id));
      return res.status(200).json({ id, token: await issueStudentToken(store, id) });
    }

    if (req.method === 'DELETE') {
      if (!id) return res.status(400).json({ error: 'id is required' });
      return res.status(200).json(await decommissionStudent(store, id));
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    // An invalid id and a duplicate are the caller's problem, not the server's;
    // returning 500 for either would make a typo look like an outage.
    if (err instanceof RequestError) return res.status(err.status).json({ error: err.message });

    // Anything else stays in the log, however its text reads (#144).
    console.error('[admin/students]', err);
    return res.status(500).json({ error: 'Provisioning failed. See the server log.' });
  }
}

/** What one student has done, read through a store scoped to them. */
async function statsFor(store, student) {
  const theirs = store.forStudent(student.id);
  try {
    const progress = await theirs.readProgress();
    const active = progress?.active_topics || [];

    const topics = [];
    for (const slug of active) {
      const p = await theirs.getTopicProgress(slug);
      if (p) topics.push({ slug, ...p });
    }

    return {
      ...student,
      active_topics: active,
      topics,
      lessons_completed: topics.reduce((n, t) => n + t.completed, 0),
      last_session: progress?.history?.at(-1)?.date ?? null,
    };
  } finally {
    theirs.close?.();
  }
}
