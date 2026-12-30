import { $, formatSlug, escapeHTML, counted, plural, submitsOnEnter } from './state.js';
import { courseBrowser } from '../course-browser.js';

export function initCourses(ctx) {
// ── Topics view ─────────────────────────────────────────────

const TOPICS_PAGE_SIZE = 50;
let topicLimit = TOPICS_PAGE_SIZE;
let selectedLevel = '';
let shuffledTopics = null;
$('#btn-add').addEventListener('click', addTopic);
for (const selector of ['#new-topic', '#new-goal', '#new-skip']) {
  $(selector)?.addEventListener('keydown', (e) => {
    if (submitsOnEnter(e)) {
      e.preventDefault();
      addTopic();
    }
  });
}
$('#search-topics').addEventListener('input', () => { shuffledTopics = null; resetTopicFilter(); });
$('#topic-category').addEventListener('change', () => { shuffledTopics = null; resetTopicFilter(); });
$('#btn-surprise-course')?.addEventListener('click', () => {
  $('#search-topics').value = '';
  $('#topic-category').value = '';
  selectedLevel = '';
  updateLevelPills();
  const pool = [...ctx.allTopics];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  shuffledTopics = pool;
  topicLimit = TOPICS_PAGE_SIZE;
  filterTopics();
  $('#topic-list')?.querySelector?.('.topic-card')?.focus?.();
});
$('#topic-level-filter')?.addEventListener('click', (event) => {
  const pill = event.target?.closest?.('.level-pill');
  if (!pill) return;
  selectedLevel = pill.dataset.level || '';
  shuffledTopics = null;
  updateLevelPills();
  resetTopicFilter();
});
function updateLevelPills() {
  const container = $('#topic-level-filter');
  if (!container?.querySelectorAll) return;
  for (const pill of container.querySelectorAll('.level-pill')) {
    pill.setAttribute('aria-pressed', String((pill.dataset.level || '') === selectedLevel));
  }
}
$('#topic-show-more').addEventListener('click', () => {
  topicLimit += TOPICS_PAGE_SIZE;
  filterTopics();
});

async function loadTopics() {
  const res = await fetch('/api/topics');
  if (!res.ok) throw new Error('Could not load topics.');
  ctx.allTopics = await res.json();
  courseBrowser.populateCategories($('#topic-category'), ctx.allTopics);
  ctx.takeProgress();
  filterTopics();
}

function resetTopicFilter() {
  topicLimit = TOPICS_PAGE_SIZE;
  filterTopics();
}

function filterTopics() {
  const query = $('#search-topics').value;
  const category = $('#topic-category').value;
  $('#topic-category-description').textContent = courseBrowser.categoryDescription(ctx.allTopics, category);
  const source = shuffledTopics || ctx.allTopics;
  let matched = courseBrowser.matches(source, query, category);
  if (selectedLevel) {
    matched = matched.filter((t) => String(t.level || '').toLowerCase() === selectedLevel);
  }
  const browsing = !query.trim() && !category && !selectedLevel && !shuffledTopics;
  renderTopics(matched, browsing);
  if (shuffledTopics && matched.length) {
    $('#topic-results-status').textContent = 'Shuffled for curiosity — pick a rabbit hole.';
  }
}

function renderTopics(topics, browsing) {
  const list = $('#topic-list');
  const focused = document.activeElement?.closest?.('.topic-card')?.dataset.slug; // a redraw keeps a keyboard student's place
  const progress = topics.filter((t) => t.completed > 0);
  const available = topics.filter((t) => t.completed === 0);
  const featured = browsing ? courseBrowser.firstCourses(available) : [];
  const rest = available.filter((t) => !featured.includes(t));

  let html = '';

  if (progress.length) {
    html += `<h3 class="topic-group">In progress (${progress.length})</h3>`;
    html += progress.map(topicCard).join('');
  }

  if (featured.length) {
    html += '<h3 class="topic-group">Good first courses</h3>';
    html += featured.map(topicCard).join('');
  }

  if (rest.length) html += `<h3 class="topic-group">Not started (${rest.length})</h3>`;
  html += rest.slice(0, topicLimit).map(topicCard).join('');

  $('#topic-show-more').hidden = topicLimit >= rest.length;
  $('#topic-results-status').textContent = topics.length
    ? browsing ? '' : plural(topics.length, 'course')
    : courseBrowser.noMatches;
  list.innerHTML = html;

  list.querySelectorAll('.topic-card').forEach((card) => {
    card.addEventListener('click', () => selectTopic(card.dataset.slug));
    if (focused && card.dataset.slug === focused) card.focus();
  });
}

const LEAN = { over: ', too sure', under: ', not sure enough' };

// Two short lines: one long one ran over the course name on a phone.
function calibrationLines(c) {
  if (!Number.isInteger(c?.match) || !counted(c.count)) return '';
  return `<span class="topic-calibration">${c.match}% confidence match</span><span class="topic-calibration">${plural(c.count, 'rating')}${LEAN[c.tendency] || ''}</span>`;
}

function topicCard(t) {
  // A button, so a keyboard reaches every topic; spans, because a button holds only phrasing content.
  // A course's length until it is started, then how far along it is.
  // #251: how hard it is, and before starting, what to know first.
  const started = t.completed > 0;
  // #292: how a started topic is going lately, once a graded lesson says.
  const accuracy = started && Array.isArray(ctx.progressStats.topics) ? ctx.progressStats.topics.find((s) => s?.slug === t.slug)?.accuracy : null;
  const level = typeof t.level === 'string' && t.level ? t.level[0].toUpperCase() + t.level.slice(1) : '';
  // #210: how well confidence matched the scores lately, once the student has rated an answer.
  const calibration = started && Array.isArray(ctx.progressStats.topics) ? calibrationLines(ctx.progressStats.topics.find((s) => s?.slug === t.slug)?.calibration) : '';
  const before = !started && Array.isArray(t.prerequisites) && t.prerequisites.length ? `Before you start: ${t.prerequisites.join(', ')}. Rusty on any of these? Ask the tutor as you go.` : ''; // it prepares, never gates (#260)
  return `<button type="button" class="topic-card" data-slug="${escapeHTML(t.slug)}">
    <span class="topic-main">
      <span class="topic-name">${escapeHTML(t.topic || formatSlug(t.slug))}</span>
      <span class="topic-audience">${escapeHTML(courseBrowser.audience(t.level))}</span>
      ${before ? `<span class="topic-before">${escapeHTML(before)}</span>` : ''}
      ${started ? `<span class="progress-bar"><span class="progress-fill" style="width:${Number(t.percent) || 0}%"></span></span>` : ''}
    </span>
    <span class="topic-progress">${started ? `${Number(t.completed)} of ${Number(t.total)} lessons` : `${Number(t.total)} lessons`}${Number.isInteger(accuracy) ? `<span class="topic-accuracy">${accuracy}% accuracy</span>` : ''}${calibration}${t.starter ? '<span class="topic-starter">Starter course</span>' : ''}${level ? `<span class="topic-level">${escapeHTML(level)}</span>` : ''}</span>
  </button>`;
}

async function requestTopic(topic, { level = 'intermediate', bySlug = false, goal, skip, length } = {}) {
  const res = await fetch('/api/add-topic', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topic,
      level,
      ...(bySlug && { bySlug }),
      ...(goal && { goal }),
      ...(skip && { skip }),
      ...(length && length !== 'standard' && { length }),
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Could not add topic (${res.status}).`);
  return data;
}

async function selectTopic(slug, showError = (message) => { $('#topic-error').textContent = message; }) {
  let mine = ctx.newChoice();
  try {
    $('#topic-error').textContent = '';
    const data = await requestTopic(slug, { bySlug: true });
    if (mine !== ctx.latestChoice) return;
    mine = ctx.newChoice(); // the activation needs a snapshot taken after it completed
    if (data.status !== 'existing') watchTopicBuild(slug);
    await ctx.loadActiveTopics({ choice: mine });
    if (mine !== ctx.latestChoice) return;
    $('#active-topic').value = slug;
    ctx.lastDebrief = null;
    ctx.debriefSent = false;
    $('#topic-select').classList.add('course-picked');
    $('#demo-recap').hidden = true;
    if (ctx.openPanel === 'topics') ctx.closeTool({ returnToLesson: true });
    ctx.showLessonAction();
    // The list the student chose from is now hidden: land on the next step.
    if ($('#btn-next').classList.contains('hidden')) ctx.focusLessonPrompt();
    else $('#btn-next').focus();
    return true;
  } catch (err) {
    if (mine === ctx.latestChoice) showError(err.message);
  }
}

async function addTopic() {
  if ($('#btn-add').disabled) return;
  const topic = $('#new-topic').value.trim();
  if (!topic) {
    $('#topic-error').textContent = 'Enter a topic you want to learn.';
    $('#new-topic').focus();
    return;
  }

  const level = $('#new-level').value;
  const goal = $('#new-goal')?.value.trim() || '';
  const skip = $('#new-skip')?.value.trim() || '';
  const length = $('#new-length')?.value || 'standard';
  let mine = ctx.newChoice();
  $('#btn-add').disabled = true;

  try {
    $('#topic-error').textContent = '';
    $('#topic-error').textContent = 'Preparing your starter lessons…';
    const data = await requestTopic(topic, { level, goal, skip, length });
    if (mine !== ctx.latestChoice) return;
    mine = ctx.newChoice(); // don't reuse a Learn refresh that began before this addition
    $('#topic-error').textContent = '';
    $('#new-topic').value = '';
    if ($('#new-goal')) $('#new-goal').value = '';
    if ($('#new-skip')) $('#new-skip').value = '';
    if ($('#new-length')) $('#new-length').value = 'standard';
    await enterNewTopic(data, { choice: mine });
    loadTopics().catch(() => {});
    ctx.loadActiveTopics().catch(() => {});
  } catch (err) {
    if (mine === ctx.latestChoice) $('#topic-error').textContent = err.message;
  } finally {
    $('#btn-add').disabled = false;
  }
}

// Build progress survives a page reload: changing the active topic reads its saved job.
let buildTimer;
// Also used for a link to one of the student's own courses (#593).
ctx.activeTopicChanged = () => {
  ctx.newChoice();
  ctx.lastDebrief = null;
  ctx.debriefSent = false;
  ctx.showLessonAction();
  watchTopicBuild($('#active-topic').value);
  $('#topic-select').classList.add('course-picked');
  if ($('#active-topic').value && ctx.openPanel === 'topics') {
    ctx.closeTool({ returnToLesson: true });
    if ($('#btn-next').classList.contains('hidden')) ctx.focusLessonPrompt();
    else $('#btn-next').focus();
  }
};
$('#active-topic').addEventListener('change', ctx.activeTopicChanged);
$('#btn-retry-build').addEventListener('click', async () => {
  if (!ctx.watchedBuild) return;
  const slug = ctx.watchedBuild;
  let mine = ctx.newChoice();
  $('#btn-retry-build').disabled = true;
  try {
    const data = await requestTopic(slug, { bySlug: true });
    if (mine !== ctx.latestChoice) return;
    mine = ctx.newChoice();
    await enterNewTopic(data, { choice: mine });
  }
  catch (err) { if (mine === ctx.latestChoice) $('#topic-build-status').textContent = err.message; }
  finally { $('#btn-retry-build').disabled = false; }
});

// From the chat's course offer (#273) the student chose this course: `open` is that choice, and its
// lesson opens even over one in progress, which stays saved, unless something newer was chosen since.
// From Topics, an open lesson is left alone. Says what happened: opened, failed, building or superseded.
async function enterNewTopic(data, { open = 0, choice = open || ctx.latestChoice } = {}) {
  const superseded = () => choice !== ctx.latestChoice;
  if (superseded()) return 'superseded';
  ctx.closeTool();
  await ctx.loadActiveTopics({ choice });
  if (superseded()) return 'superseded';
  let outcome = 'building';
  if (data.lessonCount) {
    $('#active-topic').value = data.slug;
    $('#topic-select').classList.add('course-picked');
    ctx.showLessonAction();
    if (open || !ctx.lessonActive) {
      const started = ctx.startLesson();
      const startedChoice = ctx.latestChoice; // ctx.startLesson advances the choice before its first await
      outcome = (await started) || 'failed';
      if (startedChoice !== ctx.latestChoice) return 'superseded';
    }
  }
  if (data.status !== 'existing') watchTopicBuild(data.slug, !data.lessonCount, open);
  return outcome;
}

function watchTopicBuild(slug, waitingForStarter = false, open = false) {
  const since = ctx.latestChoice; // its starter lessons open only if nothing was chosen after this
  clearTimeout(buildTimer);
  ctx.watchedBuild = slug;
  $('#topic-build-status').textContent = '';
  $('#btn-retry-build').classList.add('hidden');
  if (!slug) return;
  async function poll() {
    try {
      const res = await fetch(`/api/topic-build?slug=${encodeURIComponent(slug)}`);
      if (ctx.watchedBuild !== slug) return;
      if (res.status === 404) return;
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not read curriculum progress.');
      const phases = { quick: 'Preparing starter lessons', plan: 'Planning the full course', build: 'Writing the full course', verify: 'Checking resource links', critique: 'Reviewing the full course' };
      $('#topic-build-status').textContent = data.status === 'ready'
        ? (data.approved ? 'Full curriculum ready.' : 'Full curriculum ready; some review feedback remains.')
        : data.status === 'failed' ? (data.lessonCount ? 'The full curriculum could not finish. Your available lessons are saved.' : 'Starter lessons could not be prepared. Retry to try again.')
        : `${phases[data.phase] || 'Preparing your course'}…${data.lessonCount ? ' You can keep learning.' : ''}`;
      $('#btn-retry-build').classList.toggle('hidden', data.status !== 'failed');
      if (waitingForStarter && data.lessonCount) {
        waitingForStarter = false;
        const ready = await requestTopic(slug, { bySlug: true });
        if (ctx.watchedBuild !== slug) return;
        await ctx.loadActiveTopics();
        if (ctx.watchedBuild !== slug) return; // another course took over while the topics loaded
        // Its lessons open when ready, if nothing was chosen since (a lesson still loading counts):
        // over an open lesson when the student chose this course in the chat, else only on an empty page.
        if (ctx.latestChoice === since && (open || !ctx.lessonActive)) {
          $('#active-topic').value = ready.slug;
          await ctx.startLesson();
        }
      }
      if (['ready', 'failed'].includes(data.status)) return;
    } catch (err) {
      if (ctx.watchedBuild !== slug) return;
      $('#topic-build-status').textContent = err.message;
      $('#btn-retry-build').classList.remove('hidden');
      return;
    }
    if (ctx.watchedBuild === slug) buildTimer = setTimeout(poll, 3000);
  }
  poll();
}


  ctx.loadTopics = loadTopics;
  ctx.topicCard = topicCard;
  ctx.filterTopics = filterTopics;
  ctx.selectTopic = selectTopic;
  ctx.requestTopic = requestTopic;
  ctx.enterNewTopic = enterNewTopic;
  ctx.watchTopicBuild = watchTopicBuild;
}
