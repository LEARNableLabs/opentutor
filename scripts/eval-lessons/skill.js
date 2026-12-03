// #297: Run the portable tutor against files and a headless agent, without loading lessonTurn.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lessonLinks } from '../../lib/core/links.js';

export const MAX_AGENT_TURNS = 16;
const DONE = '<lesson-complete />';
const INSTRUCTIONS = [
  'Act as the tutor described in skills/tutor/SKILL.md. Read that file and follow its references and topic routing.',
  'The student workspace is workspace/. Read the existing profile and progress and use the shipped domain for the requested topic.',
  'Write student state only under workspace/. Treat skills/ as read-only.',
  'The input is the conversation so far as JSON. Continue from the last student message. Return only the next student-facing tutor reply.',
  `After closing this one lesson or review, put ${DONE} on its own last line so the caller knows to stop.`,
].join('\n');

// #297: The case's empty config directory holds no login, so `claude -p` printed "Not logged in".
// An API key in the environment needs nothing more; otherwise the host's login file is copied in
// for the one case and removed after it. Its contents are never read here, only copied.
function hostCredentials() {
  const dirs = [process.env.CLAUDE_CONFIG_DIR, path.join(os.homedir(), '.claude'), '/'].filter(Boolean);
  return dirs.map((dir) => path.join(dir, '.credentials.json')).find((file) => fs.existsSync(file));
}

// #297: The first line of the CLI's own output says why it failed ("Not logged in"). Anything that
// looks like a key or token is removed first, and the line is cut short.
export function redactedReason(...outputs) {
  const secret = process.env.ANTHROPIC_API_KEY;
  for (const output of outputs) {
    let line = String(output || '').split('\n').map((l) => l.trim()).find(Boolean);
    if (!line) continue;
    if (secret) line = line.split(secret).join('[redacted]');
    line = line
      .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}/g, '[redacted]')
      .replace(/\b(Bearer|Basic)\s+\S+/gi, '$1 [redacted]')
      .replace(/\b([\w.-]*(?:key|token|secret|password|authorization)[\w.-]*)(\s*[=:]\s*)\S+/gi, '$1$2[redacted]')
      .replace(/[A-Za-z0-9_+/=.-]{32,}/g, '[redacted]');
    return line.length > 160 ? `${line.slice(0, 160)}…` : line;
  }
  return '';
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

  return ({ cwd, conversation }) => new Promise((resolve, reject) => {
    // #297: cwd alone cannot contain absolute paths, symlinks or child processes.
    // Give even a replacement CLI the same read-only host and one writable case directory.
    const home = path.join(cwd, '.agent');
    const tmp = path.join(home, 'tmp');
    fs.mkdirSync(tmp, { recursive: true });
    const config = path.join(home, '.claude');
    const copied = path.join(config, '.credentials.json');
    const cleanup = () => fs.rmSync(copied, { force: true });
    if (!process.env.ANTHROPIC_API_KEY && path.basename(argv[0]) === 'claude') {
      const source = hostCredentials();
      if (source) {
        fs.mkdirSync(config, { recursive: true, mode: 0o700 });
        fs.copyFileSync(source, copied);
        fs.chmodSync(copied, 0o600);
      }
    }
    const child = execFile('bwrap', [
      '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--unshare-pid', '--unshare-ipc',
      '--die-with-parent', '--new-session', '--bind', cwd, cwd,
      '--ro-bind', path.join(cwd, 'skills'), path.join(cwd, 'skills'),
      '--chdir', cwd, '--', ...argv,
    ], {
      cwd, timeout: 120_000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024,
      env: {
        ...process.env, HOME: home, TMPDIR: tmp, TMP: tmp, TEMP: tmp,
        OPENTUTOR_DATA_DIR: path.join(cwd, 'workspace'),
        CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
        XDG_CACHE_HOME: path.join(home, 'cache'), XDG_CONFIG_HOME: path.join(home, 'config'),
        XDG_DATA_HOME: path.join(home, 'data'), XDG_STATE_HOME: path.join(home, 'state'),
      },
    }, (err, stdout, stderr) => {
      cleanup();
      if (err) {
        // Model diagnostics and execFile errors can include prompts or credentials.
        const reason = err.killed ? 'timed out' : err.code === 'ENOENT' ? 'could not start Bubblewrap' : `failed (${err.code || err.signal})`;
        const why = err.killed || err.code === 'ENOENT' ? '' : redactedReason(stderr, stdout);
        reject(new Error(`Skill CLI ${reason}${why ? `: ${why}` : ''}`));
      } else resolve(stdout);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(conversation));
  });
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
  fs.writeFileSync(path.join(tutor, 'completions.json'), JSON.stringify({ [entry.topic]: completed }));
  if (entry.state !== 'first') {
    const directive = entry.state === 'block' ? '**BLOCK** [critical]' : '**REVISIT** [high]';
    const state = path.join(tutor, 'domains', entry.topic);
    fs.mkdirSync(state, { recursive: true });
    fs.writeFileSync(path.join(state, 'practice-feedback.md'), `# Practice Feedback\n\n## Directives\n- ${directive}: ${entry.priorConcept} — set up by the lesson eval\n`);
  }
  return next;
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
      return;
    }
    if (turn < maxTurns) result.transcript.push({ role: 'student', text: await reply() });
  }
  result.warnings.push(`Skill lesson reached the ${maxTurns}-answer limit without ending`);
}
