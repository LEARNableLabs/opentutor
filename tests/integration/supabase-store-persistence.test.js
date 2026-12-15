import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { generatedTopicKey } from '../../lib/core/generated-topics.js';
import { whereYouAre } from '../../lib/core/welcome.js';
import { progressView } from '../../lib/core/progress-stats.js';

// #117 — SupabaseStore moved kv to Postgres and left three writes on disk.
// On Vercel everything outside /tmp is read-only, so all three threw, the
// lesson route swallowed it, and the student was told they were done.
//
// The store is exercised here against an in-memory Postgres double and a
// **read-only** workspace, which is the combination production actually has.
// A test with a writable temp dir cannot fail the way production does — that
// is why 378 of them passed while the deployment forgot everything.

const TABLES = ['kv', 'lessons_completed', 'domain_files', 'curricula', 'memory', 'sessions', 'model_calls', 'learning_events'];
const MAX_ROWS = 1000; // Supabase's default

/**
 * Enough of PostgREST's builder to serve this store, backed by arrays.
 *
 * Like PostgREST, no response carries more than MAX_ROWS: a read that does
 * not page loses the rest without an error (#137). `requests` counts round trips.
 */
function fakePostgrest() {
  const db = Object.fromEntries(TABLES.map((t) => [t, []]));

  const query = (table) => {
    const filters = [];
    const sorts = [];
    let span = [0, Infinity];
    let inserted;
    const match = (row) => filters.every(([op, col, val]) =>
      op === 'eq' ? String(row[col]) === String(val)
        : op === 'in' ? val.map(String).includes(String(row[col]))
          : op === 'like' ? String(row[col]).startsWith(val.replace(/%$/, ''))
          : op === 'lt' ? String(row[col]) < String(val)
            : String(row[col]) >= String(val));
    const compare = (a, b) => {
      for (const [col, dir] of sorts) if (a[col] !== b[col]) return (a[col] < b[col] ? -1 : 1) * dir;
      return 0;
    };

    const builder = {
      _rows: () => db[table].filter(match).sort(compare).slice(span[0], Math.min(span[1], span[0] + fake.maxRows)),
      eq(col, val) { filters.push(['eq', col, val]); return builder; },
      in(col, vals) { filters.push(['in', col, vals]); return builder; },
      gte(col, val) { filters.push(['gte', col, val]); return builder; },
      lt(col, val) { filters.push(['lt', col, val]); return builder; },
      like(col, val) { filters.push(['like', col, val]); return builder; },
      order(col, { ascending = true } = {}) { sorts.push([col, ascending ? 1 : -1]); return builder; },
      range(from, to) {
        // Without an ORDER BY, Postgres may hand back the same row on two pages and skip another.
        if (!sorts.length) throw new Error(`range() on ${table} without order()`);
        span = [from, to + 1];
        return builder;
      },
      limit() { return builder; },
      select() { return builder; },
      maybeSingle: async () => ({ data: builder._rows()[0] ?? null, error: null }),
      single: async () => ({ data: builder._rows()[0] ?? null, error: null }),
      then: (resolve) => {
        if (inserted) {
          db[table].push({ id: db[table].length + 1, ...inserted });
          return resolve({ error: null });
        }
        return resolve({ data: builder._rows(), error: null });
      },
      insert(row) { inserted = row; return builder; },
      abortSignal() { return builder; },
      upsert: async (rows) => {
        for (const row of [rows].flat()) { // one row, or an array of them, as PostgREST takes
          const keys = Object.keys(row).filter((k) => ['user_id', 'key', 'slug', 'day', 'filename'].includes(k));
          const i = db[table].findIndex((r) => keys.every((k) => String(r[k]) === String(row[k])));
          if (i >= 0) db[table][i] = { ...db[table][i], ...row }; else db[table].push({ ...row });
        }
        return { error: null };
      },
      delete: () => builder,
    };
    return builder;
  };

  const rpc = async (name, { p_user_id, p_key, p_expected, p_value }) => {
    if (name !== 'compare_and_set_kv') throw new Error(`Unexpected RPC: ${name}`);
    fake.requests += 1;
    const i = db.kv.findIndex(({ user_id, key }) => user_id === p_user_id && key === p_key);
    if (JSON.stringify(db.kv[i]?.value ?? null) !== JSON.stringify(p_expected)) return { data: false };
    const row = { user_id: p_user_id, key: p_key, value: p_value };
    if (i < 0) db.kv.push(row); else db.kv[i] = row;
    return { data: true };
  };
  const fake = { db, requests: 0, maxRows: MAX_ROWS, rpc, from: (t) => { fake.requests += 1; return query(t); } };
  return fake;
}

let root, client, SupabaseStore;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-sb-'));
  fs.mkdirSync(path.join(root, 'skills', 'tutor', 'domains', 'game-theory'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'skills', 'tutor', 'domains', 'game-theory', 'curriculum.json'),
    JSON.stringify({ topic: 'Game theory', lessons: [{ lesson: 1, title: 'A' }, { lesson: 2, title: 'B' }] }),
  );

  client = fakePostgrest();
  vi.doMock('@supabase/supabase-js', () => ({ createClient: () => client }));
  vi.resetModules();
  ({ SupabaseStore } = await import('../../lib/core/supabase-store.js'));

  vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_test');
});

afterEach(() => {
  try {
    const thaw = (dir) => {
      fs.chmodSync(dir, 0o755);
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) thaw(path.join(dir, e.name));
      }
    };
    thaw(root);
  } catch { /* fine */ }
  fs.rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.doUnmock('@supabase/supabase-js');
});

/**
 * The production shape: nothing under the deployment root is writable.
 *
 * Recursive on purpose — chmod on the root alone leaves its subdirectories
 * writable, so writeCurriculum could still create skills/tutor/domains/<new>/
 * and the test passed while production failed.
 */
const freeze = () => {
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(dir, e.name));
    }
    fs.chmodSync(dir, 0o555);
  };
  walk(root);
};

const store = (opts) => new SupabaseStore(root, opts);

it('exports scoped Supabase data across multiple pages without reading another workspace (#520)', async () => {
  const { accountHandler } = await import('../../api/account.js');
  const { provisionStudent } = await import('../../lib/core/students.js');
  const { issueStudentToken } = await import('../../lib/core/student-auth.js');
  const state = store();
  await provisionStudent(state, 'alice');
  const token = await issueStudentToken(state, 'alice');
  const alice = state.forStudent('alice');
  const bob = state.forStudent('bob');
  for (const [student, name] of [[alice, 'Alice'], [bob, 'Bob']]) {
    await student.writeUser(`${name} profile`);
    await student.writeDomainFile('game-theory', 'learning.md', `${name} notes`);
    await student.writeKV('learner_record', { observations: [], note: `${name} learner note` });
    await student.writeKV(generatedTopicKey('custom'), { topic: `${name} topic`, curriculum: { topic: name } });
    await student.writeKV('openrouter_key', { ciphertext: 'fixture sealed key' });
    await student.writeKV('web_lesson:game-theory', { plan: {}, history: [{ role: 'user', content: `${name} answer` }] });
    for (const day of [1, 2]) {
      client.db.lessons_completed.push({ user_id: student.userId, slug: 'game-theory', day, date: '2026-01-01', engagement: name });
    }
  }
  client.maxRows = 1;
  freeze();
  const req = { method: 'POST', headers: { host: 'localhost', origin: 'http://localhost', authorization: `Bearer ${token}` }, body: { action: 'export', userId: 'bob' } };
  const res = {
    setHeader() {},
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; },
  };
  await accountHandler({ getStore: async () => state })(req, res);
  expect(res.code).toBe(200);
  expect(res.body).toMatchObject({
    student: { id: 'alice' },
    profile: 'Alice profile',
    completions: { 'game-theory': { 1: { engagement: 'Alice' }, 2: { engagement: 'Alice' } } },
    topics: [{ slug: 'game-theory', learning: 'Alice notes' }],
    learnerRecord: { note: 'Alice learner note' },
    generatedTopics: [{ slug: 'custom', curriculum: { topic: 'Alice' } }],
    inFlightLessons: [{ slug: 'game-theory', lesson: { history: [{ content: 'Alice answer' }] } }],
  });
  expect(JSON.stringify(res.body)).not.toMatch(/Bob|fixture sealed key/);
});

it('pages saved lesson rows for the welcome even when Supabase caps each response at fifty', async () => {
  client.maxRows = 50;
  const alice = store({ userId: 'alice' });
  for (let i = 0; i < 50; i++) client.db.kv.push({ user_id: 'alice', key: `web_lesson:course-${i}`, value: '{}' });
  const flight = JSON.stringify({ plan: {}, lesson: { day: 1, title: 'A' }, steps: ['diagnostic'], step: 0, history: [], reply: 'Q?' });
  client.db.kv.push({ user_id: 'alice', key: 'web_lesson:game-theory', value: flight });
  client.db.kv.push({ user_id: 'bob', key: 'web_lesson:game-theory', value: '{}' });
  const courses = await whereYouAre(alice, { active_topics: ['game-theory'] });
  expect(courses).toHaveLength(1);
  expect(courses[0].inFlight).toEqual({ day: 1, title: 'A', step: 0, steps: 1 });
  expect(client.requests).toBe(6); // three empty progress tables, then fifty + one + empty lesson rows
});

describe('on a read-only filesystem, as on Vercel', () => {
  it('records a completed lesson', async () => {
    const s = store();
    freeze();

    await s.markLessonComplete('game-theory', 1, 'engaged');

    const curriculum = await s.readCurriculum('game-theory');
    const done = curriculum.lessons.filter((l) => l.status === 'completed');
    expect(done, 'the lesson the student just finished').toHaveLength(1);
    expect(done[0].lesson).toBe(1);
    const [entry] = (await s.readProgress()).history;
    expect(entry.at).toBe(new Date(Date.parse(entry.at)).toISOString()); // #310: when, not only which UTC date
    expect(entry.date).toBe(entry.at.slice(0, 10));
  });

  it('keys completions by course revision, so a rebuilt course starts clean (#336)', async () => {
    const s = store().forStudent('alice');
    await s.markLessonComplete('game-theory', 1, 'engaged');
    const file = path.join(root, 'skills', 'tutor', 'domains', 'game-theory', 'curriculum.json');
    fs.writeFileSync(file, JSON.stringify({
      topic: 'Game theory', revision: '2', carryover: { from: '1', lessons: { 1: 3 } },
      lessons: [{ lesson: 1, title: 'New A' }, { lesson: 2, title: 'New B' }, { lesson: 3, title: 'Old A, unchanged' }]
        .map((lesson) => ({ ...lesson, status: 'pending' })),
    }));
    freeze();

    expect((await s.readCurriculum('game-theory')).lessons.map((l) => l.status === 'completed')).toEqual([false, false, true]);
    expect((await s.getNextLesson('game-theory')).title).toBe('New A');
    await s.markLessonComplete('game-theory', 1, 'engaged');
    expect(client.db.lessons_completed.map(({ slug, day }) => [slug, day]))
      .toEqual([['game-theory', 1], ['game-theory@2', 1]]);
    const [topic] = (await s.listTopicProgress()).filter(({ slug }) => slug === 'game-theory');
    expect(topic).toMatchObject({ completed: 2, total: 3, revision: '2' });
    expect((await s.readProgress()).history.map(({ lesson, revision }) => [lesson, revision])).toEqual([[1, undefined], [1, '2']]);
  });

  it('reads every page of a rebuilt course\'s completions, both revisions together (#336)', async () => {
    const s = store().forStudent('alice');
    await s.markLessonComplete('game-theory', 1, 'engaged', { revision: '1' });
    await s.markLessonComplete('game-theory', 2, 'engaged', { revision: '1' });
    await s.markLessonComplete('game-theory', 1, 'engaged', { revision: '2' });
    await s.markLessonComplete('game-theory', 2, 'engaged', { revision: '2' });
    const file = path.join(root, 'skills', 'tutor', 'domains', 'game-theory', 'curriculum.json');
    fs.writeFileSync(file, JSON.stringify({
      topic: 'Game theory', revision: '2', carryover: { from: '1', lessons: { 1: 3 } },
      lessons: [1, 2, 3].map((lesson) => ({ lesson, title: `L${lesson}`, status: 'pending' })),
    }));
    freeze();
    client.maxRows = 1;
    expect((await s.readCurriculum('game-theory')).lessons.map((l) => l.status)).toEqual(['completed', 'completed', 'completed']);
  });

  it('reads every revision a carryover lists (#336)', async () => {
    const s = store().forStudent('alice');
    await s.markLessonComplete('game-theory', 1, 'engaged', { revision: '1' });
    await s.markLessonComplete('game-theory', 2, 'engaged', { revision: '2' });
    const file = path.join(root, 'skills', 'tutor', 'domains', 'game-theory', 'curriculum.json');
    fs.writeFileSync(file, JSON.stringify({
      topic: 'Game theory', revision: '3', carryover: [{ from: '2', lessons: { 2: 2 } }, { from: '1', lessons: { 1: 3 } }],
      lessons: [1, 2, 3].map((lesson) => ({ lesson, title: `L${lesson}`, status: 'pending' })),
    }));
    freeze();
    const lessons = (await s.readCurriculum('game-theory')).lessons;
    expect(lessons.map((l) => [l.status, l.carriedFrom])).toEqual([
      ['pending', undefined], ['completed', { revision: '2', day: 2 }], ['completed', { revision: '1', day: 1 }],
    ]);
  });

  it('keeps the completion across a restart', async () => {
    const s = store();
    freeze();
    await s.markLessonComplete('game-theory', 1, 'engaged');

    // A new instance is what the next serverless invocation gets.
    const next = store();
    const curriculum = await next.readCurriculum('game-theory');
    expect(curriculum.lessons.filter((l) => l.status === 'completed')).toHaveLength(1);
  });

  it('writes and reads back the learning log', async () => {
    const s = store();
    freeze();

    await s.writeDomainFile('game-theory', 'learning.md', '# Session\nStudent grasped payoffs.');

    expect(await store().readDomainFile('game-theory', 'learning.md')).toContain('payoffs');
  });

  it('writes and reads back practice directives', async () => {
    const s = store();
    freeze();

    await s.writeDomainFile('game-theory', 'practice-feedback.md', 'BLOCK: Nash equilibrium');

    expect(await store().readDomainFile('game-theory', 'practice-feedback.md')).toContain('BLOCK');
  });

  it('persists a generated curriculum', async () => {
    const s = store();
    freeze();

    await s.writeCurriculum('knot-theory', { topic: 'Knot theory', lessons: [{ lesson: 1, title: 'Reidemeister' }] });

    const read = await store().readCurriculum('knot-theory');
    expect(read?.lessons, 'a topic generated at runtime must survive').toHaveLength(1);
  });

  it('still reads the 293 shipped curricula from disk', async () => {
    freeze();
    // Read-only is no obstacle for content that ships with the deployment.
    expect((await store().readCurriculum('game-theory')).lessons).toHaveLength(2);
  });
});

describe('per-student isolation still holds (#80)', () => {
  it('one student completing a lesson does not complete it for another', async () => {
    const alice = store({ userId: 'alice' });
    freeze();
    await alice.markLessonComplete('game-theory', 1, 'engaged');

    const bob = store({ userId: 'bob' });
    const seen = await bob.readCurriculum('game-theory');
    expect(seen.lessons.filter((l) => l.status === 'completed')).toEqual([]);
  });

  it('keeps learning logs apart', async () => {
    freeze();
    await store({ userId: 'alice' }).writeDomainFile('game-theory', 'learning.md', 'alice struggled with payoffs');
    await store({ userId: 'bob' }).writeDomainFile('game-theory', 'learning.md', 'bob breezed through');

    expect(await store({ userId: 'alice' }).readDomainFile('game-theory', 'learning.md')).toContain('alice');
    expect(await store({ userId: 'alice' }).readDomainFile('game-theory', 'learning.md')).not.toContain('bob');
  });
});

describe('what stays on disk', () => {
  it('reads shipped domain files from the package, not the database', async () => {
    fs.writeFileSync(path.join(root, 'skills', 'tutor', 'domains', 'game-theory', 'resources.md'), '# Books');
    freeze();

    expect(await store().readDomainFile('game-theory', 'resources.md')).toContain('Books');
  });
});

// #137 — GET /api/topics called getTopicProgress() once per topic, two round
// trips each: 586 in series for the 293 shipped topics, 58 s on production.
describe('listTopicProgress reads every topic in a fixed number of queries', () => {
  const domains = () => path.join(root, 'skills', 'tutor', 'domains');
  const ship = (slug, curriculum) => {
    fs.mkdirSync(path.join(domains(), slug), { recursive: true });
    fs.writeFileSync(path.join(domains(), slug, 'curriculum.json'), JSON.stringify(curriculum));
  };
  const lessons = (n) => Array.from({ length: n }, (_, i) => ({ lesson: i + 1, title: `L${i + 1}`, status: 'pending' }));
  const generated = (s, slug, curriculum) => s.writeKV(generatedTopicKey(slug), { id: slug, revision: 1, curriculum });

  /** What the route built before: listTopics(), then getTopicProgress() one topic at a time. */
  const perTopic = async (s) => {
    const out = [];
    for (const slug of await s.listTopics()) {
      const progress = await s.getTopicProgress(slug);
      if (progress?.topic) out.push({ slug, ...progress });
    }
    return out;
  };

  it('returns what listTopics() and getTopicProgress() return, in the same order', async () => {
    ship('algebra', { topic: 'Algebra', lessons: lessons(3) });
    ship('bread', { topic: 'Bread', lessons: lessons(4) });
    ship('untitled', { lessons: lessons(2) });
    fs.mkdirSync(path.join(domains(), 'no-curriculum'));

    const alice = store({ userId: 'alice' });
    await generated(alice, 'bread', { topic: 'Sourdough', lessons: lessons(2) });
    await generated(alice, 'knots', { topic: 'Knots', lessons: lessons(3) });
    await generated(alice, 'still-building', null);
    await alice.writeCurriculum('old-topic', { topic: 'Old topic', lessons: lessons(2) });
    await alice.markLessonComplete('game-theory', 1, 'engaged');
    await alice.markLessonComplete('bread', 2);
    await alice.markLessonComplete('knots', 1);
    await alice.markLessonComplete('knots', 3, 'struggled');
    await alice.markLessonComplete('old-topic', 2);

    const bob = store({ userId: 'bob' });
    await bob.markLessonComplete('algebra', 1);
    await generated(bob, 'bobs-topic', { topic: 'Bob', lessons: lessons(1) });
    await bob.writeCurriculum('bobs-legacy', { topic: 'Bob legacy', lessons: lessons(1) });
    freeze();

    const expected = await perTopic(alice);
    // The fixture reaches every case: shipped, a shipped slug shadowed by a
    // generated curriculum, a new generated topic, a legacy row, completions.
    expect(expected.map((t) => t.slug).slice(-2)).toEqual(['knots', 'old-topic']);
    expect(expected.map((t) => t.slug).sort()).toEqual(['algebra', 'bread', 'game-theory', 'knots', 'old-topic']);
    expect(expected.find((t) => t.slug === 'bread')).toMatchObject({ topic: 'Sourdough', total: 2, completed: 1 });
    expect(expected.find((t) => t.slug === 'knots')).toMatchObject({ completed: 2, current: { lesson: 2 } });
    expect(expected.find((t) => t.slug === 'old-topic')).toMatchObject({ completed: 1, current: { lesson: 1 } });

    expect(await alice.listTopicProgress()).toStrictEqual(expected);
  });

  it('indexes only the visible curriculum and its map, without more PostgREST queries (#471)', async () => {
    ship('bread', { topic: 'Bread', lessons: lessons(8) });
    fs.writeFileSync(path.join(domains(), 'bread', 'concept-map.md'), '- **Yeast cultures**');
    const alice = store({ userId: 'alice' });
    const bob = store({ userId: 'bob' });
    await bob.writeKV(generatedTopicKey('bread'), {
      curriculum: { topic: 'Sourdough', description: 'A custom course.', lessons: lessons(7) },
      files: { 'concept-map.md': '- **Wild fermentation**' },
    });
    freeze();

    client.requests = 0;
    await bob.listTopicProgress();
    const ordinaryRequests = client.requests;
    client.requests = 0;
    const findBread = async (student) => (await student.listTopicProgress({ discovery: true })).find((t) => t.slug === 'bread');
    expect(await findBread(bob)).toMatchObject({ topic: 'Sourdough', concepts: ['Wild fermentation'], starter: true });
    expect(client.requests).toBe(ordinaryRequests);
    expect(await findBread(alice)).toMatchObject({ topic: 'Bread', concepts: ['Yeast cultures'], starter: false });
  });

  it('makes a fixed number of queries, however many topics there are', async () => {
    const alice = store({ userId: 'alice' });
    const requests = async () => {
      client.requests = 0;
      await alice.listTopicProgress();
      return client.requests;
    };
    const add = async (i) => {
      ship(`shipped-${i}`, { topic: `Shipped ${i}`, lessons: lessons(3) });
      await generated(alice, `generated-${i}`, { topic: `Generated ${i}`, lessons: lessons(3) });
      await alice.writeCurriculum(`legacy-${i}`, { topic: `Legacy ${i}`, lessons: lessons(3) });
      await alice.markLessonComplete(`shipped-${i}`, 1);
      await alice.markLessonComplete(`generated-${i}`, 2);
      await alice.markLessonComplete(`legacy-${i}`, 3);
    };

    // One read per table, and each read ends on an empty page.
    expect(await requests()).toBe(3); // nothing saved: every first page is already empty
    await add(0);
    expect(await requests()).toBe(6); // a page of rows, then an empty page
    for (let i = 1; i < 20; i++) await add(i);
    expect(await alice.listTopicProgress()).toHaveLength(61);
    expect(await requests()).toBe(6);
  });

  it('keeps every completion past the 1000 rows PostgREST returns per response', async () => {
    // 2,100 rows: three pages, with two topics split across page boundaries.
    for (const slug of ['cap-a', 'cap-b', 'cap-c']) {
      ship(slug, { topic: slug, lessons: lessons(700) });
      for (let day = 1; day <= 700; day++) {
        client.db.lessons_completed.push({ user_id: 'alice', slug, day, date: '2026-09-24', engagement: 'delivered' });
      }
    }

    const topics = await store({ userId: 'alice' }).listTopicProgress();
    const completed = Object.fromEntries(topics.map((t) => [t.slug, t.completed]));
    expect(completed).toMatchObject({ 'cap-a': 700, 'cap-b': 700, 'cap-c': 700 });
  });

  it('keeps every completion when the project caps responses below the page size', async () => {
    // Supabase lets a project lower max_rows; a short page is then not the last one.
    client.maxRows = 300;
    ship('capped', { topic: 'Capped', lessons: lessons(700) });
    for (let day = 1; day <= 700; day++) {
      client.db.lessons_completed.push({ user_id: 'alice', slug: 'capped', day, date: '2026-09-24', engagement: 'delivered' });
    }

    const topics = await store({ userId: 'alice' }).listTopicProgress();
    expect(topics.find((t) => t.slug === 'capped')).toMatchObject({ completed: 700 });
  });
});

// #292 — GET /api/progress reads each active topic's curriculum, learning log and practice
// feedback: four round trips a topic on Supabase, done one at a time. It must stay bounded, as
// #143 made GET /api/topics.
describe('progressView reads every active topic in a fixed number of queries', () => {
  const domains = () => path.join(root, 'skills', 'tutor', 'domains');
  const ship = (slug, curriculum) => {
    fs.mkdirSync(path.join(domains(), slug), { recursive: true });
    fs.writeFileSync(path.join(domains(), slug, 'curriculum.json'), JSON.stringify(curriculum));
  };
  const lessons = (n) => Array.from({ length: n }, (_, i) => ({ lesson: i + 1, title: `L${i + 1}`, concepts: [`c${i + 1}`], status: 'pending' }));
  const generated = (s, slug, curriculum) => s.writeKV(generatedTopicKey(slug), { id: slug, revision: 1, curriculum });
  // The same store, without its batch read: what each topic costs when read on its own.
  const oneByOne = (s) => ({
    readProgress: () => s.readProgress(),
    readCurriculum: (slug) => s.readCurriculum(slug),
    readDomainFile: (slug, file) => s.readDomainFile(slug, file),
  });

  it('answers what reading each topic on its own answers', async () => {
    ship('algebra', { topic: 'Algebra', lessons: lessons(3) });
    const alice = store({ userId: 'alice' });
    await generated(alice, 'knots', { topic: 'Knots', lessons: lessons(4) });
    await alice.writeCurriculum('old-topic', { topic: 'Old topic', lessons: lessons(2) });
    // 'Bad Slug' is no topic slug: generatedTopicKey() throws on it, which must not cost the other topics.
    await alice.writeProgress({ active_topics: ['algebra', 'game-theory', 'Bad Slug', 'knots', 'old-topic', 'gone'], history: [] });
    await alice.markLessonComplete('algebra', 1, 'correct');
    await alice.markLessonComplete('knots', 2, 'incorrect');
    await alice.markLessonComplete('old-topic', 1);
    await alice.writeDomainFile('algebra', 'learning.md', '- **Last 5:** ✓ ✗ ✓\n');
    await alice.writeDomainFile('knots', 'practice-feedback.md', '## Retested\n- c2 — passed after 2 lessons\n');
    const bob = store({ userId: 'bob' });
    await bob.markLessonComplete('algebra', 2, 'correct');
    await bob.writeDomainFile('algebra', 'learning.md', '- **Last 5:** ✗ ✗\n');
    freeze();

    const expected = await progressView(oneByOne(alice));
    expect(expected.topics.map((t) => t.slug)).toEqual(['algebra', 'game-theory', 'knots', 'old-topic']);
    expect(expected.topics.find((t) => t.slug === 'algebra')).toMatchObject({ completed: 1, accuracy: 67, mastered: 0 });
    expect(expected.topics.find((t) => t.slug === 'knots')).toMatchObject({ completed: 1, mastered: 1, reviewDue: 0 });
    expect(await progressView(alice)).toStrictEqual(expected);
  });

  it('makes a fixed number of queries, however many topics are active', async () => {
    const alice = store({ userId: 'alice' });
    const requests = async (s = alice) => {
      client.requests = 0;
      await progressView(s);
      return client.requests;
    };
    const add = async (i) => {
      const slugs = [`shipped-${i}`, `generated-${i}`, `legacy-${i}`];
      ship(slugs[0], { topic: `Shipped ${i}`, lessons: lessons(3) });
      await generated(alice, slugs[1], { topic: `Generated ${i}`, lessons: lessons(3) });
      await alice.writeCurriculum(slugs[2], { topic: `Legacy ${i}`, lessons: lessons(3) });
      await alice.updateProgress((p) => { p.active_topics.push(...slugs); });
      for (const slug of slugs) {
        await alice.markLessonComplete(slug, 1, 'correct');
        await alice.writeDomainFile(slug, 'learning.md', '- **Last 5:** ✓\n');
        await alice.writeDomainFile(slug, 'practice-feedback.md', '## Directives\n');
      }
    };

    expect(await requests()).toBe(1); // no active topic: the progress record and nothing else
    await add(0);
    // The progress record, then a query per table, each ending on an empty page.
    expect(await requests()).toBe(9);
    for (let i = 1; i < 20; i++) await add(i);
    expect((await progressView(alice)).topics).toHaveLength(60);
    expect(await requests()).toBe(9);
    // Read one topic at a time, the same 60 topics cost four or five round trips each.
    expect(await requests(oneByOne(alice))).toBeGreaterThan(60 * 4);
  });
});

// #180: a student's view reaches the unnamed store through forStudent(null), on the same
// client, so every account's trial calls are counted in one place, the day's shared budget.
describe('the daily budget of trial calls', () => {
  it('counts every account\'s calls in the unnamed store and refuses past the limit', async () => {
    vi.stubEnv('OPENTUTOR_TRIAL_CALLS_PER_DAY', '2');
    const { adapterFor } = await import('../../lib/core/llm-access.js');
    const host = { generate: vi.fn(async () => ({ text: 'ok' })) };
    const call = async (n) => (await adapterFor({ state: store({ userId: `acct-${String(n).repeat(4)}` }), use: 'onboarding', host: () => host })).generate('x', []);
    await call(1);
    await call(2);
    await expect(call(3)).rejects.toMatchObject({ reason: 'daily_limit', body: { connect: true } });
    expect(host.generate).toHaveBeenCalledTimes(2);
    const day = client.db.kv.filter((row) => row.key.startsWith('openrouter-trial-day:'));
    expect(day.map((row) => row.user_id)).toEqual(['', '']);
    expect(await store().readModelCalls('2000-01-01')).toMatchObject([
      { purpose: 'onboarding', trial: true, payer: 'deployment', input_tokens: null, output_tokens: null },
      { purpose: 'onboarding', trial: true, payer: 'deployment', input_tokens: null, output_tokens: null },
    ]);
    expect(client.db.model_calls.map((row) => row.user_id)).toEqual(['acct-1111', 'acct-2222']);
  });
});
