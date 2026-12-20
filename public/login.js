const $ = (s) => document.querySelector(s),
  params = new URLSearchParams(location.search);
const allowed = ['login', 'signup', 'reset', 'legacy', 'code'];
let mode = allowed.includes(params.get('mode')) ? params.get('mode') : 'login';
// A blocked storage area must still let the form submit and redirect (#323).
let topic = params.get('topic');
try {
  topic ||= localStorage.getItem('opentutor-pending-topic');
  if (topic && /^[a-z0-9-]{1,80}$/.test(topic))
    localStorage.setItem('opentutor-pending-topic', topic);
} catch { /* the URL still carries an explicit topic */ }
const clearOldPassword = () => {
  try { localStorage.removeItem('opentutor-password'); } catch { /* cookie sign-in can still finish */ }
};
// #355, #588: any valid demo topic can request the tab's saved exchange.
const validTopic = Boolean(topic && /^[a-z0-9-]{1,80}$/.test(topic));
const demo = validTopic && params.get('demo') === '1' ? '&demo=1' : '';
const topicQuery = validTopic ? `topic=${encodeURIComponent(topic)}${demo}` : '';
const next = `/learn.html${topicQuery ? `?${topicQuery}` : ''}`;
const code = params.get('code');
if (code) history.replaceState(null, '', `/login.html?mode=${mode}`);
let needsAge = false; // #493: a login the server asked to confirm the age statement
// #354: sign-in with an emailed code, offered when the server says it is switched on.
let emailCodeAvailable = false,
  codeSentTo = '',
  cooldown = null;
function configure() {
  const signup = mode === 'signup',
    forgot = mode === 'forgot',
    reset = mode === 'reset',
    legacy = mode === 'legacy',
    byCode = mode === 'code',
    codeStep = byCode && Boolean(codeSentTo);
  $('#auth-title').textContent = signup
    ? 'Create your account'
    : byCode
      ? 'Sign in with an email code'
      : forgot
      ? 'Reset your password'
      : reset
        ? 'Choose a new password'
        : legacy
          ? 'Use existing access'
          : 'Log in to Open';
  if (mode === 'login') {
    const accent = document.createElement('span');
    accent.className = 'brand-accent';
    accent.textContent = 'Tutor';
    $('#auth-title').append(accent);
  }
  document.title = `OpenTutor — ${mode === 'login' ? 'Log in' : $('#auth-title').textContent}`;
  $('#auth-eyebrow').textContent = signup ? 'Make space for curiosity' : 'Your learning, continued';
  $('#auth-description').textContent = signup
    ? 'Start with a question.'
    : byCode
      ? needsAge
        ? 'Your email is confirmed. One more step to create your account.'
        : codeStep
          ? 'Check your email for your code.'
          : 'No password needed. New here or returning, we’ll email you a code.'
      : forgot
      ? 'We’ll email you a link to choose a new password.'
      : reset
        ? 'Choose a password you haven’t used before.'
        : legacy
          ? 'For students invited with a token, or a self-hosted instance.'
          : 'Welcome back. Pick up where you left off.';
  $('#name-field').hidden = !signup && !(byCode && needsAge);
  $('#age-field').hidden = !signup && !needsAge; // #467
  $('#age-statement').required = signup || needsAge;
  $('#email-field').hidden = legacy || reset || codeStep;
  $('#email').required = !legacy && !reset && !codeStep;
  $('#password-field').hidden = forgot || legacy || byCode;
  $('#password').required = !forgot && !legacy && !byCode;
  $('#code-field').hidden = !codeStep || needsAge;
  $('#email-code').required = codeStep && !needsAge;
  $('#password').minLength = signup || reset ? 12 : 1;
  $('#password').autocomplete = signup || reset ? 'new-password' : 'current-password';
  $('#password-help').hidden = !signup && !reset;
  // #469: keep signup validation visible and tied to the field after submit.
  $('#account-form').noValidate = signup;
  if (signup) {
    $('#email').pattern = String.raw`\S+@\S+\.\S+`;
    $('#email').setAttribute('aria-describedby', 'email-error');
    $('#password').setAttribute('aria-describedby', 'password-help password-error');
    $('#age-statement').setAttribute('aria-describedby', 'age-statement-error');
  }
  $('#credential-field').hidden = !legacy;
  $('#credential').required = legacy;
  $('#auth-submit').textContent = signup
    ? 'Create account'
    : byCode
      ? needsAge
        ? 'Confirm and continue'
        : codeStep
          ? 'Sign in'
          : 'Send me a code'
      : forgot
      ? 'Send reset link'
      : reset
        ? 'Save password'
        : 'Log in';
  $('#forgot-link').hidden = true; // reset needs email, which comes with #133
  $('#legacy-link').hidden = legacy;
  $('#code-link').hidden = !emailCodeAvailable || !(signup || mode === 'login');
  $('#code-link').href = `?mode=code${topicQuery ? `&${topicQuery}` : ''}`;
  $('#switch-copy').replaceChildren();
  const link = document.createElement('a');
  link.textContent = byCode
    ? 'Use a password instead'
    : signup ? 'Already have an account? Log in' : 'New here? Create an account';
  link.href = `?mode=${signup || byCode ? 'login' : 'signup'}${topicQuery ? `&${topicQuery}` : ''}`;
  $('#switch-copy').append(link);
  if (emailCodeAvailable && !byCode) {
    $('#reset-note').replaceChildren('Forgot your password? ');
    const codeLink = document.createElement('a');
    codeLink.href = $('#code-link').href;
    codeLink.textContent = 'Sign in with an emailed code instead.';
    $('#reset-note').append(codeLink);
  }
  $('#reset-note').hidden = byCode;
}
async function action(body) {
  const res = await fetch('/api/account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(Error(data.error || 'Please try again.'), { code: data.code });
  return data;
}
function signupFieldError(field, message) {
  const error = $(`#${field.id}-error`);
  error.textContent = message;
  if (message) field.setAttribute('aria-invalid', 'true');
  else field.removeAttribute('aria-invalid');
}
for (const id of ['#email', '#password']) {
  const field = $(id);
  field.addEventListener('input', () => {
    if (mode === 'signup' && field.validity.valid) signupFieldError(field, '');
  });
}
$('#age-statement').addEventListener('change', () => {
  if (mode === 'signup' && $('#age-statement').validity.valid) signupFieldError($('#age-statement'), '');
});
const signedIn = () => {
  clearOldPassword();
  location.replace(next); // #193: Back from the lessons doesn't return to a spent sign-in form
};
function startCooldown(seconds) {
  clearInterval(cooldown);
  const button = $('#resend-code');
  let left = Math.max(0, Number(seconds) || 0);
  const tick = () => {
    button.disabled = left > 0;
    button.textContent = left > 0 ? `Send a new code in ${left}s` : 'Send a new code';
    if (left-- <= 0) clearInterval(cooldown);
  };
  tick();
  cooldown = setInterval(tick, 1000);
}
async function sendCode(email) {
  const data = await action({ action: 'email-code', email });
  codeSentTo = email;
  needsAge = false;
  $('#email-code').value = '';
  configure();
  $('#code-sent').textContent = `Enter the code we emailed to ${email}.`;
  $('#code-help').textContent = `The code works for ${data.expiresInMinutes || 60} minutes and only once. If it has expired, or nothing arrives (check spam), send a new one.`;
  startCooldown(data.resendAfterSeconds ?? 60);
  $('#email-code').focus();
}
async function submitCode() {
  const submit = $('#auth-submit');
  if (needsAge && !$('#age-statement').checked) {
    signupFieldError($('#age-statement'), 'Confirm the age statement to continue.');
    return $('#age-statement').focus();
  }
  submit.disabled = true;
  try {
    if (!codeSentTo) return await sendCode($('#email').value.trim());
    if (needsAge) {
      // The code was spent on the verified session the server kept; accepting finishes it.
      await action({ action: 'refresh', ageStatement: true, name: $('#name').value });
      return signedIn();
    }
    await action({ action: 'email-verify', email: codeSentTo, code: $('#email-code').value });
    signedIn();
  } catch (error) {
    $('#auth-status').textContent = error.message;
    if (error.code === 'age_statement_required') {
      needsAge = true;
      configure();
      $('#age-statement').focus();
    } else if (error.code === 'invalid_code') {
      $('#email-code').value = '';
      $('#email-code').focus();
    }
  } finally {
    submit.disabled = false;
  }
}
$('#resend-code').addEventListener('click', async () => {
  if (!codeSentTo) return;
  $('#auth-status').textContent = '';
  $('#resend-code').disabled = true;
  try {
    await sendCode(codeSentTo);
    $('#auth-status').textContent = 'A new code is on its way. Use the newest email.';
  } catch (error) {
    $('#auth-status').textContent = error.message;
    $('#resend-code').disabled = false;
  }
});
$('#change-email').addEventListener('click', () => {
  clearInterval(cooldown);
  codeSentTo = '';
  needsAge = false;
  $('#auth-status').textContent = '';
  configure();
  $('#email').focus();
});
$('#account-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('#auth-status').textContent = '';
  if (mode === 'code') return submitCode();
  if (mode === 'signup') {
    const fields = [$('#email'), $('#password'), $('#age-statement')];
    for (const field of fields) {
      const msg = field.id === 'age-statement' && !field.validity.valid
        ? 'Confirm the age statement to continue.'
        : field.validity.patternMismatch
          ? 'Enter a valid email address.'
          : field.validationMessage;
      signupFieldError(field, msg);
    }
    const invalid = fields.find((field) => !field.validity.valid);
    if (invalid) return invalid.focus();
  }
  const submit = $('#auth-submit');
  const focused = mode === 'signup' && document.activeElement === submit;
  submit.disabled = true;
  try {
    const data = await action({
      action: mode,
      email: $('#email').value,
      name: $('#name').value,
      password: $('#password').value,
      credential: $('#credential').value,
      ...((mode === 'signup' || needsAge) && { ageStatement: $('#age-statement').checked }),
    });
    $('#password').value = '';
    $('#credential').value = '';
    if (data.message) {
      $('#auth-status').textContent = data.message;
      return;
    }
    clearOldPassword();
    location.replace(next); // #193: Back from the lessons doesn't return to a spent sign-in form
  } catch (error) {
    if (error.code === 'age_statement_required' && mode === 'login') {
      needsAge = true; // show the statement; accepting it and logging in again completes the account
      configure();
    }
    $('#auth-status').textContent = error.message;
  } finally {
    submit.disabled = false;
    if (focused && document.activeElement === document.body) submit.focus();
  }
});
configure();
// #193: Back can restore this page as it was left; check again whether the visitor is signed in.
globalThis.addEventListener?.('pageshow', (event) => { if (event.persisted) location.reload(); });
(async () => {
  if (code) {
    $('#auth-submit').disabled = true;
    $('#auth-status').textContent = 'Verifying your email link…';
    try {
      const verified = await action({ action: 'callback', code });
      clearOldPassword();
      if (!verified.recovery) {
        location.replace(next);
        return;
      }
      mode = 'reset';
      configure();
      $('#auth-status').textContent = 'Email verified. Enter your new password.';
    } catch (error) {
      $('#auth-status').textContent = error.message;
      if (error.code === 'age_statement_required') { needsAge = true; configure(); }
    } finally {
      $('#auth-submit').disabled = false;
    }
    return;
  }
  const response = await fetch('/api/account');
  if (!response.ok) return;
  const data = await response.json();
  // Signed in already: no form to show, whichever one a link asked for (Codex on #176).
  if (data.user && (mode === 'login' || mode === 'signup' || mode === 'code')) return location.replace(next);
  emailCodeAvailable = Boolean(data.emailCode);
  if (mode === 'code' && !emailCodeAvailable) mode = 'login'; // switched off, or no Supabase Auth here
  configure();
  if (!data.available && mode !== 'legacy') {
    $('#auth-status').textContent =
      'Email accounts are not configured on this installation. Browse topics or use existing access.';
    $('#auth-submit').disabled = true;
    if (data.local) {
      const link = document.createElement('a');
      link.href = next;
      link.textContent = 'Open local workspace';
      $('#auth-status').append(document.createElement('br'), link);
    }
  }
})().catch(() => {
  $('#auth-status').textContent = 'Could not check sign-in availability. Please try again.';
});

const AGENT_COMMANDS = {
  cc: {
    cmd: 'npx skills add LEARNableLabs/opentutor -a claude-code',
    label: 'Claude Code setup guide →',
    href: 'https://github.com/LEARNableLabs/opentutor/blob/main/platforms/agents/claude-code/README.md',
  },
  codex: {
    cmd: 'npx skills add LEARNableLabs/opentutor -a codex',
    label: 'Codex setup guide →',
    href: 'https://github.com/LEARNableLabs/opentutor/blob/main/platforms/agents/codex/README.md',
  },
  agy: {
    cmd: 'npx skills add LEARNableLabs/opentutor -a antigravity',
    label: 'Antigravity setup guide →',
    href: 'https://github.com/LEARNableLabs/opentutor/blob/main/platforms/agents/antigravity/README.md',
  },
  openclaw: {
    cmd: 'npx skills add LEARNableLabs/opentutor -a openclaw',
    label: 'OpenClaw setup guide →',
    href: 'https://github.com/LEARNableLabs/opentutor/blob/main/platforms/agents/claws/openclaw/README.md',
  },
};

const skillInstallCmd = $('#skill-install-cmd');
const copySkillBtn = $('#copy-skill-cmd');
const agentGuideLink = $('#agent-guide-link');
const agentTabs = document.querySelectorAll?.('.agent-tab') || [];
for (const tab of agentTabs) {
  tab.addEventListener('click', () => {
    const entry = AGENT_COMMANDS[tab.dataset.agent];
    if (!entry) return;
    for (const btn of agentTabs) {
      const selected = btn === tab;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-selected', String(selected));
    }
    if (skillInstallCmd) skillInstallCmd.textContent = entry.cmd;
    if (agentGuideLink) {
      agentGuideLink.href = entry.href;
      agentGuideLink.textContent = entry.label;
    }
    if (copySkillBtn) copySkillBtn.textContent = 'Copy';
  });
}
copySkillBtn?.addEventListener('click', async () => {
  const cmd = skillInstallCmd?.textContent?.trim() || AGENT_COMMANDS.cc.cmd;
  try {
    await navigator.clipboard?.writeText(cmd);
    copySkillBtn.textContent = 'Copied!';
    setTimeout(() => { copySkillBtn.textContent = 'Copy'; }, 2000);
  } catch {
    copySkillBtn.textContent = 'Select & copy';
  }
});
