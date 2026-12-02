import fs from 'node:fs';
import vm from 'node:vm';
import { it, expect } from 'vitest';

// #468: the reports must load through the session cookie, not the removed stored password.
it('loads the cost and learning reports through the session api helper', async () => {
  const els = new Map();
  const el = (sel) => {
    if (!els.has(sel)) els.set(sel, { hidden: false, textContent: '', innerHTML: '', value: '',
      addEventListener() {}, focus() {}, select() {}, querySelectorAll: () => [] });
    return els.get(sel);
  };
  const urls = [];
  const reports = {
    cost: { byDay: [], byPurpose: [], byPayer: [], lesson: { averageUsd: 0, completed: 0 }, trial: { claimed: 0, limit: 1, estimatedUsd: 0 } },
    learning: { funnel: { started: 0, completed: 0, skipped: 0, abandoned: 0, steps: {} }, answers: { button: 0, typed: 0 }, topics: [], retention: [], recall: [] },
  };
  const fetch = async (path) => {
    urls.push(path);
    const view = new URL(path, 'http://x').searchParams.get('view');
    const body = view ? reports[view] : { students: [] };
    return { ok: true, status: 200, json: async () => body, clone() { return this; } };
  };
  const context = vm.createContext({
    document: { querySelector: el, querySelectorAll: () => [], addEventListener() {} },
    window: { location: { reload() {} } }, fetch, console, Number, String, Date, Array, Object, Math, JSON, URL,
  });
  vm.runInContext(fs.readFileSync(new URL('../public/admin.js', import.meta.url), 'utf8'), context);
  await new Promise((r) => setTimeout(r, 50));
  expect(urls).toContain('/api/admin/students?view=cost');
  expect(urls).toContain('/api/admin/students?view=learning');
  expect(el('#cost-report').textContent).toBe('');
  expect(el('#cost-report').innerHTML).toContain('Trial today');
  expect(el('#learning-report').textContent).toBe('');
  expect(el('#learning-report').innerHTML).toContain('Lessons');
});
