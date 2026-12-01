const TITLES = new Map([
  ['key', 'Key idea'],
  ['mistake', 'Common mistake'],
  ['example', 'Worked example'],
]);
const OPENER = /^:::([a-z][\w-]*)(?:[ \t]+(.*))?$/i;
const FENCE = /^(`{3,}|~{3,})(.*)$/;
const SPOILER = /\|\|((?:\\[^\n]|[^\\|\n]|\|(?!\|))+)\|\|(?!\|)/y;
// #290: Keep the vendored markdown-it text terminators and add a pipe so
// its text scan leaves inline spoilers for their own rule.
const TEXT = /[^\n!#$%&*+\-:<=>@[\\\]^_`{}~|]+/y;

function callout(state, start, end, silent) {
  const lineText = (line) => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]).trimEnd();
  if (state.sCount[start] - state.blkIndent >= 4) return false;
  const opener = OPENER.exec(lineText(start));
  if (!opener) return false;
  if (silent) return true;

  // #290: Require an explicit closing line. A new opener starts its own block,
  // so a missing closer cannot turn the next callout into part of this one.
  let hasBody = false;
  let closed = false;
  let fence;
  let line = start + 1;
  for (; line < end; line++) {
    if (state.isEmpty(line)) continue;
    if (state.sCount[line] < state.blkIndent) break;
    if (state.sCount[line] - state.blkIndent < 4) {
      const marker = lineText(line);
      const code = FENCE.exec(marker);
      // A ::: line inside fenced code belongs to the example (#290).
      if (fence || (code && (code[1][0] === '~' || !code[2].includes('`')))) {
        if (!fence) fence = code[1];
        else if (code && code[1][0] === fence[0] && code[1].length >= fence.length && !code[2]) fence = undefined;
        hasBody = true;
        continue;
      }
      if (marker === ':::') {
        closed = true;
        break;
      }
      if (OPENER.test(marker)) break;
    }
    hasBody = true;
  }

  const [, kind, title] = opener;
  if (!closed || !hasBody || !TITLES.has(kind)) {
    // Keep provisional and unrecognized blocks verbatim, including their Markdown (#290).
    const token = state.push('lesson_literal', '', 0);
    state.line = line + Number(closed);
    token.map = [start, state.line];
    token.content = state.getLines(start, state.line, state.blkIndent, false);
    return true;
  }

  const open = state.push('lesson_callout_open', '', 1);
  open.map = [start, line + 1];
  open.meta = { kind, title: title?.trim() || TITLES.get(kind) };
  const oldMax = state.lineMax;
  state.lineMax = line;
  state.md.block.tokenize(state, start + 1, line);
  state.lineMax = oldMax;
  state.push('lesson_callout_close', '', -1);
  state.line = line + 1;
  return true;
}

function spoiler(state, silent) {
  const start = state.pos;
  if (state.src[start - 1] === '|' || state.src[start + 2] === '|' || !state.src.startsWith('||', start)) return false;
  SPOILER.lastIndex = start;
  const match = SPOILER.exec(state.src);
  if (!match || SPOILER.lastIndex > state.posMax || !match[1].trim()) return false;
  state.pos = SPOILER.lastIndex;
  if (!silent) {
    const token = state.push('lesson_spoiler', '', 0);
    token.content = state.md.utils.unescapeAll(match[1]);
    token.markup = match[0];
  }
  return true;
}

function text(state, silent) {
  TEXT.lastIndex = state.pos;
  if (!TEXT.test(state.src)) return false;
  const end = Math.min(TEXT.lastIndex, state.posMax);
  if (!silent) state.pending += state.src.slice(state.pos, end);
  state.pos = end;
  return true;
}

export function lessonMarkdown(parser) {
  parser.block.ruler.before('fence', 'lesson_callout', callout, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  parser.inline.ruler.before('text', 'lesson_spoiler', spoiler);
  parser.inline.ruler.at('text', text);
}
