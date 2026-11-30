/**
 * Structured message delivery for conversational replies.
 * A leading icon marks each independently delivered section.
 */

import { createHash } from 'node:crypto';

const ANCHORS = ['🧭', '🎯', '🧠', '💡', '❓', '✏️', '📌'];
const TELEGRAM_SAFE_LIMIT = 3_900;
const NUMBERED_OPTION = /^\s*(?:[1-9](?:\ufe0f?\u20e3)?[.)]?|[A-D][.)])\s+/i;
const NUMBERED_CHOICE = /^\s*([1-9])(?:\ufe0f?\u20e3|[.)])\s+(.+)/;
// Match whole Telegram tags so operators and type names survive HTML and its fallback (#324).
const TELEGRAM_TAG = /<\/?(?:b|strong|i|em|u|ins|s|strike|del|a|code|pre|span|tg-spoiler|tg-emoji|blockquote)(?:[ \t]+(?:[^"'<>\n]|"[^"]*"|'[^']*')*)?\/?>/gi;
const BARE_AMPERSAND = /&(?!(?:lt|gt|amp|quot|#\d+|#x[\da-fA-F]+);)/g;
const TAG_OR_LESS_THAN = new RegExp(`${TELEGRAM_TAG.source}|<`, 'gi');
const NAMED_ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"' };

function numberedChoices(text) {
  const choices = [];
  let groups = 0;
  let previous = 0;

  for (const line of String(text).split('\n')) {
    const match = line.match(NUMBERED_CHOICE);
    if (!match) continue;
    const number = Number(match[1]);
    if (!choices.length || number <= previous) groups += 1;
    choices.push({ number, label: match[2] });
    previous = number;
  }

  const distinct = new Set(choices.map((choice) => choice.number)).size === choices.length;
  return groups === 1 && choices.length >= 2 && distinct ? choices : [];
}

// #255: a button names the question it came with, as lesson answer buttons do (#259).
const choiceData = (text, number) => `ot_${createHash('sha256').update(text).digest('hex').slice(0, 8)}_${number}`;

export function buildNumberChoiceButtons(text) {
  const buttons = numberedChoices(text).map(({ number }) => ({
    text: String(number),
    callback_data: choiceData(String(text), number),
  }));
  const rows = [];
  for (let index = 0; index < buttons.length; index += 4) {
    rows.push(buttons.slice(index, index + 4));
  }
  return rows;
}

/** The words of the option a tapped button stands for, or null when it isn't one of this question's (#255). */
export function chosenOptionText(question, data) {
  const chosen = numberedChoices(question).find(({ number }) => choiceData(String(question), number) === data);
  return chosen ? stripTelegramHtml(normalizeTelegramText(chosen.label)).trim() : null;
}

/** The reply when a student asks for a course that already exists: nothing is built, so say where they are (#316). */
export function existingCourseMessage({ topic, completed, total, percent, current }) {
  return [
    `📚 <b>${topic}</b> is ready — ${completed}/${total} lessons done (${percent}%).`,
    current ? `Next: <i>${current.title}</i>` : 'All lessons completed.',
    '',
    "It's now your default topic. Type /next to continue.",
  ].join('\n');
}

export function normalizeTelegramText(text) {
  const html = String(text)
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/__([^_\n]+)__/g, '<b>$1</b>')
    .replace(BARE_AMPERSAND, '&amp;')
    .replace(TAG_OR_LESS_THAN, (tag) => tag === '<' ? '&lt;' : tag);
  const lines = html.split('\n');
  const spaced = [];

  for (const line of lines) {
    if (NUMBERED_OPTION.test(line) && spaced.length && spaced.at(-1).trim()) {
      spaced.push('');
    }
    spaced.push(line);
  }

  return spaced.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function stripTelegramHtml(text) {
  return String(text)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(TELEGRAM_TAG, '')
    .replace(/&(lt|gt|amp|quot|#\d+|#x[\da-fA-F]+);/g, (entity, value) => {
      if (value in NAMED_ENTITIES) return NAMED_ENTITIES[value];
      const codePoint = Number(value.replace(/^#x/, '0x').replace(/^#/, ''));
      return codePoint <= 0x10ffff && (codePoint < 0xd800 || codePoint > 0xdfff)
        ? String.fromCodePoint(codePoint)
        : entity;
    });
}

function splitForTelegram(text) {
  const parts = [];
  let remaining = text.trim();
  while (remaining.length > TELEGRAM_SAFE_LIMIT) {
    const window = remaining.slice(0, TELEGRAM_SAFE_LIMIT + 1);
    const boundary = Math.max(window.lastIndexOf('\n'), window.lastIndexOf(' '));
    const index = boundary > 0 ? boundary : TELEGRAM_SAFE_LIMIT;
    parts.push(remaining.slice(0, index).trim());
    remaining = remaining.slice(index).trim();
  }
  if (remaining) parts.push(remaining);
  return parts;
}

export function splitStructuredMessage(text) {
  const chunks = [];
  let current = null;

  for (const line of text.split('\n')) {
    const anchor = ANCHORS.find((icon) => line.trimStart().startsWith(icon));
    if (anchor) {
      if (current?.text.trim()) chunks.push({ ...current, text: current.text.trim() });
      current = { anchor, text: `${line}\n` };
    } else if (current) {
      current.text += `${line}\n`;
    } else {
      current = { anchor: null, text: `${line}\n` };
    }
  }

  if (current?.text.trim()) chunks.push({ ...current, text: current.text.trim() });
  return chunks.length ? chunks : [{ anchor: null, text: text.trim() }];
}

export async function sendStructuredMessage(channel, chatId, text, options = {}) {
  const chunks = splitStructuredMessage(normalizeTelegramText(text));
  const messages = chunks.flatMap((chunk) => splitForTelegram(chunk.text));
  let sentCount = 0;
  for (let index = 0; index < messages.length; index += 1) {
    const messageOptions = { ...options };
    if (index !== messages.length - 1) delete messageOptions.buttons;
    await channel.sendMessage(chatId, messages[index], messageOptions);
    sentCount += 1;
  }
  return sentCount;
}
