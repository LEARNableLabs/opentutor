import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMoonPhases } from '../public/lessons/moon-phases.js';
import { moonPhases } from '../public/lessons/moon-phases-script.js';

// #363: the activity runs against a DOM double with a hand-cranked clock and speech engine.
function element() {
  const found = new Map();
  const listeners = new Map();
  const attributes = new Map();
  let child;
  return {
    hidden: false, disabled: false, textContent: '', innerHTML: '', value: '', dataset: {},
    get firstElementChild() { return (child ??= element()); },
    querySelector(selector) {
      if (!found.has(selector)) found.set(selector, element());
      return found.get(selector);
    },
    setAttribute: (name, value) => attributes.set(name, value),
    getAttribute: (name) => attributes.get(name),
    toggleAttribute() {},
    closest: () => null,
    hasChildNodes() { return this.innerHTML !== ''; },
    replaceChildren() { this.innerHTML = ''; },
    append() {},
    getContext: () => null,
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type) => listeners.delete(type),
    emit: (type) => listeners.get(type)?.(),
  };
}

function mount(stage, { reducedMotion = false, speech = true } = {}) {
  const spoken = [];
  const synth = { speak: vi.fn((utterance) => spoken.push(utterance)), cancel: vi.fn() };
  const page = element();
  page.createElement = element;
  page.visibilityState = 'visible';
  const motion = element();
  motion.matches = reducedMotion;
  const frames = new Map();
  let id = 0;
  let now = 0;
  vi.stubGlobal('document', page);
  vi.stubGlobal('matchMedia', () => motion);
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal('requestAnimationFrame', (callback) => { frames.set(++id, callback); return id; });
  vi.stubGlobal('cancelAnimationFrame', (handle) => frames.delete(handle));
  vi.stubGlobal('speechSynthesis', speech ? synth : undefined);
  vi.stubGlobal('SpeechSynthesisUtterance', speech ? class { constructor(text) { this.text = text; } } : undefined);

  const root = element();
  const activity = mountMoonPhases(root, stage);
  const $ = (selector) => root.querySelector(selector);
  return {
    root, activity, synth, spoken, page, frames, $,
    caption: () => $('.moon-caption').textContent,
    click: (selector) => $(selector).emit('click'),
    run(ms, step = 50) {
      for (let passed = 0; passed < ms && frames.size; passed += step) {
        const pending = [...frames.values()];
        frames.clear();
        now += step;
        pending.forEach((callback) => callback(now));
      }
    },
    finishSpeech() { spoken.at(-1).onend(); },
    // Everything the learner sees as the animation plays to its end.
    watch() {
      const seen = new Set([this.caption()]);
      for (let i = 0; i < 4000 && frames.size; i++) {
        this.run(50);
        seen.add(this.caption());
      }
      return [...seen];
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('Moon phases narration and sketch (#363)', () => {
  it('is silent until the learner turns narration on, with captions on screen', () => {
    const lesson = mount('diagnostic');
    lesson.click('.moon-play');
    const captions = lesson.watch();
    lesson.activity.update('followUp');
    expect(captions.length).toBeGreaterThan(2);
    expect(lesson.caption()).toBe(moonPhases.explanation);
    expect(lesson.synth.speak).not.toHaveBeenCalled();
    expect(lesson.$('.moon-voice').textContent).toBe('Turn voice narration on');
  });

  it('previews the orbit without revealing the Earth view or the explanation', () => {
    const lesson = mount('diagnostic');
    expect(lesson.$('.moon-play').textContent).toBe('Play preview');
    const start = lesson.$('.moon-orbit').firstElementChild.innerHTML;
    lesson.click('.moon-play');
    lesson.run(4000);
    expect(lesson.$('.moon-orbit').firstElementChild.innerHTML).not.toBe(start);
    expect(lesson.$('.moon-earth svg').innerHTML).toContain('>?</text>');
    const text = [...lesson.watch(), lesson.$('.moon-phase').textContent].join(' ');
    expect(text).not.toMatch(/Half the Moon|half|Full Moon|quarter|% lit|Earth’s shadow/i);
    expect(lesson.$('.moon-earth svg').innerHTML).toContain('>?</text>');
  });

  it('speaks each caption as it appears and waits for the voice', () => {
    const lesson = mount('followUp');
    lesson.click('.moon-voice');
    lesson.click('.moon-play');
    const first = lesson.caption();
    expect(lesson.spoken.at(-1).text).toBe(first);
    lesson.run(4000); // past the reading time, but the voice has not finished
    expect(lesson.caption()).toBe(first);
    lesson.finishSpeech();
    lesson.run(2000);
    expect(lesson.caption()).not.toBe(first);
    expect(lesson.spoken.at(-1).text).toBe(lesson.caption());
  });

  it('moves on when a speech engine never reports the end', () => {
    const lesson = mount('followUp');
    lesson.click('.moon-voice');
    lesson.click('.moon-play');
    const captions = lesson.watch();
    expect(captions.length).toBeGreaterThan(4);
    expect(captions.at(-1)).toBe(moonPhases.explanation);
    expect(lesson.synth.speak).toHaveBeenCalled();
  });

  it('keeps motion, caption and voice together on pause, resume and replay', () => {
    const lesson = mount('followUp');
    lesson.click('.moon-voice');
    lesson.click('.moon-play');
    const first = lesson.caption();
    lesson.finishSpeech();
    lesson.run(4000);
    const second = lesson.caption();
    expect(second).not.toBe(first);
    const cancels = lesson.synth.cancel.mock.calls.length;
    lesson.click('.moon-play');
    expect(lesson.$('.moon-play').textContent).toBe('Resume');
    expect(lesson.synth.cancel.mock.calls.length).toBeGreaterThan(cancels);
    expect(lesson.frames.size).toBe(0);
    const held = lesson.$('.moon-orbit').firstElementChild.innerHTML;
    lesson.run(5000);
    expect(lesson.$('.moon-orbit').firstElementChild.innerHTML).toBe(held);
    lesson.click('.moon-play');
    expect(lesson.caption()).toBe(second);
    expect(lesson.spoken.at(-1).text).toBe(second);
    lesson.click('.moon-replay');
    expect(lesson.caption()).toBe(first);
    expect(lesson.spoken.at(-1).text).toBe(first);
    expect(lesson.$('.moon-controls').querySelector('input').value).toBe(0);
  });

  it('cues each lesson step once and stops speaking when turned off, hidden or removed', () => {
    const lesson = mount('diagnostic');
    lesson.click('.moon-voice');
    expect(lesson.spoken.at(-1).text).toBe(lesson.caption());
    lesson.activity.update('followUp');
    expect(lesson.spoken.at(-1).text).toBe(moonPhases.explanation);
    const count = lesson.spoken.length;
    lesson.activity.update('followUp'); // a hint turn stays on the same step
    expect(lesson.spoken).toHaveLength(count);
    lesson.activity.update('application');
    expect(lesson.spoken.at(-1).text).toBe(moonPhases.eclipse);

    for (const silence of [
      () => lesson.click('.moon-voice'),
      () => { lesson.page.visibilityState = 'hidden'; lesson.page.emit('visibilitychange'); },
      () => lesson.activity.pause(),
      () => lesson.activity.dispose(),
    ]) {
      if (lesson.$('.moon-voice').textContent.endsWith('on')) lesson.click('.moon-voice');
      lesson.click('.moon-replay');
      const cancels = lesson.synth.cancel.mock.calls.length;
      silence();
      expect(lesson.synth.cancel.mock.calls.length).toBeGreaterThan(cancels);
    }
    expect(lesson.frames.size).toBe(0);
  });

  it.each([
    ['the page is hidden', (lesson) => { lesson.page.visibilityState = 'hidden'; lesson.page.emit('visibilitychange'); },
      (lesson) => { lesson.page.visibilityState = 'visible'; lesson.page.emit('visibilitychange'); }],
    ['another tab is open', (lesson) => { lesson.root.closest = (selector) => (selector === '.view:not(.active)' ? {} : null); lesson.activity.pause(); },
      (lesson) => { lesson.root.closest = () => null; }],
  ])('stays quiet when a late reply moves the step while %s', (_, leave, comeBack) => {
    const lesson = mount('diagnostic');
    lesson.click('.moon-voice');
    const count = lesson.spoken.length;
    leave(lesson);
    lesson.activity.update('followUp');
    expect(lesson.spoken).toHaveLength(count);
    expect(lesson.caption()).toBe(moonPhases.explanation);
    comeBack(lesson);
    expect(lesson.spoken).toHaveLength(count); // returning does not start the voice by itself
    lesson.activity.update('application');
    expect(lesson.spoken.at(-1).text).toBe(moonPhases.eclipse);
  });

  it('returns the reveal to the marked position when the preview is interrupted', () => {
    const lesson = mount('diagnostic');
    lesson.click('.moon-play');
    lesson.run(4000);
    expect(lesson.$('.moon-controls').querySelector('input').value).not.toBe(90);
    lesson.activity.update('followUp');
    expect(lesson.$('.moon-controls').querySelector('input').value).toBe(90);
    expect(lesson.$('.moon-phase').textContent).toBe('First quarter · 50% lit');
    expect(lesson.frames.size).toBe(0);
  });

  it('shows the same text as still frames for reduced motion, and can read it aloud', () => {
    const lesson = mount('diagnostic', { reducedMotion: true });
    expect(lesson.$('.moon-play').hidden).toBe(true);
    expect(lesson.$('.moon-replay').hidden).toBe(true);
    expect(lesson.caption()).toContain('how much of the Moon’s disk will look lit');
    expect(lesson.$('.moon-sequence').hidden).toBe(true);
    lesson.activity.update('followUp');
    const stills = lesson.$('.moon-sequence').innerHTML;
    for (const text of ['New Moon: the lit half', 'First quarter: ', 'Full Moon: ', 'Third quarter: ']) expect(stills).toContain(text);
    expect(lesson.caption()).toBe(moonPhases.explanation);
    lesson.click('.moon-voice');
    expect(lesson.spoken.map((utterance) => utterance.text)).toHaveLength(5);
    expect(lesson.spoken.at(-1).text).toBe(moonPhases.explanation);
    lesson.activity.update('application');
    expect(lesson.caption()).toBe(`${moonPhases.explanation} ${moonPhases.eclipse}`);
    expect(lesson.frames.size).toBe(0);
  });

  it('keeps real time on a device that draws only a few frames a second', () => {
    const lesson = mount('followUp');
    lesson.click('.moon-play');
    lesson.run(18_000, 300);
    expect(lesson.$('.moon-controls').querySelector('input').value).toBe(360);
    expect(lesson.caption()).toBe(moonPhases.explanation);
  });

  it('offers no voice control where the browser has no speech engine', () => {
    const lesson = mount('followUp', { speech: false });
    expect(lesson.$('.moon-voice').hidden).toBe(true);
    lesson.click('.moon-play');
    expect(lesson.watch().at(-1)).toBe(moonPhases.explanation);
  });
});
