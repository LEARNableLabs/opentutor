/**
 * The hidden per-step assessment.
 *
 * `buildSocraticResponsePrompt` asks the model to emit
 * `<assessment>{…}</assessment>` *before* the student-facing reply. It is used
 * to grade the session and must never reach the student.
 *
 * That ordering matters for streaming: the first tokens off the wire are the
 * grading JSON, so a naive stream would show it. `assessmentFilter` holds them
 * back until the block closes, then streams everything after it.
 */

// Spaces or an attribute in a tag are the model's slip, and still a grade: "<assessment >",
// "<assessment type="grade">", "</ assessment>".
// The name ends at a space or ">": "<assessment-rubric>" is another element.
// Attributes are read with their quotes, so a ">" inside one ("<assessment note="x>y">") is not
// the tag's end.
const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const OPEN = new RegExp(`<\\s*assessment(?=[\\s>])${ATTRS}>`, 'i');
// A block that isn't JSON ends at its closing tag.
const CLOSED_AT = new RegExp(`<\\s*assessment(?=[\\s>])${ATTRS}>([\\s\\S]*?)<\\s*\\/\\s*assessment\\s*>\\s*`, 'iy');
const CLOSE_NEXT = /^\s*<\s*\/\s*assessment\s*>\s*/i;
const CLOSE_AT = /<\s*\/\s*assessment\s*>\s*/iy;
// Could this text still grow into the tag? "<", "< assess", "<assessment ".
const couldBe = (tag, text) => tag.startsWith(text.replace(/\s+/g, '').toLowerCase());
// An opening tag whose attributes are still arriving, anywhere at the end: "<assessment note="<dr".
const UNFINISHED_OPEN = /<\s*assessment\s(?:[^>"']|"[^"]*(?:"|$)|'[^']*(?:'|$))*$/i;

// Where the JSON object starting at `start` ends, reading its strings as strings: a grade that
// quotes the tag itself, as an XML lesson's can ("you named </assessment>"), must not end there.
function jsonEnd(text, start) {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

// The first closing tag from `start` that is not inside a JSON string, or null: a grade that
// quotes the tag ("you named </assessment>") must not end there, cut short or not.
function closeOutsideStrings(text, start) {
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '<') {
      CLOSE_AT.lastIndex = i;
      const close = CLOSE_AT.exec(text);
      if (close) return { index: i, length: close[0].length };
    }
  }
  return null;
}

/**
 * The reply's first assessment block: `{ index, length, content }`, or null. The grade is the JSON
 * object after the opening tag, then its closing tag if the model wrote one. `streaming`: text may
 * still arrive, so a block counts only once nothing after it can change where it ends.
 */
function firstBlock(text, streaming = false) {
  const open = text.match(OPEN);
  if (!open) return null;
  const from = open.index + open[0].length;
  const brace = from + text.slice(from).match(/^\s*/)[0].length;
  const end = text[brace] === '{' ? jsonEnd(text, brace) : -1;
  if (streaming && text[brace] === '{' && end === -1) return null; // the grade is still arriving
  let parses = false;
  try { parses = end !== -1 && (JSON.parse(text.slice(brace, end)), true); } catch { /* broken */ }
  const json = parses ? text.slice(brace, end) : null;
  // The grade's own closing tag, right after it.
  const close = end !== -1 ? text.slice(end).match(CLOSE_NEXT) : null;
  if (close) return { index: open.index, length: end - open.index + close[0].length, content: text.slice(brace, end) };
  // Anything else between the JSON and a closing tag, broken JSON or more fields after a valid
  // prefix, belongs to the block: it runs to its closing tag, looked for after the JSON so a tag
  // quoted inside it can't end it. With no JSON, from the opening tag.
  if (text[brace] === '{') {
    // After a complete grade, broken JSON (an unmatched quote) can hide the real closing tag from
    // the string-aware scan, so a plain one counts too.
    const plain = json ? text.slice(end).search(/<\s*\/\s*assessment\s*>/i) : -1;
    const later = closeOutsideStrings(text, end !== -1 ? end : brace)
      || (plain !== -1 ? { index: end + plain, length: text.slice(end + plain).match(CLOSE_NEXT)[0].length } : null);
    if (later) return { index: open.index, length: later.index + later.length - open.index, content: json ?? text.slice(brace, later.index) };
    // A grade followed by more JSON and no closing tag at all: the rest is the grade's, hidden.
    if (json && /^\s*[,"}\]:]/.test(text.slice(end))) return streaming ? null : { index: open.index, length: text.length - open.index, content: json };
  } else {
    CLOSED_AT.lastIndex = open.index;
    const match = CLOSED_AT.exec(text);
    if (match) return { index: match.index, length: match[0].length, content: match[1] };
  }
  // No closing tag yet. Streaming, one may still come; complete, the block ends with its JSON.
  if (streaming || !json) return null;
  return { index: open.index, length: end - open.index + text.slice(end).match(/^\s*/)[0].length, content: json };
}

/**
 * Split a complete response into its assessment (if any) and the visible text.
 * An assessment without a score from 0 to 1 is no grade, so it counts as none. Only the first
 * block is the grade: a later one is hidden when it is more grading (afterGrade), and is otherwise the
 * tutor's own, such as an example in an XML lesson.
 */
export function parseAssessment(text = '') {
  let visible = '';
  let rest = text;
  for (;;) {
    const block = firstBlock(rest);
    if (!block) {
      // An opening tag with no grade to read (cut short, or broken): everything from it on stays
      // hidden, since a grade can run over several lines. Losing the rest of a broken reply is
      // better than showing a student their grade.
      const open = rest.match(OPEN);
      return { assessment: null, visible: (visible + (open ? rest.slice(0, open.index) : rest)).trim() };
    }
    visible += rest.slice(0, block.index);
    rest = rest.slice(block.index + block.length);
    // A block that is no grade is hidden and the search goes on: a broken first try can come
    // before the real one. Once a grade is found, later blocks are the tutor's to show.
    const assessment = gradeOf(block.content);
    if (assessment) return { assessment, visible: (visible + afterGrade(rest)).trim() };
  }
}

// Only the tutor's own grading carries these fields; an assessment element in an XML lesson does not.
function isOwnGrading(content) {
  try {
    const value = JSON.parse(content);
    return !!value && typeof value === 'object' && ('understanding' in value || typeof value.clue === 'string');
  } catch {
    return false;
  }
}

// How much of the end of `text` could still grow into an assessment tag.
function unfinishedTag(text) {
  const unfinished = text.search(UNFINISHED_OPEN);
  if (unfinished !== -1) return text.length - unfinished;
  const lt = text.lastIndexOf('<');
  return lt !== -1 && (couldBe('<assessment>', text.slice(lt)) || couldBe('</assessment>', text.slice(lt))) ? text.length - lt : 0;
}

/**
 * What the student may see of the text after the grade. The model sometimes goes on grading: it writes
 * the block again, adds a loose `{"clue":…}</assessment>`, or grades and replies a second time below its
 * reply. The first two are dropped, and a second attempt is cut, as the reply above it is complete.
 * `streaming`: text may still arrive, so only what nothing later can hide is returned.
 */
function afterGrade(text, streaming = false) {
  let rest = text;
  for (;;) {
    const lead = rest.trimStart();
    if (streaming && !lead) return '';
    if (lead[0] === '{') {
      const end = jsonEnd(lead, 0);
      if (end === -1 && streaming) return '';
      if (end === -1 || !isOwnGrading(lead.slice(0, end))) break;
      const next = lead.slice(end);
      if (streaming && couldBe('</assessment>', next)) return '';
      rest = next.replace(CLOSE_NEXT, '');
      continue;
    }
    const open = lead.match(OPEN);
    if (open?.index === 0) {
      const inside = lead.slice(open[0].length).trimStart();
      if (streaming && !inside) return '';
      const block = inside[0] === '{' ? firstBlock(lead, streaming) : null;
      if (streaming && inside[0] === '{' && !block) return '';
      if (!block) break;
      // A bare grade such as {"score":0.5} counts as a repeat only on a line of its own; with prose
      // after it on the same line, it is an example in an XML lesson.
      const after = lead.slice(block.length);
      if (!isOwnGrading(block.content)) {
        if (!gradeOf(block.content)) break;
        if (streaming && /^[ \t]*$/.test(after)) return '';
        if (!/\n\s*$/.test(lead.slice(0, block.length)) && !/^[ \t]*(?:\n|$)/.test(after)) break;
      }
      rest = after;
      continue;
    }
    if (streaming && unfinishedTag(lead) === lead.length) return '';
    break;
  }
  rest = withoutStrayCloses(withoutLooseGrading(rest, streaming));
  for (let from = 0; ;) {
    const open = rest.slice(from).match(OPEN);
    if (!open) return streaming ? rest.slice(0, rest.length - unfinishedTag(rest)) : rest;
    const at = from + open.index;
    from = at + open[0].length;
    const inside = rest.slice(from).trimStart();
    if (streaming && !inside) return rest.slice(0, at);
    if (inside[0] !== '{') continue;
    const block = firstBlock(rest.slice(at), streaming);
    // Unclosed broken JSON is grading cut short: a tutor's example would be complete.
    if (!block || isOwnGrading(block.content)) return rest.slice(0, at).trimEnd();
    // A bare score on a line of its own starts a second attempt; inside a sentence it is an example.
    if (gradeOf(block.content) && /(?:^|\n)[ \t]*$/.test(rest.slice(0, at))) {
      const after = rest.slice(at + block.length);
      if (streaming && /^[ \t]*$/.test(after)) return rest.slice(0, at);
      if (/\n\s*$/.test(rest.slice(at, at + block.length)) || /^[ \t]*(?:\n|$)/.test(after)) return rest.slice(0, at).trimEnd();
    }
  }
}

/**
 * Drops a grading object the model wrote with no opening tag, `{"clue":…}` and the stray closing tag
 * after it, wherever it sits, and keeps the reply around it. Streaming holds back an object that may
 * still be arriving.
 */
const OPEN_BEFORE = /<\s*assessment\b[^>]*>\s*$/i;

function withoutLooseGrading(text, streaming) {
  let out = '';
  let rest = text;
  for (;;) {
    const at = rest.search(/\{\s*(?:"|$)/);
    if (at === -1) return out + rest;
    const end = jsonEnd(rest, at);
    // An object right after an opening tag is a block's, which the caller judges.
    if (OPEN_BEFORE.test(rest.slice(0, at))) {
      const skip = end === -1 ? at + 1 : end;
      out += rest.slice(0, skip);
      rest = rest.slice(skip);
      continue;
    }
    if (end === -1) return out + (streaming ? rest.slice(0, at) : rest);
    if (!isOwnGrading(rest.slice(at, end))) {
      out += rest.slice(0, end);
      rest = rest.slice(end);
      continue;
    }
    const tail = rest.slice(end);
    if (streaming && couldBe('</assessment>', tail.trimStart())) return out + rest.slice(0, at);
    // What came before may have streamed already, so it stays as it is, whitespace included.
    out += rest.slice(0, at);
    rest = tail.replace(/^\s*<\s*\/\s*assessment\s*>/i, '');
  }
}

/** Drops a closing assessment tag with no opening tag before it. */
function withoutStrayCloses(text) {
  let depth = 0;
  return text.replace(new RegExp(`${OPEN.source}|<\\s*\\/\\s*assessment\\s*>`, 'gi'), (tag) => {
    if (/^<\s*\//.test(tag)) {
      if (!depth) return '';
      depth -= 1;
    } else depth += 1;
    return tag;
  });
}

// #514: Carry the pause through the hidden assessment frame so it never reaches the learner.
const isSafetyBlock = (content) => /^\s*\{\s*"safety"\s*:\s*true\s*\}\s*$/.test(content);

export function readSafetyReply(text = '') {
  const trimmed = text.trimStart();
  const block = firstBlock(trimmed);
  return block?.index === 0 && isSafetyBlock(block.content) ? trimmed.slice(block.length).trim() : '';
}

function gradeOf(content) {
  try {
    const assessment = JSON.parse(content);
    return typeof assessment?.score === 'number' && assessment.score >= 0 && assessment.score <= 1 ? assessment : null;
  } catch {
    return null;
  }
}

/**
 * A student's answer with every grade in it removed (#224): a block whose JSON, read as
 * parseAssessment reads one, has a numeric score. The tutor could copy a forged one as its own.
 * Any other <assessment> markup, an XML lesson's, is the student's answer and stays.
 */
export function stripGrades(text) {
  let kept = '';
  let rest = String(text);
  for (let open = rest.match(OPEN); open; open = rest.match(OPEN)) {
    const from = open.index + open[0].length;
    const brace = from + rest.slice(from).match(/^\s*/)[0].length;
    const end = rest[brace] === '{' ? jsonEnd(rest, brace) : -1;
    let grade = null;
    try { if (end !== -1) grade = JSON.parse(rest.slice(brace, end)); } catch { /* not JSON */ }
    if (typeof grade?.score === 'number') {
      kept += rest.slice(0, open.index);
      rest = rest.slice(end).replace(CLOSE_NEXT, '');
    } else {
      kept += rest.slice(0, from);
      rest = rest.slice(from);
    }
  }
  return kept + rest;
}

const ENDS_ASKING = /\?["'”’)*_\]]*$/u;
const SENTENCE_END = /[.!?…]["'”’)*_\]]*[ \t]+|\n+/gu;

/**
 * Feedback without the questions it ends on (#617). When the lesson puts its own question
 * under the feedback, a question the tutor closed on would be a second one over one answer box.
 * Questions earlier in the feedback, answered by what follows them, stay.
 */
const ASKING = /^(?:(?:so|and|but|then|now|okay|ok)[,\s]+)?(?:which|what|how|why|who|whom|whose|where|when|can|could|do|does|did|is|are|was|were|would|will|should|have|has)\b/i;
// A bare prepositional, participial, or conditional opener ("On the ward", "In Ross's terms",
// "Using that rule") modifies the question that follows and is not a standalone feedback sentence.
const OPENER_PHRASE = /^(?:in|on|at|for|from|with|by|under|over|into|onto|about|around|near|to|after|before|during|between|through|without|given|using|taking|considering|looking|thinking|putting|regarding|concerning|suppose|if|when|while|once|as|since|because|although|though|unless|until|whereas)\b/i;

/**
 * A closing with its question taken out. When the question shares a sentence with feedback ("Good
 * work — you named the rule, so which case breaks it?"), the feedback before the clause stays.
 */
export function withoutClosingQuestion(text) {
  const whole = String(text ?? '').trimEnd();
  const kept = withoutTrailingQuestions(whole);
  if (kept === whole) return whole;
  const asked = whole.slice(kept.length).trim();
  // The earliest clause boundary after which the sentence turns into a question.
  let feedback = '';
  for (const boundary of asked.matchAll(/\s*[—–:;,]\s+/g)) {
    const before = asked.slice(0, boundary.index);
    if (!ASKING.test(asked.slice(boundary.index + boundary[0].length))) continue;
    const isOpener = OPENER_PHRASE.test(before) && !/[—–:;,]/.test(before);
    if (before.split(/\s+/).length >= 3 && !ASKING.test(before) && !isOpener) feedback = `${before}.`;
    break;
  }
  return [kept, feedback].filter(Boolean).join(' ');
}

export function withoutTrailingQuestions(text) {
  let rest = String(text ?? '').trimEnd();
  while (ENDS_ASKING.test(rest)) {
    let start = 0;
    for (const end of rest.matchAll(SENTENCE_END)) start = end.index + end[0].length;
    rest = rest.slice(0, start).trimEnd();
  }
  return rest;
}

// #498, #590: Explicit explanation requests teach immediately, while bare uncertainty
// ("idk", "I don't know") gets one shrinking-question scaffold before teaching the worked answer.
export function asksForExplanation(answer) {
  return /(?:^|(?:idk|i don['’]?t know|i do not know|i(?:['’]m| am) not sure)\s*[,;.!?—–-]\s*)(?:(?:(?:can|could|would) you )?(?:please )?(?:just )?(?:explain (?:it|this|the answer)(?: to me)?|tell me(?: the answer)?|show me(?: the answer)?)|plain words)/i.test(answer.trim());
}

// "No jokes or stories, please", "just the substance": a request about tone, which holds for the
// rest of the lesson, closing included.
const PLAIN_TONE = /(?:(?:^|[.,;:!?—–-]\s*|\b(?:like|want|prefer|please|with|and|but|so)\s+)no|\bwithout|\b(?:skip(?: the)?|stop(?: the| with the)?|drop the|enough(?: with the)?|don['’]?t want(?: any)?))\s+(?:more\s+|any\s+)?(?:jok(?:es?|ing)|stor(?:y|ies)|anecdotes?|metaphors?|analog(?:y|ies)|aphorisms?|flourish(?:es)?|banter|teasing|humou?r)\b|\bjust (?:give me )?the (?:substance|facts|content)\b|\b(?:don['’]?t|do not) (?:tease|joke with) me\b|\bserious tone\b|\bplain (?:tone|words|language|english)\b/i;
const WELCOMES_BANTER = /(?<!\b(?:don['’]?t|do not|never|stop|not)\s+)\b(?:tease me|jokes are (?:ok(?:ay)?|fine|welcome)|you can joke)\b/i;

/** Whether the student's latest word on tone, oldest message first, asks for a plain one. */
export function wantsPlainTone(messages) {
  let plain = false;
  for (const message of messages) {
    if (PLAIN_TONE.test(message)) plain = true;
    else if (WELCOMES_BANTER.test(message)) plain = false;
  }
  return plain;
}

export function saysDontKnow(answer) {
  return !asksForExplanation(answer)
    && /^(?:idk|i don['’]?t know|i do not know|i(?:['’]m| am) not sure|no idea)[\s,;.!?—–-]*$/i.test(answer.trim());
}

// #498: Hold a possible echo until it diverges, so a verbatim repeat never flashes during SSE.
export function withoutRepeat(onToken, previous) {
  let pending = '';
  let different = !previous;
  return (chunk) => {
    if (different) return onToken(chunk);
    pending += chunk;
    if (previous.startsWith(pending.trim())) return;
    different = true;
    onToken(pending);
    pending = '';
  };
}

/**
 * Wrap an onToken callback so no assessment block reaches it, wherever it falls.
 *
 * Returns a chunk handler. The model is told to put the block first, but sometimes writes it
 * after part of the reply (#224), so the filter looks for one throughout. It holds back only
 * text that could still turn into one (a partial "<assessment>"), or is inside one. It finds the
 * block's end exactly as parseAssessment does, and hides the same further grading after it.
 */
export function assessmentFilter(onToken, allowGrade) {
  let pending = '';
  let graded = false;
  let sent = 0; // how much of the text after the grade has streamed
  let discard = false;
  let trimNext = true; // like parseAssessment: no leading space, none right after a block

  const emit = (text) => {
    const out = trimNext ? text.replace(/^\s+/, '') : text;
    trimNext = trimNext && out === '';
    // #465: A web turn may discard everything after a miss, including a premature next question.
    if (out && (!allowGrade || graded)) onToken(out);
  };

  return (chunk) => {
    if (discard) return;
    pending += chunk;
    while (!graded) {
      const open = pending.match(OPEN);
      if (!open) {
        const hold = unfinishedTag(pending);
        emit(pending.slice(0, pending.length - hold));
        pending = pending.slice(pending.length - hold);
        return;
      }
      emit(pending.slice(0, open.index));
      pending = pending.slice(open.index);
      const block = firstBlock(pending, true);
      if (!block) return; // still inside the block
      pending = pending.slice(block.length);
      const grade = gradeOf(block.content);
      if (grade && allowGrade && !allowGrade(grade)) {
        discard = true;
        pending = '';
        return;
      }
      graded = Boolean(grade) || isSafetyBlock(block.content); // a pause can stream even when retries require a grade
      trimNext = true;
    }
    // `pending` now keeps everything since the grade, as a later grade decides what of it may show.
    const shown = afterGrade(pending, true).trimStart();
    if (shown.length > sent) emit(shown.slice(sent));
    sent = Math.max(sent, shown.length);
  };
}
