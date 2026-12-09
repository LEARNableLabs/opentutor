/**
 * Structured message delivery for conversational replies.
 * A leading icon marks each independently delivered section.
 */

import { createHash } from 'node:crypto';
import { markdownToTelegramHTML } from './markdown.js';

const ANCHORS = ['🧭', '🎯', '🧠', '💡', '❓', '✏️', '📌'];
const TELEGRAM_SAFE_LIMIT = 3_900;
const NUMBERED_OPTION = /^\s*(?:[1-9](?:\ufe0f?\u20e3)?[.)]?|[A-D][.)])\s+/i;
const NUMBERED_CHOICE = /^\s*([1-9])(?:\ufe0f?\u20e3|[.)])\s+(.+)/;
// Match whole Telegram tags so operators and type names survive HTML and its fallback (#324).
const TELEGRAM_TAG = /<\/?(?:b|strong|i|em|u|ins|s|strike|del|a|code|pre|span|tg-spoiler|tg-emoji|blockquote)(?:[ \t]+(?:[^"'<>\n]|"[^"]*"|'[^']*')*)?\/?>/gi;
const BOLD_MARKERS = new RegExp(`${TELEGRAM_TAG.source}|\\*\\*([^*\\n]+)\\*\\*|__([^_\\n]+)__`, 'gi');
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
  // #290: the label is the model's markdown; the student's turn carries its plain words.
  return chosen ? stripTelegramHtml(modelHtml(chosen.label)).trim() : null;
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
  // #290: Markers inside a tag (a link target) are not emphasis; tags match first and pass through.
  const html = String(text)
    .replace(BOLD_MARKERS, (match, star, under) => star !== undefined ? `<b>${star}</b>` : under !== undefined ? `<b>${under}</b>` : match)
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

const HTML_TOKEN = new RegExp(`${TELEGRAM_TAG.source}|&(?:lt|gt|amp|quot|#\\d+|#x[\\da-fA-F]+);|[\\s\\S]`, 'giu');

/**
 * #290: A part cut out of converted HTML must stand alone: close what its text left open and
 * reopen it at the start of the next part, or Telegram refuses it and the reader gets plain text.
 */
export function balanceHtmlParts(parts) {
  let open = []; // [{ name, tag }]
  // A part left with only markup (closing tags that fell past the cut) is not a message Telegram accepts.
  return parts.map((part) => {
    const prefix = open.map((entry) => entry.tag).join('');
    open = []; // the prefix reopens them, so scanning it below rebuilds the stack
    for (const [tag] of (prefix + part).matchAll(TELEGRAM_TAG)) {
      const [, closing, rawName] = tag.match(/^<(\/?)([\w-]+)/);
      const name = rawName.toLowerCase();
      if (!closing) { open.push({ name, tag }); continue; }
      const at = open.findLastIndex((entry) => entry.name === name);
      if (at >= 0) open = open.slice(0, at);
    }
    const suffix = [...open].reverse().map((entry) => `</${entry.name}>`).join('');
    return prefix + part + suffix;
  }).filter((part) => stripTelegramHtml(part).trim());
}

// Prefer whitespace, and keep tags, entities and Unicode characters whole.
function cutPoint(text, limit, visibleOnly) {
  let length = 0;
  let boundary = 0;
  let whitespace;
  for (const { 0: token, index } of text.matchAll(HTML_TOKEN)) {
    const tag = token.length > 1 && token.startsWith('<');
    let width = token.length;
    if (visibleOnly) {
      if (tag) width = 0;
      else if (token.startsWith('&')) width = stripTelegramHtml(token).length;
    }
    if (boundary && (token === '\n' || token === ' ')) whitespace = index;
    if (length + width > limit) {
      if (boundary) return whitespace ?? boundary;
      // If leading markup used up the raw budget, still include the text it formats.
      if (!visibleOnly) return cutPoint(text, limit, true);
      return index + limit; // an invalid numeric reference being treated as text
    }
    length += width;
    if (!tag || (boundary && token.startsWith('</'))) boundary = index + token.length;
  }
  return text.length;
}

function splitForTelegram(text) {
  const parts = [];
  let remaining = text.trim();
  if (remaining.length <= TELEGRAM_SAFE_LIMIT) return remaining ? [remaining] : [];
  // Keep the raw-size budget for ordinary messages. An oversized tag needs Telegram's visible-text budget.
  const visibleOnly = Array.from(remaining.matchAll(TELEGRAM_TAG), ([tag]) => tag.length)
    .some((length) => length >= TELEGRAM_SAFE_LIMIT);
  while (remaining.length > TELEGRAM_SAFE_LIMIT) {
    const index = cutPoint(remaining, TELEGRAM_SAFE_LIMIT, visibleOnly);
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

/** One normalized, tag-balanced list of messages for an HTML reply that may pass the limit (#290). */
export function splitHtmlMessage(html) {
  return balanceHtmlParts(splitForTelegram(normalizeTelegramText(html)));
}

/** Model markdown to Telegram HTML, once. Bot-written HTML never goes through here (#290). */
// * and _ in its text become entities, so the normalize pass that follows (the legacy **bold**
// rule, #328) can never read a literal marker as emphasis. Tags are matched first and left alone.
const TAG_OR_MARKER = new RegExp(`${TELEGRAM_TAG.source}|([*_])`, 'gi');
export const modelHtml = (markdown) => markdownToTelegramHTML(markdown)
  .replace(TAG_OR_MARKER, (match, marker) => marker ? (marker === '*' ? '&#42;' : '&#95;') : match);

export async function sendStructuredMessage(channel, chatId, text, { markdown = false, ...options } = {}) {
  // #290: `markdown` says the text is a model's reply; it is converted here and nowhere else.
  const chunks = splitStructuredMessage(normalizeTelegramText(markdown ? modelHtml(text) : text));
  // A section break or a long section can cut across a quote or emphasis: rebalance across all parts.
  const messages = balanceHtmlParts(chunks.flatMap((chunk) => splitForTelegram(chunk.text)));
  let sentCount = 0;
  for (let index = 0; index < messages.length; index += 1) {
    const messageOptions = { ...options };
    if (index !== messages.length - 1) delete messageOptions.buttons;
    await channel.sendMessage(chatId, messages[index], messageOptions);
    sentCount += 1;
  }
  return sentCount;
}
