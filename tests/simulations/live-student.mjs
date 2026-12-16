#!/usr/bin/env node
/**
 * One real-model lesson with a synthetic student, for manual quality review (#296).
 * Usage: STUDENT_PERSONAS_OPENROUTER_API_KEY=... node tests/simulations/live-student.mjs --student=yuki [--lessons=2]
 */

import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { STUDENTS, STUDENT_LIST } from './students.js';
import { withStudentStore } from './store.js';
import { createAdapter } from '../../lib/adapters/index.js';
import { openRouterModels } from '../../lib/adapters/openrouter-models.js';
import { lessonTurn } from '../../lib/core/lesson-turn.js';
import { getSkills } from '../../api/_lib/init.js';

const MAX_CALLS = 24;
// #538: the same tiers the tutor runs on, each in its own role.
const tutorModels = openRouterModels();
const studentModel = 'anthropic/claude-haiku-4.5';

export async function runLiveStudent(student, tutor, studentLLM, { log = console.log, lessons = 1 } = {}) {
  let calls = 0;
  let budgetError;
  function bounded(adapter, outputLimit) {
    return { generate(system, messages, options = {}) {
      // Bound input as well as output because retries resend the history (#296).
      if (calls >= MAX_CALLS || Buffer.byteLength(JSON.stringify([system, messages])) > 96 * 1024) {
        budgetError = new Error('Persona model budget exhausted');
        throw budgetError;
      }
      calls++;
      return adapter.generate(system, messages, {
        ...options, maxTokens: Math.min(options.maxTokens ?? outputLimit, outputLimit), timeout: 25_000,
      });
    } };
  }

  const teacher = bounded(tutor, 2048);
  const pupil = bounded(studentLLM, 128);
  const brief = `Role-play this student in a one-to-one tutoring session. Stay in character.

${student.profile}

Answer at the student's level, in their tone. It is fine to guess, get things wrong, or say you are not sure.
Reply with only the student's answer in one or two sentences.`;

  const { slug } = student;
  await withStudentStore(student, async (state) => {
    const turn = async (input) => {
      const { status, body } = await lessonTurn({ state, getAdapter: () => teacher, skills: getSkills() }, { topicSlug: slug, ...input });
      if (budgetError) throw budgetError; // Optional context extraction catches its own failures.
      assert.equal(status, 200, `Lesson returned HTTP ${status}`);
      assert.equal(body.warning, undefined, 'Lesson state could not be saved');
      assert.doesNotMatch(body.reply || '', /<assessment>/i, 'Hidden assessment leaked');
      return body;
    };

    log(`Student: ${student.name} (${slug}) | Tutor: ${tutorModels.strong} (strong), ${tutorModels.cheap} (cheap) | Student model: ${studentModel}`);
    let completed = 0;
    while (completed < lessons) {
      let current = await turn();
      if (current.done) {
        assert.ok(completed, 'No lesson opened');
        break;
      }
      assert.ok(current.lesson, 'No lesson opened');
      const { title, review } = current.lesson;
      log(`\nLesson: ${title}\n\nTUTOR: ${current.reply}`);
      const history = [{ role: 'assistant', content: current.reply }];
      while (!current.done) {
        const { text } = await pupil.generate(brief, history, { model: 'cheap' });
        const answer = text.trim();
        assert.ok(answer, 'The student model returned an empty answer');
        log(`\n${student.name.toUpperCase()}: ${answer}`);
        current = await turn({ answer, lessonId: current.lessonId, step: current.step, revision: current.revision });
        log(`\nTUTOR (${current.step}/${current.totalSteps}): ${current.reply}`);
        history.push({ role: 'user', content: answer }, { role: 'assistant', content: current.reply });
      }
      assert.ok(!current.skipped, 'The persona skipped the lesson');
      if (!review) completed++;
      assert.equal(state.getTopicProgress(slug).completed, completed);
    }
    log(state.readDomainFile(slug, 'learning.md').split('\n')
      .filter((line) => /\*\*(Engagement|Step scores|Progress):\*\*/.test(line)).join('\n'));
    log(`\nModel requests: ${calls}/${MAX_CALLS}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({
      options: { student: { type: 'string', default: 'alex' }, lessons: { type: 'string', default: '1' } },
    });
    const lessons = Number(values.lessons);
    assert.ok(Number.isSafeInteger(lessons) && lessons > 0, '--lessons must be a positive integer');
    assert.ok(STUDENT_LIST.includes(values.student), `Choose one student from: ${STUDENT_LIST.join(', ')}`);
    const apiKey = process.env.STUDENT_PERSONAS_OPENROUTER_API_KEY;
    if (!apiKey) {
      console.log('Skipped: STUDENT_PERSONAS_OPENROUTER_API_KEY is not configured.');
    } else {
      const adapter = ({ strong, cheap }) => createAdapter('openrouter', {
        apiKey, studentKey: true, baseURL: 'https://openrouter.ai/api/v1',
        cheapModel: cheap, strongModel: strong, extraBody: { reasoning: { enabled: false } },
      });
      await runLiveStudent(STUDENTS[values.student], adapter(tutorModels),
        adapter({ strong: studentModel, cheap: studentModel }), { lessons });
    }
  } catch (error) {
    // Discard upstream error text in logs and in the retained transcript.
    console.error(error instanceof assert.AssertionError || error.message === 'Persona model budget exhausted'
      ? error.message : 'Persona evaluation failed before completion.');
    process.exitCode = 1;
  }
}
