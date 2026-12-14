#!/usr/bin/env node
/** Measure how well lessons teach (#297). See --help, or docs/lesson-eval.md. */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { PERSONAS } from './personas.js';
import { ROOT, MAX_TURNS, readLessonSet, lessonId, costBound, formatBound, checkoutTree, runEval } from './run.js';
import { summarize, buildReport } from './report.js';
import { createSkillAgent } from './skill.js';
import { parseModelSpec, modelLabel } from './models.js';

const USAGE = `Usage: npm run eval:lessons -- [options]

Without --stub or --dry-run this calls the models of OPENTUTOR_LLM (or your API key's backend)
and costs money. The bound is printed first.

  --tree <web|skill>  teach through lessonTurn (default) or the file-based tutor skill
  --base <ref>        also run the selected path from that git ref and report the difference
  --lessons <a,b>     only these lessons, by topic or id (default: all ${readLessonSet().length})
  --personas <a,b>    only these students: ${Object.keys(PERSONAS).join(', ')}
  --concurrency <n>   lesson runs at once (default 4)
  --judge <b>:<model> score with this backend and model, e.g. openrouter:anthropic/claude-sonnet-5
                      or cli-claude:opus (default OPENTUTOR_EVAL_JUDGE, else the tutor's strong model)
  --student <b>:<model> simulate the student with this backend and model
                      (default OPENTUTOR_EVAL_STUDENT, else the tutor's cheap model)
  --out <dir>         where transcripts, scores.json and report.md go (default eval/runs/<time>)
  --dry-run           print the cost bound and stop
  --stub              no model calls: a deterministic stand-in, for testing the harness
  --help`;

function pick(wanted, all, matches, what) {
  if (wanted === undefined) return all;
  const names = wanted.split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = names.filter((n) => !all.some((item) => matches(item, n)));
  // A typo must not shrink a run without saying so.
  if (!names.length || unknown.length) throw new Error(`Unknown ${what}: ${unknown.join(', ') || '(none given)'}`);
  return all.filter((item) => names.some((n) => matches(item, n)));
}

async function main() {
  let options;
  let lessons;
  let personas;
  let concurrency;
  try {
    ({ values: options } = parseArgs({ options: {
      tree: { type: 'string', default: 'web' }, base: { type: 'string' }, lessons: { type: 'string' }, personas: { type: 'string' }, concurrency: { type: 'string', default: '4' },
      out: { type: 'string' }, judge: { type: 'string' }, student: { type: 'string' }, 'dry-run': { type: 'boolean' }, stub: { type: 'boolean' }, help: { type: 'boolean' },
    } }));
    if (options.help) return console.log(USAGE);
    if (!['web', 'skill'].includes(options.tree)) throw new Error('--tree must be web or skill');
    lessons = pick(options.lessons, readLessonSet(), (e, n) => e.topic === n || lessonId(e) === n, 'lesson');
    personas = pick(options.personas, Object.keys(PERSONAS), (p, n) => p === n, 'persona');
    options.judgeSpec = parseModelSpec(options.judge ?? process.env.OPENTUTOR_EVAL_JUDGE, 'judge');
    options.studentSpec = parseModelSpec(options.student ?? process.env.OPENTUTOR_EVAL_STUDENT, 'student');
    concurrency = Number(options.concurrency);
    if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('--concurrency must be a whole number above 0');
  } catch (err) {
    console.error(`${err.message}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }

  const bound = costBound(lessons, personas, options.base ? 2 : 1, options.tree);
  console.log(formatBound(bound));
  if (options['dry-run']) return;

  const out = path.resolve(options.out || path.join(ROOT, 'eval', 'runs', new Date().toISOString().replace(/[:.]/g, '-')));
  // Old transcripts beside new scores would be read as this run's.
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty`);

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-eval-base-'));
  try {
    const base = options.base ? checkoutTree(options.base, scratch, options.tree) : null;
    const stub = options.stub ? await import('./stub.js') : null;
    let adapter;
    let judge;
    let student;
    if (stub) {
      adapter = judge = student = stub.stubAdapter;
    } else {
      const { createAdapter, createAdapterFromEnv } = await import('../../lib/adapters/index.js');
      adapter = createAdapterFromEnv();
      const own = (spec) => spec && createAdapter(spec.backend, spec.model ? { strongModel: spec.model, cheapModel: spec.model } : {});
      judge = own(options.judgeSpec) || adapter;
      student = own(options.studentSpec) || adapter;
    }
    const skillAgent = options.tree === 'skill' ? stub?.stubSkillAgent || createSkillAgent() : undefined;

    const trees = [{ name: 'head', dir: ROOT }, ...(base ? [{ name: 'base', dir: base.dir }] : [])];
    let finished = 0;
    const { runs, usage } = await runEval({
      trees, lessons, personas, adapter, judge, student, out, concurrency, skillAgent,
      onCase: (name, c) => console.log(`[${++finished}/${bound.cases}] ${name} ${c.id}${c.error ? ` FAILED: ${c.error}` : ''}`),
    });

    const notes = [
      options.stub ? '**STUB RUN: no model was called. These scores say nothing about teaching.**' : `Backend: ${adapter.name} (cheap: ${adapter.cheapModel || 'its default'}, strong: ${adapter.strongModel || 'its default'}).`,
      ...(options.stub ? [] : [
        `Judge: ${modelLabel(judge, 'strong')}. Simulated student: ${modelLabel(student, 'cheap')}.`,
        // #542: a model grading its own lessons tends to favour them, and comparisons need one yardstick.
        ...(modelLabel(judge, 'strong') === modelLabel(adapter, 'strong') || modelLabel(judge, 'strong') === modelLabel(adapter, 'cheap')
          ? ['**The judge is one of the tutor\'s own models: scores may favour it, and runs on different tutor models are not comparable. Pass --judge.**'] : []),
      ]),
      options.tree === 'skill' ? 'Teaching path: file-based tutor skill.' : 'Teaching path: web lessonTurn.',
      base ? `Base: ${base.ref} (${base.sha.slice(0, 7)}). Head: the working tree.` : 'No base run (pass --base <ref> for a difference).',
      `${lessons.length} lessons, students: ${personas.join(', ')}, at most ${MAX_TURNS} turns each.`,
    ];
    const report = buildReport({ runs, usage, bound, notes, stub: !!options.stub });
    fs.writeFileSync(path.join(out, 'report.md'), report);
    fs.writeFileSync(path.join(out, 'scores.json'), JSON.stringify({ notes, stub: !!options.stub, bound, usage, summary: summarize(runs.head, runs.base), runs }, null, 2) + '\n');
    console.log(`\n${report}\nSaved to ${out}`);
    // Low scores never fail the command; runs that produced no score do.
    if (Object.values(runs).some((cases) => cases.some((c) => c.error))) process.exitCode = 1;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
