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
  category = document.querySelector('#catalog-category'),
  surprise = document.querySelector('#catalog-surprise'),
  categoryDescription = document.querySelector('#catalog-category-description'),
  recommendations = document.querySelector('#catalog-recommendations'),
  first = document.querySelector('#catalog-first'),
  list = document.querySelector('#catalog-list'),
  status = document.querySelector('#catalog-status'),
  more = document.querySelector('#show-more');
const catalogPageSize = 24;
let topics = [],
  limit = catalogPageSize,
  loaded = false,
  signedIn = false; // a signed-in visitor goes to their lessons, not to signup
const learnLink = (topic) => '/learn.html' + (topic ? `?topic=${encodeURIComponent(topic)}` : '');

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
  const matches = courseBrowser.matches(topics, search.value, category.value);
  const featured = !search.value.trim() && !category.value ? courseBrowser.firstCourses(matches) : [];
  const browse = matches.filter((topic) => !featured.includes(topic));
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
category.addEventListener('change', filterCatalog);
surprise?.addEventListener('click', () => {
  if (!loaded) return;
  search.value = '';
  category.value = '';
  limit = catalogPageSize;
  for (let i = topics.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [topics[i], topics[j]] = [topics[j], topics[i]];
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
      if (demoUsed() && !savedExchange) {
        demo.href = learnLink('game-theory');
        demo.textContent = 'Start Game Theory';
      } else {
        demo.href = `${learnLink('game-theory')}&demo=1`;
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
  DEMO_DRAFT = 'opentutor-demo-exchange',
  DEMO_USED = 'opentutor-demo-used';
function demoUsed() {
  try {
    return !!localStorage.getItem(DEMO_USED);
  } catch {
    return false;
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
function readSavedExchange() {
  try {
    const raw = sessionStorage.getItem(DEMO_DRAFT);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.answer === 'string' && parsed.answer && typeof parsed?.reply === 'string' && parsed.reply) {
      return parsed;
    }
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
const canFollowUp = (exchange) => Boolean(exchange?.reply?.includes('?') && !exchange.followUpReply);
demoSample.hidden = true;
// #554, #555: restore a saved tab exchange on refresh, allowing one follow-up if unanswered.
let savedExchange = readSavedExchange();
if (savedExchange) {
  appendGuestAnswer(savedExchange.answer);
  tutorSays(savedExchange.reply);
  if (typeof savedExchange.followUpAnswer === 'string' && savedExchange.followUpAnswer && typeof savedExchange.followUpReply === 'string' && savedExchange.followUpReply) {
    appendGuestAnswer(savedExchange.followUpAnswer);
    tutorSays(savedExchange.followUpReply);
  }
  demoSignup.textContent = 'Save my progress and continue';
} else if (demoUsed()) {
  demoSignup.href = '/login.html?mode=signup&topic=game-theory';
  demoSignup.textContent = 'Start Game Theory';
}
const awaitingFollowUp = canFollowUp(savedExchange);
demoNext.hidden = !(savedExchange || demoUsed());
demoForm.hidden = awaitingFollowUp ? false : !demoNext.hidden;
if (awaitingFollowUp) demoAnswer.placeholder = 'Answer the follow-up…';
if (demoChips) {
  demoChips.hidden = Boolean(savedExchange || demoUsed());
  for (const chip of demoChips.querySelectorAll?.('.reply-chip') ?? []) {
    chip.addEventListener('click', () => {
      demoAnswer.value = chip.textContent.trim();
      if (typeof demoForm.requestSubmit === 'function') demoForm.requestSubmit();
      else demoForm.dispatchEvent?.(new Event('submit', { cancelable: true }));
    });
  }
}
demoForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const answer = demoAnswer.value.trim();
  if (!answer) return;
  const isFollowUp = canFollowUp(savedExchange);
  if (demoChips) demoChips.hidden = true;
  appendGuestAnswer(answer);
  demoAnswer.value = '';
  const reply = tutorSays('Waiting for Tutor’s reply…');
  // #469: focus the live reply while the request runs.
  reply.tabIndex = -1;
  reply.focus();
  demoForm.hidden = true;
  let text = isFollowUp ? 'Tutor could not reply to your follow-up just now.' : 'Tutor could not reply just now.',
    live = false;
  try {
    const payload = isFollowUp
      ? {
          answer,
          history: [
            { role: 'user', content: savedExchange.answer },
            { role: 'assistant', content: savedExchange.reply },
          ],
        }
      : { answer };
    const res = await fetch('/api/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.status === 429) {
      text = 'The live demo is at its limit right now (3 replies per visitor, 300 a day).';
    } else {
      const data = await res.json();
      if (res.ok && typeof data.reply === 'string') {
        text = data.reply;
        live = true;
        savedExchange = isFollowUp
          ? { ...savedExchange, followUpAnswer: answer, followUpReply: text }
          : { answer, reply: text };
        // #355: keep messages in this tab so signup never has to send them back.
        try {
          sessionStorage.setItem(DEMO_DRAFT, JSON.stringify(savedExchange));
          if (!signedIn) demoSignup.textContent = 'Save my progress and continue';
        } catch { /* signup can still open Game Theory */ }
        try {
          localStorage.setItem(DEMO_USED, '1');
        } catch {
          /* storage refused: the server's per-address cap still applies */
        }
      }
    }
  } catch {
    /* unreachable or not JSON: keep the generic message */
  }
  reply.textContent = text;
  // #463, #555: when a live turn fails or hits its cap, keep the recorded example available.
  if (!live) {
    demoThread.after(demoSample); // after the explanation, before the signup step
    demoSample.hidden = false;
  } else if (!isFollowUp && canFollowUp(savedExchange)) {
    // #555: let the guest answer the tutor's first follow-up question before signup is the only path.
    demoAnswer.placeholder = 'Answer the follow-up…';
    demoForm.hidden = false;
  }
  demoNext.hidden = false;
});
