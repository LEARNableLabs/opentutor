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

function snapshots(scene) {
  const geometry = (shape) => shape.expression ? { ...shape, evaluate: compileCurve(shape.expression) } : shape;
  const initiallyHidden = new Set(scene.timeline.filter((step) => step.type === 'create').map((step) => step.target));
  const states = new Map(scene.objects.map((object) => [object.id, {
    type: object.type, shape: geometry(object), offset: [0, 0], opacity: Number(!initiallyHidden.has(object.id)),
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

function curvePath(from, to, p, t, [dx, dy], plot, area) {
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
    const y = p === 1 ? to.evaluate(x, t)
      : from === to || p === 0 ? from.evaluate(x, t)
        : mix(from.evaluate(x, t), to.evaluate(x, t), p);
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

function draw({ from, to, highlight }, p, t, plot) {
  const opacity = mix(from.opacity, to.opacity, p);
  if (opacity === 0) return null;

  const offset = mixPair(from.offset, to.offset, p);
  const { shape: a } = from;
  const { shape: b } = to;
  const project = (start, end) => {
    const [x, y] = mixPair(start, end, p);
    return [plot.px(x + offset[0]), plot.py(y + offset[1])];
  };
  const attrs = { class: `scene-object scene-${from.type}${highlight ? ' scene-highlight' : ''}`, opacity };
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
      return svg('path', { ...attrs, d: curvePath(a, b, p, t, offset, plot, from.type === 'area') });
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

export function createLessonScene(scene) {
  const card = document.createElement('figure');
  card.className = 'lesson-scene';
  const chart = plot(scene.axes);
  const caption = document.createElement('figcaption');
  caption.setAttribute('aria-live', 'polite');
  const controls = document.createElement('div');
  controls.className = 'scene-controls';
  const play = document.createElement('button');
  const step = document.createElement('button');
  play.type = step.type = 'button';
  step.textContent = 'Step';
  step.setAttribute('aria-label', 'Next diagram step');
  controls.append(play, step);
  card.append(chart.viewport, caption, controls);

  const frames = snapshots(scene);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0;
  let elapsed = STEP_MS;
  let preview = true;
  let request;
  let last;
  let renderedIndex;
  let renderedProgress;
  const atEnd = () => index === frames.length - 1 && elapsed === STEP_MS;

  function render() {
    const p = reducedMotion.matches ? 1 : Math.min(elapsed / TRANSITION_MS, 1);
    if (index === renderedIndex && p === renderedProgress) return;
    renderedIndex = index;
    renderedProgress = p;
    const t = (index + p) / frames.length;
    chart.objects.replaceChildren(...frames[index].map((object) => draw(object, p, t, chart)).filter(Boolean));
  }

  function updateControls() {
    play.textContent = request ? 'Pause' : atEnd() && !preview ? 'Replay' : 'Play';
    step.disabled = atEnd();
    const text = scene.timeline[index].caption;
    if (caption.textContent !== text) caption.textContent = text;
  }

  function pause() {
    if (request) cancelAnimationFrame(request);
    request = last = undefined;
    updateControls();
  }

  function tick(time) {
    // #287: A lesson can be replaced while playing. Stop when its card leaves the page.
    if (!card.isConnected) return pause();
    elapsed = Math.min(elapsed + (time - (last ?? time)), STEP_MS);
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

  play.addEventListener('click', () => {
    if (request) return pause();
    if (preview || atEnd()) {
      index = elapsed = 0;
      preview = false;
      render();
    }
    request = requestAnimationFrame(tick);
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
  render();
  updateControls();
  return card;
}
