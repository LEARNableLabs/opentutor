// The USER.md template is headings, `**Field:**` labels and `_(hints)_`: none of it is content.
export const hasProfileContent = (profile) => /[^\s-]/.test(String(profile ?? '')
  .replace(/^#.*$/gm, '')
  .replace(/\*\*[^*\n]*:\*\*/g, '')
  .replace(/_\([^\n]*?\)_/g, ''));

export const ANSWERS_HEADING = '## In their own words (from onboarding)';
export const PREFERENCES_HEADING = '## Teaching preferences';

// Only the section onboardingProfile() writes from the student's messages. Anything else in a
// profile (a tutor-edited or legacy USER.md, notes, inferences) has no provable author.
export function studentAnswers(profile) {
  const lines = String(profile ?? '').split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === ANSWERS_HEADING);
  if (start < 0) return '';
  const body = [];
  for (const l of lines.slice(start + 1)) {
    if (/^#/.test(l)) break;
    body.push(l);
  }
  return body.join('\n').trim();
}

function readSection(profile, heading) {
  const lines = String(profile ?? '').split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start < 0) return '';
  const body = [];
  for (const l of lines.slice(start + 1)) {
    if (/^#/.test(l)) break;
    body.push(l);
  }
  return body.join('\n').trim();
}

function replaceSection(profile, heading, bodyLines) {
  const lines = String(profile ?? '').split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === heading);
  let before;
  let after;
  if (start >= 0) {
    let end = start + 1;
    while (end < lines.length && !/^#/.test(lines[end])) end++;
    before = lines.slice(0, start);
    after = lines.slice(end);
  } else {
    before = lines;
    after = [];
  }
  while (before.length && !before.at(-1).trim()) before.pop();
  while (after.length && !after[0].trim()) after.shift();
  const middle = bodyLines.length ? [heading, ...bodyLines] : [];
  const parts = [];
  if (before.length) parts.push(before.join('\n'));
  if (middle.length) parts.push(middle.join('\n'));
  if (after.length) parts.push(after.join('\n'));
  return parts.join('\n\n');
}

const cleanSingleLine = (value, max) => String(value ?? '')
  .replace(/\s+/g, ' ')
  .replace(/^#+\s*/, '')
  .trim()
  .slice(0, max)
  .toWellFormed();

const cleanMultiLine = (value, max) => String(value ?? '')
  .split(/\r?\n/)
  .map((line) => line.replace(/^#+\s*/, '').trim())
  .filter(Boolean)
  .join('\n')
  .slice(0, max)
  .toWellFormed();

// #560: explicit teaching preferences saved in USER.md, kept distinct from inferred observations.
export function readTeachingPreferences(profile) {
  const section = readSection(profile, PREFERENCES_HEADING);
  const pick = (label) => {
    const match = section.match(new RegExp(`^-\\s+\\*\\*${label}:\\*\\*\\s*(.*)$`, 'm'));
    return match ? match[1].trim() : '';
  };
  return {
    explanationLength: pick('Explanation length'),
    exampleTopics: pick('Preferred examples'),
    notes: pick('Other preferences'),
    onboardingNotes: studentAnswers(profile),
  };
}

function insertSectionBeforeSubheadings(profile, heading, bodyLines) {
  const withoutOld = replaceSection(profile, heading, []);
  if (!bodyLines.length) return withoutOld;
  const lines = withoutOld.split(/\r?\n/);
  const firstSub = lines.findIndex((l, idx) => idx > 0 && /^##\s/.test(l));
  const block = [heading, ...bodyLines];
  if (firstSub < 0) {
    const trimmed = withoutOld.trimEnd();
    return trimmed ? `${trimmed}\n\n${block.join('\n')}` : block.join('\n');
  }
  const before = lines.slice(0, firstSub);
  const after = lines.slice(firstSub);
  while (before.length && !before.at(-1).trim()) before.pop();
  while (after.length && !after[0].trim()) after.shift();
  return [before.join('\n'), block.join('\n'), after.join('\n')].filter(Boolean).join('\n\n');
}

export function applyTeachingPreferences(profile, prefs = {}) {
  const base = String(profile ?? '').trim() || '# Student Profile';
  const explanationLength = cleanSingleLine(prefs.explanationLength, 200);
  const exampleTopics = cleanSingleLine(prefs.exampleTopics, 200);
  const notes = cleanSingleLine(prefs.notes, 300);

  let next = base;
  const existingOnboarding = studentAnswers(base);
  if (typeof prefs.onboardingNotes === 'string' && prefs.onboardingNotes.trim() !== existingOnboarding.trim()) {
    const cleaned = cleanMultiLine(prefs.onboardingNotes, 2500);
    const onboardingLines = cleaned
      ? cleaned.split('\n').map((line) => (line.startsWith('- ') ? line : `- ${line}`))
      : [];
    next = replaceSection(next, ANSWERS_HEADING, onboardingLines);
  }

  const prefLines = [];
  if (explanationLength) prefLines.push(`- **Explanation length:** ${explanationLength}`);
  if (exampleTopics) prefLines.push(`- **Preferred examples:** ${exampleTopics}`);
  if (notes) prefLines.push(`- **Other preferences:** ${notes}`);
  // Place explicit preferences before long onboarding notes so they stay inside the 2,000-char lesson prompt budget.
  next = insertSectionBeforeSubheadings(next, PREFERENCES_HEADING, prefLines);

  return next.slice(0, 3500).toWellFormed();
}

export async function preferencesRequest(state, { method, body }) {
  if (method === 'GET') {
    const profile = await state.readUser();
    return { status: 200, body: readTeachingPreferences(profile) };
  }
  if (method === 'POST') {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { status: 400, body: { error: 'Preferences must be a JSON object.' } };
    }
    const current = await state.readUser();
    const updated = applyTeachingPreferences(current, body);
    await state.writeUser(updated);
    return { status: 200, body: readTeachingPreferences(updated) };
  }
  return { status: 405, body: { error: 'Method not allowed' } };
}

// Keep the student's answers available after the onboarding conversation is cleared (#155, #324).
export function onboardingProfile(messages, level) {
  const said = messages
    .filter((m) => m?.role === 'user' && typeof m.content === 'string')
    .slice(0, 20) // earliest first; the 3,000-character cap below keeps the first few anyway
    .map((m) => `- ${m.content.replace(/\s+/g, ' ').trim().slice(0, 500)}`);
  const profile = [
    '# Student Profile',
    ...(level ? ['', `- **Level:** ${level}`] : []),
    '',
    ANSWERS_HEADING,
    ...said,
  ].join('\n');
  // A cut can split an emoji; Postgres JSONB refuses the lone half.
  return profile.slice(0, 3000).toWellFormed();
}
