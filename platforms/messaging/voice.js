/**
 * Telegram voice messages → text (#25). The router handles the text as if it had been typed.
 * Audio stays in memory, and neither it nor the transcript is ever logged.
 */

import { transcriberFromEnv, transcribe } from '../../lib/adapters/whisper.js';
import { keepTyping } from './typing.js';
import { opusSeconds } from './opus-duration.js';
import { log } from './logger.js';

// What one message may cost. Five minutes of Telegram voice is well under 5 MB. The stated
// duration only saves a download: the recording's own length is checked before it is sent on.
export const MAX_VOICE_SECONDS = 300;
export const MAX_VOICE_BYTES = 5 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30_000;
// sendMessage adds a blank line before each line it reads as an option, at most one character in
// three: 3,000 can become 4,000, which leaves room for the label under Telegram's 4,096.
const ECHO_CHUNK = 3_000;

const TOO_LONG = `I can take voice messages up to ${MAX_VOICE_SECONDS / 60} minutes. Send it in shorter parts, or type it.`;
const TOO_LARGE = 'That recording is too large for me. Send a shorter one, or type your answer.';

// Speech-to-text punctuates, and the lesson matches these words exactly.
const CONTROL_PHRASE = /^(skip|move on|next|go deeper|explain more)[.!]+$/i;

const toldUnavailable = new Set(); // chats already told, since this process started

/** The words in a voice message, or null when there is nothing to handle. */
export async function readVoice(voice, chatId, channel, { echo = true } = {}) {
  const backend = transcriberFromEnv();
  if (!backend) {
    if (!toldUnavailable.has(chatId)) {
      await channel.sendMessage(chatId, "Voice messages aren't available here yet — please type your message instead.");
      toldUnavailable.add(chatId);
    }
    return null;
  }

  const refuse = async (message) => {
    await channel.sendMessage(chatId, message);
    return null;
  };
  if (voice.duration > MAX_VOICE_SECONDS) {
    return refuse(TOO_LONG);
  }
  if (voice.file_size > MAX_VOICE_BYTES) return refuse(TOO_LARGE);

  channel.sendTyping(chatId).catch(() => {});
  const stopTyping = keepTyping(channel, chatId);
  let text;
  let stage = 'download';
  try {
    const audio = await download(await channel.getFileUrl(voice.file_id));
    if (!audio) return await refuse(TOO_LARGE);
    const seconds = opusSeconds(audio);
    if (seconds === null) return await refuse("I couldn't read that recording. Record a new voice message, or type it.");
    // A second of grace: Telegram states whole seconds.
    if (seconds > MAX_VOICE_SECONDS + 1) return await refuse(TOO_LONG);
    stage = 'transcription';
    text = await transcribe(audio, backend);
  } catch (err) {
    // Never the error itself: a fetch error can hold the download URL, and so the bot token.
    log.warn({ backend: backend.name, stage, status: err.status, reason: err.name, duration: voice.duration }, 'voice transcription failed');
    return refuse("I couldn't transcribe that voice message. Try again, or type it.");
  } finally {
    stopTyping();
  }

  log.info({ backend: backend.name, duration: voice.duration }, 'voice transcribed');
  if (!text) return refuse("I couldn't hear any words in that. Try again, or type it.");
  if (echo) await showTranscript(text, chatId, channel);
  return text.replace(CONTROL_PHRASE, '$1');
}

// Null when the file is over the limit: Telegram's file_size is optional, so count the bytes.
async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) {
    const err = new Error('voice download failed');
    err.status = response.status;
    throw err;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_VOICE_BYTES) return null; // leaving the loop cancels the download
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// The student sees what the tutor will read, before the reply to it. Entities keep spoken
// symbols literal: sendMessage would otherwise read ** and __ as bold.
async function showTranscript(text, chatId, channel) {
  const parts = text.match(new RegExp(`[\\s\\S]{1,${ECHO_CHUNK}}`, 'g'));
  for (const [index, part] of parts.entries()) {
    const literal = part.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      .replaceAll('*', '&#42;').replaceAll('_', '&#95;');
    const label = index ? '' : '🎙️ I heard:\n';
    const hint = index === parts.length - 1 ? '\n\nIf I misheard, type what you meant.' : '';
    await channel.sendMessage(chatId, `${label}<i>${literal}</i>${hint}`);
  }
}
