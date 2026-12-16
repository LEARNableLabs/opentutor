// #363: a story is a list of { angle, caption } moments. The drawing travels to
// a moment's angle, shows its caption, and waits for both the reading time and
// the voice before moving on, so pause, resume and replay act on all three.
const MS_PER_DEGREE = 12;
const readingTime = ({ caption }) => Math.max(2200, caption.length * 55);
// Some speech engines never report the end of an utterance. Do not wait forever.
const voiceLimit = ({ caption }) => 4000 + caption.length * 100;

export function createStory(narrator, show) {
  let moments = [];
  let state = 'idle';
  let index = 0;
  let travelled = 0;
  let held = 0;
  let arrived = false;

  const travelTime = () => Math.abs(moments[index].angle - moments[index - 1].angle) * MS_PER_DEGREE;

  function arrive() {
    arrived = true;
    held = 0;
    show(moments[index].angle, moments[index].caption);
    narrator.say(moments[index].caption);
  }

  // Starts the current caption again, with its full reading time.
  function repeat() {
    if (state !== 'playing' || !arrived) return;
    held = 0;
    narrator.say(moments[index].caption);
  }

  return {
    get state() { return state; },
    play(next) {
      moments = next;
      state = 'playing';
      index = 0;
      arrive();
    },
    pause() {
      if (state !== 'playing') return;
      state = 'paused';
      narrator.stop();
    },
    resume() {
      if (state !== 'paused') return;
      state = 'playing';
      repeat();
    },
    repeat,
    stop() {
      state = 'idle';
      narrator.stop();
    },
    tick(ms) {
      if (state !== 'playing') return;
      if (arrived) {
        held += ms;
        const moment = moments[index];
        if (held < readingTime(moment) || (narrator.busy && held < voiceLimit(moment))) return;
        if (index === moments.length - 1) {
          state = 'ended';
          narrator.stop();
          return;
        }
        index++;
        arrived = false;
        travelled = 0;
      } else travelled += ms;

      const duration = travelTime();
      if (travelled >= duration) return arrive();
      const from = moments[index - 1];
      const angle = from.angle + (moments[index].angle - from.angle) * travelled / duration;
      show(angle, from.caption);
    },
  };
}
