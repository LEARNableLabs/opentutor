import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { tmpRoot } from './helpers/tmp.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CURRICULUM = 'skills/tutor/domains/auction-theory/curriculum.json';
const PROFILE = 'workspace/USER.md';

function fixture() {
  // The old runner writes into its checkout. Keep the regression test safe against it (#296).
  const scratch = tmpRoot('ot-sim-test-');
  const repo = path.join(scratch, 'repo');
  const data = path.join(scratch, 'data');
  fs.mkdirSync(data);
  for (const entry of ['package.json', 'lib/core', 'public/markdown-links.js', 'tests/simulations/run.js',
    'tests/simulations/students.js', CURRICULUM, 'workspace/templates']) {
    fs.cpSync(path.join(ROOT, entry), path.join(repo, entry), { recursive: true });
  }
  fs.writeFileSync(path.join(repo, PROFILE), 'Existing profile\n');
  const run = (preload = '') => {
    const args = [];
    if (preload) {
      const file = path.join(scratch, 'preload.mjs');
      fs.writeFileSync(file, preload);
      args.push('--import', file);
    }
    return spawnSync(process.execPath, [...args, 'tests/simulations/run.js', 'alex', '--lessons=10'], {
      cwd: repo,
      env: { ...process.env, TMPDIR: data, TMP: data, TEMP: data, OPENTUTOR_DATA_DIR: path.join(repo, 'workspace') },
      encoding: 'utf8',
      timeout: 10_000,
    });
  };
  return { repo, data, run };
}

it('runs a repeatable trajectory without touching existing repository state (#296)', () => {
  const { repo, data, run } = fixture();
  const curriculum = path.join(repo, CURRICULUM);
  const before = fs.statSync(curriculum, { bigint: true }).ctimeNs;
  const first = run('Math.random = () => 0.05;');
  const second = run('Math.random = () => 0.95;');

  expect(first.status, first.stderr).toBe(0);
  expect(second.status, second.stderr).toBe(0);
  expect.soft(first.stdout).toBe(second.stdout);
  expect.soft(first.stdout.match(/^  Day /gm)).toHaveLength(10);
  expect.soft(first.stdout).toMatch(/  Review for day \d+ \|/);
  expect.soft(fs.statSync(curriculum, { bigint: true }).ctimeNs).toBe(before);
  expect.soft(fs.readFileSync(path.join(repo, PROFILE), 'utf8')).toBe('Existing profile\n');
  expect.soft(fs.readdirSync(path.join(repo, 'workspace')).sort()).toEqual(['USER.md', 'templates']);
  expect(fs.readdirSync(data)).toEqual([]);
});

it('fails on a missing curriculum and removes the temporary store (#296)', () => {
  const { repo, data, run } = fixture();
  fs.unlinkSync(path.join(repo, CURRICULUM));
  const result = run();

  expect.soft(result.status).toBe(1);
  expect.soft(result.stderr).toContain('No curriculum for auction-theory');
  expect.soft(fs.readFileSync(path.join(repo, PROFILE), 'utf8')).toBe('Existing profile\n');
  expect(fs.readdirSync(data)).toEqual([]);
});

it.each([false, true])('detects repository writes when an error is injected (%s) (#296)', (injectError) => {
  const { repo, data, run } = fixture();
  fs.writeFileSync(path.join(repo, '.gitignore'), 'ignored.db\n');
  fs.writeFileSync(path.join(repo, 'ignored.db'), 'before');
  const result = run(`
    import { TutorState } from './repo/lib/core/state.js';
    import fs from 'node:fs';
    const write = TutorState.prototype.writeDomainFile;
    TutorState.prototype.writeDomainFile = function (...args) {
      fs.writeFileSync('ignored.db', 'after');
      if (${injectError}) throw new Error('Injected store error');
      return write.apply(this, args);
    };
  `);

  expect(fs.readFileSync(path.join(repo, 'ignored.db'), 'utf8')).toBe('after');
  expect.soft(result.status).toBe(1);
  expect.soft(result.stderr).toMatch(/Repository files changed.*ignored\.db/s);
  if (injectError) expect.soft(result.stderr).toContain('Injected store error');
  expect(fs.readdirSync(data)).toEqual([]);
});

it('fails a trajectory with a broken student model and removes the temporary store (#296)', () => {
  const { repo, data, run } = fixture();
  const model = path.join(repo, 'lib/core/student-model.js');
  const source = fs.readFileSync(model, 'utf8');
  const broken = source.replace('computeAccuracy(exercises, 5)', '0.5');
  expect(broken).not.toBe(source);
  fs.writeFileSync(model, broken);
  const result = run();

  expect.soft(result.status).toBe(1);
  expect.soft(result.stderr).toContain('recent accuracy');
  expect(fs.readdirSync(data)).toEqual([]);
});
