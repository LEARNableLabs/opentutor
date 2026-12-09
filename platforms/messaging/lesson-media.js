import { log } from './logger.js';
import { escapeMarkdown } from './markdown.js';

export const escapeHtml = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export async function sendConceptPhoto(channel, chatId, visual) {
  if (visual?.kind !== 'image') return;
  const { artist, license, fileUrl } = visual.attribution;
  const credit = [artist, license].filter(Boolean).map(escapeHtml).join(', ');
  const source = escapeHtml(fileUrl).replaceAll('"', '&quot;');
  const caption = [escapeHtml(visual.caption), `Image: ${credit}, <a href="${source}">via Wikimedia Commons</a>`].filter(Boolean).join('\n\n');
  try {
    await channel.sendPhoto(chatId, visual.url, caption);
  } catch {
    // #285: The concept and its question were already delivered.
    log.warn('lesson photo could not be delivered');
  }
}

export async function sendSceneCaptions(channel, chatId, visual) {
  if (visual?.kind !== 'scene') return;
  const captions = visual.scene.timeline.map(({ caption }) => escapeMarkdown(caption)).join('\n');
  await channel.sendMessage(chatId, captions, { markdown: true });
}

export async function sendSceneAnimation(channel, chatId, visual) {
  if (visual?.kind !== 'scene') return;
  // #287: The text turn is already delivered. Browser, encoder, and upload failures
  // must leave its question and captions usable.
  try {
    await channel.sendSceneAnimation?.(chatId, visual.scene);
  } catch {
    log.warn('lesson animation could not be delivered');
  }
}

export function formatLessonGlossary(glossary) {
  // Keep literal glossary text out of Telegram's Markdown-to-HTML pass (#328).
  const escape = (value) => escapeHtml(value).replaceAll('"', '&quot;').replaceAll('*', '&#42;').replaceAll('_', '&#95;');
  const lines = glossary.map(({ term, plain, url }) =>
    `<b>${escape(term)}</b> — ${escape(plain)}${url ? ` <a href="${escape(url)}">Source</a>` : ''}`);
  return `<blockquote expandable>Key terms\n${lines.join('\n')}</blockquote>`;
}

export async function sendLessonGlossary(channel, chatId, glossary) {
  if (!glossary?.length) return;
  try {
    await channel.sendMessage(chatId, formatLessonGlossary(glossary));
  } catch {
    // The question was already delivered, so its turn still needs to advance (#328).
    log.warn('could not deliver the separate lesson glossary');
  }
}
