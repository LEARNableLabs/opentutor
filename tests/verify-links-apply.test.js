import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it, expect } from 'vitest';
import { extractUrls } from '../lib/core/link-check.js';
import { removeDeadJsonLinks, removeDeadMarkdownLinks, checkUrlQueue } from '../scripts/verify-links.js';

const cache = { 'https://dead.example/a': { status: 'dead' }, 'https://dead.example/b': { status: 'dead' } };

it('removes consecutive leading, middle, trailing and whole-array dead links without changing other JSON', () => {
  const input = '{\n  "leading": ["https://dead.example/a", "https://dead.example/b", "keep"],\n  "middle": ["a", "https://dead.example/a", "https://dead.example/b", "b"],\n  "trailing": ["keep", "https://dead.example/a", "https://dead.example/b"],\n  "all": ["https://dead.example/a", "https://dead.example/b"],\n  "nested": [{"resources": ["https://dead.example/a"]}],\n  "scalar": "https://dead.example/a"\n}\n';
  const out = removeDeadJsonLinks(input, cache);
  expect(JSON.parse(out)).toEqual({ leading: ['keep'], middle: ['a', 'b'], trailing: ['keep'], all: [], nested: [{ resources: [] }], scalar: 'https://dead.example/a' });
  expect(out).toContain('"leading": ["keep"]');
  expect(out).toContain('"nested": [{"resources": []}]');
  expect(out).toMatch(/\n}\n$/);
});

it('preserves unknown URLs and exact formatting when nothing is dead', () => {
  const input = '{ "resources": ["https:\\/\\/unknown.example\\/a"], "n": 1e3 }';
  expect(removeDeadJsonLinks(input, cache)).toBe(input);
});

it('retains resource labels and child descriptions when removing dead Markdown links', () => {
  const input = '- **Marlin** — https://dead.example/a\n  - Authoritative documentation\n\n- [RepRap](https://dead.example/b)\n  - Kinematics explanations\n- https://dead.example/a\n| Reference | https://dead.example/b | Useful background |\n';
  expect(removeDeadMarkdownLinks(input, cache)).toBe('- **Marlin**\n  - Authoritative documentation\n\n- RepRap\n  - Kinematics explanations\n| Reference |  | Useful background |\n');
});

it('leaves prose and resource rows containing live or unknown links unchanged', () => {
  const input = 'See https://dead.example/a for context.\n- Compare https://dead.example/a with https://unknown.example/a\n';
  expect(removeDeadMarkdownLinks(input, cache)).toBe(input);
});

it.each(['**', '_', '___'])('excludes %s emphasis from destinations and preserves it when unlinking', (marker) => {
  const url = 'https://example.test/guide_(beginner)?filter=*';
  const row = `- ${marker}[Guide](${url})${marker} — Description`;
  expect(extractUrls(row)).toEqual([url]);
  expect(removeDeadMarkdownLinks(row, { [`${url})${marker}`]: { status: 'dead' } })).toBe(row);
  expect(removeDeadMarkdownLinks(row, { [url]: { status: 'dead' } })).toBe(`- ${marker}Guide${marker} — Description`);
});

it('preserves escaped brackets and backslashes in labels when unlinking', () => {
  const input = '- [Array \\[T\\] \\\\ Input](https://dead.example/a)\n';
  expect(removeDeadMarkdownLinks(input, cache)).toBe('- Array \\[T\\] \\\\ Input\n');
});

it.each([
  'https://dead.example/a "Guide"',
  "<https://dead.example/a> 'Guide'",
  'https://dead.example/a (Guide)',
  'https://dead.example/a "The \\"Guide\\""',
])('removes an optional Markdown title with the destination (%s)', (destination) => {
  expect(removeDeadMarkdownLinks('- [Manual](' + destination + ')\n', cache)).toBe('- Manual\n');
});

it('keeps indented descriptions attached to their URL-only parent', () => {
  const input = '- Previous resource\n- https://dead.example/a\n  - First description\n\n  Follow-up paragraph\n- https://dead.example/b\n\n1. https://dead.example/a\n\n   Ordered resource description\n';
  expect(removeDeadMarkdownLinks(input, cache)).toBe('- Previous resource\n- Unavailable resource\n  - First description\n\n  Follow-up paragraph\n\n1. Unavailable resource\n\n   Ordered resource description\n');
});

it('keeps legacy and expired dead links on apply until check refreshes them', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-link-audit-test-'));
  try {
    const domains = path.join(root, 'skills/tutor/domains/test');
    const script = path.join(root, 'scripts/verify-links.js');
    const linkCheck = path.join(root, 'lib/core/link-check.js');
    const cacheFile = path.join(root, 'audit.json');
    const curriculum = path.join(domains, 'curriculum.json');
    for (const dir of [domains, path.dirname(script), path.dirname(linkCheck)]) fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(new URL('../scripts/verify-links.js', import.meta.url), script);
    fs.copyFileSync(new URL('../lib/core/link-check.js', import.meta.url), linkCheck);
    fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');

    const recovered = 'https://example.test/recovered';
    const nowDead = 'https://example.test/now-dead';
    const expiredDead = 'https://example.test/expired-dead';
    const fresh = 'https://example.test/fresh';
    const resources = [recovered, nowDead, expiredDead, fresh];
    const expired = Date.now() - 25 * 60 * 60 * 1000;
    fs.writeFileSync(curriculum, JSON.stringify({ resources }));
    fs.writeFileSync(cacheFile, JSON.stringify({
      [recovered]: { status: 'dead' },
      [nowDead]: { status: 'ok', checkedAt: expired },
      [expiredDead]: { status: 'dead', checkedAt: expired },
      [fresh]: { status: 'ok', checkedAt: Date.now() },
    }));
    const fetchStub = "globalThis.fetch = async (url) => new Response(null, { status: url.endsWith('/now-dead') || url.endsWith('/fresh') ? 404 : 200 })";
    const run = (...args) => execFileSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(fetchStub), script, ...args], {
      env: { ...process.env, LINK_CACHE: cacheFile }, encoding: 'utf8', timeout: 15000,
    });
    const installed = () => JSON.parse(fs.readFileSync(curriculum, 'utf8')).resources;

    const applyOutput = run('apply');
    const afterStaleApply = installed();
    // Restore the fixture so the check's own treatment of stale verdicts is independently exercised.
    fs.writeFileSync(curriculum, JSON.stringify({ resources }));
    const checkOutput = run('check', 'apply');
    expect({ applyOutput, afterStaleApply, checkOutput, final: installed() }).toMatchObject({
      applyOutput: expect.stringContaining('0 domains changed'),
      afterStaleApply: resources,
      checkOutput: expect.stringContaining('4 unique URLs, 3 to check'),
      final: [recovered, expiredDead, fresh],
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it('checks every queued link within both the global and per-host concurrency caps', async () => {
  const queue = Array.from({ length: 40 }, (_, n) => ({ url: `https://host${n % 4}.example/${n}`, host: `host${n % 4}.example` }));
  const busy = new Map(), peaks = new Map(), results = {};
  let active = 0, peak = 0;
  await checkUrlQueue(queue, results, { workers: 3, pauseMs: 0, checkFn: async (url) => {
    const host = new URL(url).hostname;
    active++; peak = Math.max(peak, active);
    busy.set(host, (busy.get(host) || 0) + 1); peaks.set(host, Math.max(peaks.get(host) || 0, busy.get(host)));
    await new Promise((resolve) => setTimeout(resolve, 1));
    active--; busy.set(host, busy.get(host) - 1);
    return { status: 'ok' };
  } });
  expect(Object.keys(results)).toHaveLength(40);
  expect(peak).toBe(3);
  expect(Math.max(...peaks.values())).toBeLessThanOrEqual(2);
});
