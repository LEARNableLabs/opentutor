import { createHash } from 'node:crypto';
import { getState } from './_lib/init.js';
import { readsJson } from './_lib/body.js';
import { authenticateRequest, authFailure } from './_lib/auth.js';
import { openrouterHandler } from './_lib/openrouter.js';
import { parentHandler } from './_lib/parent.js';
import {
  accountGeneration,
  accountId,
  accountsConfigured,
  createAccountClient,
  accessToken,
  refreshToken,
  cookies,
  sameOrigin,
  originFor,
  setCookie,
  setSession,
  clearSession,
  verifyAccountRequest,
  ensureAccount,
  recoveryCallback,
  grantRecovery,
  canReset,
} from '../lib/core/accounts.js';
import { decommissionStudent } from '../lib/core/students.js';
import { claimSlot } from '../lib/core/llm-access.js';
import { recordWebSession } from '../lib/core/learning-events.js';
import { studentExport } from '../lib/core/student-export.js';

const LEGACY_ATTEMPTS = 5;
const LEGACY_WINDOW_MS = 15 * 60_000;
const LEGACY_IP_PREFIX = 'legacy:ip:';

async function claimLegacyAttempt(store, req) {
  // Vercel supplies the client IP. Standalone clients can set forwarding headers themselves (#131).
  const forwarded = process.env.VERCEL && String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || req.socket?.remoteAddress || '';
  const start = Math.floor(Date.now() / LEGACY_WINDOW_MS) * LEGACY_WINDOW_MS;
  const window = new Date(start).toISOString();
  const address = createHash('sha256').update(`${window}:${ip}`).digest('hex');
  const prefix = `${LEGACY_IP_PREFIX}${window}:${address}:`;
  const slot = await claimSlot(store, prefix, LEGACY_ATTEMPTS);
  if (slot === `${prefix}1`) {
    // Keep the previous window so a sweep leaves claims in flight at the boundary alone.
    const previous = new Date(start - LEGACY_WINDOW_MS).toISOString();
    try {
      await store.deleteKVBefore(LEGACY_IP_PREFIX, previous);
    } catch {
      console.error('[account] could not clear expired legacy attempts');
    }
  }
  return slot;
}

export function accountHandler({ getStore = getState, clientFactory = createAccountClient } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!['GET', 'POST'].includes(req.method))
      return res.status(405).json({ error: 'Method not allowed' });
    if (req.method === 'POST' && !sameOrigin(req))
      return res.status(403).json({ error: 'Please submit this form from OpenTutor.' });
    try {
      const body = req.body || {},
        action = body.action;
      if (req.method === 'GET') {
        const hasCredential = accessToken(req) || refreshToken(req) || cookies(req).ot_legacy;
        if (!hasCredential) {
          const local = !process.env.VERCEL && !process.env.OPENTUTOR_PASSWORD && !accountsConfigured();
          if (local && (await authenticateRequest(req, getStore)).ok) {
            await recordWebSession(getStore, null);
          }
          return res
            .status(200)
            .json({
              user: null,
              available: accountsConfigured(),
              local,
            });
        }
        const auth = await authenticateRequest(req, getStore);
        // An outage is not a sign-out: the browser must not send a valid session to the login page.
        if (auth.misconfigured) return res.status(503).json({ error: auth.reason });
        if (auth.ok) await recordWebSession(getStore, auth.userId, { generation: auth.account?.generation });
        return res
          .status(200)
          .json({
            user: auth.ok
              ? {
                  id: auth.userId,
                  name: auth.account?.name || 'Your workspace',
                  email: auth.account?.email,
                }
              : null,
            available: accountsConfigured(),
          });
      }
      if (action === 'logout') {
        if (accessToken(req) && accountsConfigured()) {
          try {
            await clientFactory(req, res).auth.admin.signOut(accessToken(req), 'local');
          } catch {
            /* cookies are cleared even if provider is unavailable */
          }
        }
        clearSession(req, res);
        setCookie(req, res, 'ot_legacy', '', 0);
        return res.status(200).json({ ok: true });
      }
      if (action === 'legacy') {
        if (typeof body.credential !== 'string' || !body.credential)
          return res.status(400).json({ error: 'Enter your access token or instance password.' });
        // Claim before checking either credential so every submission spends the same budget (#131).
        if (!(await claimLegacyAttempt(await getStore(), req)))
          return res.status(429).json({
            error: 'Too many sign-in attempts right now. Please wait a few minutes and try again.',
          });
        const auth = await authenticateRequest(
          {
            ...req,
            headers: { ...req.headers, cookie: '', authorization: `Bearer ${body.credential}` },
          },
          getStore,
        );
        if (!auth.ok)
          return res.status(401).json({ error: 'That access credential is not valid.' });
        clearSession(req, res);
        setCookie(req, res, 'ot_legacy', body.credential, 60 * 60 * 24 * 7);
        await recordWebSession(getStore, auth.userId, { signedIn: true });
        return res.status(200).json({ ok: true });
      }
      if (action === 'export') {
        const auth = await authenticateRequest(req, getStore, clientFactory);
        if (!auth.ok) {
          const { status, body: error } = authFailure(auth);
          return res.status(status).json(error);
        }
        if (auth.userId == null)
          return res.status(403).json({ error: 'Please sign in as a student to download your data.' });
        let data;
        try {
          const state = (await getStore()).forStudent(auth.userId, auth.account?.generation);
          data = await studentExport(state);
        } catch {
          console.error('[account] Could not read student export.');
          return res.status(500).json({ error: 'Your data could not be downloaded. Please try again.' });
        }
        // #520: An operator can revoke a token and reuse its student id during an export.
        if (!auth.account) {
          const current = await authenticateRequest(req, getStore, clientFactory);
          if (!current.ok) {
            const { status, body: error } = authFailure(current);
            return res.status(status).json(error);
          }
          if (current.userId !== auth.userId)
            return res.status(401).json({ error: 'Please sign in again.' });
        }
        const student = { id: auth.userId, name: auth.account?.name, email: auth.account?.email };
        return res.status(200).json({ student, ...data });
      }
      if (!accountsConfigured())
        return res
          .status(503)
          .json({ error: 'Account sign-in is not configured yet. You can still browse topics.' });
      const client = clientFactory(req, res);
      const finish = async (session, user, recovery = false) => {
        if (!session || !user?.email_confirmed_at)
          return res.status(400).json({ error: 'Confirm your email before signing in.' });
        // Validate provider identity before provisioning; never accept body userId.
        const { data, error } = await client.auth.getUser(session.access_token);
        if (error && !(error.status >= 400 && error.status < 500)) {
          // Supabase just issued this session and a refresh token works once: keep it.
          // Every later request verifies it again before it reaches any student data.
          setSession(req, res, session);
          return res.status(503).json({ error: 'Sign-in is temporarily unavailable. Please try again.' });
        }
        if (error || data.user?.id !== user.id)
          return res.status(401).json({ error: 'Could not verify the account.' });
        let identity = data.user;
        let student;
        try {
          student = await ensureAccount(await getStore(), identity);
        } catch (err) {
          if (err.code !== 'AGE_STATEMENT_REQUIRED') throw err;
          // #493: an identity made before the statement existed (or whose provisioning failed) can
          // accept it here, once its credentials have been verified. Never for a parent identity,
          // and only on the caller's explicit statement; the time is the server's.
          // Parents made before the marker existed are known by their observer record (#300).
          const store = await getStore();
          if (identity.user_metadata?.signup_role === 'parent'
            || await store.readParentObserver?.(`obs-${accountId(identity).slice(5)}`))
            return res.status(403).json({
              code: 'parent_account',
              error: 'This is a parent account. Sign in on the parent page (/parent.html) instead.',
            });
          if (body.ageStatement !== true)
            return res.status(403).json({
              code: 'age_statement_required',
              error: 'Please confirm the age statement to finish creating your student account.',
            });
          const acceptedAt = new Date().toISOString();
          const metadata = { ...identity.user_metadata, age_statement_accepted_at: acceptedAt };
          const updated = await client.auth.admin.updateUserById(identity.id, { user_metadata: metadata });
          if (updated?.error) throw new Error('Could not record the age statement.');
          identity = { ...identity, user_metadata: metadata };
          student = await ensureAccount(await getStore(), identity);
        }
        setCookie(req, res, 'ot_legacy', '', 0);
        setSession(req, res, session);
        if (recovery) grantRecovery(req, res, data.user, session);
        else setCookie(req, res, 'ot_recovery', '', 0);
        await recordWebSession(getStore, student.id, { signedIn: action !== 'refresh', generation: accountGeneration(student) });
        return res
          .status(200)
          .json({ user: { id: student.id, name: student.name, email: data.user.email }, recovery });
      };
      if (action === 'refresh') {
        const refresh = refreshToken(req);
        if (!refresh) return res.status(401).json({ error: 'Please sign in.' });
        const { data, error } = await client.auth.refreshSession({ refresh_token: refresh });
        if (error) {
          // Only a rejected token ends the session; an outage must not wipe everyone's cookies.
          if (error.status >= 400 && error.status < 500) {
            clearSession(req, res);
            return res.status(401).json({ error: 'Your session expired. Please sign in again.' });
          }
          console.error('[account] refresh failed:', error.message);
          return res.status(503).json({ error: 'Sign-in is temporarily unavailable. Please try again.' });
        }
        return await finish(data.session, data.user);
      }
      if (action === 'callback') {
        if (typeof body.code !== 'string' || !body.code || body.code.length > 2048)
          return res.status(400).json({ error: 'This sign-in link is invalid.' });
        const { data, error } = await client.auth.exchangeCodeForSession(body.code);
        if (error)
          return res
            .status(400)
            .json({
              error:
                'This link expired or was opened in a different browser. Please sign in or request a new link.',
            });
        return await finish(data.session, data.user, recoveryCallback(req));
      }
      if (action === 'reset') {
        const user = await verifyAccountRequest(req, await getStore(), client);
        if (!user || !canReset(req, user))
          return res.status(401).json({ error: 'Please open a fresh password reset link.' });
        if (
          typeof body.password !== 'string' ||
          body.password.length < 12 ||
          body.password.length > 128
        )
          return res.status(400).json({ error: 'Use a password between 12 and 128 characters.' });
        const session = await client.auth.setSession({
          access_token: accessToken(req),
          refresh_token: refreshToken(req),
        });
        if (session.error)
          return res.status(401).json({ error: 'Please request a new password reset link.' });
        const { error } = await client.auth.updateUser({ password: body.password });
        if (error)
          return res
            .status(400)
            .json({ error: 'The password could not be updated. Try a different password.' });
        setSession(req, res, session.data.session);
        setCookie(req, res, 'ot_recovery', '', 0);
        return res.status(200).json({ ok: true });
      }
      if (action === 'delete') {
        if (body.confirm !== 'DELETE')
          return res.status(400).json({ error: 'Type DELETE to confirm.' });
        // Only a self-signup account deletes itself; the operator manages everyone else.
        const other =
          cookies(req).ot_legacy || req.headers?.authorization || req.headers?.['x-opentutor-password'];
        if (!accessToken(req) && !refreshToken(req) && other)
          return res
            .status(403)
            .json({ error: 'Only a signed-up account can be deleted here. Ask the operator.' });
        const root = await getStore();
        const account = await verifyAccountRequest(req, root, client);
        if (!account)
          return res.status(401).json({ error: 'Please sign in again to delete your account.' });
        // Data first: it disables the account, then wipes it. If that fails the Auth user
        // stays, so nothing points at data we could not remove.
        try {
          // #131: An administrator may restore their own removals while owner-requested deletion is permanent.
          await decommissionStudent(root, account.id, { selfDelete: true });
        } catch (err) {
          console.error('[account] delete failed:', account.id, err?.message);
          return res.status(500).json({ error: 'Your account could not be deleted. Please try again.' });
        }
        // Past this point the account is unusable, so a failure is the operator's to finish.
        let authDeleted = true;
        try {
          const { error } = await client.auth.admin.deleteUser(account.authId);
          if (error) throw error;
        } catch (err) {
          authDeleted = false;
          console.error('[account] auth user not deleted:', account.authId, err?.message);
        }
        clearSession(req, res);
        setCookie(req, res, 'ot_legacy', '', 0);
        return res.status(200).json(authDeleted ? { ok: true } : { ok: true, authDeleted: false });
      }
      if (!['signup', 'login', 'forgot'].includes(action))
        return res.status(400).json({ error: 'Unknown account action.' });
      // No email until #133: a reset link would never arrive (and must not be sent).
      if (action === 'forgot')
        return res.status(404).json({ error: 'Password reset by email is not available yet.' });
      const email = typeof body.email === 'string' ? body.email.trim() : '';
      if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email))
        return res.status(400).json({ error: 'Enter a valid email address.' });
      if (action === 'forgot') {
        const { error } = await client.auth.resetPasswordForEmail(email, {
          redirectTo: `${originFor(req)}/login.html?mode=reset`,
        });
        // Supabase rate-limits only addresses it would email, so a distinct 429
        // would tell anyone which emails are registered. Answer it like success.
        if (error && error.status !== 429)
          return res
            .status(503)
            .json({ error: 'Could not send a reset email right now. Please try again later.' });
        return res
          .status(200)
          .json({
            message: 'If an account exists for that email, a password reset link is on its way.',
          });
      }
      // #467: signup needs the self-declared age statement; we keep only that it was accepted, and when.
      // Checked before any account is created, and it says nothing about whether the email is known.
      if (action === 'signup' && body.ageStatement !== true)
        return res.status(400).json({
          error: 'To create an account, confirm that you are 13 or older and, if you are under 18, that a parent or guardian has given permission.',
        });
      if (
        typeof body.password !== 'string' ||
        body.password.length > 128 ||
        body.password.length < (action === 'signup' ? 12 : 1)
      )
        return res
          .status(400)
          .json({
            error:
              action === 'signup'
                ? 'Use a password between 12 and 128 characters.'
                : 'Enter your password.',
          });
      const result =
        action === 'signup'
          ? await client.auth.signUp({
              email,
              password: body.password,
              options: {
                data: {
                  name: String(body.name || '')
                    .trim()
                    .slice(0, 80),
                  age_statement_accepted_at: new Date().toISOString(), // #467
                },
                emailRedirectTo: `${originFor(req)}/login.html`,
              },
            })
          : await client.auth.signInWithPassword({ email, password: body.password });
      if (result.error) {
        // Status and code only: Supabase's message can carry the email (#244).
        console.error(`[account] ${action} refused:`, result.error.status, result.error.code);
        if (result.error.status === 429)
          return res.status(429).json({
            error: 'Too many sign-in attempts right now. Please wait a few minutes and try again.',
          });
        // One answer for every other refusal, so it never tells whether an email is registered.
        return res.status(400).json({
          error:
            action === 'login'
              ? 'Could not sign in. Check your email and password, and confirm your email first.'
              : 'Could not create the account. Try signing in, or try again later.',
        });
      }
      if (action === 'signup' && !result.data.session)
        return res
          .status(200)
          .json({
            message:
              'Check your email to confirm your account, then return here to sign in. Open the link in this browser.',
          });
      return await finish(result.data.session, result.data.user);
    } catch (err) {
      console.error('[account]', err.message);
      if (err.code === 'AGE_STATEMENT_REQUIRED')
        return res.status(403).json({
          error: 'To use a student account, sign up for one and confirm the age statement.',
        });
      return res
        .status(/disabled/.test(err.message) ? 403 : 503)
        .json({
          error: /disabled/.test(err.message)
            ? 'Account access has been disabled.'
            : 'Sign-in is temporarily unavailable. Please try again.',
        });
    }
  };
}
// #300: Share the account function so the Hobby deployment stays within 12 functions.
const account = accountHandler();
const openrouter = openrouterHandler();
const parent = parentHandler({ getStore: getState });
export default readsJson((req, res) => {
  if (req.query?.via === 'openrouter') return openrouter(req, res);
  if (req.query?.via === 'parent') return parent(req, res);
  return account(req, res);
});
