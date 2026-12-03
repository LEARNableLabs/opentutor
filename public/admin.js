const $ = (s) => document.querySelector(s);

// ── Auth ───────────────────────────────────────────────────
// #468: The browser manages the admin session cookie after the password exchange.
const loginForm = $('#admin-login');
const authError = $('#admin-auth-error');
const logoutButton = $('#admin-logout');
const workspace = $('#admin-workspace');

function showWorkspace(signedIn) {
  workspace.hidden = !signedIn;
  logoutButton.hidden = !signedIn;
  loginForm.hidden = signedIn;
}

async function api(path, init = {}) {
  const res = await fetch(path, init);
  if (res.status === 401) showWorkspace(false);
  if (res.status === 503) {
    const { error } = await res.clone().json().catch(() => ({}));
    authError.textContent = error || 'Provisioning is not configured on this deployment.';
  }
  return res;
}

function session(action, body) {
  return api(`/api/admin/students?action=${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const field = $('#admin-password');
  const result = session('login', { password: field.value });
  field.value = '';
  authError.textContent = '';
  try {
    const res = await result;
    if (!res.ok) {
      const { error } = await res.json();
      authError.textContent = error || 'Could not sign in.';
      return;
    }
    await refresh();
  } catch {
    authError.textContent = 'Could not sign in. Try again.';
  }
});

logoutButton.addEventListener('click', async () => {
  try {
    if ((await session('logout', {})).ok) return window.location.reload();
  } catch { /* display the same failure as a rejected response */ }
  authError.textContent = 'Could not sign out. Try again.';
});

// ── Rendering ──────────────────────────────────────────────

const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const day = (iso) => (iso ? new Date(iso).toLocaleDateString() : '—');

function studentRow(s) {
  if (s.status === 'disabled') {
    const id = escape(s.id);
    // #131: A tombstone keeps only the account id, and a failed wipe must finish before restoration.
    let action = `<button class="admin-reenable" data-id="${id}">Re-enable</button>`;
    if (s.wipe === 'pending' || s.wipe === 'failed') action = `<button class="admin-remove" data-id="${id}">Retry removal</button>`;
    else if (s.selfDeleted) action = '<span>Deleted by account owner</span>';
    else if (!s.wipe) action = '<span>Removed before re-enable existed</span>';

    return `<article class="admin-card" data-id="${id}"><header>
      <div><strong>Disabled account</strong> <code>${id}</code></div>${action}
    </header></article>`;
  }

  const topics = (s.topics || []).map((t) =>
    `<li><span>${escape(t.topic || t.slug)}</span>
       <span class="admin-bar"><i style="width:${t.percent}%"></i></span>
       <span class="admin-count">${t.completed}/${t.total}</span></li>`).join('');

  return `<article class="admin-card" data-id="${escape(s.id)}">
    <header>
      <div>
        <strong>${escape(s.name || s.id)}</strong>
        <code>${escape(s.id)}</code>
      </div>
      ${s.id.startsWith('acct-') ? '' : `<button class="admin-token" data-id="${escape(s.id)}">Reset access token</button>`}
      <button class="admin-remove" data-id="${escape(s.id)}" title="Remove this student">Remove</button>
    </header>
    <dl>
      <div><dt>Added</dt><dd>${day(s.provisioned_at)}</dd></div>
      <div><dt>Last session</dt><dd>${day(s.last_session)}</dd></div>
      <div><dt>Lessons done</dt><dd>${s.lessons_completed ?? 0}</dd></div>
    </dl>
    ${topics ? `<ul class="admin-topics">${topics}</ul>` : '<p class="admin-empty">No topics yet.</p>'}
  </article>`;
}

async function refresh() {
  const res = await api('/api/admin/students');
  if (!res.ok) {
    $('#students').innerHTML = '<p class="admin-empty">Could not load students.</p>';
    $('#cost-report').textContent = 'Could not load model call costs.';
    const learning = $('#learning-report');
    if (learning) learning.textContent = 'Could not load learning activity.';
    $('#chat-reports').textContent = 'Could not load reply reports.';
    return;
  }

  const { students } = await res.json();
  showWorkspace(true);
  refreshCosts();
  refreshLearning();
  refreshChatReports();
  if (!students.length) {
    $('#students').innerHTML = '<p class="admin-empty">No students yet. Add one above.</p>';
    return;
  }

  // The list endpoint returns registry entries only; progress needs one call
  // per student. Fine for the tens of students this is built for — batch it
  // server-side if that ever stops being true.
  const detailed = await Promise.all(students.map(async (s) => {
    if (s.status === 'disabled') return s;
    const r = await api(`/api/admin/students?id=${encodeURIComponent(s.id)}`);
    return r.ok ? r.json() : s;
  }));

  $('#students').innerHTML = detailed.map(studentRow).join('');
}

const usd = (amount) => amount == null ? '—' : `$${amount.toFixed(6)}`;
const count = (n) => n == null ? '—' : Number(n).toLocaleString();
const incomplete = (row) => row.unknownUsage + row.unpriced + row.failed;

function costTable(title, rows) {
  if (!rows.length) return '';
  return `<div class="admin-cost-table"><table>
    <caption>${title}</caption>
    <thead><tr><th scope="col">${title}</th><th scope="col">Calls</th>
      <th scope="col">Input tokens</th><th scope="col">Output tokens</th>
      <th scope="col">Estimated USD</th><th scope="col">Missing usage</th>
      <th scope="col">Unpriced</th><th scope="col">Failed</th></tr></thead>
    <tbody>${rows.map((row) => `<tr><th scope="row">${escape(row.label)}</th>
      <td>${count(row.calls)}</td><td>${count(row.inputTokens)}</td><td>${count(row.outputTokens)}</td>
      <td>${usd(row.estimatedUsd)}</td><td>${count(row.unknownUsage)}</td>
      <td>${count(row.unpriced)}</td><td>${count(row.failed)}</td></tr>`).join('')}</tbody>
  </table></div>`;
}

async function refreshCosts() {
  const panel = $('#cost-report');
  try {
    const res = await api('/api/admin/students?view=cost');
    if (!res.ok) throw new Error('Cost report unavailable');
    const { byDay, byPurpose, byPayer, lesson, trial } = await res.json();
    panel.innerHTML = `<dl>
        <div><dt>Estimated cost per completed lesson</dt><dd>${usd(lesson.averageUsd)}
          across ${count(lesson.completed)} completions${lesson.since ? ` since ${escape(lesson.since)} UTC` : ''}.
          ${count(incomplete(lesson))} calls lack an estimate.</dd></div>
        <div><dt>Trial today (UTC)</dt><dd>${count(trial.claimed)} / ${count(trial.limit)} call slots used.
          Estimated spend ${usd(trial.estimatedUsd)}. ${count(incomplete(trial))} calls lack an estimate.</dd></div>
      </dl>
      ${byDay.length ? `<p>Estimates use reported tokens and configured rates for up to 90 days.</p>
        ${costTable('Day (UTC)', byDay)}${costTable('Purpose', byPurpose)}${costTable('Payer', byPayer)}`
        : '<p>No model calls recorded yet.</p>'}`;
  } catch {
    panel.textContent = 'Could not load model call costs.';
  }
}

async function refreshLearning() {
  const panel = $('#learning-report');
  if (!panel) return;
  try {
    const res = await api('/api/admin/students?view=learning');
    if (!res.ok) throw new Error('Learning report unavailable');
    const { funnel, answers, topics, retention, recall } = await res.json();
    const stepLabels = { retrieval: 'Retrieval', diagnostic: 'Diagnostic', followUp: 'Follow-up', application: 'Application' };
    panel.innerHTML = `<dl>
      <div><dt>Lessons</dt><dd>${count(funnel.started)} started, ${count(funnel.completed)} completed,
        ${count(funnel.skipped)} skipped, ${count(funnel.abandoned)} abandoned</dd></div>
      <div><dt>Answers by step</dt><dd>${Object.entries(stepLabels)
        .map(([step, label]) => `${label} ${count(funnel.steps[step] || 0)}`).join(', ')}</dd></div>
      <div><dt>Answer method</dt><dd>${count(answers.button)} suggested choices, ${count(answers.typed)} typed</dd></div>
      ${retention.map(({ days, eligible, returned }) => `<div><dt>Day ${count(days)} return rate</dt>
        <dd>${eligible ? `${(100 * returned / eligible).toFixed(1)}% (${count(returned)} of ${count(eligible)})` : 'No complete cohort yet'}</dd></div>`).join('')}
    </dl><h3>Recall by delay</h3>
    <dl>${recall.map(({ delay, checks, recalled, rate }) => `<div><dt>${escape(delay)} days</dt>
      <dd>${rate == null ? 'No graded checks' : `${(100 * rate).toFixed(1)}% (${count(recalled)} of ${count(checks)})`}</dd></div>`).join('')}
    </dl>${topics.length ? `<h3>Abandonment by topic</h3><ul>${topics.map(({ topic, started, abandoned }) =>
      `<li>${escape(topic)} · ${count(abandoned)} / ${count(started)}</li>`).join('')}</ul>` : ''}`;
  } catch {
    panel.textContent = 'Could not load learning activity.';
  }
}

async function refreshChatReports() {
  const panel = $('#chat-reports');
  try {
    const res = await api('/api/admin/students?view=reports');
    if (!res.ok) throw new Error('Reply reports unavailable');
    const { reports } = await res.json();
    // #514: The submitted text is untrusted, even when it looks like tutor Markdown.
    panel.innerHTML = reports.length ? reports.map(({ studentId, at, reply }) =>
      `<article class="admin-card">
        <header><strong>${escape(studentId ?? 'Local or shared workspace')}</strong>
          <time datetime="${escape(at)}">${escape(new Date(at).toLocaleString())}</time></header>
        <p class="reported-reply">${escape(reply)}</p>
      </article>`).join('') : '<p>No replies reported.</p>';
  } catch {
    panel.textContent = 'Could not load reply reports.';
  }
}

// ── Actions ────────────────────────────────────────────────

$('#add-student').addEventListener('submit', async (e) => {
  e.preventDefault();
  const error = $('#add-error');
  error.hidden = true;

  const res = await api('/api/admin/students', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: $('#new-id').value.trim(), name: $('#new-name').value.trim() || undefined }),
  });

  if (!res.ok) {
    error.textContent = (await res.json().catch(() => ({}))).error || `Failed (${res.status})`;
    error.hidden = false;
    return;
  }

  showToken((await res.json()).token);
  $('#new-id').value = '';
  $('#new-name').value = '';
  refresh();
});

$('#students').addEventListener('click', async (e) => {
  const restore = e.target.closest('.admin-reenable');
  if (restore) {
    const id = restore.dataset.id;
    if (!window.confirm(`Re-enable ${id}? They will start with a fresh learning workspace.`)) return;
    const res = await api(`/api/admin/students?id=${encodeURIComponent(id)}&action=reenable`, { method: 'PATCH' });
    if (!res.ok) alert((await res.json().catch(() => ({}))).error || `Failed (${res.status})`);
    refresh();
    return;
  }
  const reset = e.target.closest('.admin-token');
  if (reset) {
    if (!window.confirm(`Reset ${reset.dataset.id}'s access token? Their previous token will stop working.`)) return;
    const res = await api(`/api/admin/students?id=${encodeURIComponent(reset.dataset.id)}`, { method: 'PATCH' });
    const data = await res.json();
    if (res.ok) showToken(data.token);
    else alert(data.error || 'Could not reset access token.');
    return;
  }
  const button = e.target.closest('.admin-remove');
  if (!button) return;

  const id = button.dataset.id;
  // Deleting a student deletes their learning history, and nothing restores it.
  if (!window.confirm(`Remove ${id}? This deletes their profile, progress and every lesson they have done. It cannot be undone.`)) return;

  const res = await api(`/api/admin/students?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) alert((await res.json().catch(() => ({}))).error || `Failed (${res.status})`);
  refresh();
});

function showToken(token) {
  $('#student-token-value').value = token;
  $('#student-token').hidden = false;
  $('#student-token-value').focus();
  $('#student-token-value').select();
}

refresh();
