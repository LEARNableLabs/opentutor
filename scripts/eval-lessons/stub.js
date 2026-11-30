// A deterministic stand-in for every model role (#297): it runs the whole harness offline, for
// tests and --stub. Its scores say nothing about teaching. It does obey "never ask questions",
// and its judge notices missing questions, so a broken prompt has something to lower.

const BROKEN = /never ask (the student )?(any )?questions/i;

const STUDENT = {
  strong: 'It follows from the definition, because the two conditions have to hold together.',
  confused: 'I thought it was the other way round.',
  minimal: 'idk',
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
  const before = data.reachedTheEnd ? tutor.slice(0, -1) : tutor; // the closing reply asks nothing
  const asked = before.filter((t) => t.text.includes('?')).length / (before.length || 1);
  const scores = { diagnose: tutor[0]?.text.includes('?') ? 5 : 1, misconception: 3, production: 1 + Math.round(4 * asked), accuracy: 3, length: 3, ending: data.reachedTheEnd ? 4 : 1 };
  // Answer exactly the dimensions the judge prompt asks for.
  return Object.fromEntries(Object.entries(scores).filter(([d]) => system.includes(`"${d}":`)).map(([d, score]) => [d, { score, reason: 'Stub verdict.' }]));
}

export const stubAdapter = {
  name: 'stub',
  async generate(system, messages) {
    let text;
    if (system.startsWith('## Lesson judge')) text = JSON.stringify(verdict(system, JSON.parse(messages[0].content)));
    else if (system.startsWith('## Simulated student')) text = STUDENT[system.match(/^Persona: (.+)$/m)[1]];
    else if (system.startsWith('## Lesson Planner')) text = JSON.stringify(plan(BROKEN.test(system)));
    else if (system.startsWith('## Socratic Tutor')) {
      const next = BROKEN.test(system) || system.includes('This is the final step') ? 'That is the idea.' : 'What would change if one condition failed?';
      text = `<assessment>{"understanding":"partial","score":0.6}</assessment>\nOne part of that holds. ${next}`;
    } else throw new Error('Stub adapter: unknown role');
    return { text, model: 'stub', usage: { input_tokens: 0, output_tokens: 0 } };
  },
};
