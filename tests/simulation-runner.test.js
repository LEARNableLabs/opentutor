import { execFileSync, spawnSync } from 'node:child_process';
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
  for (const entry of ['package.json', 'lib', 'api', 'public/markdown-links.js', 'public/lessons',
    'tests/simulations', CURRICULUM, 'workspace/templates']) {
    fs.cpSync(path.join(ROOT, entry), path.join(repo, entry), { recursive: true });
  }
  // Resolve dependencies from the existing install without writing through its symlink.
  fs.symlinkSync(fs.realpathSync(path.join(ROOT, 'node_modules')), path.join(repo, 'node_modules'), 'dir');
  execFileSync('git', ['init', '-q'], { cwd: repo });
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
      timeout: 20_000,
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
  expect.soft(first.stdout).toContain('Passed BLOCK retest persisted without advancing the course.');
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
    import { TutorStore } from './repo/lib/core/store.js';
    import fs from 'node:fs';
    const write = TutorStore.prototype.writeDomainFile;
    TutorStore.prototype.writeDomainFile = function (...args) {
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
  const model = path.join(repo, 'lib/core/pedagogy/student-model.js');
  const source = fs.readFileSync(model, 'utf8');
  const broken = source.replace('computeAccuracy(exercises, 5)', '0.5');
  expect(broken).not.toBe(source);
  fs.writeFileSync(model, broken);
  const result = run();

  expect.soft(result.status).toBe(1);
  expect.soft(result.stderr).toContain('recent accuracy');
  expect(fs.readdirSync(data)).toEqual([]);
});

it('fails when the Git index changes and the working files stay identical (#296)', () => {
  const { repo, data, run } = fixture();
  fs.writeFileSync(path.join(repo, 'status-probe'), 'same bytes before and after');
  const result = run(`
    import { execFileSync } from 'node:child_process';
    import { TutorStore } from './repo/lib/core/store.js';
    const write = TutorStore.prototype.writeDomainFile;
    TutorStore.prototype.writeDomainFile = function (...args) {
      execFileSync('git', ['add', 'status-probe']);
      return write.apply(this, args);
    };
  `);

  expect(result.stdout).toContain('Completed 10 lessons');
  expect(result.status, result.stderr).toBe(1);
  expect(result.stderr).toContain('Git status changed during simulation');
  expect(fs.readdirSync(data)).toEqual([]);
});
