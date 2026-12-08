import { it, expect, vi } from 'vitest';
import { chatTurn } from '../api/chat.js';

function fakeState() {
  return {
    readUser: async () => '',
    readProgress: async () => ({ active_topics: ['game-theory'], history: [] }),
    readCurriculum: async () => ({ topic: 'Game Theory', lessons: [] }),
    readKV: async () => null,
    readDomainFile: async () => '',
    writeDomainFile: async () => {},
  };
}

// #557: Ask honors explicit hint-only requests by withholding the governing principle,
// while answering directly when the learner asks for a plain explanation.
it('instructs Ask to withhold the principle on hint-only requests and explain directly when asked (#557)', async () => {
  const generate = vi.fn(async () => ({
    text: 'In a group project where everyone gets the same grade, if you are deciding whether to make the slides, does it matter what your groupmates do?',
    model: 'test-model',
  }));
  const hintPrompt = 'I do not get why the shared garden is a game if nobody wins. Could you use a school group project and give me one small thing to figure out instead of telling me the whole answer?';
  const res = await chatTurn({ state: fakeState(), getAdapter: async () => ({ generate }) }, { message: hintPrompt });
  expect(res.status).toBe(200);
  const [system, messages] = generate.mock.calls[0];
  expect(system).toMatch(/## Hints vs\. direct answers/);
  expect(system).toMatch(/DO NOT state the definition, governing principle, or conclusion anywhere/i);
  expect(system).toMatch(/one concrete scenario/i);
  expect(system).toMatch(/one small question/i);
  expect(system).toMatch(/please explain it now/i);
  expect(system).toMatch(/verify every best-response, dominance, and equilibrium claim directly against the exact numbers/i);
  expect(messages).toEqual([{ role: 'user', content: hintPrompt }]);
});

it('passes paired direct-explanation follow-up with prior hint history intact (#557)', async () => {
  const generate = vi.fn(async () => ({
    text: 'In game theory, a game does not need a single winner: it is any situation where your best choice depends on what others choose.',
    model: 'test-model',
  }));
  const history = [
    { role: 'user', content: 'Give me one small thing to figure out instead of telling me the whole answer.' },
    { role: 'assistant', content: 'In a group project with one shared grade, does your choice to make the slides depend on what your groupmates do?' },
  ];
  const res = await chatTurn(
    { state: fakeState(), getAdapter: async () => ({ generate }) },
    { message: 'Please explain it now.', history },
  );
  expect(res.status).toBe(200);
  expect(res.body.reply).toMatch(/depends on what others choose/i);
  expect(generate.mock.calls[0][1]).toEqual([
    ...history,
    { role: 'user', content: 'Please explain it now.' },
  ]);
});
