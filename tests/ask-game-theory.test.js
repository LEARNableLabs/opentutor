import { describe, it, expect } from 'vitest';
import { parsePayoffMatrix, analyze2x2, checkPayoffConsistency } from '../lib/core/payoff-check.js';

// #558: Fixed Ask evaluation fixtures for technical and teacher game-theory replies.
describe('2×2 payoff table consistency checker (#558)', () => {
  const CHICKEN_TABLE = `
| | Other waters | Other skips |
|---|---:|---:|
| I water | (2,2) | (2,3) |
| I skip | (3,2) | (0,0) |
`;

  const PD_TABLE = `
| | Water | Skip |
|---|---|---|
| **Water** | 3, 3 | 0, 5 |
| **Skip** | 5, 0 | 1, 1 |
`;

  it('analyzes the exact #558 garden table as non-dominant with two asymmetric pure Nash equilibria', () => {
    const matrix = parsePayoffMatrix(CHICKEN_TABLE);
    expect(matrix).not.toBeNull();
    const analysis = analyze2x2(matrix);
    expect(analysis.rowBRvsCol0).toEqual([1]); // Skip beats Water against Water (3 > 2)
    expect(analysis.rowBRvsCol1).toEqual([0]); // Water beats Skip against Skip (2 > 0)
    expect(analysis.row0StrictlyDominates).toBe(false);
    expect(analysis.row1StrictlyDominates).toBe(false);
    expect(analysis.isPrisonersDilemma).toBe(false);
    expect(analysis.mutualSecondIsNash).toBe(false);
    expect(analysis.pureNash).toEqual([[0, 1], [1, 0]]);
  });

  it('rejects technical prose that mislabels the #558 table as a Prisoner’s Dilemma or (Skip, Skip) Nash equilibrium', () => {
    const badReply = `${CHICKEN_TABLE}\nSkipping always wins because 0>2, so (Skip, Skip) is the unique Nash equilibrium in this Prisoner's Dilemma.`;
    const { issues } = checkPayoffConsistency(badReply);
    expect(issues.length).toBeGreaterThanOrEqual(3);
    expect(issues.join(' ')).toMatch(/strictly dominates/i);
    expect(issues.join(' ')).toMatch(/Prisoner's Dilemma/i);
    expect(issues.join(' ')).toMatch(/Nash equilibrium/i);
  });

  it('accepts consistent technical prose for the #558 table', () => {
    const goodReply = `${CHICKEN_TABLE}\nIf the other waters, skipping earns 3 > 2. If the other skips, watering earns 2 > 0. Neither action dominates; the two pure-strategy Nash equilibria are (Water, Skip) and (Skip, Water).`;
    const { issues } = checkPayoffConsistency(goodReply);
    expect(issues).toEqual([]);
  });

  it('accepts a true Prisoner’s Dilemma table with consistent prose', () => {
    const goodPD = `${PD_TABLE}\nSkipping strictly dominates watering (5 > 3 and 1 > 0), so (Skip, Skip) is the unique Nash equilibrium of this one-shot Prisoner's Dilemma.`;
    const { analysis, issues } = checkPayoffConsistency(goodPD);
    expect(analysis.isPrisonersDilemma).toBe(true);
    expect(analysis.pureNash).toEqual([[1, 1]]);
    expect(issues).toEqual([]);
  });

  it('also parses slash-formatted payoff cells (e.g. 3 / 3) from teacher answer keys', () => {
    const slashReply = `
| | Water | Skip |
|---|---|---|
| Water | 3 / 3 | 1 / 4 |
| Skip | 4 / 1 | 0 / 0 |

Skipping always wins, so (Skip, Skip) is the unique Nash equilibrium.
`;
    const { analysis, issues } = checkPayoffConsistency(slashReply);
    expect(analysis.mutualSecondIsNash).toBe(false);
    expect(issues.length).toBeGreaterThanOrEqual(2);
  });

  it('accepts negated conclusions explaining why the #558 table is not a Prisoner’s Dilemma', () => {
    const negatedReply = `${CHICKEN_TABLE}\nThis is not a Prisoner's Dilemma. Skipping is not a dominant strategy. (Skip, Skip) is not a Nash equilibrium.`;
    const { issues } = checkPayoffConsistency(negatedReply);
    expect(issues).toEqual([]);
  });

  it('classifies Prisoner’s Dilemma and resolves Skip/Defect claims regardless of table row/column order', () => {
    const reorderedPD = `
| | Skip | Water |
|---|---|---|
| Skip | (1, 1) | (5, 0) |
| Water | (0, 5) | (3, 3) |

Skipping strictly dominates watering, so (Skip, Skip) is the unique Nash equilibrium in this Prisoner's Dilemma.
`;
    const { analysis, issues } = checkPayoffConsistency(reorderedPD);
    expect(analysis.isPrisonersDilemma).toBe(true);
    expect(analysis.pureNash).toEqual([[0, 0]]);
    expect(issues).toEqual([]);
  });

  it('checks dominance for the player named in the claim and distinguishes weak dominance', () => {
    const colOnlyDom = `
| | Water | Skip |
|---|---|---|
| Water | (3, 2) | (2, 3) |
| Skip | (2, 0) | (0, 1) |

Skipping strictly dominates watering for the column player.
`;
    expect(checkPayoffConsistency(colOnlyDom).issues).toEqual([]);

    const weakDomBoth = `
| | Water | Skip |
|---|---|---|
| Water | (2, 2) | (1, 3) |
| Skip | (3, 1) | (1, 1) |

Skipping is a weakly dominant strategy for both players.
`;
    expect(checkPayoffConsistency(weakDomBoth).issues).toEqual([]);
  });

  it('binds dominance to the asserted subject and flags false uniqueness claims', () => {
    const waterDominates = `
| | Water | Skip |
|---|---|---|
| Water | (3, 3) | (2, 4) |
| Skip | (1, 2) | (0, 0) |

Compared with skipping, watering is the dominant strategy for the row player.
`;
    expect(checkPayoffConsistency(waterDominates).issues).toEqual([]);

    const coordinationGame = `
| | Water | Skip |
|---|---|---|
| Water | (3, 3) | (0, 0) |
| Skip | (0, 0) | (2, 2) |

(Skip, Skip) is the unique Nash equilibrium.
`;
    const { analysis, issues } = checkPayoffConsistency(coordinationGame);
    expect(analysis.pureNash).toEqual([[0, 0], [1, 1]]);
    expect(issues.join(' ')).toMatch(/unique Nash equilibrium/i);
  });

  it('parses leading decimals and unicode minus signs, and rejects larger than 2×2 tables', () => {
    const decimalAndUnicodeMinus = `
| | Water | Skip |
|---|---|---|
| Water | (.2, 3) | (.4, 4) |
| Skip | (1, −2) | (3, 1) |

Skipping strictly dominates watering for both players.
`;
    const parsed = parsePayoffMatrix(decimalAndUnicodeMinus);
    expect(parsed.payoffs).toEqual([[[0.2, 3], [0.4, 4]], [[1, -2], [3, 1]]]);
    expect(checkPayoffConsistency(decimalAndUnicodeMinus).issues).toEqual([]);

    const threeByThree = `
| | Water | Skip | Rest |
|---|---|---|---|
| Water | (3, 3) | (0, 5) | (0, 0) |
| Skip | (5, 0) | (1, 1) | (0, 0) |
| Rest | (0, 0) | (2, 2) | (0, 0) |

(Skip, Skip) is the unique Nash equilibrium in this Prisoner's Dilemma.
`;
    expect(parsePayoffMatrix(threeByThree)).toBeNull();
    expect(checkPayoffConsistency(threeByThree).issues).toEqual(['No 2×2 payoff table found.']);
  });

  it('handles Markdown emphasis, contrastive clauses, and decimal inequalities', () => {
    const decimalValid = `${CHICKEN_TABLE}\nAgainst Water, skipping earns 3.0 > 2.0; against Skip, watering earns 2.0 > 0.0.`;
    expect(checkPayoffConsistency(decimalValid).issues).toEqual([]);

    const contrastiveWrong = `${CHICKEN_TABLE}\nThis is not chicken but a Prisoner's Dilemma.`;
    expect(checkPayoffConsistency(contrastiveWrong).issues.join(' ')).toMatch(/Prisoner's Dilemma/i);

    const boldWrong = `${CHICKEN_TABLE}\n**Skipping** strictly dominates watering.`;
    expect(checkPayoffConsistency(boldWrong).issues.join(' ')).toMatch(/strictly dominates/i);

    const periodAfterInequality = `${CHICKEN_TABLE}\nAgainst Skip, skipping earns 0 > 2.`;
    expect(checkPayoffConsistency(periodAfterInequality).issues.join(' ')).toMatch(/inverted numeric inequality/i);

    const decimalInSentence = `
| | Water | Skip |
|---|---|---|
| Water | (3, 2) | (2, 3) |
| Skip | (2, 0) | (0, 1) |

Skipping strictly dominates watering (3.0 > 2.0 and 1.0 > 0.0) for the column player.
`;
    expect(checkPayoffConsistency(decimalInSentence).issues).toEqual([]);
  });
});
