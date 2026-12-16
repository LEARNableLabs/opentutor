#!/usr/bin/env node
/**
 * OpenTutor setup script
 * Usage: npx opentutor setup
 */

import { createInterface } from 'readline/promises';
import { stdin as input, stdout as output } from 'process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, '..');
const SKILL_DIR = path.join(REPO_ROOT, 'skills', 'tutor');
const ONBOARDING_SKILL_DIR = path.join(REPO_ROOT, 'skills', 'tutor-onboarding');
const WORKSPACE_TEMPLATE = path.join(REPO_ROOT, 'workspace');

// Created on first prompt, not at import: an open readline holds the event loop
// open, so importing this module would hang anything that isn't the CLI.
let rl;
const ask = (q) => (rl ??= createInterface({ input, output })).question(q);

// ─── helpers ────────────────────────────────────────────────────────────────

function copyDir(src, dst) {
  fs.cpSync(src, dst, { recursive: true, force: true });
}

function copyFileIfMissing(src, dst) {
  try {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL);
    return true;
  } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  }
}

function expandHome(p) {
  return p.replace(/^~/, os.homedir());
}

function appendIfMissing(file, marker, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) {
    if (marker.test(fs.readFileSync(file, 'utf-8'))) return false;
    fs.appendFileSync(file, '\n' + content);
  } else {
    fs.writeFileSync(file, content);
  }
  return true;
}

function tick(msg) { console.log(`  ✓ ${msg}`); }
function warn(msg) { console.log(`  ⚠ ${msg}`); }
function fail(msg) { console.log(`  ✗ ${msg}`); }

// The boot section names the installed workspace, relative to the boot file, so the agent
// reads the student's real profile and progress rather than guessing where they are (#350).
// It also routes runtime state out of the shipped curricula, which a reinstall overwrites.
export function tutorBootMd(ws) {
  return `
## Tutor

You are a personalized tutor. Your workspace is \`${ws}/\`. At the start of every session:

1. Read your \`tutor\` skill (SKILL.md) — teaching methodology
2. Read \`${ws}/USER.md\` — who you're teaching
3. Read \`${ws}/tutor/progress.json\` — current learning state
4. Read \`${ws}/memory/YYYY-MM-DD.md\` (today + yesterday) for recent context

Write everything a student changes inside \`${ws}/\`: a topic's \`learning.md\` and
\`practice-feedback.md\` go in \`${ws}/tutor/domains/<slug>/\`, and lesson completion in
\`${ws}/tutor/progress.json\`. The curricula in the skill's \`domains/\` folder are read-only.

Never narrate your boot-up. Use these files silently and jump straight into the conversation.
`;
}

// ─── workspace installer ─────────────────────────────────────────────────────

function installWorkspace(dir, { includeAgentsMd = false, overrides = {}, student = {} } = {}) {
  const files = ['IDENTITY.md', 'SOUL.md'];
  if (includeAgentsMd) files.push('AGENTS.md');

  for (const file of files) {
    const src = overrides[file] ?? path.join(WORKSPACE_TEMPLATE, file);
    const copied = copyFileIfMissing(
      src,
      path.join(dir, file),
    );
    if (copied) tick(`${file} → ${path.join(dir, file)}`);
    else warn(`${file} already exists, skipped`);
  }

  // USER.md — pre-fill with student info if provided
  const userDst = path.join(dir, 'USER.md');
  if (!fs.existsSync(userDst)) {
    const name = student.name || '';
    const timezone = student.timezone || '';
    const level = student.level || '';
    const levelDisplay = level || '_(middle school / high school / undergrad / grad / PhD / professional / self-taught)_';
    const content = `# USER.md - About Your Student

- **Name:** ${name}
- **What to call them:** ${name}
- **Timezone:** ${timezone}
- **Educational level:** ${levelDisplay}
- **Notes:**

## Context

_(Fill this in as you learn about the student — interests, background, learning style, what motivates them.)_
`;
    fs.writeFileSync(userDst, content);
    tick(`USER.md → ${userDst}${name ? ` (${name}, ${timezone})` : ''}`);
  } else {
    warn('USER.md already exists, skipped');
  }

  fs.mkdirSync(path.join(dir, 'tutor', 'curricula'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'memory'), { recursive: true });

  const copied = copyFileIfMissing(
    path.join(WORKSPACE_TEMPLATE, 'templates', 'progress.json'),
    path.join(dir, 'tutor', 'progress.json'),
  );
  if (copied) tick(`progress.json → ${path.join(dir, 'tutor', 'progress.json')}`);
}

// ─── platform setups ─────────────────────────────────────────────────────────

export function setupAgentSkills(platformId, isGlobal, student) {
  // Each agent boots from its own file. Writing Codex's instructions into
  // CLAUDE.md installed the skill correctly and then never booted it.
  const dirs = {
    'claude-code': ['.claude',  path.join(os.homedir(), '.claude'), 'CLAUDE.md'],
    'codex':       ['.codex',   path.join(os.homedir(), '.codex'),  'AGENTS.md'],
    // Antigravity (agy) reads project skills from .agents/skills and boots from AGENTS.md (#350).
    // Project installs only: no user-wide location has been verified.
    'antigravity': ['.agents',  null,                               'AGENTS.md'],
  };
  const [projectDir, globalDir, bootFile] = dirs[platformId];
  if (isGlobal && !globalDir) throw new Error(`${platformId} supports project installs only`);
  // #325: project setup from the checkout can edit the maintainer's boot file.
  if (!isGlobal && process.cwd() === REPO_ROOT) {
    warn(`Project setup in the OpenTutor checkout can modify the tracked ${bootFile} file.`);
  }
  const baseDir = isGlobal ? globalDir : path.join(process.cwd(), projectDir);

  const skillDst = path.join(baseDir, 'skills', 'tutor');
  copyDir(SKILL_DIR, skillDst);
  tick(`skill → ${skillDst}`);
  const onboardingSkillDst = path.join(baseDir, 'skills', 'tutor-onboarding');
  copyDir(ONBOARDING_SKILL_DIR, onboardingSkillDst);
  tick(`onboarding skill → ${onboardingSkillDst}`);

  const wsDir = isGlobal
    ? path.join(baseDir, 'tutor')
    : path.join(process.cwd(), '.tutor');
  installWorkspace(wsDir, { student });

  const bootPath = isGlobal
    ? path.join(baseDir, bootFile)
    : path.join(process.cwd(), bootFile);
  // Relative in a project, where the agent starts beside the boot file; absolute for a global
  // install, whose boot file is read from whatever folder the agent starts in.
  const ws = isGlobal ? wsDir : path.relative(path.dirname(bootPath), wsDir).split(path.sep).join('/');
  // #325: a Tutorials heading belongs to the user, and existing Tutor headings can use CRLF.
  const added = appendIfMissing(bootPath, /^## Tutor[ \t]*\r?$/m, tutorBootMd(ws));
  if (added) tick(`boot instructions → ${bootPath}`);
  else warn(`tutor section already in ${bootPath}, skipped`);
}

export function setupOpenClawLike(platformId, student) {
  const root = path.join(os.homedir(), `.${platformId}`);

  const skillDst = path.join(root, 'skills', 'tutor');
  copyDir(SKILL_DIR, skillDst);
  tick(`skill → ${skillDst}`);
  const onboardingSkillDst = path.join(root, 'skills', 'tutor-onboarding');
  copyDir(ONBOARDING_SKILL_DIR, onboardingSkillDst);
  tick(`onboarding skill → ${onboardingSkillDst}`);

  const wsDst = path.join(root, 'workspaces', 'tutor');
  const ocSoul = path.join(REPO_ROOT, 'platforms', 'agents', 'claws', 'openclaw', 'SOUL.md');
  installWorkspace(wsDst, {
    includeAgentsMd: true,
    overrides: fs.existsSync(ocSoul) ? { 'SOUL.md': ocSoul } : {},
    student,
  });

  registerTutorAgent(path.join(root, `${platformId}.json`), wsDst);
}

function registerTutorAgent(configFile, workspace) {
  const agent = {
    id: 'tutor',
    name: 'OpenTutor',
    skills: ['tutor', 'tutor-onboarding'],
    workspace,
    model: { primary: 'anthropic/claude-opus-4-6' },
  };

  // #317 — only a missing file may be treated as empty. Writing after any other
  // failure replaces the user's whole config (gateway, channel tokens) with ours.
  let config = {};
  let problem;
  try {
    config = JSON.parse(fs.readFileSync(configFile, 'utf-8'));
    if (config === null || typeof config !== 'object' || Array.isArray(config)) {
      problem = 'it does not hold a JSON object';
    }
  } catch (e) {
    // The parser's message quotes the file, which holds tokens: never print it.
    if (e.code !== 'ENOENT') problem = e.code ?? 'it is not plain JSON';
  }
  if (problem) {
    warn(`Could not use ${configFile} (${problem}), left unchanged. Tutor agent NOT registered.`);
    console.log('  Merge this into it by hand (if a tutor agent is already listed, add "tutor-onboarding" to its skills):');
    const snippet = {
      agents: { list: [agent] },
      tools: { web: { search: { enabled: true }, fetch: { enabled: true } } },
    };
    console.log(`\n${JSON.stringify(snippet, null, 2)}`);
    return;
  }

  config.agents ??= {};
  config.agents.list ??= [];

  const existingTutor = config.agents.list.find((a) => a.id === 'tutor');
  if (!existingTutor) {
    config.agents.list.push(agent);
    config.tools ??= {};
    config.tools.web ??= {};
    config.tools.web.search ??= { enabled: true };
    config.tools.web.fetch ??= { enabled: true };

    writeConfig(configFile, config);
    tick(`agent registered → ${configFile}`);
  } else {
    existingTutor.skills ??= [];
    if (!existingTutor.skills.includes('tutor-onboarding')) {
      existingTutor.skills.push('tutor-onboarding');
      writeConfig(configFile, config);
      tick(`onboarding skill registered → ${configFile}`);
    } else {
      warn(`tutor agent already in ${configFile}, skipped`);
    }
  }
}

// Backstop for the cases the checks above do not foresee: a hand-edited config
// is always recoverable from <file>.bak (#317).
function writeConfig(file, config) {
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
}

async function setupNanoClaw(student) {
  let ncRoot = process.cwd();
  if (!fs.existsSync(path.join(ncRoot, 'container', 'skills'))) {
    const raw = await ask('  Path to your NanoClaw project root: ');
    ncRoot = expandHome(raw.trim());
    if (!fs.existsSync(path.join(ncRoot, 'container', 'skills'))) {
      fail(`container/skills/ not found in ${ncRoot}`);
      return;
    }
  }

  const skillDst = path.join(ncRoot, 'container', 'skills', 'tutor');
  copyDir(SKILL_DIR, skillDst);
  tick(`skill → ${skillDst}`);
  const onboardingSkillDst = path.join(ncRoot, 'container', 'skills', 'tutor-onboarding');
  copyDir(ONBOARDING_SKILL_DIR, onboardingSkillDst);
  tick(`onboarding skill → ${onboardingSkillDst}`);

  const groupRaw = await ask('  Group folder to install workspace into? [main] ');
  const group = groupRaw.trim() || 'main';
  const groupDir = path.join(ncRoot, 'groups', group);

  if (!fs.existsSync(groupDir)) {
    fail(`groups/${group}/ not found`);
    console.log('  Create the group folder and re-run setup.');
    return;
  }

  installWorkspace(groupDir, { student });

  console.log('\n  The skill will be synced into the container on next spawn — no restart needed.');
}

// ─── main ─────────────────────────────────────────────────────────────────────

const PLATFORMS = [
  { id: 'claude-code', name: 'Claude Code', hasScope: true,  run: (isGlobal, student) => setupAgentSkills('claude-code', isGlobal, student) },
  { id: 'codex',       name: 'Codex',       hasScope: true,  run: (isGlobal, student) => setupAgentSkills('codex', isGlobal, student) },
  { id: 'antigravity', name: 'Antigravity', hasScope: false, run: (_ig, student) => setupAgentSkills('antigravity', false, student) },
  { id: 'openclaw',   name: 'OpenClaw',    hasScope: false, run: (_ig, student) => setupOpenClawLike('openclaw', student) },
  { id: 'nemoclaw',   name: 'NemoClaw',    hasScope: false, run: (_ig, student) => setupOpenClawLike('nemoclaw', student) },
  { id: 'nanoclaw',   name: 'NanoClaw',    hasScope: false, run: (_ig, student) => setupNanoClaw(student) },
];

async function main() {
  console.log('\nOpenTutor Setup\n');

  PLATFORMS.forEach((p, i) => console.log(`  ${i + 1}. ${p.name}`));
  console.log(`  ${PLATFORMS.length + 1}. All`);

  const raw = await ask('\nPlatform: ');
  const str = raw.trim().toLowerCase();

  let selected = [];
  if (str === 'all' || str === String(PLATFORMS.length + 1)) {
    selected = [...PLATFORMS];
  } else {
    selected = str
      .split(',')
      .map((s) => parseInt(s.trim()) - 1)
      .filter((n) => n >= 0 && n < PLATFORMS.length)
      .map((n) => PLATFORMS[n]);
  }

  if (!selected.length) {
    console.log('\nNothing selected. Exiting.');
    rl?.close();
    return;
  }

  let isGlobal = true;
  if (selected.some((p) => p.hasScope)) {
    const scopeRaw = await ask('\nScope — global or project? [global] ');
    isGlobal = !scopeRaw.trim().toLowerCase().startsWith('p');
  }

  // Ask for student info upfront
  console.log('\n── Student Info ─────────────────────────');
  const nameRaw = await ask('  Your name: ');
  const tzRaw = await ask('  Your timezone (e.g. America/New_York): ');
  const levelRaw = await ask('  Educational level (e.g. undergrad, PhD, self-taught) [optional]: ');
  const student = {
    name: nameRaw.trim(),
    timezone: tzRaw.trim(),
    level: levelRaw.trim() || '',
  };

  for (const platform of selected) {
    console.log(`\n── ${platform.name} ${'─'.repeat(40 - platform.name.length)}`);
    await platform.run(isGlobal, student);
  }

  console.log('\n══════════════════════════════');
  console.log('OpenTutor setup complete.');
  console.log('══════════════════════════════\n');
  rl?.close();
}

// #325: npm links the bin by symlink, while Node loads the module by its real path.
if (process.argv[1] && fs.existsSync(process.argv[1])
    && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('\nSetup failed:', err.message);
    rl?.close();
    process.exit(1);
  });
}
