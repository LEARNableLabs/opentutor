import { afterEach, expect, it, vi } from 'vitest';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { buildLessonPlanPrompt } from '../lib/core/prompts.js';

const diagnostic = 'How does the diagram change?';
const scene = {
  axes: { x: [-4, 4], y: [-3, 3], grid: true },
  objects: [
    { id: 'p', type: 'point', at: [0, 0] },
    { id: 'v', type: 'vector', from: [0, 0], to: [1, 2] },
    { id: 'l', type: 'line', from: [-2, -2], to: [2, 2] },
    { id: 'poly', type: 'polygon', points: [[0, 0], [0, 2], [1, 0]] },
    { id: 'a', type: 'arrow', from: [1, 0], to: [1, 1] },
    { id: 'label', type: 'label', at: [1, 1], text: '<image href=x onerror=alert(1)>' },
    { id: 'area', type: 'area', expression: 'x^2', range: [0, 1], baseline: 0 },
    { id: 'c', type: 'curve', expression: 'sin(x)+t' },
  ],
  timeline: [
    { type: 'create', target: 'p', caption: '<b>The point appears.</b>' },
    { type: 'move', target: 'p', by: [2, 0], caption: 'The point moves right.' },
    { type: 'transform', target: 'v', to: { from: [0, 0], to: [-1, 2] }, caption: 'The vector changes direction.' },
    { type: 'highlight', target: 'p', caption: 'Notice the new position.' },
    { type: 'fade', target: 'p', caption: 'The point fades.' },
  ],
};

const explainer = {
  paragraph: 'The diagram shows changes in position.',
  keyPoints: ['The point starts at the origin.', 'The point moves right.', 'The vector changes direction.'],
};

function setup(visual, { topicSlug = 'probability-theory', card = false } = {}) {
  let saved;
  const generate = vi.fn()
    .mockResolvedValueOnce({ text: JSON.stringify({ diagnostic, visual, ...(card && { explainer }) }) })
    .mockResolvedValue({ text: '<assessment>{"score":0.8}</assessment>The diagram changes position.' });
  const ctx = {
    state: {
      readKV: (key) => key === `web_lesson:${topicSlug}` ? JSON.parse(saved ?? 'null') : null,
      compareAndSetLesson: (_key, version, next) => {
        if (JSON.parse(saved ?? 'null')?.turnVersion !== version) return false;
        saved = JSON.stringify(next);
        return true;
      },
      getNextLesson: () => ({ lesson: 1, title: 'Position' }),
      readCurriculum: () => null,
      readDomainFile: () => null,
      readUser: () => '',
    },
    skills: new Map(),
    getAdapter: () => ({ generate }),
  };
  return {
    turn: (payload) => lessonTurn(ctx, { topicSlug, ...payload }),
    saved: () => JSON.parse(saved),
    generate,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('carries a sanitized diagram on the explainer after the diagnostic and on reload (#287)', async () => {
  vi.stubEnv('OPENTUTOR_VISUALS', 'scene');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const input = structuredClone(scene);
  input.axes.onclick = 'discard';
  input.objects[0].href = 'discard';
  input.timeline[2].to.style = 'discard';
  input.timeline[3].duration = 'discard';
  input.extra = 'discard';

  const visual = { kind: 'scene', scene };
  const { turn, saved, generate } = setup({ kind: 'scene', scene: input, url: 'discard' }, { card: true });
  expect((await turn()).body.visual).toBeUndefined();
  expect(saved().visual).toEqual(visual);
  expect(saved().plan.visual).toBeUndefined();
  expect(generate.mock.calls[0][0]).toContain('"kind":"scene"');
  const progressed = await turn({ answer: 'The point moves right' });
  expect(progressed.body).toMatchObject({ explainer, visual });
  expect((await turn()).body).toMatchObject({ explainer, visual, resumed: true });
  expect((await turn({ answer: 'The vector changes direction' })).body.visual).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
});

it('shows a diagram at the opener when there is no explainer (#287)', async () => {
  vi.stubEnv('OPENTUTOR_VISUALS', 'scene');
  const visual = { kind: 'scene', scene };
  const { turn } = setup(visual, { topicSlug: 'nonlinear-dynamics-and-chaos' });
  expect((await turn()).body.visual).toEqual(visual);
  expect((await turn()).body).toMatchObject({ visual, resumed: true });
});

it('enables interactive visuals on web by default and disables them when OPENTUTOR_VISUALS=off or off-web (#287, #699)', async () => {
  const visual = { kind: 'scene', scene };
  vi.stubEnv('OPENTUTOR_VISUALS', 'off');
  const disabled = setup(visual, { topicSlug: 'probability-theory' });
  expect((await disabled.turn()).body.visual).toBeUndefined();
  expect(disabled.generate.mock.calls[0][0]).not.toContain('"kind":"scene"');

  vi.stubEnv('OPENTUTOR_VISUALS', '');
  const enabled = setup(visual, { topicSlug: 'archaeoastronomy' });
  expect((await enabled.turn()).body.visual).toEqual(visual);
  expect(enabled.generate.mock.calls[0][0]).toContain('"kind":"scene"');
  expect(enabled.generate.mock.calls[0][0]).toContain('"kind":"dashboard"');

  expect(buildLessonPlanPrompt(new Map(), { title: 'Position' }, { sceneVisual: true }).system)
    .not.toContain('"kind":"scene"');
});

it.each([
  ['unknown object', (s) => { s.objects[0].type = 'foreignObject'; }],
  ['unknown step', (s) => { s.timeline[0].type = 'script'; }],
  ['too many objects', (s) => { s.objects = Array.from({ length: 41 }, (_, i) => ({ ...s.objects[0], id: `p${i}` })); }],
  ['too many steps', (s) => { s.timeline = Array(13).fill(s.timeline[3]); }],
  ['duplicate id', (s) => { s.objects[1].id = 'p'; }],
  ['missing target', (s) => { s.timeline[0].target = 'missing'; }],
  ['out-of-range coordinate', (s) => { s.objects[0].at[0] = 1001; }],
  ['number as text', (s) => { s.objects[0].at[0] = '1'; }],
  ['reversed range', (s) => { s.axes.x = [4, -4]; }],
  ['long label', (s) => { s.objects[5].text = 'A'.repeat(121); }],
  ['multiline caption', (s) => { s.timeline[0].caption = 'two\nlines'; }],
  ['invalid curve', (s) => { s.objects.at(-1).expression = 'Math.sin(x)'; }],
  ['invalid transform', (s) => { s.timeline[2].to.to = 'right'; }],
  ['null scene', () => null],
])('drops the visual and still starts and resumes the lesson for %s (#287)', async (_case, mutate) => {
  vi.stubEnv('OPENTUTOR_VISUALS', 'scene');
  const input = structuredClone(scene);
  const { turn, saved } = setup({ kind: 'scene', scene: mutate(input) === null ? null : input });
  const { status, body } = await turn();
  expect(status).toBe(200);
  expect(body.reply).toContain(diagnostic);
  expect(body.visual).toBeUndefined();
  expect(saved().visual).toBeUndefined();
  expect(saved().plan.visual).toBeUndefined();
  expect((await turn()).body).toMatchObject({ resumed: true, done: false });
});

it('evaluates only the diagram expression grammar (#287)', async () => {
  const { compileCurve } = await import('../public/lessons/scene-expression.js');
  expect(compileCurve('2^3^2 - -x + t / .5')(3, 0.5)).toBe(516);
  expect(compileCurve('-2^2 + 2^-2 + (3 * 4 - 5)')(0, 0)).toBe(3.25);
  expect(compileCurve('sin(0)+cos(0)+tan(0)+exp(0)+log(1)+sqrt(4)+abs(-3)')(0, 0)).toBe(7);
  expect(compileCurve('1/x')(0, 0)).toBe(Infinity);
  for (const expression of [
    'x.constructor', 'Math.sin(x)', 'sin(x, t)', 'alert(1)', 'x[0]', 'x=2',
    'x; t', 'x**2', '2x', 'sin x', '(x', 'x//t', '1e999', 'x'.repeat(161),
  ]) expect(compileCurve(expression), expression).toBeNull();
});

class Element {
  constructor(tag) {
    this.tag = tag;
    this.attrs = {};
    this.children = [];
    this.handlers = {};
    this.style = {};
    this.isConnected = true;
  }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(name, handler) { this.handlers[name] = handler; }
  get innerHTML() { throw new Error('The player should not use HTML parsing'); }
  set innerHTML(_) { throw new Error('The player should not use HTML parsing'); }
  all(tag) { return [...(this.tag === tag ? [this] : []), ...this.children.flatMap((child) => child.all(tag))]; }
}

function playerEnvironment(reduced) {
  vi.stubGlobal('document', { createElement: (tag) => new Element(tag), createElementNS: (_, tag) => new Element(tag) });
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  const frames = new Map();
  let nextFrame = 0;
  vi.stubGlobal('requestAnimationFrame', (callback) => { frames.set(++nextFrame, callback); return nextFrame; });
  vi.stubGlobal('cancelAnimationFrame', (id) => { frames.delete(id); });
  return frames;
}

function advanceFrame(frames, time) {
  const [id, callback] = frames.entries().next().value;
  frames.delete(id);
  callback(time);
}

it('steps through final frames in reduced motion and renders captions and labels as text (#287)', async () => {
  const { createLessonScene } = await import('../public/lesson-scene.js');
  const frames = playerEnvironment(true);
  const root = createLessonScene(scene);
  const [play, step] = root.all('button');
  const [caption] = root.all('figcaption');
  const point = () => root.all('circle')[0];
  expect(root.all('svg')[0].attrs['aria-hidden']).toBe('true');
  expect(caption.textContent).toBe(scene.timeline[0].caption);
  expect(root.all('text').map((label) => label.textContent)).toContain(scene.objects[5].text);
  expect(root.all('image')).toHaveLength(0);
  const start = Number(point().attrs.cx);
  const vector = () => root.all('path').find((path) => path.attrs.class.includes('scene-vector')).attrs.d;
  const vectorBefore = vector();
  step.handlers.click();
  expect(caption.textContent).toBe(scene.timeline[1].caption);
  const moved = Number(point().attrs.cx);
  expect(moved).toBeGreaterThan(start);
  step.handlers.click();
  expect(vector()).not.toBe(vectorBefore);
  step.handlers.click();
  expect(point().attrs.class).toContain('highlight');
  step.handlers.click();
  expect(point()).toBeUndefined();
  expect(caption.textContent).toBe(scene.timeline[4].caption);
  expect(frames.size).toBe(0);
  expect(play.textContent).toBe('Replay');
  play.handlers.click();
  advanceFrame(frames, 0);
  advanceFrame(frames, 600);
  expect(Number(point().attrs.cx)).toBe(start);
  advanceFrame(frames, 2400);
  expect(Number(point().attrs.cx)).toBe(moved);
});

it('interpolates while playing and cancels the animation when paused (#287)', async () => {
  const { createLessonScene } = await import('../public/lesson-scene.js');
  const frames = playerEnvironment(false);
  const root = createLessonScene(scene);
  const [play, step] = root.all('button');
  const x = () => Number(root.all('circle')[0].attrs.cx);
  const start = x();
  play.handlers.click();
  expect(play.textContent).toBe('Pause');
  advanceFrame(frames, 0);
  advanceFrame(frames, 2400);
  advanceFrame(frames, 2750);
  const middle = x();
  play.handlers.click();
  expect(play.textContent).toBe('Play');
  expect(frames.size).toBe(0);
  step.handlers.click();
  expect(start).toBeLessThan(middle);
  expect(middle).toBeLessThan(x());
  play.handlers.click();
  root.isConnected = false;
  advanceFrame(frames, 3000);
  expect(frames.size).toBe(0);
});

async function drawCurve(expression, type = 'curve') {
  const { createLessonScene } = await import('../public/lesson-scene.js');
  playerEnvironment(true);
  const object = { id: 'c', type, expression, ...(type === 'area' && { range: [-1, 1], baseline: 0 }) };
  const root = createLessonScene({
    axes: { x: [-1, 1], y: [-1, 1], grid: false },
    objects: [object],
    timeline: [{ type: 'highlight', target: 'c', caption: 'The curve.' }],
  });
  const { d } = root.all('path')[0].attrs;
  // Each connected piece as [x, y] pixels. The plot is 320 pixels high.
  return d.split('M').slice(1).map((piece) => piece.split('V')[0].split('L').map((point) => point.split(',').map(Number)));
}

// An area may also join two samples hidden on the same side of the plot.
const unseen = (a, b) => (a < 0 && b < 0) || (a > 320 && b > 320);
const crossesPlot = (piece) => piece.some(([, y]) => y < 0) && piece.some(([, y]) => y > 320)
  && piece.every(([, y], i) => i === 0 || unseen(y, piece[i - 1][1]) || Math.abs(y - piece[i - 1][1]) <= 320);

it.each([
  ['through a sample', '1000*x'],
  ['between samples', '10000*(x-0.003)'],
  ['almost vertical', '-1000*1000*(x-0.003)'],
])('keeps a steep continuous curve connected %s (#287)', async (_case, expression) => {
  for (const type of ['curve', 'area']) {
    expect((await drawCurve(expression, type)).filter(crossesPlot)).toHaveLength(1);
  }
});

it.each([
  ['a pole', '1/(x-0.003)'],
  ['an undefined sample', '1/x'],
  ['a jump', '3*abs(x-0.003)/(x-0.003)'],
])('does not connect a curve across %s (#287)', async (_case, expression) => {
  // The plot is 320 pixels wide for x in [-1, 1].
  const gap = (expression === '1/x' ? 1 : 1.003) * 160;
  for (const type of ['curve', 'area']) {
    const pieces = await drawCurve(expression, type);
    expect(pieces.filter((piece) => piece[0][0] < gap && piece.at(-1)[0] > gap)).toEqual([]);
  }
});

it.each([
  ['above the plot', '100', -1],
  ['below the plot', '-100', 1],
  ['far above in a rising tail', 'exp(10*x)', -1],
  ['above after overflowing', 'exp(1000*x)', -1],
])('keeps the area fill when the curve is %s (#287)', async (_case, expression, side) => {
  const pieces = await drawCurve(expression, 'area');
  expect(pieces).toHaveLength(1);
  expect(pieces[0][0][0]).toBe(0);
  expect(pieces[0].at(-1)[0]).toBe(320);
  expect((pieces[0].at(-1)[1] - 160) * side).toBeGreaterThan(160);
});

it('bounds the work spent refining a rapidly oscillating curve (#287)', async () => {
  const pieces = await drawCurve('1000*sin(1000*1000*x)');
  expect(pieces.flat().length).toBeLessThanOrEqual(161 + 2000);
});

it('steps past a completed reduced-motion frame right after Play (#287)', async () => {
  const { createLessonScene } = await import('../public/lesson-scene.js');
  const frames = playerEnvironment(true);
  const root = createLessonScene(scene);
  const [play, step] = root.all('button');
  const [caption] = root.all('figcaption');
  play.handlers.click();
  advanceFrame(frames, 0);
  advanceFrame(frames, 100);
  step.handlers.click();
  expect(caption.textContent).toBe(scene.timeline[1].caption);
  expect(frames.size).toBe(0);
});
