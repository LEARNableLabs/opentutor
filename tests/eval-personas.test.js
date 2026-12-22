import { describe, it, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PERSONAS, DEFAULT_LESSONS, studentSystemPrompt, exitInterviewPrompt } from '../scripts/eval-personas/personas.js';
import { checkTranscript, summarizeRuns, judgePairwise, summarizePairwise } from '../scripts/eval-personas/judge.js';

describe('eval-personas', () => {
  it('defines all 8 personas and default lessons', () => {
    expect(Object.keys(PERSONAS)).toEqual([
      'joker', 'serious', 'discouraged', 'minimal', 'skeptic', 'wanderer', 'plainwords', 'expert',
    ]);
    expect(DEFAULT_LESSONS).toHaveLength(3);
    expect(studentSystemPrompt('serious', 'Game Theory')).toContain('Viktor');
    expect(exitInterviewPrompt('expert')).toContain('Henrik');
  });

  it('detects grading leaks, closing questions, blanks, and averages in checkTranscript / summarizeRuns', () => {
    const clean = {
      id: 'game-theory-L1--serious', p: 'serious', topic: 'game-theory', done: true,
      t: [
        { role: 'tutor', text: 'What is a game?', ms: 1000 },
        { role: 'student', text: 'Interdependence.' },
        { role: 'tutor', text: 'Correct.\n> 📚 Sources: [Game theory](https://en.wikipedia.org/wiki/Game_theory)', ms: 2000 },
      ],
      exit: { return: 4, charm: 3, felt_heard: 4, learned: 4 },
    };
    const leaky = {
      id: 'game-theory-L1--expert', p: 'expert', topic: 'game-theory', done: false,
      t: [
        { role: 'tutor', text: '<assessment>{"push":"x"}</assessment> Fill in ___?', ms: 3000 },
      ],
      exit: { return: 2, charm: 2, felt_heard: 2, learned: 2 },
    };
    expect(checkTranscript(clean)).toEqual({ gradingShown: false, endsAsking: false, hasBlank: false, finished: true, avgTutorMs: 1500 });
    expect(checkTranscript(leaky)).toEqual({ gradingShown: true, endsAsking: true, hasBlank: true, finished: false, avgTutorMs: 3000 });
    const summary = summarizeRuns([clean, leaky]);
    expect(summary.gradingShown).toBe('1/2');
    expect(summary.endsAsking).toBe('1/2');
    expect(summary.hasBlank).toBe('1/2');
    expect(summary.finished).toBe('1/2');
    expect(summary.return).toBe('3.00');
  });

  it('unflips blinded A/B pairwise verdicts accurately', async () => {
    const base = { id: 'g-L1--expert', p: 'expert', topic: 'game-theory', t: [{ role: 'tutor', text: 'Base.' }] };
    const cand = { id: 'g-L1--expert', p: 'expert', topic: 'game-theory', t: [{ role: 'tutor', text: 'Cand.' }] };
    const judge = {
      generate: vi.fn()
        .mockResolvedValueOnce({ text: '{"winner":"B","score_a":3,"score_b":5,"reason":"B pushed harder."}' })
        .mockResolvedValueOnce({ text: '{"winner":"A","score_a":4,"score_b":2,"reason":"A pushed harder."}' }),
    };
    const v1 = await judgePairwise(judge, base, cand, { flip: false });
    const v2 = await judgePairwise(judge, base, cand, { flip: true });
    expect(v1).toMatchObject({ winner: 'cand', scoreBase: 3, scoreCand: 5 });
    expect(v2).toMatchObject({ winner: 'cand', scoreBase: 2, scoreCand: 4 });
    expect(summarizePairwise([v1, v2])).toMatchObject({ cand: 2, base: 0, tie: 0, avgBase: '2.50', avgCand: '4.50' });
  });

  it('runs end-to-end in --stub mode and compares two directories with --compare', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-eval-personas-'));
    const baseDir = path.join(tmp, 'base');
    const candDir = path.join(tmp, 'cand');
    try {
      execFileSync(process.execPath, [
        'scripts/eval-personas/index.js', '--stub', '--personas', 'serious', '--lessons', 'game-theory:1', '--out', baseDir,
      ], { encoding: 'utf8' });
      execFileSync(process.execPath, [
        'scripts/eval-personas/index.js', '--stub', '--personas', 'serious', '--lessons', 'game-theory:1', '--out', candDir, '--compare', baseDir,
      ], { encoding: 'utf8' });
      expect(JSON.parse(fs.readFileSync(path.join(candDir, 'summary.json'), 'utf8')).total).toBe(1);
      expect(JSON.parse(fs.readFileSync(path.join(candDir, 'pairwise.json'), 'utf8')).verdicts).toHaveLength(1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
