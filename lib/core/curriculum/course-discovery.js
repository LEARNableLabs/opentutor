import fs from 'node:fs';
import path from 'node:path';
import { parseConceptGraph } from '../concept-graph.js';

// #471: use subject words from course titles and concepts so new courses can be filed without a model call.
const categories = [
  ['math', 'Math & logic', 'Numbers, shapes, probability, and formal reasoning.',
    'math|mathematics|algebra|geometry|topology|calculus|theory of numbers|number theory|combinatorics|probability|logic|statistics|representation theory|measure theory|category theory|optimal transport|ergodic|graph theory|tilings|tessellations|surreal numbers|invariants'],
  ['science', 'Science & nature', 'From the night sky to life on Earth and the physical world.',
    'physics|chemistry|biology|ecology|astronomy|cosmology|astrobiology|astrophysics|stargazing|astrophotography|mars|climate|weather|geology|oceanography|volcanology|paleontology|seismology|soil|hydrology|glaciology|entomology|birdwatching|mycology|arachnology|lichenology|phycology|genetics|epigenetics|thermodynamics|optics|electromagnetism|acoustics|fluid dynamics|plate tectonics|crystallography|relativity|foraging|microbiology|aerospace|metrology'],
  ['technology', 'Computing & engineering', 'Software, electronics, machines, and how they work.',
    'computer|computing|programming|compiler|engineering|firmware|cybersecurity|cryptography|cryptographic|database|electronics|circuits|robotics|distributed systems|operating system|natural language processing|reinforcement learning|computer vision|formal verification|embedded systems|signal processing|information retrieval|systems design|mechatronics|cnc|manufacturing|machining|power systems|communications|materials science|reactor design|data visualization'],
  ['health', 'Health & medicine', 'The human body, medicine, and public health.',
    'cardiology|oncology|epidemiology|pharmacology|anesthesia|medical|medicinal|biomedical|immunology|nutrition|neuroscience|neuroplasticity|sleep|anatomy|physiology|clinical'],
  ['economics', 'Business & economics', 'Markets, incentives, finance, and decisions.',
    'economics|econometrics|macroeconomics|microeconomics|trading|financial|finance|money|monetary|auction theory|game theory|risk management|leadership|incentives|payoffs'],
  ['society', 'Humanities & society', 'History, language, philosophy, law, and human behavior.',
    'history|ancient|medieval|philosophy|ethics|bioethics|epistemology|anthropology|psychology|sociology|law|political|linguistics|languages|language|literary|translation|mythology|demography|semiotics|journalism|rhetoric|urban planning|propaganda|paleography|psycholinguistics|history of|historical'],
  ['arts', 'Arts & design', 'Visual art, music, writing, and design.',
    'art|music|jazz|musical|orchestration|luthiery|animation|literature|poetry|storytelling|screenwriting|film|photography|typography|color theory|architecture|sound design|game design|calligraphy|essay|science fiction|narrative'],
  ['practical', 'Food, crafts & hobbies', 'Explore hands-on skills, everyday interests, and outdoor pursuits.',
    'bread|coffee|chocolate|cheese|wine|tea|sourdough|fermentation|food|oil|distillation|bookbinding|blacksmithing|joinery|leathercraft|bonsai|beekeeping|aquaculture|ceramics|papermaking|stained glass|knife making|archery|climbing|caving|freediving|parkour|chess|speedcubing|slacklining|gardening|taxidermy'],
  ['other', 'More subjects', 'Explore topics that cross subject areas.', ''],
].map(([id, name, description, keywords]) => ({
  category: { id, name, description },
  keywords: keywords ? keywords.split('|') : [],
}));

// These headings identify the subject more reliably than individual keyword counts.
const subjectCategories = new Map([
  ['classical mechanics', 'science'],
  ['polymer science', 'science'],
  ['quantum mechanics', 'science'],
  ['programming language theory', 'technology'],
]);

// #471: shipped courses the keyword scorer files wrongly, each checked against its title and first lessons.
// The scorer still decides every course not named here, including new ones.
export const categoryOverrides = new Map([
  ['intellectual-property', 'society'],
  ['cybersecurity-law', 'society'],
  ['cryptozoology', 'society'],
  ['memory-techniques', 'society'],
  ['science-of-learning', 'society'],
  ['social-network-analysis', 'society'],
  ['ethnoastronomy', 'society'],
  ['viking-navigation', 'society'],
  ['film-photography-chemistry', 'science'],
  ['cartography', 'science'],
  ['aquaculture', 'science'],
  ['lucid-dreaming', 'science'],
  ['optical-illusions', 'science'],
  ['paleontology', 'science'],
  ['archaeoastronomy', 'science'],
  ['kessler-syndrome', 'science'],
  ['remote-sensing', 'science'],
  ['complexity-science', 'science'],
  ['lockpicking', 'practical'],
  ['mechanical-watch-repair', 'practical'],
  ['circus-arts', 'practical'],
  ['mushroom-cultivation', 'practical'],
  ['neon-sign-fabrication', 'practical'],
  ['permaculture-design', 'practical'],
  ['slacklining', 'practical'],
  ['tracking-and-trailing', 'practical'],
  ['handedness-and-laterality', 'health'],
  ['synesthesia', 'health'],
  ['art-history', 'arts'],
  ['medieval-siege-engineering', 'technology'],
  ['causal-inference', 'technology'],
  ['computational-complexity', 'technology'],
  ['error-correcting-codes', 'technology'],
  ['aerospace-engineering', 'technology'],
  ['control-theory', 'technology'],
  ['mems-and-microsystems', 'technology'],
]);

// Alternate names cover concepts learners may know by a different term (#471).
const aliases = [
  ['fermi estimation', ['fermi estimate', 'back of the envelope']],
  ['fractions and ratios', ['fractions', 'unit conversion']],
  ['stargazing', ['night sky']],
  ['cryptographic protocols', ['encryption']],
  ['natural language processing', ['nlp']],
  ['reinforcement learning', ['rl']],
];

function words(text) {
  return ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
}

function categoryFor(slug, title, concepts) {
  const forced = categoryOverrides.get(slug);
  if (forced) return categories.find(({ category }) => category.id === forced).category;
  const [name, ...subtitle] = title.split(/\s+[—–]\s+/);
  const heading = words(name);
  const subject = subjectCategories.get(heading.trim());
  if (subject) return categories.find(({ category }) => category.id === subject).category;

  const secondary = words(subtitle.join(' '));
  const body = words(concepts.join(' '));
  let best = categories.at(-1).category;
  let highScore = 0;
  for (const { category, keywords } of categories) {
    const titleHits = keywords.filter((term) => heading.includes(` ${term} `)).length;
    const subtitleHits = keywords.filter((term) => secondary.includes(` ${term} `)).length;
    const conceptHits = keywords.filter((term) => body.includes(` ${term} `)).length;
    // #471: the subject name outweighs incidental words in the subtitle and lessons.
    const score = titleHits * 20 + Math.min(subtitleHits, 4) * 4 + Math.min(conceptHits, 3);
    if (score > highScore) {
      highScore = score;
      best = category;
    }
  }
  return best;
}

export function readCourseConceptMap(dir, slug) {
  try { return fs.readFileSync(path.join(dir, slug, 'concept-map.md'), 'utf8'); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}

export function courseDiscovery(slug, curriculum, conceptMap) {
  const unique = new Map();
  const add = (items) => {
    for (const item of items) {
      if (typeof item !== 'string' || !item.trim()) continue;
      const concept = item.trim();
      const key = concept.toLowerCase();
      if (!unique.has(key)) unique.set(key, concept);
    }
  };
  add(parseConceptGraph(conceptMap).concepts);
  for (const lesson of curriculum.lessons) {
    if (Array.isArray(lesson.concepts)) add(lesson.concepts);
  }
  const concepts = [...unique.values()];
  const title = curriculum.topic || slug;
  const text = words([title, ...concepts].join(' '));
  return {
    description: typeof curriculum.description === 'string' ? curriculum.description : '',
    category: categoryFor(slug, title, concepts),
    concepts,
    aliases: aliases.flatMap(([term, alternates]) => text.includes(` ${term} `) ? alternates : []),
    starter: curriculum.lessons.length < 8,
  };
}
