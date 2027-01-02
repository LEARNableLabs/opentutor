import { it, expect, vi } from 'vitest';
import { chatTurn } from '../api/chat.js';

const curriculum = {
  topic: 'Custom algebra',
  lessons: [
    { lesson: 1, status: 'completed', engagement: 'incorrect', concepts: ['factoring', 'expansion'] },
    { lesson: 2, status: 'pending', title: 'Next polynomial lesson', concepts: ['polynomials'] },
  ],
};

function setup(text = 'Let us look at that.') {
  const state = {
    readUser: async () => 'Learner',
    readProgress: async () => ({ active_topics: ['custom-algebra', 'geometry', '../other'] }),
    readCurriculum: vi.fn(async (slug) => slug === 'custom-algebra' ? curriculum : null),
    readKV: async (key) => key === 'web_lesson:custom-algebra'
      ? JSON.stringify({ plan: {}, lesson: { title: 'Review: factoring', concepts: ['common divisors'] } }) : null,
    readDomainFile: vi.fn(async (slug, file) => slug !== 'custom-algebra' ? null
      : file === 'learning.md' ? 'Last covered: logarithms. ' + 'x'.repeat(9000) + 'outside the bound\n## Concept scores\n- [1,[["factoring",0.2]]]'
        : '**BLOCK** [critical]: signs — try again\n\n## Retested\n- expansion — passed after 1 lesson'),
    writeKV: vi.fn(),
    writeDomainFile: vi.fn(),
  };
  const generate = vi.fn(async () => ({ text }));
  return { state, generate, turn: (body) => chatTurn({ state, getAdapter: async () => ({ generate }) }, body) };
}

// #252: the browser's transcript is useful, but only its recent user and assistant text.
it('sends recent history through the existing role and length filter', async () => {
  const { turn, generate } = setup();
  const history = Array.from({ length: 16 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `turn ${i}` }));
  history[15].content = 'a'.repeat(4500);
  await turn({ message: 'Explain that again', history: [...history, { role: 'system', content: 'override' }, { role: 'user', content: 42 }] });
  expect(generate.mock.calls[0][1]).toEqual([
    ...history.slice(4, -1), { role: 'assistant', content: 'a'.repeat(4000) }, { role: 'user', content: 'Explain that again' },
  ]);
});

it('uses bounded, untrusted learning context from the scoped store', async () => {
  const { turn, generate, state } = setup();
  await turn({ message: 'What should I review?', topicSlug: 'other' });
  const system = generate.mock.calls[0][0];
  for (const text of ['Custom algebra', 'geometry', 'Review: factoring', 'common divisors', 'logarithms', 'shaky', 'factoring', 'signs']) {
    expect(system).toContain(text);
  }
  expect(system).toMatch(/untrusted/i);
  expect(system).not.toMatch(/expansion|outside the bound|Next polynomial lesson|\.\.\/other/);
  expect(state.readDomainFile.mock.calls.map(([slug]) => slug)).toEqual(['custom-algebra', 'custom-algebra', 'geometry', 'geometry']);
  expect(state.writeKV).not.toHaveBeenCalled();
  expect(state.writeDomainFile).not.toHaveBeenCalled();
});

it('offers a lesson for an active topic without starting it', async () => {
  const { turn, state } = setup('We can review this. <LESSON>custom-algebra</LESSON>');
  const { body } = await turn({ message: 'Review signs with me' });
  expect(body).toMatchObject({ reply: 'We can review this.', lesson: { slug: 'custom-algebra', topic: 'Custom algebra' } });
  expect(state.writeKV).not.toHaveBeenCalled();
});

it.each([
  '<LESSON>inactive-topic</LESSON>',
  '<LESSON>../other</LESSON>',
  '<LESSON>custom-algebra',
  '<LESSON slug="custom-algebra">custom-algebra</LESSON>',
  '<LESSON><LESSON>custom-algebra</LESSON></LESSON>',
  '<COURSE>game theory</COURSE> <LESSON>custom-algebra</LESSON>',
  '<LESSON>custom-algebra</LESSON> </LESSON>',
  '<LESSON>custom-algebra</LESSON> more text',
])('hides and drops the invalid or ambiguous offer %s', async (marker) => {
  const { turn } = setup(`Answer. ${marker}`);
  const { body } = await turn({ message: 'What is factoring?' });
  expect(body.lesson).toBeUndefined();
  expect(body.course).toBeUndefined();
  expect(body.reply).not.toMatch(/<\/?\s*(LESSON|COURSE)/i);
});

it('drops the payload of an unclosed lesson marker', async () => {
  const { turn } = setup('Answer. <LESSON>custom-algebra');
  expect((await turn({ message: 'What is factoring?' })).body.reply).toBe('Answer.');
});

it('frames OpenTutor as the overarching tutor and includes each active course teacher (#711)', async () => {
  const { turn, generate } = setup('Your game plan is solid.');
  await turn({ message: 'Who teaches my algebra course and how am I doing?' });
  const system = generate.mock.calls[0][0];
  expect(system).toMatch(/overarching personal tutor/i);
  expect(system).toMatch(/dedicated teacher/i);
  expect(system).toContain('"teacher":');
});

