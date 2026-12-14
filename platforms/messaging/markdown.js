import markdownit from '../../public/vendor/markdown-it/markdown-it.min.js';
import { lessonMarkdown } from '../../public/lesson-markdown.js';

const parser = markdownit({ html: false }).use(lessonMarkdown);
const escape = parser.utils.escapeHtml;

export function escapeMarkdown(text) {
  return text.replace(/[\\`*_{}\[\]()#+.!|>~<&=-]/g, '\\$&');
}

function inlineHTML(tokens, quoted) {
  let styles = 0;
  let link = false;
  return tokens.map((token) => {
    switch (token.type) {
      case 'text':
      case 'text_special': return escape(token.content);
      case 'lesson_spoiler': return link ? escape(token.markup) : `<tg-spoiler>${escape(token.content)}</tg-spoiler>`;
      case 'softbreak':
      case 'hardbreak': return '\n';
      case 'strong_open': styles++; return '<b>';
      case 'strong_close': styles--; return '</b>';
      case 'em_open': styles++; return '<i>';
      case 'em_close': styles--; return '</i>';
      case 'code_inline': {
        const code = escape(token.content);
        // Telegram code entities cannot overlap links, emphasis or quotes (#290).
        return quoted || styles || link ? code : `<code>${code}</code>`;
      }
      case 'link_open': {
        const url = token.attrGet('href');
        link = /^https?:\/\//.test(url);
        return link ? `<a href="${escape(url)}">` : '';
      }
      case 'link_close': {
        const close = link ? '</a>' : '';
        link = false;
        return close;
      }
      case 'image': return escape(parser.renderer.renderInlineAsText(token.children, parser.options, {}));
      default: return '';
    }
  }).join('');
}

// #290: Build only Telegram-supported entities. Lists and tables retain their
// reading order in plain text, and nested quotes share one Telegram quote.
export function markdownToTelegramHTML(markdown) {
  let html = '';
  let quotes = 0;
  const lists = [];
  for (const token of parser.parse(String(markdown ?? ''), {})) {
    switch (token.type) {
      case 'inline': html += inlineHTML(token.children, quotes > 0); break;
      case 'heading_close': html += '\n\n'; break;
      case 'paragraph_close': html += lists.length ? '\n' : '\n\n'; break;
      case 'blockquote_open':
        if (quotes++ === 0) html += '<blockquote>';
        break;
      case 'lesson_callout_open':
        if (quotes++ === 0) html += token.meta.kind === 'example' ? '<blockquote expandable>' : '<blockquote>';
        html += `<b>${escape(token.meta.title)}</b>\n`;
        break;
      case 'blockquote_close':
      case 'lesson_callout_close':
        if (--quotes === 0) html = html.trimEnd() + '</blockquote>\n\n';
        break;
      case 'lesson_literal': html += escape(token.content).trimEnd() + '\n\n'; break;
      case 'fence':
      case 'code_block': {
        const code = escape(token.content);
        html += quotes ? code + '\n' : `<pre>${code}</pre>\n\n`;
        break;
      }
      case 'bullet_list_open': lists.push(null); break;
      case 'ordered_list_open': lists.push(Number(token.attrGet('start') ?? 1)); break;
      case 'bullet_list_close':
      case 'ordered_list_close':
        lists.pop();
        if (!lists.length) html += '\n';
        break;
      case 'list_item_open': {
        const index = lists.length - 1;
        const number = lists[index];
        html += '  '.repeat(index) + (number === null ? '- ' : `${lists[index]++}. `);
        break;
      }
      case 'tr_close': html = html.slice(0, -3) + '\n'; break;
      case 'th_close':
      case 'td_close': html += ' | '; break;
      case 'table_close': html += '\n'; break;
      case 'hr': html += token.markup + '\n\n'; break;
    }
  }
  return html.trim();
}
