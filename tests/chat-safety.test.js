import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { TutorStore } from '../lib/core/store.js';
import { issueStudentToken } from '../lib/core/student-auth.js';
import { provisionStudent } from '../lib/core/students.js';
import chatHandler from '../api/chat.js';
import adminHandler from '../api/admin/students.js';
import { chatTurn } from '../api/chat.js';
import { buildSocraticResponsePrompt } from '../lib/core/prompts.js';

const plan = { diagnostic: 'What makes a situation a game?' };

// #514: compare the actual model inputs so the teaching instructions cannot drift apart.
it('gives Ask and lesson turns the same narrowly scoped safety guidance', async () => {
  const generate = vi.fn(async () => ({ text: 'A game involves interdependent choices.' }));
  await chatTurn({
    state: { readUser: async () => '', readProgress: async () => ({ active_topics: [] }) },
    getAdapter: async () => ({ generate }),
  }, { message: 'What is a game?' });
  const chat = generate.mock.calls[0][0];
  const lesson = buildSocraticResponsePrompt(plan, 'My choices affect yours.', 'diagnostic', '', { markdown: true }).system;
  const safety = (system) => system.match(/## Safety\n\n[\s\S]+?(?=\n\n---)/)?.[0] ?? '';
  expect.soft(safety(chat)).toMatch(/self-harm/);
  expect.soft(safety(lesson)).toMatch(/trusted adult/);
  expect(safety(chat)).toBe(safety(lesson));
  expect(safety(chat)).toMatch(/ordinary questions/);
});

let store, root;
const getAdapter = vi.fn(() => { throw new Error('Reporting must work without a model.'); });
vi.mock('../api/_lib/init.js', () => ({
  getState: async (id, generation) => id == null ? store : store.forStudent(id, generation),
  getAdapter: () => getAdapter(),
}));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-chat-safety-'));
  store = new TutorStore(root);
  vi.stubEnv('OPENTUTOR_ADMIN_PASSWORD', 'test-admin');
  vi.stubEnv('OPENTUTOR_PASSWORD', 'test-student');
});

afterEach(() => {
  store.close();
  fs.rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
  getAdapter.mockClear();
});

async function request(handler, method, url, token, body) {
  const res = {
    setHeader(name, value) { this[name] = value; },
    status(code) { this.code = code; return this; },
    json(data) { this.data = data; return this; },
  };
  await handler({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, body }, res);
  return res;
}

const report = (token, body) => request(chatHandler, 'POST', '/api/chat?action=report', token, body);
const inbox = (token, method = 'GET') => request(adminHandler, method, '/api/admin/students?view=reports', token, {});

it('stores only the submitted reply under the authenticated student for the private inbox', async () => {
  await provisionStudent(store, 'alice');
  const alice = await issueStudentToken(store, 'alice');
  const payload = { reply: 'Synthetic tutor reply', message: 'Private question', history: ['Private history'], userId: 'bob' };
  expect((await report(null, payload)).code).toBe(401);
  expect((await report(alice, { reply: '   ' })).code).toBe(400);
  expect((await report(alice, { reply: 'x'.repeat(32_001) })).code).toBe(400);
  expect(await report(alice, payload)).toMatchObject({ code: 201, data: { ok: true }, 'Cache-Control': 'private, no-store' });
  expect((await inbox(null)).code).toBe(401);
  expect((await inbox(alice)).code).toBe(401);
  expect((await inbox('test-admin', 'POST')).code).toBe(405);
  expect(await inbox('test-admin')).toMatchObject({ code: 200, 'Cache-Control': 'private, no-store' });
  expect((await inbox('test-admin')).data).toEqual({
    reports: [{ studentId: 'alice', at: expect.any(String), reply: payload.reply }],
  });
  expect(getAdapter).not.toHaveBeenCalled();
});

it('keeps the daily report cap under concurrent requests and gives each student their own limit', async () => {
  await provisionStudent(store, 'alice');
  await provisionStudent(store, 'bob');
  const alice = await issueStudentToken(store, 'alice');
  const bob = await issueStudentToken(store, 'bob');
  const responses = await Promise.all(Array.from({ length: 12 }, (_, i) => report(alice, { reply: `Reply ${i}` })));
  expect(responses.filter(({ code }) => code === 201)).toHaveLength(3);
  expect(responses.filter(({ code }) => code === 429)).toHaveLength(9);
  expect((await report(bob, { reply: 'Another reply' })).code).toBe(201);
  const { reports } = (await inbox('test-admin')).data;
  expect(reports.filter(({ studentId }) => studentId === 'alice')).toHaveLength(3);
  expect(reports.filter(({ studentId }) => studentId === 'bob')).toHaveLength(1);
});
