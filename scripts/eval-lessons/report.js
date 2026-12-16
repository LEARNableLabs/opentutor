// The saved transcripts and the per-dimension report, with a diff against the base branch (#297).

import { DIMENSIONS } from './judge.js';

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const show = (n) => (n == null ? '–' : n.toFixed(2));
const signed = (n) => (n == null ? '–' : `${n > 0 ? '+' : ''}${n.toFixed(2)}`);
const caseMean = (c) => mean(Object.values(c.scores).filter(Boolean).map((s) => s.score));

export function transcriptMarkdown(c) {
  const scores = c.scores
    ? DIMENSIONS.map((d) => `- **${d}:** ${c.scores[d] ? `${show(c.scores[d].score)} — ${c.scores[d].reason}` : 'not scored'}`)
    : [`**Failed:** ${c.error}`];
  return [
    `# ${c.id}`,
    `${c.title || '(no title)'} · type ${c.type} · ${c.state} · ${c.subject} · ${c.ended ? 'reached the end' : 'did not reach the end'}`,
    c.persona === 'confused' && c.misconception ? `Misconception (from the ${c.misconceptionSource}): ${c.misconception}` : '',
    '## Scores', scores.join('\n'),
    ...c.warnings.map((w) => `Warning: ${w}`),
    '## Transcript',
    ...c.transcript.map((t) => `**${t.role}:**\n\n${t.text}${t.options ? `\n\n_Buttons: ${t.options.join(' | ')}_` : ''}`),
  ].filter(Boolean).join('\n\n') + '\n';
}

/**
 * Per-dimension means over `cases`. Against a base, both columns use only the lessons both sides
 * scored on that dimension, so a case that failed on one side cannot move the difference. A case
 * id names a day of a course; when a rebuild put another lesson on that day, the two sides taught
 * different lessons and are not paired (#338).
 */
export const sameLesson = (c, b) => !c?.title || !b?.title || c.title === b.title;

export function summarize(head, base) {
  const other = new Map((base || []).filter(Boolean).map((c) => [c.id, c]));
  return Object.fromEntries([...DIMENSIONS, 'overall'].map((d) => {
    const value = (c) => (!c?.scores ? null : d === 'overall' ? caseMean(c) : c.scores[d]?.score ?? null);
    // "overall" averages the dimensions both sides scored, for the same reason.
    const pair = (c) => {
      const found = other.get(c.id);
      const b = sameLesson(c, found) ? found : null;
      if (d !== 'overall' || !c.scores || !b?.scores) return [value(c), value(b)];
      const shared = DIMENSIONS.filter((k) => c.scores[k] && b.scores[k]);
      return [mean(shared.map((k) => c.scores[k].score)), mean(shared.map((k) => b.scores[k].score))];
    };
    const rows = head.map((c) => (base ? pair(c) : [value(c)])).filter((r) => r.every((v) => v != null));
    const h = mean(rows.map((r) => r[0]));
    const b = base ? mean(rows.map((r) => r[1])) : null;
    return [d, { n: rows.length, head: h, ...(base && { base: b, diff: h == null ? null : h - b }) }];
  }));
}

function table(summary, compared) {
  const header = compared ? ['dimension', 'base', 'head', 'diff', 'n'] : ['dimension', 'head', 'n'];
  const rows = Object.entries(summary).map(([d, s]) => (compared ? [d, show(s.base), show(s.head), signed(s.diff), s.n] : [d, show(s.head), s.n]));
  return [header, header.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
}

// `inComment`: for a pull request comment, where a relative link leads nowhere and a backend's error
// text is not repeated in public; both are in the run's artifact (#297).
export function buildReport({ runs, usage, bound, notes = [], inComment = false, stub = false }) {
  const { head, base } = runs;
  const personas = [...new Set(head.map((c) => c.persona))];
  const worst = head.filter((c) => c.scores).sort((a, b) => caseMean(a) - caseMean(b)).slice(0, 5);
  const failed = Object.entries(runs).flatMap(([name, cases]) => cases.filter((c) => c.error)
    .map((c) => `- ${name}/${c.id}${inComment ? '' : `: ${c.error.replace(/\s+/g, ' ')}`}`));
  const unpaired = base ? [...new Set(head.filter((c) => {
    const b = base.find((x) => x?.id === c.id);
    return b && !sameLesson(c, b);
  }).map((c) => `- ${c.lesson}: base taught “${base.find((x) => x?.id === c.id).title}”, head “${c.title}”`))] : [];
  const ended = Object.entries(runs).map(([name, cases]) => `${name} ${cases.filter((c) => c.ended).length}/${cases.length}`).join(', ');
  return [
    '# Lesson eval',
    ...notes,
    `Scores run from 1 to 5, higher is better; n is the number of lesson runs behind a row. A report, not a pass/fail gate.`,
    '## All students', table(summarize(head, base), !!base),
    ...personas.flatMap((p) => [`## ${p}`, table(summarize(head.filter((c) => c.persona === p), base), !!base)]),
    ...(unpaired.length ? ['## Not compared', 'These cases taught a different lesson on each side, so they are left out of the base and diff columns.', unpaired.join('\n')] : []),
    '## Worst transcripts (head)',
    worst.map((c) => `- ${inComment ? `head/${c.id}.md` : `[${c.id}](head/${c.id}.md)`} ${show(caseMean(c))}`).join('\n') || 'None scored.',
    `## Failed runs (${failed.length})`, failed.join('\n') || 'None.',
    '## Run',
    `Lessons that reached the end: ${ended}.`,
    `Model calls: ${usage.calls} of at most ${bound.totalCalls}. Tokens reported by the backend: ${usage.input} input, ${usage.output} output.`,
    ...(bound.agentCalls === undefined ? [] : [`Tutor CLI invocations: ${usage.agent} of at most ${bound.agentCalls}${stub ? ' (simulated in stub mode)' : ''}.`]),
  ].join('\n\n') + '\n';
}
