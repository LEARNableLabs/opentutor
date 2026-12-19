import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const PREFIX = 'account_student:';
export const accountKey = (id) => PREFIX + id;
export function accountId(user) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(user?.id || ''))
    throw new Error('Invalid account identity');
  return `acct-${user.id.toLowerCase()}`;
}
export const decodeAccount = (raw) => (typeof raw === 'string' ? JSON.parse(raw) : raw);
export const accountGeneration = (student) => student.workspace_generation ?? student.provisioned_at ?? null;
const accountName = (user) => String(user.user_metadata?.name || user.email || 'Student').slice(0, 120);
const validAcceptance = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

export async function ensureAccount(store, user) {
  const id = accountId(user);
  const legacy = decodeAccount(await store.readKV('students')) || [];
  if (Array.isArray(legacy) && legacy.some((s) => s.id === id))
    throw new Error('Account identity conflicts with a legacy student.');
  // #467: a new student needs the age statement made at signup. An identity made elsewhere
  // (parent signup) carries none, so it cannot become a student by signing in here. Existing rows are exempt.
  if (!decodeAccount(await store.readKV(accountKey(id))) && !validAcceptance(user?.user_metadata?.age_statement_accepted_at)) {
    const err = new Error('Age statement required.');
    err.code = 'AGE_STATEMENT_REQUIRED';
    throw err;
  }
  const record = {
    id,
    name: accountName(user),
    status: 'active',
    provisioned_at: new Date().toISOString(),
  };
  await store.insertKV(accountKey(id), JSON.stringify(record));
  const saved = decodeAccount(await store.readKV(accountKey(id)));
  if (saved?.status !== 'active' || saved.id !== id) throw new Error('Account access has been disabled.');
  // #131: A restored tombstone has no saved name. Use the verified identity for display.
  return { ...saved, name: saved.name ?? record.name };
}

export async function ensureObserver(store, user) {
  const studentId = accountId(user);
  const id = `obs-${studentId.slice(5)}`;
  // #300: Compete for the same registry slot as student signup. Neither signup
  // can convert an existing identity or give the same Auth user both roles.
  await store.insertKV(accountKey(studentId), JSON.stringify({ id, status: 'observer' }));
  const reserved = decodeAccount(await store.readKV(accountKey(studentId)));
  if (reserved?.status !== 'observer' || reserved.id !== id) return null;
  await store.insertParentObserver({
    id,
    name: String(user.user_metadata?.name || user.email || 'Parent').slice(0, 120),
    email: user.email,
  });
  return store.readParentObserver(id);
}
export async function listAccounts(store, { includeDisabled = false } = {}) {
  if (!store.listKV) return [];
  return (await store.listKV(PREFIX))
    .map(({ value }) => decodeAccount(value))
    .filter((s) => s?.status === 'active' || (includeDisabled && s?.status === 'disabled'));
}

const ACCESS = 'ot_access',
  REFRESH = 'ot_refresh',
  VERIFIER = 'ot_verifier';
export const observerAccessToken = (req) => cookies(req).ot_obs_access;
export const observerRefreshToken = (req) => cookies(req).ot_obs_refresh;
export function cookies(req) {
  const out = {};
  for (const part of (req.headers?.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    try {
      out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1));
    } catch {
      /* ignore malformed cookies */
    }
  }
  return out;
}
export function originFor(req) {
  if (process.env.OPENTUTOR_PUBLIC_URL) return new URL(process.env.OPENTUTOR_PUBLIC_URL).origin;
  const host = req.headers?.host;
  if (!host || !/^[a-z0-9.:[\]-]+(?::\d+)?$/i.test(host)) throw new Error('Invalid request host');
  return `${process.env.VERCEL || req.socket?.encrypted ? 'https' : 'http'}://${host}`;
}
// A web server in front that adds HTTPS (`npm run host` behind Caddy or nginx) reaches us over
// plain HTTP and says so in this header; a chain of proxies lists the browser's scheme first.
const forwardedHttps = (req) =>
  String(req.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase() === 'https';
export function sameOrigin(req) {
  try {
    const origin = req.headers?.origin;
    if (typeof origin !== 'string') return false;
    const own = originFor(req);
    // Behind such a proxy the browser's Origin says https where `own` says http (#314). Only the
    // scheme may differ: the host must still be this request's Host, so a client faking the header
    // gains nothing against cross-site posts. A pinned OPENTUTOR_PUBLIC_URL stays exact, and
    // originFor() ignores the header because it builds links.
    return (
      origin === own ||
      (!process.env.OPENTUTOR_PUBLIC_URL &&
        forwardedHttps(req) &&
        origin === own.replace(/^http:/, 'https:'))
    );
  } catch {
    return false;
  }
}
export function setCookie(req, res, name, value, maxAge, { path = '/', sameSite = 'Lax' } = {}) {
  const secure =
    process.env.VERCEL ||
    req.socket?.encrypted ||
    forwardedHttps(req) ||
    process.env.OPENTUTOR_PUBLIC_URL?.startsWith('https:');
  const age = maxAge == null ? '' : `; Max-Age=${maxAge}`;
  const valueString = `${name}=${encodeURIComponent(value)}; Path=${path}; HttpOnly; SameSite=${sameSite}${age}${secure ? '; Secure' : ''}`;
  const existing = res.getHeader?.('Set-Cookie') || [];
  res.setHeader('Set-Cookie', [...(Array.isArray(existing) ? existing : [existing]), valueString]);
}
export function setSession(req, res, session, observer = false) {
  setCookie(req, res, observer ? 'ot_obs_access' : ACCESS, session.access_token, session.expires_in || 3600);
  setCookie(req, res, observer ? 'ot_obs_refresh' : REFRESH, session.refresh_token, 60 * 60 * 24 * 30);
}
export function clearSession(req, res, observer = false) {
  const names = observer ? ['ot_obs_access', 'ot_obs_refresh', 'ot_obs_verifier']
    : [ACCESS, REFRESH, VERIFIER, 'ot_flow', 'ot_recovery'];
  for (const name of names)
    setCookie(req, res, name, '', 0);
}
export const accessToken = (req) => cookies(req)[ACCESS];
export const refreshToken = (req) => cookies(req)[REFRESH];
export function accountsConfigured() {
  return !!(
    process.env.SUPABASE_URL &&
    (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}
// #354: sign-in with an emailed code ships dark until the owner has checked it with a real mailbox.
export function emailCodeEnabled() {
  return accountsConfigured() && process.env.OPENTUTOR_EMAIL_CODE_SIGNIN === '1';
}
// Never share this client: auth methods mutate client session state. The data
// store uses its own service client and never inherits a student's JWT.
export function createAccountClient(req, res, observer = false) {
  if (!accountsConfigured()) throw new Error('Accounts are not configured on this installation.');
  const verifier = observer ? 'ot_obs_verifier' : VERIFIER;
  // #300: The parent page completes the most recent signup in this browser.
  // Keep the SDK's fixed verifier across signup outcomes so cookie behavior
  // cannot disclose whether the provider accepted the address.
  const usesVerifierCookie = (key) => key.endsWith('-code-verifier') &&
    (!observer || !/-(?:flows|flow-[a-z0-9_-]+)-code-verifier$/i.test(key));
  const values = new Map();
  const storage = {
    getItem(key) {
      return usesVerifierCookie(key)
        ? cookies(req)[verifier] || null
        : values.get(key) || null;
    },
    setItem(key, value) {
      if (usesVerifierCookie(key)) {
        setCookie(req, res, verifier, value, 3600);
        if (observer) return;
        setCookie(
          req,
          res,
          'ot_flow',
          signFlow(
            {
              intent: req.body?.action === 'forgot' ? 'recovery' : 'signup',
              verifier: hash(value),
            },
            3600,
          ),
          3600,
        );
      } else values.set(key, value);
    },
    removeItem(key) {
      if (usesVerifierCookie(key)) {
        // #354: the SDK drops the verifier when Supabase refuses a code request; keep it, so a
        // rate-limited address gets the same cookies as any other.
        if ((!observer || req.body?.action !== 'signup') && req.body?.action !== 'email-code')
          setCookie(req, res, verifier, '', 0);
      }
      else values.delete(key);
    },
  };
  return createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storage,
      },
    },
  );
}
export async function verifiedAuthUser(client, token) {
  if (!token) return null;
  const { data, error } = await client.auth.getUser(token);
  if (error && !(error.status >= 400 && error.status < 500))
    throw new Error(`Supabase unavailable: ${error.message}`);
  return error || !data.user?.email_confirmed_at ? null : data.user;
}

export async function verifyAccountRequest(req, store, client) {
  const user = await verifiedAuthUser(client, accessToken(req));
  if (!user) return null;
  const id = accountId(user),
    student = decodeAccount(await store.readKV(accountKey(id)));
  // authId is Supabase's own id for the user, for the admin API (#160).
  return student?.status === 'active' && student.id === id
    ? { id, authId: user.id, email: user.email, name: student.name ?? accountName(user), generation: accountGeneration(student) }
    : null;
}

const hash = (value) =>
  createHash('sha256')
    .update(value || '')
    .digest('hex');
const signature = (value) =>
  createHmac('sha256', process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)
    .update('opentutor-account-flow:' + value)
    .digest('base64url');
export function signFlow(data, seconds = 600) {
  const body = Buffer.from(
    JSON.stringify({ ...data, expires: Date.now() + seconds * 1000 }),
  ).toString('base64url');
  return `${body}.${signature(body)}`;
}
export function readFlow(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  const [body, sig] = value.split('.');
  if (!body || !sig) return null;
  const expected = signature(body);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected)))
    return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString());
    return data.expires > Date.now() ? data : null;
  } catch {
    return null;
  }
}
export function recoveryCallback(req) {
  const jar = cookies(req),
    flow = readFlow(jar.ot_flow);
  return flow?.intent === 'recovery' && flow.verifier === hash(jar.ot_verifier);
}
export function grantRecovery(req, res, user, session) {
  setCookie(
    req,
    res,
    'ot_recovery',
    signFlow({ id: accountId(user), access: hash(session.access_token) }),
    600,
  );
}
export function canReset(req, user) {
  const grant = readFlow(cookies(req).ot_recovery);
  return grant?.id === user?.id && grant.access === hash(accessToken(req));
}
