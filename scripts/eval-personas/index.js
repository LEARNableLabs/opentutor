#!/usr/bin/env node
/**
 * Repeatable persona eval harness with blinded A/B pairwise judging (default: cli-gemini / Neon).
 * Usage: npm run eval:personas -- --help
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { lessonTurn } from '../../lib/core/lesson-turn.js';
import { TutorStore } from '../../lib/core/store.js';
import { openDatabase } from '../../lib/core/db.js';
import { createAdapter, createAdapterFromEnv } from '../../lib/adapters/index.js';
import { parseFirstJson } from '../../lib/core/json.js';
import { parseModelSpec } from '../eval-lessons/models.js';
import { PERSONAS, DEFAULT_LESSONS, studentSystemPrompt, exitInterviewPrompt } from './personas.js';
import { summarizeRuns, judgePairwise, summarizePairwise } from './judge.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const USAGE = `Usage: npm run eval:personas -- [options]

Runs simulated learners through lessonTurn and optionally runs a blinded A/B pairwise judge.

  --personas <a,b>      personas to run (default: all 8: ${Object.keys(PERSONAS).join(', ')})
  --lessons <t:n,...>   lessons as topic:day pairs (default: ${DEFAULT_LESSONS.map(([t, n]) => `${t}:${n}`).join(',')})
  --student <b>[:<m>]   student simulator backend[:model] (default: OPENTUTOR_EVAL_STUDENT or openrouter:anthropic/claude-haiku-4.5)
  --judge <b>[:<m>]     pairwise judge backend[:model] (default: OPENTUTOR_EVAL_JUDGE or cli-gemini)
  --out <dir>           output directory for transcripts and summary.json
  --compare <baseDir>   after running, run blinded A/B pairwise judge against <baseDir>
  --judge-only <base>   skip running lessons; judge <base> vs --out directly
  --concurrency <n>     parallel lesson runs (default: 4)
  --stub                deterministic offline stand-in (no model calls, for testing)
  --help`;

function adapterFromSpec(spec, fallbackSpec) {
  const chosen = parseModelSpec(spec, 'model') || parseModelSpec(fallbackSpec, 'model');
  const opts = chosen.model ? { cheapModel: chosen.model, strongModel: chosen.model } : {};
  return createAdapter(chosen.backend, opts);
}

function stubAdapter() {
  let step = 0;
  return {
    name: 'stub',
    async generate(system) {
      if (system.includes('## Lesson Planner')) {
        return { text: JSON.stringify({ goal: 'Explain the concept', diagnostic: 'What is the core idea?', followUp: 'Why does it work?', application: 'Apply it to a new case.', commonMisconceptions: [] }) };
      }
      if (system.includes('## Role play')) return { text: 'I think it works because of the interaction between parts.' };
      if (system.includes('private survey')) return { text: JSON.stringify({ return: 4, charm: 4, felt_heard: 4, learned: 4, best: 'Good question.', worst: '', change: 'More depth.' }) };
      if (system.includes('Compare Transcript A and Transcript B')) return { text: JSON.stringify({ winner: 'A', score_a: 4, score_b: 3, reason: 'Stub verdict.' }) };
      step++;
      return { text: `<assessment>{"understanding":"full","score":0.9}</assessment>\nClear reasoning on step ${step}.` };
    },
  };
}

function parseLessons(raw) {
  if (!raw) return [...DEFAULT_LESSONS];
  return raw.split(',').map((item) => {
    const [topic, dayStr] = item.trim().split(':');
    const day = Number(dayStr);
    if (!topic || !Number.isInteger(day) || day < 1) throw new Error(`Invalid lesson "${item}" — use topic:day (e.g. game-theory:1)`);
    return [topic, day];
  });
}

function parsePersonas(raw) {
  if (!raw) return Object.keys(PERSONAS);
  const names = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const bad = names.filter((n) => !PERSONAS[n]);
  if (!names.length || bad.length) throw new Error(`Unknown persona(s): ${bad.join(', ')}`);
  return names;
}

async function runOne({ persona, topic, day, outDir, tutor, student, skills }) {
  const { name, about } = PERSONAS[persona];
  const id = `${topic}-L${day}--${persona}`;
  const file = path.join(outDir, `${id}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-persona-'));
  const db = openDatabase(path.join(dir, 'o.db'));
  const record = { id, p: persona, topic, day, t: [] };
  try {
    const store = new TutorStore(dir, { db });
    store.paths.domains = path.join(ROOT, 'skills', 'tutor', 'domains');
    store.writeUser(`# Student\n\n- Name: ${name}\n- Level: adult learner\n- About: ${about}\n`);
    const curriculum = await store.readCurriculum(topic);
    for (const l of curriculum.lessons) {
      if ((l.day || l.lesson) < day) await store.markLessonComplete(topic, l.day || l.lesson, 'correct');
    }
    const ctx = { state: store, skills, getAdapter: () => tutor };
    const turn = async (input) => {
      const t0 = Date.now();
      const { status, body } = await lessonTurn(ctx, { topicSlug: topic, ...input });
      if (status !== 200) throw new Error(`${status} ${body?.error || 'turn failed'}`);
      for (const k of ['reply', 'hint']) {
        if (body[k]) record.t.push({ role: 'tutor', text: body[k], options: body.options, step: body.step, ms: Date.now() - t0 });
      }
      return body;
    };
    let state = await turn({});
    record.title = state.lesson?.title || topic;
    const sys = studentSystemPrompt(persona, record.title);
    const seen = () => record.t.map((t) => ({
      role: t.role === 'tutor' ? 'user' : 'assistant',
      content: t.text.replaceAll('> 📚', '📚') + (t.options ? `\n[Buttons: ${t.options.join(' | ')}]` : ''),
    }));
    for (let i = 0; i < 6 && !state.done; i++) {
      const said = (await student.generate(sys, seen(), { model: 'cheap', outputMode: 'student', maxTokens: 250 })).text.trim();
      record.t.push({ role: 'student', text: said });
      state = await turn({ lessonId: state.lessonId, step: state.step, revision: state.revision, answer: said });
    }
    record.done = Boolean(state.done);
    const interview = (await student.generate(
      exitInterviewPrompt(persona),
      [{ role: 'user', content: JSON.stringify(record.t.map(({ role, text }) => ({ role, text: text.replaceAll('> 📚', '📚') }))) }],
      { model: 'cheap', outputMode: 'json', maxTokens: 600 },
    )).text;
    record.exit = parseFirstJson(interview) || {};
  } catch (err) {
    record.error = String(err.message).slice(0, 400);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (record.error) {
    console.log('FAILED', id, record.error);
    fs.writeFileSync(`${file}.failed`, JSON.stringify(record, null, 2));
    return null;
  }
  fs.writeFileSync(file, JSON.stringify(record, null, 2));
  console.log('ok', id, JSON.stringify({ ret: record.exit.return, chm: record.exit.charm, hrd: record.exit.felt_heard, lrn: record.exit.learned }));
  return record;
}

const loadDir = (dir) => fs.readdirSync(dir)
  .filter((f) => f.endsWith('.json') && f !== 'summary.json' && f !== 'pairwise.json')
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));

async function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        personas: { type: 'string' },
        lessons: { type: 'string' },
        student: { type: 'string' },
        judge: { type: 'string' },
        out: { type: 'string' },
        compare: { type: 'string' },
        'judge-only': { type: 'string' },
        concurrency: { type: 'string', default: '4' },
        stub: { type: 'boolean' },
        help: { type: 'boolean' },
      },
    }));
    if (values.help) return console.log(USAGE);
  } catch (err) {
    console.error(`${err.message}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }

  const outDir = path.resolve(values.out || path.join(ROOT, 'eval', 'runs', `personas-${new Date().toISOString().replace(/[:.]/g, '-')}`));
  const stub = Boolean(values.stub);

  if (!values['judge-only']) {
    fs.mkdirSync(outDir, { recursive: true });
    delete process.env.OPENTUTOR_DATA_DIR;
    const refsDir = path.join(ROOT, 'skills', 'tutor', 'references');
    const skills = new Map(
      fs.readdirSync(refsDir).filter((f) => f.endsWith('.md')).map((f) => [f.slice(0, -3), fs.readFileSync(path.join(refsDir, f), 'utf8')]),
    );
    const personas = parsePersonas(values.personas);
    const lessons = parseLessons(values.lessons);
    const concurrency = Math.max(1, Number(values.concurrency) || 4);
    const tutor = stub ? stubAdapter() : createAdapterFromEnv();
    const student = stub ? stubAdapter() : adapterFromSpec(values.student || process.env.OPENTUTOR_EVAL_STUDENT, 'openrouter:anthropic/claude-haiku-4.5');
    const queue = lessons.flatMap(([topic, day]) => personas.map((persona) => ({ persona, topic, day })));
    await Promise.all(Array.from({ length: concurrency }, async () => {
      while (queue.length) {
        const job = queue.shift();
        await runOne({ ...job, outDir, tutor, student, skills });
      }
    }));
    const runs = loadDir(outDir);
    const summary = summarizeRuns(runs);
    fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
    console.log('\n=== SUMMARY ===\n' + JSON.stringify(summary, null, 2));
  }

  const baseDir = values['judge-only'] || values.compare;
  if (baseDir) {
    const resolvedBase = path.resolve(baseDir);
    const baseRuns = new Map(loadDir(resolvedBase).map((r) => [r.id, r]));
    const candRuns = loadDir(outDir).filter((r) => baseRuns.has(r.id));
    const judge = stub ? stubAdapter() : adapterFromSpec(values.judge || process.env.OPENTUTOR_EVAL_JUDGE, 'cli-gemini');
    const verdicts = [];
    for (let i = 0; i < candRuns.length; i++) {
      const cand = candRuns[i];
      const base = baseRuns.get(cand.id);
      const verdict = await judgePairwise(judge, base, cand, { flip: i % 2 === 1 });
      verdicts.push(verdict);
      console.log(verdict.id.padEnd(36), `winner=${verdict.winner.padEnd(4)}`, `base=${verdict.scoreBase} cand=${verdict.scoreCand}`, '|', verdict.reason);
    }
    const pairwise = { summary: summarizePairwise(verdicts), verdicts };
    fs.writeFileSync(path.join(outDir, 'pairwise.json'), JSON.stringify(pairwise, null, 2));
    console.log('\n=== PAIRWISE ===\n' + JSON.stringify(pairwise.summary, null, 2));
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
