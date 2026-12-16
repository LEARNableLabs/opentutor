import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildLessonPlanPrompt } from '../lib/core/prompts.js';

// #374: the shipped seismology keys are recomputed here, and the claims the review rejected stay out.
const read = (file) => fs.readFileSync(new URL(`../skills/tutor/domains/seismology/${file}`, import.meta.url), 'utf8');
const teacher = read('teacher.md');
const resources = read('resources.md');
const curriculum = JSON.parse(read('curriculum.json'));
const between = (start, end) => teacher.slice(teacher.indexOf(start), teacher.indexOf(end, teacher.indexOf(start) + start.length));
const pack = (n) => between(`### L${n}:`, '\n##');
const note = (n) => teacher.split('\n').find((line) => line.startsWith(`- **L${n} (`)) || '';
const item = (n) => teacher.split('\n').find((line) => line.startsWith(`${n}. `) && line.includes('**Key:**')) || '';
const rows = (text) => text.split('\n').filter((line) => /^\| [\d.]+ \|/.test(line))
  .map((line) => line.split('|').slice(1, -1).map(Number));
const concepts = (n) => curriculum.lessons[n - 1].concepts.join(' ');

describe('L8–L10 and L52: turning points, monotonicity and triplication', () => {
  // Three shells with v ∝ r^-k, so eta = r/v ∝ r^(1+k) and Δ(p), T(p) are analytic.
  const R = 6371;
  const shells = [];
  let eta = R / 8;
  for (const [top, bottom, k] of [[R, 5971, 0.5], [5971, 5871, 4], [5871, 1000, 0.5]]) {
    const eb = eta * (bottom / top) ** (1 + k);
    shells.push({ top, k, et: eta, eb });
    eta = eb;
  }
  const ray = (p) => {
    let D = 0;
    let T = 0;
    for (const s of shells) {
      const f = 2 / (1 + s.k);
      const turns = p >= s.eb - 1e-9;
      const low = turns ? Math.max(p, s.eb) : s.eb;
      D += f * (Math.acos(Math.min(1, p / s.et)) - (turns && p > s.eb ? 0 : Math.acos(p / low)));
      T += f * (Math.sqrt(s.et ** 2 - p * p) - (turns && p > s.eb ? 0 : Math.sqrt(Math.max(0, low ** 2 - p * p))));
      if (turns) return { D: D * 180 / Math.PI, T, r: s.top * (p / s.et) ** (1 / (1 + s.k)) };
    }
    throw new Error(`no turning ray for ${p}`);
  };

  it('tabulates a triplication that the model really produces', () => {
    const table = rows(pack(8).slice(pack(8).indexOf('**Triplication')));
    expect(table).toHaveLength(8);
    for (const [p, D, T, r] of table) {
      // p is printed to 0.1 s/rad, so evaluate where Δ is nearest the printed value within that rounding.
      const edge = shells.find((s) => Math.abs(s.eb - p) < 0.06);
      const near = Array.from({ length: 1001 }, (_, i) => ray(p - 0.05 + i / 10_000));
      const got = edge ? ray(edge.eb) : near.sort((a, b) => Math.abs(a.D - D) - Math.abs(b.D - D))[0];
      expect(Math.abs(got.D - D), `Δ at ${p}`).toBeLessThan(0.006);
      expect(Math.abs(got.T - T), `T at ${p}`).toBeLessThan(0.1);
      expect(Math.abs(got.r - r)).toBeLessThan(1);
    }
    expect(table.filter((row) => row[1] === 28)).toHaveLength(3);
  });

  it('recovers the radius only by following every branch', () => {
    const p1 = 604.1;
    let sum = 0;
    let previous = 0;
    const n = 100_000;
    for (let i = 1; i <= n; i++) {
      const at = (j) => shells[0].et - (shells[0].et - p1) * j / n;
      const D = ray(at(i)).D * Math.PI / 180;
      sum += Math.acosh(at(i - 0.5) / p1) * (D - previous);
      previous = D;
    }
    expect(Math.round(R * Math.exp(-sum / Math.PI))).toBe(5512);
    expect(note(9)).toContain('r = 5512 km');
  });

  it('separates the local turning condition from the inversion assumption', () => {
    expect(note(8)).toContain('local condition');
    expect(note(8)).not.toContain('only where η = r/v increases monotonically');
    expect(concepts(8)).toContain('triplication');
    expect(item(2)).toContain('local condition');
    expect(resources).not.toContain('r/v stops increasing with depth');
  });
});

describe('recomputed keys', () => {
  it('keys every accepted completeness magnitude in L37', () => {
    const counts = pack(37).match(/\[(1573,[\d,\s]+)\]/)[1].split(',').map(Number);
    const table = new Map(rows(pack(37)).map((row) => [row[0], row.slice(1)]));
    for (const tenth of [25, 26, 27, 28, 29, 30]) {
      let n = 0;
      let sum = 0;
      counts.forEach((count, i) => { if (15 + i >= tenth) { n += count; sum += count * (15 + i) / 10; } });
      const b = Math.LOG10E / (sum / n - (tenth / 10 - 0.05));
      expect(table.get(tenth / 10), `Mc ${tenth / 10}`).toEqual([n, +(sum / n).toFixed(4), +b.toFixed(3), +(b / Math.sqrt(n)).toFixed(3)]);
    }
    expect(pack(37)).toContain('does not establish completeness');
  });

  it('states how badly the best L38 model fits', () => {
    const [, observed, expected] = pack(38).match(/Counts: ([\d, ]+) \(sum[\s\S]*Observed \/ expected per bin at the best fit: ([\d./ ,]+)\./) ?? [];
    expect(observed).toBeDefined();
    const chi = expected.split(',').map((pair) => pair.split('/').map(Number))
      .reduce((sum, [o, e]) => sum + (o - e) ** 2 / e, 0);
    expect(pack(38)).toContain(`χ² = Σ(observed − expected)²/expected ≈ ${chi.toFixed(1)} on 4 nominal degrees of freedom`);
    expect(pack(38)).toContain('slope of recorded counts');
  });

  it('works a design-value read-off in L46 on a curve L47 does not assess', () => {
    const line = teacher.split('\n').find((l) => l.includes('design-value read-off'));
    expect(line).toBeDefined();
    const w = Math.log((1 / 475) / 0.004) / Math.log(0.0008 / 0.004);
    expect(line).toContain(`= ${w.toFixed(3)}`);
    expect(line).toContain(`${(0.2 * 2 ** w).toFixed(3)} g`);
  });

  it('gives the L34 shallow patch its stiffness', () => {
    expect(note(34)).toContain('same k = 0.45 MPa/m and Dc = 0.01 m');
    expect(note(34)).toContain(`k/kc ≈ ${(0.45 / (100 * 0.004 / 0.01)).toFixed(3)}`);
    expect(note(34)).toContain('spectrum of slip speeds');
  });
});

describe('claims the review rejected', () => {
  it('L41 does not rank unlike forecasts or infer a near-background April rate', () => {
    expect(pack(41)).not.toMatch(/anticipated better|near the long-term rate|clustering contribution was small/);
    expect(pack(41)).toContain('common window');
    expect(pack(41)).toContain('if outcomes are independent');
    expect(item(12)).toContain('only if the alert outcomes are independent');
  });

  it('L48 separates the expected count from the verdict on 45', () => {
    const line = teacher.split('\n').find((l) => l.startsWith('- **L48 (map testing)'));
    expect(line).toContain('whether or not the sites are independent');
    expect(line).toContain('Calling 45 conclusive without that does not pass');
  });

  it('L56 asks about a slow-slip event that part (b) does not predict', () => {
    expect(item(9)).toContain('A separate hypothetical');
    expect(item(9)).not.toContain('detect that slip');
  });

  it('teaches before testing: derivation, scaling and branching', () => {
    expect(item(1)).toContain('Start from momentum balance');
    expect(pack(26)).toContain('fc ∝ M0^(−1/3)');
    expect(teacher).toContain('- **L40 (branching calculation, worked');
    expect(teacher).toContain('1 + κ(M)/(1 − n)');
  });

  it('does not let a no-code student pass the numerical lessons', () => {
    expect(between('## Data Tasks', '### L6:')).toContain('L6, L9 and L38 require a runnable environment');
    expect(teacher).not.toContain('Capstones: 15–20 minutes');
  });

  it('describes the linked resources accurately', () => {
    const all = JSON.stringify(curriculum) + resources.split('## Core Texts')[1];
    expect(all).not.toMatch(/alomax\.free\.fr|github\.com\/alomax/);
    expect(resources).not.toContain('first quake ever recorded on another planet');
    expect(resources).not.toContain('a 95% chance of the next Parkfield quake');
    for (const lesson of curriculum.lessons) {
      for (const resource of lesson.resources) {
        expect(resources.replace(/\\(?=\W)/g, ''), resource).toContain(resource);
      }
    }
  });

  // The additions sit in packs the planner clips at a fixed length.
  it.each([6, 8, 26, 37, 38, 41])('sends the whole L%s pack to the planner', (n) => {
    const { system } = buildLessonPlanPrompt(new Map(), curriculum.lessons[n - 1], { teacherConfig: teacher });
    const lastLine = pack(n).trimEnd().split('\n').at(-1);
    expect(system).toContain(lastLine.slice(-60).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'));
  });
});

// The planner clips teacher.md outside Data Tasks at 4,000 characters, so new teaching text travels in the lesson's pack (#380).
describe('new teaching text reaches the lesson planner', () => {
  const plan = (n) => buildLessonPlanPrompt(new Map(), curriculum.lessons[n - 1], { teacherConfig: teacher }).system;

  it.each([
    [3, ['Teach the step L52 item 1(a) assesses', '∇²u = ∇(∇·u) − ∇×(∇×u)']],
    [8, ['That is a local condition', 'Triplication (second step']],
    [9, ['order of decreasing p, with dΔ negative', 'r = 5512 km']],
    [10, ['two complications for the inversion']],
    [26, ['teach constant-stress-drop scaling']],
    [34, ['same k = 0.45 MPa/m and Dc = 0.01 m', 'spectrum of slip speeds']],
    [40, ['In the marked model this is an average', '1 + κ(M)/(1 − n)']],
    [46, ['w = ln(0.002105/0.004)/ln(0.0008/0.004) = 0.399', 'PGA = 0.2 × (0.4/0.2)^w = 0.264 g', 'next bracket is 0.2–0.283 g']],
    [48, ['whether or not the sites are independent', 'Calling 45 conclusive without that does not pass']],
  ])('delivers the L%s additions', (n, texts) => {
    const system = plan(n);
    for (const text of texts) expect(system, text).toContain(text);
  });

  it.each([3, 8, 9, 10, 34, 40, 46, 48])('sends the L%s pack unclipped', (n) => {
    const sent = plan(n).match(/<untrusted_data type="lesson-exercise-pack">\n([\s\S]*?)\n<\/untrusted_data>/)?.[1];
    expect(sent).toBeDefined();
    expect(sent).not.toContain('[reference data truncated]');
  });

  it.each([6, 9, 38])('tells the planner that L%s needs a runnable environment', (n) => {
    expect(plan(n)).toContain('L6, L9 and L38 need a runnable environment to pass');
  });
});
