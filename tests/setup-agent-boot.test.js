import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { setupAgentSkills } from '../scripts/setup.js';

// #99/#60 — setup.js wrote the tutor boot instructions into CLAUDE.md for every
// agent, including Codex. Codex reads AGENTS.md, so a Codex install put the
// instructions in a file the agent never opens: the skill was on disk, the
// tutor never booted, and nothing errored to say why.

let cwd, root;

beforeEach(() => {
  cwd = process.cwd();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-setup-'));
  process.chdir(root);
});
afterEach(() => {
  process.chdir(cwd);
  fs.rmSync(root, { recursive: true, force: true });
});

const bootFileFor = (platform) => {
  setupAgentSkills(platform, false, { name: 'Ada', timezone: 'Europe/Rome', level: '' });
  return ['CLAUDE.md', 'AGENTS.md'].filter((f) => fs.existsSync(path.join(root, f)));
};

describe('setup CLI', () => {
  // #325: npm exposes the bin as a symlink, while Node loads its real path.
  it('shows the menu when opentutor is invoked through a symlink', () => {
    const bin = path.join(root, 'opentutor');
    fs.symlinkSync(path.join(cwd, 'scripts/setup.js'), bin);

    const result = spawnSync(process.execPath, [bin], { cwd: root, input: '\n', encoding: 'utf8' });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('OpenTutor Setup');
  });

  // #325: use a disposable checkout so setup can write the maintainer files safely.
  it('warns before a project install writes the checkout boot file', () => {
    for (const file of ['scripts/setup.js', 'workspace/IDENTITY.md', 'workspace/SOUL.md',
      'workspace/templates/progress.json', 'skills/tutor/SKILL.md', 'skills/tutor-onboarding/SKILL.md']) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.copyFileSync(path.join(cwd, file), file);
    }
    fs.writeFileSync('package.json', '{"type":"module"}');
    fs.writeFileSync('AGENTS.md', '# Maintainer instructions\n');

    const result = spawnSync(process.execPath, ['--input-type=module', '-e',
      "import { setupAgentSkills } from './scripts/setup.js'; setupAgentSkills('codex', false, {});",
    ], { cwd: root, encoding: 'utf8' });

    expect(result.status, result.stderr).toBe(0);
    expect(fs.readFileSync('AGENTS.md', 'utf8')).toMatch(/^# Maintainer instructions\n[\s\S]+^## Tutor$/m);
    expect(result.stdout).toMatch(/OpenTutor checkout.*tracked AGENTS\.md[\s\S]+boot instructions/);
  });

  it.each(['.codex/skills/tutor/SKILL.md', '.tutor/USER.md'])('ignores the generated project file %s', (file) => {
    const result = spawnSync('git', ['check-ignore', file], { cwd, encoding: 'utf8' });
    expect(result.stdout.trim()).toBe(file);
  });
});

describe('installing for an agent', () => {
  it('boots Codex from AGENTS.md, the file Codex actually reads', () => {
    expect(bootFileFor('codex')).toEqual(['AGENTS.md']);
  });

  // #350: Antigravity reads project skills from .agents/skills and boots from AGENTS.md.
  it('installs Antigravity under .agents/skills and boots it from AGENTS.md', () => {
    expect(bootFileFor('antigravity')).toEqual(['AGENTS.md']);
    expect(fs.existsSync(path.join(root, '.agents', 'skills', 'tutor', 'SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.agents', 'skills', 'tutor-onboarding', 'SKILL.md'))).toBe(true);
    expect(() => setupAgentSkills('antigravity', true, { name: 'Ada', timezone: 'Europe/Rome', level: '' })).toThrow(/project installs only/);
  });

  it('boots Claude Code from CLAUDE.md', () => {
    expect(bootFileFor('claude-code')).toEqual(['CLAUDE.md']);
  });

  it('writes instructions a reader can act on, not an empty heading', () => {
    setupAgentSkills('codex', false, { name: 'Ada', timezone: 'Europe/Rome', level: '' });
    const boot = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf-8');
    expect(boot).toContain('## Tutor');
    expect(boot.length).toBeGreaterThan(100);
  });

  // #350 review: the boot section named USER.md and tutor/progress.json at the project root,
  // while setup installs them under .tutor/. Every path it names must exist.
  it.each(['codex', 'claude-code', 'antigravity'])('%s: every workspace path in the boot section exists, project install', (platform) => {
    const bootFile = bootFileFor(platform)[0];
    const boot = fs.readFileSync(path.join(root, bootFile), 'utf-8');
    expect(boot).toContain('`.tutor/USER.md`');
    for (const p of ['.tutor/USER.md', '.tutor/tutor/progress.json', '.tutor/memory']) {
      expect(boot).toContain(p);
      expect(fs.existsSync(path.join(root, p))).toBe(true);
    }
    expect(boot).toContain('`.tutor/tutor/domains/<slug>/`');
    expect(boot).toMatch(/read-only/);
  });

  it('names absolute workspace paths for a global install', () => {
    vi.stubEnv('HOME', root);
    setupAgentSkills('codex', true, { name: 'Ada', timezone: 'Europe/Rome', level: '' });
    const ws = path.join(root, '.codex', 'tutor');
    const boot = fs.readFileSync(path.join(root, '.codex', 'AGENTS.md'), 'utf-8');
    expect(boot).toContain(`\`${ws}/USER.md\``);
    expect(fs.existsSync(path.join(ws, 'USER.md'))).toBe(true);
    expect(fs.existsSync(path.join(ws, 'tutor', 'progress.json'))).toBe(true);
    vi.unstubAllEnvs();
  });

  it('does not duplicate the section when run twice', () => {
    const opts = { name: 'Ada', timezone: 'Europe/Rome', level: '' };
    setupAgentSkills('codex', false, opts);
    setupAgentSkills('codex', false, opts);
    const boot = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf-8');
    expect(boot.match(/## Tutor/g)).toHaveLength(1);
  });

  // #325: a similarly named heading can belong to the user's own instructions.
  it('appends a Tutor section after a Tutorials heading', () => {
    fs.writeFileSync('AGENTS.md', '## Tutorials\r\nExisting instructions\r\n');

    bootFileFor('codex');

    expect(fs.readFileSync('AGENTS.md', 'utf8')).toMatch(/^## Tutorials\r\nExisting instructions\r\n[\s\S]+^## Tutor$/m);
  });

  it('recognizes an existing Tutor heading in a CRLF file', () => {
    const boot = '## Tutor  \r\nExisting instructions\r\n';
    fs.writeFileSync('AGENTS.md', boot);

    bootFileFor('codex');

    expect(fs.readFileSync('AGENTS.md', 'utf8')).toBe(boot);
  });

  it('seeds the profile from the template rather than leaving nothing', () => {
    setupAgentSkills('codex', false, { name: 'Ada', timezone: 'Europe/Rome', level: '' });
    expect(fs.readFileSync(path.join(root, '.tutor', 'USER.md'), 'utf-8')).toContain('Ada');
  });
});
