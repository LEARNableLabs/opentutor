/**
 * Acknowledge and quote the student's message (#457).
 * `replyingTo` wraps the channel for one inbound message: the first message sent to that chat
 * quotes it, and the message gets a "seen" reaction. Nothing here may block or lose a reply,
 * and nothing here logs message text.
 */

import { log } from './logger.js';

export const SEEN = '👀';

/** A channel whose first sendMessage into the message's own chat quotes it. Other chats (a group's DM feedback) are untouched. */
export function replyingTo(channel, message) {
  const chatId = message?.chat?.id;
  const messageId = message?.message_id;
  if (!channel || !chatId || !messageId) return channel;
  const view = Object.create(channel);
  let quoted = false;
  view.inbound = { chatId, messageId, seen: Promise.resolve() };
  view.sendMessage = (to, text, options = {}) => {
    if (to !== chatId || quoted) return channel.sendMessage.call(view, to, text, options);
    quoted = true;
    return channel.sendMessage.call(view, to, text, { ...options, replyTo: messageId });
  };
  return view;
}

/** React 👀 without waiting: the reply is generated meanwhile. */
export function markSeen(channel) {
  const inbound = channel?.inbound;
  if (!inbound || typeof channel.react !== 'function') return;
  inbound.seen = Promise.resolve(channel.react(inbound.chatId, inbound.messageId, SEEN)).catch((err) => {
    log.warn({ reason: err?.name }, 'seen reaction failed');
  });
}

/** 💯 correct, 👍 partial, 🤔 not yet, for a graded answer (score 0-1). Runs after the 👀, so it can't be overwritten by it. */
export async function reactToResult(channel, score) {
  const inbound = channel?.inbound;
  if (!inbound || typeof channel.react !== 'function' || typeof score !== 'number') return;
  const emoji = score >= 0.85 ? '💯' : score >= 0.5 ? '👍' : '🤔';
  try {
    await inbound.seen;
    await channel.react(inbound.chatId, inbound.messageId, emoji);
  } catch (err) {
    log.warn({ reason: err?.name }, 'result reaction failed');
  }
}
