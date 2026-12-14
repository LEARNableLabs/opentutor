import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildLessonPlanPrompt } from '../lib/core/prompts.js';

// #370: the course is content, so these hold its keys to their own inputs and its files to each other.
const read = (file) => fs.readFileSync(new URL(`../skills/tutor/domains/risk-management/${file}`, import.meta.url), 'utf8');
const course = JSON.parse(read('curriculum.json'));
const resources = read('resources.md');
const teacher = read('teacher.md');
const notes = read('teaching-notes.md');
const conceptMap = read('concept-map.md');

const lesson = (n) => course.lessons.find((entry) => entry.lesson === n);
const concepts = (n) => lesson(n).concepts.join('\n');
const pack = (n) => resources.split(/^(?=##)/m).find((part) => part.startsWith(`### Pack L${n}:`)) || '';
const number = (text) => Number(text.replace(/,/g, ''));

// Inverse standard normal by bisection; erfc approximation is good to about 1e-7.
const cdf = (x) => {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.5 * z);
  const tail = 0.5 * t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418
    + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? 1 - tail : tail;
};
const quantile = (p) => {
  let lo = -10;
  let hi = 10;
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    if (cdf(mid) < p) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
};
// Quantile of a lognormal given that the loss exceeds d.
const conditional = (mu, sigma, d, p) => Math.exp(mu + sigma * quantile(1 - (1 - p) * (1 - cdf((Math.log(d) - mu) / sigma))));

const row = (n, label) => pack(n).split('\n').find((line) => line.startsWith(`| ${label}`)).split('|').map((cell) => cell.trim());

describe('structure', () => {
  it('keeps 78 consecutive lessons whose titles match the resource headings', () => {
    expect(course.lessons.map((entry) => entry.lesson)).toEqual(Array.from({ length: 78 }, (_, i) => i + 1));
    for (const entry of course.lessons) expect(resources).toContain(`### Lesson ${entry.lesson}: ${entry.title}\n`);
  });

  it('hands every exercise pack to the planner whole', () => {
    const numbers = [...resources.matchAll(/^### Pack L(\d+):/gm)].map((match) => Number(match[1]));
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
    for (const n of numbers) {
      const { system } = buildLessonPlanPrompt(new Map(), lesson(n), { resources });
      // The planner escapes reference data as XML.
      const sent = pack(n).trimEnd().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      expect(system.includes(sent), `pack L${n}`).toBe(true);
    }
  });

  it('gives every lesson that names a dataset a pack', () => {
    for (const n of [11, 14, 22, 23, 26, 27, 28, 38]) expect(pack(n), `pack L${n}`).not.toBe('');
  });
});

describe('severity keys (L4-L8)', () => {
  it('conditions the naive lognormal quantiles on being observed', () => {
    for (const [n, d] of [[4, 1], [6, 2]]) {
      const cells = row(n, 'Naive lognormal');
      const [, mu, sigma] = cells[2].match(/μ ([\d.]+), σ ([\d.]+)/);
      const at = n === 4 ? 4 : 3;
      expect(Math.abs(number(cells[at]) - conditional(+mu, +sigma, d, 0.99))).toBeLessThan(0.1);
      expect(Math.abs(number(cells[at + 1]) - conditional(+mu, +sigma, d, 0.999))).toBeLessThan(0.1);
    }
  });

  it('conditions the wrong-minimum Pareto quantiles on X > 2', () => {
    const cells = row(6, 'Pareto I with minimum');
    const alpha = Number(cells[2].replace('α ', ''));
    for (const [cell, p] of [[cells[3], 0.01], [cells[4], 0.001]]) {
      expect(Math.abs(number(cell) / (2 * p ** (-1 / alpha)) - 1)).toBeLessThan(0.005);
    }
  });

  it('leaves AIC to L8 and keeps the naive fit out of the ranking', () => {
    expect(pack(5)).not.toContain('AIC');
    const ranking = pack(8).split('\n').find((line) => line.startsWith('- AIC ranking'));
    expect(ranking).toContain('Lomax (free) 6683.4');
    expect(ranking).not.toMatch(/naive/i);
    expect(concepts(5)).not.toContain('AIC');
  });

  it('states the scale actuar::coverage and evir::qplot work on', () => {
    expect(resources).toContain('payment scale');
    expect(resources).toMatch(/cannot draw a lognormal QQ plot/);
  });
});

describe('risk-measure forecasts and backtests (L14-L19)', () => {
  it('forecasts the 97.5% VaR that the ES backtest needs, beside 99%', () => {
    for (const n of [15, 16]) {
      expect(pack(n)).toContain('97.5% VaR');
      expect(pack(n)).toContain('99% VaR');
      expect(pack(n)).toMatch(/null/i);
    }
  });

  it('does not decide the worked ES backtest without a stated null or rule', () => {
    expect(pack(18)).toContain('−0.70 to −0.88');
    expect(pack(18)).toMatch(/standard normal/);
    expect(1 - (10 * 1.1) / 6.25).toBeCloseTo(-0.76, 10);
  });

  it('keys two fixed exception series that separate independence from coverage', () => {
    const xlog = (n, p) => (n ? n * Math.log(p) : 0);
    const tests = (days) => {
      const hits = Array.from({ length: 250 }, (_, i) => (days.includes(i + 1) ? 1 : 0));
      const n = [[0, 0], [0, 0]];
      for (let i = 1; i < 250; i += 1) n[hits[i - 1]][hits[i]] += 1;
      const [[a, b], [c, d]] = n;
      const p = (b + d) / 249;
      const total = days.length;
      const uc = -2 * (xlog(250 - total, 0.99) + xlog(total, 0.01) - xlog(250 - total, 1 - total / 250) - xlog(total, total / 250));
      const ind = -2 * (xlog(a + c, 1 - p) + xlog(b + d, p) - xlog(a, a / (a + b)) - xlog(b, b / (a + b))
        - xlog(c, c / (c + d)) - xlog(d, d / (c + d)));
      return [uc, ind, uc + ind].map((value) => value.toFixed(2));
    };
    for (const days of [[100, 101, 102], [50, 120, 190]]) {
      const [uc, ind, cc] = tests(days);
      expect(pack(17)).toContain(`days ${days.join(', ')}: LR_uc ${uc}, LR_ind ${ind}, LR_cc ${cc}`);
    }
    expect(pack(17)).toContain('VaR = -var99');
  });

  it('names the historical method, since the PerformanceAnalytics default is modified', () => {
    expect(pack(14)).toContain('method = "historical"');
    expect(pack(14)).toContain('"modified"');
  });

  it('states the continuity assumption and the forecast the L19 interval is for', () => {
    expect(pack(19)).toMatch(/continuous/);
    const logChoose = (n, k) => Array.from({ length: k }, (_, i) => Math.log((n - i) / (i + 1))).reduce((s, v) => s + v, 0);
    let coverage = 0;
    for (let k = 983; k <= 996; k += 1) coverage += Math.exp(logChoose(1000, k) + k * Math.log(0.99) + (1000 - k) * Math.log(0.01));
    expect(pack(19)).toContain(`coverage ${coverage.toFixed(3)}`);
    expect(pack(19)).toContain('forecast');
  });
});

describe('censoring, credit and reserving', () => {
  it('does not claim the complete-case test validates the censored fit', () => {
    expect(course.exit_criteria.join('\n')).not.toContain('Fit copulas to censored data, test their fit');
    expect(pack(32)).toContain('df.fixed = TRUE');
    expect(pack(33)).toMatch(/does not validate the censored fit/);
  });

  it('introduces call payoff and risk-neutral value before the Merton calculation', () => {
    expect(lesson(35).concepts[0]).toMatch(/call payoff.*risk-neutral/i);
    expect(conceptMap).not.toContain('option intuition (prerequisite)');
  });

  it('keys a tranche example and the securities-lending run', () => {
    // Two loans, each PD 10%: equity is hit by at least one default, senior only by both.
    for (const joint of [0.01, 0.03, 0.1]) {
      expect(pack(38)).toContain(`| ${Math.round(joint * 100)}% | ${Math.round((0.2 - joint) * 100)}% | ${Math.round(joint * 100)}% |`);
    }
    for (const text of [pack(38), concepts(38), teacher, notes]) expect(text).toMatch(/securities[- ]lending/i);
    expect(resources).toContain('a claim to test');
  });

  it('teaches the lognormal Mack interval before the capstone grades it', () => {
    const [reserve, error] = [18680856, 2447095];
    const variance = Math.log(1 + (error / reserve) ** 2);
    const [low, high] = [-1.959964, 1.959964].map((z) => (Math.exp(Math.log(reserve) - variance / 2 + z * Math.sqrt(variance)) / 1e6).toFixed(1));
    expect(concepts(57)).toMatch(/lognormal/);
    expect(pack(57)).toContain(`${low} to ${high}`);
    expect(pack(77)).toContain(`${low} to ${high}`);
    expect(pack(57)).toContain('Cornish–Fisher');
  });

  it('freezes the L58 fit before showing later diagonals', () => {
    const [before, after] = pack(58).split('**Checkpoint**');
    expect(after).toBeDefined();
    const cells = (text) => new Map([...text.matchAll(/^\| (19\d\d) \| (?:\d+ \| )?([\d, ]+) \|$/gm)]
      .map((match) => [Number(match[1]), match[2].split(', ').map(Number)]));
    const known = cells(before);
    const later = cells(after);
    expect(known.size).toBe(10);
    // Only cells dated 1997 or earlier appear before the checkpoint; the rest complete the square.
    for (const [year, values] of known) {
      expect(values.length).toBe(1998 - year);
      expect(values.length + (later.get(year)?.length || 0)).toBe(10);
    }
    const realised = [...later.values()].reduce((sum, values) => sum + values.at(-1), 0)
      - [...later.keys()].reduce((sum, year) => sum + known.get(year).at(-1), 0);
    expect(realised).toBe(45916);
  });
});

describe('mortality, history and regulation', () => {
  it('compares L47 with the same Poisson fit and says what L49 backtests', () => {
    expect(concepts(47)).not.toContain('with L46');
    expect(concepts(47)).toContain('process-only simulation of the same Poisson fit');
    expect(course.exit_criteria.join('\n')).toMatch(/backtest random-walk intervals/);
  });

  it('does not say Equitable Life held no reserves', () => {
    for (const text of [JSON.stringify(course), resources, teacher, notes, conceptMap]) {
      expect(text).not.toMatch(/unreserved|no reserving|not reserved|missing reserves/i);
    }
    expect(pack(64)).toContain('£1.6bn');
    expect(pack(64)).toContain('reinsurance');
  });

  it('scopes the SCR, MCR, operational and model-risk rules', () => {
    expect(concepts(67)).toContain('basic own funds');
    expect(concepts(67)).toMatch(/85%.*linear/);
    expect(pack(67)).toMatch(/absolute floor.*after the corridor/);
    expect(concepts(69)).toMatch(/25% of .*unit-linked/);
    expect(pack(69)).toContain('0.25 × Exp_ul');
    expect(concepts(74)).toMatch(/banking organi[sz]ations/);
  });

  it('describes L70 as matched rank dependence across different scales', () => {
    expect(concepts(70)).not.toContain('identical skewed marginals');
    expect(pack(70)).toContain('matched rank dependence');
  });

  it('separates the external bond example and names the credibility model', () => {
    expect(resources).toMatch(/different payoff convention/);
    expect(concepts(23)).toContain('Bühlmann–Straub');
  });
});
