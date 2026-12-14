import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { setupOpenClawLike } from '../scripts/setup.js';

// #58: the gateway guides sent agents to the skill without saying how a lesson runs, resumes or
// ends there, and their scheduled prompts asked for a one-off lesson that read neither log.
// lesson-loop.md (#57) holds the method; each platform file has to lead to it.

const REPO = path.resolve('.');
const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf-8');
const GATEWAYS = ['openclaw', 'nemoclaw', 'nanoclaw', 'hermes'].map((p) => `platforms/agents/claws/${p}`);
// What an agent boots from, besides the skill. Hermes gets its SOUL.md and no AGENTS.md.
const BOOT_FILES = ['workspace/AGENTS.md', 'platforms/agents/claws/hermes/SOUL.md'];

describe.each([...GATEWAYS.map((p) => `${p}/README.md`), ...BOOT_FILES])('%s', (file) => {
  it.each(['references/lesson-loop.md', 'SKILL.md', 'learning.md', 'practice-feedback.md'])('refers to %s', (name) => {
    expect(read(file)).toContain(name);
  });

  it('tells the reader about skip and go deeper', () => {
    expect(read(file)).toMatch(/\bskip\b/i);
    expect(read(file)).toMatch(/go deeper/i);
  });

  it('does not send the agent to the unused tutor/curricula folder', () => {
    expect(read(file)).not.toContain('tutor/curricula');
  });
});

describe('platforms/agents/claws/hermes/SOUL.md', () => {
  it('leaves the directive rules to the loop instead of keeping a second table', () => {
    expect(read('platforms/agents/claws/hermes/SOUL.md')).not.toMatch(/^\| `(BLOCK|REVISIT|VARY|GOAL)/m);
  });
});

const scheduled = {
  openclaw: () => JSON.parse(read('platforms/agents/claws/openclaw/cron/jobs.template.json')).jobs[0].payload.message,
  nanoclaw: () => read('platforms/agents/claws/nanoclaw/README.md').match(/schedule_task\(\s*prompt: "([^"]+)"/)[1],
  hermes: () => read('platforms/agents/claws/hermes/README.md').match(/--prompt "([^"]+)"/)[1],
};

// A scheduled run is its own session, and the reply to it may land in another.
describe.each(Object.keys(scheduled))('the %s scheduled lesson', (platform) => {
  it('follows the loop, reads both logs and leaves a note for the session that gets the reply', () => {
    const prompt = scheduled[platform]();
    for (const part of ['lesson-loop.md', 'practice-feedback.md', 'learning.md', 'memory/']) expect(prompt).toContain(part);
    expect(prompt).toMatch(/only the opening message/);
  });
});

describe('running the commands in the guides', () => {
  let root;
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const block = (file, heading) => {
    const section = read(file).split(/^## /m).find((s) => s.startsWith(heading));
    return section.match(/```bash\n([\s\S]*?)```/)[1];
  };
  // A cut-down checkout beside a NanoClaw one: copying every shipped domain is not under test.
  const checkout = () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-gateway-'));
    const repo = path.join(root, 'opentutor');
    fs.cpSync(path.join(REPO, 'workspace', 'templates'), path.join(repo, 'workspace', 'templates'), { recursive: true });
    for (const f of ['workspace/IDENTITY.md', 'workspace/SOUL.md']) fs.copyFileSync(path.join(REPO, f), path.join(repo, f));
    fs.cpSync(path.join(REPO, 'skills', 'tutor', 'references'), path.join(repo, 'skills', 'tutor', 'references'), { recursive: true });
    fs.mkdirSync(path.join(root, 'nanoclaw', 'container', 'skills'), { recursive: true });
    fs.mkdirSync(path.join(root, 'nanoclaw', 'groups', 'main'), { recursive: true });
    return repo;
  };
  const sh = (script, cwd) => execFileSync('bash', ['-e', '-c', script], { cwd, env: { ...process.env, HOME: root }, stdio: 'pipe' });

  it('NanoClaw Step 2 succeeds on a fresh group folder', () => {
    const repo = checkout();
    sh(block('platforms/agents/claws/nanoclaw/README.md', 'Step 2'), repo);
    expect(fs.existsSync(path.join(root, 'nanoclaw', 'groups', 'main', 'tutor', 'progress.json'))).toBe(true);
  });

  // `cp -r dir existing-dir` nests a second copy, so the installed loop would never update.
  it.each([
    ['platforms/agents/claws/nanoclaw/README.md', 'Updating the skill', 'nanoclaw/container/skills/tutor'],
    ['platforms/agents/claws/hermes/README.md', 'Step 1', '.hermes/skills/tutor'],
  ])('%s: "%s" run twice overwrites the installed skill', (file, heading, installed) => {
    const repo = checkout();
    // The Hermes block offers a symlink as an alternative to the copy.
    const script = block(file, heading).split('# Or symlink')[0];
    sh(script, repo);
    sh(script, repo);
    expect(fs.existsSync(path.join(root, installed, 'references', 'lesson-loop.md'))).toBe(true);
    expect(fs.existsSync(path.join(root, installed, 'tutor'))).toBe(false);
  });

  it('NemoClaw points the borrowed cron template at its own folder', () => {
    const repo = checkout();
    fs.cpSync(path.join(REPO, 'platforms', 'agents', 'claws', 'openclaw', 'cron'), path.join(repo, 'platforms', 'agents', 'claws', 'openclaw', 'cron'), { recursive: true });
    sh(block('platforms/agents/claws/nemoclaw/README.md', 'Step 4'), repo);
    const jobs = fs.readFileSync(path.join(root, '.nemoclaw', 'cron', 'jobs.json'), 'utf-8');
    expect(jobs).toContain('~/.nemoclaw/skills/tutor/references/lesson-loop.md');
    expect(jobs).not.toContain('openclaw');
  });
});

describe.each(['openclaw', 'nemoclaw'])('what setup.js installs for %s', (platform) => {
  let home;
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('boots from a workspace guide whose lesson loop is in the installed skill', () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-gateway-setup-'));
    vi.spyOn(os, 'homedir').mockReturnValue(home);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const copy = fs.cpSync;
    vi.spyOn(fs, 'cpSync').mockImplementation((src, dst, options) =>
      copy(src, dst, { ...options, filter: (from) => path.basename(from) !== 'domains' }));

    setupOpenClawLike(platform, { name: 'Ada', timezone: 'Europe/Rome', level: '' });

    const root = path.join(home, `.${platform}`);
    const agents = fs.readFileSync(path.join(root, 'workspaces', 'tutor', 'AGENTS.md'), 'utf-8');
    expect(agents).toContain('`skills/tutor/references/lesson-loop.md`');
    expect(fs.existsSync(path.join(root, 'skills', 'tutor', 'references', 'lesson-loop.md'))).toBe(true);
  });
});
