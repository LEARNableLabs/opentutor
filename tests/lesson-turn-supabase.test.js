import { it, expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { SupabaseStore } from '../lib/core/supabase-store.js';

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
      expect(searchParams.get('select')).toBe('occurred_at,event,data');
      expect(searchParams.get('user_id')).toMatch(/^eq\.(alice|bob)$/);
      if (searchParams.get('offset') !== '0') return Response.json([]);
      return Response.json(events.filter((row) => `eq.${row.user_id}` === searchParams.get('user_id'))
        .map(({ occurred_at, event, data }) => ({ occurred_at, event, data })));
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
  await alice.deleteAllStudentState();
  expect(await alice.readLearningEvents()).toEqual([]);
  expect(await bob.readLearningEvents()).toHaveLength(1);
});
