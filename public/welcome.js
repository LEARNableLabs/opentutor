import { courseBrowser } from './course-browser.js';

// #160: where the learn page sends a student who deleted their account. First, so it needs
// nothing else on the page; the flag leaves the address so a reload doesn't repeat it.
const query = new URLSearchParams(location.search);
if (query.get('deleted') === '1') {
  document.querySelector('#deleted-notice').textContent =
    'Your account and learning data have been deleted.';
  query.delete('deleted');
  const rest = query.toString();
  history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
}
// #304: "deliberate curiosity" starts under a frosted layer that the visitor uncovers. The
// words stay in the h1 throughout, and the layer is added here: without this script, or with
// reduced motion, the headline is plain.
function coverHeadline() {
  const phrase = document.querySelector('#curious'),
    words = document.querySelector('#curious-words');
  if (!phrase || !window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) return;
  // Both are drawn by CSS from empty elements, so the h1's text is not repeated or added to.
  const cover = document.createElement('span'),
    cue = document.createElement('span');
  cover.className = 'curious-cover';
  cover.setAttribute('data-text', words.textContent);
  cue.className = 'curious-cue';
  for (const layer of [cover, cue]) layer.setAttribute('aria-hidden', 'true');
  phrase.append(cover, cue);
  phrase.classList.add('is-covered');

  const passed = new Set(); // points along the words that the flashlight has been over
  let done = false,
    hovering;
  function uncover() {
    if (done) return;
    done = true;
    phrase.classList.add('is-uncovered');
    // After the fade, the headline goes back to being ordinary text.
    setTimeout(() => {
      phrase.classList.remove('is-covered', 'is-uncovered');
      cover.remove();
      cue.remove();
    }, 700);
  }
  phrase.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'touch') hovering = setTimeout(uncover, 3000);
  });
  phrase.addEventListener('pointerleave', () => {
    clearTimeout(hovering);
    phrase.style.removeProperty('--x');
    phrase.style.removeProperty('--y');
  });
  phrase.addEventListener('pointermove', (event) => {
    if (done || event.pointerType === 'touch') return;
    const box = words.getBoundingClientRect();
    phrase.style.setProperty('--x', `${event.clientX - box.left}px`);
    phrase.style.setProperty('--y', `${event.clientY - box.top}px`);
    // Ten points along each line of text, not across the box: a wrapped line can be short.
    const range = document.createRange();
    range.selectNodeContents(words);
    const lines = [...range.getClientRects()];
    lines.forEach((line, row) => {
      for (let i = 0; i < 10; i++) {
        const dx = event.clientX - (line.left + (line.width * (i + 0.5)) / 10),
          dy = event.clientY - (line.top + line.height / 2);
        if (Math.hypot(dx, dy) < line.height * 0.6) passed.add(`${row}:${i}`);
      }
    });
    if (passed.size >= lines.length * 7) uncover(); // most of the phrase
  });
  phrase.addEventListener('click', uncover);
  phrase.closest('.hero').addEventListener('focusin', uncover);
  // No pointer to hover with: it uncovers itself, so nobody misses the headline.
  if (window.matchMedia('(hover: none)').matches) {
    let soon;
    new IntersectionObserver(
      ([entry]) => {
        // Scrolled away before the time was up (a link to #topics): wait to be seen again.
        clearTimeout(soon);
        if (entry.isIntersecting) soon = setTimeout(uncover, 1500);
      },
      { threshold: 0.6 },
    ).observe(phrase);
  }
}
coverHeadline();
// Dip-pen mask write-on for the calligraphic "Tutor" wordmark.
function writeWordmark() {
  const svg = document.querySelector?.('#tutor-ink-svg');
  if (!svg || !window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) return;
  for (const path of svg.querySelectorAll?.('.ink-mask-stroke') ?? []) {
    if (typeof path.getTotalLength === 'function') {
      path.style.setProperty('--len', String(Math.ceil(path.getTotalLength()) + 2));
    }
  }
  svg.classList.add('is-writing');
}
writeWordmark();
// #303: each sample message's star twinkles once, as the message scrolls into view. The motion is
// welcome.css's, which leaves it out when the visitor asked for reduced motion.
function twinkleMessages() {
  const messages = document.querySelectorAll?.('.lesson-preview .conversation');
  if (!messages?.length || !window.IntersectionObserver) return;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        target.classList.add('is-seen');
        observer.unobserve(target);
      }
    },
    { threshold: 0.6 },
  );
  for (const message of messages) observer.observe(message);
}
twinkleMessages();
const search = document.querySelector('#catalog-search'),
  searchClear = document.querySelector('#catalog-clear'),
  category = document.querySelector('#catalog-category'),
  categoryPills = document.querySelector('#catalog-category-pills'),
  surprise = document.querySelector('#catalog-surprise'),
  categoryDescription = document.querySelector('#catalog-category-description'),
  recommendations = document.querySelector('#catalog-recommendations'),
  first = document.querySelector('#catalog-first'),
  list = document.querySelector('#catalog-list'),
  status = document.querySelector('#catalog-status'),
  more = document.querySelector('#show-more');
const catalogPageSize = 24;
let topics = [],
  shuffled = false,
  limit = catalogPageSize,
  loaded = false,
  signedIn = false; // a signed-in visitor goes to their lessons, not to signup
const learnLink = (topic) => '/learn.html' + (topic ? `?topic=${encodeURIComponent(topic)}` : '');

// Interleave courses across all categories so the first screen shows the breadth of the library.
function diversifyByCategory(items) {
  const buckets = new Map();
  for (const item of items) {
    const key = item.category?.id || 'other';
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }
  const queues = [...buckets.values()];
  const out = [];
  let moreLeft = true;
  while (moreLeft) {
    moreLeft = false;
    for (const q of queues) {
      if (q.length) {
        out.push(q.shift());
        if (q.length) moreLeft = true;
      }
    }
  }
  return out;
}

function renderCategoryPills(data) {
  if (!categoryPills?.replaceChildren) return;
  const seen = new Map();
  for (const item of data) {
    if (item.category?.id && !seen.has(item.category.id)) seen.set(item.category.id, item.category.name);
  }
  const entries = [['', 'All'], ...[...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]))];
  const buttons = entries.map(([id, name]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cat-pill${category.value === id ? ' active' : ''}`;
    btn.dataset.cat = id;
    btn.textContent = name;
    btn.addEventListener('click', () => {
      category.value = id;
      for (const sibling of categoryPills.querySelectorAll?.('.cat-pill') ?? []) {
        sibling.classList?.toggle('active', sibling.dataset.cat === id);
      }
      filterCatalog();
    });
    return btn;
  });
  categoryPills.replaceChildren(...buttons);
}

function catalogCard(topic) {
  const card = document.createElement('details');
  card.className = 'catalog-card';
  card.id = `course-${topic.slug}`;
  const summary = document.createElement('summary'),
    title = document.createElement('h3'),
    meta = document.createElement('span'),
    audience = document.createElement('span');
  title.textContent = topic.topic;
  meta.className = 'catalog-meta';
  audience.className = 'catalog-audience';
  audience.textContent = courseBrowser.audience(topic.level);
  const count = document.createElement('span');
  count.textContent = `${topic.total} lessons`;
  meta.append(count);
  if (topic.level) {
    const level = document.createElement('span');
    level.textContent = topic.level[0].toUpperCase() + topic.level.slice(1);
    meta.append(level);
  }
  if (topic.starter) {
    const starter = document.createElement('span');
    starter.className = 'catalog-starter';
    starter.textContent = 'Starter course';
    meta.append(starter);
  }
  summary.append(title, meta, audience);
  card.append(summary);
  if (topic.description) {
    const description = document.createElement('p');
    description.className = 'catalog-before';
    description.textContent = topic.description;
    card.append(description);
  }
  if (topic.prerequisites?.length) {
    const before = document.createElement('p');
    before.className = 'catalog-before';
    before.textContent = `Before you start: ${topic.prerequisites.join(', ')}. Rusty on any of these? Ask the tutor as you go.`; // it prepares, never gates (#260)
    card.append(before);
  }
  const lessons = document.createElement('ol');
  for (const name of topic.preview) {
    const li = document.createElement('li');
    li.textContent = name;
    lessons.append(li);
  }
  const link = document.createElement('a');
  link.className = 'text-link';
  link.dataset.slug = topic.slug;
  link.href = signedIn ? learnLink(topic.slug) : `/login.html?mode=signup&topic=${encodeURIComponent(topic.slug)}`;
  link.textContent = 'Start this topic';
  const copy = document.createElement('button'),
    feedback = document.createElement('div');
  copy.type = 'button';
  copy.className = 'secondary catalog-copy';
  copy.textContent = 'Copy link';
  feedback.className = 'quiet catalog-copy-feedback';
  feedback.setAttribute('role', 'status');
  copy.addEventListener('click', async () => {
    // #519: share the course without carrying over the visitor's query or fragment.
    const url = `${location.origin}/?course=${encodeURIComponent(topic.slug)}`;
    feedback.textContent = '';
    try {
      await navigator.clipboard.writeText(url);
      feedback.textContent = 'Link copied.';
    } catch {
      feedback.textContent = `Could not copy. Share this link: ${url}`;
    }
  });
  card.append(lessons, link, copy, feedback);
  return card;
}

function render({ append = false, openCourse } = {}) {
  if (!loaded) return;
  if (searchClear) searchClear.hidden = !search.value.trim();
  const matches = courseBrowser.matches(topics, search.value, category.value);
  const browsingAll = !search.value.trim() && !category.value;
  const featured = browsingAll ? courseBrowser.firstCourses(matches) : [];
  const rawBrowse = matches.filter((topic) => !featured.includes(topic));
  const browse = browsingAll && !shuffled ? diversifyByCategory(rawBrowse) : rawBrowse;
  const linkedIndex = browse.indexOf(openCourse);
  // #519: keep complete pages in order so Show more can continue after the linked card.
  if (linkedIndex >= limit) limit = Math.ceil((linkedIndex + 1) / catalogPageSize) * catalogPageSize;
  categoryDescription.textContent = courseBrowser.categoryDescription(topics, category.value);
  recommendations.hidden = !featured.length;
  if (append) {
    // #469: keep open cards intact, and put the next result in the tab sequence.
    const next = browse.slice(list.childElementCount, limit).map(catalogCard);
    list.append(...next);
    next[0]?.querySelector('summary').focus();
  } else {
    first.replaceChildren(...featured.map(catalogCard));
    list.replaceChildren(...browse.slice(0, limit).map(catalogCard));
  }
  status.textContent = matches.length
    ? `${Math.min(limit, browse.length) + featured.length} of ${matches.length} courses`
    : courseBrowser.noMatches;
  more.hidden = limit >= browse.length;
  const card = openCourse && document.getElementById(`course-${openCourse.slug}`);
  if (card) {
    card.open = true;
    card.scrollIntoView({ behavior: 'instant' });
  }
}

function filterCatalog() {
  limit = catalogPageSize;
  render();
}
search.addEventListener('input', filterCatalog);
searchClear?.addEventListener('click', () => {
  search.value = '';
  filterCatalog();
  search.focus?.();
});
category.addEventListener('change', () => {
  for (const btn of categoryPills?.querySelectorAll?.('.cat-pill') ?? []) {
    btn.classList?.toggle('active', btn.dataset.cat === category.value);
  }
  filterCatalog();
});
surprise?.addEventListener('click', () => {
  if (!loaded) return;
  shuffled = true;
  search.value = '';
  category.value = '';
  limit = catalogPageSize;
  for (let i = topics.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [topics[i], topics[j]] = [topics[j], topics[i]];
  }
  for (const btn of categoryPills?.querySelectorAll?.('.cat-pill') ?? []) {
    btn.classList?.toggle('active', btn.dataset.cat === '');
  }
  render();
});
more.addEventListener('click', () => {
  limit += catalogPageSize;
  render({ append: true });
});
fetch('/api/catalog')
  .then((r) => {
    if (!r.ok) throw Error();
    return r.json();
  })
  .then((data) => {
    courseBrowser.populateCategories(category, data);
    renderCategoryPills(data);
    topics = data;
    loaded = true;
    document.querySelector('#topic-count').textContent = data.length;
    const slug = query.get('course');
    render({ openCourse: data.find((topic) => topic.slug === slug) });
  })
  .catch(() => {
    status.textContent = 'The library could not load. Please refresh to try again.';
  });
fetch('/api/account')
  .then((r) => (r.ok ? r.json() : null))
  .then((data) => {
    if (data?.user) {
      signedIn = true;
      for (const id of ['#account-link', '#hero-signup']) {
        const link = document.querySelector(id);
        link.href = learnLink();
        link.textContent = 'Continue learning';
      }
      const demo = document.querySelector('#demo-signup'); // continues the example's topic
      const card = DEMO_CARDS[activeDemoTopic] || DEMO_CARDS['game-theory'];
      if (demoUsed() && !savedExchange) {
        demo.href = learnLink(card.catalogSlug);
        demo.textContent = `Start ${card.courseLabel}`;
      } else {
        demo.href = `${learnLink(card.catalogSlug)}&demo=1`;
        demo.textContent = 'Continue this lesson';
      }
      document.querySelector('#login-link').hidden = true;
      // #469: account status changes destinations without closing cards or dropping focus.
      for (const link of document.querySelectorAll('.catalog-card > a')) {
        link.href = learnLink(link.dataset.slug);
      }
    }
  })
  .catch(() => {});

// The example lesson (#153): one real reply per browser, then signup to continue it.
// Without JavaScript the card keeps its static sample exchange.
const demoForm = document.querySelector('#demo-form'),
  demoAnswer = document.querySelector('#demo-answer'),
  demoThread = document.querySelector('#demo-thread'),
  demoNext = document.querySelector('#demo-next'),
  demoSignup = document.querySelector('#demo-signup'),
  demoTopicTitle = document.querySelector('#demo-topic-title'),
  demoIntroText = document.querySelector('#demo-intro-text'),
  demoQuestionText = document.querySelector('#demo-question-text'),
  demoTopicPills = document.querySelector('#demo-topic-pills'),
  demoReset = document.querySelector('#demo-reset'),
  DEMO_DRAFT = 'opentutor-demo-exchange',
  DEMO_USED = 'opentutor-demo-used',
  DEMO_LAST_TOPIC = 'opentutor-demo-last-topic',
  // #639: the server sends the visitor's allowance with every answer. Until it has, a count
  // stored by an older page is read against the old fixed allowance.
  DEMO_LEGACY_LIMIT = 6,
  // The server reads only the last exchanges of a topic's thread, so the page sends no more.
  DEMO_HISTORY_PAIRS = 8;

const DEMO_INTROS = [
  'Hi, I’m OpenTutor — I’ll ask questions and help you work through your ideas. Let’s try one together:',
  'Hi, I’m OpenTutor — instead of lecturing, I’ll ask questions and build from how you think. Let’s try one:',
  'Hi, I’m OpenTutor — I’ll ask what you think first and help you reason from there. Let’s try one together:',
];

const DEMO_CARDS = {
  'game-theory': {
    catalogSlug: 'game-theory',
    courseLabel: 'Game Theory',
    title: 'Game theory · Why is cooperation sometimes so hard?',
    question: 'Two neighbours share a garden. Both benefit when it’s cared for, but each would rather let the other do the work. What would you try?',
    chips: ['Take turns each week', 'Split the garden in half', 'Fine whoever skips'],
    placeholder: 'What would you try?',
    sample: {
      answer: '“What if they took turns?”',
      reply: 'Good starting point. What makes you trust that your neighbour will take their turn?',
    },
  },
  'bread-chemistry': {
    catalogSlug: 'bread-chemistry',
    courseLabel: 'Bread Chemistry',
    title: 'Bread chemistry · Cold fermentation',
    question: 'Same dough, two bakers: one rises 3 hours on the counter, the other overnight in the fridge. What changes in flavor and crumb?',
    chips: ['More sour flavor overnight', 'Airier, stronger crust', 'Not much difference'],
    placeholder: 'What do you think changes?',
    sample: {
      answer: '“More sour flavor overnight”',
      reply: 'Spot on — yeast slows down in the cold while lactic acid bacteria keep working. What do you think that slower gas production does to the gluten structure?',
    },
  },
  bayesian: {
    catalogSlug: 'probability-theory',
    courseLabel: 'Probability Theory',
    title: 'Bayesian thinking · Base rates',
    question: 'A test is 99% accurate (1% false positives), for a condition that affects 1 in 1,000 people. You test positive — roughly how likely is it real?',
    chips: ['Around 99%', 'About 50/50', 'Under 10%'],
    placeholder: 'Take a guess — roughly how likely?',
    sample: {
      answer: '“Around 99%”',
      reply: 'That’s what almost everyone guesses first! Picture 1,000 people taking the test: about 1 truly has it, and how many healthy people get a 1% false positive?',
    },
  },
  acoustics: {
    catalogSlug: 'acoustics-and-the-physics-of-music',
    courseLabel: 'Acoustics and the Physics of Music',
    title: 'Acoustics · Timbre & overtones',
    question: 'A violin and a flute play the exact same note (440 Hz). What physical difference lets your ear tell them apart in half a second?',
    chips: ['Different overtones', 'Different volume', 'Different air speed'],
    placeholder: 'What makes them sound different?',
    sample: {
      answer: '“Different overtones”',
      reply: 'Right on the money — both share the 440 Hz fundamental, but their overtone recipes differ. Why do you think a bowed string excites stronger high overtones than a smooth air column?',
    },
  },
};

const canAnimate = Boolean(window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches);
let activeStreams = [];
function finishStreamsNow() {
  for (const stop of activeStreams) stop();
  activeStreams = [];
}
function streamText(el, fullText, { delayMs = 0, wordMs = 60 } = {}) {
  if (!el) return;
  if (!canAnimate) {
    el.textContent = fullText;
    return;
  }
  const words = fullText.split(' ');
  el.textContent = '';
  let idx = 0;
  let timer;
  const finish = () => {
    clearTimeout(timer);
    el.textContent = fullText;
  };
  activeStreams.push(finish);
  const step = () => {
    idx++;
    const word = words[idx - 1] || '';
    el.textContent = words.slice(0, idx).join(' ');
    if (idx < words.length) {
      const pause = /[.?!:]$/.test(word) ? wordMs * 2.4 : /[,;—]$/.test(word) ? wordMs * 1.6 : wordMs;
      timer = setTimeout(step, Math.round(pause));
    } else {
      activeStreams = activeStreams.filter((fn) => fn !== finish);
    }
  };
  timer = setTimeout(step, delayMs);
}

const todayUtc = () => new Date().toISOString().slice(0, 10);
const wholeNumber = (n) => Number.isSafeInteger(n) && n >= 0;
// Today's replies and the allowance they count against, as this browser last learned them.
function demoAllowance() {
  try {
    const raw = localStorage.getItem(DEMO_USED);
    if (raw === '1') return { count: DEMO_LEGACY_LIMIT, limit: DEMO_LEGACY_LIMIT }; // legacy boolean flag
    const parsed = raw && JSON.parse(raw);
    if (parsed?.day === todayUtc()) {
      return { count: Number(parsed.count) || 0, limit: wholeNumber(parsed.limit) ? parsed.limit : DEMO_LEGACY_LIMIT };
    }
  } catch { /* the server's per-address cap still applies */ }
  return { count: 0, limit: null };
}
function demoUsed() {
  const { count, limit } = demoAllowance();
  return limit !== null && count >= limit;
}
// After a live reply, or the visitor's own cap. The server's numbers win when it sends them.
function recordDemoTurn(data, { capped = false } = {}) {
  const known = wholeNumber(data?.limit) && wholeNumber(data?.remaining);
  if (capped && !known) return;
  const before = demoAllowance();
  const limit = known ? data.limit : before.limit ?? DEMO_LEGACY_LIMIT;
  const count = known ? Math.max(0, limit - data.remaining) : Math.min(limit, before.count + 1);
  try {
    localStorage.setItem(DEMO_USED, JSON.stringify({ day: todayUtc(), count, limit }));
  } catch {
    /* storage refused: the server's per-address cap still applies */
  }
}
// Text only, never HTML: the reply is model output (#150).
function tutorSays(text) {
  const row = document.createElement('div'),
    dot = document.createElement('span'),
    line = document.createElement('p');
  row.className = 'conversation';
  dot.className = 'tutor-dot';
  dot.setAttribute('aria-hidden', 'true');
  dot.textContent = '✦';
  line.textContent = text;
  row.append(dot, line);
  demoThread.append(row);
  return line;
}
function exchangeTurns(exchange) {
  if (!exchange) return [];
  if (Array.isArray(exchange.turns) && exchange.turns.length) return exchange.turns;
  const turns = [];
  if (typeof exchange.answer === 'string' && exchange.answer && typeof exchange.reply === 'string' && exchange.reply) {
    turns.push({ answer: exchange.answer, reply: exchange.reply });
  }
  if (typeof exchange.followUpAnswer === 'string' && exchange.followUpAnswer && typeof exchange.followUpReply === 'string' && exchange.followUpReply) {
    turns.push({ answer: exchange.followUpAnswer, reply: exchange.followUpReply });
  }
  return turns;
}
function readSavedExchange() {
  try {
    const raw = sessionStorage.getItem(DEMO_DRAFT);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (exchangeTurns(parsed).length) return parsed;
  } catch { /* the demo can still run */ }
  return null;
}
function appendGuestAnswer(text) {
  const mine = document.createElement('div');
  mine.className = 'sample-answer';
  mine.textContent = text;
  demoThread.append(mine);
}
const demoSample = document.querySelector('#demo-sample'),
  demoChips = document.querySelector('#demo-chips');
const canContinueDemo = (exchange) => {
  const turns = exchangeTurns(exchange);
  // #632: a closed exchange (the server's final reply, or a capped follow-up) stays closed.
  if (!turns.length || exchange.closed) return false;
  return Boolean(turns.at(-1).reply?.includes('?'));
};
demoSample.hidden = true;

let savedExchange = readSavedExchange();
const demoTopicKeys = Object.keys(DEMO_CARDS);
function pickRandomDemoTopic(exclude) {
  const pool = demoTopicKeys.filter((k) => k !== exclude);
  const chosen = pool[Math.floor(Math.random() * pool.length)] || 'game-theory';
  try { sessionStorage.setItem(DEMO_LAST_TOPIC, chosen); } catch { /* ignore */ }
  return chosen;
}
let lastShownTopic = null;
try { lastShownTopic = sessionStorage.getItem(DEMO_LAST_TOPIC); } catch { /* ignore */ }
let activeDemoTopic = savedExchange?.topic && Object.hasOwn(DEMO_CARDS, savedExchange.topic)
  ? savedExchange.topic
  : (canAnimate ? pickRandomDemoTopic(lastShownTopic) : 'game-theory');

function renderDemoChips(chips) {
  if (!demoChips?.replaceChildren) return;
  const buttons = (chips || []).map((text) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'reply-chip';
    btn.textContent = text;
    btn.addEventListener('click', () => {
      finishStreamsNow();
      demoAnswer.value = text;
      if (typeof demoForm.requestSubmit === 'function') demoForm.requestSubmit();
      else demoForm.dispatchEvent?.(new Event('submit', { cancelable: true }));
    });
    return btn;
  });
  demoChips.replaceChildren(...buttons);
}

function applyDemoCard(slug, { animate = false } = {}) {
  const card = DEMO_CARDS[slug] || DEMO_CARDS['game-theory'];
  activeDemoTopic = slug;
  if (demoTopicTitle) demoTopicTitle.textContent = card.title;
  const intro = canAnimate ? DEMO_INTROS[Math.floor(Math.random() * DEMO_INTROS.length)] : DEMO_INTROS[0];
  finishStreamsNow();
  if (animate && canAnimate) {
    streamText(demoIntroText, intro, { delayMs: 120, wordMs: 55 });
    streamText(demoQuestionText, card.question, { delayMs: 1450, wordMs: 60 });
  } else {
    if (demoIntroText) demoIntroText.textContent = intro;
    if (demoQuestionText) demoQuestionText.textContent = card.question;
  }
  demoAnswer.placeholder = card.placeholder;
  renderDemoChips(card.chips);
  for (const pill of demoTopicPills?.querySelectorAll?.('.topic-pill') ?? []) {
    pill.classList?.toggle('active', pill.dataset.demoTopic === slug);
  }
  if (!demoUsed() || savedExchange || slug !== 'game-theory') {
    demoSignup.href = signedIn
      ? `${learnLink(card.catalogSlug)}&demo=1`
      : `/login.html?mode=signup&topic=${encodeURIComponent(card.catalogSlug)}&demo=1`;
  }
}

demoAnswer?.addEventListener('focus', finishStreamsNow);
demoAnswer?.addEventListener('input', finishStreamsNow);

if (savedExchange) {
  applyDemoCard(activeDemoTopic, { animate: false });
  for (const turn of exchangeTurns(savedExchange)) {
    appendGuestAnswer(turn.answer);
    tutorSays(turn.reply);
  }
  demoSignup.textContent = 'Save my progress and continue';
} else if (demoUsed()) {
  applyDemoCard('game-theory', { animate: false });
  demoSignup.href = '/login.html?mode=signup&topic=game-theory';
  demoSignup.textContent = 'Start Game Theory';
} else {
  applyDemoCard(activeDemoTopic, { animate: true });
}

// #632: after a reload, an exhausted allowance keeps the answer box closed.
const awaitingFollowUp = !demoUsed() && canContinueDemo(savedExchange);
demoNext.hidden = !(savedExchange || demoUsed());
demoForm.hidden = awaitingFollowUp ? false : !demoNext.hidden;
if (awaitingFollowUp) demoAnswer.placeholder = 'Answer the follow-up…';
if (demoChips) demoChips.hidden = Boolean(savedExchange || demoUsed());

function syncDemoLimitControls() {
  const exhausted = demoUsed();
  if (demoReset) demoReset.hidden = exhausted;
  for (const pill of demoTopicPills?.querySelectorAll?.('.topic-pill') ?? []) {
    pill.disabled = exhausted;
  }
}
syncDemoLimitControls();

let demoRequestSeq = 0;

function switchDemoTopic(nextTopic) {
  if (!Object.hasOwn(DEMO_CARDS, nextTopic)) return;
  if (demoUsed()) return;
  demoRequestSeq++;
  savedExchange = null;
  try { sessionStorage.removeItem(DEMO_DRAFT); } catch { /* ignore */ }
  try { sessionStorage.setItem(DEMO_LAST_TOPIC, nextTopic); } catch { /* ignore */ }
  demoThread.replaceChildren?.();
  demoSample.hidden = true;
  demoNext.hidden = true;
  demoForm.hidden = false;
  if (demoChips) demoChips.hidden = false;
  applyDemoCard(nextTopic, { animate: true });
  syncDemoLimitControls();
}

for (const pill of demoTopicPills?.querySelectorAll?.('.topic-pill') ?? []) {
  pill.addEventListener('click', () => {
    const nextTopic = pill.dataset.demoTopic;
    if (nextTopic === activeDemoTopic) return;
    if (demoUsed()) return;
    switchDemoTopic(nextTopic);
  });
}

demoReset?.addEventListener('click', () => {
  if (demoUsed()) return;
  switchDemoTopic(pickRandomDemoTopic(activeDemoTopic));
});

demoForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  finishStreamsNow();
  const answer = demoAnswer.value.trim();
  if (!answer) return;
  const reqSeq = ++demoRequestSeq;
  const reqTopic = activeDemoTopic;
  const reqCard = DEMO_CARDS[reqTopic] || DEMO_CARDS['game-theory'];
  const priorTurns = exchangeTurns(savedExchange);
  const isFollowUp = priorTurns.length > 0;
  if (demoChips) demoChips.hidden = true;
  appendGuestAnswer(answer);
  demoAnswer.value = '';
  const reply = tutorSays('Waiting for Tutor’s reply…');
  // #469: focus the live reply while the request runs.
  reply.tabIndex = -1;
  reply.focus();
  demoForm.hidden = true;
  let text = isFollowUp ? 'Tutor could not reply to your follow-up just now.' : 'Tutor could not reply just now.',
    live = false,
    serverFinal = false;
  try {
    const history = priorTurns.slice(-DEMO_HISTORY_PAIRS).flatMap((t) => [
      { role: 'user', content: t.answer },
      { role: 'assistant', content: t.reply },
    ]);
    const payload = {
      answer,
      ...(reqTopic !== 'game-theory' && { topic: reqTopic }),
      ...(history.length && { history }),
    };
    const res = await fetch('/api/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (reqSeq !== demoRequestSeq) return;
    if (res.status === 429) {
      const data = await res.json().catch(() => ({}));
      if (reqSeq !== demoRequestSeq) return;
      text = wholeNumber(data?.limit) && wholeNumber(data?.perDay)
        ? `The live demo is at its limit right now (${data.limit} replies per visitor, ${data.perDay} a day).`
        : 'The live demo is at its limit right now.';
      recordDemoTurn(data, { capped: true });
      // #632: the cap holds after a reload, so the thread's last question stays unanswerable.
      if (savedExchange) {
        savedExchange = { ...savedExchange, closed: true };
        try { sessionStorage.setItem(DEMO_DRAFT, JSON.stringify(savedExchange)); } catch { /* ignore */ }
      }
    } else {
      const data = await res.json();
      if (reqSeq !== demoRequestSeq) return;
      if (res.ok && typeof data.reply === 'string') {
        text = data.reply;
        live = true;
        serverFinal = Boolean(data.final);
        const nextTurns = [...priorTurns, { answer, reply: text }];
        savedExchange = {
          topic: reqTopic,
          catalogSlug: reqCard.catalogSlug,
          courseLabel: reqCard.courseLabel,
          turns: nextTurns,
          answer: nextTurns[0].answer,
          reply: nextTurns[0].reply,
          ...(nextTurns[1] && { followUpAnswer: nextTurns[1].answer, followUpReply: nextTurns[1].reply }),
          ...(serverFinal && { closed: true }),
        };
        // #355: keep messages in this tab so signup never has to send them back.
        try {
          sessionStorage.setItem(DEMO_DRAFT, JSON.stringify(savedExchange));
          if (!signedIn) demoSignup.textContent = 'Save my progress and continue';
        } catch { /* signup can still open the topic */ }
        recordDemoTurn(data);
      }
    }
  } catch {
    if (reqSeq !== demoRequestSeq) return;
    /* unreachable or not JSON: keep the generic message */
  }
  if (reqSeq !== demoRequestSeq) return;
  if (live) streamText(reply, text, { delayMs: 0, wordMs: 55 });
  else reply.textContent = text;
  // #463, #555, #588, #594: when a live turn fails or hits its cap on any topic,
  // reveal a topic-matched recorded example exchange so visitors never hit a dead end.
  if (!live) {
    const sampleAnswer = document.querySelector('#demo-sample-answer');
    const sampleReply = document.querySelector('#demo-sample-reply');
    if (reqCard.sample && sampleAnswer && sampleReply) {
      sampleAnswer.textContent = reqCard.sample.answer;
      sampleReply.textContent = reqCard.sample.reply;
    }
    demoThread.after(demoSample); // after the explanation, before the signup step
    demoSample.hidden = false;
  } else if (!serverFinal && !demoUsed() && canContinueDemo(savedExchange)) {
    demoAnswer.placeholder = 'Answer the follow-up…';
    demoForm.hidden = false;
  }
  syncDemoLimitControls();
  demoNext.hidden = false;
});

// Minimal, calm scroll-reveal transitions for below-the-fold sections (no flash on visible content,
// completely skipped under prefers-reduced-motion).
if (canAnimate && typeof IntersectionObserver === 'function' && typeof document.querySelectorAll === 'function') {
  const targets = [...(document.querySelectorAll('.how-section, .catalog-section, .steps article') || [])];
  const fold = window.innerHeight || 900;
  const belowFold = targets.filter((el) => typeof el?.getBoundingClientRect === 'function' && el.getBoundingClientRect().top > fold * 0.92);
  if (belowFold.length) {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.08, rootMargin: '0px 0px -32px 0px' });
    for (const el of belowFold) {
      el.classList.add('reveal-item');
      observer.observe(el);
    }
  }
}
