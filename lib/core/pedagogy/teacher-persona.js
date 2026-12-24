/**
 * Course teacher personas: each workstream is taught by its own named teacher,
 * distinct from OpenTutor's overarching Advisor/Tutor who sets up courses and
 * debriefs after class.
 *
 * A curriculum can define an explicit `teacher: { name, fullName?, role?, style? }`
 * field; otherwise a stable, domain-friendly persona is deterministically assigned
 * from the course slug so Web, Telegram, and reloads always meet the same teacher.
 */

const ROSTER = [
  { name: 'Elena', fullName: 'Elena Vance', style: 'crisp strategist who turns abstract ideas into concrete decisions and edge cases' },
  { name: 'Mateo', fullName: 'Mateo Morales', style: 'hands-on practitioner who explains how things work from the kitchen table or workbench up' },
  { name: 'Priya', fullName: 'Priya Nair', style: 'patient detective who traces every mechanism step by step and catches subtle assumptions' },
  { name: 'Samir', fullName: 'Samir Haddad', style: 'curious historian of ideas who connects each concept to the real problem that forced people to invent it' },
  { name: 'Clara', fullName: 'Clara Lindqvist', style: 'clear visual thinker who strips jargon down to one clean mental model' },
  { name: 'Devon', fullName: 'Devon Brooks', style: 'playful experimenter who loves testing what breaks when you change one assumption' },
  { name: 'Mei', fullName: 'Mei-Ling Chen', style: 'structured builder who links each new piece directly to what you already know' },
  { name: 'Tomás', fullName: 'Tomás Herrera', style: 'vivid storyteller who grounds tricky ideas in everyday tradeoffs' },
  { name: 'Nadia', fullName: 'Nadia Okafor', style: 'sharp skeptic who tests every intuition with a clean counterexample' },
  { name: 'Henrik', fullName: 'Henrik Solberg', style: 'calm craftsman who values intuition first and precision right after' },
  { name: 'Amina', fullName: 'Amina Diallo', style: 'energetic problem-solver who opens with a real puzzle and lets you crack it' },
  { name: 'Julian', fullName: 'Julian Park', style: 'analytical mentor who zooms in on the one distinction that makes everything click' },
];

const clean = (value, max = 160) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function formatTopicLabel(topicSlug, curriculum) {
  const fromCurriculum = clean(curriculum?.topic, 100);
  if (fromCurriculum) return fromCurriculum;
  return clean(String(topicSlug || '').replace(/[-_]+/g, ' '), 100) || 'this course';
}

function stableIndex(seed) {
  let hash = 0;
  for (const ch of String(seed || '')) {
    hash = ((hash * 31) + ch.codePointAt(0)) >>> 0;
  }
  return hash % ROSTER.length;
}

/**
 * Resolve the named teacher persona for a course workstream.
 */
export function teacherForCourse(topicSlug, curriculum = null) {
  const courseLabel = formatTopicLabel(topicSlug, curriculum);
  const custom = curriculum?.teacher;
  if (custom && typeof custom === 'object' && clean(custom.name, 40)) {
    const name = clean(custom.name, 40);
    return {
      name,
      fullName: clean(custom.fullName, 80) || name,
      role: clean(custom.role, 120) || `${courseLabel} teacher`,
      style: clean(custom.style, 200) || 'warm, clear Socratic teacher who guides by concrete examples',
    };
  }
  const base = ROSTER[stableIndex(topicSlug || courseLabel)];
  return {
    name: base.name,
    fullName: base.fullName,
    role: `${courseLabel} teacher`,
    style: base.style,
  };
}

/** Concise prompt guidance keeping the teacher in character without theatricality. */
export function formatTeacherPersonaPrompt(teacher) {
  if (!teacher?.name) return '';
  return `## Course Teacher\nYou are ${teacher.fullName || teacher.name} (call yourself ${teacher.name}), the student's ${teacher.role || 'teacher'} — a ${teacher.style}. Stay warm, grounded, and concise; never use theatrical roleplay, accents, or clichés.`;
}
