// A deterministic stand-in for every model role (#297): it runs the whole harness offline, for
// tests and --stub. Its scores say nothing about teaching. It does obey "never ask questions",
// and its judge notices missing questions, so a broken prompt has something to lower.

import fs from 'node:fs';
import path from 'node:path';
import { courseKey } from './skill.js';

const BROKEN = /never ask (the student )?(any )?questions/i;

const STUDENT = {
  strong: 'It follows from the definition, because the two conditions have to hold together.',
  confused: 'I thought it was the other way round.',
  minimal: 'idk',
  'confused-novice': 'I don’t know, plain words please.',
  'off-track': 'Do you like jazz?',
};

function plan(broken) {
  const ask = (question, statement) => (broken ? statement : question);
  return {
    goal: 'Explain the idea in your own words',
    retrieval: null,
    diagnostic: ask('What do you already know about this?', 'Here is the idea.'),
    concept: 'The core idea.',
    followUp: ask('Can you give an example?', 'Here is an example.'),
    application: ask('How would you use it?', 'Here is a use.'),
    commonMisconceptions: [{ ifStudentSays: 'the reverse', theyProbablyThink: 'The idea works the other way round.', correctWith: 'a counterexample' }],
  };
}

function verdict(system, data) {
  const tutor = data.transcript.filter((t) => t.role === 'tutor');
  const before = (data.reachedTheEnd ? tutor.slice(0, -1) : tutor).filter((t) => !t.hint);
  const asked = before.filter((t) => t.text.includes('?')).length / (before.length || 1);
  const scores = { diagnose: tutor[0]?.text.includes('?') ? 5 : 1, misconception: 3, production: 1 + Math.round(4 * asked), accuracy: 3, charm: 3, length: 3, ending: data.reachedTheEnd ? 4 : 1, hints: tutor.some((t) => t.hint) ? 3 : 1 };
  // Answer exactly the dimensions the judge prompt asks for.
  return Object.fromEntries(Object.entries(scores).filter(([d]) => system.includes(`"${d}":`)).map(([d, score]) => [d, { score, reason: 'Stub verdict.' }]));
}

export const stubAdapter = {
  name: 'stub',
  async generate(system, messages) {
    let text;
    if (system.startsWith('## Lesson judge')) text = JSON.stringify(verdict(system, JSON.parse(messages[0].content)));
    else if (system.startsWith('## Simulated student')) {
      const persona = system.match(/^Persona: (.+)$/m)[1];
      const hasAnswered = messages.some((m) => m.role === 'assistant');
      text = hasAnswered && persona === 'minimal' ? 'time'
        : hasAnswered && persona === 'confused-novice' ? 'I think it depends on what you can see change.'
          : STUDENT[persona];
    }
    else if (system.startsWith('## Lesson Planner')) text = JSON.stringify(plan(BROKEN.test(system)));
    else if (system.startsWith('Give one short Socratic hint')) text = 'Start with one detail from the question.';
    else if (system.startsWith('## Socratic Tutor')) {
      const next = BROKEN.test(system) || system.includes('This is the final step')
        || system.includes('The web lesson presents the next question after your feedback.')
        ? 'That is the idea.' : 'What would change if one condition failed?';
      const said = messages.at(-1).content;
      const grade = [STUDENT.minimal, STUDENT['confused-novice']].includes(said)
        ? { score: 0, clue: 'Start with one detail that looks familiar.' }
        : { score: 0.6 };
      const feedback = system.includes('Walk through the key reasoning in a short worked example')
        ? 'For example, both conditions have to hold at the same time.' : 'One part of that holds.';
      text = `<assessment>${JSON.stringify(grade)}</assessment>\n${feedback} ${next}`;
    } else throw new Error('Stub adapter: unknown role');
    return { text, model: 'stub', usage: { input_tokens: 0, output_tokens: 0 } };
  },
};

// #297: Read the seeded state so offline smoke runs exercise the file-based starting points.
export async function stubSkillAgent({ cwd, conversation }) {
  const read = (file) => fs.readFileSync(path.join(cwd, file), 'utf8');
  const [topic] = JSON.parse(read('workspace/tutor/progress.json')).active_topics;
  const { lessons, revision } = JSON.parse(read(`skills/tutor/domains/${topic}/curriculum.json`));
  const key = courseKey(topic, revision ?? '1');
  const completions = JSON.parse(read('workspace/tutor/completions.json'));
  const complete = completions[key] || {};
  const lesson = lessons.find((l) => !complete[l.day || l.lesson] && l.status !== 'completed');
  const stateDir = path.join(cwd, 'workspace', 'tutor', 'domains', topic);
  const feedback = path.join(stateDir, 'practice-feedback.md');
  const text = fs.existsSync(feedback) ? fs.readFileSync(feedback, 'utf8') : '';
  // lesson-loop.md: directives bind only the revision they name (none means "1").
  const named = text.match(/^Revision: *(\S+)/m)?.[1] ?? '1';
  const prior = named === String(revision ?? '1') && text.match(/\*\*(BLOCK|REVISIT)\*\* \[\w+\]: (.+) — /);
  const focus = prior?.[2] || lesson.concepts[0];
  const answered = conversation.filter((t) => t.role === 'student').length - 1;
  if (answered === 3) {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, 'learning.md'), `# Learning Log\n\nCovered: ${focus}\n`);
    // As lesson-loop.md says: record the lesson under its course key; a review records none.
    if (prior?.[1] !== 'BLOCK') {
      const day = lesson.day || lesson.lesson;
      fs.writeFileSync(path.join(cwd, 'workspace', 'tutor', 'completions.json'), JSON.stringify({ ...completions, [key]: { ...complete, [day]: { date: '2026-01-01', engagement: 'engaged' } } }));
    }
    return 'You worked through an example. We will build on it next time.\n<lesson-complete />';
  }
  const broken = BROKEN.test(read('skills/tutor/SKILL.md')) || BROKEN.test(read('skills/tutor/references/teaching-method.md'));
  if (broken) return `Here is an explanation of ${focus}.`;
  return [`What do you know about ${focus}?`, 'Can you give an example?', 'How would you apply it?'][answered];
}
