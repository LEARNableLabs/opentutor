import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileCurve } from '../public/lessons/scene-expression.js';
import { validateLessonScene } from '../lib/core/lesson-scene.js';
import { validateLessonDashboard } from '../lib/core/lesson-dashboard.js';
import { validateLessonSandbox } from '../lib/core/lesson-sandbox.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';

const PARAM_SCENE = {
  axes: { x: [-4, 4], y: [-4, 4], grid: true },
  params: [
    { name: 'a', label: 'Amplitude', min: 0.5, max: 3, step: 0.5, value: 1 },
    { name: 'k', label: 'Frequency', min: 0.5, max: 2, step: 0.5, value: 1 },
  ],
  objects: [
    { id: 'wave', type: 'curve', expression: 'a*sin(k*x + t)' },
    { id: 'peak', type: 'point', at: [1.57, 1] },
  ],
  timeline: [
    { type: 'create', target: 'wave', caption: 'A sine wave controlled by amplitude and frequency.' },
    { type: 'highlight', target: 'peak', caption: 'Notice how amplitude scales the peak height.' },
  ],
};

const FEEDBACK_DASHBOARD = {
  title: 'Thermostat Feedback Loop',
  subtitle: 'Click any node or switch states to see how negative feedback stabilizes temperature.',
  nodes: [
    { id: 'sensor', label: 'Sensor', role: 'input', summary: 'Reads current room temperature.', metric: '21.0 °C', x: 15, y: 50 },
    { id: 'controller', label: 'Controller', role: 'decision', summary: 'Compares reading to target setpoint.', metric: '0.0 °C err', x: 50, y: 25 },
    { id: 'heater', label: 'Heater', role: 'process', summary: 'Adds thermal energy when error is positive.', metric: '10% power', x: 85, y: 50 },
    { id: 'room', label: 'Room', role: 'store', summary: 'Holds heat and slowly loses it to outside air.', metric: '21.0 °C', x: 50, y: 78 },
  ],
  edges: [
    { from: 'sensor', to: 'controller', label: 'measured temp', polarity: 'neutral' },
    { from: 'controller', to: 'heater', label: 'drive signal', polarity: 'positive' },
    { from: 'heater', to: 'room', label: 'heat flow', polarity: 'positive' },
    { from: 'room', to: 'sensor', label: 'feedback', polarity: 'negative' },
  ],
  views: [
    {
      id: 'steady',
      label: 'Steady state',
      caption: 'Room matches setpoint; heater only offsets gradual heat loss.',
      activeNodes: ['sensor', 'controller'],
      activeEdges: ['sensor->controller'],
      metrics: { sensor: '21.0 °C', controller: '0.0 °C err', heater: '10% power', room: '21.0 °C' },
      kpis: [
        { label: 'Error', value: '0.0 °C' },
        { label: 'Status', value: 'Balanced' },
      ],
    },
    {
      id: 'cold_draft',
      label: 'Cold draft',
      caption: 'Window opens: temperature drops, error spikes, and heater ramps up.',
      activeNodes: ['sensor', 'controller', 'heater', 'room'],
      activeEdges: ['sensor->controller', 'controller->heater', 'heater->room'],
      metrics: { sensor: '17.5 °C', controller: '+3.5 °C err', heater: '95% power', room: '17.5 °C' },
      kpis: [
        { label: 'Error', value: '+3.5 °C' },
        { label: 'Status', value: 'Correcting' },
      ],
    },
  ],
};

class FakeElement {
  constructor(tag) {
    this.tag = tag;
    this.attrs = {};
    this.children = [];
    this.handlers = {};
    this.style = {};
    this.dataset = {};
    this.isConnected = true;
    this.value = '';
  }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  removeAttribute(name) { delete this.attrs[name]; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(name, handler) { this.handlers[name] = handler; }
  get innerHTML() { throw new Error('Renderer must not use innerHTML'); }
  set innerHTML(_) { throw new Error('Renderer must not use innerHTML'); }
  all(tag) { return [...(this.tag === tag ? [this] : []), ...this.children.flatMap((c) => c.all(tag))]; }
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('interactive parameterized scenes and multi-node dashboards (#699)', () => {
  it('compiles and validates parameterized curve expressions while rejecting undeclared or reserved names', () => {
    const fn = compileCurve('a*sin(k*x) + 1', ['a', 'k']);
    expect(fn(0, 0, { a: 2, k: 3 })).toBe(1);
    expect(fn(Math.PI / 2, 0, { a: 2, k: 1 })).toBeCloseTo(3, 5);
    expect(compileCurve('a*sin(x)', [])).toBeNull();
    expect(compileCurve('constructor', ['a'])).toBeNull();

    const valid = validateLessonScene(PARAM_SCENE);
    expect(valid).toEqual(PARAM_SCENE);

    // Reject reserved param name 'x' or 'sin', out-of-range default, or too many params.
    expect(validateLessonScene({ ...PARAM_SCENE, params: [{ name: 'x', label: 'Bad', min: 0, max: 1, step: 0.1, value: 0.5 }] })).toBeNull();
    expect(validateLessonScene({ ...PARAM_SCENE, params: [{ name: 'sin', label: 'Bad', min: 0, max: 1, step: 0.1, value: 0.5 }] })).toBeNull();
    expect(validateLessonScene({ ...PARAM_SCENE, params: [{ name: 'a', label: 'Bad', min: 0, max: 1, step: 0.1, value: 2 }] })).toBeNull();
    expect(validateLessonScene({
      ...PARAM_SCENE,
      params: [
        { name: 'a', label: 'A', min: 0, max: 1, step: 0.1, value: 0.5 },
        { name: 'b', label: 'B', min: 0, max: 1, step: 0.1, value: 0.5 },
        { name: 'c', label: 'C', min: 0, max: 1, step: 0.1, value: 0.5 },
        { name: 'd', label: 'D', min: 0, max: 1, step: 0.1, value: 0.5 },
      ],
    })).toBeNull();
  });

  it('updates curve SVG live when dragging a scene slider and supports Back, speed, progress bar, and scrubber dots without innerHTML', async () => {
    const rafFrames = new Map();
    let nextRaf = 0;
    vi.stubGlobal('document', {
      createElement: (tag) => new FakeElement(tag),
      createElementNS: (_, tag) => new FakeElement(tag),
    });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('requestAnimationFrame', (cb) => { rafFrames.set(++nextRaf, cb); return nextRaf; });
    vi.stubGlobal('cancelAnimationFrame', (id) => { rafFrames.delete(id); });
    const runRaf = (time) => {
      const [id, cb] = rafFrames.entries().next().value;
      rafFrames.delete(id);
      cb(time);
    };

    const { createLessonScene } = await import('../public/lesson-scene.js');
    const root = createLessonScene(PARAM_SCENE);
    const buttons = root.all('button');
    const [play, step, prev, speed, dot0, dot1] = buttons;
    const progressFill = root.all('div').find((d) => d.className === 'scene-progress-fill');
    expect(play.textContent).toBe('Play');
    expect(step.textContent).toBe('Step');
    expect(prev.textContent).toBe('Back');
    expect(speed.textContent).toBe('1×');

    const curvePath = () => root.all('path').find((p) => p.attrs.class.includes('scene-curve')).attrs.d;
    const before = curvePath();
    const [ampSlider] = root.all('input');
    ampSlider.value = '3';
    ampSlider.handlers.input();
    expect(curvePath()).not.toBe(before);
    expect(root.all('output')[0].textContent).toBe('3.0');

    // Playback progress continues past 700ms transition and reaches 100% when finished.
    play.handlers.click();
    runRaf(0);
    runRaf(700);
    const midStep1 = Number.parseInt(progressFill.style.width, 10);
    runRaf(1800);
    const lateStep1 = Number.parseInt(progressFill.style.width, 10);
    expect(lateStep1).toBeGreaterThan(midStep1);
    runRaf(2400); // enters step 2
    runRaf(3100); // p reaches 1 on step 2
    runRaf(4800); // completes step 2
    expect(play.textContent).toBe('Replay');
    expect(progressFill.style.width).toBe('100%');

    // Step forward via dot1, then step back via Back button, and cycle playback speed.
    dot1.handlers.click();
    expect(root.all('figcaption')[0].textContent).toBe(PARAM_SCENE.timeline[1].caption);
    prev.handlers.click();
    expect(root.all('figcaption')[0].textContent).toBe(PARAM_SCENE.timeline[0].caption);
    speed.handlers.click();
    expect(speed.textContent).toBe('1.5×');
    speed.handlers.click();
    expect(speed.textContent).toBe('0.5×');
    dot0.handlers.click();
    expect(prev.disabled).toBe(true);

    // Fine-grained and scientific-notation parameter steps keep full display precision.
    const fineRoot = createLessonScene({
      axes: { x: [-1, 1], y: [-1, 1], grid: false },
      params: [
        { name: 'a', label: 'Fine', min: 0, max: 0.01, step: 0.0001, value: 0.0004 },
        { name: 'b', label: 'Tiny', min: 0, max: 0.01, step: 1e-7, value: 3e-7 },
      ],
      objects: [{ id: 'c', type: 'curve', expression: 'a*x + b' }],
      timeline: [{ type: 'create', target: 'c', caption: 'Fine steps.' }],
    });
    expect(fineRoot.all('output').map((o) => o.textContent)).toEqual(['0.0004', '0.0000003']);
  });

  it('validates multi-node dashboards strictly and rejects broken graphs or invalid fields', () => {
    const clean = validateLessonDashboard({
      ...FEEDBACK_DASHBOARD,
      extraField: 'drop',
      nodes: FEEDBACK_DASHBOARD.nodes.map((n) => ({ ...n, onclick: 'alert(1)' })),
    });
    expect(clean).toEqual(FEEDBACK_DASHBOARD);

    const invalidCases = [
      (d) => { d.nodes = [d.nodes[0]]; }, // < 2 nodes
      (d) => { d.edges = []; }, // < 1 edge
      (d) => { d.edges[0] = { from: 'sensor', to: 'sensor', polarity: 'neutral' }; }, // self-loop
      (d) => { d.edges[0].to = 'missing'; }, // unknown target
      (d) => { d.nodes[0].role = 'script'; }, // invalid role
      (d) => { d.nodes[0].x = 120; }, // out-of-range x
      (d) => { d.views[0].activeNodes = ['missing']; }, // unknown active node
      (d) => { d.views[0].activeEdges = ['sensor->heater']; }, // nonexistent edge
      (d) => { d.views[0].metrics = { missing: '1' }; }, // unknown metric node
      (d) => { d.title = 'line1\nline2'; }, // control char
    ];
    for (const mutate of invalidCases) {
      const copy = structuredClone(FEEDBACK_DASHBOARD);
      mutate(copy);
      expect(validateLessonDashboard(copy)).toBeNull();
    }
  });

  it('renders interactive multi-node dashboard with node inspection, view tabs, and Play walkthrough without innerHTML', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', {
      createElement: (tag) => new FakeElement(tag),
      createElementNS: (_, tag) => new FakeElement(tag),
    });

    const { createLessonDashboard } = await import('../public/lesson-dashboard.js');
    const root = createLessonDashboard(FEEDBACK_DASHBOARD);

    // Initial view is Steady state with 2 KPI tiles.
    const viewBtns = root.all('button').filter((b) => b.className === 'dashboard-view-btn');
    const playBtn = root.all('button').find((b) => b.className === 'dashboard-play-btn');
    expect(viewBtns[0].attrs['aria-pressed']).toBe('true');
    expect(root.all('strong').some((el) => el.textContent === 'Balanced')).toBe(true);

    // Clicking the Heater node selects it and updates the inspector.
    const heaterNode = root.all('g').find((g) => g.attrs['data-node-id'] === 'heater');
    heaterNode.handlers.click();
    expect(root.all('strong').find((el) => el.className === 'dashboard-inspector-name').textContent).toBe('Heater');

    // Switching to Cold draft updates KPIs, caption, and node metrics.
    viewBtns[1].handlers.click();
    expect(viewBtns[1].attrs['aria-pressed']).toBe('true');
    expect(root.all('strong').some((el) => el.textContent === 'Correcting')).toBe(true);
    expect(root.all('p').find((p) => p.className === 'dashboard-caption').textContent).toContain('Window opens');

    // Play walkthrough advances views on interval and stops cleanly when card disconnects.
    playBtn.handlers.click();
    expect(playBtn.textContent).toBe('Pause');
    vi.advanceTimersByTime(2800);
    expect(viewBtns[0].attrs['aria-pressed']).toBe('true');
    root.isConnected = false;
    vi.advanceTimersByTime(2800);
    expect(playBtn.textContent).toBe('Play');
  });

  it('delivers and resumes a validated dashboard visual in lessonTurn on web, and omits it on Telegram or OPENTUTOR_VISUALS=off', async () => {
    const explainer = {
      paragraph: 'Negative feedback pushes a system back toward its setpoint whenever error grows.',
      keyPoints: ['Sensor measures state.', 'Controller computes error.', 'Heater counteracts the drop.'],
    };
    const makeCtx = (visual, surface = 'web') => {
      let saved;
      const generate = vi.fn()
        .mockResolvedValueOnce({ text: JSON.stringify({ diagnostic: 'What keeps room temperature steady?', explainer, visual }) })
        .mockResolvedValue({ text: '<assessment>{"score":0.9}</assessment>Right — the loop reduces error.' });
      const state = {
        readKV: (key) => (key === 'web_lesson:control-systems' ? JSON.parse(saved ?? 'null') : null),
        compareAndSetLesson: (_key, version, next) => {
          if (JSON.parse(saved ?? 'null')?.turnVersion !== version) return false;
          saved = JSON.stringify(next);
          return true;
        },
        getNextLesson: () => ({ lesson: 1, title: 'Feedback Loops' }),
        readCurriculum: () => null,
        readDomainFile: () => null,
        readUser: () => '',
      };
      return {
        turn: (payload) => lessonTurn({ state, skills: new Map(), getAdapter: () => ({ generate }) }, { topicSlug: 'control-systems', ...payload }, { surface }),
      };
    };

    const web = makeCtx({ kind: 'dashboard', dashboard: FEEDBACK_DASHBOARD }, 'web');
    const opened = await web.turn();
    expect(opened.body.visual).toBeUndefined(); // held until Concept Card after diagnostic
    const step1 = await web.turn({ answer: 'A sensor checks the room and drives the heater.' });
    expect(step1.body.visual).toEqual({ kind: 'dashboard', dashboard: FEEDBACK_DASHBOARD });
    const resumed = await web.turn();
    expect(resumed.body).toMatchObject({ resumed: true, visual: { kind: 'dashboard', dashboard: FEEDBACK_DASHBOARD } });

    const tg = makeCtx({ kind: 'dashboard', dashboard: FEEDBACK_DASHBOARD }, 'telegram');
    await tg.turn();
    const tgStep = await tg.turn({ answer: 'A sensor checks the room.' });
    expect(tgStep.body.visual).toBeUndefined();
  });

  it('supports stage click-to-play, live timecode, multi-tone curves, track scrubbing, and slider reset (#705)', async () => {
    const rafFrames = new Map();
    let nextRaf = 0;
    vi.stubGlobal('document', {
      createElement: (tag) => new FakeElement(tag),
      createElementNS: (_, tag) => new FakeElement(tag),
    });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('requestAnimationFrame', (cb) => { rafFrames.set(++nextRaf, cb); return nextRaf; });
    vi.stubGlobal('cancelAnimationFrame', (id) => { rafFrames.delete(id); });

    const { createLessonScene } = await import('../public/lesson-scene.js');
    const root = createLessonScene(PARAM_SCENE);
    const stage = root.all('div').find((d) => d.className === 'scene-stage');
    const track = root.all('div').find((d) => d.className === 'scene-progress-track');
    const timecode = root.all('span').find((s) => s.className === 'scene-timecode');
    const resetBtn = root.all('button').find((b) => b.className === 'scene-params-reset');
    const [ampSlider] = root.all('input');

    // Multi-tone classes distinguish separate objects.
    expect(root.all('path').some((p) => p.attrs.class?.includes('scene-tone-0'))).toBe(true);
    expect(root.all('circle').some((c) => c.attrs.class?.includes('scene-tone-1'))).toBe(true);
    expect(timecode.textContent).toBe('0:00 / 0:05');
    expect(root.attrs['data-playing']).toBe('false');

    // Clicking the stage toggles play/pause.
    stage.handlers.click();
    expect(root.attrs['data-playing']).toBe('true');
    stage.handlers.click();
    expect(root.attrs['data-playing']).toBe('false');

    // Clicking the progress track seeks directly to step 2.
    track.getBoundingClientRect = () => ({ left: 0, width: 200 });
    track.handlers.click({ clientX: 160 });
    expect(root.all('figcaption')[0].textContent).toBe(PARAM_SCENE.timeline[1].caption);

    // Dragging a slider enables Reset, and Reset restores original value and SVG path.
    const curvePath = () => root.all('path').find((p) => p.attrs.class?.includes('scene-curve')).attrs.d;
    const defaultPath = curvePath();
    expect(resetBtn.disabled).toBe(true);
    ampSlider.value = '2.5';
    ampSlider.handlers.input();
    expect(resetBtn.disabled).toBe(false);
    expect(curvePath()).not.toBe(defaultPath);
    resetBtn.handlers.click();
    expect(resetBtn.disabled).toBe(true);
    expect(ampSlider.value).toBe('1');
    expect(curvePath()).toBe(defaultPath);
  });

  it('generates validated interactive scenes, dashboards, or fallback SVGs on demand (#705)', async () => {
    const { generateLessonVisual } = await import('../lib/media/index.js');
    const adapter = { generate: vi.fn() };

    adapter.generate.mockResolvedValueOnce({ text: '```json\n' + JSON.stringify({ kind: 'scene', scene: PARAM_SCENE }) + '\n```' });
    const sceneRes = await generateLessonVisual({ concept: 'Waves', context: 'Sine wave' }, adapter, { timeout: 5000, interactive: true, dashboard: true });
    expect(sceneRes).toEqual({ scene: PARAM_SCENE, alt: PARAM_SCENE.timeline[0].caption });

    adapter.generate.mockResolvedValueOnce({ text: JSON.stringify({ kind: 'dashboard', dashboard: FEEDBACK_DASHBOARD }) });
    const dashRes = await generateLessonVisual({ concept: 'Feedback', context: 'Thermostat' }, adapter, { timeout: 5000, interactive: true, dashboard: true });
    expect(dashRes).toEqual({ dashboard: FEEDBACK_DASHBOARD, alt: FEEDBACK_DASHBOARD.subtitle });

    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><desc>Two waves interfere.</desc><circle cx="10" cy="10" r="4"/></svg>';
    adapter.generate.mockResolvedValueOnce({ text: svg });
    const svgRes = await generateLessonVisual({ concept: 'Waves', context: 'Interference' }, adapter, { timeout: 5000, interactive: true, dashboard: true });
    expect(svgRes).toEqual({ svg, alt: 'Two waves interfere.' });

    adapter.generate.mockResolvedValueOnce({ text: '{"kind":"scene","scene":{"axes":{"x":[1,0],"y":[0,1],"grid":true}}}' });
    expect(await generateLessonVisual({ concept: 'Bad', context: 'Invalid' }, adapter, { timeout: 5000, interactive: true, dashboard: true })).toBeNull();
  });

  it('validates lesson sandboxes strictly and rejects unsafe formulas, reserved names, or out-of-range presets (#715)', () => {
    const valid = {
      title: 'Compound growth',
      subtitle: 'See how rate and time interact.',
      inputs: [
        { name: 'principal', label: 'Principal', min: 100, max: 1000, step: 100, value: 500, unit: '$' },
        { name: 'rate', label: 'Rate', min: 1, max: 15, step: 1, value: 8, unit: '%' },
        { name: 'years', label: 'Years', min: 1, max: 30, step: 1, value: 10, unit: 'yrs' },
      ],
      outputs: [
        { label: 'Compound', expression: 'principal * (1 + rate / 100) ^ years', unit: '$', precision: 0, highlight: true },
        { label: 'Simple', expression: 'principal * (1 + rate / 100 * years)', unit: '$', precision: 0 },
      ],
      presets: [
        { label: 'Conservative', values: { rate: 4, years: 10 } },
      ],
      extraUntrusted: '<script>alert(1)</script>',
    };

    const cleaned = validateLessonSandbox(valid);
    expect(cleaned).not.toBeNull();
    expect(cleaned.extraUntrusted).toBeUndefined();
    expect(cleaned.outputs[0].highlight).toBe(true);

    // Rejects reserved names (x, t, sin), undeclared vars, division by zero at default, out-of-range presets, and JS injection.
    const badCases = [
      (c) => { c.inputs[0].name = 'x'; },
      (c) => { c.inputs[0].name = 'sin'; },
      (c) => { c.outputs[0].expression = 'principal + x'; },
      (c) => { c.outputs[0].expression = 'window.alert(1)'; },
      (c) => { c.outputs[0].expression = '1 / (rate - 8)'; },
      (c) => { c.inputs[0].value = 5000; },
      (c) => { c.presets[0].values = { rate: 99 }; },
      (c) => { c.presets[0].values = { unknown: 1 }; },
      (c) => { c.outputs[0].precision = 8; },
    ];
    for (const mutate of badCases) {
      const copy = structuredClone(valid);
      mutate(copy);
      expect(validateLessonSandbox(copy)).toBeNull();
    }
  });

  it('delivers and generates validated interactive sandboxes on web via lessonTurn and Show me, and omits them on Telegram (#715)', async () => {
    const sandbox = {
      title: 'Ohm’s Law',
      subtitle: 'Adjust voltage and resistance to see live current.',
      inputs: [
        { name: 'volts', label: 'Voltage', min: 1, max: 24, step: 1, value: 12, unit: 'V' },
        { name: 'ohms', label: 'Resistance', min: 1, max: 20, step: 1, value: 4, unit: 'Ω' },
      ],
      outputs: [
        { label: 'Current', expression: 'volts / ohms', unit: 'A', precision: 2, highlight: true },
        { label: 'Power', expression: '(volts ^ 2) / ohms', unit: 'W', precision: 1 },
      ],
      presets: [{ label: 'High resistance', values: { volts: 12, ohms: 12 } }],
    };

    const { generateLessonVisual } = await import('../lib/media/index.js');
    const showAdapter = { generate: vi.fn().mockResolvedValueOnce({ text: JSON.stringify({ kind: 'sandbox', sandbox }) }) };
    const showRes = await generateLessonVisual({ concept: 'Ohms law', context: 'V = IR' }, showAdapter, { timeout: 5000, interactive: true, dashboard: true, sandbox: true });
    expect(showRes).toEqual({ sandbox, alt: sandbox.subtitle });

    const explainer = {
      paragraph: 'Current rises with voltage and drops as resistance increases.',
      keyPoints: ['I = V / R.', 'Power scales with V squared over R.', 'Doubling resistance halves current.'],
    };
    const runTurn = async (surface) => {
      let saved;
      const generate = vi.fn()
        .mockResolvedValueOnce({ text: JSON.stringify({ diagnostic: 'What happens to current if resistance doubles?', explainer, visual: { kind: 'sandbox', sandbox } }) })
        .mockResolvedValue({ text: '<assessment>{"score":0.9}</assessment>Right — current drops in half.' });
      const state = {
        readKV: (key) => (key === 'web_lesson:circuits' ? JSON.parse(saved ?? 'null') : null),
        compareAndSetLesson: (_key, version, next) => {
          if (JSON.parse(saved ?? 'null')?.turnVersion !== version) return false;
          saved = JSON.stringify(next);
          return true;
        },
        getNextLesson: () => ({ lesson: 1, title: 'Ohm’s Law' }),
        readCurriculum: () => null,
        readDomainFile: () => null,
        readUser: () => '',
      };
      const turn = (payload) => lessonTurn({ state, skills: new Map(), getAdapter: () => ({ generate }) }, { topicSlug: 'circuits', ...payload }, { surface });
      await turn();
      return turn({ answer: 'Current gets cut in half.' });
    };

    expect((await runTurn('web')).body.visual).toEqual({ kind: 'sandbox', sandbox });
    expect((await runTurn('telegram')).body.visual).toBeUndefined();
  });

  it('preserves fractional-origin and scientific-notation precision in sandbox slider readouts (#715)', async () => {
    vi.stubGlobal('document', {
      createElement: (tag) => new FakeElement(tag),
    });
    const { createLessonSandbox } = await import('../public/lesson-sandbox.js');
    const root = createLessonSandbox({
      title: 'Rare event probability',
      inputs: [
        { name: 'offset', label: 'Offset', min: 0.05, max: 5.05, step: 1, value: 1.05 },
        { name: 'prior', label: 'Prior', min: 0, max: 0.0001, step: 0.000001, value: 0.000005 },
      ],
      outputs: [
        { label: 'Scaled', expression: 'offset * prior * 1000000', precision: 2 },
      ],
    });
    const readouts = root.all('span').filter((el) => el.className === 'sandbox-control-value').map((el) => el.textContent);
    expect(readouts).toEqual(['1.05', '0.000005']);

    // #715: Sub-1e-9 inputs still distinguish distinct presets and enable Reset cleanly.
    const tinyRoot = createLessonSandbox({
      title: 'Nano scale',
      inputs: [
        { name: 'prior', label: 'Prior', min: 0, max: 1e-9, step: 1e-10, value: 1e-10 },
      ],
      outputs: [
        { label: 'Scaled', expression: 'prior * 1e10', precision: 0 },
      ],
      presets: [
        { label: 'Low', values: { prior: 1e-10 } },
        { label: 'High', values: { prior: 9e-10 } },
      ],
    });
    const [lowBtn, highBtn] = tinyRoot.all('button').filter((b) => b.className === 'sandbox-preset-btn');
    const resetBtn = tinyRoot.all('button').find((b) => b.className === 'sandbox-reset-btn');
    expect(lowBtn.attrs['aria-pressed']).toBe('true');
    expect(highBtn.attrs['aria-pressed']).toBe('false');
    expect(resetBtn.disabled).toBe(true);
    highBtn.handlers.click();
    expect(lowBtn.attrs['aria-pressed']).toBe('false');
    expect(highBtn.attrs['aria-pressed']).toBe('true');
    expect(resetBtn.disabled).toBe(false);

    // #715: Identifiers containing digits + 'e' (e.g. dose1e3) validate, and off-step values snap to step grid.
    const snapped = validateLessonSandbox({
      title: 'Dose response',
      inputs: [
        { name: 'dose1e3', label: 'Dose', min: 0, max: 10, step: 2, value: 3 },
      ],
      outputs: [
        { label: 'Effect', expression: 'dose1e3 * 2', precision: 0 },
      ],
      presets: [
        { label: 'Mid', values: { dose1e3: 5 } },
      ],
    });
    expect(snapped).not.toBeNull();
    expect(snapped.inputs[0].value).toBe(4);
    expect(snapped.presets[0].values.dose1e3).toBe(6);
  });
});



