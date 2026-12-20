import { it, expect, vi, afterEach } from 'vitest';
import { chatTurn } from '../api/chat.js';
import { citesDiscussedWork } from '../lib/core/links.js';

// #628: a Wikipedia link can resolve and still be about another work. Ask keeps a source
// only when it names what the learner asked about or the answer discusses, and credits a
// passage the learner supplied to them.
afterEach(() => vi.unstubAllGlobals());

const state = { readUser: async () => '', readProgress: async () => ({ active_topics: [] }) };
async function ask(message, text, history) {
  const check = vi.fn(async () => new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', check);
  const generate = vi.fn(async () => ({ text, model: 'm' }));
  const res = await chatTurn({ state, getAdapter: async () => ({ generate }) }, { message, history });
  return { reply: res.body.reply, check };
}

const HAMLET = 'Use this supplied excerpt from Hamlet, Act 1 Scene 3, to discuss tradeoffs: ‘Neither a borrower nor a lender be’. Quote a few words and challenge its advice.';
const ANSWER = 'Polonius tells Laertes, “Neither a borrower nor a lender be,” because lending risks both the money and the friendship. But refusing every loan has costs too: trust grows when people help each other. Is his advice prudence or fear?';

it('drops a resolving link to a different work and credits the supplied passage (#628)', async () => {
  const { reply, check } = await ask(HAMLET, `${ANSWER}\n\n> 📚 Sources: [The Merchant of Venice](https://en.wikipedia.org/wiki/The_Merchant_of_Venice)`);
  expect(reply).not.toContain('Merchant');
  expect(reply).toBe(`${ANSWER}\n\n> 📚 Sources: the passage you supplied`);
  expect(check).not.toHaveBeenCalled(); // an unrelated link costs no request
});

it('keeps a verified link to the work the learner named, after the supplied passage (#628)', async () => {
  const { reply, check } = await ask(HAMLET, `${ANSWER}\n\n> 📚 Sources: [Hamlet](https://en.wikipedia.org/wiki/Hamlet); [The Merchant of Venice](https://en.wikipedia.org/wiki/The_Merchant_of_Venice)`);
  expect(reply).toBe(`${ANSWER}\n\n> 📚 Sources: the passage you supplied; [Hamlet](https://en.wikipedia.org/wiki/Hamlet)`);
  expect(check).toHaveBeenCalledExactlyOnceWith('https://en.wikipedia.org/wiki/Hamlet', expect.objectContaining({ method: 'HEAD' }));
});

it('credits a supplied passage the answer quotes even when the model gave no source line (#628)', async () => {
  const { reply } = await ask(HAMLET, ANSWER);
  expect(reply).toBe(`${ANSWER}\n\n> 📚 Sources: the passage you supplied`);
});

it('credits a supplied line of short words', async () => {
  const text = 'Hamlet asks whether “to be or not to be” is the real question.';
  expect((await ask('Discuss this line: "To be, or not to be"', text)).reply).toBe(`${text}\n\n> 📚 Sources: the passage you supplied`);
});

it.each(["'", '‘'])('credits a single-quoted passage with a contraction (%s)', async (q) => {
  const close = q === '‘' ? '’' : q;
  const text = 'The proverb says “Don’t count your chickens before they hatch,” but planning ahead has value.';
  expect((await ask(`Explain this line: ${q}Don${close}t count your chickens before they hatch${close}`, text)).reply)
    .toBe(`${text}\n\n> 📚 Sources: the passage you supplied`);
});

it('does not credit a supplied passage the answer never quotes', async () => {
  const text = 'Lending money to friends can strain the friendship. What would you do?';
  expect((await ask(HAMLET, text)).reply).toBe(text);
});

it('keeps an ordinary relevant source and drops an unrelated one in Ask', async () => {
  const prose = 'Vaccines train the immune system to recognize a pathogen.';
  const { reply } = await ask('How do vaccines work?', `${prose}\n\n> 📚 Sources: [Vaccine](https://en.wikipedia.org/wiki/Vaccine); [Hamlet](https://en.wikipedia.org/wiki/Hamlet)`);
  expect(reply).toBe(`${prose}\n\n> 📚 Sources: [Vaccine](https://en.wikipedia.org/wiki/Vaccine)`);
});

it('does not treat a quoted term as a supplied passage', async () => {
  const text = 'Supply and demand curves meet at the market price.';
  expect((await ask('What does "supply and demand curves" mean?', text)).reply).toBe(text);
});

it('does not treat a quoted title as a supplied passage', async () => {
  const text = 'Shakespeare wrote The Merchant of Venice around 1597.';
  const { reply } = await ask('Who wrote "The Merchant of Venice"? Quote a line from it.', `${text}\n> 📚 Sources: [The Merchant of Venice](https://en.wikipedia.org/wiki/The_Merchant_of_Venice)`);
  expect(reply).toBe(`${text}\n> 📚 Sources: [The Merchant of Venice](https://en.wikipedia.org/wiki/The_Merchant_of_Venice)`);
});

it('does not treat a quoted title of short words as a supplied passage', async () => {
  const text = 'I cannot identify A Cat and a Dog from that title alone.';
  expect((await ask('Who wrote the book "A Cat and a Dog"? Quote a line from it.', text)).reply).toBe(text);
});

it('keeps a source for the work an earlier turn discussed on a follow-up', async () => {
  const history = [
    { role: 'user', content: 'Tell me about Macbeth.' },
    { role: 'assistant', content: 'Macbeth is a tragedy about ambition.\n> 📚 Sources: [Hamlet](https://en.wikipedia.org/wiki/Hamlet)' },
  ];
  const footer = (work) => `> 📚 Sources: [${work}](https://en.wikipedia.org/wiki/${work})`;
  expect((await ask('When was it first performed?', `It was first performed in 1606.\n${footer('Macbeth')}`, history)).reply)
    .toBe(`It was first performed in 1606.\n${footer('Macbeth')}`);
  // An earlier reply's own footer is not discussion: Hamlet was only ever a source line.
  expect((await ask('When was it first performed?', `It was first performed in 1606.\n${footer('Hamlet')}`, history)).reply)
    .toBe('It was first performed in 1606.');
});

it.each([
  ['Nash_equilibrium', 'Each player is at a Nash equilibrium when no one gains by switching; games can have several equilibria.', true],
  ['Nash_equilibrium', 'Several Nash equilibria exist here.', true],
  ['Prisoner%27s_dilemma', 'In the prisoners’ dilemma both confess.', true],
  ['Mercury_(planet)', 'Mercury is the closest planet to the Sun.', true],
  ['Opportunity_cost', 'Opportunity costs are what you give up.', true],
  ['Caf%C3%A9', 'A cafe sells coffee.', true],
  ['The_Merchant_of_Venice', 'Polonius advises Laertes in Hamlet.', false],
  ['Hamlet', 'Shylock lends money in Venice.', false],
  ['Game_theory', 'Strategic choices.', false],
  ['Plato', 'Online platforms connect users with services.', false],
  ['C%2B%2B', 'C uses manual memory management and has no classes or templates.', false],
  ['C%2B%2B', 'C++ adds classes and templates.', true],
  ['C%2B%2B', 'C++20 added concepts and ranges.', true],
  ['C_(programming_language)', 'C++20 added concepts and ranges.', false],
  ['C_Sharp_(programming_language)', 'C#12 added primary constructors.', true],
  ['C_Sharp_(programming_language)', 'C# runs on .NET.', true],
  ['C_Sharp_(programming_language)', 'C++ adds classes.', false],
  ['C_(programming_language)', 'C++ adds classes.', false],
  ['C_(programming_language)', 'C has no classes.', true],
  ['Binary_search_algorithm', 'Binary search halves the sorted search space, taking O(log n) comparisons.', true],
  ['Gross_domestic_product', 'GDP measures what a country produces.', true],
  ['Gross_domestic_product', 'Domestic product prices rose.', false],
  ['United_States', 'Tell us what you think.', false],
  ['United_States', 'The US Senate has 100 members.', true],
  ['Algorithm', 'Binary search halves the space.', false],
  ['Trade', 'Oral traditions pass stories down.', false],
  ['Analysis', 'Both analyses agree.', true],
  ['Country', 'Several countries signed.', true],
])('matches article %s against the discussion', (article, context, expected) => {
  expect(citesDiscussedWork(`https://en.wikipedia.org/wiki/${article}`, context)).toBe(expected);
});
