/**
 * Speech-to-text over the OpenAI-shaped `/audio/transcriptions` endpoint: OpenAI Whisper or
 * Groq Whisper (#25). Native fetch, as in the LLM adapters. Not a BaseLLMAdapter: it takes
 * audio, not a conversation.
 */

const BACKENDS = {
  // Groq first: with both keys set it is the free tier (#25's auto-detect order).
  groq: () => ({
    apiKey: process.env.GROQ_API_KEY,
    baseURL: 'https://api.groq.com/openai/v1',
    model: process.env.GROQ_TRANSCRIBE_MODEL || 'whisper-large-v3-turbo',
  }),
  // OPENAI_BASE_URL is where this key belongs, so a gateway's key never goes to api.openai.com.
  openai: () => ({
    apiKey: process.env.OPENAI_API_KEY,
    baseURL: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    model: process.env.OPENAI_TRANSCRIBE_MODEL || 'whisper-1',
  }),
};

/** The configured backend, or null when voice isn't available. WHISPER_BACKEND picks one. */
export function transcriberFromEnv() {
  const chosen = process.env.WHISPER_BACKEND;
  for (const name of chosen ? [chosen] : Object.keys(BACKENDS)) {
    const backend = Object.hasOwn(BACKENDS, name) ? BACKENDS[name]() : null;
    if (backend?.apiKey) return { name, ...backend };
  }
  return null;
}

/**
 * Transcribe one OGG/Opus recording. Errors carry only a status: a response body can quote
 * the key or the speech, and neither belongs in a log (#25).
 */
export async function transcribe(audio, { name, apiKey, baseURL, model }, { timeoutMs = 60_000 } = {}) {
  const form = new FormData();
  // Both services read the format from the extension, and list .ogg but not Telegram's .oga.
  form.append('file', new Blob([audio], { type: 'audio/ogg' }), 'voice.ogg');
  form.append('model', model);

  const response = await fetch(`${baseURL.replace(/\/+$/, '')}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const err = new Error(`${name} transcription: HTTP ${response.status}`);
    err.status = response.status;
    throw err;
  }
  const { text } = await response.json();
  if (typeof text !== 'string') throw new Error(`${name} transcription: no text in the reply`);
  return text.trim();
}
