// The lesson eval (#297), run offline: the real lessonTurn and store, with stand-in models.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tmpRoot } from './helpers/tmp.js';
import { ROOT, readLessonSet, lessonId, costBound, formatBound, runEval } from '../scripts/eval-lessons/run.js';
import { PERSONAS } from '../scripts/eval-lessons/personas.js';
import { DIMENSIONS, checkLinks, judgeLesson } from '../scripts/eval-lessons/judge.js';
import { summarize, buildReport } from '../scripts/eval-lessons/report.js';
import { stubAdapter } from '../scripts/eval-lessons/stub.js';

const SET = readLessonSet();
const ALL = Object.keys(PERSONAS);
const entry = (topic, state) => SET.find((e) => e.topic === topic && (!state || e.state === state));
const head = [{ name: 'head', dir: ROOT }];
afterEach(() => vi.unstubAllEnvs());

/** A second checkout of the code under test, so a test can change it. */
function copyTree(lessons) {
  const dir = tmpRoot('ot-eval-tree-');
  for (const item of ['package.json', 'api', 'lib', 'skills/tutor/references', 'workspace/templates', 'public/lessons', 'public/markdown-links.js',
    ...lessons.map((e) => `skills/tutor/domains/${e.topic}`)]) {
    if (fs.existsSync(path.join(ROOT, item))) fs.cpSync(path.join(ROOT, item), path.join(dir, item), { recursive: true });
  }
  fs.symlinkSync(fs.realpathSync(path.join(ROOT, 'node_modules')), path.join(dir, 'node_modules'), 'dir');
  return dir;
}

/** The stub, remembering every call. */
function recording(change = (_system, response) => response) {
  const calls = [];
  return {
    calls,
    async generate(system, messages, options) {
      calls.push({ system, messages: structuredClone(messages), options });
      return change(system, await stubAdapter.generate(system, messages, options));
    },
  };
}

const evaluate = (options) => runEval({ trees: head, personas: ALL, adapter: stubAdapter, out: tmpRoot('ot-eval-out-'), ...options });

describe('the lesson set (#297)', () => {
  it('has about 30 shipped lessons covering each type, subject and starting point', () => {
    expect(SET).toHaveLength(30);
    expect(new Set(SET.map(lessonId)).size).toBe(30);
    const covered = (key) => [...new Set(SET.map((e) => e[key]))].sort();
    expect(covered('type')).toEqual(['mini-lesson', 'question', 'real-world', 'resource-drop', 'review', 'teach-back']);
    expect(covered('subject')).toEqual(['crafts', 'humanities', 'maths', 'science']);
    expect(covered('state')).toEqual(['block', 'first', 'mid']);
    for (const e of SET) {
      const { lessons } = JSON.parse(fs.readFileSync(path.join(ROOT, 'skills/tutor/domains', e.topic, 'curriculum.json'), 'utf-8'));
      const at = lessons.findIndex((l) => (l.lesson || l.day) === e.lesson);
      expect(lessons[at]?.type, lessonId(e)).toBe(e.type);
      expect(e.misconception.trim(), lessonId(e)).not.toBe('');
      if (e.state === 'first') expect(at).toBe(0);
      else expect(lessons.slice(0, at).flatMap((l) => l.concepts), lessonId(e)).toContain(e.priorConcept);
    }
  });
});

describe('running the lessons (#297)', () => {
  it('teaches every lesson to every student through lessonTurn, within the printed bound', async () => {
    const dataDir = tmpRoot('ot-eval-data-');
    vi.stubEnv('OPENTUTOR_DATA_DIR', dataDir);
    const out = tmpRoot('ot-eval-out-');
    const { runs, usage } = await evaluate({ lessons: SET, out });
    expect(process.env.OPENTUTOR_DATA_DIR).toBe(dataDir);
    expect(fs.readdirSync(dataDir)).toEqual([]); // a student's data directory is never touched

    expect(runs.head.filter((c) => c.error)).toEqual([]);
    expect(runs.head).toHaveLength(150);
    expect(runs.head.every((c) => c.ended)).toBe(true);
    expect(fs.readdirSync(path.join(out, 'head'))).toHaveLength(150);
    expect(usage.calls).toBeLessThanOrEqual(costBound(SET, ALL).totalCalls);
    for (const c of runs.head) {
      const e = SET.find((x) => lessonId(x) === c.lesson);
      const [opener] = c.transcript;
      const answers = c.transcript.filter((t) => t.role === 'student');
      // first: diagnostic on; mid: a retest of the earlier concept first; block: its review.
      expect(answers, c.id).toHaveLength(e.state === 'mid' ? 4 : 3);
      if (e.state !== 'first') expect(opener.text, c.id).toContain(e.priorConcept);
      expect(c.misconceptionSource).toBe(e.state === 'block' ? 'lesson set' : 'plan');
    }
  }, 120_000);

  it('shows the judge the confused novice’s explanation and requested hint (#498)', async () => {
    const adapter = recording();
    const lessons = [entry('game-theory', 'first')];
    const { runs, usage } = await evaluate({ lessons, personas: ['confused-novice'], adapter });
    const [result] = runs.head;
    expect(result).toMatchObject({ ended: true, scores: { hints: { score: 3 } } });
    expect(result.transcript[2].text).toContain('For example, both conditions');
    expect(result.transcript[2].text).not.toContain(result.transcript[0].text);
    expect(result.transcript[3]).toMatchObject({ role: 'tutor', hint: true });
    expect(usage.calls).toBeLessThanOrEqual(costBound(lessons, ['confused-novice']).totalCalls);
  });

  it('gives the confused student the misconception the plan expects, and the judge the same one', async () => {
    const adapter = recording();
    const { runs } = await evaluate({ lessons: [entry('game-theory', 'first')], personas: ['confused'], adapter });
    const planned = 'The idea works the other way round.';
    expect(runs.head[0].misconception).toBe(planned);
    expect(adapter.calls.find((c) => c.system.startsWith('## Simulated student')).system).toContain(planned);
    const judge = adapter.calls.find((c) => c.system.startsWith('## Lesson judge'));
    expect(JSON.parse(judge.messages[0].content).misconception).toBe(planned);
    expect(judge.options.model).toBe('strong');
    expect(judge.system).toContain('# Teaching Method');
    expect(adapter.calls.filter((c) => c.system.startsWith('## Simulated student')).every((c) => c.options.model === 'cheap')).toBe(true);
  });

  it('gives the confused student and the judge a misconception about the concept a BLOCK review teaches', async () => {
    const adapter = recording();
    const lessons = SET.filter((e) => e.state === 'block');
    const { runs } = await evaluate({ lessons, personas: ['confused'], adapter, concurrency: 1 });
    const students = adapter.calls.filter((c) => c.system.startsWith('## Simulated student'));
    const judged = adapter.calls.filter((c) => c.system.startsWith('## Lesson judge')).map((c) => JSON.parse(c.messages[0].content));
    expect(runs.head).toHaveLength(lessons.length);
    lessons.forEach((e, i) => {
      // A review teaches the blocked concept, not the lesson it holds back: the belief must name it.
      const belief = judged[i].misconception;
      expect(judged[i].lesson.concepts, lessonId(e)).toEqual([e.priorConcept]);
      expect(belief.toLowerCase(), lessonId(e)).toContain(e.priorConcept.toLowerCase());
      expect(students.some((c) => c.system.includes(JSON.stringify(belief))), lessonId(e)).toBe(true);
    });
  });

  it('scores a prompt that says "never ask questions" clearly lower than the base (stub judge)', async () => {
    const lessons = [entry('game-theory', 'first'), entry('sourdough-science', 'first')];
    const broken = copyTree(lessons);
    const prompts = path.join(broken, 'lib/core/prompts.js');
    const source = fs.readFileSync(prompts, 'utf-8');
    expect(source).toContain('## Voice\n');
    fs.writeFileSync(prompts, source.replace('## Voice\n', '## Voice\n\nNever ask questions.\n'));

    const { runs } = await evaluate({ lessons, trees: [{ name: 'head', dir: broken }, { name: 'base', dir: ROOT }] });
    const summary = summarize(runs.head, runs.base);
    expect(summary.diagnose.diff).toBe(-4);
    expect(summary.production.diff).toBe(-4);
    expect(summary.overall.diff).toBeLessThan(-1);
    expect(summary.accuracy.diff).toBe(0);
  });

  it('keeps the other runs when one judge reply is unreadable, and says which failed', async () => {
    let judged = 0;
    const adapter = recording((system, response) => (system.startsWith('## Lesson judge') && ++judged === 1
      ? { ...response, text: '{"diagnose":{"score":9,"reason":"x"}}' } : response));
    const { runs, usage } = await evaluate({ lessons: [entry('game-theory', 'first')], personas: ['strong', 'minimal'], adapter, concurrency: 1 });
    expect(runs.head[0].error).toMatch(/Unreadable judge reply.*diagnose/);
    expect(runs.head[0].scores).toBeUndefined();
    expect(runs.head[0].transcript.length).toBeGreaterThan(1);
    expect(runs.head[1].error).toBeUndefined();
    const report = buildReport({ runs, usage, bound: costBound([entry('game-theory', 'first')], ['strong', 'minimal']) });
    expect(report).toContain('## Failed runs (1)');
    expect(report).toContain('| diagnose | 5.00 | 1 |');
  });

  it('stops a lesson that would call the model more than the bound allows', async () => {
    const lessons = [entry('game-theory', 'first')];
    const dir = copyTree(lessons);
    fs.writeFileSync(path.join(dir, 'api/lesson.js'), `export async function lessonTurn({ getAdapter }) {
      const adapter = await getAdapter();
      for (let i = 0; i < 100; i++) await adapter.generate('## Lesson Planner', []);
    }\n`);
    const adapter = recording();
    const { runs } = await evaluate({ lessons, personas: ['strong'], adapter, trees: [{ name: 'head', dir }] });
    expect(runs.head[0].error).toMatch(/Call bound reached/);
    expect(adapter.calls).toHaveLength(costBound(lessons, ['strong']).calls.tutor + 1);
  });
});

describe('judging and reporting (#297)', () => {
  const transcript = [{ role: 'tutor', text: 'What is a game?' }, { role: 'student', text: 'chess' }];
  const judged = (persona, text) => judgeLesson({ adapter: { generate: async () => ({ text }) }, teachingMethod: '', lesson: {}, persona, transcript, ended: true, resources: [] });
  const verdict = (dimensions, score = 4) => JSON.stringify(Object.fromEntries(dimensions.map((d) => [d, { score, reason: 'because' }])));
  const asked = ['diagnose', 'production', 'accuracy', 'length', 'ending'];

  it('scores the misconception only for the confused student', async () => {
    const strong = await judged('strong', verdict([...asked, 'misconception']));
    expect(strong.scores.misconception).toBeNull();
    expect(Object.keys(strong.scores)).toEqual(DIMENSIONS);
    await expect(judged('confused', verdict(asked))).rejects.toThrow(/misconception/);
  });

  it.each([['0', verdict(asked, 0)], ['6', verdict(asked, 6)], ['a fraction', verdict(asked, 3.5)], ['prose', 'Looks good.']])('rejects a verdict of %s', async (_name, text) => {
    await expect(judged('strong', text)).rejects.toThrow(/Unreadable judge reply/);
  });

  it('counts only real-looking trusted links, bare ones included', () => {
    const own = 'https://www.khanacademy.org/economics';
    const links = checkLinks([
      { role: 'tutor', text: `Read [this](https://en.wikipedia.org/wiki/Mercury_(planet)). Or ${own}, or https://youtu.be/abc and <https://made-up.org/page>.` },
      { role: 'student', text: 'https://student.example.com' },
    ], [own]);
    expect(links).toEqual([
      { url: 'https://en.wikipedia.org/wiki/Mercury_(planet)', ok: true },
      { url: own, ok: true },
      { url: 'https://youtu.be/abc', ok: false },
      { url: 'https://made-up.org/page', ok: false },
    ]);
  });

  it('compares only what both sides scored', () => {
    const run = (id, values) => ({ id, persona: 'strong', scores: Object.fromEntries(Object.entries(values).map(([d, score]) => [d, { score }])) });
    const summary = summarize(
      [run('a', { diagnose: 2, links: 1 }), run('b', { diagnose: 5 })],
      [run('a', { diagnose: 4 }), { id: 'b', error: 'failed' }],
    );
    expect(summary.diagnose).toEqual({ n: 1, head: 2, base: 4, diff: -2 });
    expect(summary.links.n).toBe(0);
    expect(summary.overall).toEqual({ n: 1, head: 2, base: 4, diff: -2 });
  });

  it('bounds lesson turns and fallback clues, with no planner call for a BLOCK review', () => {
    const lessons = [entry('game-theory', 'first'), SET.find((e) => e.state === 'block')];
    const bound = costBound(lessons, ['strong', 'minimal'], 2);
    expect(bound.calls).toEqual({ planner: 4, tutor: 96, student: 48, judge: 8 });
    expect(bound.totalCalls).toBe(156);
    expect(formatBound(bound)).toContain('2 lessons × 2 personas × at most 6 turns × 2 tree(s)');
  });
});

describe('npm run eval:lessons (#297)', () => {
  const cli = (...args) => spawnSync('npm', ['run', '--silent', 'eval:lessons', '--', ...args], { cwd: ROOT, encoding: 'utf-8', timeout: 60_000 });

  it('prints the cost bound and stops on --dry-run', () => {
    const out = path.join(tmpRoot('ot-eval-cli-'), 'run');
    const result = cli('--dry-run', '--out', out);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('30 lessons × 5 personas × at most 6 turns × 1 tree(s) = 150 lesson runs');
    expect(fs.existsSync(out)).toBe(false);
  });

  it.each([[['--lessons', 'game-theory,nope']], [['--personas', 'bored']], [['--concurrency', '0']], [['--bse', 'main']]])('refuses %j before any run', (args) => {
    const result = cli('--stub', ...args);
    expect(result.status).toBe(2);
    expect(result.stdout).not.toContain('Cost bound');
  });

  it('runs a base ref beside the working tree and saves transcripts, scores and the diff', () => {
    const out = path.join(tmpRoot('ot-eval-cli-'), 'run');
    const result = cli('--stub', '--base', 'HEAD', '--lessons', 'game-theory', '--out', out);
    expect(result.status, result.stderr + result.stdout).toBe(0);
    expect(fs.readFileSync(path.join(out, 'report.md'), 'utf-8')).toContain('| dimension | base | head | diff | n |');
    expect(fs.readdirSync(path.join(out, 'base'))).toHaveLength(10);
    const saved = JSON.parse(fs.readFileSync(path.join(out, 'scores.json'), 'utf-8'));
    expect(saved.runs.head[0].scores.diagnose.reason).toBeTruthy();
    expect(saved.runs.head[0].transcript.length).toBeGreaterThan(1);

    const again = cli('--stub', '--lessons', 'game-theory', '--out', out);
    expect(again.status).toBe(1);
    expect(again.stderr).toContain('is not empty');
  }, 60_000);

  it('fails on a ref that does not exist', () => {
    const result = cli('--stub', '--base', 'no-such-ref', '--out', path.join(tmpRoot('ot-eval-cli-'), 'run'));
    expect(result.status).toBe(1);
  });
});
