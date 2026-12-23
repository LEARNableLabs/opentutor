/**
 * Telegram channel — Bot API via native fetch().
 * Supports long polling (default) and webhook mode.
 */

import { BaseChannel } from './base.js';
import { log } from '../logger.js';
import { sleep, retry } from '../helpers.js';
import { normalizeTelegramText, stripTelegramHtml } from '../message.js';
import { markdownToTelegramHTML } from '../markdown.js';

// Built-in Telegram Bot API message_effect_id for private-chat celebrations (#623).
export const EFFECT_CELEBRATE = '5046509860389126442';

const isPrivateChat = (chatId) => (typeof chatId === 'number' ? chatId > 0 : !String(chatId).startsWith('-'));

// #457: The bot only ever uses these, all in Telegram's free reaction set.
const REACTIONS = new Set(['👀', '💯', '👍', '🤔', '🔥', '🎉']);

export class TelegramChannel extends BaseChannel {
  constructor({ token, chatId, mode = 'polling', onUpdate, acceptPrivateChat, acceptGroupChat }) {
    super('telegram');
    this.token = token;
    this.chatId = chatId;
    this.mode = mode;
    this.onUpdate = onUpdate;
    this.acceptPrivateChat = acceptPrivateChat;
    this.acceptGroupChat = acceptGroupChat;
    this.api = `https://api.telegram.org/bot${token}`;
    this.offset = 0;
    this.running = false;
  }

  // ── Lifecycle ─────────────────────────────────────────────

  async start() {
    this.running = true;
    log.info({ mode: this.mode }, 'telegram channel started');
    if (this.mode === 'polling') this._poll();
  }

  async stop() {
    this.running = false;
  }

  // The bot's own @username, from getMe once; null when it can't be learned.
  async botUsername() {
    if (this._username === undefined) {
      try {
        this._username = (await this._call('getMe', {}))?.username?.toLowerCase() || null;
      } catch {
        return null;
      }
    }
    return this._username;
  }

  // ── Polling ───────────────────────────────────────────────

  async _poll() {
    while (this.running) {
      try {
        const updates = await this._call('getUpdates', {
          offset: this.offset,
          timeout: 30,
          allowed_updates: ['message', 'callback_query', 'poll_answer'],
        });

        for (const update of updates) {
          this.offset = update.update_id + 1;

          const chat = (update.message || update.callback_query?.message)?.chat;
          const sender = update.callback_query?.from || update.message?.from;
          if (chat?.id < 0 && this.acceptGroupChat?.(chat.id, sender)) {
            if (!['group', 'supergroup'].includes(chat.type) || update.message?.sender_chat) continue;
          } else if (this.chatId && chat?.id && chat.id !== this.chatId) {
            if (chat.type !== 'private' || sender?.id !== chat.id || !this.acceptPrivateChat?.(chat.id)) continue;
          }

          try {
            await this.onUpdate(update);
          } catch (err) {
            log.error({ err, update_id: update.update_id }, 'telegram: handler error');
          }
        }
      } catch (err) {
        log.error({ err }, 'telegram: poll error');
        await sleep(5000);
      }
    }
  }

  // ── Send methods ──────────────────────────────────────────

  async sendMessage(chatId, text, { markdown = false, plainText = false, replyTo, messageEffectId, ...options } = {}) {
    // #290: The caller opts in per message; current bot replies already contain Telegram HTML.
    const normalizedText = plainText ? String(text) : markdown ? markdownToTelegramHTML(text) : normalizeTelegramText(text);
    const body = {
      chat_id: chatId,
      text: normalizedText,
      ...(plainText ? {} : { parse_mode: 'HTML' }),
      ...options,
    };
    // #457: Quote the student's message. allow_sending_without_reply keeps a deleted original from failing the send.
    if (replyTo) body.reply_parameters = { message_id: replyTo, allow_sending_without_reply: true };
    // #623: Message effects are only supported in private chats and must degrade cleanly if refused.
    if (messageEffectId && isPrivateChat(chatId)) body.message_effect_id = messageEffectId;
    if (options.buttons) {
      body.reply_markup = { inline_keyboard: options.buttons };
      delete body.buttons;
    }
    if (options.disablePreview === false) {
      // keep preview (default for plain URLs)
    } else if (normalizedText.includes('<a href=')) {
      body.disable_web_page_preview = true;
    }
    try {
      return await this._send(body);
    } catch (err) {
      if (plainText || !String(err.message).includes("can't parse entities")) throw err;
      log.warn({ err }, 'telegram: invalid HTML, retrying as plain text');
      const fallback = { ...body, text: stripTelegramHtml(normalizedText) };
      delete fallback.parse_mode;
      return this._send(fallback);
    }
  }

  // #457 / #623: A refused quote or message_effect_id must never cost the reply. The decorated
  // attempt is tried once; any non-parse failure resends the message plain, with the usual retries.
  async _send(body) {
    if (!body.reply_parameters && !body.message_effect_id) return this._call('sendMessage', body);
    try {
      return await this._call('sendMessage', body, { attempts: 1 });
    } catch (err) {
      if (String(err.message).includes("can't parse entities")) throw err;
      log.warn({ chat_id: body.chat_id }, 'telegram: decorated send failed, retrying plain');
      const plain = { ...body };
      delete plain.reply_parameters;
      delete plain.message_effect_id;
      return this._call('sendMessage', plain);
    }
  }

  /**
   * #457: Mark a student's message with one emoji from Telegram's reaction set. Best effort:
   * one attempt, never throws, logs the failure without the message or the emoji's context.
   */
  async react(chatId, messageId, emoji) {
    if (!REACTIONS.has(emoji) || !messageId) return false;
    try {
      await this._call('setMessageReaction', {
        chat_id: chatId, message_id: messageId, reaction: [{ type: 'emoji', emoji }],
      }, { attempts: 1, timeoutMs: 5_000 });
      return true;
    } catch (err) {
      log.warn({ chat_id: chatId, reason: err.name }, 'telegram: reaction failed');
      return false;
    }
  }

  async sendPoll(chatId, question, pollOptions, quiz = {}) {
    const body = {
      chat_id: chatId,
      question,
      // Bot API 7.3 made options InputPollOption objects; plain strings are no longer documented.
      options: pollOptions.map((option) => (typeof option === 'string' ? { text: option } : option)),
      is_anonymous: false,
    };
    if (quiz.correctOptionId !== undefined) {
      body.type = 'quiz';
      // Bot API 9.6 (April 2026) replaced correct_option_id with correct_option_ids. Both are
      // sent: Telegram ignores a parameter it doesn't know, so either server version gets one.
      body.correct_option_ids = [quiz.correctOptionId];
      body.correct_option_id = quiz.correctOptionId;
      if (quiz.explanation) body.explanation = quiz.explanation;
    }
    return this._call('sendPoll', body);
  }

  async sendPhoto(chatId, photoSource, caption = '') {
    // photoSource can be a file path or URL
    // For file uploads, use multipart form data
    const form = new FormData();
    form.append('chat_id', chatId);
    if (caption) {
      form.append('caption', caption);
      form.append('parse_mode', 'HTML');
    }

    if (typeof photoSource === 'string' && photoSource.startsWith('http')) {
      form.append('photo', photoSource);
    } else {
      const blob = await import('fs/promises').then((f) => f.readFile(photoSource));
      form.append('photo', new Blob([blob]), 'photo.png');
    }

    const res = await fetch(`${this.api}/sendPhoto`, { method: 'POST', body: form });
    const data = await res.json();
    if (!data.ok) throw new Error(`sendPhoto: ${JSON.stringify(data)}`);
    return data.result;
  }

  async sendSceneAnimation(chatId, scene) {
    const { captureSceneAnimation } = await import('../../../scripts/scene-renderer.js');
    const animation = await captureSceneAnimation(scene);
    if (!animation) return false;
    await this.sendAnimation(chatId, animation);
    return true;
  }

  async sendAnimation(chatId, animation) {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('animation', new Blob([animation], { type: 'video/mp4' }), 'scene.mp4');
    const response = await fetch(`${this.api}/sendAnimation`, {
      method: 'POST', body: form, signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error('Telegram could not send the lesson animation.');
    return result.result;
  }

  async answerCallback(callbackId, text = '') {
    return this._call('answerCallbackQuery', {
      callback_query_id: callbackId,
      text,
    });
  }

  async sendTyping(chatId) {
    return this._call('sendChatAction', { chat_id: chatId, action: 'typing' });
  }

  async registerCommands(commands) {
    return this._call('setMyCommands', { commands });
  }

  /** What Telegram shows in an empty chat with the bot (up to 512 characters) and on its profile (120). */
  async setDescriptions({ description, shortDescription }) {
    await this._call('setMyDescription', { description }, { timeoutMs: 10_000 });
    await this._call('setMyShortDescription', { short_description: shortDescription }, { timeoutMs: 10_000 });
  }

  async editMessageButtons(chatId, messageId, buttons = []) {
    return this._call('editMessageReplyMarkup', {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: { inline_keyboard: buttons },
    });
  }

  /** Download address of a file a student sent (#25). It holds the bot token: never log it. */
  async getFileUrl(fileId) {
    const file = await this._call('getFile', { file_id: fileId }, { timeoutMs: 10_000 });
    return `https://api.telegram.org/file/bot${this.token}/${file.file_path}`;
  }

  // ── Internal ──────────────────────────────────────────────

  async _call(method, body = {}, { timeoutMs, attempts = 3 } = {}) {
    // #479: A Telegram error can quote a plain-text dev summary back into retry logs.
    const privateError = method === 'sendMessage' && !body.parse_mode;
    return retry(async () => {
      const res = await fetch(`${this.api}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        // Per attempt; getUpdates long-polls, so only callers that ask get a limit.
        ...(timeoutMs && { signal: AbortSignal.timeout(timeoutMs) }),
      });
      const data = await res.json();
      if (data.ok) return data.result;
      if (data.error_code === 429) {
        const retryAfter = data.parameters?.retry_after || 5;
        await sleep(retryAfter * 1000);
        throw new Error(`Telegram rate limited (retry_after: ${retryAfter}s)`);
      }
      throw new Error(`Telegram ${method}: ${data.description}`);
    }, { maxAttempts: attempts, baseDelay: 1000, label: `telegram:${method}`, privateError });
  }
}
