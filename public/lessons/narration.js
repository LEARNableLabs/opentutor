// #363: optional voice for on-screen captions, using only the browser's own
// speech engine. It stays silent until the learner turns it on.
export function createNarrator(synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance) {
  let on = false;
  let queued = [];

  function stop() {
    if (!queued.length) return;
    queued = [];
    synth.cancel();
  }

  return {
    supported: Boolean(synth && Utterance),
    get on() { return on; },
    set on(next) {
      on = next;
      if (!on) stop();
    },
    get busy() { return queued.length > 0; },
    // Replaces whatever is being said, so the voice never trails the caption.
    say(...captions) {
      stop();
      if (!on) return;
      queued = captions.map((caption) => {
        const utterance = new Utterance(caption);
        utterance.lang = 'en';
        // A cancelled utterance can report late; it no longer matches anything queued.
        utterance.onend = utterance.onerror = () => {
          queued = queued.filter((other) => other !== utterance);
        };
        return utterance;
      });
      for (const utterance of queued) synth.speak(utterance);
    },
    stop,
  };
}
