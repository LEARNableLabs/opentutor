import { compileCurve } from './lessons/scene-expression.js';

const SVG = 'http://www.w3.org/2000/svg';
const WIDTH = 560;
const HEIGHT = 320;
const STEP_MS = 2400;
const TRANSITION_MS = 700;
// #287: Halvings of one sample interval, and extra samples for a whole curve.
const MAX_REFINE_DEPTH = 24;
const MAX_REFINE_SAMPLES = 2000;
const mix = (from, to, p) => from + (to - from) * p;
const mixPair = (from, to, p) => [mix(from[0], to[0], p), mix(from[1], to[1], p)];

function svg(tag, attrs) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
}

function plot({ x, y, grid }) {
  // #287: Equal scales keep angles and vector lengths meaningful.
  const scale = Math.min(WIDTH / (x[1] - x[0]), HEIGHT / (y[1] - y[0]));
  const width = (x[1] - x[0]) * scale;
  const height = (y[1] - y[0]) * scale;
  const px = (value) => (value - x[0]) * scale;
  const py = (value) => (y[1] - value) * scale;
  const viewport = svg('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, 'aria-hidden': 'true' });
  const surface = svg('svg', {
    x: (WIDTH - width) / 2, y: (HEIGHT - height) / 2, width, height, overflow: 'hidden',
  });
  const objects = svg('g', {});
  viewport.append(surface);
  surface.append(svg('rect', { width, height, class: 'scene-background' }));

  function rules(bounds, line) {
    if (grid) {
      const ideal = (bounds[1] - bounds[0]) / 8;
      const magnitude = 10 ** Math.floor(Math.log10(ideal));
      const interval = magnitude * ([1, 2, 5, 10].find((unit) => unit * magnitude >= ideal) ?? 10);
      for (let i = Math.ceil(bounds[0] / interval); i <= Math.floor(bounds[1] / interval); i++) {
        if (i !== 0) surface.append(svg('line', { ...line(i * interval), class: 'scene-grid' }));
      }
    }
    if (bounds[0] <= 0 && bounds[1] >= 0) surface.append(svg('line', { ...line(0), class: 'scene-axis' }));
  }
  rules(x, (value) => ({ x1: px(value), y1: 0, x2: px(value), y2: height }));
  rules(y, (value) => ({ x1: 0, y1: py(value), x2: width, y2: py(value) }));
  surface.append(objects);
  return { viewport, objects, px, py, x, height };
}

function snapshots(scene, paramNames = []) {
  const geometry = (shape) => shape.expression ? { ...shape, evaluate: compileCurve(shape.expression, paramNames) } : shape;
  const initiallyHidden = new Set(scene.timeline.filter((step) => step.type === 'create').map((step) => step.target));
  let toneCursor = 0;
  const states = new Map(scene.objects.map((object) => [object.id, {
    type: object.type,
    tone: object.type === 'label' ? 0 : toneCursor++ % 4,
    shape: geometry(object),
    offset: [0, 0],
    opacity: Number(!initiallyHidden.has(object.id)),
  }]));

  return scene.timeline.map((step) => {
    const before = states.get(step.target);
    const after = { ...before };
    if (step.type === 'create') after.opacity = 1;
    if (step.type === 'fade') after.opacity = 0;
    if (step.type === 'move') after.offset = before.offset.map((value, i) => value + step.by[i]);
    if (step.type === 'transform') after.shape = geometry(step.to);
    const frame = [...states.values()].map((object) => ({
      from: object,
      to: object === before ? after : object,
      highlight: object === before && step.type === 'highlight',
    }));
    states.set(step.target, after);
    return frame;
  });
}

function curvePath(from, to, p, t, [dx, dy], plot, area, params) {
  const bounds = area ? mixPair(from.range, to.range, p) : plot.x.map((value) => value - dx);
  const left = Math.max(bounds[0], plot.x[0] - dx);
  const right = Math.min(bounds[1], plot.x[1] - dx);
  if (left >= right) return '';
  const baseline = area ? plot.py(mix(from.baseline, to.baseline, p) + dy) : 0;
  let first;
  let previous;
  let path = '';
  const limit = plot.height * 8;
  // -1 above the viewport, 1 below it, 0 inside.
  const side = (py) => Number(py > plot.height) - Number(py < 0);

  function close() {
    if (area && previous) path += `V${baseline}H${first}Z`;
    previous = undefined;
  }

  function sample(x) {
    const y = p === 1 ? to.evaluate(x, t, params)
      : from === to || p === 0 ? from.evaluate(x, t, params)
        : mix(from.evaluate(x, t, params), to.evaluate(x, t, params), p);
    const py = plot.py(y + dy);
    // #287: An area stays visible when its curve leaves the view, so keep
    // those samples at a bounded height. NaN passes through as undefined.
    return { x, point: [plot.px(x + dx), area ? Math.max(-limit, Math.min(limit, py)) : py] };
  }

  function add({ point }) {
    // #287: Split at undefined samples and jumps across the viewport so poles
    // do not acquire a spurious connecting line or shaded strip.
    if (!Number.isFinite(point[1]) || Math.abs(point[1]) > limit) return close();
    const jumped = previous && Math.abs(previous[1] - point[1]) > plot.height;
    // A jump on one side of the view is out of sight and the fill continues.
    const unseen = area && jumped && side(point[1]) !== 0 && side(point[1]) === side(previous[1]);
    if (jumped && !unseen) close();
    if (!previous) first = point[0];
    path += `${previous ? 'L' : 'M'}${point.map((value) => value.toFixed(2)).join(',')}`;
    previous = point;
  }

  // #287: A steep curve can also jump that far between samples. Halve such an
  // interval where it can cross the viewport; a real break survives the limit.
  let spare = MAX_REFINE_SAMPLES;
  function extend(start, end, depth) {
    const a = start.point[1];
    const b = end.point[1];
    const outside = side(a) !== 0 && side(a) === side(b);
    if (depth && spare && !outside && Number.isFinite(a - b) && Math.abs(a - b) > plot.height) {
      spare--;
      const middle = sample((start.x + end.x) / 2);
      extend(start, middle, depth - 1);
      extend(middle, end, depth - 1);
    } else add(end);
  }

  let last = sample(left);
  add(last);
  for (let i = 1; i <= 160; i++) {
    const next = sample(mix(left, right, i / 160));
    extend(last, next, MAX_REFINE_DEPTH);
    last = next;
  }
  close();
  return path;
}

function draw({ from, to, highlight }, p, t, plot, params) {
  const opacity = mix(from.opacity, to.opacity, p);
  if (opacity === 0) return null;

  const offset = mixPair(from.offset, to.offset, p);
  const { shape: a } = from;
  const { shape: b } = to;
  const project = (start, end) => {
    const [x, y] = mixPair(start, end, p);
    return [plot.px(x + offset[0]), plot.py(y + offset[1])];
  };
  const toneClass = from.type === 'label' ? '' : ` scene-tone-${from.tone}`;
  const attrs = { class: `scene-object scene-${from.type}${toneClass}${highlight ? ' scene-highlight' : ''}`, opacity };
  switch (from.type) {
    case 'point': {
      const [cx, cy] = project(a.at, b.at);
      return svg('circle', { ...attrs, cx, cy, r: 5 });
    }
    case 'label': {
      const [x, y] = project(a.at, b.at);
      const label = svg('text', { ...attrs, x, y });
      // #287: Model-written labels and captions are text even when they contain markup.
      label.textContent = p === 1 ? b.text : a.text;
      return label;
    }
    case 'polygon':
      return svg('polygon', { ...attrs, points: a.points.map((point, i) => project(point, b.points[i]).join(',')).join(' ') });
    case 'curve':
    case 'area':
      return svg('path', { ...attrs, d: curvePath(a, b, p, t, offset, plot, from.type === 'area', params) });
    case 'line':
    case 'vector':
    case 'arrow': {
      const [x1, y1] = project(a.from, b.from);
      const [x2, y2] = project(a.to, b.to);
      const length = Math.hypot(x2 - x1, y2 - y1);
      let d = `M${x1},${y1}L${x2},${y2}`;
      if (from.type !== 'line' && length > 0) {
        const head = Math.min(10, length / 2);
        const ux = (x2 - x1) / length * head;
        const uy = (y2 - y1) / length * head;
        d += `M${x2 - ux + uy / 2},${y2 - uy - ux / 2}L${x2},${y2}L${x2 - ux - uy / 2},${y2 - uy + ux / 2}`;
      }
      return svg('path', { ...attrs, d });
    }
    default:
      return null;
  }
}

const SPEEDS = [1, 1.5, 0.5];

function stepDecimals(step) {
  const [mantissa, expPart] = String(step).toLowerCase().split('e');
  const frac = mantissa.includes('.') ? mantissa.split('.')[1].length : 0;
  const exp = expPart ? Number.parseInt(expPart, 10) : 0;
  return Math.max(0, Math.min(20, frac - exp));
}

function formatParamValue(value, step) {
  return Number(value).toFixed(stepDecimals(step));
}

function formatTimecode(ms) {
  const secs = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function createLessonScene(scene) {
  const card = document.createElement('figure');
  card.className = 'lesson-scene';
  card.setAttribute('data-playing', 'false');
  const chart = plot(scene.axes);
  const caption = document.createElement('figcaption');
  caption.setAttribute('aria-live', 'polite');

  const paramDefs = Array.isArray(scene.params) ? scene.params : [];
  const paramNames = paramDefs.map((p) => p.name);
  const paramValues = Object.fromEntries(paramDefs.map((p) => [p.name, p.value]));
  const frames = snapshots(scene, paramNames);
  const totalMs = frames.length * STEP_MS;

  // #705: Video-style stage wrapper with badge, live timecode, and click-to-play overlay.
  const stage = document.createElement('div');
  stage.className = 'scene-stage';
  const stageBar = document.createElement('div');
  stageBar.className = 'scene-stage-bar';
  stageBar.setAttribute('aria-hidden', 'true');
  const badge = document.createElement('span');
  badge.className = 'scene-badge';
  badge.textContent = paramDefs.length ? 'Mini video · Interactive' : 'Mini video';
  const timecode = document.createElement('span');
  timecode.className = 'scene-timecode';
  stageBar.append(badge, timecode);

  const playOverlay = document.createElement('span');
  playOverlay.className = 'scene-play-overlay';
  playOverlay.setAttribute('aria-hidden', 'true');
  const playGlyph = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'scene-play-svg' });
  playGlyph.append(svg('path', { d: 'M8 5.5v13l10.5-6.5z', class: 'scene-play-icon' }));
  playOverlay.append(playGlyph);
  stage.append(chart.viewport, stageBar, playOverlay);

  // #287: Keep Play and Step as the first two buttons in DOM order.
  const controls = document.createElement('div');
  controls.className = 'scene-controls';
  const play = document.createElement('button');
  const step = document.createElement('button');
  const prev = document.createElement('button');
  const speedBtn = document.createElement('button');
  const counter = document.createElement('span');
  play.type = step.type = prev.type = speedBtn.type = 'button';
  step.textContent = 'Step';
  step.setAttribute('aria-label', 'Next diagram step');
  prev.textContent = 'Back';
  prev.setAttribute('aria-label', 'Previous diagram step');
  prev.className = 'scene-btn-secondary';
  speedBtn.textContent = '1×';
  speedBtn.setAttribute('aria-label', 'Playback speed');
  speedBtn.className = 'scene-btn-secondary';
  counter.className = 'scene-counter';
  controls.append(play, step, prev, speedBtn, counter);

  // #699, #705: Code-video progress track (click to scrub) and clickable step scrubber dots.
  const timelineWrap = document.createElement('div');
  timelineWrap.className = 'scene-timeline';
  const progressTrack = document.createElement('div');
  progressTrack.className = 'scene-progress-track';
  const progressFill = document.createElement('div');
  progressFill.className = 'scene-progress-fill';
  progressTrack.append(progressFill);
  const dots = document.createElement('div');
  dots.className = 'scene-dots';
  dots.setAttribute('role', 'group');
  dots.setAttribute('aria-label', 'Animation steps');
  const dotButtons = frames.map((_, i) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'scene-dot';
    dot.setAttribute('aria-label', `Step ${i + 1} of ${frames.length}`);
    dot.addEventListener('click', () => {
      pause();
      index = i;
      elapsed = STEP_MS;
      preview = false;
      render(true);
      updateControls();
    });
    dots.append(dot);
    return dot;
  });
  timelineWrap.append(progressTrack);
  if (frames.length > 1) timelineWrap.append(dots);

  card.append(stage, caption, controls, timelineWrap);

  if (paramDefs.length) {
    const panel = document.createElement('div');
    panel.className = 'scene-params';
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', 'Interactive parameters');
    const panelHead = document.createElement('div');
    panelHead.className = 'scene-params-head';
    const panelTitle = document.createElement('span');
    panelTitle.className = 'scene-params-title';
    panelTitle.textContent = 'Explore parameters';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'scene-params-reset';
    resetBtn.textContent = 'Reset';
    resetBtn.disabled = true;
    panelHead.append(panelTitle, resetBtn);

    const grid = document.createElement('div');
    grid.className = 'scene-params-grid';
    const sliderBindings = [];
    const syncResetState = () => {
      const dirty = paramDefs.some((def) => paramValues[def.name] !== def.value);
      resetBtn.disabled = !dirty;
    };

    for (const def of paramDefs) {
      const row = document.createElement('label');
      row.className = 'scene-param';
      const head = document.createElement('span');
      head.className = 'scene-param-head';
      const nameEl = document.createElement('span');
      nameEl.className = 'scene-param-label';
      nameEl.textContent = def.label;
      const valueEl = document.createElement('output');
      valueEl.className = 'scene-param-value';
      valueEl.textContent = formatParamValue(def.value, def.step);
      head.append(nameEl, valueEl);

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'scene-param-slider';
      slider.setAttribute('min', String(def.min));
      slider.setAttribute('max', String(def.max));
      slider.setAttribute('step', String(def.step));
      slider.setAttribute('value', String(def.value));
      slider.value = String(def.value);
      slider.setAttribute('aria-label', def.label);
      slider.addEventListener('input', () => {
        const next = Number(slider.value);
        if (!Number.isFinite(next)) return;
        paramValues[def.name] = Math.min(def.max, Math.max(def.min, next));
        valueEl.textContent = formatParamValue(paramValues[def.name], def.step);
        syncResetState();
        render(true);
      });
      sliderBindings.push({ def, slider, valueEl });
      row.append(head, slider);
      grid.append(row);
    }

    resetBtn.addEventListener('click', () => {
      for (const { def, slider, valueEl } of sliderBindings) {
        paramValues[def.name] = def.value;
        slider.value = String(def.value);
        valueEl.textContent = formatParamValue(def.value, def.step);
      }
      syncResetState();
      render(true);
    });

    panel.append(panelHead, grid);
    card.append(panel);
  }

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0;
  let elapsed = STEP_MS;
  let preview = true;
  let speedIndex = 0;
  let request;
  let last;
  let renderedIndex;
  let renderedProgress;
  const atEnd = () => index === frames.length - 1 && elapsed === STEP_MS;

  function render(force = false) {
    const currentMs = preview ? 0 : index * STEP_MS + elapsed;
    const pct = Math.min(100, Math.max(0, Math.round(((index + elapsed / STEP_MS) / frames.length) * 100)));
    progressFill.style.width = `${pct}%`;
    timecode.textContent = `${formatTimecode(currentMs)} / ${formatTimecode(totalMs)}`;
    const p = reducedMotion.matches ? 1 : Math.min(elapsed / TRANSITION_MS, 1);
    if (!force && index === renderedIndex && p === renderedProgress) return;
    renderedIndex = index;
    renderedProgress = p;
    const t = (index + p) / frames.length;
    chart.objects.replaceChildren(...frames[index].map((object) => draw(object, p, t, chart, paramValues)).filter(Boolean));
  }

  function updateControls() {
    card.setAttribute('data-playing', request ? 'true' : 'false');
    play.textContent = request ? 'Pause' : atEnd() && !preview ? 'Replay' : 'Play';
    step.disabled = atEnd();
    prev.disabled = index === 0;
    counter.textContent = `${index + 1} / ${frames.length}`;
    speedBtn.textContent = `${SPEEDS[speedIndex]}×`;
    dotButtons.forEach((dot, i) => {
      if (i === index) dot.setAttribute('aria-current', 'step');
      else dot.removeAttribute?.('aria-current');
      dot.className = `scene-dot${i === index ? ' is-active' : i < index ? ' is-past' : ''}`;
    });
    const text = scene.timeline[index].caption;
    if (caption.textContent !== text) caption.textContent = text;
  }

  function pause() {
    if (request) cancelAnimationFrame(request);
    request = last = undefined;
    updateControls();
  }

  function togglePlay() {
    if (request) return pause();
    if (preview || atEnd()) {
      index = elapsed = 0;
      preview = false;
      render();
    }
    request = requestAnimationFrame(tick);
    updateControls();
  }

  function tick(time) {
    // #287: A lesson can be replaced while playing. Stop when its card leaves the page.
    if (!card.isConnected) return pause();
    const delta = (time - (last ?? time)) * SPEEDS[speedIndex];
    elapsed = Math.min(elapsed + delta, STEP_MS);
    last = time;
    if (elapsed === STEP_MS && !atEnd()) {
      index++;
      elapsed = 0;
    }
    render();
    if (atEnd()) return pause();
    request = requestAnimationFrame(tick);
    updateControls();
  }

  play.addEventListener('click', togglePlay);
  stage.addEventListener('click', togglePlay);
  progressTrack.addEventListener('click', (event) => {
    if (typeof progressTrack.getBoundingClientRect !== 'function') return;
    const rect = progressTrack.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const position = ratio * frames.length;
    pause();
    index = Math.min(frames.length - 1, Math.floor(position));
    const frac = position - index;
    elapsed = reducedMotion.matches || ratio >= 1 ? STEP_MS : Math.round(frac * STEP_MS);
    preview = false;
    render(true);
    updateControls();
  });
  step.addEventListener('click', () => {
    pause();
    // #287: Reduced motion shows each frame complete as soon as it starts.
    if ((reducedMotion.matches || elapsed >= TRANSITION_MS) && index < frames.length - 1) index++;
    elapsed = STEP_MS;
    preview = false;
    render();
    updateControls();
  });
  prev.addEventListener('click', () => {
    pause();
    if (index > 0) index--;
    elapsed = STEP_MS;
    preview = false;
    render(true);
    updateControls();
  });
  speedBtn.addEventListener('click', () => {
    speedIndex = (speedIndex + 1) % SPEEDS.length;
    updateControls();
  });
  render();
  updateControls();
  return card;
}
