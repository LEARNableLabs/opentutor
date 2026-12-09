import { it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { loadEnv } = await import('../../platforms/messaging/config.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-env-'));
const file = path.join(dir, '.env');
afterEach(() => { delete process.env.OT_ENV_FIXTURE_A; delete process.env.OT_ENV_FIXTURE_B; });

it('fills unset variables from .env but keeps an exported empty value', () => {
  fs.writeFileSync(file, 'OT_ENV_FIXTURE_A=from-file\nOT_ENV_FIXTURE_B=from-file\n');
  process.env.OT_ENV_FIXTURE_A = '';
  loadEnv(file);
  expect(process.env.OT_ENV_FIXTURE_A).toBe('');
  expect(process.env.OT_ENV_FIXTURE_B).toBe('from-file');
});

it('falls back to the default schedule for an empty or malformed SCHEDULE_TIMES (#444)', async () => {
  const { scheduleTimes } = await import('../../platforms/messaging/config.js');
  expect(scheduleTimes('')).toEqual(['09:00', '13:00', '19:00']);
  expect(scheduleTimes(undefined)).toEqual(['09:00', '13:00', '19:00']);
  expect(scheduleTimes('nonsense, 25:00')).toEqual(['09:00', '13:00', '19:00']);
  expect(scheduleTimes(' 08:30 ,bad, 21:15')).toEqual(['08:30', '21:15']);
});
