// OpenRouter OAuth (#132) and pasted student keys (#246, #240) share one sealed slot.
import { createHash, randomBytes } from 'node:crypto';
import { getState } from './init.js';
import { authenticateRequest, authFailure } from './auth.js';
import { cookies, originFor, setCookie, signFlow, readFlow } from '../../lib/core/accounts.js';
import { saveKey, readKey, deleteKey, keyProviderName, validateProviderKey, trialLessonsLeft, trialChatStatus, TRIAL_LESSONS } from '../../lib/core/llm-access.js';
import { RequestError } from '../../lib/core/errors.js';

const FLOW = 'ot_openrouter';
const api = () => process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';

async function fetchKeyInfo(apiKey, fetchImpl) {
  const res = await fetchImpl(`${api()}/key`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(10_000) });
  return { status: res.status, info: res.ok ? (await res.json()).data || null : null };
}

const keyInfo = async (apiKey, fetchImpl) => (await fetchKeyInfo(apiKey, fetchImpl)).info;

export function openrouterHandler({ getStore = getState, fetchImpl = fetch } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
    // Also enforces same-origin on cookie-authenticated POSTs.
    const auth = await authenticateRequest(req, () => getStore());
    if (!auth.ok) {
      const { status, body } = authFailure(auth);
      return res.status(status).json(body);
    }
    if (!auth.account) return res.status(403).json({ error: 'Only self-signup accounts can save their own provider key.' });
    try {
      const state = await getStore(auth.userId, auth.account?.generation);
      const storeKey = (apiKey, provider) => saveKey(state, apiKey, provider, { requireActiveAccount: true });
      if (req.method === 'GET') {
        const key = await readKey(state);
        // #462: surface confirmed key refusals before typing. A lookup outage leaves the key connected.
        const { status, info } = key?.provider === 'openrouter' && key.apiKey
          ? await fetchKeyInfo(key.apiKey, fetchImpl).catch(() => ({})) : {};
        const limitRemaining = info?.limit_remaining ?? null;
        let reason;
        if (key && (!key.apiKey || status === 401)) reason = 'reconnect';
        else if (status === 402 || (typeof limitRemaining === 'number' && limitRemaining <= 0)) reason = 'no_credits';
        const chat = key ? { remaining: null, ...(reason && { reason }) } : await trialChatStatus(state);
        return res.status(200).json({
          connected: Boolean(key), ...(key && { provider: key.provider }), trialLessons: TRIAL_LESSONS,
          trialLessonsLeft: await trialLessonsLeft(state), limitRemaining, chat,
        });
      }
      const { action, code } = req.body || {};
      if (action === 'start') {
        const verifier = randomBytes(32).toString('base64url');
        // The signed flow binds the verifier to this account for ten minutes.
        setCookie(req, res, FLOW, signFlow({ intent: 'openrouter', id: auth.userId, verifier }, 600), 600);
        const url = new URL('https://openrouter.ai/auth');
        url.searchParams.set('callback_url', `${originFor(req)}/learn.html`);
        url.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
        url.searchParams.set('code_challenge_method', 'S256');
        // #515: OpenRouter prefills an editable USD limit on the consent page.
        url.searchParams.set('limit', '1');
        return res.status(200).json({ url: url.toString() });
      }
      if (action === 'connect') {
        if (typeof code !== 'string' || !code || code.length > 2048) return res.status(400).json({ error: 'This OpenRouter link is invalid.' });
        const flow = readFlow(cookies(req)[FLOW]);
        if (flow?.intent !== 'openrouter' || flow.id !== auth.userId) return res.status(400).json({ error: 'This connection expired. Please start again.' });
        setCookie(req, res, FLOW, '', 0);
        const exchange = await fetchImpl(`${api()}/auth/keys`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, code_verifier: flow.verifier, code_challenge_method: 'S256' }),
          signal: AbortSignal.timeout(10_000),
        });
        const apiKey = exchange.ok ? (await exchange.json()).key : null;
        // Only a plain printable token may reach a header: anything else would be echoed in the error.
        const info = typeof apiKey === 'string' && /^[\x21-\x7e]{1,512}$/.test(apiKey) ? await keyInfo(apiKey, fetchImpl) : null;
        if (!info) return res.status(502).json({ error: 'OpenRouter did not accept the connection. Please try again.' });
        await storeKey(apiKey);
        return res.status(200).json({ connected: true, freeTier: !!info.is_free_tier, limitRemaining: info.limit_remaining ?? null });
      }
      if (action === 'save') {
        const { provider = 'openrouter' } = req.body;
        const name = keyProviderName(provider);
        if (!name) return res.status(400).json({ error: 'Choose OpenRouter, Anthropic, or OpenAI.' });
        const apiKey = typeof req.body.key === 'string' ? req.body.key.trim() : '';
        if (!/^[\x21-\x7e]{1,512}$/.test(apiKey)) return res.status(400).json({ error: `Paste your ${name} key.` });
        // #240: share the existing slot so switching providers takes one write, after validation.
        if (provider !== 'openrouter') {
          const failure = await validateProviderKey(state, provider, apiKey);
          if (failure) return res.status(failure.status).json({ error: failure.error });
          await storeKey(apiKey, provider);
          return res.status(200).json({ connected: true, provider });
        }
        const info = await keyInfo(apiKey, fetchImpl);
        if (!info) return res.status(400).json({ error: 'OpenRouter did not accept that key. Check it and try again.' });
        await storeKey(apiKey);
        return res.status(200).json({ connected: true, freeTier: !!info.is_free_tier, limitRemaining: info.limit_remaining ?? null });
      }
      if (action === 'disconnect') {
        await deleteKey(state);
        return res.status(200).json({ connected: false });
      }
      return res.status(400).json({ error: 'Unknown action.' });
    } catch (err) {
      if (err instanceof RequestError) return res.status(err.status).json({ error: err.message });
      console.error('[provider-key] Could not complete the key request.');
      return res.status(503).json({ error: 'Key settings are unavailable right now. Try again.' });
    }
  };
}
