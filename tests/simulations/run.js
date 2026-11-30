#!/usr/bin/env node
/**
 * Scripted learning trajectories with no model calls.
 * Usage: node tests/simulations/run.js [student-name] [--lessons N]
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { STUDENTS, STUDENT_LIST } from './students.js';
import { TutorState } from '../../lib/core/state.js';
import { buildStudentModel } from '../../lib/core/student-model.js';
import { MODE_STEPS, selectMode, assessEngagement } from '../../lib/core/lesson-mode.js';
import { evaluatePractice, formatPracticeFeedback, parseDirectives, applyDirectives, reviewLesson, parseRetested, withRetest } from '../../lib/core/deliberate-practice.js';

const ROOT = fs.realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
const DOMAINS = path.join('skills', 'tutor', 'domains');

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

function assertLessonRules() {
  // Short runs still exercise modes and engagement signals that a trajectory may never reach (#296).
  const ready = { recentAccuracy: 0.9, trend: 'improving', engagement: 'high' };
  assert.equal(selectMode(ready, {}), 'quick', 'Accurate, improving and engaged students get quick lessons');
  assert.equal(selectMode({ ...ready, engagement: 'low' }, {}), 'standard', 'Low engagement keeps the standard lesson');
  const improving = buildStudentModel('✗ ✗ ✓ ✓\n', null, '');
  const declining = buildStudentModel('✓ ✓ ✗ ✗\n', null, '');
  assert.equal(improving.trend, 'improving', 'Recent correct grades improve the student trend');
  assert.equal(declining.trend, 'declining', 'Recent incorrect grades reduce the student trend');
  assert.equal(selectMode(declining, {}), 'deep', 'Declining accuracy gets a deep lesson');
  assert.equal(selectMode({ ...ready, recentAccuracy: 0.2 }, {}), 'deep', 'Low accuracy gets a deep lesson');
  assert.equal(assessEngagement([{ role: 'user', content: 'Can you give an example?' }]), 'high', 'A question signals high engagement');
  assert.equal(assessEngagement([{ role: 'user', content: 'skip' }]), 'minimal', 'A skip signals minimal engagement');
}

function runStudent(name, lessonCount, tempDir) {
  const student = STUDENTS[name];
  const { slug, profile } = student;
  const random = seededRandom(296);
  const storeRoot = fs.mkdtempSync(path.join(tempDir, 'opentutor-sim-'));
  try {
    // Copy just the input curriculum so even a store migration stays in scratch space (#296).
    const curriculumPath = path.join(DOMAINS, slug, 'curriculum.json');
    const target = path.join(storeRoot, curriculumPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try {
      fs.copyFileSync(path.join(ROOT, curriculumPath), target);
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error(`No curriculum for ${slug}`, { cause: error });
      throw error;
    }

    let state = new TutorState(storeRoot);
    state.writeUser(profile);
    let curriculum = state.readCurriculum(slug);
    assert.ok(curriculum?.lessons?.length, `No lessons in curriculum for ${slug}`);
    assert.equal(state.getTopicProgress(slug).completed, 0, `${name} must start without completions`);

    const targetCount = Math.min(lessonCount, curriculum.lessons.length);
    const grades = [];
    let feedback = '';
    console.log(`\nSIMULATING: ${student.name} — ${slug} (${targetCount} lessons)`);

    while (grades.length < targetCount) {
      const lesson = state.getNextLesson(slug);
      assert.ok(lesson, `${name} ran out of pending lessons`);
      const day = lesson.day || lesson.lesson;
      const label = `${name}, day ${day}`;
      const learning = state.readDomainFile(slug, 'learning.md') || '';
      const model = buildStudentModel(learning, curriculum, state.readUser(), parseRetested(feedback));
      const recent = grades.slice(-5);
      assert.equal(model.exerciseCount, recent.length, `${label}: exercise history survives between lessons`);
      assert.equal(model.recentAccuracy, recent.length ? recent.filter(Boolean).length / recent.length : 0.5,
        `${label}: recent accuracy reflects the last five grades`);
      if (!grades.length) assert.equal(selectMode(model, {}), 'standard', `${label}: a new student starts in standard mode`);

      const constraints = applyDirectives(parseDirectives(feedback));
      if (constraints.blocked) {
        const concept = constraints.blockedConcept;
        const review = reviewLesson(concept);
        assert.ok(review.plan.diagnostic.includes(concept), `${label}: review must target the blocked concept`);
        simulateTurns(review.steps, student, random);
        // The bot counts a completed review as a retest without advancing the curriculum (#296).
        const retested = withRetest(parseRetested(feedback), { concept, passed: true }, curriculum);
        writeFeedback(retested);
        assert.equal(parseRetested(feedback)[concept]?.passed, true, `${label}: review retest must persist`);
        assert.equal(state.getTopicProgress(slug).completed, grades.length, `${label}: review must not count as a lesson`);
        assert.notEqual(applyDirectives(parseDirectives(feedback)).blockedConcept, concept,
          `${label}: a passed review must release its BLOCK`);
        console.log(`  Review for day ${day} | ${concept}`);
        continue;
      }

      const mode = selectMode(model, constraints);
      const steps = MODE_STEPS[mode];
      const started = { day, mode, steps, history: simulateTurns(steps.slice(0, 1), student, random) };
      state.writeKV('active_lesson', started);
      state = new TutorState(storeRoot);
      const resumed = state.readKV('active_lesson');
      assert.deepEqual(resumed, started, `${label}: reopening the store must preserve the current turn`);
      const history = resumed.history.concat(simulateTurns(resumed.steps.slice(1), student, random));
      const engagement = assessEngagement(history);
      const accurate = random() < student.behavior.accuracy;
      const grade = accurate ? 'correct' : 'incorrect';

      state.markLessonComplete(slug, day, grade);
      state.deleteKV('active_lesson');
      curriculum = state.readCurriculum(slug);
      grades.push(accurate);
      assert.equal(state.getTopicProgress(slug).completed, grades.length, `${label}: completion must persist once`);
      assert.equal(curriculum.lessons.find((item) => (item.day || item.lesson) === day)?.engagement, grade,
        `${label}: completion must preserve the grade`);

      // Retain the recent history in the form the student model reads (#296).
      state.writeDomainFile(slug, 'learning.md', [
        `# Learning Log: ${curriculum.topic}`,
        `- **Last lesson:** Day ${day} — ${lesson.title}`,
        `- **Last 5:** ${grades.slice(-5).map((correct) => correct ? '✓' : '✗').join(' ')}`,
        `- **Engagement:** ${engagement}`,
      ].join('\n'));
      writeFeedback(parseRetested(feedback));
      const next = applyDirectives(parseDirectives(feedback));
      assert.ok(next.requireGoal, `${label}: feedback must require a goal for the next lesson`);
      console.log(`  Day ${String(day).padStart(2)} | ${mode.padEnd(8)} | ${accurate ? '✓' : '✗'} | ` +
        `${engagement.padEnd(8)} | acc=${Math.round(model.recentAccuracy * 100)}% | diff=${model.difficulty.level}`);
    }
    console.log(`  Completed ${grades.length} lessons, ${grades.filter(Boolean).length} correct`);

    function writeFeedback(retested) {
      const learning = state.readDomainFile(slug, 'learning.md') || '';
      const evaluation = evaluatePractice(learning, curriculum, state.readUser(), retested);
      state.writeDomainFile(slug, 'practice-feedback.md', formatPracticeFeedback(evaluation, curriculum.topic));
      feedback = state.readDomainFile(slug, 'practice-feedback.md');
    }
  } finally {
    fs.rmSync(storeRoot, { recursive: true, force: true });
  }
}

function simulateTurns(steps, student, random) {
  return steps.map((step) => ({ role: 'user', content: student.generateAnswer(step, random) }));
}

const { values, positionals } = parseArgs({
  options: { lessons: { type: 'string', default: '10' } },
  allowPositionals: true,
});
assert.ok(positionals.length <= 1 && positionals.every((name) => STUDENT_LIST.includes(name)),
  `Choose one student from: ${STUDENT_LIST.join(', ')}`);
const lessonCount = Number(values.lessons);
assert.ok(Number.isSafeInteger(lessonCount) && lessonCount > 0, '--lessons must be a positive integer');

const tempDir = fs.realpathSync(os.tmpdir());
assert.ok(tempDir !== ROOT &&
  !tempDir.startsWith(ROOT + path.sep), 'The temporary directory must be outside the checkout');
const before = snapshot();
try {
  assertLessonRules();
  for (const name of positionals.length ? positionals : STUDENT_LIST) runStudent(name, lessonCount, tempDir);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  const after = snapshot();
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter((file) => before.get(file) !== after.get(file));
  assert.ok(!changed.length, `Repository files changed during simulation:\n${changed.join('\n')}`);
}
