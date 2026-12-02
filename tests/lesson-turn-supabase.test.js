import { it, expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { SupabaseStore } from '../lib/core/supabase-store.js';

it('replaces a blank owner profile only while the imported value still matches', async () => {
  const template = '# Student Profile\n- **Name:**\n';
  let current = template;
  const client = createClient('https://test.supabase.co', 'test-key', {
    auth: { persistSession: false },
    global: { fetch: async (url, options) => {
      const { pathname, searchParams } = new URL(url);
      expect(pathname).toBe('/rest/v1/kv');
      expect(options.method).toBe('PATCH');
      expect(searchParams.get('user_id')).toBe('eq.');
      expect(searchParams.get('key')).toBe('eq.user_profile');
      if (searchParams.get('value') === `eq.${JSON.stringify(current)}`) current = JSON.parse(options.body).value;
      return new Response(null, { status: 204 });
    } },
  });
  const root = new SupabaseStore(process.cwd(), { client });

  await root.writeUser('Ada’s onboarding profile', { ifCurrent: template });
  expect(current).toBe('Ada’s onboarding profile');
  await root.writeUser('A late import', { ifCurrent: template });
  expect(current).toBe('Ada’s onboarding profile');
});

it.each(['missing', 'legacy'])('claims a %s lesson once across Supabase stores and fences later writes', async (initial) => {
  const key = 'web_lesson:demo';
  const legacy = JSON.stringify({ plan: {}, step: 0 });
  const rows = new Map([['bob', legacy]]);
  if (initial === 'legacy') rows.set('alice', legacy);
  const client = createClient('https://test.supabase.co', 'test-key', {
    auth: { persistSession: false },
    global: { fetch: async (url, options) => {
      const { pathname, searchParams } = new URL(url);
      expect(pathname).toBe('/rest/v1/kv');
      expect(searchParams.get('select')).toBe('key');
      if (options.method === 'POST') {
        const row = JSON.parse(options.body);
        expect(row).toMatchObject({ user_id: 'alice', key });
        expect(searchParams.get('on_conflict')).toBe('user_id,key');
        expect(options.headers.get('prefer')).toContain('resolution=ignore-duplicates');
        if (rows.has(row.user_id)) return Response.json([]);
        rows.set(row.user_id, row.value);
        return Response.json([{ key }]);
      }
      expect(options.method).toBe('PATCH');
      expect(searchParams.get('key')).toBe(`eq.${key}`);
      const student = searchParams.get('user_id')?.slice(3);
      expect(student).toBe('alice');
      const current = rows.get(student);
      const version = current?.turnVersion;
      const filter = searchParams.get('value->>turnVersion');
      if (version ? filter !== `eq.${version}` : filter !== 'is.null') return Response.json([]);
      rows.set(student, JSON.parse(options.body).value);
      return Response.json([{ key }]);
    } },
  });
  const first = new SupabaseStore(process.cwd(), { client, userId: 'alice' });
  const second = new SupabaseStore(process.cwd(), { client, userId: 'alice' });
  const record = (turnVersion, step = 0) => ({ plan: {}, step, turnVersion });
  const version = initial === 'missing' ? undefined : null;
  const results = await Promise.all([
    first.compareAndSetLesson(key, version, record('first')),
    second.compareAndSetLesson(key, version, record('second')),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  const winner = rows.get('alice').turnVersion;
  expect(await second.compareAndSetLesson(key, winner, record('retry'))).toBe(true);
  expect(await first.compareAndSetLesson(key, winner, record('late', 1))).toBe(false);
  expect(await second.compareAndSetLesson(key, 'retry', record('advanced', 1))).toBe(true);
  expect(rows.get('alice')).toEqual(record('advanced', 1));
  expect(rows.get('bob')).toBe(legacy);
});

it('appends and erases #299 events through scoped Supabase requests', async () => {
  const events = [];
  const client = createClient('https://test.supabase.co', 'test-key', {
    auth: { persistSession: false },
    global: { fetch: async (url, options) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === '/rest/v1/rpc/erase_learning_events') {
        expect(JSON.parse(options.body)).toEqual({ student_id: 'alice' });
        events.splice(events.findIndex((row) => row.user_id === 'alice'), 1);
        return new Response(null, { status: 204 });
      }
      if (options.method === 'DELETE') {
        expect(searchParams.get('user_id')).toBe('eq.alice');
        return new Response(null, { status: 204 });
      }
      expect(pathname).toBe('/rest/v1/learning_events');
      if (options.method === 'POST') {
        expect(searchParams.get('on_conflict')).toBe('user_id,id');
        expect(options.headers.get('prefer')).toContain('resolution=ignore-duplicates');
        const [row] = JSON.parse(options.body);
        if (events.some((event) => event.user_id === row.user_id && event.id === row.id)) return Response.json([]);
        events.push(row);
        return Response.json([{ id: row.id }]);
      }
      const fields = searchParams.get('select').split(',');
      expect(fields.filter((field) => field !== 'id')).toEqual(['occurred_at', 'event', 'data']);
      expect(searchParams.get('user_id')).toMatch(/^eq\.(alice|bob)$/);
      if (searchParams.get('offset') !== '0') return Response.json([]);
      return Response.json(events.filter((row) => `eq.${row.user_id}` === searchParams.get('user_id'))
        .map((row) => Object.fromEntries(fields.map((field) => [field, row[field]]))));
    } },
  });
  const root = new SupabaseStore(process.cwd(), { client });
  const alice = root.forStudent('alice');
  const bob = root.forStudent('bob');
  const event = { id: 'start', occurred_at: '2026-11-30T00:00:00Z', event: 'lesson_started', data: { topic: 'demo' } };
  expect(await alice.recordLearningEvents([event])).toBe(true);
  expect(await alice.recordLearningEvents([event])).toBe(false);
  expect(await bob.recordLearningEvents([event])).toBe(true);
  expect(await alice.readLearningEvents()).toEqual([{ occurred_at: event.occurred_at, event: event.event, data: event.data }]);
  expect(await alice.readLearningEvents(undefined, { includeId: true })).toEqual([event]);
  await alice.deleteAllStudentState();
  expect(await alice.readLearningEvents()).toEqual([]);
  expect(await bob.readLearningEvents()).toHaveLength(1);
});

it('replays a partially imported Telegram workspace without replacing a live profile or completion', async () => {
  const marker = 'bot_lesson_files_v1';
  const rows = {
    kv: new Map([['user_profile', { value: 'Current profile' }]]),
    lessons_completed: new Map([['alpha:1', { date: '2025-07-01', engagement: 'correct' }]]),
    domain_files: new Map(),
  };
  let fail = true;
  const client = createClient('https://test.supabase.co', 'test-key', {
    auth: { persistSession: false },
    global: { fetch: async (url, options) => {
      const { pathname, searchParams } = new URL(url);
      const table = pathname.split('/').at(-1);
      if (options.method === 'GET') {
        expect(searchParams.get('user_id')).toBe('eq.telegram-33');
        const row = rows.kv.get(searchParams.get('key').slice(3));
        return Response.json(row ? [row] : []);
      }
      expect(options.headers.get('prefer')).toContain('resolution=ignore-duplicates');
      const data = JSON.parse(options.body);
      for (const row of [data].flat()) {
        expect(row.user_id).toBe('telegram-33');
        if (table === 'domain_files' && fail) {
          fail = false;
          return Response.json({ message: 'file write failed' }, { status: 500 });
        }
        const key = row.key ?? `${row.slug}:${row.day ?? row.filename}`;
        if (!rows[table].has(key)) rows[table].set(key, row);
      }
      return new Response(null, { status: 204 });
    } },
  });
  const state = new SupabaseStore(process.cwd(), { client, userId: 'telegram-33' });
  const source = {
    profile: 'Legacy profile', progress: { history: [] },
    completions: { alpha: { 1: { date: '2025-01-01' }, 2: { date: '2025-01-02', engagement: 'partial' } } },
    files: [{ slug: 'alpha', filename: 'learning.md', content: 'Legacy log' }],
  };
  await expect(state.importBotLessonState(marker, source)).rejects.toMatchObject({ message: 'file write failed' });
  expect(rows.kv.has(marker)).toBe(false);
  await state.importBotLessonState(marker, source);
  expect(rows.kv.get(marker).value).toBe('1');
  expect(rows.kv.get('user_profile').value).toBe('Current profile');
  expect(rows.lessons_completed.get('alpha:1').date).toBe('2025-07-01');
  expect(rows.lessons_completed.get('alpha:2').date).toBe('2025-01-02');
  expect(rows.domain_files.get('alpha:learning.md').content).toBe('Legacy log');
});
