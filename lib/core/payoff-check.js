/**
 * Deterministic 2×2 payoff-table parser and consistency checker (#558).
 * Parses markdown 2×2 payoff tables (e.g. `(2, 2)` or `3 / 3`) and verifies that
 * prose claims about dominance, Nash equilibria, and Prisoner's Dilemma match
 * the table's own numbers.
 */

const PAIR = /\(?\s*(-?\d+(?:\.\d+)?)\s*(?:,|\/)\s*(-?\d+(?:\.\d+)?)\s*\)?/;

function splitRow(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isSeparator(cells) {
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parsePair(cell) {
  const m = String(cell || '').match(PAIR);
  if (!m) return null;
  const row = Number(m[1]);
  const col = Number(m[2]);
  return Number.isFinite(row) && Number.isFinite(col) ? [row, col] : null;
}

/**
 * Extract the first 2×2 payoff matrix from markdown text.
 * Returns `{ colLabels, rowLabels, payoffs: [[[r,c],[r,c]], [[r,c],[r,c]]] }` or null.
 */
export function parsePayoffMatrix(markdown) {
  const lines = String(markdown || '').split(/\r?\n/);
  for (let i = 0; i < lines.length - 3; i++) {
    if (!lines[i].includes('|') || !lines[i + 1].includes('|')) continue;
    const header = splitRow(lines[i]);
    const sep = splitRow(lines[i + 1]);
    if (header.length < 3 || !isSeparator(sep)) continue;
    const r0 = splitRow(lines[i + 2]);
    const r1 = splitRow(lines[i + 3]);
    if (r0.length < 3 || r1.length < 3) continue;
    const c00 = parsePair(r0[1]);
    const c01 = parsePair(r0[2]);
    const c10 = parsePair(r1[1]);
    const c11 = parsePair(r1[2]);
    if (c00 && c01 && c10 && c11) {
      return {
        colLabels: [header[1].replace(/\*/g, '').trim(), header[2].replace(/\*/g, '').trim()],
        rowLabels: [r0[0].replace(/\*/g, '').trim(), r1[0].replace(/\*/g, '').trim()],
        payoffs: [[c00, c01], [c10, c11]],
      };
    }
  }
  return null;
}

/**
 * Analyze a 2×2 normal-form game matrix.
 * Row player chooses row 0 or 1 (payoff index 0); column player chooses col 0 or 1 (payoff index 1).
 */
export function analyze2x2(matrix) {
  const [[c00, c01], [c10, c11]] = matrix.payoffs;
  const rowBRvsCol0 = c00[0] > c10[0] ? [0] : c10[0] > c00[0] ? [1] : [0, 1];
  const rowBRvsCol1 = c01[0] > c11[0] ? [0] : c11[0] > c01[0] ? [1] : [0, 1];
  const colBRvsRow0 = c00[1] > c01[1] ? [0] : c01[1] > c00[1] ? [1] : [0, 1];
  const colBRvsRow1 = c10[1] > c11[1] ? [0] : c11[1] > c10[1] ? [1] : [0, 1];

  const row0StrictlyDominates = c00[0] > c10[0] && c01[0] > c11[0];
  const row1StrictlyDominates = c10[0] > c00[0] && c11[0] > c01[0];

  const pureNash = [];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      const rowBest = (c === 0 ? rowBRvsCol0 : rowBRvsCol1).includes(r);
      const colBest = (r === 0 ? colBRvsRow0 : colBRvsRow1).includes(c);
      if (rowBest && colBest) pureNash.push([r, c]);
    }
  }

  const col0StrictlyDominates = c00[1] > c01[1] && c10[1] > c11[1];
  const col1StrictlyDominates = c01[1] > c00[1] && c11[1] > c10[1];
  const domRow = row0StrictlyDominates ? 0 : row1StrictlyDominates ? 1 : -1;
  const domCol = col0StrictlyDominates ? 0 : col1StrictlyDominates ? 1 : -1;
  const isPrisonersDilemma = domRow !== -1 && domCol !== -1
    && matrix.payoffs[1 - domRow][1 - domCol][0] > matrix.payoffs[domRow][domCol][0]
    && matrix.payoffs[1 - domRow][1 - domCol][1] > matrix.payoffs[domRow][domCol][1];
  const mutualSecondIsNash = pureNash.some(([r, c]) => r === 1 && c === 1);

  return {
    rowBRvsCol0,
    rowBRvsCol1,
    colBRvsRow0,
    colBRvsRow1,
    row0StrictlyDominates,
    row1StrictlyDominates,
    col0StrictlyDominates,
    col1StrictlyDominates,
    pureNash,
    isPrisonersDilemma,
    mutualSecondIsNash,
  };
}

const DEFECT_LABEL = /\b(?:skip|skipping|defect|defecting|defection)\b/i;
const NEGATION = /\b(?:not|no|never|neither|isn['’]t|aren['’]t|doesn['’]t|don['’]t|cannot|can['’]t|unlike|rather than|instead of)\b/i;

function findActionIndex(labels, pattern, fallback) {
  const idx = (labels || []).findIndex((label) => pattern.test(String(label || '')));
  return idx >= 0 ? idx : fallback;
}

function hasAffirmativeClaim(text, pattern) {
  const sentences = text.split(/(?:[.!?;]|\r?\n)+/);
  for (const sentence of sentences) {
    const match = sentence.match(pattern);
    if (!match) continue;
    const prefix = sentence.slice(Math.max(0, match.index - 35), match.index);
    if (NEGATION.test(prefix) || NEGATION.test(match[0])) continue;
    return true;
  }
  return false;
}

/**
 * Check prose against the parsed 2×2 payoff table.
 * Returns `{ matrix, analysis, issues: string[] }`.
 */
export function checkPayoffConsistency(markdown) {
  const text = String(markdown || '');
  const matrix = parsePayoffMatrix(text);
  if (!matrix) return { matrix: null, analysis: null, issues: ['No 2×2 payoff table found.'] };
  const analysis = analyze2x2(matrix);
  const issues = [];

  const skipRow = findActionIndex(matrix.rowLabels, DEFECT_LABEL, 1);
  const skipCol = findActionIndex(matrix.colLabels, DEFECT_LABEL, 1);
  const skipStrictlyDominates = skipRow === 0 ? analysis.row0StrictlyDominates : analysis.row1StrictlyDominates;
  const mutualSkipIsNash = analysis.pureNash.some(([r, c]) => r === skipRow && c === skipCol);

  if (!skipStrictlyDominates && hasAffirmativeClaim(text, /\b(?:skipping|skip|defecting|defect)\b[^.\n]{0,60}\b(?:always wins|strictly dominates|dominant strategy)\b/i)) {
    issues.push('Prose claims Skip/Defect strictly dominates, but the table shows it does not.');
  }
  if (!analysis.isPrisonersDilemma && hasAffirmativeClaim(text, /\bprisoner['’]?s dilemma\b/i)) {
    issues.push("Prose calls the game a Prisoner's Dilemma, but the table's payoffs do not satisfy Prisoner's Dilemma dominance.");
  }
  if (!mutualSkipIsNash && hasAffirmativeClaim(text, /\(\s*(?:skip|defect)\s*[,/]\s*(?:skip|defect)\s*\)[^.\n]{0,60}\bnash equilibrium\b|\bmutual\s+(?:skipping|defection)\b[^.\n]{0,50}\bnash equilibrium\b/i)) {
    issues.push('Prose calls mutual skipping/defection a Nash equilibrium, which contradicts the table.');
  }
  if (!skipStrictlyDominates && /\b0\s*>\s*2\b|\b0\s*>\s*1\b/.test(text)) {
    issues.push('Prose contains an inverted numeric inequality contradicting the table.');
  }

  return { matrix, analysis, issues };
}
