// #25: dictation into a text field, with the browser's own speech recognition (the app adds no
// service of its own). It only ever writes into the field: sending stays the student's own act, so
// a misheard "skip" can't act.
const PROBLEMS = {
  'not-allowed': 'Microphone access is blocked. Allow it in your browser, or type instead.',
  'service-not-allowed': 'Microphone access is blocked. Allow it in your browser, or type instead.',
  'audio-capture': 'No microphone was found. You can type instead.',
  'no-speech': 'No speech heard. Tap the microphone to try again.',
  network: 'The speech service could not be reached. You can type instead.',
  'language-not-supported': 'This browser cannot transcribe your language. You can type instead.',
};
const FAILED = 'Voice input stopped. You can type instead.';

export function attachVoiceInput({ view, field, button, status, onText }) {
  const Recognition = view.SpeechRecognition || view.webkitSpeechRecognition;
  // Unsupported, the button stays hidden. So too on plain http from another computer, where
  // browsers refuse the microphone.
  if (!Recognition || view.isSecureContext === false) return { stop() {} };

  let active = null; // the recording whose events still count: a cancelled one reports late
  let finishing = false;
  function show(listening, message) {
    button.setAttribute('aria-pressed', String(listening));
    status.textContent = message;
  }
  // Closes the microphone at once, and nothing more is written.
  function stop(message = '') {
    const recording = active;
    active = null;
    recording?.abort();
    show(false, message);
  }

  function start() {
    if (field.disabled || field.readOnly) return;
    const before = field.value;
    let heard = false;
    let problem = '';
    finishing = false;
    try {
      const recording = new Recognition(); // one phrase or a few: it ends by itself at a pause
      recording.lang = view.navigator?.language || ''; // the student's, not the page's "en"
      recording.interimResults = true;
      recording.onstart = () => {
        if (active === recording && !finishing) show(true, 'Listening… Tap the microphone to stop. Your browser may send the audio to its speech service.');
      };
      recording.onresult = ({ results }) => {
        if (active !== recording) return;
        // Every result so far arrives each time, so the text is rebuilt rather than appended to.
        const said = Array.from(results, (result) => result[0].transcript).join('').trim();
        if (!said) return;
        heard = true;
        field.value = before && !/\s$/.test(before) ? `${before} ${said}` : before + said;
        onText();
      };
      recording.onerror = ({ error }) => {
        if (active === recording) problem = PROBLEMS[error] || FAILED;
      };
      recording.onend = () => {
        if (active !== recording) return;
        active = null;
        // #469: return from the mic only if the learner is still there.
        if (heard && view.document.activeElement === button) field.focus();
        show(false, problem || (heard ? 'Check the dictated text, then press Enter to send.' : 'Stopped listening. No words were added.'));
      };
      active = recording;
      show(true, 'Starting the microphone…');
      recording.start();
    } catch {
      stop(FAILED);
    }
  }

  button.addEventListener('click', () => {
    if (!active) return start();
    // A first tap lets the last words arrive; a second doesn't wait for them.
    if (finishing) return stop('Stopped listening.');
    finishing = true;
    status.textContent = 'Finishing…';
    active.stop();
  });
  // Typing takes over: a later result would overwrite what was typed.
  field.addEventListener('input', () => {
    if (active) stop('Stopped listening.');
  });
  button.classList.remove('hidden');
  return { stop };
}
