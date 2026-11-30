import { expect, it, vi } from 'vitest';
import { TelegramChannel } from '../../scripts/bot/channels/telegram.js';

const channel = () => {
  const telegram = new TelegramChannel({ token: 'test-token' });
  telegram._call = vi.fn();
  return telegram;
};

it('converts opt-in Markdown to Telegram HTML without feeding it back through legacy normalization (#290)', async () => {
  const telegram = channel();
  const markdown = '## Heading\n\n**Bold** and *italic*\n\n> A quote\n\n- [Read](https://en.wikipedia.org/wiki/Nash)\n\n~~~js\n**literal** <tag>\n~~~';
  await telegram.sendMessage(42, markdown, { markdown: true, buttons: [[{ text: 'Next' }]] });
  expect(telegram._call).toHaveBeenCalledExactlyOnceWith('sendMessage', {
    chat_id: 42, parse_mode: 'HTML', disable_web_page_preview: true,
    reply_markup: { inline_keyboard: [[{ text: 'Next' }]] },
    text: 'Heading\n\n<b>Bold</b> and <i>italic</i>\n\n<blockquote>A quote</blockquote>\n\n- <a href="https://en.wikipedia.org/wiki/Nash">Read</a>\n\n<pre>**literal** &lt;tag&gt;\n</pre>',
  });
});

it('retries converted Markdown as plain text on a Telegram entity error (#290)', async () => {
  const telegram = channel();
  telegram._call.mockRejectedValueOnce(new Error("can't parse entities"));
  await telegram.sendMessage(42, '**Bold** and <b>literal markup</b>', { markdown: true });
  expect(telegram._call).toHaveBeenNthCalledWith(2, 'sendMessage', {
    chat_id: 42, text: 'Bold and <b>literal markup</b>',
  });
  await telegram.sendMessage(42, '<blockquote expandable>Key terms</blockquote>');
  expect(telegram._call).toHaveBeenNthCalledWith(3, 'sendMessage', {
    chat_id: 42, text: '<blockquote expandable>Key terms</blockquote>', parse_mode: 'HTML',
  });
});
