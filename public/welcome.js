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
      const accountLink = document.querySelector('#account-link');
      if (accountLink) {
        accountLink.href = learnLink();
        accountLink.textContent = 'Continue learning';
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
  // #639, #695: the server sends the visitor's allowance with every answer. Until it has, a count
  // stored without a limit is read against the default 60-round allowance.
  DEMO_LEGACY_LIMIT = 60,
  // The server reads only the last exchanges of a topic's thread, so the page sends no more.
  DEMO_HISTORY_PAIRS = 8,
  DEMO_PILL_COUNT = 14;

const DEMO_CARDS = {
  'game-theory': {
    catalogSlug: 'game-theory',
    courseLabel: 'Game Theory',
    pillLabel: 'Game Theory',
    intro: 'Most arguments end in a stalemate; I prefer starting in one. Tell me how you’d outsmart the neighbour below — I’ll push back.',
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
    pillLabel: 'Bread Chemistry',
    intro: 'Sourdough is just flour, water, and a tiny civilisation of microbes with strong opinions. Take a stab at what changes overnight.',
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
    pillLabel: 'Bayesian Thinking',
    intro: 'Human intuition is famously terrible at rare events — which makes them delicious to argue about. Hazard a guess below.',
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
    pillLabel: 'Acoustics',
    intro: 'Same pitch, completely different instrument — physics is showing off again. Tell me what your ear is secretly measuring.',
    title: 'Acoustics · Timbre & overtones',
    question: 'A violin and a flute play the exact same note (440 Hz). What physical difference lets your ear tell them apart in half a second?',
    chips: ['Different overtones', 'Different volume', 'Different air speed'],
    placeholder: 'What makes them sound different?',
    sample: {
      answer: '“Different overtones”',
      reply: 'Right on the money — both share the 440 Hz fundamental, but their overtone recipes differ. Why do you think a bowed string excites stronger high overtones than a smooth air column?',
    },
  },
  'auction-theory': {
    catalogSlug: 'auction-theory',
    courseLabel: 'Auction Theory',
    pillLabel: 'Auction Theory',
    intro: 'Everyone insists they’d never overpay at an auction, right up until the bidding starts. Let’s see how you survive this one.',
    title: 'Auction theory · The winner’s curse',
    question: 'Twenty people bid in secret on a jar of coins worth an unknown amount. The highest bidder wins — why is winning often bad news?',
    chips: ['Winner guessed highest', 'The jar is rigged', 'Fees eat the profit'],
    placeholder: 'Why might winning sting?',
    sample: {
      answer: '“Winner guessed highest”',
      reply: 'Precisely — winning selects for whoever overestimated the jar the most. Knowing that beforehand, how should you adjust your own bid?',
    },
  },
  'behavioral-economics': {
    catalogSlug: 'behavioral-economics',
    courseLabel: 'Behavioral Economics',
    pillLabel: 'Behavioral Economics',
    intro: 'Economists spent a century assuming humans were tiny spreadsheets; humans disagreed enthusiastically. Take a look at this coin flip.',
    title: 'Behavioral economics · Loss aversion',
    question: 'Most people reject a 50/50 coin flip that wins $120 or loses $100, even though the math favors playing. What’s driving that refusal?',
    chips: ['Losses hurt more than gains', 'People distrust coins', '$20 isn’t worth the risk'],
    placeholder: 'Why turn down a winning bet?',
    sample: {
      answer: '“Losses hurt more than gains”',
      reply: 'Roughly twice as much, in lab after lab. What if I offered you the same bet repeated 100 times in a row — would you play then?',
    },
  },
  'sleep-science': {
    catalogSlug: 'sleep-science',
    courseLabel: 'Sleep Science',
    pillLabel: 'Sleep Science',
    intro: 'We spend a third of our lives unconscious and still treat sleep like an optional hobby. Let’s talk about what your afternoon coffee is hiding.',
    title: 'Sleep science · Why caffeine stops working',
    question: 'Coffee wakes you up, yet drinking it at 4 p.m. can still wreck your sleep at midnight — and when it wears off, you crash harder. What is caffeine actually doing in the brain?',
    chips: ['Blocking sleep signals', 'Creating extra energy', 'Speeding up heart rate'],
    placeholder: 'What is caffeine really doing?',
    sample: {
      answer: '“Blocking sleep signals”',
      reply: 'Exactly — it parks in adenosine’s receptors like a squatter while sleep pressure keeps piling up outside. So why does the crash feel steeper when it finally leaves?',
    },
  },
  'fermi-paradox': {
    catalogSlug: 'fermi-paradox',
    courseLabel: 'Fermi Paradox',
    pillLabel: 'Fermi Paradox',
    intro: 'Billions of stars, billions of years, and not even a cosmic spam email. Pick your favorite theory for the silence below.',
    title: 'Fermi paradox · The Great Silence',
    question: 'Our galaxy has hundreds of billions of stars, many billions of years older than our Sun. Why haven’t we heard from anyone yet?',
    chips: ['Intelligent life is rare', 'Space is simply too vast', 'They’re staying quiet'],
    placeholder: 'Where is everybody?',
    sample: {
      answer: '“Intelligent life is rare”',
      reply: 'That’s the Great Filter idea — some step between chemistry and starships is brutally unlikely. Would you rather that filter lie behind us or ahead of us?',
    },
  },
  'cognitive-psychology': {
    catalogSlug: 'cognitive-psychology',
    courseLabel: 'Cognitive Psychology',
    pillLabel: 'Cognitive Psychology',
    intro: 'Your brain is a wonderful storyteller, especially when convincing you that you’ve already learned something. Let’s catch it in the act.',
    title: 'Cognitive psychology · Why re-reading fools you',
    question: 'You highlight a chapter twice and it feels effortless, yet a week later your mind goes blank. Why does familiarity feel so much like mastery?',
    chips: ['Recognition feels like recall', 'Highlighting distracts you', 'Memory fades in a week'],
    placeholder: 'Why does re-reading feel so convincing?',
    sample: {
      answer: '“Recognition feels like recall”',
      reply: 'Spot on — smooth reading cues fluency, not retrieval strength. What tiny change to your study routine would force real retrieval instead?',
    },
  },
  'goodharts-law': {
    catalogSlug: 'goodharts-law',
    courseLabel: 'Goodhart’s Law',
    pillLabel: 'Goodhart’s Law',
    intro: 'Pick a tidy metric, attach a bonus to it, and watch human ingenuity immediately bend it into a pretzel. Predict what breaks below.',
    title: 'Goodhart’s law · When metrics backfire',
    question: 'A call center starts rewarding agents purely for ending calls in under two minutes. What happens to customer satisfaction the very next week?',
    chips: ['Agents hang up early', 'Problems get solved faster', 'Callers stop calling'],
    placeholder: 'What happens next week?',
    sample: {
      answer: '“Agents hang up early”',
      reply: 'Or transfer tough callers so the clock resets — once a measure becomes a target, it stops being a good measure. How would you pair metrics so gaming gets harder?',
    },
  },
  'history-of-cryptography': {
    catalogSlug: 'history-of-cryptography',
    courseLabel: 'History of Cryptography',
    pillLabel: 'Cryptography',
    intro: 'Keeping a secret when the postman reads every postcard sounds impossible — yet your browser does it before breakfast. How would you pull it off?',
    title: 'Cryptography · Secrets in plain sight',
    question: 'You want to send a locked box to someone across the ocean, without ever mailing them a key. How can two strangers share a secret over an open channel?',
    chips: ['Use two padlocks in turns', 'Hide the key in code', 'It’s impossible without meeting'],
    placeholder: 'How do you pass a secret without sharing a key?',
    sample: {
      answer: '“Use two padlocks in turns”',
      reply: 'Lovely intuition — you lock it, they add their lock, you remove yours, and they unlock theirs. What makes that trick hard if someone intercepts the box mid-voyage?',
    },
  },
  'cheese-science': {
    catalogSlug: 'cheese-science',
    courseLabel: 'Cheese Science',
    pillLabel: 'Cheese Science',
    intro: 'Cheese is milk’s boldest career pivot — mostly water one hour, sliceable dinner-party centerpiece the next. What triggers the turn?',
    title: 'Cheese science · From milk to cheddar',
    question: 'Milk is mostly water, yet cheese is sliceable, nutty, and keeps for months. What single structural shift turns liquid milk into curds?',
    chips: ['Proteins link into a net', 'Fat freezes solid', 'Water simply evaporates'],
    placeholder: 'What turns liquid milk solid?',
    sample: {
      answer: '“Proteins link into a net”',
      reply: 'Yes — casein micelles lose their repulsive charge and knit into a gel that traps fat while expelling whey. What two kitchen tools trigger that collapse?',
    },
  },
  'information-theory': {
    catalogSlug: 'information-theory',
    courseLabel: 'Information Theory',
    pillLabel: 'Information Theory',
    intro: 'Claude Shannon turned "how surprised should I be?" into an exact unit of physics. Try your hand at his favorite parlor game below.',
    title: 'Information theory · What a bit really measures',
    question: 'You’re guessing a secret number from 1 to 1,000 using only yes/no questions. Roughly how many questions do you need in the worst case?',
    chips: ['About 10 questions', 'About 50 questions', 'About 500 questions'],
    placeholder: 'How many yes/no questions?',
    sample: {
      answer: '“About 10 questions”',
      reply: 'Ten is right — each answer halves the remaining possibilities, and 2¹⁰ is 1,024. Why does asking "Is it 7?" waste almost an entire bit of information?',
    },
  },
  'evolutionary-biology': {
    catalogSlug: 'evolutionary-biology',
    courseLabel: 'Evolutionary Biology',
    pillLabel: 'Evolutionary Biology',
    intro: 'Evolution is supposed to be ruthless, yet it greenlit a six-foot iridescent billboard on a bird that can barely fly. Defend the peacock below.',
    title: 'Evolutionary biology · Why peacocks keep giant tails',
    question: 'A peacock’s tail makes it heavier, louder, and easier for predators to catch. How could natural selection possibly keep it around?',
    chips: ['Signals health to mates', 'Scares off predators', 'Helps them glide'],
    placeholder: 'Why didn’t evolution delete that tail?',
    sample: {
      answer: '“Signals health to mates”',
      reply: 'Right — only a thriving bird can afford such an absurd handicap, which makes the signal hard to fake. What happens if a cheap fake version of the signal evolves?',
    },
  },
  'science-of-coffee': {
    catalogSlug: 'science-of-coffee',
    courseLabel: 'Science of Coffee',
    pillLabel: 'Science of Coffee',
    intro: 'A great espresso walks a razor’s edge between battery acid and burnt toast — all in twenty-five seconds. Diagnose the two shots below.',
    title: 'Science of coffee · Sour vs. bitter espresso',
    question: 'Two shots use the exact same beans, but one tastes sharply sour and the other harshly bitter. What changed during the 25 seconds water passed through the grounds?',
    chips: ['Grind size & extraction', 'Water mineral type', 'Cup temperature'],
    placeholder: 'What flipped sour into bitter?',
    sample: {
      answer: '“Grind size & extraction”',
      reply: 'Exactly — fruit acids dissolve early and bitter compounds dissolve late, so flow speed decides where you stop. If your shot tastes sour, would you grind finer or coarser?',
    },
  },
  'optical-illusions': {
    catalogSlug: 'optical-illusions',
    courseLabel: 'Optical Illusions',
    pillLabel: 'Optical Illusions',
    intro: 'Your eyes don’t take photographs; your brain edits the lighting in real time and forgets to tell you. Let’s catch an illusion red-handed.',
    title: 'Optical illusions · The brain’s shortcuts',
    question: 'Two squares on a checkerboard are the exact same shade of gray, yet one looks white and the other charcoal. Why does your visual system insist on lying to you?',
    chips: ['It corrects for shadows', 'Your rods get tired', 'Edges blur together'],
    placeholder: 'Why does identical gray look different?',
    sample: {
      answer: '“It corrects for shadows”',
      reply: 'Your brain assumes an object in shadow must be lighter than the raw light bouncing off it. Why is that "lie" actually useful when you walk outdoors?',
    },
  },
  'history-of-timekeeping': {
    catalogSlug: 'history-of-timekeeping',
    courseLabel: 'History of Timekeeping',
    pillLabel: 'Timekeeping',
    intro: 'For centuries, the hardest problem in ocean navigation wasn’t a telescope or a compass — it was keeping a clock from getting seasick.',
    title: 'Timekeeping · Solving longitude at sea',
    question: 'Sailors could always find their latitude from the stars, yet getting lost east-to-west sank entire fleets. Why did knowing the exact time solve navigation?',
    chips: ['Earth turns 15° per hour', 'Tides follow a strict clock', 'Stars vanish at midnight'],
    placeholder: 'How does a clock tell you where you are?',
    sample: {
      answer: '“Earth turns 15° per hour”',
      reply: 'Exactly — compare local noon to home port’s clock and every hour of difference is 15 degrees of longitude. Why did pendulum clocks fail miserably on wooden ships?',
    },
  },
  linguistics: {
    catalogSlug: 'linguistics',
    courseLabel: 'Linguistics',
    pillLabel: 'Linguistics',
    intro: 'Nobody ever voted to turn Latin into French, yet somehow here we are arguing over silent letters. What quietly nudges words apart?',
    title: 'Linguistics · Why languages drift apart',
    question: 'Latin split into French, Spanish, Italian, and Romanian without anyone holding a committee meeting. What quietly pushes a spoken language to change every generation?',
    chips: ['Shortcuts & isolation', 'Grammar textbooks', 'Weather and climate'],
    placeholder: 'What makes a language drift?',
    sample: {
      answer: '“Shortcuts & isolation”',
      reply: 'Mouths take tiny efficiency shortcuts, kids treat them as the new rule, and separate towns drift in different directions. What slows that drift down today?',
    },
  },
  thermodynamics: {
    catalogSlug: 'thermodynamics',
    courseLabel: 'Thermodynamics',
    pillLabel: 'Thermodynamics',
    intro: 'Physics laws work forward and backward on paper — except when your coffee goes cold. Let’s figure out who enforces the one-way sign.',
    title: 'Thermodynamics · Why coffee never un-cools',
    question: 'A hot mug cools to room temperature, yet a lukewarm mug never spontaneously heats back up while chilling the room. Energy is conserved either way — so what forbids the reverse?',
    chips: ['Far more spread-out states', 'Heat only flows downward', 'Air destroys heat energy'],
    placeholder: 'Why is cooling a one-way street?',
    sample: {
      answer: '“Far more spread-out states”',
      reply: 'It’s pure statistics — there are astronomically more ways for energy to spread across the room than pile back into your mug. Could it happen in principle if you waited long enough?',
    },
  },
  'urban-planning': {
    catalogSlug: 'urban-planning',
    courseLabel: 'Urban Planning',
    pillLabel: 'Urban Planning',
    intro: 'Adding highway lanes to cure traffic is a bit like loosening your belt to cure appetite. Tell me where the extra cars came from.',
    title: 'Urban planning · Why wider highways still jam',
    question: 'A city widens a congested highway from four lanes to eight, and three years later rush hour is just as slow. Where did all the extra cars come from?',
    chips: ['New trips & shifted routes', 'Population doubled fast', 'Poorly timed stoplights'],
    placeholder: 'Where did the extra traffic come from?',
    sample: {
      answer: '“New trips & shifted routes”',
      reply: 'That’s induced demand — cheaper, faster driving pulls people off trains, side streets, and off-peak hours until congestion refills the road. What actually reduces peak congestion?',
    },
  },
  'color-theory': {
    catalogSlug: 'color-theory',
    courseLabel: 'Color Theory',
    pillLabel: 'Color Theory',
    intro: 'Your phone screen and your kindergarten paintbox tell completely opposite stories about mixing colors — and both are right. Why?',
    title: 'Color theory · Why screens and paint disagree',
    question: 'Mix red, green, and blue light on a screen and you get white; mix paints on paper and you get muddy brown. Why do light and pigment obey opposite rules?',
    chips: ['Light adds, paint absorbs', 'Screens are brighter', 'Paint contains water'],
    placeholder: 'Why do light and paint mix differently?',
    sample: {
      answer: '“Light adds, paint absorbs”',
      reply: 'Exactly — screens add wavelengths directly to your eye, while each pigment swallows more of the spectrum before light bounces back. So why do printers use cyan, magenta, and yellow?',
    },
  },
  'mathematics-of-voting': {
    catalogSlug: 'mathematics-of-voting',
    courseLabel: 'Mathematics of Voting',
    pillLabel: 'Voting Math',
    intro: 'Democracy seems simple until three candidates walk into a ballot box and the math starts misbehaving. Have a crack at this spoiler puzzle.',
    title: 'Voting theory · When the third candidate flips the race',
    question: 'A third-place candidate with no chance of winning enters an election — and causes the front-runner to lose. How can a loser change who wins?',
    chips: ['Splits similar voters', 'Changes turnout rules', 'Forces a tie-breaker'],
    placeholder: 'How does a third-place candidate flip the winner?',
    sample: {
      answer: '“Splits similar voters”',
      reply: 'Right — in plurality voting, a similar newcomer siphons votes from the front-runner while leaving their rival untouched. How would ranking your choices change that?',
    },
  },
  typography: {
    catalogSlug: 'typography',
    courseLabel: 'Typography',
    pillLabel: 'Typography',
    intro: 'Type designers spend their lives quietly cheating geometry so your eyes don’t complain. Spot the optical trick hiding in plain sight.',
    title: 'Typography · Why letters cheat geometry',
    question: 'Look closely at a capital “O” next to an “H” in a good font: the “O” actually dips slightly below the baseline. Why would a mathematically aligned “O” look wrong?',
    chips: ['Curves touch at one point', 'Circles are naturally smaller', 'Ink spreads on curves'],
    placeholder: 'Why does a true-height “O” look too short?',
    sample: {
      answer: '“Curves touch at one point”',
      reply: 'Spot on — a flat bar sits across the whole line while a curve only kisses it, so designers add overshoot to make them feel equal. Where else in a letter would you expect that trick?',
    },
  },
  'viking-navigation': {
    catalogSlug: 'viking-navigation',
    courseLabel: 'Viking Navigation',
    pillLabel: 'Viking Navigation',
    intro: 'Crossing the North Atlantic under solid gray clouds with no compass sounds reckless — unless you brought a clever piece of crystal.',
    title: 'Viking navigation · Finding the sun through clouds',
    question: 'Norse sailors crossed the overcast North Atlantic without magnetic compasses. How could you find the sun’s direction when the sky is completely grey?',
    chips: ['Polarized skylight crystals', 'Following cold currents', 'Listening for waves'],
    placeholder: 'How do you spot a hidden sun?',
    sample: {
      answer: '“Polarized skylight crystals”',
      reply: 'Iceland spar splits polarized skylight into two beams that match brightness when rotated toward the sun’s arc. How would you turn that sun bearing into east or west?',
    },
  },
};

const canAnimate = Boolean(window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches);
let activeStreams = [];
function finishStreamsNow() {
  for (const stop of activeStreams) stop();
  activeStreams = [];
}
function streamText(el, fullText, { delayMs = 0, wordMs = 60, onUpdate } = {}) {
  if (!el) return;
  if (!canAnimate) {
    el.textContent = fullText;
    onUpdate?.();
    return;
  }
  const words = fullText.split(' ');
  el.textContent = '';
  let idx = 0;
  let timer;
  const finish = () => {
    clearTimeout(timer);
    el.textContent = fullText;
    onUpdate?.();
  };
  activeStreams.push(finish);
  const step = () => {
    idx++;
    const word = words[idx - 1] || '';
    el.textContent = words.slice(0, idx).join(' ');
    onUpdate?.();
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
  demoChips = document.querySelector('#demo-chips'),
  demoStage = document.querySelector('#demo-stage'),
  demoPlaceholder = document.querySelector('#demo-placeholder'),
  demoFocusBackdrop = document.querySelector('#demo-focus-backdrop'),
  demoFocusClose = document.querySelector('#demo-focus-close'),
  demoChatBody = document.querySelector('#demo-chat-body'),
  demoQuestion = document.querySelector('#demo-question');

let demoFocusOpen = false;
let backdropPointerDown = false;
let suppressFocusOpen = false;
let demoStickToBottom = true;
let focusReturnTarget = null;
let focusReturnTopic = null;
let inertSnapshot = [];

function isNearBottom(el) {
  if (!el || typeof el.scrollHeight !== 'number' || typeof el.clientHeight !== 'number') return true;
  return el.scrollHeight - (el.scrollTop || 0) - el.clientHeight <= 48;
}

function scrollDemoToBottom() {
  if (!demoChatBody) return;
  if (typeof demoChatBody.scrollHeight === 'number') {
    demoChatBody.scrollTop = demoChatBody.scrollHeight;
  }
}

demoChatBody?.addEventListener('scroll', () => {
  if (demoFocusOpen) demoStickToBottom = isNearBottom(demoChatBody);
});

function setBackgroundInert(inert) {
  if (inert) {
    if (inertSnapshot.length) return;
    const regions = [
      document.querySelector?.('.site-header'),
      ...(document.querySelectorAll?.('main > :not(.hero), .hero > :not(#demo-stage):not(#demo-focus-backdrop):not(#demo-placeholder), footer') ?? []),
    ].filter(Boolean);
    inertSnapshot = regions.map((el) => {
      const prev = Boolean(el.inert);
      el.inert = true;
      return [el, prev];
    });
  } else {
    for (const [el, prev] of inertSnapshot) el.inert = prev;
    inertSnapshot = [];
  }
}

function focusableInDemoStage() {
  const candidates = demoStage?.querySelectorAll?.('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [];
  return [...candidates].filter((el) => !el.hidden && !el.closest?.('[hidden]'));
}

function openDemoFocus({ focusInput = false, trigger = null } = {}) {
  if (!demoStage) return;
  if (!demoFocusOpen) {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const entry = trigger || (active && active !== document.body ? active : null);
    focusReturnTarget = entry;
    focusReturnTopic = entry?.dataset?.demoTopic || null;
    if (demoPlaceholder && typeof demoStage.offsetHeight === 'number' && demoStage.offsetHeight > 0) {
      demoPlaceholder.style.height = `${demoStage.offsetHeight}px`;
    }
    demoFocusOpen = true;
    demoStickToBottom = true;
    demoStage.classList?.add('is-focused');
    demoStage.setAttribute?.('role', 'dialog');
    demoStage.setAttribute?.('aria-modal', 'true');
    demoStage.setAttribute?.('aria-label', 'OpenTutor conversation');
    demoFocusBackdrop?.classList?.add('is-open');
    document.body?.classList?.add('demo-focus-open');
    if (demoFocusClose) demoFocusClose.hidden = false;
    setBackgroundInert(true);
  }
  if (demoStickToBottom) scrollDemoToBottom();
  if (focusInput && !demoForm.hidden) {
    demoAnswer.focus?.();
  } else if (typeof document !== 'undefined' && typeof demoStage.contains === 'function' && !demoStage.contains(document.activeElement)) {
    const fallback = (demoFocusClose && !demoFocusClose.hidden ? demoFocusClose : null) || focusableInDemoStage()[0];
    fallback?.focus?.();
  }
}

function restoreDemoEntryFocus() {
  let target = focusReturnTarget;
  if (focusReturnTopic && (!target || target.isConnected === false)) {
    target = demoTopicPills?.querySelector?.(`.topic-pill[data-demo-topic="${focusReturnTopic}"]`) ?? null;
  }
  const usable = (el) => Boolean(el && el.isConnected !== false && !el.disabled && !el.hidden && !el.closest?.('[hidden]'));
  const destination = usable(target) ? target
    : usable(demoAnswer) ? demoAnswer
      : usable(demoReset) ? demoReset
        : focusableInDemoStage().find((el) => el !== demoFocusClose) ?? null;
  focusReturnTarget = null;
  focusReturnTopic = null;
  if (!destination?.focus) return;
  suppressFocusOpen = true;
  try {
    destination.focus();
  } finally {
    suppressFocusOpen = false;
  }
}

function closeDemoFocus({ restoreFocus = true } = {}) {
  if (!demoFocusOpen || !demoStage) return;
  demoFocusOpen = false;
  demoStage.classList?.remove('is-focused');
  demoStage.removeAttribute?.('role');
  demoStage.removeAttribute?.('aria-modal');
  demoStage.removeAttribute?.('aria-label');
  demoFocusBackdrop?.classList?.remove('is-open');
  document.body?.classList?.remove('demo-focus-open');
  if (demoFocusClose) demoFocusClose.hidden = true;
  if (demoPlaceholder?.style) demoPlaceholder.style.height = '';
  setBackgroundInert(false);
  if (restoreFocus) {
    restoreDemoEntryFocus();
  } else {
    focusReturnTarget = null;
    focusReturnTopic = null;
    if (typeof document !== 'undefined' && document.activeElement === demoAnswer) demoAnswer.blur?.();
  }
}

demoFocusClose?.addEventListener('click', () => closeDemoFocus({ restoreFocus: true }));
demoFocusBackdrop?.addEventListener('pointerdown', (event) => {
  backdropPointerDown = event.target === demoFocusBackdrop;
});
demoFocusBackdrop?.addEventListener('click', (event) => {
  if (backdropPointerDown && event.target === demoFocusBackdrop) closeDemoFocus({ restoreFocus: false });
  backdropPointerDown = false;
});
document.addEventListener?.('keydown', (event) => {
  if (!demoFocusOpen) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeDemoFocus({ restoreFocus: true });
    return;
  }
  if (event.key === 'Tab') {
    const focusables = focusableInDemoStage();
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !demoStage.contains?.(active)) {
        event.preventDefault();
        last.focus?.();
      }
    } else if (active === last || !demoStage.contains?.(active)) {
      event.preventDefault();
      first.focus?.();
    }
  }
});

const openFromConversationClick = (event) => {
  if (demoFocusOpen) return;
  if (event?.target?.closest?.('a, button, input')) return;
  if (typeof window?.getSelection === 'function' && window.getSelection()?.toString()) return;
  openDemoFocus({ focusInput: !demoForm.hidden });
};
demoQuestion?.addEventListener('click', openFromConversationClick);
demoThread?.addEventListener('click', openFromConversationClick);

const canContinueDemo = (exchange) => {
  const turns = exchangeTurns(exchange);
  // #632, #695: stay open across multi-round chats (even after declarative replies)
  // until the server marks the exchange closed (final reply or rate cap).
  return turns.length > 0 && !exchange.closed;
};
demoSample.hidden = true;

let savedExchange = readSavedExchange();
const demoTopicKeys = Object.keys(DEMO_CARDS);
function pickRandomDemoTopics(activeSlug, count = DEMO_PILL_COUNT) {
  const rest = demoTopicKeys.filter((k) => k !== activeSlug);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [activeSlug, ...rest.slice(0, Math.max(0, count - 1))];
}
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
let visibleDemoTopics = pickRandomDemoTopics(activeDemoTopic);

function renderDemoTopicPills() {
  if (!demoTopicPills?.replaceChildren) return;
  if (!visibleDemoTopics.includes(activeDemoTopic)) {
    visibleDemoTopics = [activeDemoTopic, ...visibleDemoTopics.slice(0, DEMO_PILL_COUNT - 1)];
  }
  const exhausted = demoUsed();
  const buttons = visibleDemoTopics.map((slug) => {
    const card = DEMO_CARDS[slug];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `topic-pill${slug === activeDemoTopic ? ' active' : ''}`;
    btn.dataset.demoTopic = slug;
    btn.textContent = card?.pillLabel || card?.courseLabel || slug;
    btn.disabled = exhausted;
    btn.addEventListener('click', () => {
      if (demoUsed()) return;
      if (slug !== activeDemoTopic) switchDemoTopic(slug);
      openDemoFocus({ focusInput: !demoForm.hidden, trigger: btn });
    });
    return btn;
  });
  const shuffleBtn = document.createElement('button');
  shuffleBtn.type = 'button';
  shuffleBtn.className = 'topic-pill topic-pill-shuffle';
  shuffleBtn.textContent = '↻ More topics';
  shuffleBtn.disabled = exhausted;
  shuffleBtn.addEventListener('click', () => {
    if (demoUsed()) return;
    visibleDemoTopics = pickRandomDemoTopics(activeDemoTopic);
    renderDemoTopicPills();
  });
  demoTopicPills.replaceChildren(...buttons, shuffleBtn);
}

function renderDemoChips(chips) {
  if (!demoChips?.replaceChildren) return;
  const buttons = (chips || []).map((text) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'reply-chip';
    btn.textContent = text;
    btn.addEventListener('click', () => {
      finishStreamsNow();
      openDemoFocus({ trigger: btn });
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
  if (demoIntroText && card.intro) demoIntroText.textContent = card.intro;
  finishStreamsNow();
  if (animate && canAnimate) {
    streamText(demoQuestionText, card.question, { delayMs: 120, wordMs: 55 });
  } else {
    if (demoQuestionText) demoQuestionText.textContent = card.question;
  }
  demoAnswer.placeholder = card.placeholder;
  renderDemoChips(card.chips);
  renderDemoTopicPills();
  if (!demoUsed() || savedExchange || slug !== 'game-theory') {
    demoSignup.href = signedIn
      ? `${learnLink(card.catalogSlug)}&demo=1`
      : `/login.html?mode=signup&topic=${encodeURIComponent(card.catalogSlug)}&demo=1`;
  }
}

demoAnswer?.addEventListener('focus', () => {
  finishStreamsNow();
  if (!suppressFocusOpen) openDemoFocus({ trigger: demoAnswer });
});
demoAnswer?.addEventListener('click', () => {
  finishStreamsNow();
  openDemoFocus({ trigger: demoAnswer });
});
demoAnswer?.addEventListener('input', () => {
  finishStreamsNow();
  openDemoFocus({ trigger: demoAnswer });
});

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
if (awaitingFollowUp) demoAnswer.placeholder = 'Keep going — reply or ask a question…';
if (demoChips) demoChips.hidden = Boolean(savedExchange || demoUsed());

function syncDemoLimitControls() {
  const exhausted = demoUsed();
  if (demoReset) demoReset.hidden = exhausted;
  for (const pill of demoTopicPills?.querySelectorAll?.('.topic-pill') ?? demoTopicPills?.children ?? []) {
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

demoReset?.addEventListener('click', () => {
  if (demoUsed()) return;
  switchDemoTopic(pickRandomDemoTopic(activeDemoTopic));
});

demoForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  finishStreamsNow();
  const answer = demoAnswer.value.trim();
  if (!answer) return;
  demoStickToBottom = true;
  openDemoFocus();
  const reqSeq = ++demoRequestSeq;
  const reqTopic = activeDemoTopic;
  const reqCard = DEMO_CARDS[reqTopic] || DEMO_CARDS['game-theory'];
  const priorTurns = exchangeTurns(savedExchange);
  const isFollowUp = priorTurns.length > 0;
  if (demoChips) demoChips.hidden = true;
  appendGuestAnswer(answer);
  demoAnswer.value = '';
  const reply = tutorSays('Waiting for Tutor’s reply…');
  if (demoStickToBottom) scrollDemoToBottom();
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
  const followStream = () => {
    if (demoFocusOpen && demoStickToBottom) scrollDemoToBottom();
  };
  if (live) streamText(reply, text, { delayMs: 0, wordMs: 55, onUpdate: followStream });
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
    demoAnswer.placeholder = 'Keep going — reply or ask a question…';
    demoForm.hidden = false;
  }
  syncDemoLimitControls();
  demoNext.hidden = false;
  followStream();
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
