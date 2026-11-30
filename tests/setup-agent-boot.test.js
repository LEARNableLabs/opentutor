import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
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

  it('seeds the profile from the template rather than leaving nothing', () => {
    setupAgentSkills('codex', false, { name: 'Ada', timezone: 'Europe/Rome', level: '' });
    expect(fs.readFileSync(path.join(root, '.tutor', 'USER.md'), 'utf-8')).toContain('Ada');
  });
});
