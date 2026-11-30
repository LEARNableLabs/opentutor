import { it, expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { SupabaseStore } from '../lib/core/supabase-store.js';

it('claims a legacy lesson once across Supabase stores and fences later writes', async () => {
  const key = 'web_lesson:demo';
  const legacy = JSON.stringify({ plan: {}, step: 0 });
  const rows = new Map([['alice', legacy], ['bob', legacy]]);
  const client = createClient('https://test.supabase.co', 'test-key', {
    auth: { persistSession: false },
    global: { fetch: async (url, options) => {
      const { pathname, searchParams } = new URL(url);
      expect(pathname).toBe('/rest/v1/kv');
      expect(options.method).toBe('PATCH');
      expect(searchParams.get('key')).toBe(`eq.${key}`);
      expect(searchParams.get('select')).toBe('key');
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
  const results = await Promise.all([
    first.compareAndSetLesson(key, null, record('first')),
    second.compareAndSetLesson(key, null, record('second')),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  const winner = rows.get('alice').turnVersion;
  expect(await second.compareAndSetLesson(key, winner, record('retry'))).toBe(true);
  expect(await first.compareAndSetLesson(key, winner, record('late', 1))).toBe(false);
  expect(await second.compareAndSetLesson(key, 'retry', record('advanced', 1))).toBe(true);
  expect(rows.get('alice')).toEqual(record('advanced', 1));
  expect(rows.get('bob')).toBe(legacy);
});
