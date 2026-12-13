const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const sharing = params.get('view') === 'sharing';
const callbackCode = sharing ? null : params.get('code');
if (callbackCode) history.replaceState(null, '', '/parent.html');

function viewerTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; }
}

async function request(url, body) {
  const tz = viewerTimeZone();
  const headers = {
    ...(tz && { 'X-Time-Zone': tz }),
    ...(body && { 'Content-Type': 'application/json' }),
  };
  return fetch(url, body ? {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  } : (tz ? { headers } : {}));
}

async function read(response) {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}

async function parentRequest(body, refresh = true) {
  const url = sharing && !body ? '/api/parent?view=sharing' : '/api/parent';
  let response = await request(url, body);
  if (refresh && response.status === 401) {
    const renewed = await request(sharing ? '/api/account' : url, { action: 'refresh' });
    if (renewed.ok) response = await request(url, body);
    else if (renewed.status >= 500) return read(renewed);
  }
  return response;
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function bind(control, eventName, work) {
  control.addEventListener(eventName, async (event) => {
    event.preventDefault();
    const button = event.submitter || control;
    button.disabled = true;
    $('status').textContent = '';
    try {
      await work(event);
    } catch (error) {
      $('status').textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

function removeButton(label, action, id) {
  const button = element('button', label);
  button.type = 'button';
  button.className = 'secondary';
  bind(button, 'click', async () => {
    await read(await parentRequest({ action, id }));
    await load();
  });
  return button;
}

function renderSharing(links) {
  $('sharing').hidden = false;
  $('sharing-links').replaceChildren(...links.map(({ id, name, email, expiresAt }) => {
    const row = document.createElement('li');
    const label = expiresAt
      ? `Unused code · expires ${new Date(expiresAt).toLocaleString()}`
      : (name && email && name !== email ? `${name} (${email})` : name || email);
    row.append(element('span', label), removeButton(expiresAt ? 'Cancel invite' : 'Remove access', 'revoke', id));
    return row;
  }));
  if (!links.length) $('sharing-links').append(element('li', 'No one can see your progress yet.'));
}

function renderParent({ user, students }) {
  $('sign-in').hidden = true;
  $('observer').hidden = false;
  $('observer-name').textContent = user.name;
  $('student-cards').replaceChildren(...students.map((student) => {
    const card = document.createElement('article');
    card.className = 'auth-card';
    const seconds = student.secondsThisWeek;
    const time = seconds > 0 && seconds < 60 ? 'Less than 1 min' : `${Math.floor(seconds / 60)} min`;
    card.append(
      element('h2', student.name),
      element('p', `Last 7 days · ${student.lessonsThisWeek} lessons · ${time} recorded lesson time`),
      element('p', `Learning streak · ${student.streak} days`),
    );
    for (const topic of student.topics) {
      card.append(
        element('h3', topic.topic),
        element('p', `${topic.completed} of ${topic.total} lessons complete`),
      );
      if (topic.goingWell.length) card.append(element('p', `Going well · ${topic.goingWell.join(', ')}`));
      if (topic.toReview.length) card.append(element('p', `To review · ${topic.toReview.join(', ')}`));
    }
    card.append(removeButton('Stop following', 'unlink', student.id));
    return card;
  }));
  if (!students.length) $('student-cards').append(element('p', 'Accept an invite to see a student’s progress.'));
}

async function load() {
  const response = await parentRequest();
  if (!sharing && response.status === 401) {
    $('observer').hidden = true;
    $('student-cards').replaceChildren();
    $('sign-in').hidden = false;
    return;
  }
  const data = await read(response);
  if (sharing) renderSharing(data.links);
  else renderParent(data);
}

bind($('sign-in-form'), 'submit', async (event) => {
  const action = event.submitter?.value || 'login';
  const email = $('email').value.trim();
  const password = $('password').value;
  const data = await read(await parentRequest({ action, email, password }, false));
  $('password').value = '';
  if (data.user) await load();
  else $('status').textContent = data.message;
});
bind($('redeem-form'), 'submit', async () => {
  await read(await parentRequest({ action: 'redeem', code: $('invite-code').value.trim() }));
  $('invite-code').value = '';
  await load();
});
bind($('refresh'), 'click', load);
bind($('sign-out'), 'click', async () => {
  await read(await parentRequest({ action: 'logout' }, false));
  await load();
});
bind($('create-invite'), 'click', async () => {
  const { code } = await read(await parentRequest({ action: 'invite' }));
  $('new-code').value = code;
  $('new-invite').hidden = false;
  await load();
  $('new-code').select();
});

if (sharing) {
  document.title = 'OpenTutor — Share progress';
  $('page-title').textContent = 'Share progress with a parent';
}

window.addEventListener('pageshow', (event) => {
  // #300: Recheck consent before redisplaying a history-cached summary.
  if (event.persisted) location.reload();
});

(async () => {
  if (callbackCode) {
    try {
      await read(await parentRequest({ action: 'callback', code: callbackCode }, false));
    } catch (error) {
      $('status').textContent = error.message;
    }
  }
  await load();
})().catch((error) => {
  $('status').textContent = error.message;
});
