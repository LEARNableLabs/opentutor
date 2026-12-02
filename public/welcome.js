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
  list = document.querySelector('#catalog-list'),
  status = document.querySelector('#catalog-status'),
  more = document.querySelector('#show-more');
let topics = [],
  limit = 24,
  signedIn = false; // a signed-in visitor goes to their lessons, not to signup
const learnLink = (topic) => '/learn.html' + (topic ? `?topic=${encodeURIComponent(topic)}` : '');
function render() {
  const term = search.value.trim().toLowerCase(),
    matches = topics.filter((t) => `${t.topic} ${t.slug}`.toLowerCase().includes(term));
  list.replaceChildren();
  for (const topic of matches.slice(0, limit)) {
    const card = document.createElement('details');
    card.className = 'catalog-card';
    const summary = document.createElement('summary'),
      title = document.createElement('h3'),
      meta = document.createElement('span');
    title.textContent = topic.topic;
    meta.className = 'catalog-meta';
    const count = document.createElement('span');
    count.textContent = `${topic.total} lessons`;
    meta.append(count);
    // #251: how hard it is, and what to know first.
    if (topic.level) {
      const level = document.createElement('span');
      level.textContent = topic.level[0].toUpperCase() + topic.level.slice(1);
      meta.append(level);
    }
    summary.append(title, meta);
    card.append(summary);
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
    link.href = signedIn ? learnLink(topic.slug) : `/login.html?mode=signup&topic=${encodeURIComponent(topic.slug)}`;
    link.textContent = 'Start this topic';
    card.append(lessons, link);
    list.append(card);
  }
  status.textContent = matches.length
    ? `${Math.min(limit, matches.length)} of ${matches.length} topics`
    : 'No matches yet. Try a broader search.';
  more.hidden = limit >= matches.length;
}
search.addEventListener('input', () => {
  limit = 24;
  render();
});
more.addEventListener('click', () => {
  limit += 24;
  render();
});
fetch('/api/catalog')
  .then((r) => {
    if (!r.ok) throw Error();
    return r.json();
  })
  .then((data) => {
    topics = data;
    document.querySelector('#topic-count').textContent = data.length;
    render();
  })
  .catch(() => {
    status.textContent = 'The library could not load. Please refresh to try again.';
  });
fetch('/api/account')
  .then((r) => (r.ok ? r.json() : null))
  .then((data) => {
    if (data?.user) {
      signedIn = true;
      for (const id of ['#account-link', '#hero-signup', '#closing-signup']) {
        const link = document.querySelector(id);
        link.href = learnLink();
        link.textContent = 'Continue learning';
      }
      const demo = document.querySelector('#demo-signup'); // continues the example's topic
      demo.href = `${learnLink('game-theory')}&demo=1`;
      demo.textContent = 'Continue this lesson';
      document.querySelector('#login-link').hidden = true;
      if (topics.length) render();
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
const demoSample = document.querySelector('#demo-sample');
demoSample.hidden = true;
let savedDemo = false;
try { savedDemo = !!sessionStorage.getItem(DEMO_DRAFT); } catch { /* the demo can still run */ }
if (savedDemo) demoSignup.textContent = 'Save my progress and continue';
demoNext.hidden = !(savedDemo || demoUsed());
demoForm.hidden = !demoNext.hidden;
demoForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const answer = demoAnswer.value.trim();
  if (!answer) return;
  demoForm.hidden = true;
  const mine = document.createElement('div');
  mine.className = 'sample-answer';
  mine.textContent = answer;
  demoThread.append(mine);
  const reply = tutorSays('…');
  let text = 'The tutor could not reply just now.',
    live = false;
  try {
    const res = await fetch('/api/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answer }),
    });
    if (res.status === 429) {
      text = 'The live demo is at its limit right now (3 replies per visitor, 300 a day).';
    } else {
      const data = await res.json();
      if (res.ok && typeof data.reply === 'string') {
        text = data.reply;
        live = true;
        // #355: keep both messages in this tab so signup never has to send them back.
        try {
          sessionStorage.setItem(DEMO_DRAFT, JSON.stringify({ answer, reply: text }));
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
  // #463: no live reply, so show the recorded example: the visitor sees how the tutor
  // teaches before being asked to sign up, which stays the secondary step below it.
  if (!live) {
    demoThread.after(demoSample); // after the explanation, before the signup step
    demoSample.hidden = false;
  }
  demoNext.hidden = false;
});
