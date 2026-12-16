#!/usr/bin/env node
/**
 * OpenTutor Web — standalone web interface.
 * Serves a minimal UI for interacting with the tutor without Telegram.
 *
 * Usage: npm run web
 */

import http from 'http';
import { accountHandler } from '../../api/account.js';
import { parentHandler } from '../../api/_lib/parent.js';
import { openrouterHandler } from '../../api/_lib/openrouter.js';
import { demoHandler } from '../../api/_lib/demo.js';
import { adapterFor, turnText, KeyRequired } from '../../lib/core/llm-access.js';
import { RequestError } from '../../lib/core/errors.js';
import { publicCatalog } from '../../lib/core/catalog.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { issueStudentToken } from '../../lib/core/student-auth.js';
import { TutorStore } from '../../lib/core/store.js';
import { addTopic } from '../../lib/core/topic-service.js';
import { readTopicBuild, buildSummary, listTopicBuilds } from '../../lib/core/topic-builds.js';
import { startLocalBuildWorker } from '../../lib/core/local-build-worker.js';
import { readCostReport } from '../../lib/core/cost-report.js';
import { readChatReports, reportChatReply } from '../../lib/core/chat-reports.js';
import { readLearningReport } from '../../lib/core/learning-report.js';
import { progressView } from '../../lib/core/progress-stats.js';
import { lessonTurn } from '../../lib/core/lesson-turn.js';
import { FAL_MEDIA_CSP } from '../../lib/media/fal.js';
import { visualProvider } from '../../lib/media/index.js';
import { chatTurn } from '../../api/chat.js';
import { onboardTurn } from '../../api/onboard.js';
import { authenticateRequest, authFailure } from '../../api/_lib/auth.js';
import { userView } from '../../lib/core/welcome.js';
import { learnerRequest } from '../../lib/core/learner-record.js';
import { preferencesRequest } from '../../lib/core/onboarding-profile.js';
import { pushRequest, sendDueReminders, webPushSender } from '../../lib/core/review-reminders.js';
import { dailyGreeting } from '../../lib/core/greeting.js';
import { checkAdmin, adminFailure, adminSessionAction, handleAdminSession } from '../../api/_lib/admin-auth.js';
import { listStudents, findStudent, provisionStudent, decommissionStudent, reenableAccount } from '../../lib/core/students.js';
import { createAdapterFromEnv, createPipelineAdapterFromEnv, describeAdapter } from '../../lib/adapters/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

// ── Config ──────────────────────────────────────────────────

const PORT = process.env.OPENTUTOR_PORT || 3000;
const HOST = process.env.OPENTUTOR_HOST || 'localhost';

// ── State & adapters ────────────────────────────────────────

const state = new TutorStore(ROOT);
const parent = parentHandler({ getStore: async () => state });
const chatAdapter = createAdapterFromEnv();
const pipelineAdapter = createPipelineAdapterFromEnv();

// Load skill files
const skills = loadSkillFiles();
const buildWorker = startLocalBuildWorker({ state, adapter: pipelineAdapter, skills });

function loadSkillFiles() {
  const files = new Map();
  const load = (key, filePath) => {
    try { files.set(key, fs.readFileSync(filePath, 'utf-8')); }
    catch { /* optional */ }
  };

  const skillsDir = path.join(ROOT, 'skills', 'tutor');
  const refs = path.join(skillsDir, 'references');
  load('domain-template', path.join(skillsDir, 'templates', 'domain-template.md'));
  load('curriculum-format', path.join(refs, 'curriculum-format.md'));
  load('teaching-method', path.join(refs, 'teaching-method.md'));
  load('lesson-delivery', path.join(refs, 'lesson-delivery.md'));
  load('source-verification', path.join(refs, 'source-verification.md'));
  load('onboarding', path.join(refs, 'onboarding.md')); // as the Vercel route does (#223)
  return files;
}

// ── HTTP server ─────────────────────────────────────────────

const MIME = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

// #172: the same headers vercel.json sends. No other site may frame a page, a
// response is never sniffed into another type, and a referrer carries no path.
// #468: KaTeX emits style attributes for layout while scripts remain same-origin.
// #54: Only the video provider needs the browser to contact fal.
const mediaSources = visualProvider() === 'fal-video' ? `'self' ${FAL_MEDIA_CSP}` : "'self'";
const SECURITY_HEADERS = {
  'Content-Security-Policy': `default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: https://upload.wikimedia.org; media-src ${mediaSources}; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; connect-src 'self' https://en.wikipedia.org https://export.arxiv.org; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

const server = http.createServer(async (req, res) => {
  const requestStartedAt = performance.now();
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  // #313: Node accepts targets that URL() rejects ('//', 'http://'). Thrown here,
  // in an async handler, that ended the process for every user.
  let url;
  try { url = new URL(req.url, `http://${HOST}:${PORT}`); }
  catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    return res.end('Bad request');
  }

  // API routes
  if (url.pathname.startsWith('/api/')) {
    return handleAPI(req, res, url, requestStartedAt);
  }

  // Static files (served from root public/)
  let filePath = path.join(ROOT, 'public', url.pathname === '/' ? 'index.html' : url.pathname);
  const ext = path.extname(filePath);

  try {
    const content = fs.readFileSync(filePath); // raw bytes — decoding as UTF-8 corrupts images
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain' });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
});
// #138: a whole request (headers and body) must arrive within a minute, not
// Node's default five, so an unfinished upload cannot hold its socket for long.
// This times receiving the request only; responses, streamed lessons included,
// are not affected.
server.requestTimeout = 60_000;

// ── Admin (#80) ─────────────────────────────────────────────
// The Vercel build serves these from api/admin/students.js. Both call the same
// functions in lib/core/students.js, the way the lesson route is shared.

async function handleAdmin(req, res, url) {
  const action = url.searchParams.get('action');
  if (url.pathname === '/api/admin/students' && adminSessionAction(action)) {
    return mountHandler(req, res, (request, response) => handleAdminSession(request, response, action), { readBody: action !== 'logout' });
  }
  const auth = checkAdmin(req);
  if (!auth.ok) {
    const { status, body } = adminFailure(auth);
    res.writeHead(status);
    return res.end(JSON.stringify(body));
  }

  if (url.pathname !== '/api/admin/students') {
    res.writeHead(404);
    return res.end(JSON.stringify({ error: 'Unknown admin endpoint' }));
  }

  const report = url.searchParams.get('view');
  if (['cost', 'learning', 'reports'].includes(report)) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'GET') return fail(res, 405, 'Method not allowed');
    try {
      if (report === 'reports') return json(res, await readChatReports(state));
      const readReport = report === 'learning' ? readLearningReport : readCostReport;
      return json(res, await readReport(state));
    } catch {
      if (report === 'reports') {
        console.error('[chat-report] Could not read reply reports.');
        return fail(res, 500, 'Could not load reply reports.');
      }
      if (report === 'learning') {
        console.error('[learning-events] Could not read learning report.');
        return fail(res, 500, 'Could not load learning activity.');
      }
      console.error('[model-calls] Could not read cost report.');
      return fail(res, 500, 'Could not load model call costs.');
    }
  }

  const id = url.searchParams.get('id');

  try {
    if (req.method === 'GET' && !id) return json(res, { students: await listStudents(state, { includeDisabled: true }) });

    if (req.method === 'GET') {
      const student = await findStudent(state, id);
      if (!student) return fail(res, 404, `Student ${id} not found`);
      if (student.status === 'disabled') return json(res, student);
      return json(res, await studentStats(student));
    }

    if (req.method === 'POST') {
      const { userId, name } = await readJson(req, res);
      if (!userId) return fail(res, 400, 'userId is required');
      // Do the work before writing the status. Writing 201 first meant a
      // duplicate threw *after* the headers were out, and the catch below then
      // tried to send 409 — ERR_HTTP_HEADERS_SENT, uncaught, server gone.
      const student = await provisionStudent(state, userId, { name });
      const token = await issueStudentToken(state, student.id);
      res.writeHead(201);
      return res.end(JSON.stringify({ ...student, token }));
    }

    if (req.method === 'PATCH') {
      if (!id) return fail(res, 400, 'id is required');
      if (url.searchParams.get('action') === 'reenable') return json(res, await reenableAccount(state, id));
      return json(res, { id, token: await issueStudentToken(state, id) });
    }

    if (req.method === 'DELETE') {
      if (!id) return fail(res, 400, 'id is required');
      return json(res, await decommissionStudent(state, id));
    }

    return fail(res, 405, 'Method not allowed');
  } catch (err) {
    // A typo in an id should not look like an outage.
    if (err instanceof RequestError) return fail(res, err.status, err.message);
    // Anything else stays in the log, however its text reads (#144).
    console.error('[admin]', err);
    return fail(res, 500, 'Provisioning failed. See the server log.');
  }
}

function fail(res, status, error) {
  // An error path is the worst place to take the process down. If something
  // already replied, log and close rather than throwing ERR_HTTP_HEADERS_SENT
  // out of an async handler, where nothing catches it.
  if (res.headersSent) {
    console.error(`[admin] ${status} after response already sent: ${error}`);
    return res.end();
  }
  res.writeHead(status);
  return res.end(JSON.stringify({ error }));
}

async function studentStats(student) {
  const theirs = state.forStudent(student.id);
  try {
    const progress = await theirs.readProgress();
    const active = progress?.active_topics || [];
    const topics = [];
    for (const slug of active) {
      const p = await theirs.getTopicProgress(slug);
      if (p) topics.push({ slug, ...p });
    }
    return {
      ...student,
      active_topics: active,
      topics,
      lessons_completed: topics.reduce((n, t) => n + t.completed, 0),
      last_session: progress?.history?.at(-1)?.date ?? null,
    };
  } finally {
    theirs.close?.();
  }
}

// ── API handlers ────────────────────────────────────────────

async function handleAPI(req, res, url, requestStartedAt) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control','private, no-store');

  if(url.pathname==='/api/catalog' && req.method==='GET')return json(res,publicCatalog(ROOT));
  if (url.pathname === '/api/account') return mountHandler(req, res, accountHandler({ getStore: async () => state }));
  if (url.pathname === '/api/parent')
    return mountHandler(req, res, (request, response) => parent(request, response, Object.fromEntries(url.searchParams)));
  if (url.pathname === '/api/openrouter') return mountHandler(req, res, openrouterHandler({ getStore: async (id, generation) => (id == null ? state : state.forStudent(id, generation)) }));
  if (url.pathname === '/api/demo') return mountHandler(req, res, demoHandler({ getStore: async () => state, host: () => chatAdapter }));
  // Admin routes are checked first and against their own secret. Falling
  // through the student gate would mean an admin needed both passwords, and
  // would put student credentials on the path to provisioning.
  if (url.pathname.startsWith('/api/admin/')) return handleAdmin(req, res, url);

  const auth = await authenticateRequest(req, () => state);
  if (!auth.ok) {
    const { status, body } = authFailure(auth);
    res.writeHead(status);
    return res.end(JSON.stringify(body));
  }

  try {
    const rootState = state;
    // GET, POST, DELETE /api/user?push=1 — review reminders (#593), as the Vercel route answers it.
    // Here, where the unnamed store that keeps the daily job's index is still in reach.
    if (url.pathname === '/api/user' && url.searchParams.has('push')) {
      const own = auth.userId == null ? rootState : rootState.forStudent(auth.userId, auth.account?.generation);
      const body = req.method === 'POST' ? await readJson(req, res) : undefined;
      const endpoint = url.searchParams.get('endpoint') ?? undefined;
      // Legacy tokens only: an account's writes are already fenced by its workspace generation.
      const stillSignedIn = auth.userId && !auth.account ? async () => (await authenticateRequest(req, () => state)).userId === auth.userId : undefined;
      const answer = await pushRequest({ state: own, root: rootState, userId: auth.userId }, { method: req.method, body, endpoint, stillSignedIn });
      res.writeHead(answer.status);
      return res.end(JSON.stringify(answer.body));
    }
    return await handleStudentAPI(req, res, url, auth.userId == null ? rootState : rootState.forStudent(auth.userId, auth.account?.generation), auth.account, requestStartedAt);
  } catch (err) {
    if (err instanceof RequestError) return fail(res, err.status, err.message);
    console.error('[api]', err.message);
    return fail(res, 500, 'The tutor is unavailable right now. Please try again.');
  }
}

async function handleStudentAPI(req, res, url, state, account, requestStartedAt) {
  try {
    // GET /api/topics — list all topics with progress
    if (req.method === 'GET' && url.pathname === '/api/topics') {
      const topics = await state.listTopics();
      const data = [];
      for (const slug of topics) {
        const progress = await state.getTopicProgress(slug, { discovery: true });
        if (progress?.topic) data.push({ slug, ...progress });
      }
      return json(res, data);
    }

    // GET /api/topics/:slug — single topic detail
    if (req.method === 'GET' && url.pathname.match(/^\/api\/topics\/[^/]+$/)) {
      const slug = url.pathname.split('/').pop();
      if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(slug)) return fail(res, 400, 'Invalid topic slug');
      const curriculum = await state.readCurriculum(slug);
      if (!curriculum) return fail(res, 404, 'No such topic'); // #228: it was a 200 of nulls
      const learning = await state.readDomainFile(slug, 'learning.md');
      const progress = await state.getTopicProgress(slug);
      return json(res, { curriculum, learning, progress });
    }

    // GET /api/progress — the streak and each active topic's numbers, as the Vercel route answers them,
    // failures included (#292).
    if (req.method === 'GET' && url.pathname === '/api/progress') {
      try { return json(res, await progressView(state, req.headers['x-time-zone'])); } // #310
      catch (err) {
        console.error('[progress]', err.message); // database error text stays in the log (#144)
        return fail(res, 500, 'Could not load your progress.');
      }
    }

    // POST /api/lesson — one turn of the Socratic lesson (same implementation as the Vercel route).
    // Streams over SSE when the client asks for it; plain JSON otherwise.
    if (req.method === 'POST' && url.pathname === '/api/lesson') {
      const payload = await readJson(req, res);
      if (payload.answer !== null && payload.answer !== undefined) {
        const text = turnText(payload.answer);
        if (text === null) return fail(res, 400, 'An answer must be text of 1 to 4,000 characters.');
        payload.answer = text;
      }
      const wantsStream = (req.headers.accept || '').includes('text/event-stream');
      // Resolved only when the turn needs the model: resuming a lesson never meets the trial check (#159).
      const ctx = { state, skills, timeZone: req.headers['x-time-zone'], getAdapter: (use) => adapterFor({ state, use, host: () => chatAdapter }) };

      if (!wantsStream) {
        const { status, body } = await lessonTurn(ctx, payload, { requestStartedAt });
        res.writeHead(status);
        return res.end(JSON.stringify(body, null, 2));
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

      try {
        const { status, body } = await lessonTurn(
          ctx,
          payload,
          { requestStartedAt, onToken: (t) => send('token', t) },
        );
        send(status === 200 ? 'done' : 'error', body);
      } catch (err) {
        if (!(err instanceof KeyRequired)) console.error('[lesson]', err.message);
        // A reply the provider rejected is withdrawn from the screen too (#54).
        const failure = { error: 'The tutor is unavailable right now. Please try again.', ...(err.rejected && { discard: true }) };
        send('error', err instanceof KeyRequired ? err.body : failure);
      }
      return res.end();
    }

    // GET, POST, DELETE /api/user?learner=1 — the learner record (#211), as the Vercel route
    // answers it. Ahead of the profile routes, which would save a correction over USER.md.
    if (url.pathname === '/api/user' && url.searchParams.has('learner')) {
      const body = req.method === 'POST' ? await readJson(req, res) : undefined;
      const answer = await learnerRequest(state, { method: req.method, body, timeZone: req.headers['x-time-zone'] });
      res.writeHead(answer.status);
      return res.end(JSON.stringify(answer.body));
    }

    // GET, POST /api/user?preferences=1 — explicit teaching preferences (#560).
    if (url.pathname === '/api/user' && url.searchParams.has('preferences')) {
      const body = req.method === 'POST' ? await readJson(req, res) : undefined;
      const answer = await preferencesRequest(state, { method: req.method, body });
      res.writeHead(answer.status);
      return res.end(JSON.stringify(answer.body));
    }

    // GET /api/user — get student profile
    if (req.method === 'GET' && url.pathname === '/api/user') {
      try {
        if (url.searchParams.get('greeting')) {
          const getAdapter = () => adapterFor({ state, use: 'greeting', host: () => chatAdapter });
          return json(res, { greeting: await dailyGreeting({ state, account, getAdapter }) });
        }
        return json(res, await userView(state, account));
      } catch (err) {
        if (err instanceof KeyRequired) {
          res.writeHead(402);
          return res.end(JSON.stringify(err.body));
        }
        console.error('[user]', err.message);
        res.writeHead(500);
        return res.end(JSON.stringify({ error: 'Could not load your profile.' }));
      }
    }

    // POST /api/user — save student profile
    if (req.method === 'POST' && url.pathname === '/api/user') {
      const profile = buildUserProfile(await readJson(req, res));
      await state.writeUser(profile);
      return json(res, { ok: true });
    }

    // POST /api/onboard — guided onboarding chat (same implementation as the Vercel route).
    if (req.method === 'POST' && url.pathname === '/api/onboard') {
      const payload = await readJson(req, res);
      const ctx = { state, skills, getAdapter: () => adapterFor({ state, use: 'onboarding', host: () => chatAdapter }) };
      const { status, body } = await onboardTurn(ctx, payload);
      res.writeHead(status);
      return res.end(JSON.stringify(body, null, 2));
    }

    if (url.pathname === '/api/chat' && url.searchParams.get('action') === 'report') {
      if (req.method !== 'POST') return fail(res, 405, 'Method not allowed');
      const payload = await readJson(req, res);
      try {
        const { status, body } = await reportChatReply(state, payload);
        res.writeHead(status);
        return res.end(JSON.stringify(body));
      } catch {
        console.error('[chat-report] Could not save reply report.');
        return fail(res, 500, 'Could not send the report. Try again.');
      }
    }

    // POST /api/chat — free-form chat (same implementation as the Vercel route).
    if (req.method === 'POST' && url.pathname === '/api/chat') {
      const payload = await readJson(req, res);
      const { status, body } = await chatTurn({ state, getAdapter: () => adapterFor({ state, use: 'chat', host: () => chatAdapter }) }, payload);
      res.writeHead(status);
      return res.end(JSON.stringify(body, null, 2));
    }

    if (req.method === 'GET' && url.pathname === '/api/topic-build') {
      try {
        const slug = url.searchParams.get('slug');
        if (slug == null) return json(res, await listTopicBuilds(state));
        const doc = await readTopicBuild(state, slug);
        return doc ? json(res, buildSummary(doc)) : fail(res, 404, 'No build found');
      } catch (err) { return fail(res, /Invalid topic slug/.test(err.message) ? 400 : 500, 'Could not read build status'); }
    }

    // Both surfaces return usable starter lessons while durable enrichment runs.
    if (req.method === 'POST' && url.pathname === '/api/add-topic') {
      try {
        const payload = await readJson(req, res);
        const result = await addTopic({ state, getAdapter: () => adapterFor({ state, use: 'custom-topic', host: () => pipelineAdapter }), skills, enqueue: buildWorker.enqueue }, payload);
        res.writeHead(result.lessonCount ? 200 : 202);
        return res.end(JSON.stringify(result));
      } catch (err) {
        if (err instanceof KeyRequired) return keyRequired(res, err);
        // As api/add-topic.js: validation text is the student's to see, anything else is logged (#144).
        if (err instanceof RequestError) return fail(res, err.status, err.message);
        console.error('[add-topic]', err.message);
        return fail(res, 503, 'Could not schedule the curriculum. Please try adding the topic again.');
      }
    }

    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Unknown API endpoint' }));
  } catch (err) {
    if (err instanceof KeyRequired) return keyRequired(res, err);
    if (err instanceof RequestError) return fail(res, err.status, err.message);
    console.error('[api] error:', err);
    // fail() is the headersSent-safe path (#138): a readBody() rejection
    // (413 already answered) must not retry res.writeHead() and crash.
    return fail(res, 500, 'The tutor is unavailable right now. Please try again.');
  }
}

// ── Helpers ─────────────────────────────────────────────────

function json(res, data) {
  res.writeHead(200);
  res.end(JSON.stringify(data, null, 2));
}

// The Vercel-style handlers expect req.body and res.status().json().
async function mountHandler(req, res, handler, { readBody: parse = true } = {}) {
  try { req.body = parse && req.method === 'POST' ? await readJson(req, res) : {}; }
  catch (err) { return fail(res, 400, err instanceof RequestError ? err.message : 'Invalid request body'); }
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.end(JSON.stringify(body)); return res; };
  return handler(req, res);
}

// #228: a body that isn't a JSON object is the client's mistake, a 400; an uncaught parse made it a
// 500. An empty body is no object either: read as {}, it saved a blank profile over the student's.
async function readJson(req, res) {
  const text = await readBody(req, res); // a read that fails (413, already answered) stays that failure
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON, or empty: answered below */ }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new RequestError('The request body must be a JSON object.');
  return data;
}

function keyRequired(res, err) {
  res.writeHead(402);
  return res.end(JSON.stringify(err.body));
}

// #138 — every route reads its body through here, so this is the one place
// that needs to bound it. A default local install has no password, and
// mountHandler (below) reads /api/account, /api/openrouter and /api/demo before
// any authentication, so an unlimited buffer here is an unauthenticated way to
// grow the process's memory until it dies.
const BODY_LIMIT = 1_048_576; // 1 MiB — far above any real request here

function readBody(req, res) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    req.on('data', (chunk) => {
      // Count bytes on the raw Buffer, not Content-Length (never sent, or lied
      // about) and not string length (wrong once multi-byte UTF-8 is split
      // across a chunk boundary).
      if (tooLarge) return; // already over: keep draining, just don't store
      if (size + chunk.length > BODY_LIMIT) { tooLarge = true; chunks.length = 0; return; } // drop what was kept; never buffer past the limit
      size += chunk.length;
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!tooLarge) return resolve(Buffer.concat(chunks).toString('utf-8'));
      // Answer before closing, and only close once the peer has finished
      // uploading: an HTTP/1.1 client that is still mid-upload when the
      // socket closes gets a TCP reset instead of the response, which loses
      // it. Draining to `end` first (bytes are discarded, never buffered)
      // means there is nothing left unread when `Connection: close` tears
      // the socket down, so the 413 reliably reaches the client.
      // A peer that never ends its upload holds only a socket (nothing past
      // the limit is stored), and server.requestTimeout below closes it.
      if (res && !res.headersSent) {
        res.writeHead(413, { 'Content-Type': 'application/json', Connection: 'close' });
        res.end(JSON.stringify({ error: 'Request body too large.' }));
      }
      reject(new Error('Request body too large.'));
    });

    req.on('error', reject);
  });
}


function buildUserProfile(data) {
  return [
    '# Student Profile',
    '',
    '## Identity',
    `- **Name:** ${data.name || ''}`,
    `- **What to call them:** ${data.nickname || data.name || ''}`,
    `- **Timezone:** ${data.timezone || ''}`,
    `- **Educational level:** ${data.level || ''}`,
    '',
    '## Learning Style',
    `- **Prefers:** ${data.learningApproach || ''}`,
    `- **Modality:** ${data.modality || ''}`,
    `- **Pace:** ${data.pace || 'steady'}`,
    `- **Depth:** ${data.depth || ''}`,
    '',
    '## Preferences',
    `- **Tone:** ${data.tone || 'casual'}`,
    `- **Session length:** ${data.sessionLength || 'medium'}`,
    '',
    '## Context',
    data.context || '',
  ].join('\n');
}

// ── Start ───────────────────────────────────────────────────

server.listen(PORT, HOST, () => {
  console.log(`OpenTutor Web running at http://${HOST}:${PORT}`);
  // Which models answer, so a missing env var can't silently change them (#239).
  console.log(`LLM backend: ${chatAdapter.name} (${describeAdapter(chatAdapter)})`);
  console.log(`Pipeline backend: ${pipelineAdapter.name} (${describeAdapter(pipelineAdapter)})`);
  console.log(`Store: sqlite`);
  console.log(`Topics loaded: ${state.listTopics().length}`);
  startReminders();
});

// #593: with VAPID keys set, send review reminders. Hourly, each student from 9:00 their time,
// at most once a day; Vercel runs the same job from a daily cron instead.
async function startReminders() {
  const send = await webPushSender().catch((err) => { console.error('[reminders]', err.message); return null; });
  if (!send) return;
  // One run at a time; the daily claim also holds if two ever overlap.
  let running = null;
  const run = () => (running ??= sendDueReminders({ root: state, getState: async (id) => state.forStudent(id), send, fromHour: 9 })
    .catch((err) => console.error('[reminders] run failed:', err.message))
    .finally(() => { running = null; }));
  setInterval(run, 60 * 60 * 1000).unref();
  setTimeout(run, 60 * 1000).unref();
  console.log('Review reminders: on (Web Push)');
}

// ── Graceful shutdown ───────────────────────────────────────

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  state.close();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
