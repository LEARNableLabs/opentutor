import {
  $, nativeFetch, md, fitBubbles, escapeHTML, submitsOnEnter, TURN_LIMIT, tooLong, speakerPrefix,
} from './state.js';

export function initOnboarding(ctx) {
// ── Onboarding ─────────────────────────────────────────────

let onboardingHistory = [];
let tourTopic;

$('#btn-onboard-send').addEventListener('click', sendOnboard);
$('#btn-onboard-browse').addEventListener('click', () => {
  setOnboarding(false);
  ctx.openTool('topics', $('#btn-topics'));
});
$('#onboarding-input').addEventListener('keydown', (e) => {
  if (submitsOnEnter(e)) {
    e.preventDefault();
    sendOnboard();
  }
});

async function checkOnboarding() {
  try {
    const res = await fetch('/api/user');
    if (!res.ok) {
      ctx.savedStateStatus = 'failed';
      return; // unknown is not "no profile": never onboard a returning student by mistake
    }
    const data = await res.json();
    ctx.savedStateStatus = 'ready';
    // A student with topics was onboarded, whatever the profile says (#155).
    if (!data.hasProfile && !data.onboarded && !ctx.openPanel) showOnboarding(data.welcome?.name);
    else if (data.welcome) showWelcome(data.welcome, data.hasProfile);
  } catch {
    ctx.savedStateStatus = 'failed';
  } finally {
    ctx.showLessonAction();
  }
}

// #278: where each course stands, and a button for each thing the student can do next.
// Only over the empty state: a lesson already open (a link, a quick click) keeps the page.
function showWelcome({ name, courses }, hasProfile) {
  ctx.studentName = name;
  for (const { slug, inFlight } of courses) if (inFlight) ctx.unfinished.add(slug);
  // #193: unless the student chose one, the picker names the course the first card leads with, so
  // the button beside it continues the same lesson.
  if (!ctx.latestChoice && courses[0]) $('#active-topic').value = courses[0].slug;
  ctx.showLessonAction();
  const title = $('#empty-title');
  if (ctx.latestChoice || ctx.lessonActive || !title || $('#empty-state').classList.contains('hidden')) return;
  const greeting = hasProfile || courses.some(({ completed, inFlight }) => completed || inFlight) ? 'Welcome back' : 'Welcome';
  title.textContent = name ? `${greeting}, ${name}.` : `${greeting}.`;
  $('#empty-hint').classList.add('hidden');
  $('#welcome-courses').replaceChildren(...courses.map((course, i) => welcomeCourse(course, i === 0)));
  $('#welcome').classList.remove('hidden');
  showGreeting();
}

// #279: one personal line under the greeting, made once a day. The welcome never waits for it.
async function showGreeting() {
  try {
    const res = await nativeFetch('/api/user?greeting=1'); // optional: a 402 never opens the global connect banner
    const { greeting } = res.ok ? await res.json() : {};
    if (!greeting) return;
    $('#welcome-touch').textContent = greeting;
    $('#welcome-touch').classList.remove('hidden');
  } catch { /* the welcome stands without it */ }
}

function welcomeCourse({ slug, topic, completed, total, next, inFlight }, lead) {
  const item = document.createElement('li');
  item.dataset.slug = slug;
  const pct = Number.isFinite(completed) && Number.isFinite(total) && total > 0
    ? Math.max(0, Math.min(100, Math.round((completed / total) * 100)))
    : null;
  if (pct !== null) {
    item.dataset.progress = String(pct);
    item.style?.setProperty?.('--course-progress', `${pct}%`);
  }
  const about = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = topic.split(/\s+[—–]\s+/)[0]; // "Amateur radio — propagation, …" is "Amateur radio"
  const where = document.createElement('p');
  where.className = 'dim';
  const done = `${completed} of ${total} lessons done.`;
  // The title closes the sentence: most are questions, and "…space?". reads badly.
  where.textContent = inFlight ? `${done} You're on step ${inFlight.step + 1} in lesson ${inFlight.day}, “${inFlight.title}”`
    : next ? `${done} Next: lesson ${next.day}, “${next.title}”`
    : `All ${total} lessons done. 🎉`;
  about.appendChild(name);
  about.appendChild(where);
  const go = document.createElement('button');
  go.type = 'button';
  go.className = lead ? 'primary' : 'secondary';
  go.textContent = inFlight ? '▶ Continue' : !next ? 'Open' : completed ? '▶ Next lesson' : '▶ Start';
  go.addEventListener('click', () => {
    $('#active-topic').value = slug;
    ctx.startLesson();
  });
  item.appendChild(about);
  item.appendChild(go);
  return item;
}

$('#welcome-find').addEventListener('click', () => ctx.openTool('topics', $('#welcome-find')));
$('#welcome-ask').addEventListener('click', () => ctx.openTool('chat', $('#welcome-ask')));

// #167: the dialog is modal, so the page behind it can't be focused or clicked while it is open.
function setOnboarding(open) {
  $('#onboarding-overlay').classList.toggle('hidden', !open);
  $('#app').inert = open;
  if (!open) (ctx.openPanel ? $(ctx.panelTitles[ctx.openPanel]) : $('#btn-topics')).focus();
}

function showOnboarding(name) {
  setOnboarding(true);
  if (name) {
    // #464: the verified account already supplied the name. Start with a concise intro and the learner's goal.
    ctx.studentName = name;
    const intro = "I'm OpenTutor — your overall tutor across subjects, while each course has its own teacher.";
    const question = 'What brings you here?';
    const opening = `Hi, ${name}! ${intro} ${question}`;
    const options = ['School', 'Work', 'Pure curiosity'];
    appendOnboardMsg('assistant', opening, { plain: true }).id = 'onboarding-opening';
    onboardingHistory = [{ role: 'assistant', content: `${opening}\n<OPTIONS>${options.join(' | ')}</OPTIONS>` }];
    showOnboardOptions(options);
  } else {
    appendOnboardMsg('assistant', "Hi! I'm OpenTutor 👋 I'm your overall tutor across subjects, and each course has its own teacher. What's your name?").id = 'onboarding-opening';
  }
  const input = $('#onboarding-input');
  // #469: a log revealed with its first entry may not announce that entry on open.
  input.setAttribute('aria-describedby', 'onboarding-opening');
  input.focus();
}

async function sendOnboard() {
  const input = $('#onboarding-input');
  const message = input.value.trim();
  // One answer at a time: a tap or Enter waits for the reply, as the disabled Send button does.
  if (!message || $('#btn-onboard-send').disabled) return;
  if (message.length > TURN_LIMIT) return appendOnboardMsg('assistant', tooLong(message));

  input.value = '';
  // #469: the picked option is about to disappear. The log announces the next reply.
  input.setAttribute('aria-describedby', '');
  input.focus({ preventScroll: true });
  appendOnboardMsg('user', message);
  showOnboardOptions(null);
  $('#btn-onboard-send').disabled = true;
  $('#btn-onboard-browse').disabled = true; // closing the card now would leave the reply nowhere to land

  onboardingHistory.push({ role: 'user', content: message });
  const typing = appendOnboardMsg('assistant typing', 'Thinking...');

  try {
    const res = await fetch('/api/onboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history: onboardingHistory.slice(0, -1) }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    // The choices go back as the model wrote them: shown its own questions without them, it stops offering any.
    const offered = data.options?.length ? `\n<OPTIONS>${data.options.join(' | ')}</OPTIONS>` : '';
    onboardingHistory.push({ role: 'assistant', content: data.reply + offered });

    if (data.confirmedTopic) {
      const topic = await ctx.requestTopic(data.confirmedTopic, { bySlug: data.confirmedBySlug });
      typing.remove();
      // #464: the planner starts after the tour so the student can see the loading state.
      tourTopic = topic;
      showTour();
    } else {
      typing.remove();
      appendOnboardMsg('assistant', data.reply);
      showOnboardOptions(data.options);
    }
  } catch (err) {
    typing.remove();
    appendOnboardMsg('assistant', `Error: ${err.message}`);
  } finally {
    $('#btn-onboard-send').disabled = false;
    $('#btn-onboard-browse').disabled = false;
  }
}

// #272: a question's choices, as buttons. A tap answers with that text; typing still works.
function showOnboardOptions(options) {
  const box = $('#onboarding-options');
  box.replaceChildren(...(options || []).map((text) => {
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.className = 'secondary answer-option';
    choice.textContent = text;
    choice.addEventListener('click', () => {
      $('#onboarding-input').value = text;
      sendOnboard();
    });
    return choice;
  }));
  box.classList.toggle('hidden', !options?.length);
  $('#onboarding-chat').scrollTop = $('#onboarding-chat').scrollHeight; // the chat got shorter: keep the question in view
}

// Once a course is chosen: a short tour of the learner tools in place of the input.
function showTour() {
  for (const id of ['#onboarding-input-area', '#onboarding-options', '#btn-onboard-browse']) $(id).classList.add('hidden');
  $('#onboarding-tour').classList.remove('hidden');
  $('#onboarding-chat').scrollTop = $('#onboarding-chat').scrollHeight;
  $('#btn-tour-start').focus();
}
$('#btn-tour-start').addEventListener('click', async () => {
  setOnboarding(false);
  const topic = tourTopic;
  tourTopic = null;
  if (topic) await ctx.enterNewTopic(topic);
  ctx.loadActiveTopics().catch(() => {});
  ctx.loadTopics().catch(() => {});
});

function appendOnboardMsg(classes, text, { plain = false } = {}) {
  const div = document.createElement('div');
  div.className = `chat-msg ${classes}`;
  if (classes.includes('assistant') && !classes.includes('typing')) {
    div.innerHTML = speakerPrefix('Tutor') + '<span class="tutor-avatar" aria-hidden="true">✦</span><div>' + (plain ? escapeHTML(text) : md(text)) + '</div>';
  } else {
    div.innerHTML = (classes === 'user' ? speakerPrefix('You') : '') + md(text);
  }
  $('#onboarding-chat').appendChild(div);
  fitBubbles([div]);
  $('#onboarding-chat').scrollTop = $('#onboarding-chat').scrollHeight;
  return div;
}


  ctx.checkOnboarding = checkOnboarding;
}
