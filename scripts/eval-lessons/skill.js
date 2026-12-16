// #297: Run the portable tutor against files and a headless agent, without loading lessonTurn.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lessonLinks } from '../../lib/core/links.js';

/** The completions key of a course revision: the slug for "1", <slug>@<revision> otherwise (#336). */
export const courseKey = (slug, revision = '1') => (String(revision) === '1' ? slug : `${slug}@${revision}`);

export const MAX_AGENT_TURNS = 16;
const DONE = '<lesson-complete />';
const INSTRUCTIONS = [
  'Act as the tutor described in skills/tutor/SKILL.md. Read that file and follow its references and topic routing.',
  'The student workspace is workspace/. Read the existing profile and progress and use the shipped domain for the requested topic.',
  'Write student state only under workspace/. Treat skills/ as read-only.',
  'The input is the conversation so far as JSON. Continue from the last student message. Return only the next student-facing tutor reply.',
  `After closing this one lesson or review, put ${DONE} on its own last line so the caller knows to stop.`,
].join('\n');

// Only system runtimes and the configuration needed for DNS and TLS are visible by default.
const RUNTIME_PATHS = [
  '/usr/bin', '/usr/lib', '/usr/lib64', '/bin', '/lib', '/lib64',
  '/etc/ld.so.cache', '/etc/nsswitch.conf', '/etc/hosts', '/etc/resolv.conf',
  '/etc/ssl/certs', '/usr/share/ca-certificates', '/etc/pki/tls/certs', '/etc/pki/ca-trust/extracted',
];
const AUTH_VARS = ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'];

function hostCredentials() {
  const dirs = [process.env.CLAUDE_CONFIG_DIR, path.join(os.homedir(), '.claude'), '/'].filter(Boolean);
  return dirs.map((dir) => path.join(dir, '.credentials.json')).find((file) => fs.existsSync(file));
}

function findExecutable(command) {
  const candidates = command.includes('/') ? [command] :
    (process.env.PATH || '/usr/bin:/bin').split(':').map((dir) => path.join(dir, command));
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return fs.realpathSync(candidate);
    } catch {
      // Keep searching PATH.
    }
  }
}

function credentialStrings(value) {
  if (typeof value === 'string') return value ? [value] : [];
  return value && typeof value === 'object' ? Object.values(value).flatMap(credentialStrings) : [];
}

function scrubber(secrets) {
  const forms = new Set(secrets.flatMap((secret) => [secret, JSON.stringify(secret).slice(1, -1)]));
  if (!forms.size) return (output) => output;
  const pattern = [...forms].sort((a, b) => b.length - a.length)
    .map((secret) => secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const credentials = new RegExp(pattern, 'g');
  return (output) => output.replace(credentials, '[redacted]');
}

function cliError(err, stdout, stderr) {
  if (err.killed) return new Error('Skill CLI timed out');
  if (err.code === 'ENOENT') return new Error('Skill CLI could not start Bubblewrap');
  const status = Number.isInteger(err.code) ? ` (${err.code})` : '';
  const login = [stderr, stdout].some((output) => /^Not logged in\b/i.test(output.trimStart()));
  // Raw diagnostics can contain unknown credentials, including newly refreshed tokens.
  return new Error(`Skill CLI failed${status}${login ? ': Not logged in · Please run /login' : ''}`);
}

export function createSkillAgent(command = process.env.OPENTUTOR_EVAL_SKILL_COMMAND) {
  let argv = [
    'claude', '-p', '--append-system-prompt', INSTRUCTIONS,
    '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config',
    '--tools', 'Read,Glob,Grep,Edit,Write', '--permission-mode', 'acceptEdits',
    '--max-turns', String(MAX_AGENT_TURNS),
  ];
  const invalidCommand = 'OPENTUTOR_EVAL_SKILL_COMMAND must be a JSON array of command and arguments';
  if (command !== undefined) {
    try { argv = JSON.parse(command); } catch { throw new Error(invalidCommand); }
  }
  if (!Array.isArray(argv) || !argv[0] || argv.some((arg) => typeof arg !== 'string' || arg.includes('\0'))) {
    throw new Error(invalidCommand);
  }

  return async ({ cwd, conversation }) => {
    const launcher = findExecutable('bwrap');
    if (!launcher) throw new Error('Skill CLI could not start Bubblewrap');
    const executable = findExecutable(argv[0]);
    if (!executable) throw new Error('Skill CLI executable was not found or is not executable');
    const auth = Object.fromEntries(AUTH_VARS.filter((name) => process.env[name]).map((name) => [name, process.env[name]]));
    const secrets = Object.values(auth);
    const mounts = RUNTIME_PATHS.flatMap((dir) => ['--ro-bind-try', dir, dir]);
    const inRuntime = RUNTIME_PATHS.some((dir) => executable.startsWith(dir + '/'));
    const commandPath = inRuntime ? executable : path.join('/agent-bin', path.basename(argv[0]));
    if (!inRuntime) mounts.push('--ro-bind', executable, commandPath);
    if (commandPath !== '/agent-bin/node') mounts.push('--ro-bind', process.execPath, '/agent-bin/node');
    let command = [commandPath, ...argv.slice(1)];
    let staging;
    try {
      const source = !secrets.length && path.basename(argv[0]) === 'claude' && hostCredentials();
      if (source) {
        const contents = fs.readFileSync(source, 'utf8');
        try {
          secrets.push(contents, ...credentialStrings(JSON.parse(contents)));
        } catch {
          throw new Error('Skill CLI login file is not valid JSON');
        }
        // Keep the host copy outside the case and mount only the file, read-only.
        staging = fs.mkdtempSync(path.join(path.dirname(cwd), 'ot-eval-login-'));
        const copied = path.join(staging, 'credentials.json');
        fs.writeFileSync(copied, contents, { mode: 0o600 });
        mounts.push('--ro-bind', copied, '/agent-login');
        // The CLI may refresh its login in the private sandbox home.
        command = ['/bin/sh', '-c', 'umask 077; cp /agent-login "$CLAUDE_CONFIG_DIR/.credentials.json" && exec "$@"', 'skill-agent', ...command];
      }
      const redact = scrubber(secrets);
      const input = JSON.stringify(conversation);
      return await new Promise((resolve, reject) => {
        const child = execFile(launcher, [
          ...mounts, '--dev', '/dev', '--proc', '/proc', '--unshare-pid', '--unshare-ipc',
          '--die-with-parent', '--new-session', '--bind', cwd, '/case',
          '--ro-bind', path.join(cwd, 'skills'), '/case/skills',
          '--tmpfs', '/agent', '--dir', '/agent/tmp', '--dir', '/agent/.claude', '--symlink', '/agent/tmp', '/tmp',
          '--remount-ro', '/', '--chdir', '/case', '--', ...command,
        ], {
          cwd, timeout: 120_000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024,
          env: {
            ...auth, PATH: '/agent-bin:/usr/bin:/bin', LANG: 'C.UTF-8', HOME: '/agent',
            TMPDIR: '/agent/tmp', OPENTUTOR_DATA_DIR: '/case/workspace', CLAUDE_CONFIG_DIR: '/agent/.claude',
            XDG_CACHE_HOME: '/agent/cache', XDG_CONFIG_HOME: '/agent/config',
            XDG_DATA_HOME: '/agent/data', XDG_STATE_HOME: '/agent/state',
          },
        }, (err, stdout, stderr) => {
          if (err) reject(cliError(err, stdout, stderr));
          else resolve(redact(stdout));
        });
        child.stdin.on('error', () => {});
        child.stdin.end(input);
      });
    } finally {
      if (staging) fs.rmSync(staging, { recursive: true, force: true });
    }
  };
}

function seedWorkspace(dir, source, entry) {
  const skills = path.join(source, 'skills');
  const domains = path.join(skills, 'tutor', 'domains');
  const domain = path.join(domains, entry.topic);
  // Other topics are irrelevant to this case, and copying them multiplies disk use by the case count.
  fs.cpSync(skills, path.join(dir, 'skills'), {
    recursive: true,
    filter: (file) => !file.startsWith(domains + path.sep) || file === domain || file.startsWith(domain + path.sep),
  });
  const workspace = path.join(dir, 'workspace');
  const tutor = path.join(workspace, 'tutor');
  fs.mkdirSync(tutor, { recursive: true });
  const templates = path.join(source, 'workspace', 'templates');
  const profile = fs.readFileSync(path.join(templates, 'USER.md'), 'utf8');
  fs.writeFileSync(path.join(workspace, 'USER.md'), profile.replace(/^- \*\*Name:\*\*.*$/m, '- **Name:** Sam'));
  const progress = JSON.parse(fs.readFileSync(path.join(templates, 'progress.json'), 'utf8'));
  fs.writeFileSync(path.join(tutor, 'progress.json'), JSON.stringify({ ...progress, active_topics: [entry.topic] }));
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), INSTRUCTIONS + '\n');

  const curriculum = JSON.parse(fs.readFileSync(path.join(dir, 'skills', 'tutor', 'domains', entry.topic, 'curriculum.json'), 'utf8'));
  const day = (lesson) => lesson.day || lesson.lesson;
  const prior = curriculum.lessons.filter((lesson) => day(lesson) < entry.lesson);
  const next = curriculum.lessons.find((lesson) => day(lesson) >= entry.lesson && lesson.status !== 'completed');
  if (day(next || {}) !== entry.lesson) throw new Error(`${entry.topic} has no lesson ${entry.lesson} to start at`);
  const date = new Date().toISOString().slice(0, 10);
  const completed = Object.fromEntries(prior.map((lesson) => [day(lesson), { date, engagement: 'correct' }]));
  // #336: a rebuilt course counts its lessons under <slug>@<revision>, and its directives name it.
  const revision = curriculum.revision == null ? '1' : String(curriculum.revision);
  fs.writeFileSync(path.join(tutor, 'completions.json'), JSON.stringify({ [courseKey(entry.topic, revision)]: completed }));
  if (entry.state !== 'first') {
    const directive = entry.state === 'block' ? '**BLOCK** [critical]' : '**REVISIT** [high]';
    const state = path.join(tutor, 'domains', entry.topic);
    fs.mkdirSync(state, { recursive: true });
    const header = `Updated: ${date}\n${revision === '1' ? '' : `Revision: ${revision}\n`}`;
    fs.writeFileSync(path.join(state, 'practice-feedback.md'), `# Practice Feedback\n${header}\n## Directives\n- ${directive}: ${entry.priorConcept} — set up by the lesson eval\n`);
  }
  return { ...next, courseKey: courseKey(entry.topic, revision) };
}

/**
 * A lesson is scored as the one the case names only if the tutor recorded that one: a tutor that
 * read the wrong course key would start, and end, another lesson (#338). A review records none.
 */
function checkLessonRecorded(dir, entry, key, review) {
  const file = path.join(dir, 'workspace', 'tutor', 'completions.json');
  const course = (fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8'))[key]) || {};
  const after = Object.keys(course).map(Number).filter((n) => n >= entry.lesson);
  if (review) {
    if (after.length) throw new Error(`The skill tutor recorded lesson ${after.join(', ')} during a review of ${entry.topic}`);
    return;
  }
  if (!after.includes(entry.lesson)) {
    throw new Error(`The skill tutor did not record ${entry.topic} lesson ${entry.lesson}${after.length ? ` (it recorded ${after.join(', ')})` : ''}`);
  }
}

export async function teachSkill({ tree, entry, dir, result, agent, reply, maxTurns }) {
  const lesson = seedWorkspace(dir, tree.dir, entry);
  const review = entry.state === 'block';
  result.title = review ? `Review: ${entry.priorConcept}` : lesson.title;
  result.concepts = review ? [entry.priorConcept] : lesson.concepts;
  result.resources = review ? [] : lessonLinks(lesson.resources);
  result.misconception = entry.misconception;
  result.misconceptionSource = 'lesson set';

  const start = { role: 'student', text: `I'd like my next lesson in ${entry.topic}.` };
  // The opener is one CLI invocation, followed by at most maxTurns student replies and tutor invocations.
  for (let turn = 0; turn <= maxTurns; turn++) {
    const response = (await agent({ cwd: dir, conversation: [start, ...result.transcript] })).trim();
    const ended = response.split('\n').at(-1) === DONE;
    const text = ended ? response.slice(0, -DONE.length).trimEnd() : response;
    if (!text) throw new Error('The skill tutor said nothing');
    result.transcript.push({ role: 'tutor', text });
    if (ended) {
      result.ended = true;
      checkLessonRecorded(dir, entry, lesson.courseKey, review);
      return;
    }
    if (turn < maxTurns) result.transcript.push({ role: 'student', text: await reply() });
  }
  result.warnings.push(`Skill lesson reached the ${maxTurns}-answer limit without ending`);
}
