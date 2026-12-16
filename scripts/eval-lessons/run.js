// Runs each lesson of the set against each simulated student through a tree's real lessonTurn (#297).
// "Tree" is a checkout of the code under test: this one, or the base branch unpacked beside it.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { studentPrompt } from './personas.js';
import { judgeLesson } from './judge.js';
import { transcriptMarkdown } from './report.js';
import { MAX_AGENT_TURNS, teachSkill } from './skill.js';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
// The longest lesson any surface runs today (the bot's deep mode); the web runs four steps.
export const MAX_TURNS = 6;
// #498: A missing structured clue can cost one additional model call on an answer.
const MAX_TUTOR_CALLS = MAX_TURNS * 2;
// What the API adapters allow when a caller names no limit (planner: strong, tutor: cheap).
const OUTPUT_TOKENS = { planner: 4096, tutor: 1024, student: 200, judge: 1500 };

export const lessonId = (e) => `${e.topic}-L${e.lesson}-${e.state}`;
export const readLessonSet = () => JSON.parse(fs.readFileSync(new URL('./lesson-set.json', import.meta.url), 'utf-8'));

/** The most a run can ask of the models. The harness fails a case rather than pass it. */
export function costBound(lessons, personas, trees = 1, mode = 'web') {
  const cases = lessons.length * personas.length * trees;
  const perPersonaPlans = lessons.filter((e) => e.state !== 'block').length; // a BLOCK review plans nothing
  const planner = perPersonaPlans * personas.length * trees;
  const hints = personas.includes('confused-novice') ? lessons.length * trees : 0;
  const calls = { planner, tutor: cases * MAX_TUTOR_CALLS + hints, student: cases * MAX_TURNS, judge: cases };
  if (mode === 'skill') {
    calls.planner = 0;
    calls.tutor = 0;
  }
  const outputTokens = Object.entries(calls).reduce((sum, [role, n]) => sum + n * OUTPUT_TOKENS[role], 0);
  const agent = mode === 'skill' ? { agentCalls: cases * (MAX_TURNS + 1), maxAgentTurns: MAX_AGENT_TURNS } : {};
  return { lessons: lessons.length, personas: personas.length, trees, maxTurns: MAX_TURNS, cases, calls, totalCalls: Object.values(calls).reduce((a, b) => a + b, 0), outputTokens, ...agent };
}

export function formatBound(b) {
  const { planner, tutor, student, judge } = b.calls;
  return [
    `Cost bound: ${b.lessons} lessons × ${b.personas} personas × at most ${b.maxTurns} turns × ${b.trees} tree(s) = ${b.cases} lesson runs`,
    ...(b.agentCalls === undefined ? [
      `  at most ${b.totalCalls} model calls: ${planner} planner (strong), ${tutor} tutor (cheap), ${student} student (cheap), ${judge} judge (strong)`,
    ] : [
      `  at most ${b.agentCalls} tutor CLI invocations (up to ${b.maxAgentTurns} agent turns each with the default CLI)`,
      `  at most ${b.totalCalls} separate model calls: ${student} student (cheap), ${judge} judge (strong)`,
    ]),
    `  at most ${b.outputTokens} output tokens${b.agentCalls === undefined ? '' : ' for the student and judge'} on a backend that applies token limits; input tokens are reported after the run`,
  ].join('\n');
}

/** The base branch's code and content, unpacked into a temporary directory. The repo is only read. */
export function checkoutTree(ref, scratch, mode = 'web') {
  const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const sha = git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`);
  const dir = fs.mkdtempSync(path.join(scratch, 'base-'));
  const archive = `${dir}.tar`;
  // public/lessons holds scripts the lesson route shares with the browser (#363); older refs lack it.
  const exists = (item) => { try { git('cat-file', '-e', `${sha}:${item}`); return true; } catch { return false; } };
  const items = (mode === 'skill' ? ['skills', 'workspace/templates']
    : ['package.json', 'api', 'lib', 'skills/tutor', 'workspace/templates', 'public/lessons', 'public/markdown-links.js']).filter(exists);
  git('archive', '--format=tar', `--output=${archive}`, sha, '--', ...items);
  execFileSync('tar', ['-xf', archive, '-C', dir]);
  fs.rmSync(archive);
  if (mode === 'web') fs.symlinkSync(fs.realpathSync(path.join(ROOT, 'node_modules')), path.join(dir, 'node_modules'), 'dir');
  return { dir, ref, sha };
}

async function loadTree(dir) {
  const load = (file) => import(pathToFileURL(path.join(dir, file)).href);
  // Older base refs still define the lesson turn in the Vercel route (#521).
  const coreTurn = 'lib/core/lesson-turn.js';
  const turnFile = fs.existsSync(path.join(dir, coreTurn)) ? coreTurn : 'api/lesson.js';
  const [{ lessonTurn }, { TutorStore }, { openDatabase }] = await Promise.all([
    load(turnFile), load('lib/core/store.js'), load('lib/core/db.js'),
  ]);
  const references = path.join(dir, 'skills', 'tutor', 'references');
  const skills = new Map(fs.readdirSync(references).filter((f) => f.endsWith('.md'))
    .map((f) => [f.slice(0, -3), fs.readFileSync(path.join(references, f), 'utf-8')]));
  return { dir, lessonTurn, TutorStore, openDatabase, skills };
}

/** A fresh store holding a student at the lesson's starting point. Content is read from the tree. */
async function seedStudent(tree, entry, dir) {
  const db = tree.openDatabase(path.join(dir, 'opentutor.db'));
  const store = new tree.TutorStore(dir, { db });
  store.paths.domains = path.join(tree.dir, 'skills', 'tutor', 'domains');
  store.writeUser('# Student\n\n- Name: Sam\n- Level: adult learner\n');
  const curriculum = await store.readCurriculum(entry.topic);
  if (!curriculum) throw new Error(`No curriculum for ${entry.topic}`);
  for (const lesson of curriculum.lessons) {
    const day = lesson.day || lesson.lesson;
    if (day < entry.lesson) await store.markLessonComplete(entry.topic, day, 'correct');
  }
  const next = await store.getNextLesson(entry.topic);
  if ((next?.day || next?.lesson) !== entry.lesson) throw new Error(`${entry.topic} has no lesson ${entry.lesson} to start at`);
  if (entry.state !== 'first') {
    // REVISIT makes a mid-course lesson open on a retrieval check; BLOCK makes it a review.
    const directive = entry.state === 'block' ? '**BLOCK** [critical]' : '**REVISIT** [high]';
    // #336: directives count one revision's lessons; unnamed, they belong to revision "1" and a
    // rebuilt course works them out again, losing the one set up here.
    const revision = curriculum.revision == null ? '1' : String(curriculum.revision);
    const header = revision === '1' ? '' : `Revision: ${revision}\n`;
    await store.writeDomainFile(entry.topic, 'practice-feedback.md', `# Practice Feedback\n${header}\n## Directives\n- ${directive}: ${entry.priorConcept} — set up by the lesson eval\n`);
  }
  return { store, db };
}

// Holds a case to the printed bound, and adds up what the backend says it used.
function metered(adapter, limit, usage) {
  let calls = 0;
  return {
    async generate(...args) {
      if (++calls > limit) throw new Error(`Call bound reached: more than ${limit} model calls`);
      usage.calls++;
      const response = await adapter.generate(...args);
      usage.input += response.usage?.input_tokens || 0;
      usage.output += response.usage?.output_tokens || 0;
      return response;
    },
  };
}

async function studentReply(student, persona, result) {
  const system = studentPrompt(persona, { title: result.title, misconception: result.misconception });
  const seen = result.transcript.map((t) => ({
    role: t.role === 'tutor' ? 'user' : 'assistant',
    content: `${t.hint ? 'Hint: ' : ''}${t.text}${t.options ? `\n[Buttons: ${t.options.join(' | ')}]` : ''}`,
  }));
  const said = (await student.generate(system, seen, { model: 'cheap', outputMode: 'student', maxTokens: OUTPUT_TOKENS.student })).text.trim().slice(0, 4_000);
  if (!said) throw new Error('The simulated student said nothing');
  return said;
}

async function teachWeb({ tree, entry, persona, adapter, usage, dir, result, reply }) {
  const { store, db } = await seedStudent(tree, entry, dir);
  try {
    const tutor = metered(adapter, MAX_TUTOR_CALLS + (entry.state === 'block' ? 0 : 1) + Number(persona === 'confused-novice'), usage);
    const ctx = { state: store, skills: tree.skills, getAdapter: () => tutor };
    const turn = async (input) => {
      const { status, body } = await tree.lessonTurn(ctx, { topicSlug: entry.topic, ...input });
      if (status !== 200) throw new Error(`lessonTurn answered ${status}: ${body?.error}`);
      if (body.warning) result.warnings.push(body.warning);
      if (body.reply) result.transcript.push({ role: 'tutor', text: body.reply, ...(body.options && { options: body.options }) });
      if (body.hint) result.transcript.push({ role: 'tutor', text: body.hint, hint: true, ...(body.options && { options: body.options }) });
      return body;
    };

    let body = await turn({});
    if (!body.reply || Boolean(body.lesson?.review) !== (entry.state === 'block')) throw new Error(`The lesson did not start as a "${entry.state}" lesson`);
    result.title = body.lesson.title;
    result.concepts = body.lesson.concepts;
    const saved = await store.readKV(`web_lesson:${entry.topic}`);
    const record = typeof saved === 'string' ? JSON.parse(saved) : saved;
    result.resources = record?.resources || [];
    // The confused student holds a misconception the plan expects; a review's plan names none.
    const planned = record?.plan?.commonMisconceptions?.[0]?.theyProbablyThink;
    const fromPlan = typeof planned === 'string' && planned.trim();
    result.misconception = fromPlan ? planned.trim() : entry.misconception;
    result.misconceptionSource = fromPlan ? 'plan' : 'lesson set';

    for (let turns = 0; turns < MAX_TURNS && !body.done; turns++) {
      const question = { lessonId: body.lessonId, step: body.step, revision: body.revision };
      // #465: Let the novice ask for a hint on the question shown after their first answer.
      if (turns === 1 && persona === 'confused-novice') await turn({ ...question, hint: true });
      const said = await reply();
      result.transcript.push({ role: 'student', text: said });
      body = await turn({ ...question, answer: said });
    }
    result.ended = Boolean(body.done);
  } finally {
    db.close();
  }
}

async function runCase({ tree, entry, persona, adapter, judge = adapter, studentModel = adapter, usage, scratch, teachingMethod, skillAgent }) {
  const result = { id: `${lessonId(entry)}--${persona}`, lesson: lessonId(entry), persona, type: entry.type, state: entry.state, subject: entry.subject, ended: false, transcript: [], warnings: [] };
  let dir;
  try {
    dir = fs.mkdtempSync(path.join(scratch, 'case-'));
    // #542: the simulated student and the judge can run on models of their own.
    const student = metered(studentModel, MAX_TURNS, usage);
    const reply = () => studentReply(student, persona, result);
    if (skillAgent) {
      const agent = (input) => {
        usage.agent++;
        return skillAgent(input);
      };
      await teachSkill({ tree, entry, dir, result, agent, reply, maxTurns: MAX_TURNS });
    } else {
      await teachWeb({ tree, entry, persona, adapter, usage, dir, result, reply });
    }
    const { scores, measured } = await judgeLesson({
      adapter: metered(judge, 1, usage),
      teachingMethod,
      lesson: { title: result.title, concepts: result.concepts, type: entry.type, start: entry.state },
      persona,
      misconception: result.misconception,
      transcript: result.transcript,
      ended: result.ended,
      resources: result.resources,
    });
    Object.assign(result, { scores, measured });
  } catch (err) {
    result.error = err.message; // one broken case must not lose the rest of a paid run
  } finally {
    if (skillAgent && dir) fs.rmSync(dir, { recursive: true, force: true });
  }
  return result;
}

/**
 * `trees`: [{ name: 'head'|'base', dir }]. Writes <out>/<tree>/<case>.md as each case finishes,
 * and returns { runs: { head: [case], base?: [case] }, usage }.
 */
export async function runEval({ trees, lessons, personas, adapter, judge = adapter, student = adapter, out, concurrency = 4, onCase = () => {}, skillAgent }) {
  const teachingMethod = fs.readFileSync(path.join(ROOT, 'skills', 'tutor', 'references', 'teaching-method.md'), 'utf-8');
  // Reports can be requested inside the checkout, so omit only their generated tree directories.
  const reportPaths = trees.map(({ name }) => path.relative(ROOT, path.resolve(out, name)))
    .filter((dir) => !dir.startsWith('../') && dir !== '..' && dir !== '');
  const status = () => execFileSync('git', ['--no-optional-locks', 'status', '--porcelain=v1', '--untracked-files=all', '--', '.',
    ...reportPaths.map((dir) => `:(exclude,literal)${dir}`)], { cwd: ROOT, encoding: 'utf8' });
  const before = skillAgent ? status() : null;
  const scratch = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ot-eval-'));
  // The store puts its workspace under OPENTUTOR_DATA_DIR when set: a real student's data (#297).
  const dataDir = process.env.OPENTUTOR_DATA_DIR;
  if (!skillAgent) delete process.env.OPENTUTOR_DATA_DIR;
  try {
    const usage = { calls: 0, input: 0, output: 0, ...(skillAgent && { agent: 0 }) };
    const runs = {};
    const queue = [];
    for (const { name, dir } of trees) {
      const tree = skillAgent ? { dir } : await loadTree(dir);
      runs[name] = [];
      fs.mkdirSync(path.join(out, name), { recursive: true });
      lessons.forEach((entry) => personas.forEach((persona) => queue.push({ name, tree, entry, persona, at: queue.length })));
    }
    let next = 0;
    const worker = async () => {
      while (next < queue.length) {
        const { name, tree, entry, persona, at } = queue[next++];
        const result = await runCase({ tree, entry, persona, adapter, judge, studentModel: student, usage, scratch, teachingMethod, skillAgent });
        fs.writeFileSync(path.join(out, name, `${result.id}.md`), transcriptMarkdown(result));
        runs[name][at % (lessons.length * personas.length)] = result;
        onCase(name, result);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
    return { runs, usage };
  } finally {
    if (!skillAgent && dataDir !== undefined) process.env.OPENTUTOR_DATA_DIR = dataDir;
    fs.rmSync(scratch, { recursive: true, force: true });
    if (skillAgent && status() !== before) throw new Error('The repository git status changed during the skill eval');
  }
}
