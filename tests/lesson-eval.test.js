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
import { createSkillAgent } from '../scripts/eval-lessons/skill.js';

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
  it('teaches through the shared lesson turn without the Vercel route (#521)', async () => {
    const lessons = [entry('game-theory', 'first')];
    const dir = copyTree(lessons);
    fs.rmSync(path.join(dir, 'api/lesson.js'));

    const { runs } = await evaluate({ lessons, personas: ['strong'], trees: [{ name: 'head', dir }] });
    expect(runs.head[0]).toMatchObject({ ended: true, scores: { diagnose: { score: 5 } } });
  });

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
      // #590: minimal's opening "idk" gets one shrinking-question scaffold turn before advancing.
      expect(answers, c.id).toHaveLength((e.state === 'mid' ? 4 : 3) + (c.persona === 'minimal' ? 1 : 0));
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
    const prompts = path.join(broken, 'lib/core/pedagogy/prompts.js');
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
    fs.writeFileSync(path.join(dir, 'lib/core/lesson-turn.js'), `export async function lessonTurn({ getAdapter }) {
      const adapter = await getAdapter();
      for (let i = 0; i < 100; i++) await adapter.generate('## Lesson Planner', []);
    }\n`);
    const adapter = recording();
    const { runs } = await evaluate({ lessons, personas: ['strong'], adapter, trees: [{ name: 'head', dir }] });
    expect(runs.head[0].error).toMatch(/Call bound reached/);
    expect(adapter.calls).toHaveLength(costBound(lessons, ['strong']).calls.tutor + 1);
  });
});

describe('running the portable skill (#297)', () => {
  const bwrapOk = () => spawnSync('bwrap', ['--ro-bind', '/usr', '/usr',
    '--ro-bind-try', '/lib', '/lib', '--ro-bind-try', '/lib64', '/lib64',
    '--unshare-pid', '--unshare-ipc', '--', '/usr/bin/true']).status === 0;

  it('replays only the conversation in the same seeded workspace and stops at the answer cap', async () => {
    const lesson = entry('game-theory', 'mid');
    const seen = [];
    let workspace;
    const { runs, usage } = await evaluate({
      lessons: [lesson], personas: ['minimal'],
      skillAgent: async ({ cwd, conversation }) => {
        if (!workspace) {
          workspace = cwd;
          expect(cwd.startsWith(ROOT)).toBe(false);
          expect(fs.existsSync(path.join(cwd, 'api'))).toBe(false);
          expect(fs.existsSync(path.join(cwd, 'skills/tutor/references/lesson-loop.md'))).toBe(true);
          const completed = JSON.parse(fs.readFileSync(path.join(cwd, 'workspace/tutor/completions.json'), 'utf8'));
          expect(Object.keys(completed[lesson.topic])).toHaveLength(lesson.lesson - 1);
          expect(fs.readFileSync(path.join(cwd, 'workspace/tutor/domains', lesson.topic, 'practice-feedback.md'), 'utf8')).toContain('**REVISIT**');
          fs.writeFileSync(path.join(cwd, 'workspace/fixture'), 'kept across turns');
        }
        expect(cwd).toBe(workspace);
        expect(fs.readFileSync(path.join(cwd, 'workspace/fixture'), 'utf8')).toBe('kept across turns');
        seen.push(conversation);
        return 'Can you say more?';
      },
    });
    expect(runs.head[0]).toMatchObject({ ended: false, scores: { ending: { score: 1 } } });
    expect(seen[1].slice(1)).toEqual([{ role: 'tutor', text: 'Can you say more?' }, { role: 'student', text: 'idk' }]);
    expect(usage).toMatchObject({ calls: 7, agent: 7 });
    expect(fs.existsSync(workspace)).toBe(false);
  });

  it('allows writes inside the case and blocks direct and symlink writes outside it', async ({ skip }) => {
    if (!bwrapOk()) skip('Bubblewrap namespaces are unavailable');
    const cwd = fs.realpathSync(tmpRoot('ot-eval-skill-'));
    const outside = path.join(tmpRoot('ot-eval-outside-'), 'fixture');
    fs.writeFileSync(outside, 'original');
    fs.mkdirSync(path.join(cwd, 'skills'));
    fs.symlinkSync(outside, path.join(cwd, 'shortcut'));
    vi.stubEnv('UNRELATED_EVAL_SECRET', 'synthetic');
    const script = `
      const fs = require('node:fs');
      const assert = require('node:assert/strict');
      assert.equal(fs.existsSync(${JSON.stringify(outside)}), false, 'outside fixture is visible');
      assert.equal(fs.existsSync('shortcut'), false);
      assert.equal(process.env.UNRELATED_EVAL_SECRET, undefined);
      assert.throws(() => fs.writeFileSync('shortcut', 'changed'), { code: 'ENOENT' });
      assert.throws(() => fs.writeFileSync('skills/fixture', 'changed'), { code: 'EROFS' });
      fs.writeFileSync('fixture', fs.readFileSync(0, 'utf8'));
      console.log('isolated');
    `;
    const agent = createSkillAgent(JSON.stringify([process.execPath, '-e', script]));
    const conversation = [{ role: 'student', text: 'hello' }];
    await expect(agent({ cwd, conversation })).resolves.toBe('isolated\n');
    expect(JSON.parse(fs.readFileSync(path.join(cwd, 'fixture'), 'utf8'))).toEqual(conversation);
    expect(fs.readFileSync(outside, 'utf8')).toBe('original');
  });

  describe('the CLI login inside the sandbox (#297)', () => {
    // A stand-in named `claude`, so the agent treats it as the real CLI. `body` is its JavaScript.
    const fakeClaude = (body) => {
      const dir = fs.realpathSync(tmpRoot('ot-eval-fake-'));
      const file = path.join(dir, 'claude');
      fs.writeFileSync(file, `#!/usr/bin/env node\n${body}\n`, { mode: 0o755 });
      return JSON.stringify([file]);
    };
    const hostLogin = (contents) => {
      const dir = tmpRoot('ot-eval-host-');
      fs.writeFileSync(path.join(dir, '.credentials.json'), contents, { mode: 0o600 });
      vi.stubEnv('CLAUDE_CONFIG_DIR', dir);
    };
    const caseDir = () => {
      const dir = path.join(fs.realpathSync(tmpRoot('ot-eval-case-')), 'case');
      fs.mkdirSync(path.join(dir, 'skills'), { recursive: true });
      return dir;
    };
    const conversation = [{ role: 'student', text: 'hi' }];

    it('leaves files outside the case intact when a case config path is a symlink', async ({ skip }) => {
      if (!bwrapOk()) skip('Bubblewrap namespaces are unavailable');
      vi.stubEnv('ANTHROPIC_API_KEY', 'synthetic-key');
      const outside = tmpRoot('ot-eval-config-fixture-');
      const fixture = path.join(outside, '.credentials.json');
      fs.writeFileSync(fixture, '{}');
      const cwd = caseDir();
      fs.mkdirSync(path.join(cwd, '.agent'));
      fs.symlinkSync(outside, path.join(cwd, '.agent/.claude'));
      const agent = createSkillAgent(JSON.stringify([process.execPath, '-e', "console.log('finished')"]));
      await expect(agent({ cwd, conversation })).resolves.toBe('finished\n');
      expect(fs.existsSync(fixture)).toBe(true);
    });

    it('redacts the supplied key before judging and saving a successful tutor reply', async ({ skip }) => {
      if (!bwrapOk()) skip('Bubblewrap namespaces are unavailable');
      const key = 'synthetic_key_7';
      vi.stubEnv('ANTHROPIC_API_KEY', key);
      const adapter = recording();
      const out = tmpRoot('ot-eval-out-');
      const skillAgent = createSkillAgent(fakeClaude(`
        console.log('Tutor said ' + process.env.ANTHROPIC_API_KEY);
        // As lesson-loop.md asks: record the lesson taught, or the harness won't score it (#338).
        const fs = require('node:fs');
        const file = 'workspace/tutor/completions.json';
        const done = JSON.parse(fs.readFileSync(file, 'utf8'));
        done['game-theory'] = { ...done['game-theory'], 1: { date: '2026-01-01', engagement: 'brief' } };
        fs.writeFileSync(file, JSON.stringify(done));
        console.log('<lesson-complete />');
      `));
      const { runs } = await evaluate({ lessons: [entry('game-theory', 'first')], personas: ['minimal'], skillAgent, adapter, out });
      const [result] = runs.head;
      const report = fs.readFileSync(path.join(out, 'head', result.id + '.md'), 'utf8');
      expect(result.ended).toBe(true);
      expect(report.includes(key)).toBe(false);
      expect(result.transcript).toEqual([{ role: 'tutor', text: 'Tutor said [redacted]' }]);
      expect(JSON.stringify(adapter.calls)).toContain('Tutor said [redacted]');
      expect(JSON.stringify(adapter.calls).includes(key)).toBe(false);
    });

    it('does not score a skill lesson as one it did not teach (#338)', async ({ skip }) => {
      if (!bwrapOk()) skip('Bubblewrap namespaces are unavailable');
      const skillAgent = createSkillAgent(fakeClaude(`
        const fs = require('node:fs');
        const file = 'workspace/tutor/completions.json';
        const done = JSON.parse(fs.readFileSync(file, 'utf8'));
        done['game-theory'] = { 1: { date: '2026-01-01', engagement: 'brief' } }; // read the wrong key: lesson 1 again
        fs.writeFileSync(file, JSON.stringify(done));
        console.log('Let us begin.');
        console.log('<lesson-complete />');
      `));
      const mid = entry('game-theory', 'mid');
      const { runs } = await evaluate({ lessons: [mid], personas: ['minimal'], skillAgent, adapter: recording(), out: tmpRoot('ot-eval-out-') });
      expect(runs.head[0].error).toBe(`The skill tutor did not record game-theory lesson ${mid.lesson}`);
      expect(runs.head[0].scores).toBeUndefined();
    });

    it('keeps quoted JSON credentials out of failure reports', async ({ skip }) => {
      if (!bwrapOk()) skip('Bubblewrap namespaces are unavailable');
      vi.stubEnv('ANTHROPIC_API_KEY', 'synthetic-key');
      const agent = createSkillAgent(fakeClaude(`
        console.error('error ' + JSON.stringify({ password: 'sample word', accessToken: 'abc123' }));
        process.exit(1);
      `));
      const err = await agent({ cwd: caseDir(), conversation }).catch((e) => e);
      expect(err.message.startsWith('Skill CLI failed (1)')).toBe(true);
      expect(err.message.includes('sample word') || err.message.includes('abc123')).toBe(false);
    });

    it('copies the host login in for the case with mode 0600 and removes it after', async ({ skip }) => {
      if (!bwrapOk()) skip('Bubblewrap namespaces are unavailable');
      vi.stubEnv('ANTHROPIC_API_KEY', '');
      vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', '');
      hostLogin('{"oauth":{"accessToken":"short-sample","refreshToken":"sample\\"with-quote"}}');
      const cwd = caseDir();
      const agent = createSkillAgent(fakeClaude(`
        const fs = require('node:fs');
        const file = process.env.CLAUDE_CONFIG_DIR + '/.credentials.json';
        const fileContents = fs.readFileSync(file, 'utf8');
        const { accessToken, refreshToken } = JSON.parse(fileContents).oauth;
        console.log(fileContents, accessToken, refreshToken, JSON.stringify(refreshToken), (fs.statSync(file).mode & 0o777).toString(8));
      `));
      await expect(agent({ cwd, conversation })).resolves.toBe('[redacted] [redacted] [redacted] "[redacted]" 600\n');
      expect(fs.readdirSync(path.dirname(cwd))).toEqual(['case']);
    });

    for (const variable of ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']) {
      it(`passes ${variable} through and copies no login`, async ({ skip }) => {
        if (!bwrapOk()) skip('Bubblewrap namespaces are unavailable');
        vi.stubEnv(variable, 'test-key-0000');
        hostLogin('{"fake":"login"}');
        const cwd = caseDir();
        const agent = createSkillAgent(fakeClaude(`
          const fs = require('node:fs');
          console.log(process.env[${JSON.stringify(variable)}] + ' ' + fs.existsSync(process.env.CLAUDE_CONFIG_DIR + '/.credentials.json'));
        `));
        await expect(agent({ cwd, conversation })).resolves.toBe('[redacted] false\n');
      });
    }

    it('removes the copied login when the CLI fails and reports the known login error', async ({ skip }) => {
      if (!bwrapOk()) skip('Bubblewrap namespaces are unavailable');
      vi.stubEnv('ANTHROPIC_API_KEY', '');
      vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', '');
      hostLogin('{"fake":"login"}');
      const cwd = caseDir();
      const agent = createSkillAgent(fakeClaude(`
        console.error('\\nNot logged in sk-ant-oat01-abcdefghijklmnop token=abc123 Bearer eyJhbGciOi');
        console.error('second line');
        process.exit(1);
      `));
      const err = await agent({ cwd, conversation }).catch((e) => e);
      expect(err.message).toBe('Skill CLI failed (1): Not logged in · Please run /login');
      expect(fs.readdirSync(path.dirname(cwd))).toEqual(['case']);
    });

    it('falls back to stdout for the reason, where claude prints its login error', async ({ skip }) => {
      if (!bwrapOk()) skip('Bubblewrap namespaces are unavailable');
      vi.stubEnv('ANTHROPIC_API_KEY', 'unused-test-key');
      const agent = createSkillAgent(fakeClaude("console.log('Not logged in · Please run /login'); process.exit(1);"));
      await expect(agent({ cwd: caseDir(), conversation })).rejects.toThrow('Skill CLI failed (1): Not logged in · Please run /login');
    });
  });
});

describe('judging and reporting (#297)', () => {
  it('calls the tutor CLI invocations simulated only in stub mode', () => {
    const bound = costBound([entry('game-theory', 'first')], ['strong'], 1, 'skill');
    const arg = { runs: { head: [] }, usage: { calls: 0, input: 0, output: 0, agent: 3 }, bound };
    expect(buildReport({ ...arg, stub: true })).toContain(`${bound.agentCalls} (simulated in stub mode).`);
    const real = buildReport(arg);
    expect(real).toContain(`of at most ${bound.agentCalls}.`);
    expect(real).not.toContain('simulated');
  });

  const transcript = [{ role: 'tutor', text: 'What is a game?' }, { role: 'student', text: 'chess' }];
  const judged = (persona, text) => judgeLesson({ adapter: { generate: async () => ({ text }) }, teachingMethod: '', lesson: {}, persona, transcript, ended: true, resources: [] });
  const verdict = (dimensions, score = 4) => JSON.stringify(Object.fromEntries(dimensions.map((d) => [d, { score, reason: 'because' }])));
  const asked = ['diagnose', 'production', 'accuracy', 'charm', 'length', 'ending'];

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

  it('does not pair a day whose lesson a rebuild changed, and says so (#338)', () => {
    const run = (id, title, diagnose) => ({ id, lesson: id, title, persona: 'strong', ended: true, transcript: [], scores: { diagnose: { score: diagnose } } });
    const head = [run('chem-L7-mid', 'Curved arrows, checked', 2), run('poetry-L5-mid', 'Metre', 5)];
    const base = [run('chem-L7-mid', 'Alkene addition', 5), run('poetry-L5-mid', 'Metre', 4)];
    expect(summarize(head, base).diagnose).toEqual({ n: 1, head: 5, base: 4, diff: 1 });
    const report = buildReport({ runs: { head, base }, usage: { calls: 0, input: 0, output: 0 }, bound: { totalCalls: 0 } });
    expect(report).toContain('## Not compared');
    expect(report).toContain('- chem-L7-mid: base taught “Alkene addition”, head “Curved arrows, checked”');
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

  it('prints the skill agent and model bounds without starting either (#297)', () => {
    vi.stubEnv('OPENTUTOR_EVAL_SKILL_COMMAND', 'invalid JSON');
    const out = path.join(tmpRoot('ot-eval-cli-'), 'run');
    const result = cli('--tree', 'skill', '--dry-run', '--lessons', 'game-theory', '--personas', 'confused', '--out', out);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('14 tutor CLI invocations');
    expect(result.stdout).toContain('12 student (cheap), 2 judge (strong)');
    expect(fs.existsSync(out)).toBe(false);
  });

  it('starts a rebuilt course\'s skill case at its lesson, with its directive (#338)', () => {
    vi.stubEnv('OPENTUTOR_EVAL_SKILL_COMMAND', 'invalid JSON');
    const cases = ['organic-chemistry', 'traditional-joinery'].map((topic) => entry(topic, 'mid'));
    const out = path.join(tmpRoot('ot-eval-cli-'), 'run');
    const result = cli('--tree', 'skill', '--stub', '--lessons', cases.map(lessonId).join(','), '--personas', 'confused', '--out', out);
    expect(result.status, result.stderr + result.stdout).toBe(0);
    const { runs } = JSON.parse(fs.readFileSync(path.join(out, 'scores.json'), 'utf-8'));
    for (const [i, run] of runs.head.entries()) {
      expect(run.error).toBeUndefined(); // the stub recorded the case's own lesson, under <slug>@2
      expect(run).toMatchObject({ ended: true });
      expect(run.transcript[0].text).toContain(cases[i].priorConcept); // the REVISIT names revision 2
    }
  });

  it('scores isolated first, mid-course and BLOCK skill cases offline on both refs (#297)', () => {
    vi.stubEnv('OPENTUTOR_EVAL_SKILL_COMMAND', 'invalid JSON');
    const cases = [entry('game-theory', 'first'), entry('game-theory', 'mid'), SET.find((e) => e.state === 'block')];
    const out = path.join(tmpRoot('ot-eval-cli-'), 'run');
    const status = () => spawnSync('git', ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=all'], { cwd: ROOT, encoding: 'utf-8' }).stdout;
    const before = status();
    const result = cli('--tree', 'skill', '--stub', '--base', 'HEAD', '--lessons', cases.map(lessonId).join(','), '--personas', 'confused', '--out', out);
    expect(result.status, result.stderr + result.stdout).toBe(0);
    const saved = JSON.parse(fs.readFileSync(path.join(out, 'scores.json'), 'utf-8'));
    expect(saved.usage.agent).toBe(24);
    for (const name of ['head', 'base']) {
      expect(saved.runs[name]).toHaveLength(3);
      expect(fs.readdirSync(path.join(out, name))).toHaveLength(3);
      for (const [i, run] of saved.runs[name].entries()) {
        expect(run).toMatchObject({ ended: true, misconception: cases[i].misconception, scores: { diagnose: { score: 5 } } });
        expect(run.transcript.map((t) => t.role)).toEqual(['tutor', 'student', 'tutor', 'student', 'tutor', 'student', 'tutor']);
        if (cases[i].priorConcept) expect(run.transcript[0].text).toContain(cases[i].priorConcept);
      }
    }
    expect(status()).toBe(before);
  }, 60_000);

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

describe('the judge and simulated student on their own models (#542)', () => {
  it('sends each role only to its own adapter', async () => {
    const tutor = recording();
    const judge = recording();
    const student = recording();
    const { runs } = await runEval({
      trees: head, lessons: [entry('game-theory', 'first')], personas: ['minimal'],
      adapter: tutor, judge, student, out: tmpRoot('ot-eval-out-'),
    });
    expect(runs.head[0].error).toBeUndefined();
    const isJudge = (c) => c.system.includes('## Lesson judge');
    const isStudent = (c) => c.options?.outputMode === 'student';
    expect(judge.calls.length).toBe(1);
    expect(judge.calls.every(isJudge)).toBe(true);
    expect(student.calls.length).toBeGreaterThan(0);
    expect(student.calls.every(isStudent)).toBe(true);
    expect(tutor.calls.some((c) => isJudge(c) || isStudent(c))).toBe(false);
    expect(tutor.calls.length).toBeGreaterThan(0);
  });

  it('parses <backend>:<model>, keeping later colons in the model id', async () => {
    const { parseModelSpec, modelLabel } = await import('../scripts/eval-lessons/models.js');
    expect(parseModelSpec(undefined, 'judge')).toBeNull();
    expect(parseModelSpec('openrouter:deepseek/deepseek-v4.1-flash-1017:batch', 'judge'))
      .toEqual({ backend: 'openrouter', model: 'deepseek/deepseek-v4.1-flash-1017:batch' });
    expect(parseModelSpec('cli-claude', 'judge')).toEqual({ backend: 'cli-claude', model: '' });
    expect(() => parseModelSpec('openrouter:', 'judge')).toThrow(/--judge must be/);
    expect(() => parseModelSpec('Bad Backend:x', 'student')).toThrow(/--student must be/);
    expect(modelLabel({ name: 'openrouter', strongModel: 's', cheapModel: 'c' }, 'strong')).toBe('openrouter s');
    expect(modelLabel({ name: 'claude-cli', models: { cheap: 'sonnet' } }, 'cheap')).toBe('claude-cli sonnet');
    // Codex on #550: a tiered tutor labels each tier by its own backend, so a judge on the tutor's
    // strong model is caught.
    const { TieredAdapter } = await import('../lib/adapters/tiered.js');
    const tutor = new TieredAdapter({
      strong: { name: 'openrouter', strongModel: 'anthropic/claude-sonnet-5', cheapModel: 'anthropic/claude-sonnet-5' },
      cheap: { name: 'openrouter', strongModel: 'deepseek/deepseek-v4.1-flash-1017', cheapModel: 'deepseek/deepseek-v4.1-flash-1017' },
    });
    const judge = { name: 'openrouter', strongModel: 'anthropic/claude-sonnet-5', cheapModel: 'anthropic/claude-sonnet-5' };
    expect(modelLabel(tutor, 'strong')).toBe(modelLabel(judge, 'strong'));
    expect(modelLabel(tutor, 'cheap')).toBe('openrouter deepseek/deepseek-v4.1-flash-1017');
  });
});
