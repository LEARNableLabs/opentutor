// #715: Lazy-loaded inline interactive formula & simulation sandbox renderer.
// Pure DOM (zero innerHTML), closed-grammar expression evaluation via scene-expression.js.

import { compileCurve } from './lessons/scene-expression.js';

function decimalPlaces(num) {
  if (!Number.isFinite(num) || Number.isInteger(num)) return 0;
  const clean = Number(num.toPrecision(12));
  const [mantissa, expPart] = clean.toString().toLowerCase().split('e');
  const frac = mantissa.includes('.') ? mantissa.split('.')[1].length : 0;
  const exp = expPart ? Number.parseInt(expPart, 10) : 0;
  return Math.max(0, Math.min(10, frac - exp));
}

function formatNumber(value, precision = 2, maxPrecision = precision) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const normalized = Math.abs(value) < 1e-15 ? 0 : Number(value.toPrecision(12));
  const minDigits = Math.max(0, Math.min(10, precision));
  const maxDigits = Math.max(minDigits, Math.min(10, maxPrecision));
  if (normalized !== 0 && Math.abs(normalized) < 10 ** (-maxDigits)) {
    return normalized.toExponential(2);
  }
  try {
    return normalized.toLocaleString('en-US', {
      minimumFractionDigits: minDigits,
      maximumFractionDigits: maxDigits,
    });
  } catch {
    return normalized.toFixed(maxDigits);
  }
}

function formatWithUnit(value, unit, precision = 2, maxPrecision = precision) {
  const num = formatNumber(value, precision, maxPrecision);
  if (num === '—' || !unit) return num;
  if (unit === '$' || unit === '€' || unit === '£') {
    return value < 0 ? `-${unit}${formatNumber(Math.abs(value), precision, maxPrecision)}` : `${unit}${num}`;
  }
  if (unit === '%' || unit === '°' || unit === '°C' || unit === '°F') return `${num}${unit}`;
  return `${num} ${unit}`;
}

function inputPrecision(spec) {
  return Math.max(decimalPlaces(spec.step), decimalPlaces(spec.min), decimalPlaces(spec.value));
}

export function createLessonSandbox(sandbox) {
  const figure = document.createElement('figure');
  figure.className = 'lesson-sandbox';
  figure.setAttribute('aria-label', sandbox.title || 'Interactive sandbox');

  const inputSpecs = Array.isArray(sandbox.inputs) ? sandbox.inputs : [];
  const outputSpecs = Array.isArray(sandbox.outputs) ? sandbox.outputs : [];
  const presetSpecs = Array.isArray(sandbox.presets) ? sandbox.presets : [];
  const paramNames = inputSpecs.map((item) => item.name);

  const values = {};
  const defaults = {};
  for (const spec of inputSpecs) {
    values[spec.name] = spec.value;
    defaults[spec.name] = spec.value;
  }

  const compiled = outputSpecs.map((spec) => ({
    spec,
    fn: compileCurve(spec.expression, paramNames),
  }));

  // ── Header ───────────────────────────────────────────────
  const header = document.createElement('div');
  header.className = 'sandbox-header';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'sandbox-title-wrap';
  const badgeRow = document.createElement('div');
  badgeRow.className = 'sandbox-badge-row';
  const badge = document.createElement('span');
  badge.className = 'sandbox-badge';
  badge.textContent = 'Interactive sandbox';
  badgeRow.append(badge);
  titleWrap.append(badgeRow);

  const titleEl = document.createElement('figcaption');
  titleEl.className = 'sandbox-title';
  titleEl.textContent = sandbox.title || 'Explore the numbers';
  titleWrap.append(titleEl);

  if (sandbox.subtitle) {
    const subEl = document.createElement('p');
    subEl.className = 'sandbox-subtitle';
    subEl.textContent = sandbox.subtitle;
    titleWrap.append(subEl);
  }

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'sandbox-reset-btn';
  resetBtn.textContent = 'Reset';
  resetBtn.disabled = true;

  header.append(titleWrap, resetBtn);
  figure.append(header);

  // ── Presets ──────────────────────────────────────────────
  const presetButtons = [];
  if (presetSpecs.length) {
    const presetsBar = document.createElement('div');
    presetsBar.className = 'sandbox-presets';
    presetsBar.setAttribute('role', 'group');
    presetsBar.setAttribute('aria-label', 'Scenario presets');
    for (const preset of presetSpecs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sandbox-preset-btn';
      btn.textContent = preset.label;
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => {
        for (const [k, v] of Object.entries(preset.values || {})) {
          if (Object.hasOwn(values, k)) values[k] = v;
        }
        syncAll();
      });
      presetButtons.push({ btn, preset });
      presetsBar.append(btn);
    }
    figure.append(presetsBar);
  }

  // ── Live outputs ─────────────────────────────────────────
  const outputsGrid = document.createElement('div');
  outputsGrid.className = 'sandbox-outputs';
  outputsGrid.setAttribute('aria-live', 'polite');

  const outputCards = compiled.map(({ spec, fn }, idx) => {
    const tile = document.createElement('div');
    tile.className = `sandbox-output${spec.highlight ? ' is-highlight' : ''}`;
    tile.dataset.outputIndex = String(idx);

    const lbl = document.createElement('span');
    lbl.className = 'sandbox-output-label';
    lbl.textContent = spec.label;

    const val = document.createElement('strong');
    val.className = 'sandbox-output-value';

    const track = document.createElement('div');
    track.className = 'sandbox-bar-track';
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = 'sandbox-bar-fill';
    track.append(fill);

    tile.append(lbl, val, track);
    outputsGrid.append(tile);
    return { spec, fn, tile, val, fill };
  });
  figure.append(outputsGrid);

  // ── Controls (sliders) ───────────────────────────────────
  const controls = document.createElement('div');
  controls.className = 'sandbox-controls';

  const sliderRows = inputSpecs.map((spec) => {
    const row = document.createElement('label');
    row.className = 'sandbox-control';

    const top = document.createElement('span');
    top.className = 'sandbox-control-top';
    const nameEl = document.createElement('span');
    nameEl.className = 'sandbox-control-label';
    nameEl.textContent = spec.label;
    const readout = document.createElement('span');
    readout.className = 'sandbox-control-value';
    top.append(nameEl, readout);

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'sandbox-slider';
    slider.name = spec.name;
    slider.min = String(spec.min);
    slider.max = String(spec.max);
    slider.step = String(spec.step);
    slider.value = String(spec.value);
    slider.setAttribute('aria-label', spec.label);

    const prec = inputPrecision(spec);
    slider.addEventListener('input', () => {
      const next = Number(slider.value);
      if (!Number.isFinite(next)) return;
      values[spec.name] = next;
      syncAll();
    });

    row.append(top, slider);
    controls.append(row);
    return { spec, slider, readout, prec };
  });
  figure.append(controls);

  // ── Formula disclosure ───────────────────────────────────
  const formulas = document.createElement('details');
  formulas.className = 'sandbox-formulas';
  const summary = document.createElement('summary');
  summary.textContent = 'Show formulas';
  const list = document.createElement('ul');
  list.className = 'sandbox-formula-list';
  for (const spec of outputSpecs) {
    const li = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = `${spec.label}: `;
    const code = document.createElement('code');
    code.textContent = spec.expression;
    li.append(name, code);
    list.append(li);
  }
  formulas.append(summary, list);
  figure.append(formulas);

  const inputByName = new Map(inputSpecs.map((spec) => [spec.name, spec]));

  function sameInputValue(a, b, spec) {
    const stepTol = spec && Number.isFinite(spec.step) ? spec.step * 1e-6 : 0;
    const magTol = Math.max(Math.abs(a), Math.abs(b)) * 1e-12;
    const tol = Math.max(stepTol, magTol, Number.MIN_VALUE);
    return Math.abs(a - b) <= tol;
  }

  function isDefault() {
    return inputSpecs.every((spec) => sameInputValue(values[spec.name], defaults[spec.name], spec));
  }

  function syncAll() {
    for (const { spec, slider, readout, prec } of sliderRows) {
      const current = values[spec.name];
      if (Number(slider.value) !== current) slider.value = String(current);
      const maxPrec = Math.max(prec, decimalPlaces(current));
      readout.textContent = formatWithUnit(current, spec.unit, prec, maxPrec);
    }

    const results = outputCards.map(({ fn }) => {
      try {
        const raw = fn ? fn(0, 0, values) : NaN;
        return typeof raw === 'number' && Number.isFinite(raw) ? raw : NaN;
      } catch {
        return NaN;
      }
    });

    const finiteAbs = results.filter(Number.isFinite).map((v) => Math.abs(v));
    const maxAbs = finiteAbs.length ? Math.max(...finiteAbs) : 0;

    outputCards.forEach(({ spec, tile, val, fill }, idx) => {
      const num = results[idx];
      val.textContent = formatWithUnit(num, spec.unit, spec.precision ?? 2);
      tile.classList?.toggle('is-negative', Number.isFinite(num) && num < 0);
      const pct = !Number.isFinite(num) || maxAbs === 0
        ? 0
        : Math.max(4, Math.min(100, Math.round((Math.abs(num) / maxAbs) * 100)));
      fill.style.width = `${pct}%`;
    });

    for (const { btn, preset } of presetButtons) {
      const entries = Object.entries(preset.values || {});
      const matched = entries.length > 0
        && entries.every(([k, v]) => Object.hasOwn(values, k) && sameInputValue(values[k], v, inputByName.get(k)));
      btn.setAttribute('aria-pressed', String(matched));
    }

    resetBtn.disabled = isDefault();
  }

  resetBtn.addEventListener('click', () => {
    const hadFocus = document.activeElement === resetBtn;
    for (const spec of inputSpecs) values[spec.name] = defaults[spec.name];
    syncAll();
    if (hadFocus) sliderRows[0]?.slider?.focus?.();
  });

  syncAll();
  return figure;
}
