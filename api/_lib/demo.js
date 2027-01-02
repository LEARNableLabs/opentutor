// The landing page's example lesson (#153): a visitor who is not signed in answers
// the card's question and gets one real reply, on the deployment's key. The route is
// public, so each reply claims its caps before the model is called, one row per unit
// (claimSlot), in the unnamed root store beside the account registry.
import { createHmac, randomBytes } from 'node:crypto';
import { getState, getAdapter } from './init.js';
import { sameOrigin } from '../../lib/core/accounts.js';
import { adapterFor, claimSlot } from '../../lib/core/llm-access.js';
import { buildDemoPrompt, DEMO_TOPICS } from '../../lib/core/prompts.js';

// #639, #695: let visitors hold a real 60-to-100 round conversation on the intro chat,
// bounded per visitor and per day before any model call is spent.
export const DEMO_PER_IP = 60;
export const DEMO_PER_DAY = 3000;
export const DEMO_PER_IP_DEEPSEEK = 100;
export const DEMO_PER_DAY_DEEPSEEK = 5000;
export const DEMO_MAX_CHARS = 300;
// A topic's thread no longer ends at a fixed turn: the model sees only its last exchanges,
// and the route refuses a longer history, so each request's size and cost stay bounded.
export const DEMO_HISTORY_WINDOW = 8;
export const DEMO_MAX_HISTORY = 20;
const REPLY_MAX_CHARS = 800;
const BUSY = 'The demo is busy right now. Create a free account to try a full lesson.';
// Without a server secret, the key lasts as long as the process: enough for one local server.
const PROCESS_KEY = randomBytes(32);

// The address is stored only as a truncated HMAC, keyed with a server secret and salted
// with the day, so a row can neither be reversed nor linked to the same visitor tomorrow.
function visitor(req, day) {
  const ip =
    String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim() ||
    String(req.headers?.['x-real-ip'] || '').trim() ||
    req.socket?.remoteAddress ||
    '';
  const secret =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.OPENTUTOR_PASSWORD || PROCESS_KEY;
  return createHmac('sha256', secret).update(`opentutor-demo-ip:${day}:${ip}`).digest('hex').slice(0, 16);
}

// A day's first reply clears earlier days' rows. ISO dates sort in order, so every earlier
// day's keys sort before today's: two bounded deletes, however many rows or days there
// are, and no listing that a capped response could cut short. A sweep that fails is
// caught up by the next one.
async function sweep(store, day) {
  await store.deleteKVBefore('demo:day:', day);
  await store.deleteKVBefore('demo:ip:', day);
}

function parseDemoHistory(raw) {
  if (raw == null) return null;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length % 2 !== 0 || raw.length > DEMO_MAX_HISTORY * 2) return false;
  const parsed = [];
  for (let i = 0; i < raw.length; i += 2) {
    const prevUser = raw[i];
    const prevAssistant = raw[i + 1];
    const userContent = typeof prevUser?.content === 'string' ? prevUser.content.trim() : '';
    const assistantContent = typeof prevAssistant?.content === 'string' ? prevAssistant.content.trim() : '';
    if (prevUser?.role !== 'user' || !userContent || userContent.length > DEMO_MAX_CHARS) return false;
    if (prevAssistant?.role !== 'assistant' || !assistantContent || assistantContent.length > REPLY_MAX_CHARS) return false;
    parsed.push({ role: 'user', content: userContent }, { role: 'assistant', content: assistantContent });
  }
  return parsed;
}

// The concrete model that answers the demo: the cheap tier of the deployment's adapter,
// after a tiered configuration picks its backend (as model-call records name it).
export function demoModel(adapter) {
  const backend = adapter?.forTier?.('cheap') ?? adapter;
  return String(backend?.extraBody?.model ?? backend?.cheapModel ?? backend?.models?.cheap ?? '');
}

// A typo must not lift a cap: only a whole number overrides the default.
function envLimit(name, fallback) {
  const value = String(process.env[name] ?? '').trim();
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : fallback;
}

export function demoLimits(model) {
  const deepseek = /deepseek/i.test(String(model || ''));
  return {
    perIp: envLimit('OPENTUTOR_DEMO_PER_VISITOR', deepseek ? DEMO_PER_IP_DEEPSEEK : DEMO_PER_IP),
    perDay: envLimit('OPENTUTOR_DEMO_PER_DAY', deepseek ? DEMO_PER_DAY_DEEPSEEK : DEMO_PER_DAY),
  };
}

export function demoHandler({ getStore = getState, host = getAdapter, perIp: fixedPerIp, perDay: fixedPerDay } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Please try the demo on OpenTutor.' });
    let stage = 'validate';
    try {
      const answer = typeof req.body?.answer === 'string' ? req.body.answer.trim() : '';
      if (!answer || answer.length > DEMO_MAX_CHARS)
        return res.status(400).json({ error: `Write an answer of up to ${DEMO_MAX_CHARS} characters.` });
      const topic = req.body?.topic == null ? 'game-theory' : String(req.body.topic).trim();
      if (!Object.hasOwn(DEMO_TOPICS, topic)) return res.status(400).json({ error: 'Unknown demo topic.' });
      const history = parseDemoHistory(req.body?.history);
      if (history === false) return res.status(400).json({ error: 'Invalid demo follow-up context.' });
      stage = 'store';
      const store = await getStore();
      const day = new Date().toISOString().slice(0, 10); // UTC
      const today = `demo:day:${day}:`;
      stage = 'adapter';
      const adapter = await adapterFor({ state: store, use: 'demo', host });
      const limits = demoLimits(demoModel(adapter));
      const perIp = fixedPerIp ?? limits.perIp;
      const perDay = fixedPerDay ?? limits.perDay;
      // #639: the page learns the visitor's allowance from each answer instead of assuming it.
      const busy = (visitorDone) =>
        res.status(429).json({ error: BUSY, signup: true, limit: perIp, perDay, ...(visitorDone && { remaining: 0 }) });
      // A full day turns visitors away before they claim anything; the claims enforce both caps.
      stage = 'quota';
      if ((await store.listKV(today)).length >= perDay) return busy();
      const ipPrefix = `demo:ip:${day}:${visitor(req, day)}:`;
      const ipSlot = await claimSlot(store, ipPrefix, perIp);
      if (!ipSlot) return busy(true);
      const slot = await claimSlot(store, today, perDay);
      if (!slot) return busy();
      if (slot === `${today}1`) await sweep(store, day).catch((err) => console.error('[demo] sweep:', err.message));
      // Slots are not refunded: a failed call may still have been billed.
      // #632: the allowance spans topics, so the visitor's last slot closes the demo, whichever
      // topic it is in; otherwise its question could never be answered.
      const used = Number(ipSlot.slice(ipPrefix.length));
      const isFinalTurn = used >= perIp;
      const { system, model } = buildDemoPrompt({ topic, final: isFinalTurn });
      const recent = history ? history.slice(-DEMO_HISTORY_WINDOW * 2) : [];
      const messages = [...recent, { role: 'user', content: answer }];
      stage = 'model';
      const { text } = await adapter.generate(system, messages, { model, maxTokens: 256, timeout: 30_000 });
      const reply = String(text || '').trim().slice(0, REPLY_MAX_CHARS);
      if (!reply) throw Object.assign(new Error('empty reply'), { code: 'EMPTY_REPLY' });
      return res.status(200).json({ reply, topic, final: isFinalTurn, limit: perIp, remaining: Math.max(0, perIp - used) });
    } catch (err) {
      const status = Number.isInteger(err?.status) ? err.status : undefined;
      const code = typeof err?.code === 'string' && /^[A-Z0-9_-]{1,40}$/i.test(err.code) ? err.code : undefined;
      // #355, #703: provider error text can echo the guest's answer; log only stage and safe metadata.
      console.error('[demo] Could not generate a reply', { stage, ...(status !== undefined && { status }), ...(code && { code }) });
      return res.status(503).json({ error: 'The tutor is unavailable right now. Please try again later.' });
    }
  };
}
