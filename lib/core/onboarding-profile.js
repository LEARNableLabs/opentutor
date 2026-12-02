// The USER.md template is headings, `**Field:**` labels and `_(hints)_`: none of it is content.
export const hasProfileContent = (profile) => /[^\s-]/.test(String(profile ?? '')
  .replace(/^#.*$/gm, '')
  .replace(/\*\*[^*\n]*:\*\*/g, '')
  .replace(/_\([^\n]*?\)_/g, ''));

export const ANSWERS_HEADING = '## In their own words (from onboarding)';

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
