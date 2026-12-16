#!/usr/bin/env node
/**
 * Measure how much of the shipped bibliography is real (#301, step 1). Checks the citations in
 * research.md against Semantic Scholar, arXiv, OpenAlex and Open Library, and the books in
 * resources.md against Open Library. Reads domains, never writes them.
 *
 * "Not found" means these indexes returned no matching record. It is a reason to look, not proof
 * of invention: the parser reads free-form markdown and no index is complete.
 *
 * Usage: node scripts/audit-citations.js [--out report.md] [--json results.json]
 *          [--cache dir] [--offline] [slug …]
 * With no slugs it audits SAMPLE. --out replaces only the text between the audit markers.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { bibliography, checkCitation, createClient } from '../lib/core/citations.js';

const DOMAINS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'tutor', 'domains');

/**
 * The stratified sample: in each group the first four of a hand-listed pool of bulk-built domains,
 * ordered by sha256("301:<slug>"), plus every domain that was built individually (the only other
 * kind of build in git history).
 */
export const SAMPLE = {
  maths: ['surreal-numbers', 'graph-theory', 'combinatorics-and-counting', 'game-theory',
    'optimal-transport', 'category-theory', 'mathematics-of-juggling', 'origami-mathematics'],
  sciences: ['atmospheric-chemistry', 'glaciology', 'immunology', 'mycology'],
  humanities: ['linguistics', 'ethics', 'eastern-philosophy', 'film-theory', 'behavioral-economics'],
  crafts: ['beekeeping', 'stained-glass', 'distillation', 'leathercraft'],
};
// Added outside the 2026-08-21 bulk commit (db953c8).
const INDIVIDUAL = new Set(['optimal-transport', 'category-theory', 'mathematics-of-juggling',
  'origami-mathematics', 'behavioral-economics']);

// ── Report ─────────────────────────────────────────────────

const percent = (n, of) => (of ? `${Math.round((100 * n) / of)}%` : '–');

/** Counts for one slice of the results. Rates are over what was checked. */
export function tally(results) {
  const count = (v) => results.filter((r) => r.verdict === v).length;
  const t = { total: results.length, verified: count('verified'), wrong: count('wrong-metadata'), missing: count('not-found'), unchecked: count('unchecked') };
  return { ...t, checked: t.total - t.unchecked };
}

function table(label, rows) {
  const out = [`| ${label} | Cited | Checked | Verified | Wrong metadata | Not found | Error rate |`, '|---|--:|--:|--:|--:|--:|--:|'];
  for (const [name, results] of rows) {
    const t = tally(results);
    out.push(`| ${name} | ${t.total} | ${t.checked} | ${t.verified} | ${t.wrong} (${percent(t.wrong, t.checked)}) | ${t.missing} (${percent(t.missing, t.checked)}) | ${percent(t.wrong + t.missing, t.checked)} |`);
  }
  return out.join('\n');
}

/** The markdown report. `results` carry slug and group. */
export function renderReport(results, domains) {
  const research = results.filter((r) => r.file === 'research.md');
  const books = results.filter((r) => r.file === 'resources.md');
  const groups = [...new Set(domains.map((d) => d.group))];
  const by = (list, key, values) => values.map((v) => [v, list.filter((r) => r[key] === v)]);
  const sections = [];
  for (const [heading, list] of [['research.md citations (all indexes)', research], ['resources.md books (Open Library)', books]]) {
    sections.push(`### ${heading}`, '', table('Domain group', [...by(list, 'group', groups), ['**All**', list]]), '',
      table('Build', by(list, 'build', ['bulk', 'individual'])), '');
  }
  sections.push('### Per domain', '', '| Domain | Group | Build | research.md: errors / checked (cited) | resources.md: errors / checked (cited) |', '|---|---|---|--:|--:|');
  for (const d of domains) {
    const cell = (list) => { const t = tally(list.filter((r) => r.slug === d.slug)); return `${t.wrong + t.missing} / ${t.checked} (${t.total})`; };
    sections.push(`| ${d.slug} | ${d.group} | ${d.build} | ${cell(research)} | ${cell(books)} |`);
  }
  const flagged = results.filter((r) => r.verdict !== 'verified');
  sections.push('', '### Every item not verified', '', '| Where | Cited as | Result | What the index holds |', '|---|---|---|---|');
  const cellText = (s) => String(s).replace(/\|/g, '\\|');
  for (const r of flagged) {
    const cited = [r.title, r.authors.join(', '), r.year].filter(Boolean).join(' · ');
    const result = r.verdict === 'wrong-metadata' ? `wrong ${r.field}` : r.verdict;
    sections.push(`| ${r.slug}/${r.file}:${r.line} | ${cellText(cited)} | ${result} | ${cellText(r.found ? `${r.found} (${r.source})` : r.errors?.join('; ') ?? '')} |`);
  }
  return sections.join('\n');
}

const START = '<!-- audit:start -->', END = '<!-- audit:end -->';

/** `existing` with its generated part replaced, so hand-written findings survive a re-run. */
export function mergeReport(existing, generated) {
  const block = `${START}\n${generated}\n${END}`;
  const from = existing.indexOf(START), to = existing.indexOf(END);
  if (from >= 0 && to > from) return existing.slice(0, from) + block + existing.slice(to + END.length);
  return `${existing}${existing && !existing.endsWith('\n') ? '\n' : ''}${block}\n`;
}

async function main(argv) {
  const options = { cache: path.join(os.tmpdir(), 'opentutor-content-audit') }, slugs = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--offline') options.offline = true;
    else if (['--out', '--json', '--cache'].includes(argv[i]) && argv[i + 1]) options[argv[i].slice(2)] = argv[++i];
    else if (argv[i].startsWith('-')) throw new Error(`Unknown or incomplete option: ${argv[i]}`);
    else slugs.push(argv[i]);
  }
  const groupOf = (slug) => Object.keys(SAMPLE).find((g) => SAMPLE[g].includes(slug)) ?? 'ungrouped';
  const domains = (slugs.length ? slugs : Object.values(SAMPLE).flat())
    .map((slug) => ({ slug, group: groupOf(slug), build: INDIVIDUAL.has(slug) ? 'individual' : 'bulk' }));

  const work = [];
  for (const domain of domains) {
    if (!/^[a-z0-9-]+$/.test(domain.slug) || !fs.existsSync(path.join(DOMAINS_DIR, domain.slug))) throw new Error(`No such domain: ${domain.slug}`);
    const read = (file) => {
      const full = path.join(DOMAINS_DIR, domain.slug, file);
      return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
    };
    const citations = bibliography(read('research.md'), read('resources.md'));
    work.push(...citations.map((c) => ({ ...domain, ...c })));
  }
  console.error(`${work.length} citations in ${domains.length} domains`);

  const client = createClient({ cacheDir: options.cache, offline: options.offline });
  const results = [];
  for (const item of work) {
    const result = await checkCitation(item, client);
    results.push(result);
    console.error(`[${results.length}/${work.length}] ${result.verdict} ${item.slug}/${item.file}:${item.line} ${item.title}`);
  }
  const report = renderReport(results, domains);
  if (options.json) fs.writeFileSync(options.json, `${JSON.stringify(results, null, 2)}\n`);
  if (options.out) fs.writeFileSync(options.out, mergeReport(fs.existsSync(options.out) ? fs.readFileSync(options.out, 'utf8') : '', report));
  else console.log(report);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exitCode = 1; });
}
