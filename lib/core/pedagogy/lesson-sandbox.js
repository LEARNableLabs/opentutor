// #715: Inline interactive formula & simulation sandbox validator & planner prompt.
// Reuses the closed mathematical grammar in public/lessons/scene-expression.js
// (zero eval, zero Function, zero executable markup).

import { compileCurve, MAX_EXPRESSION_LENGTH, RESERVED_NAMES } from '../../../public/lessons/scene-expression.js';

const MIN_INPUTS = 1;
const MAX_INPUTS = 4;
const MIN_OUTPUTS = 1;
const MAX_OUTPUTS = 4;
const MAX_PRESETS = 4;

const MAX_TITLE = 80;
const MAX_SUBTITLE = 140;
const MAX_INPUT_LABEL = 32;
const MAX_OUTPUT_LABEL = 36;
const MAX_UNIT = 14;
const MAX_PRESET_LABEL = 28;
const MAX_ABS_VALUE = 1e7;

const NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,23}$/u;
const TOKEN_PATTERN = /[a-zA-Z_][a-zA-Z0-9_]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|\S/gu;
const MATH_FUNCS = new Set(['sin', 'cos', 'tan', 'exp', 'log', 'sqrt', 'abs']);

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const plain = (value, max) => typeof value === 'string' && value.length <= max
  && !/[\x00-\x1f\x7f\u2028\u2029]/u.test(value) && value.trim();

function hasOnlySafeIdentifiers(expression, inputNames) {
  const tokens = expression.match(TOKEN_PATTERN) ?? [];
  for (const token of tokens) {
    if (/^[a-zA-Z_]/u.test(token) && !inputNames.has(token) && !MATH_FUNCS.has(token)) return false;
  }
  return true;
}

function snapToStep(value, min, max, step) {
  const maxSteps = Math.max(0, Math.floor((max - min) / step + 1e-9));
  const steps = Math.max(0, Math.min(maxSteps, Math.round((value - min) / step)));
  const snapped = min + steps * step;
  return Math.min(max, Math.max(min, Number(snapped.toPrecision(12))));
}

function defaultStep(min, max) {
  const span = max - min;
  if (span <= 0) return 1;
  const raw = span / 20;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const scaled = raw / mag;
  const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return Number((nice * mag).toPrecision(6));
}

export function validateLessonSandbox(input) {
  if (!record(input)) return null;
  const title = plain(input.title, MAX_TITLE);
  if (!title) return null;
  const subtitle = input.subtitle == null ? undefined : plain(input.subtitle, MAX_SUBTITLE);
  if (input.subtitle != null && !subtitle) return null;

  if (!Array.isArray(input.inputs) || input.inputs.length < MIN_INPUTS || input.inputs.length > MAX_INPUTS) return null;
  if (!Array.isArray(input.outputs) || input.outputs.length < MIN_OUTPUTS || input.outputs.length > MAX_OUTPUTS) return null;

  const inputs = [];
  const inputMap = new Map();
  const initialValues = {};
  for (const raw of input.inputs) {
    if (!record(raw)) return null;
    const { name, min, max, value } = raw;
    if (typeof name !== 'string' || !NAME_PATTERN.test(name) || RESERVED_NAMES.has(name) || inputMap.has(name)) return null;
    const label = plain(raw.label, MAX_INPUT_LABEL);
    if (!label) return null;
    if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(value)) return null;
    if (Math.abs(min) > MAX_ABS_VALUE || Math.abs(max) > MAX_ABS_VALUE || max <= min) return null;
    if (value < min || value > max) return null;
    const step = raw.step == null ? defaultStep(min, max) : raw.step;
    if (!Number.isFinite(step) || step <= 0 || step > max - min) return null;
    const unit = raw.unit == null ? undefined : plain(raw.unit, MAX_UNIT);
    if (raw.unit != null && !unit) return null;
    const snappedValue = snapToStep(value, min, max, step);

    const cleanInput = {
      name,
      label,
      min,
      max,
      step,
      value: snappedValue,
      ...(unit && { unit }),
    };
    inputMap.set(name, cleanInput);
    initialValues[name] = snappedValue;
    inputs.push(cleanInput);
  }

  const inputNames = new Set(inputMap.keys());
  const paramList = [...inputNames];
  const outputs = [];
  for (const raw of input.outputs) {
    if (!record(raw)) return null;
    const label = plain(raw.label, MAX_OUTPUT_LABEL);
    const expression = plain(raw.expression, MAX_EXPRESSION_LENGTH);
    if (!label || !expression) return null;
    if (!hasOnlySafeIdentifiers(expression, inputNames)) return null;
    const fn = compileCurve(expression, paramList);
    if (!fn) return null;
    const sample = fn(0, 0, initialValues);
    if (typeof sample !== 'number' || !Number.isFinite(sample)) return null;

    const unit = raw.unit == null ? undefined : plain(raw.unit, MAX_UNIT);
    if (raw.unit != null && !unit) return null;
    const precision = raw.precision == null ? 2 : raw.precision;
    if (!Number.isInteger(precision) || precision < 0 || precision > 4) return null;
    const highlight = raw.highlight == null ? undefined : Boolean(raw.highlight);

    outputs.push({
      label,
      expression,
      precision,
      ...(unit && { unit }),
      ...(highlight && { highlight: true }),
    });
  }

  const presets = [];
  if (input.presets != null) {
    if (!Array.isArray(input.presets) || input.presets.length > MAX_PRESETS) return null;
    for (const raw of input.presets) {
      if (!record(raw)) return null;
      const label = plain(raw.label, MAX_PRESET_LABEL);
      if (!label || !record(raw.values)) return null;
      const entries = Object.entries(raw.values);
      if (!entries.length || entries.length > MAX_INPUTS) return null;
      const values = {};
      for (const [key, val] of entries) {
        const spec = inputMap.get(key);
        if (!spec || !Number.isFinite(val) || val < spec.min || val > spec.max) return null;
        values[key] = snapToStep(val, spec.min, spec.max, spec.step);
      }
      presets.push({ label, values });
    }
  }

  return {
    title,
    ...(subtitle && { subtitle }),
    inputs,
    outputs,
    ...(presets.length && { presets }),
  };
}

export const LESSON_SANDBOX_PROMPT = `## Interactive formula & simulation sandbox (#715)
Use a "sandbox" visual when tweaking 1–4 numeric variables immediately illuminates a quantitative tradeoff, formula, payoff, probability update, or physical law (e.g. compound growth, Bayes' rule, expected value, Nash payoff sensitivity, Ohm's law, titration ratios, algorithmic scaling).
Format:
{
  "title": "Short title (<= 80 chars)",
  "subtitle": "Optional one-line prompt inviting experimentation (<= 140 chars)",
  "inputs": [
    { "name": "principal", "label": "Starting amount", "min": 100, "max": 1000, "step": 100, "value": 500, "unit": "$" },
    { "name": "rate", "label": "Annual return", "min": 1, "max": 15, "step": 1, "value": 7, "unit": "%" },
    { "name": "years", "label": "Time horizon", "min": 1, "max": 30, "step": 1, "value": 10, "unit": "yrs" }
  ],
  "outputs": [
    { "label": "Future value", "expression": "principal * (1 + rate / 100) ^ years", "unit": "$", "precision": 0, "highlight": true }
  ],
  "presets": [
    { "label": "Conservative", "values": { "rate": 4, "years": 10 } }
  ]
}
Rules:
- 1–4 inputs (identifier names must not be x, t, or math function names; min < max; value within [min, max]).
- 1–4 outputs; expressions use only +, -, *, /, ^, parentheses, numbers, declared input names, and sin/cos/tan/exp/log/sqrt/abs. Every output must evaluate to a finite number at the default input values.
- Optional 1–4 presets for one-tap contrasting scenarios; every preset key must match a declared input name within [min, max].`;
