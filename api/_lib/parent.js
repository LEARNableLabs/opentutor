import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  accountGeneration, accountId, accountsConfigured, clearSession, createAccountClient, ensureObserver,
  observerAccessToken, observerRefreshToken, originFor, sameOrigin, setSession, verifiedAuthUser,
} from '../../lib/core/accounts.js';
import { parentSummary } from '../../lib/core/parent-summary.js';
import { findStudent } from '../../lib/core/students.js';
import { authenticateRequest, authFailure } from './auth.js';

const INVITE_MS = 24 * 60 * 60_000;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const digest = (code) => createHash('sha256').update(code).digest('hex');
const missing = (res) => res.status(404).json({ error: 'Link not found.' });
const unauthenticated = (res) => res.status(401).json({ error: 'Please sign in as a parent.' });
const observerId = (user) => `obs-${accountId(user).slice(5)}`;

function studentScope(student) {
  const generation = student?.status === 'active' && accountGeneration(student);
  return typeof generation === 'string' && generation
    ? { studentId: student.id, generation }
    : null;
}

async function observerSession(req, res, root, action) {
  if (!accountsConfigured()) return res.status(503).json({ error: 'Parent sign-in is unavailable.' });
  const client = createAccountClient(req, res, true);
  const body = req.body;
  if (action === 'logout') {
    const token = observerAccessToken(req);
    try {
      const user = await verifiedAuthUser(client, token);
      if (user && await root.readParentObserver(observerId(user))) {
        await client.auth.admin.signOut(token, 'local');
      }
    } catch {
      // Clear the browser's parent session even when the provider is unavailable.
    }
    clearSession(req, res, true);
    return res.status(200).json({ ok: true });
  }

  let result;
  const signup = action === 'signup';
  if (action === 'refresh') {
    const token = observerRefreshToken(req);
    if (!token) return unauthenticated(res);
    result = await client.auth.refreshSession({ refresh_token: token });
  } else if (action === 'callback') {
    if (typeof body.code !== 'string' || !body.code || body.code.length > 2048)
      return res.status(400).json({ error: 'This sign-in link is invalid.' });
    result = await client.auth.exchangeCodeForSession(body.code);
  } else {
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = body.password;
    if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email))
      return res.status(400).json({ error: 'Enter a valid email address.' });
    if (typeof password !== 'string' || password.length < (signup ? 12 : 1) || password.length > 128)
      return res.status(400).json({ error: signup ? 'Use a password between 12 and 128 characters.' : 'Enter your password.' });
    result = signup
      ? await client.auth.signUp({
        email, password,
        options: {
          data: { name: typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '', signup_role: 'parent' },
          emailRedirectTo: `${originFor(req)}/parent.html`,
        },
      })
      : await client.auth.signInWithPassword({ email, password });
  }
  // #300: An immediate session would make signup a test for registered email.
  // A parent signs in separately, or follows the confirmation email if enabled.
  if (signup) return res.status(200).json({
    message: 'If your account was created, you can sign in. Check your email if confirmation is required.',
  });
  if (result.error) {
    if (result.error.status >= 500 || !result.error.status) throw result.error;
    if (action === 'refresh') clearSession(req, res, true);
    return unauthenticated(res);
  }
  const session = result.data.session;
  const user = await verifiedAuthUser(client, session?.access_token);
  if (!user || user.id !== result.data.user?.id) return unauthenticated(res);
  const existing = await root.readParentObserver(observerId(user));
  const observer = existing || (action !== 'refresh' && await ensureObserver(root, user));
  if (!observer) {
    if (action === 'refresh') clearSession(req, res, true);
    return unauthenticated(res);
  }
  setSession(req, res, session, true);
  return res.status(200).json({ user: { id: observer.id, name: observer.name } });
}

async function studentSharing(req, res, getStore, action) {
  const auth = await authenticateRequest(req, getStore);
  if (!auth.ok) {
    const { status, body } = authFailure(auth);
    return res.status(status).json(body);
  }
  if (!auth.userId) return res.status(403).json({ error: 'Sign in to your own student account to share progress.' });
  const root = await getStore();
  const scope = studentScope(await findStudent(root, auth.userId));
  if (!scope || (auth.account && scope.generation !== auth.account.generation)) return res.status(403).json({ error: 'Sign in to your own student account to share progress.' });
  if (req.method === 'GET') {
    const rows = await root.readParentLinks(scope);
    const links = await Promise.all(rows.map(async ({ id, observer_id, expires_at }) => {
      if (!observer_id) return Date.parse(expires_at) > Date.now() ? { id, expiresAt: expires_at } : null;
      const observer = await root.readParentObserver(observer_id);
      return observer ? { id, name: observer.name, email: observer.email } : null;
    }));
    return res.status(200).json({ links: links.filter(Boolean) });
  }
  if (action === 'invite') {
    // #300: Only the scoped student can create this consent, including for a minor.
    const code = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + INVITE_MS).toISOString();
    await root.createParentInvite({ ...scope, id: randomUUID(), digest: digest(code), expiresAt });
    return res.status(201).json({ code, expiresAt });
  }
  return removeLink(req, res, root, scope);
}

async function removeLink(req, res, root, scope) {
  const id = req.body.id;
  if (typeof id !== 'string' || !uuid.test(id) || !await root.removeParentLink(id, scope)) return missing(res);
  return res.status(200).json({ ok: true });
}

async function observerSummaries(root, scope, target, timeZone) {
  const links = await root.readParentLinks(scope);
  const selected = target === undefined ? links : links.filter(({ student_id }) => student_id === target);
  const cards = await Promise.all(selected.map(async ({ id, student_id, student_generation }) => {
    const student = await findStudent(root, student_id);
    // #300: A reprovisioned legacy id cannot inherit an earlier student's consent.
    if (studentScope(student)?.generation !== student_generation) return null;
    const state = root.forStudent(student_id);
    try {
      const summary = await parentSummary(state, Date.now(), timeZone);
      const current = await findStudent(root, student_id);
      if (studentScope(current)?.generation !== student_generation) return null;
      return { id, studentId: student_id, name: student.name, ...summary };
    } finally {
      state.close?.();
    }
  }));
  if (!cards.some(Boolean)) return [];
  // #300: A multiple-read summary can span a revocation. Check again before sending it.
  const current = new Set((await root.readParentLinks(scope)).map(({ id }) => id));
  return cards.filter((card) => card && current.has(card.id));
}

export function parentHandler({ getStore }) {
  return async (req, res, query = req.query || {}) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed.' });
    if (req.method === 'POST' && !sameOrigin(req)) return res.status(403).json({ error: 'Request origin is not allowed.' });
    const action = req.method === 'POST' ? req.body.action : null;
    try {
      if ((req.method === 'GET' && query.view === 'sharing') || ['invite', 'revoke'].includes(action))
        return await studentSharing(req, res, getStore, action);

      if (['signup', 'login', 'refresh', 'callback', 'logout'].includes(action))
        return await observerSession(req, res, await getStore(), action);
      const token = observerAccessToken(req);
      if (!token) return unauthenticated(res);
      const user = await verifiedAuthUser(createAccountClient(req, res, true), token);
      if (!user) return unauthenticated(res);
      const root = await getStore();
      const observer = await root.readParentObserver(observerId(user));
      if (!observer) return unauthenticated(res);
      const scope = { observerId: observer.id };
      if (req.method === 'GET') {
        const cards = await observerSummaries(root, scope, query.student, req.headers?.['x-time-zone']);
        if (query.student !== undefined) return cards.length ? res.status(200).json({ student: cards[0] }) : missing(res);
        return res.status(200).json({ user: { id: observer.id, name: observer.name }, students: cards });
      }
      if (action === 'redeem') {
        const { code } = req.body;
        if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code) ||
            !await root.claimParentInvite(digest(code), observer.id))
          return res.status(404).json({ error: 'Invite is invalid, expired or already used.' });
        return res.status(200).json({ ok: true });
      }
      if (action === 'unlink') return await removeLink(req, res, root, scope);
      return res.status(400).json({ error: 'Unknown parent action.' });
    } catch {
      console.error('[parent] Request unavailable.');
      return res.status(503).json({ error: 'Parent sharing is temporarily unavailable.' });
    }
  };
}
