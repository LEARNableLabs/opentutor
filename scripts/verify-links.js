#!/usr/bin/env node
/**
 * Check the links in the shipped domains and remove the dead ones (#293).
 *
 *   node scripts/verify-links.js check            # network; resumable; writes the cache
 *   node scripts/verify-links.js apply            # no network; removes links confirmed dead in the last 24 hours
 *   node scripts/verify-links.js check apply      # both
 *
 * A link is "dead" only on evidence it does not exist: a YouTube id oEmbed does not know, a DOI
 * Crossref or arXiv does not know, a 404/410 or an unresolvable host. A 403, 429, timeout or
 * anything else is "unknown" and kept: sites that block bots must not cost a course its reading.
 * There is no replacement step: a resource is a bare URL with no title to search by.
 *
 * With LINK_REPORT set, apply also writes what it removed, per domain, to that file: the body of the
 * pull request .github/workflows/link-audit.yml opens each week (#293).
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { plan, check, extractUrls } from '../lib/core/link-check.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'tutor', 'domains');
const CACHE = process.env.LINK_CACHE || path.join(os.tmpdir(), 'opentutor-link-cache.json');
const VERDICT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
// GitHub rejects a pull request body over 65,536 characters; the workflow adds a note of its own.
const REPORT_MAX_CHARS = 60000;

function* domainFiles() {
  for (const slug of fs.readdirSync(ROOT)) {
    for (const name of ['curriculum.json', 'resources.md', 'research.md']) {
      const file = path.join(ROOT, slug, name);
      if (fs.existsSync(file)) yield file;
    }
  }
}

const loadCache = () => (fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {});

function isFreshVerdict(verdict, now) {
  if (!['ok', 'dead'].includes(verdict?.status) || !Number.isFinite(verdict.checkedAt)) return false;
  const age = now - verdict.checkedAt;
  return age >= 0 && age < VERDICT_MAX_AGE_MS;
}

/** Two lanes per host, sharing a global request cap, without repeatedly scanning busy hosts. */
export async function checkUrlQueue(queue, cache, { checkFn = check, workers = 24, pauseMs = 250, onChecked = () => {} } = {}) {
  const hosts = new Map();
  for (const item of queue) {
    if (!hosts.has(item.host)) hosts.set(item.host, []);
    hosts.get(item.host).push(item.url);
  }
  let active = 0;
  const waiting = [];
  const acquire = async () => {
    if (active < workers) { active++; return; }
    await new Promise((resolve) => waiting.push(resolve));
  };
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active--;
  };
  await Promise.all([...hosts.values()].flatMap((urls) => {
    let index = 0;
    return Array.from({ length: 2 }, async () => {
      while (index < urls.length) {
        const url = urls[index++];
        await acquire();
        try {
          cache[url] = { ...await checkFn(url), checkedAt: Date.now() };
          onChecked();
        } finally { release(); }
        if (pauseMs) await new Promise((resolve) => setTimeout(resolve, pauseMs));
      }
    });
  }));
}

async function runCheck() {
  const cache = loadCache();
  const urls = new Set();
  for (const file of domainFiles()) { const text = fs.readFileSync(file, 'utf8'); for (const u of extractUrls(file.endsWith('.json') ? JSON.parse(text) : text)) urls.add(u); }
  // Resume recent checks, and refresh unknown, legacy and expired verdicts.
  const now = Date.now();
  const queue = [...urls].filter((u) => !isFreshVerdict(cache[u], now)).map((url) => ({ url, host: plan(url).host }));
  console.log(`${urls.size} unique URLs, ${queue.length} to check`);
  // At most WORKERS requests at once and 2 per host, with a pause between a host's requests: an
  // audit that opens a connection to every host at once only measures its own timeouts.
  let done = 0;
  await checkUrlQueue(queue, cache, {
    onChecked: () => {
      if (++done % 200 === 0) { fs.writeFileSync(CACHE, JSON.stringify(cache)); console.log(`${done}`); }
    },
  });
  fs.writeFileSync(CACHE, JSON.stringify(cache));
  const tally = Object.values(cache).reduce((t, r) => ({ ...t, [r.status]: (t[r.status] || 0) + 1 }), {});
  console.log('result', tally);
}

const isDead = (cache, url) => cache[url]?.status === 'dead';

/** Remove dead URL array entries while preserving the curriculum's existing JSON formatting. */
export function removeDeadJsonLinks(text, cache) {
  JSON.parse(text); // only process valid JSON
  const tokens = [...text.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^{}\[\],:\s]+/g)];
  const edits = [];
  let index = 0;
  const read = () => {
    const token = tokens[index++];
    const start = token.index;
    if (token[0] === '{') {
      while (tokens[index][0] !== '}') {
        index += 2; // property name and colon
        read();
        if (tokens[index][0] === ',') index++;
      }
      const end = tokens[index++].index + 1;
      return { start, end };
    }
    if (token[0] === '[') {
      const children = [];
      while (tokens[index][0] !== ']') {
        children.push(read());
        if (tokens[index][0] === ',') index++;
      }
      const end = tokens[index++].index + 1;
      const dead = children.map((n) => typeof n.value === 'string' && /^https?:\/\//.test(n.value) && isDead(cache, n.value));
      for (let i = 0; i < children.length; i++) {
        if (!dead[i]) continue;
        const first = i;
        while (dead[i + 1]) i++;
        // Use the following comma for a leading/middle run, the preceding comma for a trailing
        // run, and empty the brackets when every element is removed. Consecutive removals are one edit.
        if (first === 0 && i === children.length - 1) edits.push([start + 1, end - 1]);
        else if (i < children.length - 1) edits.push([children[first].start, children[i + 1].start]);
        else edits.push([children[first - 1].end, children[i].end]);
      }
      return { start, end };
    }
    return { start, end: start + token[0].length, value: token[0].startsWith('"') ? JSON.parse(token[0]) : undefined };
  };
  read();
  for (const [start, end] of edits.sort((a, b) => b[0] - a[0])) text = text.slice(0, start) + text.slice(end);
  return text;
}

function listColumns(prefix) {
  let columns = 0;
  for (const char of prefix) columns += char === '\t' ? 4 - columns % 4 : 1;
  return columns;
}

const LINK_LABEL = String.raw`\[((?:\\.|[^\]\\])+)\]`;
const LINK_TITLE = String.raw`(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\))`;

const LIST_PREFIX = /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+)/;
const EMPTY_LABEL = /^(?:\*{0,2}(?:url|website|resource|link|access):?\*{0,2}):?[ \t]*$/i;
const EMPHASIS_MARKERS = ['***', '___', '**', '__', '*', '_'];

/** Unlink a dead-only resource row while retaining its name and explanatory text. */
export function removeDeadMarkdownLinks(text, cache) {
  return text.split('\n').flatMap((line, index, lines) => {
    const urls = extractUrls(line);
    // Mixed live/unknown rows and prose need manual review rather than collateral removal.
    if (!/^\s*[-*+|\d]/.test(line) || !urls.length || !urls.every((u) => isDead(cache, u))) return [line];
    const cr = line.endsWith('\r') ? '\r' : '';
    const raw = cr ? line.slice(0, -1) : line;
    const prefix = raw.match(LIST_PREFIX)?.[1] ?? '';
    let body = raw.slice(prefix.length);
    for (const url of [...new Set(urls)].sort((a, b) => b.length - a.length)) {
      const literal = url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const link = new RegExp(String.raw`${LINK_LABEL}\([ \t]*(?:<${literal}>|${literal})(?:[ \t]+${LINK_TITLE})?[ \t]*\)`, 'g');
      const trailingLeadIn = new RegExp(String.raw`(?<=[.!?])[ \t]+(?:See|Access|Available at):?[ \t]+${literal}(?=[ \t]*$)`, 'gi');
      body = body.replace(link, '$1')
        .replace(trailingLeadIn, '')
        .replaceAll(`<${url}>`, '')
        .replaceAll(` (${url})`, '')
        .replaceAll(`: ${url})`, ')');
      for (const m of EMPHASIS_MARKERS) {
        body = body.replaceAll(` (${m}${url}${m})`, '')
          .replaceAll(` — ${m}${url}${m}`, '')
          .replaceAll(`${m}${url}${m}`, '')
          .replaceAll(`, ${url}${m}`, m)
          .replaceAll(`: ${url}${m}`, m)
          .replaceAll(` — ${url}${m}`, m);
      }
      body = body.replaceAll(`: ${url}`, '')
        .replaceAll(` — ${url}`, '')
        .replaceAll(` - ${url}`, '')
        .replaceAll(url, '');
    }
    if (prefix) {
      // Removing a URL that led a bullet can leave a leading separator (" — Note", " - Note", ": Note").
      body = body.replace(/^[ \t]*(?:[—–:-])[ \t]+/, '').trimEnd();
    } else {
      body = body.trimEnd();
    }
    if (!prefix || (body.trim() && !EMPTY_LABEL.test(body.trim()))) return [prefix + body + cr];

    // Keep the item's place when its content continues on an indented line.
    let next = index + 1;
    while (next < lines.length && !lines[next].trim()) next++;
    const indent = lines[next]?.match(/^[ \t]*/)[0] ?? '';
    return listColumns(indent) >= listColumns(prefix)
      ? [prefix + 'Unavailable resource' + cr] : [];
  }).join('\n');
}

/** How often each URL occurs in a domain file, read the way check reads it. */
function countUrls(file, text) {
  const counts = new Map();
  for (const url of extractUrls(file.endsWith('.json') ? JSON.parse(text) : text)) counts.set(url, (counts.get(url) || 0) + 1);
  return counts;
}

/**
 * The removals as Markdown, from { slug: Map(url → { reason, files }) }. Every domain's count is
 * always listed; the URLs fill what room is left, a whole domain at a time (#293).
 */
export function formatReport(removed, maxChars = REPORT_MAX_CHARS) {
  const slugs = Object.keys(removed).sort();
  const total = slugs.reduce((n, slug) => n + removed[slug].size, 0);
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const head = [
    '## Dead link audit',
    '',
    `${count(total, 'link')} removed in ${count(slugs.length, 'domain')} by \`scripts/verify-links.js\` (#293).`,
    '',
    'A link is removed only when a check in the last 24 hours found no evidence that it exists: an unknown',
    'YouTube id or DOI, an unknown arXiv id, a 404 or 410, or a host that does not resolve. Review before',
    'merging: a site can answer 404 to a script, and a moved page may deserve a new link instead.',
    ...(slugs.length ? ['', '| Domain | Links removed |', '|---|---|', ...slugs.map((slug) => `| ${slug} | ${removed[slug].size} |`)] : []),
    '',
  ].join('\n');
  const note = (n) => `\nDetails for ${count(n, 'domain')} are left out to fit this description. The diff shows every removal.\n`;
  let body = head;
  let omitted = 0;
  for (const slug of slugs) {
    // Code spans keep an "@name" or "#12" inside a URL from notifying or linking anything.
    const section = `\n### ${slug}\n\n${[...removed[slug]].map(([url, { reason, files }]) =>
      `- \`${url.replaceAll('`', '%60')}\` (${reason ?? 'dead'}): ${[...files].join(', ')}`).join('\n')}\n`;
    if (body.length + section.length + note(slugs.length).length > maxChars) omitted++;
    else body += section;
  }
  return omitted ? body + note(omitted) : body;
}

function runApply() {
  const now = Date.now();
  const cache = Object.fromEntries(Object.entries(loadCache()).filter(([, verdict]) => isFreshVerdict(verdict, now)));
  const removed = {};
  for (const file of domainFiles()) {
    const slug = path.basename(path.dirname(file));
    const text = fs.readFileSync(file, 'utf8');
    let out;
    if (file.endsWith('.json')) {
      // Dead URLs leave every string array in the curriculum (a lesson's resources), nothing else.
      out = removeDeadJsonLinks(text, cache);
    } else {
      out = removeDeadMarkdownLinks(text, cache);
      if (out !== text) out = out.replace(/\n+$/, '\n');
    }
    if (out === text) continue;
    fs.writeFileSync(file, out);
    removed[slug] ??= new Map();
    // Report what actually left the file: a dead link in prose stays, and so is not listed.
    const left = countUrls(file, out);
    for (const [url, n] of countUrls(file, text)) {
      if (!isDead(cache, url) || (left.get(url) || 0) >= n) continue;
      if (!removed[slug].has(url)) removed[slug].set(url, { reason: cache[url].reason, files: new Set() });
      removed[slug].get(url).files.add(path.basename(file));
    }
  }
  if (process.env.LINK_REPORT) fs.writeFileSync(process.env.LINK_REPORT, formatReport(removed));
  console.log(`${Object.keys(removed).length} domains changed`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const modes = process.argv.slice(2);
  if (!modes.some((m) => ['check', 'apply'].includes(m))) { console.error('usage: verify-links.js check|apply'); process.exit(1); }
  if (modes.includes('check')) await runCheck();
  if (modes.includes('apply')) runApply();
}
