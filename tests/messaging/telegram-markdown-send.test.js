import { describe, expect, it, vi } from 'vitest';
import {
  modelHtml, normalizeTelegramText, sendStructuredMessage, splitHtmlMessage, stripTelegramHtml, chosenOptionText, buildNumberChoiceButtons,
} from '../../platforms/messaging/message.js';

// #290: model markdown becomes Telegram HTML once, and the parts of a long reply stay valid HTML.
const sent = async (text, options = { markdown: true }) => {
  const channel = { sendMessage: vi.fn() };
  await sendStructuredMessage(channel, 1, text, options);
  return channel.sendMessage.mock.calls.map(([, part]) => part);
};
const validHtml = (part) => {
  const stack = [];
  for (const [, close, name] of part.matchAll(/<(\/?)([a-z-]+)(?:[ \t][^>]*)?>/g)) {
    if (!close) stack.push(name);
    else if (stack.pop() !== name) return false;
  }
  return stack.length === 0 && !/<[^>]*$/.test(part);
};

describe('model markdown on the structured send path', () => {
  it('converts markdown once and never reads raw HTML as markup', async () => {
    const [part] = await sent('**Bold** and *italic* and <b>raw</b> and `x < y`');
    expect(part).toBe('<b>Bold</b> and <i>italic</i> and &lt;b&gt;raw&lt;/b&gt; and <code>x &lt; y</code>');
  });

  it('does not escape twice', async () => {
    const [part] = await sent('Use a & b, and 2 < 3 with List<int>');
    expect(part).toBe('Use a &amp; b, and 2 &lt; 3 with List&lt;int&gt;');
    expect(stripTelegramHtml(part)).toBe('Use a & b, and 2 < 3 with List<int>');
  });

  it('keeps literal markers literal instead of bolding them on the legacy pass (#328)', async () => {
    const [part] = await sent('Write \\*\\*not bold\\*\\* and snake__case__name');
    expect(part).not.toContain('<b>');
    expect(stripTelegramHtml(part)).toBe('Write **not bold** and snake__case__name');
  });

  it('keeps code, operators and type names intact (#324)', async () => {
    const [part] = await sent('```ts\nconst a: Map<string, number> = x ** 2;\n```');
    expect(part).toBe('<pre>const a: Map&lt;string, number&gt; = x &#42;&#42; 2;\n</pre>');
  });

  it('leaves a link target alone, even with emphasis markers in it', async () => {
    const [part] = await sent('[doc](https://example.com/a__b__c)');
    expect(part).toBe('<a href="https://example.com/a__b__c">doc</a>');
  });

  it('leaves bot-written HTML alone when the caller does not say markdown', async () => {
    expect(await sent('📊 <b>Your Progress</b>\n\n**x**', {})).toEqual(['📊 <b>Your Progress</b>\n\n<b>x</b>']);
  });

  it('chosen option text drops markdown, not just tags', () => {
    const question = 'Pick:\n1. **Alpha** one\n2. *Beta* two';
    const [[first]] = buildNumberChoiceButtons(question);
    expect(chosenOptionText(question, first.callback_data)).toBe('Alpha one');
  });
});

describe('splitting converted HTML', () => {
  const long = (inner) => `${inner} ${'word '.repeat(1_200)}`;

  it('never cuts inside a tag and reopens what a cut left open', async () => {
    const parts = await sent(`${long('> **A long quoted bold start').trimEnd()}** [a link](https://example.com/x) tail`);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(4096);
      expect(validHtml(part)).toBe(true);
    }
    expect(parts[0]).toMatch(/<\/b><\/blockquote>$/);
    expect(parts[1]).toMatch(/^<blockquote><b>/);
    expect(stripTelegramHtml(parts.join(' ')).replace(/\s+/g, ' ')).toContain('tail');
  });

  it('keeps an anchor link whole when a space inside its tag is nearest the limit', () => {
    const filler = 'x'.repeat(3_880);
    const parts = splitHtmlMessage(`${filler} <a href="https://example.com/long">link text here</a> after`);
    expect(parts.length).toBe(2);
    for (const part of parts) expect(validHtml(part)).toBe(true);
    expect(parts.join('')).toContain('<a href="https://example.com/long">link text here</a>');
  });

  it('keeps an oversized opening tag with its short link label', () => {
    const link = `<a href="https://example.com/${'x'.repeat(4_000)}">docs</a>`;
    expect(splitHtmlMessage(link)).toEqual([link]);
  });

  it('splits an oversized link with long visible text into balanced, complete links', () => {
    const open = `<a href="https://example.com/${'x'.repeat(4_000)}">`;
    const label = 'x&amp;🙂'.repeat(1_100);
    const parts = splitHtmlMessage(`${open}${label}</a>`);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.startsWith(open)).toBe(true);
      expect(validHtml(part)).toBe(true);
      expect(stripTelegramHtml(part).length).toBeLessThanOrEqual(4_096);
    }
    expect(parts.map(stripTelegramHtml).join('')).toBe('x&🙂'.repeat(1_100));
  });

  it('splits an anchored section across a quote and rebalances both sides', async () => {
    const parts = await sent('> 🧭 first\n> 🎯 second **bold\n> still** done');
    for (const part of parts) expect(validHtml(part)).toBe(true);
  });

  it('puts the buttons on the last part only', async () => {
    const channel = { sendMessage: vi.fn() };
    await sendStructuredMessage(channel, 1, long('Question'), { markdown: true, buttons: [[{ text: '1' }]] });
    const options = channel.sendMessage.mock.calls.map(([, , o]) => o);
    expect(options.slice(0, -1).every((o) => !o.buttons)).toBe(true);
    expect(options.at(-1).buttons).toBeDefined();
  });
});

describe('modelHtml', () => {
  it('is stable under the legacy normalization it is sent through', () => {
    const html = modelHtml('**a** `b__c__` *d* \\*\\*e\\*\\* [x](https://e.com/__y__)');
    expect(normalizeTelegramText(html)).toBe(html);
  });
});

describe('markup-only trailing parts (#495)', () => {
  it('never produces a part with no visible text', () => {
    const parts = splitHtmlMessage(modelHtml(`**${'x'.repeat(3896)}**`));
    expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) {
      expect(stripTelegramHtml(part).trim()).not.toBe('');
      expect(validHtml(part)).toBe(true);
    }
  });
});
