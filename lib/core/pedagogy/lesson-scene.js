import { compileCurve, MAX_EXPRESSION_LENGTH } from '../../../public/lessons/scene-expression.js';

const PILOT_TOPICS = new Set(['probability-theory', 'nonlinear-dynamics-and-chaos', 'classical-mechanics']);
const MAX_OBJECTS = 40;
const MAX_STEPS = 12;
const MAX_POINTS = 24;
const MAX_COORDINATE = 1000;
const MIN_SPAN = 0.001;
const MAX_LABEL = 120;
const MAX_CAPTION = 160;

export function scenePilotEnabled(topicSlug) {
  return process.env.OPENTUTOR_VISUALS === 'scene' && PILOT_TOPICS.has(topicSlug);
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

function geometry(type, value) {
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
      return compileCurve(value.expression) && { expression: value.expression };
    case 'area': {
      const bounds = range(value.range);
      return bounds && coordinate(value.baseline) && compileCurve(value.expression)
        && { expression: value.expression, range: bounds, baseline: value.baseline };
    }
    default:
      return null;
  }
}

// #287: Rebuild every record from allowed fields. Bad geometry or a broken
// timeline drops the entire diagram so the captions still match every frame.
export function validateLessonScene(input) {
  if (!record(input) || !record(input.axes)) return null;
  const x = range(input.axes.x);
  const y = range(input.axes.y);
  const { grid } = input.axes;
  if (!x || !y || typeof grid !== 'boolean') return null;
  if (!Array.isArray(input.objects) || input.objects.length < 1 || input.objects.length > MAX_OBJECTS
    || !Array.isArray(input.timeline) || input.timeline.length < 1 || input.timeline.length > MAX_STEPS) return null;

  const byId = new Map();
  for (const object of input.objects) {
    if (!record(object)) return null;
    const { id, type } = object;
    if (typeof id !== 'string' || !/^[a-zA-Z][\w-]{0,23}$/u.test(id) || byId.has(id)) return null;
    const shape = geometry(type, object);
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
        const to = geometry(object.type, step.to);
        if (!to || (to.points && to.points.length !== object.points.length)) return null;
        timeline.push({ ...common, to });
        break;
      }
      default:
        return null;
    }
  }
  return { axes: { x, y, grid }, objects: [...byId.values()], timeline };
}

export const LESSON_SCENE_PROMPT = `## Animated diagram (#287)
Use a scene only when motion or a sequence of changes makes the concept clearer. Keep it small, check the maths, and make each caption describe the visible change in plain text so it can stand alone.
Scene fields:
- axes: { "x":[min,max], "y":[min,max], "grid":true }. Coordinates are finite numbers between -${MAX_COORDINATE} and ${MAX_COORDINATE}. Ranges ascend with a span of at least ${MIN_SPAN}.
- objects: 1 to ${MAX_OBJECTS}, each with a unique id (starts with a letter, up to 24 letters, digits, underscores or hyphens) and type. Coordinates are [x,y] pairs.
  - point: at
  - vector, line, arrow: from, to
  - polygon: points (3 to ${MAX_POINTS} pairs)
  - label: at, text (at most ${MAX_LABEL} characters)
  - curve: expression (plotted across the x axis range)
  - area: expression, range ([min,max] on x), baseline (y value)
- Expressions are at most ${MAX_EXPRESSION_LENGTH} characters. Use numbers, x, t (lesson animation progress from 0 to 1), parentheses, + - * / ^, and sin cos tan exp log sqrt abs, e.g. "sin(x)+t". Write multiplication explicitly.
- timeline: 1 to ${MAX_STEPS} steps. Each has type, target (object id) and a one-line caption of at most ${MAX_CAPTION} characters. Use create to reveal an object (objects with no create start visible), fade to hide it, move with by: [dx,dy], transform with to: { ...new geometry fields for the same type } (polygons keep their point count), or highlight to emphasize it for that step.`;
