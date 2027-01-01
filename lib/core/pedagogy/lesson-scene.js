import { compileCurve, MAX_EXPRESSION_LENGTH, RESERVED_NAMES } from '../../../public/lessons/scene-expression.js';

const MAX_OBJECTS = 40;
const MAX_STEPS = 12;
const MAX_POINTS = 24;
const MAX_PARAMS = 3;
const MAX_COORDINATE = 1000;
const MIN_SPAN = 0.001;
const MAX_LABEL = 120;
const MAX_PARAM_LABEL = 40;
const MAX_CAPTION = 160;

// #699: Interactive code-driven visuals (animated scenes & multi-node dashboards) are enabled
// across web lessons by default; set OPENTUTOR_VISUALS=off to disable.
export function scenePilotEnabled() {
  return process.env.OPENTUTOR_VISUALS !== 'off';
}

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const coordinate = (value) => Number.isFinite(value) && Math.abs(value) <= MAX_COORDINATE;
const pair = (value) => Array.isArray(value) && value.length === 2
  && coordinate(value[0]) && coordinate(value[1]) && [value[0], value[1]];
function range(value) {
  const bounds = pair(value);
  return bounds && bounds[1] - bounds[0] >= MIN_SPAN && bounds;
}
const text = (value, max) => typeof value === 'string' && value.length <= max
  && !/[\x00-\x1f\x7f\u2028\u2029]/u.test(value) && value.trim();

function validateParams(input) {
  if (input == null) return [];
  if (!Array.isArray(input) || input.length > MAX_PARAMS) return null;
  const seen = new Set();
  const params = [];
  for (const raw of input) {
    if (!record(raw)) return null;
    const { name, min, max, step, value } = raw;
    const label = text(raw.label, MAX_PARAM_LABEL);
    if (typeof name !== 'string' || !/^[a-z][a-z0-9_]{0,11}$/u.test(name) || RESERVED_NAMES.has(name) || seen.has(name)) return null;
    if (!label || !coordinate(min) || !coordinate(max) || max - min < MIN_SPAN) return null;
    if (!Number.isFinite(step) || step <= 0 || step > max - min) return null;
    if (!Number.isFinite(value) || value < min || value > max) return null;
    seen.add(name);
    params.push({ name, label, min, max, step, value });
  }
  return params;
}

function geometry(type, value, paramNames = []) {
  if (!record(value)) return null;
  switch (type) {
    case 'point': {
      const at = pair(value.at);
      return at && { at };
    }
    case 'label': {
      const at = pair(value.at);
      const label = text(value.text, MAX_LABEL);
      return at && label && { at, text: label };
    }
    case 'vector':
    case 'line':
    case 'arrow': {
      const from = pair(value.from);
      const to = pair(value.to);
      return from && to && { from, to };
    }
    case 'polygon': {
      if (!Array.isArray(value.points) || value.points.length < 3 || value.points.length > MAX_POINTS) return null;
      const points = Array.from(value.points, pair);
      return points.every(Boolean) && { points };
    }
    case 'curve':
      return compileCurve(value.expression, paramNames) && { expression: value.expression };
    case 'area': {
      const bounds = range(value.range);
      return bounds && coordinate(value.baseline) && compileCurve(value.expression, paramNames)
        && { expression: value.expression, range: bounds, baseline: value.baseline };
    }
    default:
      return null;
  }
}

// #287, #699: Rebuild every record from allowed fields. Bad geometry, invalid slider params,
// or a broken timeline drops the entire diagram so the captions still match every frame.
export function validateLessonScene(input) {
  if (!record(input) || !record(input.axes)) return null;
  const x = range(input.axes.x);
  const y = range(input.axes.y);
  const { grid } = input.axes;
  if (!x || !y || typeof grid !== 'boolean') return null;
  const params = validateParams(input.params);
  if (!params) return null;
  const paramNames = params.map((p) => p.name);
  if (!Array.isArray(input.objects) || input.objects.length < 1 || input.objects.length > MAX_OBJECTS
    || !Array.isArray(input.timeline) || input.timeline.length < 1 || input.timeline.length > MAX_STEPS) return null;

  const byId = new Map();
  for (const object of input.objects) {
    if (!record(object)) return null;
    const { id, type } = object;
    if (typeof id !== 'string' || !/^[a-zA-Z][\w-]{0,23}$/u.test(id) || byId.has(id)) return null;
    const shape = geometry(type, object, paramNames);
    if (!shape) return null;
    byId.set(id, { id, type, ...shape });
  }

  const timeline = [];
  for (const step of input.timeline) {
    if (!record(step)) return null;
    const { type, target } = step;
    const object = byId.get(target);
    const caption = text(step.caption, MAX_CAPTION);
    if (!object || !caption) return null;
    const common = { type, target, caption };
    switch (type) {
      case 'create':
      case 'fade':
      case 'highlight':
        timeline.push(common);
        break;
      case 'move': {
        const by = pair(step.by);
        if (!by) return null;
        timeline.push({ ...common, by });
        break;
      }
      case 'transform': {
        const to = geometry(object.type, step.to, paramNames);
        if (!to || (to.points && to.points.length !== object.points.length)) return null;
        timeline.push({ ...common, to });
        break;
      }
      default:
        return null;
    }
  }
  return { axes: { x, y, grid }, ...(params.length && { params }), objects: [...byId.values()], timeline };
}

export const LESSON_SCENE_PROMPT = `## Interactive code video & animated diagram (#287, #699)
Use a "scene" visual when motion, curves, vectors, geometry, or manipulating a live parameter makes the mechanism click. Keep it focused, check the maths, and make each caption describe the visible change in plain text so it can stand alone.
Scene fields:
- axes: { "x":[min,max], "y":[min,max], "grid":true }. Coordinates are finite numbers between -${MAX_COORDINATE} and ${MAX_COORDINATE}. Ranges ascend with a span of at least ${MIN_SPAN}.
- params (optional): 1 to ${MAX_PARAMS} interactive sliders the student can drag in real time, each { "name":"a", "label":"Amplitude", "min":0.5, "max":3, "step":0.1, "value":1 }. Names are lowercase letters (not x, t, or math function names). Reference them directly in curve/area expressions (e.g. "a*sin(k*x+t)").
- objects: 1 to ${MAX_OBJECTS}, each with a unique id (starts with a letter, up to 24 letters, digits, underscores or hyphens) and type. Coordinates are [x,y] pairs.
  - point: at
  - vector, line, arrow: from, to
  - polygon: points (3 to ${MAX_POINTS} pairs)
  - label: at, text (at most ${MAX_LABEL} characters)
  - curve: expression (plotted across the x axis range)
  - area: expression, range ([min,max] on x), baseline (y value)
- Expressions are at most ${MAX_EXPRESSION_LENGTH} characters. Use numbers, x, t (animation progress from 0 to 1), declared param names, parentheses, + - * / ^, and sin cos tan exp log sqrt abs, e.g. "a*sin(x)+t". Write multiplication explicitly.
- timeline: 1 to ${MAX_STEPS} steps. Each has type, target (object id) and a one-line caption of at most ${MAX_CAPTION} characters. Use create to reveal an object (objects with no create start visible), fade to hide it, move with by: [dx,dy], transform with to: { ...new geometry fields for the same type } (polygons keep their point count), or highlight to emphasize it for that step.`;
