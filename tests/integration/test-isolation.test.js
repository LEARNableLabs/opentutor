import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { tmpRoot } from '../helpers/tmp.js';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../../', import.meta.url));
const vitest = fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json')));
const runTimeout = 180000;

async function runTests(files, env) {
  try {
    await run(process.execPath, [vitest, 'run', '--no-cache', '--pool=threads', '--maxWorkers=2', ...files], {
      cwd: root,
      env: { ...process.env, ...env },
      // Leave time for the error and fixture checks when a heavily loaded runner stalls.
      timeout: runTimeout - 10000,
    });
  } catch (error) {
    throw new Error([error.message, error.stdout].filter(Boolean).join('\n'), { cause: error });
  }
}

it('isolates a test run from exported runtime config and leaves the external data directory empty (#326)', async () => {
  const scratch = tmpRoot('ot-test-env-');
  const data = join(scratch, 'data');
  mkdirSync(data);
  // These values would select different backends, origins and storage on a developer's machine.
  try {
    await runTests([
      'tests/accounts.test.js',
      'tests/bot/config.test.js',
      'tests/trial-routes.test.js',
    ], {
      ANTHROPIC_API_KEY: '',
      CLAUDE_BACKEND: 'sdk',
      OPENTUTOR_DATA_DIR: data,
      OPENTUTOR_PUBLIC_URL: 'https://example.invalid',
      OPENTUTOR_TRIAL_CALLS_PER_DAY: '0',
    });
  } finally {
    expect.soft(readdirSync(data)).toEqual([]);
  }
}, runTimeout);

it('removes every temporary fixture after the five suites finish (#326)', async () => {
  const scratch = tmpRoot('ot-test-cleanup-');
  await runTests([
    'tests/core-state.test.js',
    'tests/lesson-mood.test.js',
    'tests/lesson-options.test.js',
    'tests/readable.test.js',
    'tests/web-lesson-async-store.test.js',
  ], { TMPDIR: scratch, TMP: scratch, TEMP: scratch });
  expect(readdirSync(scratch).filter((name) => name.startsWith('ot-'))).toEqual([]);
}, runTimeout);
