import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { runLiveStudent } from './simulations/live-student.mjs';
import { STUDENTS } from './simulations/students.js';
import { tmpRoot } from './helpers/tmp.js';

it('limits paid calls across lessons when every answer is a miss (#296, #498)', async () => {
  const tutor = { generate: vi.fn(async (system) => ({
    text: system.startsWith('## Lesson Planner') ? '{"goal":"Describe the bids","diagnostic":"Who wins the auction?"}'
      : '<assessment>{"score":0,"clue":"Think of the price."}</assessment>\nThe highest bid wins.',
  })) };
  const student = { generate: vi.fn(async () => ({ text: 'Maybe the bids determine the outcome.' })) };
  const log = vi.fn();

  await expect(runLiveStudent(STUDENTS.alex, tutor, student, { log, lessons: 6 })).rejects.toThrow('Persona model budget exhausted');
  expect(tutor.generate.mock.calls.length + student.generate.mock.calls.length).toBe(24);
  expect(tutor.generate.mock.calls.every(([, , opts]) => opts.maxTokens <= 2048)).toBe(true);
  expect(student.generate.mock.calls.every(([, , opts]) => opts.maxTokens <= 128)).toBe(true);
  expect(log.mock.calls.flat().join('\n')).toContain('ALEX: Maybe the bids determine the outcome.');
});

it('retains the visible reply and completed lesson summary (#296)', async () => {
  const tutor = { generate: vi.fn(async (_prompt, _messages, options) => ({
    text: options.outputMode === 'json' ? '{"statements":[]}' : '<assessment>{"score":0.9}</assessment>\nGood example.',
  })) };
  tutor.generate.mockResolvedValueOnce({ text: '{"goal":"Describe the bids","diagnostic":"Who wins the auction?"}' });
  const student = { generate: vi.fn(async () => ({ text: 'The other bids matter because they determine who wins.' })) };
  const log = vi.fn();

  await runLiveStudent(STUDENTS.alex, tutor, student, { log });
  const transcript = log.mock.calls.flat().join('\n');
  expect(transcript).toContain('TUTOR: **Goal:** Describe the bids');
  expect(transcript).toContain('Good example.');
  expect(transcript).toMatch(/Progress:\*\* 1\//);
  expect(transcript).not.toContain('<assessment>');
});

it('cleans up the temporary store after an error and never uses the configured runtime directory (#296)', async () => {
  const { withStudentStore } = await import('./simulations/store.js');
  const scratch = tmpRoot('ot-student-personas-');
  const env = { TMPDIR: process.env.TMPDIR, OPENTUTOR_DATA_DIR: process.env.OPENTUTOR_DATA_DIR };
  try {
    process.env.TMPDIR = scratch;
    process.env.OPENTUTOR_DATA_DIR = join(scratch, 'external-runtime');
    await expect(withStudentStore(STUDENTS.alex, () => {
      expect(readdirSync(scratch)).toEqual([expect.stringMatching(/^opentutor-sim-/)]);
      throw new Error('fixture failure');
    })).rejects.toThrow('fixture failure');
    expect(readdirSync(scratch)).toEqual([]);
    expect(process.env.OPENTUTOR_DATA_DIR).toBe(join(scratch, 'external-runtime'));
  } finally {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
