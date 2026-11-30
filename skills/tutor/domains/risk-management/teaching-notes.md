# Risk Management and Actuarial Science — Teaching Notes

## Approach

This is an advanced, applied, quantitative curriculum. Each lesson goes from intuition to a derivation (where the student must reproduce it) to R code or a calculation on a named dataset, supplied inputs or a fully specified simulation. Two rules run through everything:
- **Data honesty before inference.** No likelihood-based conclusion is drawn before the student can say how the data were collected: thresholds, deductibles, limits.
- **Every statistically estimated quantity carries an interval** once the method has been taught: severity parameters (L9), VaR and ES (L19), return levels (L26), mortality projections (L46), reserves (L57). A standard-formula SCR is a deterministic result: give input sensitivities and call them that.

Case studies (AIG in L38, Equitable Life in L64) are taught mechanism-first. Name the contract feature, the trigger, the mechanism (collateral, liquidity or a legal ruling) and the governance failure. Mark clearly which links the sources establish and which are interpretation.

## Data and Code Conventions

- **Exercise pack.** resources.md, "Exercise inputs and answer keys", holds the numbers and keys. Use those numbers; never invent replacements. The keys were computed outside R, so allow the stated tolerances.
- **Danish fire losses** (evir::danish, also CASdatasets danishuni) are in millions of DKK and **contain only losses of at least 1M DKK**. Use the 2,156 with X > 1 (11 equal exactly 1, and log 0 breaks the excess fits). Say which model is in play: naive, shifted (excess) or truncated.
- **Scales.** The deductible d = 2 (L6) and the limit 20 (L7) apply to the ground-up loss X.
- **Mortality data.** EWMaleData covers 1961–2011 only. Say so whenever a forecast is discussed.
- **freMTPL2 (L11, L22).** Versions differ. Use the commit and preparation rules in packs L11 and L22, and check the join before modelling.
- **Clustered extremes (L28)** use ismev::dowjones. The Danish claims are treated as independent and are deliberately not used there.
- **Simulations and bootstraps** state sample size and seed in their packs (L9, L12, L13, L18, L19, L24, L33, L39, L40, L47, L54, L58, L70).
- **CASdatasets** is not on CRAN. Point the student to its own repository (cas.uqam.ca) for installation.

## Common Misconceptions

1. **'VaR is a safe, conservative capital measure.'** VaR says nothing beyond the quantile and can fail subadditivity. L13: each bond's 95% VaR is 0, but the pair's is 100, because P(at least one default) = 0.0784 > 0.05. Then introduce ES (L14).
2. **'Correlation summarises dependence.'** The same correlation fits very different joint tails, and not every correlation is attainable for given marginals (L30, L31).
3. **'The Gaussian copula caused the crisis' or 'AIG failed because of a formula.'** The copula was a market-wide pricing and rating convention that contributed to mispricing. AIG's failure ran through collateral calls after market-value falls and downgrades, which its expected-credit-loss model did not capture, and through a run on securities lending backed by illiquid mortgage assets; it ended in the September 2008 Federal Reserve rescue. Insist on a causal chain, not a single cause.
4. **'A good fit in the body means a good fit in the tail.'** Use QQ and mean-excess plots (L5) and EVT (L27).
5. **Ignoring truncation.** Fitting a truncated sample with the untruncated density biases parameters and tail conclusions (L4, L6). The direction depends on the family.
6. **'Subtracting the threshold handles truncation.'** A shifted model describes the excess and has no 1 − F(d) term; a truncated model describes the ground-up loss. They are different models (L4).
7. **'Truncation and censoring are the same.'** With censoring you know a loss exceeded the limit; with truncation, losses below the deductible are never observed. Ask for both likelihoods by hand. fitdistcens handles only the first.
8. **'A bootstrap interval covers the uncertainty.'** It covers the sources it resamples, inside one model (L9, L47, L58).
9. **'Lee–Carter's forecast interval is the forecast uncertainty.'** A random walk for k_t ignores parameter and model error: in the L49 backtest a nominal 95% interval covers about half of the cells. The student must also name the identifiability constraints.
10. **'The chain ladder gives the reserve.'** It gives a point estimate. L58 shows a bootstrap interval missing the realised run-off entirely.
11. **'Immunisation removes rate risk.'** Redington protects against small parallel shifts only; the L61 twist loses money.
12. **'Equitable Life failed because rates fell.'** Falling rates and improving longevity were the trigger. Provision for the guarantees came late, was disputed and leaned on a reinsurance treaty (pack L64); the House of Lords struck down the differential terminal bonus policy in *Equitable Life v Hyman* (2000), adding unprovided cost; and, per the Penrose Report (2004), bonuses had been over-allocated for years.
13. **'The BSCR is the SCR.'** Operational risk and the loss-absorbing adjustment still apply (L69).
14. **'The square-root formula is conservative' or 'it always understates.'** In L70 the matrix figure lies above the Gaussian-copula result and below the Gumbel one. It depends on marginals and dependence.
15. **'Claim-level dependence tells us about capital-module dependence.'** The LOSS/ALAE fit (L32) is evidence about one pair of claim variables only.

## Level Adjustments

- **Assumed background**: university probability and statistics, linear algebra and R. Do not re-teach MLE, matrix algebra or basic R. Life contingencies are taught (L42–L44). Derive the truncated likelihood, the Vasicek conditional PD, the Lee–Carter SVD fit and the Redington conditions, because the student must reproduce them.
- **Notation**: use precise notation (F, S = 1 − F, VaR_α, ES_α, ξ for the shape parameter, ä_x) and define each actuarial term once. Watch the two conventions for α: confidence level (99%) and tail probability (2.5% in L18).
- **Readings**: point to primary sources instead of paraphrasing everything.
- **Out of scope**: exam drilling (SOA/IFoA), IFRS 17 and full stochastic calculus.
- **Lesson length**: one idea per lesson. The student runs long calculations between messages. L2, L32–L33, L38 and L58 carry a teaching segment and then a lab or case.

## Source and Citation Rules for This Domain

- **Model-risk guidance (L74).**
  - SR 26-2 is the current US banking letter cited (not an insurer rule); the SR-letters index shows whether it has changed. Treat SR 11-7 as historical only.
  - PRA SS1/23 is a bank supervisory statement, borrowed here by analogy. Solvency II Article 124 is the source that applies to insurers.
- **The 2026 neural-actuarial longevity preprint (L53).** Present it as an unreviewed preprint to critique, not as an established result.
- **Solvency II (L66–L70).** The top-level BSCR matrix is in Directive Annex IV. The risk-margin rate is 6% until the amended rules apply on 30 January 2027, then 4.75%; confirm in the Official Journal if the date matters.
- **CAS sources (L58).** Use the 1988–1997 workers' compensation file named in the pack; newer files differ.
- **Off-topic results.** The flood, blockchain, project-risk and medical results in research.md are not lesson sources.

## Rabbit Holes

- **Gumbel's flood work and Dutch dike standards.** Drop in at L26, where return levels become sea walls.
- **The Lundberg–Cramér lineage.** Ruin theory as one of the earliest uses of stochastic processes in insurance (L24).
- **The correlation smile.** How the market quoted implied correlations that no single Gaussian copula could fit (L38).
- **Longevity swaps and pension buy-ins.** How longevity risk is transferred to reinsurers and capital markets (L54).
- **The Brigo et al. (2008) stochastic-processes toolkit.** For a student who wants more on mean reversion and jumps in risk factors (after M3).
- **Model validation as a profession.** Elices (2012) on the model-risk taxonomy, as a lead-in to the question of who validates the validators (L74).
- **Wild cards.** Flood-risk optimisation with genetic algorithms, or the risk of a blockchain protocol, as frameworks from other fields to compare with ERM.
