#!/usr/bin/env node
/**
 * Scripted learning trajectories with no model calls.
 * Usage: node tests/simulations/run.js [student-name] [--lessons N]
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { STUDENTS, STUDENT_LIST } from './students.js';
import { ROOT, withStudentStore } from './store.js';
import { lessonTurn } from '../../lib/core/lesson-turn.js';
import { getSkills } from '../../api/_lib/init.js';
import { buildStudentModel } from '../../lib/core/student-model.js';
import { selectMode } from '../../lib/core/lesson-mode.js';
import { parseDirectives, parseRetested } from '../../lib/core/deliberate-practice.js';

function snapshot(dir = '', files = new Map()) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    // Include ignored runtime files, which git status would miss (#296).
    if (!dir && (entry.name === '.git' || entry.name === 'node_modules')) continue;
    const relative = path.join(dir, entry.name);
    const file = path.join(ROOT, relative);
    const { mode, ctimeNs } = fs.lstatSync(file, { bigint: true });
    if (entry.isDirectory()) {
      files.set(relative, String(mode));
      snapshot(relative, files);
    } else if (entry.isSymbolicLink()) {
      files.set(relative, `${mode}:${fs.readlinkSync(file)}`);
    } else if (entry.isFile()) {
      // ctime also catches an identical rewrite of a shipped file (#296).
      files.set(relative, `${mode}:${ctimeNs}:${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`);
    }
  }
  return files;
}

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const plan = JSON.stringify({
  goal: 'Explain the key idea', diagnostic: 'What do you think the key idea is?',
  followUp: 'What example comes to mind?', application: 'How would you use it?',
});

async function runStudent(name, lessonCount) {
  const student = STUDENTS[name];
  const { slug } = student;
  const random = seededRandom(296);
  await withStudentStore(student, async (state, reopen) => {
    const curriculum = state.readCurriculum(slug);
    assert.ok(curriculum?.lessons?.length, `No lessons in curriculum for ${slug}`);
    assert.equal(state.getTopicProgress(slug).completed, 0);
    const targetCount = Math.min(lessonCount, curriculum.lessons.length);
    const grades = [];
    let score;
    let retry;
    let calls = 0;

    const replies = {
      'lesson-start': () => plan,
      'lesson-continue': () => `<assessment>${JSON.stringify({ score: retry ? 0.7 : score })}</assessment>\nThink of a concrete example.`,
      'learner-context': () => '{"statements":[]}',
    };
    const getAdapter = (use) => {
      assert.ok(Object.hasOwn(replies, use), `Unexpected model request: ${use}`);
      return { generate: async () => {
        calls++;
        return { text: replies[use]() };
      } };
    };
    const turn = async (input) => {
      const { status, body } = await lessonTurn({ state, getAdapter, skills: getSkills() }, { topicSlug: slug, ...input });
      assert.equal(status, 200, body.error);
      assert.equal(body.warning, undefined);
      assert.doesNotMatch(body.reply || '', /<assessment>/i);
      return body;
    };

    const savedLesson = () => JSON.parse(state.readKV(`web_lesson:${slug}`));

    async function finish(current, answer) {
      for (let step = 0; !current.done; step++) {
        assert.ok(step < 20, `${name}: lesson did not finish`);
        const active = savedLesson();
        retry = !!active.retry;
        const said = retry ? 'With the clue, I can give a specific example.' : answer(active.steps[active.step]);
        current = await turn({
          answer: said, lessonId: current.lessonId, step: current.step, revision: current.revision,
        });
        if (step === 0 && !current.done) {
          const count = calls;
          state = reopen();
          const resumed = await turn();
          assert.equal(resumed.resumed, true);
          assert.equal(resumed.reply, current.reply);
          assert.equal(resumed.step, current.step);
          assert.equal(resumed.lessonId, current.lessonId);
          assert.equal(resumed.revision, current.revision);
          assert.equal(calls, count, 'Resume must not call the model');
          current = resumed;
        }
      }
      assert.equal(current.skipped, undefined, 'The student must submit at least one graded answer');
    }

    console.log(`\nSIMULATING: ${student.name} — ${slug} (${targetCount} lessons)`);
    // Force a BLOCK in a short run so the review assertions do not depend on a chance trajectory (#296).
    const concept = curriculum.lessons[0].concepts[0];
    state.writeDomainFile(slug, 'practice-feedback.md', `- **BLOCK** [critical]: ${concept} — Retest before advancing`);
    const before = calls;
    const review = await turn();
    assert.equal(review.lesson.review, true);
    assert.deepEqual(review.lesson.concepts, [concept]);
    assert.equal(calls, before, 'A BLOCK review must not call the planner');
    score = 0.95;
    await finish(review, () => 'I think this concept explains the outcome because it links the two ideas.');
    assert.match(state.readDomainFile(slug, 'learning.md'), /\*\*Engagement:\*\* high/);
    assert.equal(parseRetested(state.readDomainFile(slug, 'practice-feedback.md'))[concept]?.passed, true);
    assert.equal(state.getTopicProgress(slug).completed, 0, 'Review must not advance course progress');
    assert.ok(!parseDirectives(state.readDomainFile(slug, 'practice-feedback.md'))
      .some(({ type, target }) => type === 'BLOCK' && target === concept));
    console.log('  Passed BLOCK retest persisted without advancing the course.');

    for (let index = 0; index < targetCount; index++) {
      const expected = state.getNextLesson(slug);
      let start = await turn();
      // A later lesson can open its own BLOCK. Retest it before spending a curriculum slot.
      for (let reviews = 0; start.lesson.review; reviews++) {
        assert.ok(reviews < 2, 'A BLOCK must allow advancement after two attempts');
        score = 0.95;
        await finish(start, () => 'I would use the concept because it explains this example.');
        assert.equal(state.getTopicProgress(slug).completed, index);
        start = await turn();
      }
      assert.equal(start.lesson.day, expected.day || expected.lesson);
      assert.equal(start.lesson.title, expected.title);
      assert.ok(!start.lesson.review);
      const active = savedLesson();
      if (!index) assert.equal(active.mode, 'standard', 'A fresh student should start in standard mode');
      const accurate = random() < student.behavior.accuracy;
      score = accurate ? 0.95 : 0;
      await finish(start, (step) => {
        const answer = student.generateAnswer(step, random);
        // Keep command inputs separate from the seeded grade trajectory (#296).
        return /^(skip|go deeper|idk|i'm not sure)/i.test(answer) ? 'This one is difficult. Could we use an example?' : answer;
      });
      grades.push(accurate);
      assert.equal(state.getTopicProgress(slug).completed, grades.length);
      const current = state.readCurriculum(slug);
      const finished = current.lessons[index];
      assert.equal(finished.engagement, accurate ? 'correct' : 'incorrect');
      const learning = state.readDomainFile(slug, 'learning.md');
      const model = buildStudentModel(learning, current, null);
      const recent = grades.slice(-5);
      assert.equal(model.exerciseCount, recent.length);
      assert.equal(model.recentAccuracy, recent.filter(Boolean).length / recent.length,
        `${name}, day ${start.lesson.day}: recent accuracy reflects the last five grades`);
      assert.ok(parseDirectives(state.readDomainFile(slug, 'practice-feedback.md')).some(({ type }) => type === 'GOAL'));
      console.log(`  Day ${start.lesson.day} | ${active.mode} | ${finished.engagement} | accuracy ${model.recentAccuracy}`);
    }
    console.log(`  Completed ${grades.length} lessons, ${grades.filter(Boolean).length} correct`);
  });
}

const { values, positionals } = parseArgs({
  options: { lessons: { type: 'string', default: '10' } },
  allowPositionals: true,
});
assert.ok(positionals.length <= 1 && positionals.every((name) => STUDENT_LIST.includes(name)),
  `Choose one student from: ${STUDENT_LIST.join(', ')}`);
const lessonCount = Number(values.lessons);
assert.ok(Number.isSafeInteger(lessonCount) && lessonCount > 0, '--lessons must be a positive integer');

const gitStatus = () => execFileSync('git', ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: ROOT });
const beforeStatus = gitStatus();
const before = snapshot();
try {
  // These mode boundaries may not occur in a short seeded run (#296).
  const improving = { recentAccuracy: 0.9, trend: 'improving', engagement: 'high' };
  assert.equal(selectMode(improving, {}), 'quick');
  assert.equal(selectMode({ ...improving, engagement: 'low' }, {}), 'standard');
  assert.equal(selectMode({ ...improving, recentAccuracy: 0.2 }, {}), 'deep');
  assert.equal(selectMode({ ...improving, trend: 'declining' }, {}), 'deep');
  for (const name of positionals.length ? positionals : STUDENT_LIST) await runStudent(name, lessonCount);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  const afterStatus = gitStatus();
  const after = snapshot();
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter((file) => before.get(file) !== after.get(file));
  assert.ok(!changed.length, `Repository files changed during simulation:\n${changed.join('\n')}`);
  assert.ok(beforeStatus.equals(afterStatus), 'Git status changed during simulation');
}
