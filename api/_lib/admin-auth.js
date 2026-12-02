/**
 * Admin auth for the provisioning routes (#80).
 *
 * Deliberately a second secret. OPENTUTOR_PASSWORD is handed to everyone who is
 * allowed to *learn* on this instance; these routes create students, read across
 * all of them, and delete their data. Reusing the student password would mean
 * every student could decommission every other one.
 *
 * Set OPENTUTOR_ADMIN_PASSWORD. Browser sign-in exchanges it for a session
 * cookie (#468). Operator scripts can use Authorization or x-opentutor-admin-password.
 *
 * Unlike api/_lib/auth.js, an unset password is never permissive — not even
 * locally. That rule exists because a missing student password on localhost is
 * harmless; a missing admin password would make "delete every student" the
 * default for anything that can reach the port.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { sameOrigin, setCookie } from '../../lib/core/accounts.js';
import { readsJson } from './body.js';

const COOKIE = 'ot_admin';
const COOKIE_OPTIONS = { path: '/api/admin/students', sameSite: 'Strict' };
const SESSION_MS = 8 * 60 * 60 * 1000;

// #468: Sign with a separate purpose so stateless sessions survive Vercel invocations
// and expire on password rotation. A random nonce gives each login a fresh token.
function signature(password, payload) {
  return createHmac('sha256', password).update(`opentutor/admin-session/v1:${payload}`).digest('base64url');
}

function validSession(value, password) {
  const match = /^(\d+)\.([\w-]{22})\.([\w-]{43})$/.exec(value);
  if (!match) return false;
  const [, expiry, nonce, mac] = match;
  return Number(expiry) > Date.now() && sameSecret(mac, signature(password, `${expiry}.${nonce}`));
}

function sameSecret(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function presented(req) {
  const header = req?.headers?.authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7) : null;
  return bearer || req?.headers?.['x-opentutor-admin-password'] || null;
}

/** Is this request allowed to administer students? Returns { ok, reason }. */
export function checkAdmin(req) {
  const password = process.env.OPENTUTOR_ADMIN_PASSWORD;

  if (!password) {
    return {
      ok: false,
      misconfigured: true,
      reason: 'OPENTUTOR_ADMIN_PASSWORD is not set. Provisioning stays closed until it is.',
    };
  }

  // #468: Keep an invalid cookie from falling back to a raw operator credential.
  const session = /(?:^|;\s*)ot_admin=([^;]*)/.exec(req.headers?.cookie || '');
  if (session) {
    if (!validSession(session[1], password)) return { ok: false, reason: 'Admin sign-in required.' };
    if (!['GET', 'HEAD'].includes(req.method || 'GET') && !sameOrigin(req)) {
      return { ok: false, forbidden: true, reason: 'Request origin is not allowed.' };
    }
    return { ok: true };
  }

  const offered = presented(req);
  if (!offered) return { ok: false, reason: 'Admin password required.' };
  if (!sameSecret(offered, password)) return { ok: false, reason: 'Invalid admin password.' };

  return { ok: true };
}

/** Turn a failed checkAdmin into a response. Never echoes what was presented. */
export function adminFailure(result) {
  return { status: result.misconfigured ? 503 : result.forbidden ? 403 : 401, body: { error: result.reason } };
}

export function adminSessionAction(action) {
  return action === 'login' || action === 'logout';
}

export function handleAdminSession(req, res, action) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Request origin is not allowed.' });
  if (action === 'logout') {
    setCookie(req, res, COOKIE, '', 0, COOKIE_OPTIONS);
    return res.status(200).json({ ok: true });
  }
  return login(req, res);
}

const login = readsJson((req, res) => {
  const password = process.env.OPENTUTOR_ADMIN_PASSWORD;
  if (!password) {
    const { status, body } = adminFailure(checkAdmin(req));
    return res.status(status).json(body);
  }
  if (typeof req.body.password !== 'string' || !sameSecret(req.body.password, password)) {
    return res.status(401).json({ error: 'Invalid admin password.' });
  }
  const payload = `${Date.now() + SESSION_MS}.${randomBytes(16).toString('base64url')}`;
  setCookie(req, res, COOKIE, `${payload}.${signature(password, payload)}`, null, COOKIE_OPTIONS);
  return res.status(200).json({ ok: true });
});
