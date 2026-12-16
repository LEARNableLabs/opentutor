const audiences = new Map([
  ['beginner', 'For newcomers to the subject.'],
  ['intermediate', 'For learners who know the basics.'],
  ['advanced', 'For learners with a strong background in the subject.'],
]);

function normalize(text) {
  return String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const indexes = new WeakMap();

function indexFor(course) {
  if (!indexes.has(course)) {
    const title = normalize(course.topic);
    const words = (text) => new Set(normalize(text).split(' '));
    indexes.set(course, {
      title,
      titleWords: title.split(' '),
      description: words(course.description),
      concepts: words(course.concepts?.join(' ')),
      aliases: words(course.aliases?.join(' ')),
      slug: words(course.slug),
    });
  }
  return indexes.get(course);
}

function relevance(index, query, words) {
  const hasWords = (field) => words.every((word) => field.has(word));
  if (index.title === query) return 7;
  if (words.every((word) => index.titleWords.includes(word))) return 6;
  if (hasWords(index.aliases)) return 5;
  if (hasWords(index.description) || hasWords(index.concepts)) return 4;
  if (words.every((word) => index.titleWords.some((token) => token.startsWith(word)))) return 3;
  if (hasWords(index.slug)) return 2;
  const fields = [index.description, index.concepts, index.aliases, index.slug];
  return words.every((word) => index.titleWords.includes(word) || fields.some((field) => field.has(word))) ? 1 : 0;
}

function matches(courses, input, category) {
  const filtered = courses.filter((course) => !category || course.category?.id === category);
  const query = normalize(input);
  if (!input.trim()) return filtered;
  if (!query) return [];
  const words = query.split(' ');
  return filtered.map((course) => ({ course, score: relevance(indexFor(course), query, words) }))
    .filter(({ score }) => score)
    .sort((a, b) => b.score - a.score)
    .map(({ course }) => course);
}

function firstCourses(courses) {
  const beginners = courses.filter((course) => course.level === 'beginner' && !course.starter && course.total >= 8);
  const subjects = new Set();
  const first = [];
  for (const course of beginners) {
    const id = course.category?.id;
    if (subjects.has(id)) continue;
    subjects.add(id);
    first.push(course);
  }
  return [...first, ...beginners.filter((course) => !first.includes(course))].slice(0, 3);
}

function populateCategories(select, courses, dom = document) {
  const previous = select.value;
  const choices = new Map(courses.filter((course) => course.category)
    .map(({ category }) => [category.id, category]));
  const categories = [...choices.values()].sort((a, b) => a.name.localeCompare(b.name));
  const options = [{ id: '', name: 'All categories' }, ...categories].map(({ id, name }) => {
    const option = dom.createElement('option');
    option.value = id;
    option.textContent = name;
    return option;
  });
  select.replaceChildren(...options);
  select.value = choices.has(previous) ? previous : '';
}

// #471: both entry points use the same matching, recommendations, and audience copy.
export const courseBrowser = {
  matches,
  firstCourses,
  populateCategories,
  audience: (level) => audiences.get(level) || 'For learners interested in this subject. Level unspecified.',
  categoryDescription: (courses, category) => courses.find((course) => course.category?.id === category)?.category.description || '',
  noMatches: 'No courses match. Try a broader term such as “math” or clear the category filter.',
};
