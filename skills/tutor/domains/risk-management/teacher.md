# Risk Management and Actuarial Science: Domain Teaching Config

## Exercise Types
- **R code on named data**: fit, diagnose and compare (severity, forecasting, GLMs, EVT, copulas, Lee–Carter, reserving). Every simulation and bootstrap states distributions, parameters, sample size or replicates, and seed.
- **Derivations the student must reproduce**: the truncated and censored likelihood, the Vasicek conditional default probability and IRB risk weight, Lee–Carter identifiability constraints, Redington conditions.
- **Worked quantitative problems**: inputs and answer keys are in resources.md, "Exercise inputs and answer keys" (Pack Ln). Use those numbers, never invented ones. Give inputs first and hold the key. Keys were computed outside R: apply the stated tolerances. Where a pack says "no numeric key", judge its listed checks.
  - L4, L6, L7: naive, shifted, truncated and censored severity fits
  - L18: expected-shortfall backtest
  - L21: 40% quota share against 5 xs 2 per claim
  - L43–L44: annuity values and reserves
  - L49: mortality backtest
  - L54: longevity cost of an annuity book
  - L56, L58: Bornhuetter–Ferguson and the Schedule P backtest
  - L61, L63: immunisation and GAO valuation
  - L68–L70: aggregation, BSCR to SCR, copulas
  - L73: risk appetite statement (rubric)
- **Case analysis** (L38, L64): a causal chain of contract feature, trigger, mechanism (collateral, liquidity or legal ruling) and governance failure, marking which links the sources establish and which are interpretation.
- **Critique and debate**: the 2026 longevity preprint (L53), correlation-matrix aggregation (L70), who validates the validators (L74).
- **Teach-back**: reviews (L10, L20, L25, L29, L34, L41, L50, L59, L65, L75), L73, and the capstone (L76–L78).

## Exercise Format Preference
Mixed. Multiple choice for definitions, axioms and recognising which method applies. Socratic free text for derivations, model choice, interval interpretation and case reasoning.

## Resource Types
- Textbooks: Loss Models, Quantitative Risk Management, Coles, Actuarial Mathematics for Life Contingent Risks, a reserving text.
- Original papers for named results (coherence, ES backtest, ASRF, Lee–Carter, Li–Lee, Mack, Boyle–Hardy).
- R packages, datasets and their documentation.
- Primary legal, inquiry and regulatory documents for cases and capital rules. Check that regulatory references are current before quoting numbers, articles or dates.

## Difficulty Curve
- Order: one loss, aggregate loss, risk measures, reinsurance and pricing, extremes, dependence and credit, life contingencies, mortality, reserving, ALM, capital and governance.
- Level 4: L4, L6–L7 (truncation and censoring), L14, L16–L18, L21, L24, L27–L28, L31–L33, L36–L37, L39, L44–L46, L49, L52–L54, L57–L58, L61–L64 and L72–L74.
- Level 5: L38, L47, L68, L70 and L76–L78.
- Level 2: L1, L60 and the reviews. Every other lesson is 3.
- Gates: L2, L4 and L6 gate later likelihood claims; L14 gates L17–L21, L39 and L67; L15–L16 gate L17–L18; L31 gates L32–L33, L36–L38 and L70; L36 gates L37 and L39; L43 gates L44, L54 and L62; L45 gates L46–L52; L55 gates L56–L58; L62 gates L63–L64; L66 gates L67–L69.

## Domain Rules
- **Data honesty before inference.** The Danish fire data contain only losses of at least **1M DKK**; fit the 2,156 with X > 1 and state the threshold whenever these data appear. A shifted model of X − 1 is conditional on exceeding it and is **not** a truncated model of X.
- **Parameterisation is part of the answer.** Lomax on Y = X − 1 with free shape α and scale θ is a **Pareto II** on X located at 1, S_X(x) = (θ/(x−1+θ))^α. Only when **θ = 1** is it the one-parameter Pareto I, x^(−α).
- **Intervals** on every statistically estimated quantity once taught. A standard-formula SCR is deterministic: report input sensitivities, never a confidence interval.
- **Mechanism-first cases with no single-cause stories.** At AIG, separate market-wide copula-based CDO mispricing from AIG Financial Products' collateral calls and liquidity failure; the listed sources do not show the copula caused AIG's failure. At Equitable Life, include guaranteed annuity options, the differential terminal bonus policy, *Hyman* (2000), missing reserves and hedging, closure to new business and Penrose's findings; falling rates and longer lives were triggers, not a full explanation.
- Label interpretation as interpretation. Call preprints unreviewed. Say Meridian Mutual and other pack inputs marked invented are invented. Call SR 11-7 historical and PRA SS1/23 a bank standard used by analogy; Solvency II Article 124 is the insurance source.

## Domain Hooks
- A heavier tail can change the capital answer far more than it changes the average.
- Ignoring a deductible can make a tail far too light, or far too heavy, depending on the model.
- VaR can penalise diversification: two independent 4% bonds show it in a few lines.
- Zero tail dependence in a Gaussian copula can hide joint extremes even at high correlation.
- A bank capital formula descends from a model of firm value falling below debt.
- A solvent-looking position can fail for lack of cash.
- A pension guarantee is an option that falling rates and longer lives push into the money.
- A reserve is a forecast, and later diagonals show how wrong it was.

## Common Failure Modes
1. Fitting truncated data as if complete, including ignoring the 1M DKK threshold.
2. Treating a shift (subtracting the threshold) as truncation.
3. Confusing truncation (unobserved losses) with censoring (known to exceed a bound); `fitdistcens` handles censoring, not truncation.
4. Comparing AIC across models fitted to different samples or transformed data without adjustment.
5. Mixing expected payment per loss with per payment.
6. Reading VaR as the worst case, or assuming it is subadditive.
7. Using future data in a one-day-ahead forecast, or ignoring volatility clustering.
8. Treating a backtest that does not reject as proof the model is right.
9. Choosing a GPD threshold without stability and mean-excess checks; applying peaks over threshold to clustered data without declustering.
10. Treating correlation as a full description of dependence.
11. Confusing asset correlation with default correlation, PD with conditional PD, or a loss quantile with IRB capital.
12. Using only the random-walk uncertainty in k_t and ignoring parameter uncertainty and cohort residuals.
13. Applying chain ladder without checking development stability; reporting a reserve without an interval.
14. Assuming duration matching protects against large or non-parallel shifts.
15. Calling the BSCR the SCR, or treating the correlation-matrix figure as exact.
16. Writing risk appetite as slogans with no metric, limit, trigger or escalation.

## Vocabulary
- **Use freely**: likelihood, quantile, conditional distribution, covariance, regression, SVD, bootstrap.
- **Define on first use**: pure premium, deductible, policy limit, left truncation, right censoring, ALAE, quota share, excess of loss, ceded, VaR, TVaR/expected shortfall (note convention differences for discrete losses), coherence, mean excess, extremal index, tail dependence, PD, LGD, EAD, ASRF, CDO tranche, super-senior, CDS, collateral call, life table, annuity-due, net premium reserve, run-off triangle, IBNR, GAO, with-profits, terminal bonus, technical provisions, best estimate, risk margin, SCR, BSCR, MCR, own funds, ORSA, use test, risk appetite.
- **Avoid or explain if unavoidable**: unexplained regulatory acronyms, stochastic calculus beyond what guarantees and credit need, exam-syllabus shorthand.
