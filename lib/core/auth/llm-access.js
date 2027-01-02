// Which key pays for a student's model calls (#132). Self-signup accounts
// (`acct-…`, a namespace only verified Supabase sessions reach) get a short
// trial on the deployment's key, then use their own provider key.
// Everyone else — the owner, and students created in the admin screen — uses
// the deployment's key without limits, as before.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { OpenRouterAdapter } from '../../adapters/openrouter.js';
import { ClaudeSDKAdapter } from '../../adapters/claude-sdk.js';
import { OpenAIAdapter } from '../../adapters/openai.js';
import { recordModelCall } from '../model-calls.js';
import { RequestError } from '../errors.js';

// #240: keep the original slot and read old untagged OpenRouter seals in place.
const KEY = 'openrouter_key';
const PROVIDERS = new Map([['openrouter', 'OpenRouter'], ['anthropic', 'Anthropic'], ['openai', 'OpenAI']]);
export const keyProviderName = (provider) => PROVIDERS.get(provider);
const keyScope = (userId, provider) => `${userId}:${provider}`;

function cipherKey(version) {
  // #468: The envelope selects the derivation so legacy keys stay readable during migration.
  const secret = version === 'v2' ? process.env.OPENTUTOR_KEY_SECRET
    : process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error('Storing a student key needs OPENTUTOR_KEY_SECRET or the legacy Supabase secret.');
  return Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), `opentutor/openrouter-key/${version}`, 32));
}

/** AES-256-GCM, bound to its student: a copy in another student's record will not open. */
export function sealKey(userId, apiKey) {
  const version = process.env.OPENTUTOR_KEY_SECRET ? 'v2' : 'v1';
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', cipherKey(version), iv).setAAD(Buffer.from(userId));
  const sealed = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()]);
  return [version, ...[iv, cipher.getAuthTag(), sealed].map((part) => part.toString('base64url'))].join('.');
}

export function openKey(userId, value) {
  try {
    const parts = String(value).split('.');
    if (parts.length !== 4) return null; // exactly 4 parts: version, iv, tag, sealed
    const [version, iv, tag, sealed] = parts;
    if (version !== 'v1' && version !== 'v2') return null;
    const decipher = createDecipheriv('aes-256-gcm', cipherKey(version), Buffer.from(iv, 'base64url'), { authTagLength: 16 })
      .setAAD(Buffer.from(userId))
      .setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(sealed, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null; // tampered, moved, or the secret rotated: the student reconnects
  }
}

export async function saveKey(state, apiKey, provider = 'openrouter', { requireActiveAccount = false } = {}) {
  if (!keyProviderName(provider)) throw new Error('Unknown key provider.');
  const sealed = sealKey(keyScope(state.userId, provider), apiKey);
  const value = `${provider}:${sealed}`;
  if (!requireActiveAccount) return state.writeKV(KEY, value);
  // #240: provider validation can finish after an account has been decommissioned.
  if (!(await state.writeActiveAccountKey(value))) throw new RequestError('Please sign in again.', 401);
}

export async function readKey(state) {
  const value = await state.readKV(KEY);
  if (!value) return null;
  const [tag, sealed] = String(value).split(':', 2);
  if (sealed === undefined) return { provider: 'openrouter', apiKey: openKey(state.userId, value) };
  if (!keyProviderName(tag) || value !== `${tag}:${sealed}`) return { provider: null, apiKey: null };
  return { provider: tag, apiKey: openKey(keyScope(state.userId, tag), sealed) };
}

export async function deleteKey(state) {
  await state.deleteKV(KEY);
}

/** A sealed key is stored, whether or not it still opens (one that won't open answers `reconnect`). */
export async function hasStoredKey(state) {
  return !!(await state.readKV(KEY));
}

export const TRIAL_LESSONS = 10;
export const ONBOARDING_MESSAGES = 12;
const TRIAL_CHAT_TURNS = 10;
// Answers inside trial lessons: 4 answered steps per lesson (STEPS in lesson-turn.js).
const TRIAL_TURNS_PER_LESSON = 4;
// One row per trial unit: `openrouter-trial:lesson:1`… (a hyphen: `_` is a LIKE wildcard in listKV).
const TRIAL = 'openrouter-trial:';
// #180: every trial call on the deployment's key, from any account, also takes one of the
// day's calls, so scripted signups cannot spend the whole OpenRouter budget. The rows live
// in the unnamed store, like the demo's (#153): `openrouter-trial-day:2026-09-28:1`…
const TRIAL_DAY = 'openrouter-trial-day:';
// Measured on production: a trial call costs about $0.0009 (two 5-call lessons, $0.009), and
// the deployment's key has a hard limit of $10 a month. 300 a day is about $8 a month at full
// use, so the budget lasts the month; 600 would be about $16 and run out mid-month.
export const TRIAL_CALLS_PER_DAY = 300;
const PURPOSES = new Map([
  ['lesson-start', 'lesson-plan'], ['lesson-continue', 'lesson-turn'], ['lesson-hint', 'lesson-hint'],
  ['lesson-visual', 'lesson-visual'], ['review-plan', 'review-plan'],
  ['onboarding', 'onboarding'], ['chat', 'chat'], ['custom-topic', 'topic-build:quick'],
  ['greeting', 'greeting'], ['demo', 'demo'], ['learner-context', 'learner-context'],
]);

const trialUsedMessage = () => {
  const n = trialLessons();
  return `You've used your ${n === 1 ? 'free lesson' : `${n} free lessons`}. Connect OpenRouter or add a provider key to keep learning.`;
};

const MESSAGES = {
  hint_limit: "You've used your free hints. Connect OpenRouter or add a provider key for more hints.",
  custom_topic: 'Creating your own topics needs a provider key. You can still learn any of the ready-made topics.',
  chat_limit: "You've used your free chat turns. Connect OpenRouter or add a provider key to keep chatting.",
  onboarding_limit: 'Connect OpenRouter or add a provider key to keep chatting, or pick a ready-made topic.',
  daily_limit: 'Free lessons are used up for today. Connect OpenRouter, add a provider key, or come back tomorrow.',
  reconnect: 'OpenRouter rejected your key. Please connect your account again.',
  no_credits: 'Your OpenRouter account is out of credits. Add credits at openrouter.ai, then try again.',
};

/** A student must add or fix their own key. Routes answer 402 with `.body`. */
export class KeyRequired extends Error {
  constructor(reason, message = reason === 'trial_used' ? trialUsedMessage() : MESSAGES[reason]) {
    super(message);
    this.reason = reason;
  }
  get body() {
    return { error: this.message, connect: true, reason: this.reason };
  }
}

export const isAccount = (state) => typeof state?.userId === 'string' && state.userId.startsWith('acct-');

function providerAdapter(provider, apiKey) {
  if (provider === 'anthropic') return new ClaudeSDKAdapter({
    apiKey, studentKey: true,
    cheapModel: process.env.OPENTUTOR_STUDENT_ANTHROPIC_CHEAP_MODEL || 'claude-haiku-4-5-20251001',
    strongModel: process.env.OPENTUTOR_STUDENT_ANTHROPIC_STRONG_MODEL || 'claude-sonnet-5-5',
  });
  if (provider === 'openai') return new OpenAIAdapter({
    apiKey, studentKey: true, baseURL: 'https://api.openai.com/v1',
    cheapModel: process.env.OPENTUTOR_STUDENT_OPENAI_CHEAP_MODEL || 'gpt-5.4-mini-2026-03-17',
    strongModel: process.env.OPENTUTOR_STUDENT_OPENAI_STRONG_MODEL || 'gpt-5.4-2026-03-05',
  });
  return new OpenRouterAdapter({ apiKey });
}

// #240: translate provider refusals into safe messages. Upstream text can contain the submitted key.
function keyRefusal(provider, err) {
  const name = keyProviderName(provider);
  if (err.status === 401) return new KeyRequired('reconnect', provider === 'openrouter'
    ? MESSAGES.reconnect : `${name} rejected the key. Check it or enter a new key.`);
  if (err.status === 402 || err.code === 'insufficient_quota' || err.error?.error?.type === 'insufficient_quota') {
    return new KeyRequired('no_credits', provider === 'openrouter'
      ? MESSAGES.no_credits : `${name} is out of credits or quota. Check billing with ${name} and try again.`);
  }
  if (err.status === 429) return new KeyRequired('no_credits', `${name} rate-limited the request. Wait a moment and try again.`);
  return null;
}

// #240: this one-token call checks access to the model the tutor actually uses.
export async function validateProviderKey(state, provider, apiKey) {
  try {
    await recordModelCall(providerAdapter(provider, apiKey), state, { purpose: 'key-validation', payer: 'student', trial: false },
      ['Reply OK.', [{ role: 'user', content: 'OK' }], { maxTokens: 1, timeout: 10_000 }]);
    return null;
  } catch (err) {
    const refusal = keyRefusal(provider, err);
    if (refusal) return { status: 400, error: refusal.message };
    const name = keyProviderName(provider);
    if (err.status === 403 || err.status === 404) return { status: 400, error: `${name} did not grant this key access to the tutor model.` };
    if (err.status === 400) return { status: 400, error: `${name} rejected the validation request. Check the key and its model access.` };
    return { status: 503, error: `${name} is unavailable for key validation right now. Try again.` };
  }
}

function studentAdapter(adapter, provider) {
  const student = Object.create(adapter);
  student.generate = async (...args) => {
    try {
      return await adapter.generate(...args);
    } catch (err) {
      // The original HTTP status has already reached the cost recorder. Callers can log this safe error.
      throw keyRefusal(provider, err) || new Error(`${keyProviderName(provider)} model call failed.`);
    }
  };
  return student;
}

// Each unit of a cap is its own row, `<prefix>1`…`<prefix><limit>`, and only one request
// can create a given row (insert-if-absent, then read back who won), so the caps hold
// across concurrent requests and serverless instances without a lock. Returns the key
// claimed, or null when all are taken. The trial and the landing-page demo (#153) use it.
export async function claimSlot(state, prefix, limit) {
  const taken = new Set((await state.listKV(prefix)).map((row) => row.key));
  const token = randomUUID();
  for (let slot = 1; slot <= limit; slot++) {
    const key = prefix + slot;
    if (taken.has(key)) continue;
    await state.insertKV(key, token);
    if ((await state.readKV(key)) === token) return key;
  }
  return null;
}

async function slotsUsed(state, kind) {
  return (await state.listKV(`${TRIAL}${kind}:`)).length;
}

// A typo must not end the trial or lift a cap. A deliberate zero disables it.
function trialLimit(name, fallback) {
  const value = String(process.env[name] ?? '').trim();
  const limit = /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(limit) ? limit : fallback;
}

export const trialLessons = () => trialLimit('OPENTUTOR_TRIAL_LESSONS', TRIAL_LESSONS);
const trialTurns = () => trialLessons() * TRIAL_TURNS_PER_LESSON;
const trialCallsPerDay = () => trialLimit('OPENTUTOR_TRIAL_CALLS_PER_DAY', TRIAL_CALLS_PER_DAY);
const trialChatTurns = () => trialLimit('OPENTUTOR_TRIAL_CHAT_TURNS', TRIAL_CHAT_TURNS);
const utcDay = () => new Date().toISOString().slice(0, 10);

export async function trialUsage(store, day) {
  const claimed = (await store.listKV(`${TRIAL_DAY}${day}:`)).length;
  return { claimed, limit: trialCallsPerDay() };
}

// One of today's trial calls (UTC days), or null when they are all taken. `forStudent(null)`
// is the unnamed store on the same SQLite connection or Supabase client. A day's first call
// clears earlier days, as the demo does; a sweep that fails is caught up by the next one.
async function claimTrialCall(state) {
  const root = await state.forStudent(null); // awaited, like every store method here
  const day = utcDay();
  const slot = await claimSlot(root, `${TRIAL_DAY}${day}:`, trialCallsPerDay());
  if (slot === `${TRIAL_DAY}${day}:1`) {
    try { await root.deleteKVBefore(TRIAL_DAY, day); } catch (err) { console.error('[trial] sweep failed:', err.message); }
  }
  return slot;
}

// The deployment's adapter, spending one trial slot on its first call of the request.
// A call the provider refused outright gives the slot back; one that may have been billed keeps it.
/**
 * #467: a caller whose text must not leave without the student's consent passes `beforeSend` in the
 * options. It runs here as an early check and again, unchanged, inside every adapter's generate()
 * immediately before the request or process spawn, after client initialisation (the adapters' contract).
 */
async function beforeSend(args) {
  const opts = args[2];
  if (typeof opts?.beforeSend !== 'function') return args;
  await opts.beforeSend();
  return args;
}

function metered(host, state, kind, limit, reason) {
  let slot = null;
  const adapter = Object.create(host);
  adapter.generate = async (...args) => {
    const claimed = !slot;
    if (claimed) {
      slot = await claimSlot(state, `${TRIAL}${kind}:`, limit);
      if (!slot) throw new KeyRequired(reason);
    }
    // The student's own cap first, so one account's burst cannot take more of the day than its
    // cap allows. When the day is spent, the student keeps the lesson or message just claimed.
    // A day's call is never given back: a failed call may still have been billed.
    if (!(await claimTrialCall(state))) {
      if (claimed) {
        await state.deleteKV(slot);
        slot = null;
      }
      throw new KeyRequired('daily_limit', kind === 'chat'
        ? 'Free chat is used up for today. Connect OpenRouter, add a provider key, or come back tomorrow.'
        : undefined);
    }
    try {
      return await host.generate(...args);
    } catch (err) {
      // Give the slot back only when the provider refused outright (an HTTP error status).
      // A timeout or a broken stream may already have been billed, so it keeps the slot.
      if (err.status) {
        await state.deleteKV(slot);
        slot = null;
      }
      throw err;
    }
  };
  return adapter;
}

/**
 * The adapter a student-triggered call runs on. `host` returns the deployment's
 * adapter and is only called when that is the answer. Throws KeyRequired.
 */
export async function adapterFor({ state, use, host, stage }) {
  if (!PURPOSES.has(use)) throw new Error(`Unknown model use: ${use}`);
  const purpose = use === 'custom-topic' && stage ? `topic-build:${stage}` : PURPOSES.get(use);
  const wrap = (base, payer, trial = false) => {
    const adapter = Object.create(base);
    adapter.generate = async (...args) => recordModelCall(base, state, { purpose, payer, trial }, await beforeSend(args));
    return adapter;
  };
  if (!isAccount(state)) return wrap(await host(), 'deployment');
  const key = await readKey(state);
  if (key) {
    // A stored key that no longer opens (tampered, or the secret changed) must not
    // quietly reopen the free trial: the student reconnects.
    const { provider, apiKey } = key;
    if (!apiKey) throw new KeyRequired('reconnect', provider === 'openrouter'
      ? MESSAGES.reconnect : 'Your saved key could not be opened. Enter a new key or connect OpenRouter.');
    return studentAdapter(wrap(providerAdapter(provider, apiKey), 'student'), provider);
  }
  // #298: Record inside the cap so a refused request cannot create a call row.
  const trialHost = () => wrap(host(), 'deployment', true);
  // A lesson in progress finishes on the trial's budget of answers. Metering each
  // answer stops concurrent answers to one step from each calling the model free.
  if (use === 'lesson-continue') {
    const limit = trialTurns();
    if ((await slotsUsed(state, 'turn')) >= limit) throw new KeyRequired('trial_used');
    return metered(trialHost(), state, 'turn', limit, 'trial_used');
  }
  if (use === 'lesson-hint') {
    const limit = trialTurns();
    if ((await slotsUsed(state, 'hint')) >= limit) throw new KeyRequired('hint_limit');
    return metered(trialHost(), state, 'hint', limit, 'hint_limit');
  }
  // The pre-checks answer before any header is written; `metered` enforces the cap.
  if (use === 'lesson-start') {
    const limit = trialLessons();
    if ((await slotsUsed(state, 'lesson')) >= limit) throw new KeyRequired('trial_used');
    return metered(trialHost(), state, 'lesson', limit, 'trial_used');
  }
  if (use === 'onboarding') {
    if ((await slotsUsed(state, 'onboarding')) >= ONBOARDING_MESSAGES) throw new KeyRequired('onboarding_limit');
    return metered(trialHost(), state, 'onboarding', ONBOARDING_MESSAGES, 'onboarding_limit');
  }
  // #279: the day's greeting is one of the day's shared trial calls, never a lesson or a message.
  // #211: reading a finished lesson for life context is one more of the day's shared trial calls,
  // never a lesson or a message of the student's own, and never past the day's cap.
  // #604: planning a scheduled transfer review uses the shared daily pool instead of burning a trial lesson slot.
  if (use === 'greeting' || use === 'learner-context' || use === 'review-plan') {
    const base = trialHost();
    const adapter = Object.create(base);
    adapter.generate = async (...args) => {
      if (!(await claimTrialCall(state))) throw new KeyRequired('daily_limit');
      return base.generate(...await beforeSend(args));
    };
    return adapter;
  }
  if (use === 'chat' || use === 'lesson-visual') {
    // #462: Ask has its own per-account allowance and spends the same daily calls as lessons.
    // #533: A requested visual shares Ask's allowance so it cannot spend a lesson or bypass the cap.
    const limit = trialChatTurns();
    if ((await slotsUsed(state, 'chat')) >= limit) throw new KeyRequired('chat_limit');
    return metered(trialHost(), state, 'chat', limit, 'chat_limit');
  }
  throw new KeyRequired('custom_topic');
}

/**
 * Whether a new topic can be built for this student: `adapterFor({ use: 'custom-topic' })` answers
 * for the owner and admin-provisioned students, and for an account only with its own key (#223).
 */
export async function canCreateTopics(state) {
  return !isAccount(state) || await hasStoredKey(state);
}

export async function trialLessonsLeft(state) {
  return Math.max(0, trialLessons() - (await slotsUsed(state, 'lesson')));
}

// #462: Ask can check before taking a message. The adapter still claims both slots atomically.
export async function trialChatStatus(state) {
  const remaining = Math.max(0, trialChatTurns() - (await slotsUsed(state, 'chat')));
  if (!remaining) return { remaining, reason: 'chat_limit' };
  const { claimed, limit } = await trialUsage(await state.forStudent(null), utcDay());
  return claimed >= limit ? { remaining, reason: 'daily_limit' } : { remaining };
}

/** One conversational turn from the browser: text of 1 to 4,000 characters, not all blank, else null.
 *  Refused rather than cut, so an answer is never graded on half of what the student wrote,
 *  and a blank one is never a billed model call (#159). */
export const turnText = (text) => (typeof text === 'string' && text.trim() && text.length <= 4000 ? text : null);

/** Onboarding history comes from the browser: keep real turns only, recent and short. */
export function trimHistory(history) {
  return (Array.isArray(history) ? history : [])
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
    .slice(-ONBOARDING_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
}
