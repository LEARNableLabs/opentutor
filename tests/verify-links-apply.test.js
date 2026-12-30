import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it, expect } from 'vitest';
import { extractUrls } from '../lib/core/link-check.js';
import { removeDeadJsonLinks, removeDeadMarkdownLinks, checkUrlQueue, formatReport } from '../scripts/verify-links.js';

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

it('unlinks a dead angle-bracket destination that holds an unmatched parenthesis', () => {
  const dead = { 'https://dead.example/odd)': { status: 'dead' } };
  expect(removeDeadMarkdownLinks('- [Odd](<https://dead.example/odd)>) — Notes.\n', dead)).toBe('- Odd — Notes.\n');
});

it('takes the parentheses with a dead URL that stood alone in them', () => {
  expect(removeDeadMarkdownLinks('- **Atlas** (https://dead.example/a) — Videos.\n', cache)).toBe('- **Atlas** — Videos.\n');
  expect(removeDeadMarkdownLinks('- **Cook** (YouTube: https://dead.example/a) — Food.\n', cache)).toBe('- **Cook** (YouTube) — Food.\n');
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
    fs.copyFileSync(new URL('../lib/core/content/link-check.js', import.meta.url), linkCheck);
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

it.each([
  ['- [Manual](https://example.test/manual!)\n', '/manual!'],
  // An angle-bracket destination may hold an unmatched ")": only "/odd)" exists.
  ['- [Odd](<https://example.test/odd)>)\n', '/odd)'],
])('checks the whole Markdown destination, so apply keeps the live link (%s)', (input, live) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-link-punct-test-'));
  try {
    const script = path.join(root, 'scripts/verify-links.js');
    const linkCheck = path.join(root, 'lib/core/link-check.js');
    const domain = path.join(root, 'skills/tutor/domains/test');
    for (const dir of [domain, path.dirname(script), path.dirname(linkCheck)]) fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(new URL('../scripts/verify-links.js', import.meta.url), script);
    fs.copyFileSync(new URL('../lib/core/content/link-check.js', import.meta.url), linkCheck);
    fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');

    fs.writeFileSync(path.join(domain, 'resources.md'), input);
    const fetchStub = `globalThis.fetch = async (url) => new Response(null, { status: url.endsWith('${live}') ? 200 : 404 })`;
    execFileSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(fetchStub), script, 'check', 'apply'], {
      env: { ...process.env, LINK_CACHE: path.join(root, 'audit.json') }, timeout: 15000,
    });
    expect(fs.readFileSync(path.join(domain, 'resources.md'), 'utf8')).toBe(input);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// #293: the scheduled audit puts this report in its pull request, where a person decides.
it('reports per domain which links apply removed and why', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-link-report-test-'));
  try {
    const script = path.join(root, 'scripts/verify-links.js');
    const linkCheck = path.join(root, 'lib/core/link-check.js');
    const alpha = path.join(root, 'skills/tutor/domains/alpha');
    const beta = path.join(root, 'skills/tutor/domains/beta');
    for (const dir of [alpha, beta, path.dirname(script), path.dirname(linkCheck)]) fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(new URL('../scripts/verify-links.js', import.meta.url), script);
    fs.copyFileSync(new URL('../lib/core/content/link-check.js', import.meta.url), linkCheck);
    fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');

    const gone = 'https://example.test/gone';
    const lost = 'https://nowhere.test/lost';
    const prose = 'https://example.test/in-prose';
    const live = 'https://example.test/live';
    fs.writeFileSync(path.join(alpha, 'curriculum.json'), JSON.stringify({ resources: [gone, live] }));
    fs.writeFileSync(path.join(alpha, 'resources.md'), `- [Guide](${gone})\nSee ${prose} for context.\n`);
    fs.writeFileSync(path.join(beta, 'research.md'), `- ${lost}\n- ${live}\n`);
    const checkedAt = Date.now();
    const cacheFile = path.join(root, 'audit.json');
    fs.writeFileSync(cacheFile, JSON.stringify({
      [gone]: { status: 'dead', reason: 404, checkedAt },
      [lost]: { status: 'dead', reason: 'host does not resolve', checkedAt },
      [prose]: { status: 'dead', reason: 410, checkedAt },
      [live]: { status: 'ok', checkedAt },
    }));
    const reportFile = path.join(root, 'report.md');
    const apply = () => {
      execFileSync(process.execPath, [script, 'apply'], { env: { ...process.env, LINK_CACHE: cacheFile, LINK_REPORT: reportFile }, timeout: 15000 });
      return fs.readFileSync(reportFile, 'utf8');
    };

    const report = apply();
    expect(report).toContain('2 links removed in 2 domains');
    expect(report).toContain('| alpha | 1 |');
    expect(report).toContain('| beta | 1 |');
    expect(report).toContain(`### alpha\n\n- \`${gone}\` (404): curriculum.json, resources.md`);
    expect(report).toContain(`### beta\n\n- \`${lost}\` (host does not resolve): research.md`);
    // Prose is left for a person, so it is not reported as removed.
    expect(report).not.toContain(prose);
    expect(report).not.toContain(live);
    // A second apply has nothing left to remove, and does not leave the old report behind.
    expect(apply()).toContain('0 links removed in 0 domains');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it('keeps a large report within a pull request body, listing every domain count', () => {
  const removed = Object.fromEntries(Array.from({ length: 293 }, (_, d) => [`domain-${d}`,
    new Map(Array.from({ length: 20 }, (_, n) => [`https://example.test/${d}/${'x'.repeat(60)}/${n}`, { reason: 404, files: new Set(['resources.md']) }]))]));
  const report = formatReport(removed);
  // GitHub rejects a body over 65,536 characters; the workflow appends a note of its own.
  expect(report.length).toBeLessThanOrEqual(60000);
  expect(report).toContain('5860 links removed in 293 domains');
  expect(report).toContain('| domain-292 | 20 |');
  expect(report).toMatch(/Details for \d+ domains are left out/);
});

// #683: indented sub-bullets, leading URLs, colons, trailing lead-ins, and empty labels.
it('preserves list bullets and cleans leftover separators and empty label sub-bullets (#683)', () => {
  const input = [
    '- **Atomic Clock Visualizations**',
    '  - https://dead.example/a — PTB (Germany) atomic clock research',
    '  - https://dead.example/b',
    '- **Harvard Justice**: https://dead.example/a — Includes bioethics modules.',
    '- **Harvard Justice**: https://dead.example/a (includes bioethics modules)',
    '- **Fed Watch**',
    '  - URL: https://dead.example/a',
    '  - **Website:** https://dead.example/b',
    '  - Real-time analysis',
    '- **Environmental law** — Monitoring and enforcement. See https://dead.example/a',
    '- **Vaia** — Structured learning materials. Access: https://dead.example/b',
    '- **Wireless Philosophy**',
    "  - Aristotle's Virtue Ethics: https://dead.example/a",
    '- **Paper, https://dead.example/a** — Notes.',
    '',
  ].join('\n');
  expect(removeDeadMarkdownLinks(input, cache)).toBe([
    '- **Atomic Clock Visualizations**',
    '  - PTB (Germany) atomic clock research',
    '- **Harvard Justice** — Includes bioethics modules.',
    '- **Harvard Justice** (includes bioethics modules)',
    '- **Fed Watch**',
    '  - Real-time analysis',
    '- **Environmental law** — Monitoring and enforcement.',
    '- **Vaia** — Structured learning materials.',
    '- **Wireless Philosophy**',
    "  - Aristotle's Virtue Ethics",
    '- **Paper** — Notes.',
    '',
  ].join('\n'));
});

it('removes empty emphasis wrappers for every marker and keeps indented continuations (#683)', () => {
  const input = [
    '- *https://dead.example/a*',
    '- _https://dead.example/a_',
    '- **https://dead.example/a**',
    '- __https://dead.example/a__',
    '- ***https://dead.example/a***',
    '- ___https://dead.example/a___',
    '- *https://dead.example/b*',
    '  - Indented note',
    '- _Paper, https://dead.example/a_ — Notes.',
    '',
  ].join('\n');
  expect(removeDeadMarkdownLinks(input, cache)).toBe([
    '- Unavailable resource',
    '  - Indented note',
    '- _Paper_ — Notes.',
    '',
  ].join('\n'));
});

it('keeps live apostrophe, SICI DOI, and bold-wrapped URLs intact through check and apply (#683)', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-link-683-test-'));
  try {
    const script = path.join(root, 'scripts/verify-links.js');
    const linkCheck = path.join(root, 'lib/core/link-check.js');
    const domain = path.join(root, 'skills/tutor/domains/test');
    for (const dir of [domain, path.dirname(script), path.dirname(linkCheck)]) fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(new URL('../scripts/verify-links.js', import.meta.url), script);
    fs.copyFileSync(new URL('../lib/core/content/link-check.js', import.meta.url), linkCheck);
    fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');

    const input = [
      "- 📄 [Hund's Rule](https://example.test/2.36%3A_Hund's_Rule) — LibreTexts.",
      '- **SEP, https://example.test/prisoner-dilemma/** — game theory.',
      '- **Strathern (1997)** — https://doi.org/10.1002/(SICI)1234-981X(199707)5:3<305::AID-EURO184>3.0.CO;2-4',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(domain, 'resources.md'), input);
    const live = new Set([
      "https://example.test/2.36%3A_Hund's_Rule",
      'https://example.test/prisoner-dilemma/',
      'https://doi.org/api/handles/10.1002/(SICI)1234-981X(199707)5:3%3C305::AID-EURO184%3E3.0.CO;2-4',
    ]);
    const fetchStub = `const live = new Set(${JSON.stringify([...live])}); globalThis.fetch = async (url) => new Response(null, { status: live.has(url) ? 200 : 404 });`;
    execFileSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(fetchStub), script, 'check', 'apply'], {
      env: { ...process.env, LINK_CACHE: path.join(root, 'audit.json') }, timeout: 15000,
    });
    expect(fs.readFileSync(path.join(domain, 'resources.md'), 'utf8')).toBe(input);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

