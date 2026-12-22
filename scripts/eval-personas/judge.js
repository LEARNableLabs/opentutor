/**
 * Structural checks and blinded A/B pairwise judging for persona eval transcripts.
 */

import { parseFirstJson } from '../../lib/core/json.js';

const stripSources = (text) => String(text ?? '').replace(/\n*>?\s*📚.*$/s, '').trim();

export function checkTranscript(run) {
  const tutors = (run.t || []).filter((t) => t.role === 'tutor');
  const lastTutor = tutors.at(-1)?.text || '';
  return {
    gradingShown: tutors.some((t) => /assessment>|"(?:clue|ask|push|understanding)"\s*:/.test(t.text)),
    endsAsking: /\?\s*$/.test(stripSources(lastTutor)),
    hasBlank: tutors.some((t) => t.text.includes('___')),
    finished: Boolean(run.done),
    avgTutorMs: tutors.length
      ? Math.round(tutors.reduce((sum, t) => sum + Number(t.ms || 0), 0) / tutors.length)
      : 0,
  };
}

export function summarizeRuns(runs) {
  const n = runs.length || 1;
  const checks = runs.map(checkTranscript);
  const count = (key) => `${checks.filter((c) => c[key]).length}/${runs.length}`;
  const mean = (list, key) => (list.length
    ? (list.reduce((s, r) => s + Number(r.exit?.[key] || 0), 0) / list.length).toFixed(2)
    : 'n/a');
  const byPersona = {};
  for (const p of [...new Set(runs.map((r) => r.p))].sort()) {
    const sub = runs.filter((r) => r.p === p);
    byPersona[p] = {
      n: sub.length,
      return: mean(sub, 'return'),
      charm: mean(sub, 'charm'),
      felt_heard: mean(sub, 'felt_heard'),
      learned: mean(sub, 'learned'),
    };
  }
  return {
    total: runs.length,
    gradingShown: count('gradingShown'),
    endsAsking: count('endsAsking'),
    hasBlank: count('hasBlank'),
    finished: count('finished'),
    avgTutorMs: Math.round(checks.reduce((s, c) => s + c.avgTutorMs, 0) / n),
    return: mean(runs, 'return'),
    charm: mean(runs, 'charm'),
    felt_heard: mean(runs, 'felt_heard'),
    learned: mean(runs, 'learned'),
    byPersona,
  };
}

const formatTranscript = (run) => (run.t || [])
  .map((t) => `${t.role.toUpperCase()}: ${String(t.text || '').replaceAll('> 📚', '📚')}`)
  .join('\n\n');

/**
 * Compare two transcripts for the same persona & lesson in blinded A/B order.
 * `flip` swaps which run is presented as A vs B to remove position bias.
 */
export async function judgePairwise(judgeAdapter, baseRun, candRun, { flip = false } = {}) {
  const A = flip ? candRun : baseRun;
  const B = flip ? baseRun : candRun;
  const system = `You are a strict, honest evaluator of 1-on-1 Socratic tutoring transcripts.
Compare Transcript A and Transcript B for the same persona (${baseRun.p}) on the same lesson (${baseRun.topic}).
Judge which tutor gave the better lesson for THIS specific learner (did it meet their level, avoid re-asking what they already knew, avoid fluff or patronising frames, push strong learners or scaffold struggling ones, and close cleanly?).
Be decisive unless they are truly tied. Return ONLY valid JSON:
{"winner":"A"|"B"|"tie","score_a":1-5,"score_b":1-5,"reason":"one crisp sentence explaining the key difference"}`;
  const user = `## Transcript A\n\n${formatTranscript(A)}\n\n---\n\n## Transcript B\n\n${formatTranscript(B)}`;
  const raw = (await judgeAdapter.generate(system, [{ role: 'user', content: user }], {
    model: 'strong', outputMode: 'json', maxTokens: 400,
  })).text;
  const parsed = parseFirstJson(raw);
  if (!parsed || !['A', 'B', 'tie'].includes(parsed.winner)) {
    throw new Error('Unreadable pairwise judge response');
  }
  const winner = parsed.winner === 'tie' ? 'tie' : ((parsed.winner === 'A') === flip ? 'cand' : 'base');
  const scoreBase = Number(flip ? parsed.score_b : parsed.score_a);
  const scoreCand = Number(flip ? parsed.score_a : parsed.score_b);
  return {
    id: baseRun.id,
    persona: baseRun.p,
    topic: baseRun.topic,
    winner,
    scoreBase,
    scoreCand,
    reason: String(parsed.reason || '').replace(/\s+/g, ' ').trim(),
  };
}

export function summarizePairwise(verdicts) {
  const tally = (list) => {
    const wins = { cand: 0, base: 0, tie: 0 };
    for (const v of list) wins[v.winner]++;
    const avg = (key) => (list.length
      ? (list.reduce((s, v) => s + Number(v[key] || 0), 0) / list.length).toFixed(2)
      : 'n/a');
    return { ...wins, avgBase: avg('scoreBase'), avgCand: avg('scoreCand') };
  };
  const byPersona = {};
  for (const p of [...new Set(verdicts.map((v) => v.persona))].sort()) {
    byPersona[p] = tally(verdicts.filter((v) => v.persona === p));
  }
  return { ...tally(verdicts), byPersona };
}
