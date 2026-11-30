# Risk Management and Actuarial Science: Resources

Entries without a link are cited by title. Look them up through a library or the publisher.

## Primary Sources (for lesson content)

### Textbooks
- **Klugman, Panjer and Willmot, *Loss Models: From Data to Decisions*** (Wiley): severity, truncation and censoring, aggregate loss, Panjer recursion, credibility, ruin. Anchor for L1–L12 and L21–L25.
- **McNeil, Frey and Embrechts, *Quantitative Risk Management*** (Princeton University Press): risk measures, forecasting and backtesting, EVT, copulas, credit and operational risk. Anchor for L13–L20 and L26–L41.
- **Coles, *An Introduction to Statistical Modeling of Extreme Values*** (Springer, 2001): GEV, GPD, threshold choice, declustering. Pairs with the ismev package (L26–L28).
- **Dickson, Hardy and Waters, *Actuarial Mathematics for Life Contingent Risks*** (Cambridge University Press): survival models, annuities, assurances, reserves (L42–L44). Source of the Standard Ultimate Survival Model.
- **Wüthrich and Merz, *Stochastic Claims Reserving Methods in Insurance*** (Wiley): chain ladder, Bornhuetter–Ferguson, Mack, bootstrap (L55–L58).
- **Friedland, *Estimating Unpaid Claims Using Basic Techniques*** (Casualty Actuarial Society): practitioner treatment of reserving (L55–L56).

### Papers
- [Artzner, Delbaen, Eber and Heath (1999), Coherent Measures of Risk](https://doi.org/10.1111/1467-9965.00068): the coherence axioms (L13–L14).
- [Acerbi and Székely (2014), Backtesting Expected Shortfall](https://www.msci.com/documents/10199/22aa9922-f874-4060-b77a-0f0e267a489b): the ES backtest (L18).
- [Embrechts, McNeil and Straumann, Correlation and Dependence in Risk Management: Properties and Pitfalls](https://doi.org/10.1017/CBO9780511615337.008): the correlation fallacies (L30).
- **Vasicek (2002), Loan Portfolio Value**, *Risk*: the one-factor loss distribution (L36).
- [Gordy (2003), A risk-factor model foundation for ratings-based bank capital rules](https://doi.org/10.1016/S1042-9573(03)00040-8): why the ASRF model gives portfolio-invariant capital (L36–L37).
- [Li (2000), On Default Correlation: A Copula Function Approach](https://doi.org/10.3905/jfi.2000.319253): the Gaussian copula for default times (L38).
- [Lee and Carter (1992), Modeling and Forecasting U.S. Mortality](https://doi.org/10.1080/01621459.1992.10475265): L45–L46.
- [Cairns, Blake and Dowd (2006), A Two-Factor Model for Stochastic Mortality with Parameter Uncertainty](https://doi.org/10.1111/j.1539-6975.2006.00195.x): L51.
- [Li and Lee (2005), Coherent mortality forecasts for a group of populations](https://doi.org/10.1353/dem.2005.0021): L52.
- [Rindori (2026), Neural-Actuarial Longevity Forecasting](http://arxiv.org/abs/2605.06438v1): an **unreviewed preprint**, used only as a critique target in L53.
- [Mack (1993), Distribution-free Calculation of the Standard Error of Chain Ladder Reserve Estimates](https://doi.org/10.2143/AST.23.2.2005092): L57.
- [Boyle and Hardy (2003), Guaranteed Annuity Options](https://www.casact.org/library/astin/vol33no2/125.pdf): *ASTIN Bulletin* 33(2), pp. 125–152 (L62–L63).
- [Brigo et al. (2008), A Stochastic Processes Toolkit for Risk Management](http://arxiv.org/abs/0812.4210): background on risk-factor processes.

### Case sources
- [Financial Crisis Inquiry Commission, *The Financial Crisis Inquiry Report* (2011)](https://www.govinfo.gov/content/pkg/GPO-FCIC/pdf/GPO-FCIC.pdf): read the AIG chapters (L38).
- [Congressional Oversight Panel, June 2010 report on the AIG rescue](https://www.govinfo.gov/content/pkg/CPRT-111JPRT56698/pdf/CPRT-111JPRT56698.pdf) (L38).
- [*Equitable Life Assurance Society v Hyman* [2000] UKHL 39](https://www.bailii.org/uk/cases/UKHL/2000/39.html): the ruling on the differential terminal bonus policy (L64).
- [Lord Penrose, *Report of the Equitable Life Inquiry* (2004), Part 1](https://webarchive.nationalarchives.gov.uk/ukgwa/20080910141039mp_/http://www.hm-treasury.gov.uk/media/3/4/penrose_part1amendhs.pdf): bonus over-allocation and financial strength (L64).
- [Parliamentary Ombudsman, *Equitable Life: a decade of regulatory failure* (2008)](https://gov.uk/government/publications/equitable-life-a-decade-of-regulatory-failure-fourth-report-session-2007-to-2008): the regulatory side (L64).

### Regulation and supervision
- [Solvency II Directive 2009/138/EC](https://eur-lex.europa.eu/eli/dir/2009/138/oj): Articles 75–77 and 88 (balance sheet), 101–108 (SCR), 128–129 (MCR), 138–139 (breaches), 120–126 (internal models), and **Annex IV, the top-level BSCR correlation matrix**. Check consolidated versions for amendments.
- [Commission Delegated Regulation (EU) 2015/35](https://eur-lex.europa.eu/eli/reg_del/2015/35/oj): standard formula detail below the top level (sub-module correlations, intangible asset module in Article 203, cost-of-capital rate in Article 39). It is not the source of the top-level BSCR matrix.
- **Risk-margin rate:** 6% under Article 39 as adopted. Directive (EU) 2025/2 lowers it to 4.75% from 30 January 2027 (checked only against secondary commentary; confirm in the Official Journal).
- [Basel Framework](https://www.bis.org/basel_framework/): IRB approach and risk-weight functions (L37).
- [BCBS, An Explanatory Note on the Basel II IRB Risk Weight Functions](https://www.bis.org/bcbs/irbriskweight.pdf): links the formula to the ASRF model.
- **NAIC Risk-Based Capital** materials and **IAIS Insurance Capital Standard** documents (L71), published by the NAIC and the IAIS.
- [Federal Reserve SR 26-2, Revised Guidance on Model Risk Management](https://www.federalreserve.gov/supervisionreg/srletters/SR2602.htm) (L74); the [SR-letters index](https://www.federalreserve.gov/supervisionreg/srletters/srletters.htm) shows whether it has since changed.
- **SR 11-7, Guidance on Model Risk Management (2011)**: historical predecessor only.
- [PRA Supervisory Statement SS1/23, Model risk management principles for banks](https://www.bankofengland.co.uk/prudential-regulation/publication/2023/may/model-risk-management-principles-for-banks-ss): a bank standard, borrowed by analogy for insurers (L74).

### Loss reserving data and CAS material
- [CAS Loss Reserving Database page](https://www.casact.org/publications-research/research/research-resources/loss-reserving-data-pulled-naic-schedule-p) (data pulled from NAIC Schedule P). L58 uses the [workers' compensation file for accident years 1988–1997](https://www.casact.org/sites/default/files/2021-04/wkcomp_pos.csv); the page's newer files cover 1998–2007 and give different numbers.
- **Meyers, *Stochastic Loss Reserving Using Bayesian MCMC Models*** (CAS Monograph Series): retrospective testing of reserve distributions on the Schedule P data.

## Interactive Tools and Code

All work is in R.

| Package | Used for | Lessons |
|---|---|---|
| [evir](https://cran.r-project.org/package=evir) | `danish` fire losses (use the 2,156 above 1M DKK) | L2, L4–L9, L27 |
| CASdatasets (distributed outside CRAN) | `danishuni`, `freMTPL2freq`, `freMTPL2sev` | L2, L11, L22 |
| [fitdistrplus](https://cran.r-project.org/package=fitdistrplus) | `fitdist` with custom truncated densities; `fitdistcens` for censoring; `bootdist` | L2–L9 |
| [actuar](https://cran.r-project.org/package=actuar) | loss distributions, `discretize`, `aggregateDist`, `cm`, `hachemeister` | L2–L12, L21, L23 |
| [MASS](https://cran.r-project.org/package=MASS) | `glm.nb` | L11 |
| [qrmdata](https://cran.r-project.org/package=qrmdata) | `SP500` | L14–L19 |
| [PerformanceAnalytics](https://cran.r-project.org/package=PerformanceAnalytics) | `VaR`, `ES` with `method = "historical"` | L14 |
| [rugarch](https://cran.r-project.org/package=rugarch) | `ugarchroll`, `VaRTest` | L16–L17 |
| [boot](https://cran.r-project.org/package=boot) | `tsboot` block bootstrap | L19 |
| [ismev](https://cran.r-project.org/package=ismev) | `portpirie`, `rain`, `dowjones` | L26–L28 |
| [evd](https://cran.r-project.org/package=evd) | GPD fitting | L27 |
| [extRemes](https://cran.r-project.org/package=extRemes) | `decluster`, `extremalindex` | L28 |
| [copula](https://cran.r-project.org/package=copula) | `loss`, `pobs`, `fitCopula`, `cCopula`, `gofCopula` | L31–L33, L70 |
| [lifecontingencies](https://cran.r-project.org/package=lifecontingencies) | cross-check of hand-coded life calculations | L42–L44 |
| [StMoMo](https://cran.r-project.org/package=StMoMo) | `EWMaleData`, `lc`, `cbd`, `bootstrap`, `simulate` | L45–L51, L54 |
| [demography](https://cran.r-project.org/package=demography) | `fr.mort` | L52 |
| [ChainLadder](https://cran.r-project.org/package=ChainLadder) | `RAA`, `GenIns`, `MackChainLadder`, `BootChainLadder` | L55–L58 |

Simulations (L12, L13, L18, L24, L39, L40, L70, and the bootstraps in L9, L19, L33, L47, L54, L58) state their sample size and seed in the exercise pack below.

## Supplementary

- **Package vignettes**: those for actuar, fitdistrplus, StMoMo and ChainLadder are good worked companions.
- **People to look up**: Paul Embrechts, Alexander McNeil, Rüdiger Frey, Mary Hardy, Thomas Mack, Mario Wüthrich, Andrew Cairns, David Blake.
- **Unexpected connections**: extreme value theory in flood and sea-level engineering (Port Pirie); ruin theory and queueing theory; guarantees as options linking life insurance to derivative pricing.
- **Wild cards only**: flood, blockchain and project-risk frameworks are neighbouring fields and are not lesson sources.

## Exercise inputs and answer keys

For the tutor. Give the student the inputs; hold back the keys until they have answered. Use these numbers every time.

**How the keys were produced.** They were computed with independent code (JavaScript), not in R. Data keys use the files shipped in evir 1.7-4 (`danish`) and StMoMo 0.4.1 (`EWMaleData`), the CAS CSV, and the standard GenIns triangle (the computed chain-ladder total 18,680,856 and Mack error 2,447,095 reproduce the published figures). Keys added or revised for #370 (L11, L14, L15, L17–L19, L22, L23, L26–L28 and the conditional quantiles in L4 and L6) were also computed in JavaScript, from the data files in qrmdata 2025-07-24-3, ismev 1.43, actuar 3.3-7 and CASdatasets at commit 8a37c3c; none was run in R. Expect small differences from R through optimiser tolerance. Monte Carlo and bootstrap answers also differ through random number generators: accept the stated tolerance, and do not expect `set.seed(2026)` to reproduce a key digit for digit. Where a pack says "no numeric key", judge the listed checks and do not invent a number.

**Invented data.** Meridian Mutual, the BF premiums, the liability schedule and the annuity book are illustrative and made up for this course.

### Pack L2: excess models above 1M DKK
- Pacing: in the lesson, teach conditioning on the threshold and what fixing θ = 1 does to the Lomax. The four fits and the likelihood-ratio test are the lab the student runs between messages.
- Data: `evir::danish` has 2,167 losses in millions of DKK; 11 equal exactly 1. Use the n = 2,156 with X > 1, and Y = X − 1 > 0.
- Fits on Y (log-likelihoods are comparable): shifted lognormal μ = −0.262, σ = 1.497, logL = −3364.5. Shifted gamma shape 0.551, rate 0.230, logL = −3712.4. Lomax, free shape α = 1.655 and scale θ = 1.566, logL = −3339.7. Lomax with θ = 1 fixed: α = 1.264, logL = −3355.7.
- Which model is which: Lomax on Y has S_Y(y) = (θ/(y+θ))^α (actuar `ppareto(shape, scale)`), so S_X(x) = (θ/(x−1+θ))^α. With θ free this is a Pareto II on X located at 1. Only θ = 1 gives the one-parameter Pareto I, S_X(x) = x^(−α) (actuar `ppareto1(shape, min = 1)`).
- Likelihood-ratio test of θ = 1: statistic 32.0 on 1 df, p < 0.001. Reject the restriction.

### Pack L4: naive, shifted and truncated at 1
Every quantile and tail probability below is **conditional on X > 1**.

| Fit | Parameters | logL | q99 | q99.9 | P(X>10) | P(X>50) |
|---|---|---|---|---|---|---|
| Naive lognormal (fitted ignoring the threshold, then conditioned) | μ 0.791, σ 0.716 | −4044.8 | 12.1 | 20.8 | 0.020 | 0.000008 |
| Shifted lognormal on X − 1 | μ −0.262, σ 1.497 | −3364.5 | 26.0 | 79.6 | 0.050 | 0.0028 |
| Truncated lognormal on X, f(x)/(1 − F(1)) | μ −4.21, σ 2.11 | −3343.9 | 24.3 | 81.4 | 0.044 | 0.0026 |
| Empirical (n = 2,156) | | | 26.1 | 132 | 0.051 | 0.0032 |

- **Grade two things separately.** (1) Threshold ignorance, on purpose: read as a model of all losses, the naive fit gives unconditional q99 = 11.7 and q99.9 = 20.2 with no condition at all. (2) The like-for-like comparison: condition that same fitted lognormal on X > 1, F⁻¹(F(1) + p(1 − F(1))), giving the table's 12.1 and 20.8. Do not compare 11.7 with a conditional quantile.
- The naive logL −4044.8 is not on the same observation scheme as the others. Its parameters in the conditional likelihood give −3732.9; the naive fit did not maximise that, so it stays out of the AIC ranking (pack L8).
- The shifted likelihood has no 1 − F(1) term: it is a model of the excess. The truncated model is a different model of X itself; its fit implies P(X > 1) of only about 0.023.
- Truncated μ and σ trade off strongly (a flat ridge heading toward Pareto-like behaviour). Start the optimiser at several points and judge the fit by quantiles, not by μ.
- The empirical q99.9 rests on about two observations.

### Pack L5: diagnostics and the tail verdict
- 99.9% quantiles, conditional on X > 1: naive lognormal 20.8, shifted lognormal 79.6, truncated lognormal 81.4, Lomax 101, Pareto I 236, empirical 132.
- QQ plots: put model quantiles on the horizontal axis and sorted data on the vertical, e.g. `qqplot(qlnorm(plnorm(1, m, s) + ppoints(n) * plnorm(1, m, s, lower.tail = FALSE), m, s), sort(x))` for the truncated fit and `qqplot(qlnorm(ppoints(n), m, s), sort(x - 1))` for the shifted one. With these axes, points bending **above** the line mean the data tail is heavier than the model.
- `evir::qplot` compares only with exponential or GPD quantiles, so it cannot draw a lognormal QQ plot. It also swaps the axes (data horizontal), so there a **concave** bend means heavier than the reference. State the axis convention before reading curvature.
- Verdict to reach: the dramatic lognormal miss belongs to the naive fit. With the threshold handled, the lognormal still sits below the Pareto-type fits far out, but the gap is much smaller and the data are too thin at 99.9% to settle it. Ask for QQ and mean-excess plots for both lognormals before accepting any verdict. Formal ranking waits for L8.

### Pack L6: deductible d = 2
- Setup: d = 2 is on the ground-up loss X in millions of DKK. Keep losses with X > 2 and record them ground-up: n = 903. Every quantile below is **conditional on X > 2**.

| Fit | Parameters | q99 | q99.9 |
|---|---|---|---|
| Naive lognormal (fitted ignoring the deductible, then conditioned) | μ 1.422, σ 0.696, logL −2239.1 | 21.8 | 36.9 |
| Shifted lognormal on X − 2 | μ 0.235, σ 1.589, logL −1912.2 | 53.0 | 174 |
| Truncated lognormal, f(x)/(1 − F(2)) | μ −11.31, σ 3.13, logL −1901.2 | 47.1 | 185 |
| Truncated Pareto I, minimum 2 | α 1.371 (SE 0.046) | 57.5 | 308 |
| Pareto I with minimum wrongly left at 1, then conditioned | α 0.703 | 1,399 | 36,994 |
| Empirical | | 42.0 | 163 |

- Grade separately: read literally, with no condition, the naive lognormal gives 21.0 and 35.7, and the wrong-minimum Pareto 699 and 18,497. Those show what ignoring the deductible claims; the table rows are the comparison. The naive logL is not comparable with the conditional fits and takes no part in an AIC ranking.
- Key point: ignoring the deductible makes the lognormal tail far too light, and makes the Pareto with the wrong lower bound far too heavy. The direction of the bias depends on the family.
- `actuar::coverage(dlnorm, plnorm, deductible = 2)` is the density of the **payment** Y = X − 2, so fit it to y = x − 2. It equals f(y + 2)/(1 − F(2)), the truncated density moved to the payment scale; it is not the shifted model.
- Check on extrapolation: the truncated lognormal implies P(X > 2 given X > 1) = 0.415; observed 903/2156 = 0.419.

### Pack L7: add a policy limit of 20
- Setup: same 903 losses; the insurer records min(X, 20). 36 are censored.
- Log-likelihood: Σ over uncensored of log f(x) + 36·log S(20) − 903·log S(2).
- Truncated and censored lognormal: q99 = 51.8, P(X > 20 given X > 2) = 0.0410 (empirical 0.0399). The parameters (μ ≈ −21, σ ≈ 4.1) are extreme and unstable; accept different values with the same quantiles.
- Treating capped values as exact (truncation kept): lognormal q99 falls to 31.5.
- Pareto I, minimum 2: censored α = 1.358 (SE 0.046); capped values as exact 1.414; capped rows dropped 1.560.
- In `fitdistcens`, pass custom truncated density and CDF functions: the function supplies the censoring, you supply the truncation.
- Cross-check on the payment scale: `coverage(dlnorm, plnorm, deductible = 2, limit = 20)` takes the limit on the ground-up scale and puts the point mass at y = 20 − 2 = 18, so fit it to y = min(x, 20) − 2.

### Pack L8: loss elimination (losses above 1M DKK, empirical)
- E[X] = 3.397; E[min(X, 2)] = 1.667; loss elimination ratio 0.491.
- Expected payment per loss E[(X − 2)+] = 1.731; per payment 1.731 / (903/2156) = 4.132. Units: million DKK. "Per loss" means per loss above 1M.
- AIC = 2k − 2 logL, for models of X conditional on X > 1 (shifted fits count, since X = Y + 1 has Jacobian 1).
- AIC ranking: Lomax (free) 6683.4; truncated lognormal 6691.8; Pareto I 6713.4; shifted lognormal 6733.0; shifted gamma 7428.8.
- The threshold-ignoring lognormal is not ranked: it was fitted to a different likelihood.

### Pack L9: intervals for the tail index
- Pareto I on X > 1: α̂ = 1.264, SE = α̂/√2156 = 0.0272, 95% interval 1.211 to 1.318.
- 99.9% quantile 0.001^(−1/α): 236, interval 189 to 300.
- `bootdist` with niter = 1000, set.seed(2026), should agree closely.
- The free Lomax gives 101, outside that interval: the interval measures parameter error inside one model, not model error.

### Pack L11: claim counts on freMTPL2
- Data: `freMTPL2freq` and `freMTPL2sev` from the dutangc/CASdatasets repository at commit 8a37c3c (data directory). Copies from other sources differ: check the counts first.
- Preparation: cap Exposure at 1 (1,224 rows exceed it); no other filter. Count each policy's rows in `freMTPL2sev` and use that count as N (0 if none). If it disagrees with `ClaimNb`, the row count wins and the student reports how many differ.
- Check: 677,991 policies; 26,444 severity rows, none without a policy; at this commit `ClaimNb` disagrees nowhere. Total capped exposure about 358,500 years.
- Models: intercept only, `glm(N ~ offset(log(Exposure)), family = poisson)` and `MASS::glm.nb(N ~ offset(log(Exposure)))`.
- Reference: Poisson rate 0.0738 per year, Pearson dispersion 1.82, logL −111,289 (AIC 222,580). Negative binomial rate 0.0746, θ = 0.571, logL −110,668 (AIC 221,340).
- Rubric (one point each): offset, not Exposure as a covariate; data preparation reported; dispersion above 1 read as overdispersion or missing rating factors; AIC compared on the same response. A rate near 0.039 is claims per policy with exposure ignored: an implementation error.

### Pack L12: aggregate loss
- N ~ Poisson(50), X ~ lognormal(0, 1.2), EUR m. E[S] = 102.72, SD = 29.84.
- The tail is described with two plain distribution quantities, the 99.5th percentile of S and the mean of S over its worst 0.5% of outcomes. L13 and L14 name these VaR and TVaR/ES; this lesson needs neither name.
- Fine-grid exact values: 99.5th percentile = 209.9, mean of the worst 0.5% = 242.5.
- Normal approximation: 179.6 and 189.0 (both far too low).
- Panjer with step 0.05 should be within about 0.5. Simulation, 100,000 runs, set.seed(2026): percentile within about ±3, tail mean within about ±5.

### Pack L13: two bonds
- Exact: each bond's 95% VaR = 0; the sum has 95% VaR = 100, because P(at least one default) = 0.0784 (both: 0.0016). Simulation: 1,000,000 draws, set.seed(2026).

### Pack L14: empirical VaR and ES on the S&P 500
```r
data("SP500", package = "qrmdata")
r <- diff(log(SP500["2000-01-03/2015-12-31"]))[-1]   # 4,024 daily log-returns
loss <- -as.numeric(r)
v <- quantile(loss, c(0.975, 0.99))                  # type 7
sapply(v, function(q) mean(loss[loss > q]))
PerformanceAnalytics::VaR(r, p = 0.975, method = "historical")
PerformanceAnalytics::ES(r, p = 0.975, method = "historical")
```
Repeat the last two with p = 0.99.

| Level | VaR | ES | losses above VaR |
|---|---|---|---|
| 97.5% | 0.02596 | 0.03856 | 101 |
| 99% | 0.03510 | 0.05113 | 41 |

- PerformanceAnalytics returns the same numbers with a **negative** sign (left tail of returns).
- `ES()` and `VaR()` default to `method = "modified"` (Cornish–Fisher). A student who omits `method` gets a different estimator: not an error in R, but not comparable with the table.

### Pack L15: rolling forecasts
- Series: `data("SP500", package = "qrmdata")`; `loss <- -as.numeric(diff(log(SP500["2000-01-03/2015-12-31"]))[-1])`. Forecast every day from 2005-01-03 (2,769 days) from the previous 500 losses w only.
- Each model gives **99% VaR** (for L17), **97.5% VaR** and **97.5% ES** (for L18).
- Historical: VaR_p = `quantile(w, p)`; ES = mean of the w above the 97.5% VaR. Normal: m = mean(w), s = sd(w); VaR_p = m + s·qnorm(p); ES = m + s·dnorm(qnorm(0.975))/0.025.
- Predictive distribution to keep for the L18 null: historical, a draw with replacement from that day's w; normal, N(m, s²).

| Model | days above 99% VaR (27.7 expected) | days above 97.5% VaR (69.2 expected) | above 99% in 2008 |
|---|---|---|---|
| Historical | 51 | 92 | 21 |
| Normal | 78 | 121 | 28 |

- Check: counts within 1 of the table; the student plots exceedance dates and says whether they bunch in 2007–2008.

### Pack L16: GARCH and filtered historical simulation (no numeric key)
```r
data("SP500", package = "qrmdata"); library(rugarch)
ret <- diff(log(SP500["2000-01-03/2015-12-31"]))[-1]
spec <- ugarchspec(variance.model = list(model = "sGARCH", garchOrder = c(1, 1)),
  mean.model = list(armaOrder = c(0, 0), include.mean = TRUE), distribution.model = "std")
roll <- ugarchroll(spec, ret, n.start = 1255, refit.every = 20,
  refit.window = "moving", window.size = 1000, solver = "hybrid", keep.coef = TRUE)
d <- as.data.frame(roll, which = "density")           # Mu, Sigma, Shape, Realized
```
- First forecast 2005-01-03. Both methods give 99% VaR, 97.5% VaR and 97.5% ES, as positive losses.
- GARCH-t, return quantile q_p = `qdist("std", p, shape = Shape)`: 99% VaR = −(Mu + Sigma·q_0.01); 97.5% VaR = −(Mu + Sigma·q_0.025); 97.5% ES = −(Mu + Sigma·∫₀^0.025 q_u du / 0.025) (`integrate`).
- FHS: every 20 days `ugarchfit` on the previous 1,000 returns; z = `residuals(fit, standardize = TRUE)`. For forecast days s to s+19 (first s = 1256; stop at the series end): `fs <- spec; setfixed(fs) <- as.list(coef(fit))`; `f <- ugarchfilter(fs, ret[(s-1000):(s+19)], n.old = 1000)`; mu and sigma are `fitted(f)` and `sigma(f)` at positions 1001 onwards. VaR = −(mu + sigma·quantile(z, p)); ES = −(mu + sigma·mean(z below its 2.5% quantile)).
- Predictive distribution to keep for the L18 null, as a return: GARCH-t, mu + sigma·`rdist("std", 1, shape = Shape)`; FHS, mu + sigma·(one draw from that block's z).
- Check: forecasts use earlier days only; non-converged refits are reported; VaR rises quickly in late 2008; compare exceedance counts and bunching with L15 (verify, do not assume).

### Pack L17: coverage and independence
- Kupiec worked check: 250 days, 99% VaR, 7 exceptions: LR = 5.50, p = 0.019 (chi-square, 1 df). Reject at 5%.
- Sign: the L15–L16 VaR is a positive loss; `VaRTest` wants left-tail returns. With `loss_test` the L15 losses from 2005-01-03 and `var99` the forecasts: `a <- VaRTest(alpha = 0.01, actual = -loss_test, VaR = -var99)`.
- `a$uc.LRstat` is Kupiec (1 df). `a$cc.LRstat` is **conditional coverage** (2 df), not independence. rugarch forms it as the sum, so independence is `ind <- a$cc.LRstat - a$uc.LRstat; pchisq(ind, 1, lower.tail = FALSE)`. The student should also build the 2×2 transition table by hand.
- Fixed series, 250 days with 3 exceptions (2.5 expected; rugarch prints floor = 2), every other day clean:
  - clustered, days 100, 101, 102: LR_uc 0.09, LR_ind 15.65, LR_cc 15.75 (coverage fine, independence rejected)
  - spread, days 50, 120, 190: LR_uc 0.09, LR_ind 0.07, LR_cc 0.17 (neither rejected)
- L15 series (2,769 days, 99%):

| Model | exceptions | LR_uc | LR_ind (p) | LR_cc |
|---|---|---|---|---|
| Historical | 51 | 15.88 | 5.85 (0.016) | 21.73 |
| Normal | 78 | 61.87 | 7.24 (0.007) | 69.11 |

- Then run the same calls on the two L16 series (no numeric key).

### Pack L18: ES backtest
- Z2 = Σ X_t·I_t / (T·α·ES_t) + 1, where X_t is the return (negative for a loss), I_t flags an exception of the **97.5%** VaR (α = 2.5%), and ES_t > 0. In losses: Z2 = 1 − Σ loss_t·I_t/(T·α·ES_t). Expected value 0 under a correct model; negative means underestimated risk.
- Worked case: T = 250 (6.25 exceptions expected), 10 exceptions each with loss = 1.1 × ES_t. Z2 = 1 − (10 × 1.1)/6.25 = −0.76. The statistic alone does not give a verdict: 5% rejection needs a null model or a stated rule.
  - Null stated: if every day's predictive loss is standard normal, simulation gives p ≈ 0.038 for Z2 ≤ −0.76: reject at 5%.
  - Approximate traffic light, stated in advance: reject if Z2 < −0.70 (T = 250). The paper's Table 4 puts the 5% level at −0.70 to −0.88 across Student-t tails and locations; with ν = 3 the cutoffs are −0.78 to −0.88, so −0.76 would **not** reject there.
- Simulating the null for real forecasts (10,000 paths, set.seed(2026)): for each day draw a loss from that model's predictive distribution (packs L15, L16), independently across days; flag it against that day's VaR; recompute Z2 with the same VaR_t and ES_t. p = share of paths with Z2 below the observed value.
- L15 series, T = 2,769:

| Model | Z2 | p | simulated 5% level |
|---|---|---|---|
| Historical | −0.48 (±0.01) | below 0.005 | about −0.25 |
| Normal | −1.21 (±0.01) | below 0.001 | about −0.20 |

- The −0.70 rule is for one year of data: do not apply it to these long series.

### Pack L19: intervals for VaR and ES
- Order statistics: n = 1,000 independent losses from a **continuous** distribution, sorted ascending, 99% VaR: the interval from the 983rd to the 997th order statistic has exact coverage 0.976, whatever that distribution is. It fails for dependent data such as returns.
- Interval target: the L15 **historical forecast** for the first trading day after 2015-12-31, computed from w = the last 500 losses (2014-01-08 to 2015-12-31). Point values: 97.5% VaR 0.01821, 99% VaR 0.02134, 97.5% ES 0.02427 (13 losses above VaR).
- Interval: `tsboot(w, function(x) { q <- quantile(x, 0.975); mean(x[x > q]) }, R = 2000, l = 20, sim = "fixed")`, set.seed(2026), percentile 95%. Reference: about 0.0187 to 0.0320, tolerance ±0.001.
- For an L16 filtered-historical-simulation forecast: resample the standardised residuals z with replacement, 2,000 times, holding the fitted GARCH parameters and tomorrow's mu and sigma fixed; recompute ES (no numeric key). This covers tail sampling only.
- Neither interval covers choice of model, parameter error in GARCH or a change of regime: that is what the L17–L18 backtests probe.

### Pack L21: quota share against excess of loss
- Portfolio of pack L12. Quota share cedes 40% of every claim. XoL layer "5 xs 2" applies **per claim**: reinsurer pays min(max(X − 2, 0), 5), unlimited free reinstatements, no aggregate deductible or cap. Ceded premium = 1.2 × expected ceded loss; no commission.
- **Tail capital** = net TVaR 99.5% − net expected loss, premium not deducted. Report the VaR version too.
- Gross: mean 102.72, VaR 209.9, TVaR 242.5; tail capital 139.7 (TVaR), 107.2 (VaR).

| Treaty | E[ceded] | Premium | Net mean | Net VaR | Net TVaR | Capital (TVaR) | Reduction per premium (TVaR / VaR basis) |
|---|---|---|---|---|---|---|---|
| Quota share | 41.09 | 49.31 | 61.63 | 125.9 | 145.5 | 83.8 | 1.13 / 0.87 |
| 5 xs 2 | 30.91 | 37.09 | 71.81 | 163.4 | 197.2 | 125.4 | 0.39 / 0.42 |

- Answer: the quota share reduces more tail capital per unit of ceded premium on both bases. Per unit of loading (8.22 and 6.18): 6.8 against 2.3. Reason: the layer stops at 7, and about 5.2% of claims (about 2.6 a year) exceed it.
- Simulation tolerance: about ±2% on tail figures.

### Pack L22: GLM pricing on freMTPL2
- Data and preparation: pack L11 (commit 8a37c3c, Exposure capped at 1, claim counts taken from the severity rows when the two disagree; severity rows with no policy dropped). Severity: one row per claim, all amounts, no cap.
- Factors: `age <- relevel(cut(DrivAge, c(-Inf, 25, 39, 59, Inf), labels = c("18-25", "26-39", "40-59", "60+")), ref = "40-59")`; VehGas with Diesel as reference.
- Frequency: `glm(N ~ age + VehGas + offset(log(Exposure)), family = poisson)`. Severity: `glm(ClaimAmount ~ age + VehGas, family = Gamma(link = "log"))`.

| Term | frequency relativity | severity relativity |
|---|---|---|
| Base (40-59, Diesel) | 0.0775 per year | 1,831 |
| 18-25 | 2.06 | 2.70 |
| 26-39 | 0.99 | 1.09 |
| 60+ | 0.85 | 1.18 |
| Regular | 0.88 | 1.05 |

- Pure premium of a cell = base × base × both relativities (base cell about 142).
- Severity dispersion about 51 (largest claim about 4.1 million), so severity relativities are very uncertain: the 18-25 coefficient 0.99 has standard error 0.16.
- Rubric: offset; claim-level severity; log links read as multiplicative; intervals given; large claims named as the weakness. Other defensible factors pass if the base checks match when refitted with this formula.

### Pack L23: Bühlmann–Straub on Hachemeister
- Data: `actuar::hachemeister`, 5 states, 12 quarters. Ratios `ratio.1`–`ratio.12` are average claim amounts; exposure weights `weight.1`–`weight.12` are **claim counts**.
- Reproduce the weighted (Bühlmann–Straub) fit: `cm(~state, hachemeister, ratios = ratio.1:ratio.12, weights = weight.1:weight.12)`.
- Collective premium 1683.7; between-state variance 89,639; within-state variance 139,120,026.

| State | claims | weighted mean | Z | premium |
|---|---|---|---|---|
| 1 | 100,155 | 2060.9 | 0.985 | 2055.2 |
| 2 | 19,895 | 1511.2 | 0.928 | 1523.7 |
| 3 | 13,735 | 1805.8 | 0.898 | 1793.4 |
| 4 | 4,152 | 1353.0 | 0.728 | 1443.0 |
| 5 | 36,110 | 1599.8 | 0.959 | 1603.3 |

- Teach plain Bühlmann first as the equal-weight case. Dropping `weights` gives one common Z (about 0.95): not the key. Ask why state 4 moves furthest toward the collective.

### Pack L24: ruin
- Exact ψ(u) = (1/1.1)·e^(−u/11): u = 0: 0.909; 5: 0.577; 10: 0.366; 15: 0.232; 20: 0.148. Adjustment coefficient R = 1/11 = 0.0909; Lundberg bound e^(−Ru).
- Simulation: 20,000 paths per u, set.seed(2026). Check ruin at claim times only. Stop a path at ruin or when surplus reaches 100 (the neglected ruin probability from there is 0.0001). Monte Carlo SE at most 0.0035.

### Pack L26: Port Pirie return level
- Data: `ismev::portpirie$SeaLevel`, 65 annual maxima (metres). `fit <- gev.fit(portpirie$SeaLevel)`.
- GEV: μ 3.87, σ 0.198, ξ −0.050.
- Target: the **100-year** return level, exceeded in a year with probability 0.01: 4.69 m.
- 95% interval by profile likelihood, `gev.prof(fit, m = 100, xlow = 4.4, xup = 5.5)`: about 4.49 to 5.26. The delta method (symmetric) gives about 4.38 to 5.00.
- Rubric: state return period and method; explain why the profile interval is longer above than below; "once every 100 years" read as a schedule is wrong.

### Pack L27: peaks over threshold
- Danish anchors (all 2,167 losses, millions of DKK, GPD on excesses): u = 10, 109 excesses, ξ 0.497, β 6.98; u = 20, 36 excesses, ξ 0.684, β 9.63.
- Rainfall: `ismev::rain`, 17,531 daily values (mm). Draw `mrl.plot(rain)` and `gpd.fitrange(rain, 10, 50)`, then `gpd.fit(rain, 30)`.
- Key at u = 30: 152 excesses, σ 7.44 (SE 0.96), ξ 0.18 (SE 0.10), negative log-likelihood 485.1.
- For comparison: u = 20 gives 570 excesses, ξ 0.13; u = 40 gives 44 excesses, ξ 0.01.
- Rubric: another threshold passes if the student shows stability evidence and the number of excesses; reporting ξ without its standard error, or fitting the raw values above u instead of the excesses, fails.

### Pack L28: declustering the Dow Jones
- Data: `ismev::dowjones`. Loss return in per cent: `y <- -100 * diff(log(dowjones$Index))` (1,303 values; positive is a fall).
- Threshold u = 2, run length r = 4: a cluster ends after at least 4 consecutive days at or below u.
- `d <- decluster(y, threshold = 2, r = 4, method = "runs")`; `extremalindex(y, 2, method = "runs", run.length = 4)`.
- Key: 42 exceedances in 34 clusters; runs extremal index 0.81. The intervals estimator, `extremalindex(y, 2)`, gives about 0.74.
- Sensitivity: r = 1 gives 41 clusters, r = 10 gives 23.
- Fit the GPD to the 34 cluster maxima (excess over 2): σ about 0.73, ξ about 0.24.
- Rubric: sign of the losses, threshold, run length and cluster count all stated; counts that treat every exceedance as independent fail.

### Pack L32: censored copula fit (no numeric key)
- Pacing: in the lesson, derive the two likelihood contributions; the fitting code is the lab, run between messages.
- `copula::loss`: 1,500 claims with columns loss, alae, limit, censored (34 censored).
- Margins: Kaplan–Meier for loss (event = not censored), ranks/(n+1) for ALAE. Likelihood: uncensored rows log c(u, v); censored rows log P(U > u given V = v) = log(1 − C(u given v)). With ALAE in column 1, `cCopula(cbind(v, u), cop)[, 2]` gives C(u given v).
- Maximise over the copula parameters for Gaussian and Gumbel. For t, hold the degrees of freedom fixed: `tCopula(df = k, df.fixed = TRUE)` for k in 4, 6, 8, 10, 15, 20, maximise ρ at each, keep the best k and count k as a parameter in AIC.
- Compare with (a) censored rows dropped and (b) flag ignored, reporting parameters, Kendall's tau and upper tail dependence. Standard errors from this two-stage hand fit ignore marginal uncertainty.

### Pack L33: complete-case goodness of fit, a sensitivity check (no numeric key)
- Pacing: the lesson teaches what the test asks and what dropping rows does; the bootstrap runs afterwards.
- `gofCopula` on the 1,466 uncensored rows (pseudo-observations recomputed on those rows), N = 1,000, set.seed(2026), `simulation = "pb"`. For t use `tCopula(df = k, df.fixed = TRUE)` with L32's k: the Sn statistic is not available with free degrees of freedom.
- This tests a **selected complete-case sample** against a family refitted inside the call, so it does not validate the censored fit of L32: dropping capped rows removes large losses, and neither the censoring mechanism nor the marginal fits are repeated in the bootstrap.
- Check: statistic and p-value per family; the student states what is and is not established, and mentions ties.
- A censoring-aware bootstrap (simulate pairs, apply policy limits, refit margins and copula each time) is what validation would need. It is outside this course; ask the student to describe it, not to claim it.

### Pack L35: option payoff, risk-neutral value, then Merton
- Segment 1, before any Merton formula. A call with strike D on assets V pays max(V − D, 0). Debt due at D receives min(V, D), so equity is that call and debt = assets − equity.
- One-period check: assets 100 today, 130 or 80 in a year, one-year simple rate 5%, D = 100. The risk-neutral probability q makes the asset earn the risk-free rate: 130q + 80(1 − q) = 105, q = 0.5. Equity = 0.5 × 30/1.05 = 14.29; debt = 85.71. q is a pricing weight, not the real-world probability.
- Segment 2, Merton (lognormal V): V = 120, D = 100, T = 1, r = 3% continuous, σ = 25%, μ = 8%.
- d1 = 0.974, d2 = 0.724; equity 25.91; debt 94.09; risk-neutral PD N(−d2) = 23.4%; real-world PD (μ in place of r) 17.8%; credit spread about 309 basis points.

### Pack L37: IRB capital
- PD 2%, LGD 45%, EAD 1,000 in total, M = 2.5, corporate formula without firm-size adjustment.
- Correlation R = 0.12·w + 0.24·(1 − w), w = (1 − e^(−50·PD))/(1 − e^(−50)): R = 0.1641. Conditional PD at 99.9% = 0.1903.
- b = (0.11852 − 0.05478·ln PD)² = 0.1108; maturity adjustment (1 + (M − 2.5)b)/(1 − 1.5b) = 1.199.
- K = 0.0919 (0.0766 before the maturity adjustment, i.e. M = 1); capital 91.9; RWA 1,148.5.

### Pack L38: tranches, then AIG
**Segment 1: tranche loss.** Pool: two loans of 100, each PD 10%, loss given default 100%, one year, no discounting or risk premium, so premium = expected loss. Equity takes the first 100 of loss, senior the second.

| P(both default) | equity expected loss | senior expected loss |
|---|---|---|
| 1% | 19% | 1% |
| 3% | 17% | 3% |
| 10% | 10% | 10% |

- 1% is independence and 10% perfect dependence. Pool expected loss stays 10%; dependence moves it from equity to senior. A model that understates joint default underprices the senior tranche (here premium 1 per 100 against 10).

**Segment 2: case, run as its own exercise.** Causal-chain rubric, one point per link, each marked established or interpretation:
1. AIG Financial Products sold CDS on super-senior multi-sector CDO tranches backed by mortgages.
2. Collateral terms tied calls to market values and AIG's ratings; falls and downgrades triggered calls.
3. Second channel: AIG's securities lending, using securities from its life insurance subsidiaries, put cash collateral into mortgage-backed securities that turned illiquid; borrowers could demand cash at short notice.
4. The Financial Products liquidity crunch caused the equivalent of a run on securities lending (testimony quoted by the Congressional Oversight Panel: about $24 billion demanded 12–30 September 2008). The two drains fed each other.
5. Parent could not raise the cash; Federal Reserve rescue, September 2008.
- Source for links 3–4: the Panel's June 2010 report. The tranche arithmetic does not show that a copula caused AIG's failure.

### Pack L39: simulation against ASRF and IRB
- Fixed ρ = 0.15: conditional PD at 99.9% = 0.1763; ASRF loss quantile 1000 × 0.45 × 0.1763 = 79.35, including expected loss 9.
- Exact quantile for 1,000 obligors: 178 defaults = 80.1. Simulation with 100,000 scenarios, set.seed(2026): roughly 80, tolerance about ±4.
- Mapping: at the same ρ, unexpected loss 79.35 − 9 = 70.35, so K = 0.0703 with no maturity adjustment. IRB then changes ρ to 0.1641 (K = 0.0766) and applies maturity 1.199 (K = 0.0919). Do not compare 80 with 91.9 directly.

### Pack L40: operational risk
- N ~ Poisson(20) a year, severity lognormal(10, 2) in currency units; 1,000,000 simulated years, set.seed(2026). Capital quantile: annual 99.9% VaR.
- VaR ≈ 56.2 million; expected loss 3.26 million; unexpected loss ≈ 52.9 million (±2% for simulation).
- Single-loss approximation F⁻¹(1 − 0.001/20) = 52.8 million; adding (λ − 1)·E[X] gives 55.8 million.
- Sensitivity: σ = 2.2 gives 119.5 million; λ = 40 gives 80.1 million. Severity dominates.

### Pack L42: survival
- Standard Ultimate Survival Model: t_p_x = exp(−A·t − (B/ln c)·c^x·(c^t − 1)).
- q_65 = 0.005915; 10_p_65 = 0.9009; 20_p_45 = 0.9550; curtate expectation at 65 = 22.24 years.

### Pack L43: present values at 5%
- ä_45 = 17.816, A_45 = 0.1516; ä_55 = 16.060, A_55 = 0.2352; ä_65 = 13.550, A_65 = 0.3548. Check A = 1 − d·ä with d = 0.05/1.05.
- 10-year term assurance at 55: 0.0247; 10-year pure endowment 0.5934; ä_55:10 = 8.019.

### Pack L44: reserve
- Whole life, sum 100,000 paid at end of year of death, age 45, annual premiums, 5%, no expenses. Premium P = 850.96. Reserve at year 10 = 100,000·A_55 − P·ä_55 = 9,858 (equivalently 100,000·(1 − ä_55/ä_45)).

### Pack L45: Lee–Carter by SVD
- `EWMaleData`, England and Wales males, ages 55–89, years 1961–2011 (the data stop in 2011). a_x = row mean of log central death rates; svd() of the centred matrix; rescale so Σb = 1.
- SVD key: first component 98.5% of centred sum of squares; k_1961 = 11.66, k_2011 = −20.74; b at 55, 65, 75, 89 = 0.0314, 0.0351, 0.0297, 0.0150; a_65 = −3.683.
- Poisson fit (`lc(link = "log")`): k_1961 ≈ 11.42, k_2011 ≈ −21.76; b ≈ 0.0321, 0.0351, 0.0294, 0.0149.
- Why they differ: SVD least squares weights every cell equally on the log scale; Poisson likelihood weights by deaths. `demography::lca` additionally re-adjusts k by default (`adjust = "none"` gives the unadjusted version).

### Pack L46: forecasting k_t
- From the SVD fit: drift −0.648, innovation SD 0.831, drift SE 0.118 (50 differences).
- k_2031 mean −33.70. 95% interval, process only: −40.99 to −26.42. With drift uncertainty, variance s²(h + h²/50): −42.32 to −25.08.
- m(65, 2031) = 0.0077, process-only interval 0.0060 to 0.0100; observed m(65, 2011) = 0.0117.

### Pack L47: residual bootstrap (no numeric key)
- Poisson Lee–Carter, ages 55–89; `bootstrap(fit, nBoot = 1000, type = "residual")`, then `simulate(..., nsim = 1, h = 20)`; set.seed(2026) before each. Total 1,000 paths.
- Check: compare 95% widths of m(65, 2031) with a process-only simulation of the same Poisson fit; report which sources are now included (a_x, b_x, k_t estimation and process) and which are not (choice of model).

### Pack L48: residuals (no numeric key)
- Plot deviance residuals of the Poisson fit by calendar year and age (`plot(residuals(fit), type = "colourmap")`). Check: the student identifies diagonal structure, converts it to years of birth (t − x), and explains why a_x + b_x·k_t cannot produce it. Read the cohorts off the plot; do not assert them in advance.

### Pack L49: backtest
- SVD Lee–Carter, ages 55–89, fitted 1961–1995: drift −0.453, SD 0.867, k_1995 = −9.60. Forecast log m for 1996–2011 (560 cells). Interval: ±1.96·|b_x|·s·√h.
- Process only: 283 of 560 inside = 50.5% (nominal 95%). Of the misses, 275 observed below the interval (mortality fell faster) and 2 above.
- Adding drift uncertainty (h + h²/34): 311 inside = 55.5% (247 below, 2 above).
- By year (process only, cells inside out of 35): 1996: 29; 2003: 18; 2011: 7. Mean observed minus forecast log m: −0.018, −0.115, −0.285.
- The interval omits a_x and b_x uncertainty and cell-level residual noise.

### Pack L52: Li–Lee (no numeric key)
- `demography::fr.mort`, series female and male (total for the common factor), ages 55–89, years 1961–2005.
- Stage 1: svd() of log total rates centred by age gives B_x, K_t (ΣB = 1, ΣK = 0). Stage 2, per sex: a_{x,i} = mean log rate; svd() of log m − a_{x,i} − B_x·K_t gives b_{x,i}, k_{t,i} (same constraints). Forecast K by random walk with drift and each k_i by AR(1).
- Check: constraints hold; each AR coefficient is reported and |φ| < 1 (if not, say that the coherence assumption fails here); forecast female/male rate ratios settle instead of diverging.

### Pack L53: preprint critique
- Claim: Hybrid-Lift (hierarchical LSTM plus a mean-bias correction) "outperforms Li-Lee by 17.40% in Sweden and 12.57% in West Germany" on 2012–2020. Data: Human Mortality Database, both sexes combined, 1956–2020, six populations; training to 2011.

| Population | Li–Lee RMSE | Hybrid-Lift RMSE | Change |
|---|---|---|---|
| Sweden | 2.7537 | 2.2744 | 17.4% better |
| West Germany | 0.9015 | 0.7882 | 12.6% better |
| Netherlands | 2.6024 | 2.4871 | 4.4% better |
| Norway | 7.9833 | 7.7026 | 3.5% better |
| Japan | 4.5646 | 4.6245 | 1.3% worse |
| Switzerland (primary case) | 1.3115 | 1.3387 | 2.1% worse |

- The table was extracted from the HTML version of v1; check it against the paper before the lesson.
- Key points: the bias correction is computed on 2012–2020, the window used for evaluation, so this is not a clean out-of-sample test; the headline names the two best of six and the primary case is worse; one seed, nine years, and the window includes 2020; RMSE on period indices says nothing about interval coverage (L49) or annuity values (L54).
- No replication is required (the database needs registration).

### Pack L54: annuity book
- 600 men aged 65 and 400 aged 75 on 1 January 2012, each paid 10,000 (EUR) at the end of every year survived. Spot discount rate for year t: 3.0% + 0.1% × min(t − 1, 10).
- Mortality: SVD Lee–Carter, ages 55–100, 1961–2011 (drift −0.723, SD 1.006, k_2011 = −23.05). Follow each cohort: the rate in year 2011 + t applies at age x + t − 1. q = 1 − exp(−m), from fitted (not observed) 2011 levels. Ages 101–110 use b and a at age 100; nobody survives past 110.
- Central: annuity factor 12.62 at 65 and 8.42 at 75; book 109.4 million. With no further improvement (k held at 2011): 104.1 million.
- 100,000 simulated paths, set.seed(2026). Process only: 95% range 105.6 to 113.0; 99.5% value 114.2, so 4.8 million (4.4%) above central. With drift uncertainty: 105.1 to 113.6; 99.5% value 114.9, so 5.5 million (5.1%). Tolerance about ±0.2.
- This is a run-off measure, not the one-year Solvency II VaR.
- Swap: scheme pays a fixed leg of 102% of central expected payments and receives actual payments. The fee has present value 2.19 million; set it against the tail it removes.

### Pack L56: Bornhuetter–Ferguson on GenIns
- Premiums, origin 1 to 10: 4,800,000; 5,600,000; 5,700,000; 5,800,000; 5,100,000; 5,500,000; 6,000,000; 6,400,000; 6,700,000; 7,000,000. ELR 85%. No tail factor.
- Cumulative development factors to ultimate, origin 1 to 10: 1, 1.0177, 1.0956, 1.1547, 1.2543, 1.3845, 1.6252, 2.3686, 4.1387, 14.4466.
- BF reserve = premium × ELR × (1 − 1/CDF): 0; 82,900; 422,914; 660,358; 878,822; 1,298,327; 1,961,918; 3,143,267; 4,318,964; 5,538,138. Total 18,305,609.
- Chain ladder: 0; 94,634; 469,511; 709,638; 984,889; 1,419,459; 2,177,641; 3,920,301; 4,278,972; 4,625,811. Total 18,680,856.
- Sensitivity: ELR 75% gives 16,152,008; 95% gives 20,459,210. Latest origin: BF 5.54m (prior ultimate 5.95m, 93.1% unreported) against chain ladder 4.63m.

### Pack L57: Mack on GenIns
- With est.sigma = "Mack": total standard error 2,447,095 (13.1% of the reserve); latest origin 1,363,155. Process component 1,878,292 and parameter component 1,568,533 add in squares. The package default for est.sigma differs, giving a slightly different error.
- Interval, an **added assumption** Mack's model does not make: take the reserve as lognormal with mean R and standard deviation se. σ² = ln(1 + (se/R)²), μ = ln R − σ²/2, 95% interval exp(μ ± 1.96σ). R = 18,680,856 gives σ = 0.1304 and 14.3 to 23.9 million.
- `quantile()` on a MackChainLadder object uses a Cornish–Fisher expansion with an estimated skewness, so it gives a different answer. Either is acceptable when named; L77 grades the lognormal one.

### Pack L58: Schedule P backtest (of the ODP bootstrap interval)
- `wkcomp_pos.csv` (accident years 1988–1997), GRCODE 86, `CumPaidLoss_D`; premium is EarnedPremNet_D (file units). Fit on cells with DevelopmentYear ≤ 1997. Realised reserve = lag-10 paid minus paid at end-1997.
- Pacing: segment 1 teaches the ODP bootstrap; the data lab and the diagnosis follow.
- Show only this upper triangle at first:

| AY | Premium | Cumulative paid known at end-1997, from lag 1 |
|---|---|---|
| 1988 | 394742 | 70571, 155905, 220744, 251595, 274156, 287676, 298499, 304873, 321808, 325322 |
| 1989 | 374252 | 66547, 136447, 179142, 211343, 231430, 244750, 254557, 270059, 273873 |
| 1990 | 280320 | 52233, 133370, 178444, 204442, 222193, 232940, 253337, 256788 |
| 1991 | 313982 | 59315, 128051, 169793, 196685, 213165, 234676, 239195 |
| 1992 | 252698 | 39991, 89873, 114117, 133003, 154362, 159496 |
| 1993 | 201055 | 19744, 47229, 61909, 85099, 87215 |
| 1994 | 174381 | 20379, 46773, 88636, 91077 |
| 1995 | 146366 | 18756, 84712, 87311 |
| 1996 | 93294 | 42609, 44916 |
| 1997 | 7651 | 691 |

- Fit key: chain-ladder reserve 193,320; Mack standard error 58,633 (est.sigma = "Mack"). ODP bootstrap, R = 10,000, set.seed(2026), gamma process error: mean about 195,000, SD about 54,600, 95% range about 102,000 to 311,000 (tolerance a few per cent).

**Checkpoint**: the student freezes the model and writes down the reserve, the 95% range and what would count as failure. Only then give the later diagonals; no refit or change of method counts afterwards.

| AY | Later cumulative paid, up to lag 10 |
|---|---|
| 1989 | 277574 |
| 1990 | 261166, 263000 |
| 1991 | 245499, 247131, 248319 |
| 1992 | 164013, 166212, 167397, 168844 |
| 1993 | 88602, 89444, 89899, 90446, 90686 |
| 1994 | 92583, 93346, 93897, 94165, 94558, 94730 |
| 1995 | 89200, 90001, 90247, 90687, 91068, 91001, 91161 |
| 1996 | 46981, 47899, 48583, 49109, 49442, 49073, 49161, 49255 |
| 1997 | 2085, 2795, 2866, 2905, 2909, 2908, 2909, 2909, 2909 |

- Realised 45,916, below the bootstrap 0.5th percentile (about 77,000). By AY 1988–1997, realised: 0, 3701, 6212, 9124, 9348, 3471, 3653, 3850, 4339, 2218; chain ladder: 0, 2991, 12173, 19207, 20655, 17071, 27926, 44846, 46032, 2419.
- Diagnosis: premium shrinks sharply and recent accident years pay much faster than older ones, so the stable-development assumption fails. The bootstrap cannot see that. Only the ODP interval is backtested here; the Mack interval is not.

### Pack L61: immunisation
- Liabilities (EUR m): 20 at year 5, 30 at year 10, 25 at year 15. Flat 4% annual effective. Assets: zeros maturing at 3 and 20.
- Liability PV 50.587; Macaulay duration 9.747 (modified 9.372). PV weights 0.6031 (3-year) and 0.3969 (20-year): PV 30.509 and 20.078; face 34.319 and 43.993.
- Convexity Σ t(t+1)·PV/(1.04²·total PV): assets 160.8, liabilities 110.6, so Redington's third condition holds.
- Surplus change (assets minus liabilities): +100bp: +0.113; −100bp: +0.143. Twist s(t) = −100bp for t ≤ 3, linear to +100bp for t ≥ 20 (at 5, 10, 15 years: −76, −18, +41bp): −2.766 (assets 47.987, liabilities 50.753). Reverse twist: +3.497.

### Pack L62: GAO payoff
- At maturity the policyholder takes max(F, F·g·a65), so the cost is F·max(g·a65 − 1, 0), F = 100,000, g = 1/9 (111 of annuity per 1,000). a65 = annuity-due of 1 a year on the L42 survival model. Break-even a65 = 9.

| Rate | a65 | Cost | a65, force of mortality × 0.8 | Cost |
|---|---|---|---|---|
| 11% | 8.683 | 0 | 8.868 | 0 |
| 8% | 10.612 | 17,910 | 10.919 | 21,320 |
| 5% | 13.550 | 50,553 | 14.096 | 56,625 |
| 3% | 16.440 | 82,663 | 17.277 | 91,966 |

- Boyle and Hardy report a break-even rate near 5–6% on the old mortality basis; with this lighter model it is far higher. That gap is the mortality effect.

### Pack L63: GAO value ten years before maturity
- Value = g·F·P(0,T)·[f·N(d1) − 9·N(d2)], d1 = (ln(f/9) + σ²T/2)/(σ√T), d2 = d1 − σ√T. T = 10, σ = 10%, F = 100,000 fixed, policyholder assumed alive at T.
- Base: f = 13.550 and P = 1.05^(−10): d1 = 1.452, d2 = 1.136, bracket 4.709, value 32,125 (discounted intrinsic 31,035).
- Lighter mortality (f = 14.096): 35,610.
- Out of the money (f = 8.683, P = 1.11^(−10)): value about 3,755 although intrinsic value is zero.
- Simplifications to name: stochastic fund, correlation of fund and rates, survival, and the choice of annuity-rate dynamics (Boyle and Hardy treat these).

### Pack L64: what Equitable Life had provided, and when
- November 1998: Equitable told the Treasury that a "basic additional reserve" for the guarantees, on the basis requested, would have been about £675m at 31 December 1997 and £1,375m projected to 31 December 1998.
- December 1998 to January 1999: the Government Actuary's Department held that the guarantees had to be reserved in full. In January 1999 Equitable reported a financial reinsurance arrangement effective from 31 December 1998, costing £150,000 a year, paying out only if more than 25% by value of maturing guaranteed business took the guarantee. Credit for it was taken in the 1998, 1999 and 2000 regulatory returns; the Ombudsman later found (2008) that the regulator should not have allowed this for 1998 without a concession, nor without reflecting the treaty's economic substance.
- 1999: the regulatory returns held £1.6bn for the guarantee options before reinsurance and resilience, with the reinsurance cutting liabilities by almost £1.1bn; the company accounts held £200m.
- July 2000: *Hyman* ruled the differential terminal bonus policy unlawful, adding a liability (about £1.5bn) that the Society had not provided for. Sale failed; closed to new business 8 December 2000.
- Rubric: separate (a) late, disputed and inadequate provision, (b) the reinsurance and its limits, (c) the extra cost created by *Hyman*, (d) bonus over-allocation (Penrose). "There were no reserves" is wrong.
- Sources: Parliamentary Ombudsman, *The Prudential Regulation of Equitable Life* (June 2003); Government response, Cm 7538 (2009); Penrose (2004).

### Pack L66: Meridian Mutual balance sheet (EUR m)
- Assets 1,000 (including 5 of intangibles recognised at market value); best estimate 600; risk margin 45; other liabilities 55. No subordinated debt or own shares; all own funds eligible.
- Technical provisions 645; own funds 1,000 − 645 − 55 = 300.
- Separate risk-margin micro-exercise (not Meridian's 45): projected SCRs 40, 25, 12 for years 0, 1, 2, flat 3%: RM = rate × Σ SCR_t/1.03^(t+1) = rate × 73.38: 4.40 at 6%, 3.49 at 4.75% (the 2027 reform also changes other parts of the formula, ignored here).

### Pack L67: SCR and MCR
- Rules: SCR = 99.5% Value-at-Risk of **basic own funds over one year** (Directive Article 101(3)). MCR: the 85% one-year calibration belongs to the **linear function** (Article 129(1)(c)); the result is held between 25% and 45% of SCR (129(3)), and the absolute floor is applied after the corridor, so it can push the MCR above 45%.
- Meridian assumptions: no capital add-on; the absolute floor is below 49.5; all own funds eligible.
- SCR 198.0 (derived in L68–L69), own funds 300: solvency ratio 151.5%. Linear MCR 70 lies inside 49.5 to 89.1, so MCR = 70; MCR cover 429%.
- Corridor checks: linear 40 gives 49.5; linear 100 gives 89.1. With a hypothetical absolute floor of 60, linear 40 gives max(49.5, 60) = 60.
- Breach ladder: SCR breach needs a recovery plan within two months and restoration within six (extendable); MCR breach needs a finance scheme within one month and restoration within three.

### Pack L68: square-root aggregation
- Order (market, default, life, health, non-life) = (80, 25, 10, 20, 150). Matrix rows: market 1, .25, .25, .25, .25; default .25, 1, .25, .25, .5; life .25, .25, 1, .25, 0; health .25, .25, .25, 1, 0; non-life .25, .5, 0, 0, 1.
- SCR'·C·SCR = 42,450; square root 206.0; simple sum 285; diversification benefit 79.0.

### Pack L69: from modules to SCR
- Intangibles 0.8 × 5 = 4, so BSCR = 206.0 + 4 = 210.0.
- Operational (Delegated Regulation Article 204): min(0.3 × BSCR, Op) + 0.25 × Exp_ul, where Op is the basic charge and Exp_ul last year's expenses on life contracts where policyholders bear the investment risk. The 30% cap does not limit the second term.
- Meridian assumptions: Op = 18 (given), below the cap of 63.0; no unit-linked business (Exp_ul = 0), so the charge is 18. Loss-absorbing adjustment −30 (given, not derived).
- SCR = 210.0 + 18 − 30 = 198.0. Solvency ratio 151.5%; using the BSCR by mistake gives 142.8%.
- Check: with Exp_ul = 8 the operational charge is 18 + 2 = 20 and the SCR 200.0.

### Pack L70: matrix against copulas
- L_i = k_i·(e^(0.5·Z_i) − e^(0.125)), k1 = 32.10 (standalone 99.5% VaR 80), k2 = 60.19 (150). Both have mean 0 and the same skewed shape at **different scales**. Each marginal stays fixed across scenarios (Z_i standard normal: apply each copula to the uniforms, then qnorm).
- Copulas: Gaussian ρ = 0.25; t with 4 degrees of freedom, ρ = 0.25; Gumbel θ = 1.1917. All three have Kendall's tau 0.161.
- 99.5% VaR of the sum: simple sum 230; matrix with ρ = 0.25: 186.8; Gaussian 174.8; t(4) 185.8; Gumbel 192.5. Computed by numerical integration; 2,000,000 simulations, set.seed(2026), within about ±1.5.
- Upper tail dependence: Gaussian 0, t(4) 0.144, Gumbel 0.211.
- Matching tau leaves Pearson correlation and other features of dependence free to change: under the Gaussian copula the Pearson correlation of the losses is 0.227, not 0.25.
- Conclusion: this is sensitivity to copula choice at matched rank dependence. Here the matrix figure falls between the results, so it is neither a guaranteed upper nor lower bound. It says nothing about the true dependence between real SCR modules, which claim-level LOSS/ALAE data (L32) cannot tell you.

### Pack L73: Meridian risk appetite
- Own funds 300, SCR 198.0, ratio 151.5%, gross premium 150, net 1-in-200 catastrophe loss 60, motor claims reserve 18.7 (Mack SE 2.4, part of the best estimate of 600), liquid assets 180, stressed one-year outflow 90.
- Facts to find: cat loss is 20% of own funds; after it, ratio ≈ 121% (SCR held constant, no tax relief); own funds can fall only 3.0 before the ratio drops below 150% and 62.4 before 120%; liquidity cover 2.0×.
- Rubric (one point each per metric): definition and current value; limit; earlier trigger; owner and reporting frequency; escalation action with a deadline. Need 3 to 5 metrics covering solvency, catastrophe, reserve and liquidity. Any thresholds are acceptable if triggers sit before limits and the student confronts the current position (for example a 150% floor leaves almost no headroom).

### Pack L76: capstone, loss panel
- Severity (Danish fire, million DKK, losses above 1M, 1980–1990 data): Pareto I α = 1.264 (1.211 to 1.318); free Lomax as the model alternative (q99.9 101 against 236).
- Aggregate (EUR m, assumed parameters): gross VaR 99.5% 209.9; net of 40% quota share 125.9; net of 5 xs 2 163.4.
- Sensitivity, gross / net quota share: λ = 45: 195.2 / 117.1; λ = 55: 224.3 / 134.6; σ = 1.1: 171.6 / 103.0; σ = 1.3: 263.0 / 157.8.
- Must say: the severity data and the aggregate assumptions are different portfolios and currencies; the profile is a teaching composite.

### Pack L77: capstone, liabilities panel
- Motor reserve (GenIns read as EUR): 18.68m. Mack 95% lognormal interval (L57's added distributional assumption) 14.3 to 23.9; ODP bootstrap (10,000, set.seed(2026)) about 13.5 to 25.5.
- Annuity book (L54): 109.4m, 105.1 to 113.6 with process and drift uncertainty.
- Missing: model error, cohort effects (L48), poor historical coverage of Lee–Carter intervals (L49), development instability (L58).

### Pack L78: capstone, capital panel
- SCR 198.0 is a deterministic formula result: it has no confidence interval. Report input sensitivities and call them that.

| Change | SCR | Ratio |
|---|---|---|
| Base | 198.0 | 151.5% |
| Non-life −10% / +10% | 184.9 / 211.4 | 162.3% / 141.9% |
| Market −10% / +10% | 193.0 / 203.2 | 155.4% / 147.6% |

- Limitations that must appear: standalone SCRs, balance sheet and appetite figures are invented and not derived from the L76–L77 models; the annuity book and reserve are not reconciled to the best estimate of 600; aggregation choice matters (L70); own funds held constant in the sensitivities.

## Lesson by lesson

Links carried over from the previous revision were found by web search. Links added in this revision were checked to varying degrees; treat any link as unverified until you have opened it.

### Lesson 1: What does an actuary actually price?
- ▶ [What Do Actuaries Actually Do? Part 1: Pricing Car Insurance](https://www.youtube.com/watch?v=Wl6xOxSNR5U) — It answers the lesson's title question head-on, using a product everyone has bought: car insurance\.
- 📄 [A Beginner's Guide to the Casualty Actuarial Language \(Milliman\)](https://www.milliman.com/en/insight/a-beginners-guide-to-the-casualty-actuarial-language) — Working actuaries explain the jargon you'll hear in every pricing meeting, and they show frequency times severity becoming a loss cost\.
- 📄 [Ohio State actuarial pricing notes](https://people.math.osu.edu/ban.1/588/Pricing2011.pdf) — In one worked example, $30,000 of losses over 100 car-years becomes a $300 pure premium, so you can redo the arithmetic yourself\.

### Lesson 2: Which excess-loss model fits Danish fires above 1M DKK?
- 📄 [danish \{fitdistrplus\}: Danish reinsurance claim dataset](https://search.r-project.org/CRAN/refmans/fitdistrplus/html/danish.html) — This is the documentation for the exact dataset you'll fit: 2,167 Copenhagen Re fire losses, and it explains why the losses start at 1M DKK\.
- 📑 [McNeil – Estimating the Tails of Loss Severity Distributions using Extreme Value Theory](https://www.casact.org/library/astin/vol27no1/117.pdf) — This is the paper that made these Danish fires the standard test case for tail models, and its plots are easy to follow\.
- ▶ [StatQuest: Maximum Likelihood, clearly explained\!\!\!](https://www.youtube.com/watch?v=XepXtl9YKwc) — Josh Starmer slides a distribution along the data until it fits best, and that is all fitdist does behind the scenes\.
- 📄 [Overview of the fitdistrplus package](https://ftp.fau.de/cran/web/packages/fitdistrplus/vignettes/fitdistrplus_vignette.html) — The package authors walk through fitdist, its diagnostic plots and the comparison of candidate models: your toolkit for this lesson\.

### Lesson 3: What does 'heavy-tailed' actually mean?
- ▶ [Pareto, Power Laws, and Fat Tails](https://m.youtube.com/watch?v=Wcqt49dXtm8) — It shows why the average can stop meaning anything once the tail is fat enough, which is the idea behind moments that don't exist\.
- ▶ [Nassim Taleb – MINI-LESSON 2: Fat Tails, a Very, Very Introductory Presentation](https://www.youtube.com/watch?v=t7Fr6iGhmBM) — The person who popularised fat tails explains, in his own provocative style, why one observation can dominate the total\.
- 📑 [Wierman – lecture slides on heavy-tailed distributions](https://www.di.ens.fr/~simsekli/ht_ml_2023/wierman.pdf) — These slides give visual intuition for regular variation and the 'one big jump' idea behind subexponential distributions, with little heavy proof\.
- 📄 [Heavy-tailed distribution \(Wikipedia\)](https://en.wikipedia.org/wiki/Heavy-tailed_distribution) — It sets out heavy, long, subexponential and fat tails in one place, so you can see why the lognormal is heavy-tailed but not fat-tailed\.

### Lesson 4: Why is shifting the data not the same as truncating it?
- 📄 [Loss Data Analytics, Chapter 4: Model Selection and Estimation](https://openacttexts.github.io/Loss-Data-Analytics/ChapModelSelection.html) — This free open textbook derives the truncated and censored likelihoods for deductibles and policy limits\.
- 📄 [Truncated distribution (Wikipedia)](https://en.wikipedia.org/wiki/Truncated_distribution) — The definition behind f(x)/(1 − F(d)).
- 📑 [actuar vignette: Loss modeling features of actuar](https://mirror.linux.duke.edu/pub/cran/web/packages/actuar/vignettes/modeling.pdf) — actuar's coverage\(\) turns a deductible and a limit into a density on the payment scale \(X − d\), so convert your data to that scale before checking your ground-up truncated fit against it\.

### Lesson 5: Does the lognormal still miss the Danish tail once the threshold is in the likelihood?
- ▶ [StatQuest: Quantile-Quantile Plots \(QQ plots\), Clearly Explained](https://www.youtube.com/watch?v=okjYjClSjOg&vl=fr) — Once you see how a QQ plot is built, a tail curling away from the line clearly means the model underestimates big losses\.
- 📑 [UNC student write-up: extreme value analysis of the Danish fire data](https://rls.sites.oasis.unc.edu/s890/BorysovWriteup.pdf) — A student works through mean-excess and QQ plots on these same Danish losses, so you can check your own plots against theirs\.
- 📄 [qplot \{evir\}: QQ plot against exponential/GPD](https://search.r-project.org/CRAN/refmans/evir/html/qplot.html) — Compares data \(horizontal axis\) with exponential or GPD quantiles only, so a concave bend means heavier than the reference; it cannot draw a lognormal QQ plot\.
- 📑 [Fackler – Reinventing Pareto: Fits for both small and large losses](https://actuaries.org/app/uploads/2025/07/Fackler_Paper_Hague2013.pdf) — A practitioner argues that the lognormal's too-light tail underestimates large losses and that this misfit should be reported as a finding\.

### Lesson 6: What happens to the tail if you ignore a deductible?
- 📄 [Loss Data Analytics, Chapter 4: Model Selection and Estimation](https://openacttexts.github.io/Loss-Data-Analytics/ChapModelSelection.html) — This free open textbook derives the truncated and censored likelihoods for deductibles and policy limits\.
- 📑 [actuar vignette: Loss modeling features of actuar](https://mirror.linux.duke.edu/pub/cran/web/packages/actuar/vignettes/modeling.pdf) — actuar's coverage\(\) turns a deductible and a limit into a density on the payment scale \(X − d\), so convert your data to that scale before checking your ground-up truncated fit against it\.
- 📄 [Truncated distribution (Wikipedia)](https://en.wikipedia.org/wiki/Truncated_distribution) — The definition behind f(x)/(1 − F(d)).

### Lesson 7: What changes when a policy limit hides the size of a loss?
- 📄 [fitdistcens \{fitdistrplus\} documentation](https://search.r-project.org/CRAN/refmans/fitdistrplus/html/fitdistcens.html) — Its left/right data format shows what fitdistcens can handle, which is why it can't do truncation and you need a custom density\.
- 📄 [Loss Data Analytics, Chapter 4: Model Selection and Estimation](https://openacttexts.github.io/Loss-Data-Analytics/ChapModelSelection.html) — This free open textbook derives the truncated and censored likelihoods for deductibles and policy limits\.
- 📄 [Censoring (Wikipedia)](https://en.wikipedia.org/wiki/Censoring_(statistics)) — Background on censored observations and how they differ from truncated ones.

### Lesson 8: Which model wins, and what does a deductible remove?
- ▶ [Model selection with AIC and AICc](https://m.youtube.com/watch?pp=ygUJI2FpY21vdWxk&v=HOqHI53x9Go) — It shows step by step how AIC charges each extra parameter against the gain in likelihood\.
- 📄 [Loss Data Analytics 3\.4: Coverage Modifications](https://users.ssc.wisc.edu/~ewfrees/loss-data-analytics/chapter-3-modeling-loss-severity/coverage-modifications) — It explains the loss elimination ratio and per-loss vs per-payment amounts with worked examples, showing exactly how much a deductible saves the insurer\.
- 📑 [Zhao, Upretee & Yu \(2023\), Risks: Model selection for left-truncated and right-censored insurance losses](https://www.mdpi.com/2227-9091/11/11/188) — This open-access paper applies AIC, BIC, KS and Anderson–Darling to loss data cut by deductibles and limits, the same setting as your assignment\.
- ▶ [Kolmogorov–Smirnov \(K-S\) test](https://www.youtube.com/watch?v=we4p332VoPQ) — Once the KS statistic is the largest gap between two CDFs, it is clear why it misses the tail and Anderson–Darling catches it\.

### Lesson 9: How sure are you about the tail index you just fitted?
- 📄 [bootdist \{fitdistrplus\} documentation](https://search.r-project.org/CRAN/refmans/fitdistrplus/html/bootdist.html) — Parametric and non-parametric bootstrap for a fitted distribution, with percentile intervals.
- 📄 [Overview of the fitdistrplus package](https://ftp.fau.de/cran/web/packages/fitdistrplus/vignettes/fitdistrplus_vignette.html) — Shows how bootstrap uncertainty attaches to a fitdist result.

### Lesson 10: Review: can you say how your loss data were collected before you fit them?
- ▶ [Pareto, Power Laws, and Fat Tails](https://m.youtube.com/watch?v=Wcqt49dXtm8) — Shows why a few huge losses can matter more than all the ordinary ones combined, which is why your choice of severity distribution matters so much\.
- 📄 [Loss Data Analytics, Chapter 4: Model Selection and Estimation](https://openacttexts.github.io/Loss-Data-Analytics/ChapModelSelection.html) — A free open textbook chapter that shows how to fit grouped, censored and truncated data, so you can see how a deductible or a policy limit changes the likelihood you write down\.
- 📑 [Model selection for insurance losses with deductibles and policy limits \(Wisconsin property fund\)](https://arxiv.org/html/2401.17518v1) — Uses real public-sector property claims to ask whether AIC, BIC and goodness-of-fit tests still choose the right model once the data are left-truncated and right-censored\.
- 📑 [Are your data really Pareto distributed?](https://arxiv.org/pdf/1306.0100) — Warns that a lognormal can look just like a Pareto on the usual plots, and that you may need more than 10,000 observations to tell them apart\.

### Lesson 11: How many claims will arrive, and why isn't Poisson always enough?
- ▶ [Regression with Count Data: Poisson and Negative Binomial](https://youtube.com/watch?pp=ygUPI292ZXJkaXNwZXJzaW9u&v=uGKnoAw-PFQ) — Shows the moment a Poisson model fails because the variance is bigger than the mean, and how quasi-Poisson and the negative binomial fix it\.
- 📄 [Germán Rodríguez: Models for Over-Dispersed Count Data \(Princeton GLM notes\)](https://grodri.github.io/glms/notes/overdispersion) — Explains the negative binomial as a Poisson whose rate is itself random \(unobserved differences between policyholders\), and shows how ignoring this makes weak rating factors look significant\.
- 📄 [Loss Data Analytics, Chapter 3: Frequency Modeling](https://openacttexts.github.io/LDAVer2/ChapFrequency-Modeling.html) — A free actuarial text on claim counts N, with a warning that its negative binomial parameterisation differs from R's, a mistake that is easy to make\.
- 📄 [\(a,b,0\) class of distributions](https://en.wikipedia.org/wiki/%28a,b,0%29_class_of_distributions) — Shows that one two-parameter recursion covers the Poisson, binomial and negative binomial, and that these are the only three; the sign of a tells you which one you have\.

### Lesson 12: How do you add up a random number of random losses?
- ▶ [Modelling Claim Amounts with the Compound Poisson Distributions with R – Poisson and Gamma](https://www.youtube.com/watch?v=7_jluCqWhrk) — Builds an aggregate loss in R step by step, combining a Poisson number of claims with Gamma claim sizes, so you can watch the distribution of the total take shape\.
- ▶ [Monte Carlo Simulation Explained in 5 min](https://www.youtube.com/watch?v=psOYFdx838E) — A five-minute introduction to the idea behind simulation \(draw at random thousands of times and read off the results\), which is your brute-force check on Panjer\.
- 📄 [actuar vignette: Risk and ruin theory features \(aggregateDist\)](https://stat.ethz.ch/CRAN/web/packages/actuar/vignettes/risk.pdf) — Runs Panjer recursion, the normal approximation, Normal Power and simulation through one R function, and states plainly that the normal approximation is 'rather crude in the tails'\.
- 📑 [Shevchenko: Calculation of aggregate loss distributions](https://arxiv.org/pdf/1008.1108) — Compares Monte Carlo, Panjer recursion and Fourier inversion directly, and explains why practitioners avoid plain simulation when they need speed\.

### Lesson 13: When does VaR punish diversification?
- 📄 [Coherent risk measure \(Wikipedia\)](https://en.wikipedia.org/wiki/Coherent_risk_measure) — The same idea with a different payoff convention: two independent 4% bonds with 30% recovery, held 50/50, give a 95% VaR of 35% of portfolio value; the lesson sums two full losses of 100 and gets 100\.
- 📄 [Value at Risk is not subadditive \(Charles University course note\)](https://www.karlin.mff.cuni.cz/~vitali/documentsCourses/ValueatRisk_notSubadd.pdf) — A short course handout built around one counterexample, so you see the jump in the quantile happen on paper\.
- ▶ [Value at Risk Explained in 5 Minutes](https://www.youtube.com/watch?v=2SMkbMDypXI) — A five-minute reminder that VaR is just a quantile, so a 4% event sits entirely below a 95% cutoff, which is the root of the paradox\.
- 📑 [Value at risk and the diversification dogma](https://arxiv.org/pdf/1609.02774) — A provocative paper asking whether diversification should always lower risk, a good counterweight before you decide VaR is simply wrong\.
- 📄 [Value at risk (Wikipedia)](https://en.wikipedia.org/wiki/Value_at_risk) — Background on VaR definitions.

### Lesson 14: What makes a risk measure coherent?
- 📑 [Coherent Measures of Risk \(Artzner, Delbaen, Eber, Heath, 1998 working paper\)](https://risknet.de/elibrary/paper/coherent-measures-of-risk) — The paper that set out the coherence axioms, and its opening pages explain in plain words why each axiom is a demand a regulator would make\.
- ▶ [AHL Explains: Risk \(Man Group\)](https://www.man.com/insights/ahl-explains-risk) — Practitioners at a large quant fund explain why they look past VaR to expected shortfall, which shows the axioms matter outside the textbook\.
- 📄 [The estimation of Value at Risk and Expected Shortfall \(R-bloggers\)](https://www.r-bloggers.com/the-estimation-of-value-at-risk-and-expected-shortfall/) — It computes historical VaR and ES on S&P 500 returns with PerformanceAnalytics, which gives you numbers to check your own empirical results against\.
- 📑 [On the coherence of Expected Shortfall \(Acerbi & Tasche\)](https://arxiv.org/pdf/cond-mat/0104295) — It shows the naive definition of 'average loss beyond VaR' quietly breaks coherence for discrete losses, and how to fix it\.

### Lesson 15: Why does yesterday's calm make a poor forecast of tomorrow's risk?
- 📄 [Volatility clustering (Wikipedia)](https://en.wikipedia.org/wiki/Volatility_clustering) — Background on why large moves arrive in runs.
- 📄 [qrmdata (CRAN)](https://cran.r-project.org/package=qrmdata) — The package that supplies the SP500 series.
- 📑 [Comparative Evaluation of VaR Models: Historical Simulation, GARCH-Based Monte Carlo, and Filtered Historical Simulation](https://arxiv.org/pdf/2505.05646) — Compares the forecasting methods built in lessons 15 and 16.

### Lesson 16: Can GARCH and filtered historical simulation keep up with the market?
- 📄 [ugarchroll \{rugarch\} documentation](https://search.r-project.org/CRAN/refmans/rugarch/html/ugarchroll-methods.html) — Rolling GARCH density forecasts with periodic refitting.
- 📑 [Comparative Evaluation of VaR Models: Historical Simulation, GARCH-Based Monte Carlo, and Filtered Historical Simulation](https://arxiv.org/pdf/2505.05646) — Compares the forecasting methods built in lessons 15 and 16.
- 📄 [rugarch (CRAN)](https://cran.r-project.org/package=rugarch) — Package home and manual.

### Lesson 17: How do you know your VaR is wrong?
- ▶ [Backtesting VaR: Kupiec coverage test \(Excel\)](https://www.youtube.com/watch?v=vexOMdoCsxY) — Building the proportion-of-failures likelihood ratio cell by cell in a spreadsheet takes the mystery out of the chi-square statistic that rugarch prints\.
- 📄 [Overview of VaR Backtesting \(MathWorks\)](https://de.mathworks.com/help/risk/overview-of-var-backtesting.html) — A clear map of the tests: Kupiec counts the misses, Christoffersen asks whether they arrive in clusters, and the page warns that no single test is enough\.
- 📄 [VaRTest \{rugarch\} R documentation](https://search.r-project.org/CRAN/refmans/rugarch/html/VaRTest.html) — Its GARCH example is a ready-made backtest to run first, and it reminds you that rugarch wants VaR as a negative left-tail number\.
- 📑 [Comparative Evaluation of VaR Models: Historical Simulation, GARCH-Based Monte Carlo, and Filtered Historical Simulation](https://arxiv.org/pdf/2505.05646) — It runs Kupiec and Christoffersen side by side on rival models, and you see a model pass the count test but fail on clustering\.
- 📄 [rugarch (CRAN)](https://cran.r-project.org/package=rugarch) — Package home and manual.

### Lesson 18: How do you backtest an average you only see on bad days?
- 📑 [Acerbi and Székely (2014), Backtesting Expected Shortfall](https://www.msci.com/documents/10199/22aa9922-f874-4060-b77a-0f0e267a489b) — Primary source for the Z1, Z2 and Z3 tests, the simulation p-value and the −0.7 and −1.8 levels for Z2.
- 📄 [Overview of Expected Shortfall Backtesting (MathWorks)](https://www.mathworks.com/help/risk/overview-of-expected-shortfall-backtesting.html) — A secondary map of the available ES tests.

### Lesson 19: How wide is the error bar on your VaR?
- 📄 [boot (CRAN)](https://cran.r-project.org/package=boot) — Provides tsboot for block bootstrap of dependent series.
- 📄 [Value at risk (Wikipedia)](https://en.wikipedia.org/wiki/Value_at_risk) — Background on VaR definitions.

### Lesson 20: Review: from claim counts to a backtested tail forecast
- ▶ [Expected Shortfall & Conditional Value at Risk (CVaR) Explained](https://www.youtube.com/watch?v=MrVJSizFJhs) — A refresher on the difference between a quantile and a tail average.
- 📄 [Backtesting VaR: How to Validate Your Risk Model](https://ryanoconnellfinance.com/backtesting-var/) — A model can pass the count test and still fail on clustering.

### Lesson 21: What does reinsurance actually buy?
- ▶ [Reinsurance 101](https://m.youtube.com/watch?v=tnN6em1ChaM) — An overview of why insurers buy insurance for themselves, to help you before you start pricing a quota share against a layer\.
- ▶ [What Is Excess of Loss Reinsurance?](https://www.youtube.com/watch?v=ldeXLx8oStU) — Explains retention and limit, the idea behind writing a '5 xs 2' layer, in plain language\.
- 📄 [Swiss Re: Proportional and non-proportional reinsurance](https://www.swissre.com/dam/jcr:1ec8b4cd-dafc-411f-aafd-385d6517ccfd/pub_proportional_non_proportional_en.pdf) — A free guide from one of the world's largest reinsurers that compares the two contract types you price in this lesson\.
- ▶ [CVaR / Expected Shortfall](https://www.youtube.com/watch?v=SwdEnAoW_1Q) — Shows why VaR tells you nothing about how bad losses get beyond the threshold and TVaR does, which is why the lesson reports both\.

### Lesson 22: How does a GLM price a motor policy?
- ▶ [Poisson regression – rates and the offset](https://www.youtube.com/watch?v=EyKba_sOp0k) — Explains why log\(exposure\) goes into the model with its coefficient fixed at 1, so a policy held for six months is not judged as if it were held for a full year\.
- 🕹 [scikit-learn: Tweedie regression on insurance claims \(French motor data\)](https://scikit-learn.org/stable/auto%5Fexamples/linear%5Fmodel/plot_tweedie_regression_insurance_claims.html) — Runnable code that fits a Poisson frequency model and a Gamma severity model on real French motor policies, multiplies them into a pure premium, and checks that against a single Tweedie model\.
- 📑 [CAS Monograph 5: Generalized Linear Models for Insurance Rating \(Goldburd, Khare, Tevet\)](https://www.casact.org/sites/default/files/2021-03/8_GLM.pdf) — The free text actuaries use for CAS Exam 8; it shows how a log link turns model coefficients into the multiplicative relativities in a real rating plan\.

### Lesson 23: How much should you trust one policyholder's own claims history?
- ▶ [Discussion of the credibility factor Z and its constant K](https://www.youtube.com/watch?v=64p9tE2v9ew) — Gives an intuition for K = EPV/VHM: when policyholders really differ from each other, you trust each one's own claims history more\.
- ▶ [Bühlmann–Straub Credibility part 1](https://www.youtube.com/watch?v=TsH_6alZWhs) — Extends Bühlmann to groups of different sizes, the model you reproduce on Hachemeister's data with claim counts as weights\.
- 📄 [actuar vignette: Credibility theory features \(cm and the Hachemeister data\)](https://stat.ethz.ch/CRAN/web/packages/actuar/vignettes/credibility.pdf) — The primary source for the lesson's own tool; it explains that cm is named after lm because it works like lm, then fits Bühlmann–Straub and regression credibility models to Hachemeister's data\.
- 📄 [Loss Data Analytics, Chapter 9: Experience Rating Using Credibility Theory](https://openacttexts.github.io/Loss-Data-Analytics/ChapCredibility.html) — An open textbook chapter that builds Z from within-group and between-group variance with worked numbers, so the formula stops being a black box\.

### Lesson 24: Will the insurer ever go broke?
- 🕹 [Insurer Ruin \(Wolfram Demonstrations Project\)](https://demonstrations.wolfram.com/InsurerRuin/) — You move the premium, the pool size and the policy limit yourself and watch simulated insurers go broke, and once the surplus falls below the regulatory floor it rarely climbs back\.
- 📄 [Ruin theory \(Wikipedia\)](https://en.wikipedia.org/wiki/Ruin_theory) — It traces the model to a Swedish actuary's 1903 thesis, which went largely unnoticed until Cramér republished it 30 years later, and gives the closed form for exponential claims to check your simulations against\.
- 🕹 [Simulating a Catastrophe Insurer \(Wolfram Demonstrations Project\)](https://demonstrations.wolfram.com/SimulatingACatastropheInsurer/) — It runs ruin on real projected hurricane losses for the Texas Windstorm Insurance Association, where a single storm can matter more than any average claim\.

### Lesson 25: Review: pricing, transferring and surviving risk
- ▶ [ACST3060: Example of a Collective Risk Model with Excess of Loss Reinsurance](https://www.youtube.com/watch?v=9eJ7rVlDGh4) — One worked university example takes you from claim counts to the aggregate loss and then the net-of-reinsurance figure, which is this whole review in one problem\.
- ▶ [What Is Excess of Loss Reinsurance?](https://www.youtube.com/watch?v=ldeXLx8oStU) — A short plain-English refresher on what the cedant keeps and what it hands off, before you put a retention into your aggregate model\.
- ▶ [Discussion of the credibility factor Z and its constant K](https://www.youtube.com/watch?v=64p9tE2v9ew) — It explains why Z = n/\(n\+k\) is a tug-of-war between how much your own data varies and how much risks differ from each other\.
- 📑 [Loss Data Analytics \(open actuarial textbook\)](https://arxiv.org/pdf/1808.06718) — A free, community-written textbook covering frequency, severity, aggregate loss, reinsurance and credibility, handy for looking up any formula you have forgotten\.

### Lesson 26: How high should you build the sea wall?
- ▶ [Why Is It Called a 100 Year Flood?](https://www.youtube.com/watch?v=iVovT1Rsfec) — An engineer takes apart the most misunderstood phrase in hazard planning: a '100-year' flood can come two years in a row\.
- ▶ [Generalized extreme value distribution](https://www.youtube.com/watch?v=DLkwPDWMfaM) — It shows how one shape parameter decides between the Gumbel, Fréchet and Weibull tails, the choice that decides how high your wall has to be\.
- 📄 [Estimate a GEV on the Port Pirie sea-levels data \(OpenTURNS\)](https://openturns.github.io/openturns/1.24/auto_data_analysis/distribution_fitting/plot_estimate_gev_pirie.html) — A worked fit of the same portpirie data you will use in R, with return levels and profile-likelihood intervals to check your ismev results against\.
- 📄 [Delta Works \(Wikipedia\)](https://Www.wikipedia.org/wiki/Delta_Works) — After the 1953 flood killed more than 1,800 people, the Dutch built their dikes to a 1-in-10,000-year standard, which shows return levels deciding real construction\.

### Lesson 27: Where does the tail start?
- ▶ [Peak Over Threshold and Generalized Pareto distribution: Introduction \(TU Delft MUDE\)](https://www.youtube.com/watch?v=5HGsnhPtiA8) — The method is worked through on real storm data, so the step from 'keep every value above u' to 'the excesses follow a GPD' is easy to follow\.
- 📑 [McNeil \(1997\), Estimating the Tails of Loss Severity Distributions Using Extreme Value Theory](https://www.casact.org/library/astin/vol27no1/117.pdf) — This is the paper that made the Danish fire losses famous, and you can watch McNeil read thresholds of about 10 and 20 off the mean excess plot that you will draw yourself\.
- 🕹 [Estimate a GPD on the daily rainfall data \(OpenTURNS\)](https://openturns.github.io/openturns/latest/auto_data_analysis/distribution_fitting/plot_estimate_gpd_rain.html) — It runs on Coles' rain series, the same data as ismev::rain, and shows the plot going straight at about u=30 while above u=60 there are only 6 points to fit\.

### Lesson 28: What changes when extremes cluster?
- ▶ [Peak Over Threshold and GPD: Threshold and declustering time selection \(TU Delft MUDE\)](https://www.youtube.com/watch?v=iAfmtUEmQFo) — The first three minutes show one storm turning into a dozen 'independent' exceedances, and that is exactly the problem that runs declustering fixes\.
- 🕹 [Estimate a GPD on the Dow Jones Index data \(OpenTURNS\)](https://openturns.github.io/openturns/latest/auto_data_analysis/distribution_fitting/plot_estimate_gpd_dowjones.html) — This is Coles' own Dow Jones example as runnable code, so you can check your extRemes results against a second implementation\.
- 📑 [Gilleland & Katz \(2016\), extRemes 2\.0: An Extreme Value Analysis Package in R](https://jstatsoft.org/v72/i08) — CRAN names this as the package's tutorial, written by its authors, and it shows how decluster\(\) and extremalindex\(\) are meant to be used\.
- 📑 [Clustering of extreme values: estimation and application](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10064624/) — An open-access paper that ties the extremal index to real events like floods and market crashes, where one bad week can do more damage than the worst single day\.

### Lesson 29: Review: modelling the extreme tail
- ▶ [Block Maxima and Generalized Extreme Value distribution \(TU Delft MUDE\)](https://www.youtube.com/watch?v=suWveY08DNY) — Comparing it with the POT video makes the GEV-vs-GPD choice concrete: block maxima keep one value per block and throw the other extremes away\.
- ▶ [Peak Over Threshold and Generalized Pareto distribution: Introduction \(TU Delft MUDE\)](https://www.youtube.com/watch?v=5HGsnhPtiA8) — The method is worked through on real storm data, so the step from 'keep every value above u' to 'the excesses follow a GPD' is easy to follow\.
- ▶ [Peak Over Threshold and GPD: Threshold and declustering time selection \(TU Delft MUDE\)](https://www.youtube.com/watch?v=iAfmtUEmQFo) — The first three minutes show one storm turning into a dozen 'independent' exceedances, and that is exactly the problem that runs declustering fixes\.

### Lesson 30: Why does correlation lie about joint risk?
- ▶ [Zero correlation, yet dependent? A simple counterexample](https://www.youtube.com/shorts/dkClO4OgVVw) — In under a minute, Y is completely determined by X and the correlation still comes out at exactly zero\.
- ▶ [Copulas 1: A Gentle Introduction](https://www.youtube.com/watch?v=mhsTeZgip_k) — It takes on a common correlation misconception and has you try the Fréchet–Hoeffding bounds yourself, which is where attainable correlations come from\.
- 📑 [Embrechts, McNeil & Straumann, Correlation and Dependence in Risk Management: Properties and Pitfalls](https://risknet.de/fileadmin/eLibrary/Embrechts-Correlations-1999-ETH-Paper.pdf) — This is the source of this lesson's fallacies, including two lognormals that can never reach correlation 1, written by the people who named them\.
- 📄 [Same Stats, Different Graphs: The Datasaurus Dozen \(Autodesk Research\)](https://www.research.autodesk.com/publications/same-stats-different-graphs/) — A dinosaur turns into a star and then into parallel lines while the means, SDs and correlation stay the same, a memorable proof that summary statistics don't pin down the joint distribution\.

### Lesson 31: How does Sklar's theorem split marginals from dependence?
- ▶ [Gaussian Copula Explained Simply](https://www.youtube.com/watch?v=2MN2eQOGWbs) — Two assets with completely different distributions get linked step by step, which is Sklar's theorem in practice\.
- ▶ [Lesson 6 - Theoretical Foundations of Copulas \(Sklar's Theorem\)](https://www.youtube.com/watch?v=JR_z2rBWVE8) — It comes with a Jupyter notebook, so you can apply the probability integral transform to your own data and watch the uniform marginals appear\.
- 📄 [Tail Dependence: Why Correlations Break When You Need Them Most](https://hmaquant.substack.com/p/tail-dependence-why-correlations) — It explains why λ=0 for the Gaussian copula at any correlation below 1, and why the t copula's degrees of freedom are what bring joint crashes back\.
- 📄 [copula (CRAN)](https://cran.r-project.org/package=copula) — Normal, t and Gumbel copulas and sampling.

### Lesson 32: How do you fit a copula when some claims are capped?
- 📄 [loss \{copula\}: Indemnity Payment and Allocated Loss Adjustment Expense](https://search.r-project.org/CRAN/refmans/copula/html/loss.html) — The help page for the data you will be modelling, including the censoring flag that marks indemnity payments capped at the policy limit\.
- 📄 [cCopula \{copula\} documentation](https://search.r-project.org/CRAN/refmans/copula/html/cCopula.html) — Conditional copula distributions, used to write the censored likelihood.
- 📄 [Loss Data Analytics, Chapter 14: Dependence Modeling](https://openacttexts.github.io/Loss-Data-Analytics/ChapDependenceModel.html) — An open actuarial textbook works through the same 1,500 LOSS/ALAE claims from Pareto marginals to a fitted copula, so you can compare its Frank fit with your Gaussian, t and Gumbel fits\.
- 📄 [fitCopula \{copula\} documentation](https://search.r-project.org/CRAN/refmans/copula/html/fitCopula.html) — Watch for the warning hidden here: the 'itau' standard errors are only correct when you pass pseudo-observations, a quiet trap with tie-heavy loss data\.
- 📄 [copula (CRAN)](https://cran.r-project.org/package=copula) — Normal, t and Gumbel copulas and sampling.

### Lesson 33: Does your best copula actually fit?
- 📄 [gofCopula \{copula\} documentation](https://search.r-project.org/CRAN/refmans/copula/html/gofCopula.html) — Parametric-bootstrap goodness-of-fit tests for copulas.
- 📄 [loss \{copula\} data documentation](https://search.r-project.org/CRAN/refmans/copula/html/loss.html) — Defines the columns and the censoring flag.

### Lesson 34: Review: what can dependence models claim?
- ▶ [Copulas 3.1 - choosing a copula](https://www.youtube.com/watch?v=XZcoA1rGbgE) — On how to choose between fitted families.
- 📑 [Tail dependence of the Gaussian copula revisited](https://arxiv.org/pdf/1607.04736) — Asks what a zero tail-dependence coefficient does and does not say.

### Lesson 35: When is a company's debt a bet on its asset value?
- 📄 [Merton model (Wikipedia)](https://en.wikipedia.org/wiki/Merton_model) — Equity and debt as option positions on firm assets.
- ▶ [FRM: Expected default frequency \(EDF, PD\) with Merton Model \(Bionic Turtle\)](https://www.youtube.com/watch?v=E4A0SOiasAM) — It treats a company's shares as a call option on its assets and gets a default probability out of them, which is the Merton idea Vasicek's model builds on\.

### Lesson 36: How does one common factor turn firm values into a loss distribution?
- 📑 [Gordy, A Risk-Factor Model Foundation for Ratings-Based Bank Capital Rules \(Federal Reserve FEDS\)](https://www.federalreserve.gov/econres/feds/a-risk-factor-model-foundation-for-ratings-based-bank-capital-rules.htm) — The paper behind the IRB formula, which shows that capital adds up loan by loan only for an infinitely granular portfolio with a single risk factor\.
- 📑 [An Explanatory Note on the Basel II IRB Risk Weight Functions \(BCBS, 2005\)](https://www.bis.org/bcbs/irbriskweight.pdf) — The Basel Committee explains in plain terms why it chose this formula, so this is the primary source showing how the Merton and Vasicek models became law\.

### Lesson 37: How did the Vasicek formula become bank capital?
- 📄 [Basel Framework](https://www.bis.org/basel_framework/) — The current rule text for the IRB risk-weight functions (see the credit risk chapters).
- 📑 [An Explanatory Note on the Basel II IRB Risk Weight Functions \(BCBS, 2005\)](https://www.bis.org/bcbs/irbriskweight.pdf) — The Basel Committee explains in plain terms why it chose this formula, so this is the primary source showing how the Merton and Vasicek models became law\.
- ▶ [FRM: Basel internal ratings-based \(IRB\) risk weight function \(Bionic Turtle\)](https://www.youtube.com/watch?v=1UXfDvsnMxg) — Bionic Turtle goes through the regulatory formula one term at a time, so you can see that the capital charge is just the 99\.9% credit VaR minus expected loss\.

### Lesson 38: Why did correlation assumptions misprice CDO tranches, and why did AIG still run out of cash?
- 📑 [Financial Crisis Inquiry Commission, final report (2011)](https://www.govinfo.gov/content/pkg/GPO-FCIC/pdf/GPO-FCIC.pdf) — Primary source; read the AIG chapters.
- 📑 [Congressional Oversight Panel, June 2010: The AIG Rescue, Its Impact on Markets, and the Government's Exit Strategy](https://www.govinfo.gov/content/pkg/CPRT-111JPRT56698/pdf/CPRT-111JPRT56698.pdf) — Primary source on the rescue, including the securities-lending run alongside the CDS collateral calls.
- 📑 [Li (2000), On Default Correlation: A Copula Function Approach](https://doi.org/10.3905/jfi.2000.319253) — The primary source for the Gaussian copula convention (publisher page; access may require a subscription).
- 📑 [MacKenzie & Spears, 'The Formula That Killed Wall Street': The Gaussian Copula and Modelling Practices in Investment Banking](https://core.ac.uk/download/28977526.pdf) — Built on 114 interviews with traders and quants, it tests the popular claim that 'the formula killed Wall Street' and shows how the copula became a market convention that people knew was wrong\.
- 📄 [What Went Wrong at AIG? \(Kellogg Insight\)](https://insight.kellogg.northwestern.edu/article/what-went-wrong-at-aig/amp) — It names the exact triggers, market-value falls and a downgrade below AA-, that pushed AIG's collateral calls to $32 billion overnight, which is the cash risk its credit-loss model never counted\.
- ▶ [Gaussian copula \(Bionic Turtle\)](https://www.youtube.com/watch?v=z43_pf5Y6A8) — It shows how one correlation number stitches thousands of default times together, which is why a single assumption could set the price of a whole CDO tranche\.
- ▶ [How AIG Crashed The World Economy \(Wall Street Millennial\)](https://www.youtube.com/watch?v=RB12vExkVtw) — A dramatic, well-sourced story of how AIG's Financial Products unit sold protection on 'super-safe' tranches and was then ruined by collateral calls, not by actual defaults\.

### Lesson 39: Does the IRB formula match a simulated credit portfolio?
- 🕹 [Open Risk portfolioAnalytics \(Python library and notebooks\)](https://www.github.com/open-risk/portfolioAnalytics) — Open-source Python built for this exercise: checking a Monte Carlo credit portfolio against the closed-form Vasicek answer\.
- 📑 [Regulatory Capital Modelling for Credit Risk \(arXiv\)](https://arxiv.org/pdf/1412.1183) — Its Monte Carlo experiments show a granular portfolio's simulated losses converging to the asymptotic IRB distribution at 99\.9%, so you can compare your own 1,000-obligor result with theirs\.
- 📑 [Gordy, A Risk-Factor Model Foundation for Ratings-Based Bank Capital Rules \(Federal Reserve FEDS\)](https://www.federalreserve.gov/econres/feds/a-risk-factor-model-foundation-for-ratings-based-bank-capital-rules.htm) — The paper behind the IRB formula, which shows that capital adds up loan by loan only for an infinitely granular portfolio, and that is exactly the gap your simulation measures\.
- 📑 [An Explanatory Note on the Basel II IRB Risk Weight Functions \(BCBS, 2005\)](https://www.bis.org/bcbs/irbriskweight.pdf) — The Basel Committee explains in plain terms why it chose this formula, so this is the primary source showing how the Merton and Vasicek models became law\.

### Lesson 40: Why is operational-risk capital all about the severity tail?
- ▶ [Operational Risk: Loss Distribution Approach \| FRM Part 1 \(finRGB\)](https://www.youtube.com/watch?v=IOVBraoBFc8) — A clear visual walk-through of combining a frequency distribution and a severity distribution into one annual loss distribution, the exact Poisson-lognormal setup you will simulate\.
- 📑 [Understanding Operational Risk Capital Approximations: First and Second Orders \(arXiv\)](https://arxiv.org/pdf/1303.2910) — It shows that with heavy tails the 99\.9% capital is roughly one severity quantile, F⁻¹\(1 − 0\.001/λ\), so a single huge loss, not the number of losses, sets the bill\.
- 📑 [Should the advanced measurement approach be replaced with the standardized measurement approach for operational risk? \(arXiv\)](https://arxiv.org/pdf/1607.02319) — Leading op-risk modellers argue about why regulators dropped internal LDA models, and unstable severity-tail estimates are the main reason\.

### Lesson 41: Review: credit, systemic failure and operational risk
- ▶ [Risky Credit Default Swaps Linked to Financial Troubles \(PBS NewsHour\)](https://www.pbs.org/newshour/show/risky-credit-default-swaps-linked-to-financial-troubles) — A news segment from the time of the crisis, a useful reminder of how puzzling CDS and AIG looked before anyone knew how the story ended\.
- 📑 [Credit models and the crisis, or: how I learned to stop worrying and love the CDOs \(Brigo, Pallavicini, Torresetti\)](https://arxiv.org/pdf/0912.5427) — Quants who had published warnings about the Gaussian copula in 2006 push back on the idea that the model alone caused the crisis, a good counterweight to the 'formula that killed Wall Street' story\.
- 📄 [Did a math formula cause the financial crisis? \(Marketplace\)](https://www.marketplace.org/story/2009/02/24/did-math-formula-cause-financial-crisis) — A short interview with Felix Salmon, who wrote the Wired story, useful for testing your own view of whether the copula, the users or the incentives were to blame\.

### Lesson 42: What are the chances a 65-year-old sees 75?
- 📄 [Life table (Wikipedia)](https://en.wikipedia.org/wiki/Life_table) — Notation for l_x, q_x and survival probabilities.
- 📄 [Gompertz–Makeham law of mortality (Wikipedia)](https://en.wikipedia.org/wiki/Gompertz%E2%80%93Makeham_law_of_mortality) — The form of the force of mortality used in the survival model.
- 📄 [lifecontingencies (CRAN)](https://cran.r-project.org/package=lifecontingencies) — R package for life tables, annuities, assurances and reserves.

### Lesson 43: What is a promise to pay for life worth today?
- 📄 [Actuarial present value (Wikipedia)](https://en.wikipedia.org/wiki/Actuarial_present_value) — Expected present values of life-contingent payments.
- 📄 [lifecontingencies (CRAN)](https://cran.r-project.org/package=lifecontingencies) — R package for life tables, annuities, assurances and reserves.

### Lesson 44: How much must the insurer hold for a policy it sold ten years ago?
- 📄 [Actuarial reserves (Wikipedia)](https://en.wikipedia.org/wiki/Actuarial_reserves) — Background on life reserves.
- 📄 [lifecontingencies (CRAN)](https://cran.r-project.org/package=lifecontingencies) — R package for life tables, annuities, assurances and reserves.

### Lesson 45: How does Lee–Carter squeeze a mortality table into three sets of numbers?
- 📑 [Lee and Carter (1992), Modeling and Forecasting U.S. Mortality](https://doi.org/10.1080/01621459.1992.10475265) — The primary source (publisher page; access may require a subscription).
- 📄 [lc \{StMoMo\} documentation](https://search.r-project.org/CRAN/refmans/StMoMo/html/lc.html) — States that the default link is a Poisson log link.
- 📑 [StMoMo vignette \(Villegas, Millossovich, Kaishev\)](https://openaccess.city.ac.uk/id/eprint/17378/7/StMoMoVignette.pdf) — Shows that Lee–Carter and its relatives are one family of models, and gives copy-ready code that fits England and Wales male mortality at ages 55–89\.
- ▶ [Lee Carter Model Part1 \(Christopher Odoom\)](https://www.youtube.com/watch?v=U7XAEz4E3do) — Fits the model step by step in R so you can watch a matrix of death rates become a\_x, b\_x and one k\_t time index\.
- ▶ [StMoMo: An R Package for Stochastic Mortality Modelling \(R Consortium\)](https://m.youtube.com/watch?v=prk-0G689GU) — The StMoMo authors show their own package running Lee–Carter fits, forecasts, simulations and bootstrapped uncertainty, the exact workflow you will run on EWMaleData\.
- 📑 [Understanding the Lee-Carter Mortality Forecasting Method \(Girosi & King\)](https://gking.harvard.edu/publication/understanding-the-lee-carter-mortality-forecasting-method/) — A provocative look under the hood: it argues that Lee–Carter is a random walk with drift in disguise, and that its long-range age profiles drift toward unrealistic shapes\.

### Lesson 46: How wrong could next decade's mortality index be?
- 📑 [Lee and Carter (1992), Modeling and Forecasting U.S. Mortality](https://doi.org/10.1080/01621459.1992.10475265) — The primary source (publisher page; access may require a subscription).
- 📑 [Understanding the Lee-Carter Mortality Forecasting Method \(Girosi & King\)](https://gking.harvard.edu/publication/understanding-the-lee-carter-mortality-forecasting-method/) — Two Harvard methodologists argue that the world's most widely used mortality forecasting method is a special case of a simpler random walk with drift, so its intervals are only as honest as that drift\.
- 📄 [StMoMo (CRAN)](https://cran.r-project.org/package=StMoMo) — Package manual, including simulate and bootstrap.

### Lesson 47: What if the Lee–Carter parameters themselves are wrong?
- 📄 [bootstrap \{StMoMo\} documentation](https://search.r-project.org/CRAN/refmans/StMoMo/html/bootstrap.fitStMoMo.html) — Arguments nBoot and type for semiparametric and residual bootstrap.
- 📑 [StMoMo vignette (Villegas, Millossovich, Kaishev)](https://openaccess.city.ac.uk/id/eprint/17378/7/StMoMoVignette.pdf) — Fitting, residual plots, forecasting and bootstrap in one place.
- ▶ [Bootstrapping Main Ideas\!\!\! \(StatQuest with Josh Starmer\)](https://www.youtube.com/watch?v=Xz0x-8-cgaQ) — In a few minutes it shows why resampling your own data can tell you how wrong an estimate might be, which is the whole idea behind a residual bootstrap of Lee–Carter\.

### Lesson 48: What pattern do the mortality residuals refuse to hide?
- 📑 [Cohort effects in mortality modelling: a Bayesian state-space approach](https://arxiv.org/pdf/1703.08282) — Its residual heatmaps show the diagonal stripes that Lee–Carter leaves behind for UK, US and Italian men, so you can see a cohort effect before you model it\.
- 📑 [StMoMo vignette (Villegas, Millossovich, Kaishev)](https://openaccess.city.ac.uk/id/eprint/17378/7/StMoMoVignette.pdf) — Fitting, residual plots, forecasting and bootstrap in one place.

### Lesson 49: Would the 1995 forecast have survived the next sixteen years?
- 📄 [Calibrating tomorrow: the future mortality improvement assumption \(UK Government Actuary's Department\)](https://www.gov.uk/government/publications/calibrating-tomorrow-the-future-mortality-improvement-assumption/calibrating-tomorrow-the-future-mortality-improvement-assumption) — A real-world backtest: UK projections kept underestimating mortality improvement from the 1980s to the 2000s, then overestimated it after 2011, and this is the official account of both misses\.
- 📑 [Thirty years on: A review of the Lee–Carter method (Basellini, Camarda & Booth)](https://ideas.repec.org/p/osf/socarx/8u34d.html) — Looks back at how Lee–Carter forecasts have held up.

### Lesson 50: Review: from life tables to forecasts you can test
- ▶ [Ronald Lee: The Lee-Carter Model - An Update and Some Extensions](https://www.youtube.com/watch?v=NF3poHz40Sc) — Lee on how the model has held up.
- 📑 [Thirty years on: A review of the Lee–Carter method (Basellini, Camarda & Booth)](https://ideas.repec.org/p/osf/socarx/8u34d.html) — Looks back at how Lee–Carter forecasts have held up.

### Lesson 51: What can two period factors capture that one cannot?
- 📑 [Cairns, Blake and Dowd (2006), A Two-Factor Model for Stochastic Mortality with Parameter Uncertainty](https://doi.org/10.1111/j.1539-6975.2006.00195.x) — The primary source (publisher page; access may require a subscription).
- 📑 [StMoMo vignette (Villegas, Millossovich, Kaishev)](https://openaccess.city.ac.uk/id/eprint/17378/7/StMoMoVignette.pdf) — Fitting, residual plots, forecasting and bootstrap in one place.
- 📑 [CBDX: a workhorse mortality model from the Cairns–Blake–Dowd family](https://cambridge.org/core/services/aop-cambridge-core/content/view/4D130C0834DCC0AFD52673457511994B/S1748499520000159a.pdf/cbdx_a_workhorse_mortality_model_from_the_cairnsblakedowd_family.pdf) — The CBD authors themselves explain which model in their family they would use day to day, and why fewer period effects can be the better choice\.
- ▶ [StMoMo: An R Package for Stochastic Mortality Modelling \(R Consortium\)](https://www.youtube.com/watch?v=prk-0G689GU) — The package's own talk shows Lee–Carter, Cairns–Blake–Dowd and cohort models fitted on one framework, so comparing them takes a few lines of R\.

### Lesson 52: How do you stop two populations' forecasts drifting apart?
- 📑 [Li and Lee (2005), Coherent mortality forecasts for a group of populations](https://doi.org/10.1353/dem.2005.0021) — The primary source.
- 📑 [Coherent mortality forecasts for a group of populations \(Li & Lee, 2005\)](https://pmc.ncbi.nlm.nih.gov/articles/PMC1356525) — Fitted one country at a time, Lee–Carter forecasts drift apart for no good reason, and this open-access paper is the origin of the fix: a common factor plus country deviations that must not wander off\.
- 📄 [fr.mort \{demography\} documentation](https://search.r-project.org/CRAN/refmans/demography/html/fr.mort.html) — French female, male and total mortality rates, used as the two populations.
- 📄 [demography (CRAN)](https://cran.r-project.org/package=demography) — Package that ships fr.mort.

### Lesson 53: Does a neural network really beat Li–Lee?
- 📑 [Rindori (2026), Neural-Actuarial Longevity Forecasting](http://arxiv.org/abs/2605.06438v1) — The unreviewed preprint under critique.
- 📄 [Rindori (2026), HTML version](https://arxiv.org/html/2605.06438v1) — Read the data windows, calibration step and error tables here.
- 📑 [Mortality rate forecasting: can recurrent neural networks beat the Lee-Carter model?](https://arxiv.org/pdf/1909.05501) — A short arXiv preprint whose title asks the lesson's question, which makes it good practice for checking the baseline, the backtest window and what 'beat' is actually measured on\.

### Lesson 54: What does longevity risk cost an annuity book?
- ▶ [Modelling, measurement and management of longevity and morbidity risk \(Institute and Faculty of Actuaries\)](https://www.youtube.com/watch?v=wwzejHjbcHs) — Andrew Cairns, the C in CBD, explains how insurers measure longevity risk and how they manage it \(a full-length 2017 webinar, not a short explainer\)\.
- 📄 [Longevity Swaps explained \(Aon\)](https://aon.com/unitedkingdom/retirement-investment/risk-settlement/longevity-swaps-explained.jsp) — A plain-English account from a firm that arranges these deals: the scheme swaps uncertain lifetime pension payments for a fixed schedule and keeps its assets\.
- 📄 [BT Pension Scheme in record £16 billion longevity swap transaction \(Artemis\)](https://www.artemis.bm/news/bt-pension-scheme-in-record-16-billion-longevity-swap-transaction/) — BT set up its own insurance company so it could pass £16bn of pensioner longevity risk straight to a US reinsurer, which shows what longevity risk is worth to the people who hold it\.
- 📑 [Managing Systematic Mortality Risk in Life Annuities: An Application of Longevity Derivatives](https://arxiv.org/pdf/1508.00090) — It prices an annuity book under stochastic mortality and then shows how much tail risk a longevity swap or cap removes, the same calculation this lesson builds\.

### Lesson 55: How much do we still owe on claims that already happened?
- ▶ [Actuarial Reserving: Chain Ladder Reserving Method \(Actuary elle\)](https://www.youtube.com/watch?v=wyYp2R1toW8) — A working actuary takes a run-off triangle to a reserve figure by hand, so the link ratios make sense before you let R compute them\.
- 📄 [Chain-ladder method \(Wikipedia\)](https://en.wikipedia.org/wiki/Chain-ladder_method) — It shows how much one assumption carries: the method works only if past development repeats, and it says so plainly\.
- 🕹 [ChainLadder: Claims reserving with R \(package vignette\)](https://cran.rstudio.com/web/packages/ChainLadder/vignettes/ChainLadder.html) — You can run every step on the RAA reinsurance triangle yourself, from plotting development to the final reserve, as copy-and-run code\.

### Lesson 56: When should you trust a prior loss ratio over the triangle?
- ▶ [Bornhuetter-Ferguson Method for Loss Reserves and IBNR – Actuarial 101 \(Archer Actuarial Consulting\)](https://www.youtube.com/watch?v=w8QLvu1bS4w) — It shows why actuaries don't let the young, thin parts of the triangle speak for themselves and blend in an expected loss ratio instead\.
- ▶ [Iterated Bornhuetter-Ferguson Method – a link between BF, Benktander, and Loss Development \(Archer Actuarial Consulting\)](https://www.youtube.com/watch?v=UUTEwj8c9oU) — Repeat BF and you drift step by step toward chain ladder, which makes the credibility link visible\.
- 🕹 [Chapter 9 – Bornhuetter-Ferguson Technique \(chainladder-python, Friedland exhibits\)](https://chainladder-python.readthedocs.io/main/friedland/chapter_9.html) — It reproduces the textbook BF exhibits in runnable code and checks them against the printed numbers, with Benktander and chain ladder side by side\.
- 📑 [Credible Claims Reserves: The Benktander Method \(Mack, ASTIN Bulletin, open PDF from the CAS library\)](https://www.casact.org/library/astin/vol30no2/333.pdf) — Mack treats BF and chain ladder as two extremes and shows that a credibility mix of them almost always has smaller error than either one\.

### Lesson 57: How uncertain is the reserve?
- 📑 [Distribution-free Calculation of the Standard Error of Chain Ladder Reserve Estimates \(Mack, 1993\)](https://www.casact.org/library/astin/vol23no2/213.pdf) — A 13-page classic that puts an error bar on the reserve without assuming any claim distribution, and you can reproduce its tables in R\.
- 📑 [Mack (1993), DOI record](https://doi.org/10.2143/AST.23.2.2005092) — Journal record for the same paper.
- 🕹 [MackChainLadder help page \(ChainLadder R package\)](https://search.r-project.org/CRAN/refmans/ChainLadder/html/MackChainLadder.html) — Its GenIns example matches Mack's 1993 tables, so you can check the published numbers and watch process error and parameter error add up to the total\.
- ▶ [Overview of the Mack method and the PTF modelling framework \(Insureware\)](https://www.youtube.com/watch?v=IA8kIl2v0yc) — It shows chain ladder recast as a regression, which is what makes a standard error possible \(made by a software vendor, so expect some product pitch\)\.

### Lesson 58: Did the reserve interval hold when the claims actually ran off?
- 🕹 [CAS: Loss Reserving Data Pulled from NAIC Schedule P](https://www.casact.org/publications-research/research/research-resources/loss-reserving-data-pulled-naic-schedule-p) — Real insurers' triangles come with the lower half already filled in, so you can make a prediction and then mark it against what actually happened\.
- 🕹 [CAS Schedule P workers' compensation data, accident years 1988–1997 (CSV)](https://www.casact.org/sites/default/files/2021-04/wkcomp_pos.csv) — The file used in this lesson; filter GRCODE 86.
- 📑 [Back-Testing the ODP Bootstrap of the Paid Chain-Ladder Model with Actual Historical Claims Data \(Leong, Wang & Chen\)](https://www.casact.org/sites/default/files/2021-07/Back-Testing-ODP-Leong-Wang-Chen.pdf) — This prize-winning paper checks the industry's favourite bootstrap against how commercial auto claims really ran off, and finds the bootstrap's ranges came out too narrow\.
- 📄 [ChainLadder: Claims reserving with R \(package vignette\)](https://cran.rstudio.com/web/packages/ChainLadder/vignettes/ChainLadder.html) — One line, BootChainLadder\(RAA, R=999\), turns a point estimate into a full reserve distribution you can plot and question\.
- ▶ [Actuarial Reserving: Chain Ladder Reserving Method](https://www.youtube.com/watch?v=wyYp2R1toW8) — You can't judge whether a bootstrap interval held until you can project the single triangle it resamples, and this walk-through rebuilds that projection step by step\.

### Lesson 59: Review: longevity cost and reserves, with their error bars
- ▶ [Ronald Lee: The Lee-Carter Model - An Update and Some Extensions](https://www.youtube.com/watch?v=NF3poHz40Sc) — Ronald Lee himself explains how his mortality model has held up and where its intervals needed rethinking\.
- ▶ [Bornhuetter-Ferguson Method](https://www.youtube.com/watch?v=yEGaCnHpGOY) — A quick refresher on why BF blends a prior with the data, so it shrugs off the noisy early development that throws the chain ladder around\.
- 📑 [Thirty years on: A review of the Lee–Carter method for forecasting mortality \(Basellini, Camarda & Booth\)](https://ideas.repec.org/p/osf/socarx/8u34d.html) — The authors check the original 1992 US forecast against 30 years of real deaths, which is the reserving backtest of Lesson 58 applied to longevity\.
- 📑 [Stochastic Loss Reserving Using Bayesian MCMC Models \(Meyers, CAS Monograph 1\)](https://www.casact.org/pubs/monographs/papers/01-Meyers.PDF) — Meyers tests Mack and the ODP bootstrap on hundreds of real Schedule P triangles and shows where each model's intervals go wrong\.

### Lesson 60: What happens when assets and liabilities move differently?
- ▶ [Introduction to Asset Liability Management](https://www.youtube.com/watch?v=FcpcCztCZoo) — A clear starting picture of what goes wrong when the money coming in and the money going out run on different timetables\.
- ▶ [The LDI Crisis Explained: How UK Pension Funds Nearly Broke the Bond Market](https://www.youtube.com/watch?v=pyLBT2PufZQ) — In 2022 pension funds that had hedged their interest-rate risk nearly failed anyway, because they ran out of cash for collateral calls, which makes this a live case of liquidity risk\.
- 📄 [Federal Reserve: Review of the Supervision and Regulation of Silicon Valley Bank \(Executive Summary\)](https://www.federalreserve.gov/publications/2023-april-svb-executive-summary.htm) — In its own review the Fed calls SVB 'a textbook case of mismanagement': the bank removed its rate hedges and ignored repeated breaches of its interest-rate risk limits\.
- 📑 [SOA: Reinvestment Strategies for Life Insurance Products in a Changing Economic Environment \(2018\)](https://soa.org/globalassets/assets/Files/resources/research-report/2018/2018-reinvestment-strategies-life-insurance-prod-report.pdf) — An SOA research report on the question life insurers face every year: where to reinvest maturing bonds when rates have moved since the policies were priced\.

### Lesson 61: Can you immunise a liability against rate moves?
- ▶ [Bond Duration and Convexity Explained](https://www.youtube.com/watch?v=gNtOIaDYrRo) — Shows why duration alone gets a ±100bp shock wrong and how convexity closes the gap\.
- ▶ [Redington & Full Immunization Examples](https://www.youtube.com/watch?v=KdJKCA_0Rig) — Worked problems that check all three Redington conditions, so you can test yourself on numbers before reading the theory\.
- ▶ [Fixed Income: Twists are steepening or flattening of the yield curve \(FRM T4-23\)](https://www.youtube.com/watch?v=6PNUEHf1ACQ) — A portfolio can be perfectly immunised against parallel shifts and still lose money in a twist; this shows how that happens\.
- 📄 [Immunization \(finance\) — Wikipedia](https://en.wikipedia.org/wiki/Immunization_%28finance%29) — Traces the idea back to Frank Redington, a British actuary, and states its blind spot plainly: it only protects against parallel moves in the yield curve\.

### Lesson 62: Why is a guarantee an option?
- 📑 [Guaranteed Annuity Options \(Boyle & Hardy, ASTIN Bulletin 2003\)](https://www.casact.org/library/astin/vol33no2/125.pdf) — Boyle and Hardy price the guarantee as an interest-rate option and show how falling rates and longer lives together pushed a once-trivial promise deep into the money\.
- ▶ [Put Options & Payoff Diagrams Explained](https://www.youtube.com/watch?v=Q4750N-lqgs) — Once you can draw a put's payoff, you can see that a guaranteed annuity rate is the same hockey-stick shape, written on interest rates instead of a stock\.
- ▶ [What is 'Moneyness'?](https://www.youtube.com/shorts/yv-VI5f_Qt4) — A sub-minute explanation of how far in or out of the money an option is, which is the measure that took GAOs from worthless to ruinous\.

### Lesson 63: What was that 'worthless' guarantee actually worth ten years early?
- 📑 [Boyle and Hardy (2003), Guaranteed Annuity Options, ASTIN Bulletin 33(2)](https://www.casact.org/library/astin/vol33no2/125.pdf) — The primary source on the GAO payoff, why the guarantees moved into the money, and how to price them.

### Lesson 64: How did under-provided annuity guarantees and a bonus policy the courts struck down sink Equitable Life?
- 📑 [Equitable Life Assurance Society v Hyman [2000] UKHL 39](https://www.bailii.org/uk/cases/UKHL/2000/39.html) — The judgment itself.
- 📑 [Report of the Equitable Life Inquiry \(Lord Penrose, 2004\) — Part 1](https://webarchive.nationalarchives.gov.uk/ukgwa/20080910141039mp_/http://www.hm-treasury.gov.uk/media/3/4/penrose_part1amendhs.pdf) — The official inquiry report, archived by the UK government, which concluded that the Society was 'the author of its own misfortunes'\.
- 📑 [Parliamentary Ombudsman, Equitable Life: a decade of regulatory failure (2008)](https://gov.uk/government/publications/equitable-life-a-decade-of-regulatory-failure-fourth-report-session-2007-to-2008) — Primary source on the regulatory side.
- 📑 [Parliamentary Ombudsman, The Prudential Regulation of Equitable Life (June 2003)](https://assets.publishing.service.gov.uk/media/5a7c4d63ed915d338141de64/0809_ii.pdf) — The 1998–1999 reserving dispute and reinsurance, in date order.
- 📑 [Government response, The Prudential Regulation of the Equitable Life Assurance Society, Cm 7538 (2009)](https://assets.publishing.service.gov.uk/media/5a7c826140f0b62aff6c22c4/7538.pdf) — Quotes the 2008 finding on credit for the reinsurance treaty.
- 📄 [Equitable Life Assurance Society v Hyman — Wikipedia](https://en.wikipedia.org/wiki/Equitable_Life_Assurance_Society_v_Hyman) — The House of Lords ruled that a guarantee cannot be taken back through the bonus, and that ruling left Equitable facing the full cost of its GAOs\.
- 📄 [Key findings from the Penrose Report: Policyholders were 'blindfolded' for 12 years](https://www.professionaladviser.com/news/1353222/key-findings-penrose-report-policyholders-blindfolded) — A short summary of how Equitable decided in 1983 to pay for the guarantees by cutting final bonuses, and did not tell policyholders for about 12 years\.
- ▶ [Steve lost £23,000 of his pension fund in the Equitable Life scandal](https://www.youtube.com/watch?v=W8zMynhVm2M) — The cost from the policyholder's side: one man's retirement savings cut by £23,000\.

### Lesson 65: Review: the balance sheet under rate and longevity shocks
- ▶ [Duration Matching – Bullet Immunization at Banks](https://www.youtube.com/watch?v=hcpOz9n-6ag) — Watch duration matching protect a portfolio, then ask what happens when the liability side holds an option that the duration figure cannot see\.
- 📑 [Geneva Association: The Equitable Life case study](https://www.genevaassociation.org/sites/default/files/research-topics-document-type/pdf_public//20161006_equitablelife_full.pdf) — A guarantee that cost nothing when rates were high nearly sank the world's oldest mutual life office once rates fell, and this paper follows each link in that chain\.
- 📄 [The Equitable Life Assurance Society \(Wikipedia\)](https://en.wikipedia.org/wiki/The_Equitable_Life_Assurance_Society) — A quick timeline: guaranteed annuity rates sold from 1957 to 1988, rates falling in 1993, the House of Lords ruling in Equitable v Hyman \(2000\), and closure to new business\.

### Lesson 66: What does a Solvency II balance sheet actually show?
- 📄 [Solvency II Directive Article 77: technical provisions](https://www.legislation.gov.uk/eudr/2009/138/article/77?view=plain) — Best estimate plus risk margin.
- 📄 [Solvency II Directive Article 88: basic own funds](https://www.legislation.gov.uk/eudr/2009/138/article/88?view=plain) — Defines basic own funds.
- 📄 [Delegated Regulation Article 39, as adopted: cost-of-capital rate](https://www.legislation.gov.uk/eur/2015/35/article/39/adopted) — The 6% rate as adopted; check the later amendment.

### Lesson 67: How much capital is enough, and when does the supervisor step in?
- 📄 [Solvency II Directive Article 101: SCR](https://www.legislation.gov.uk/eudr/2009/138/article/101?view=plain) — The one-year 99.5% VaR definition.
- 📄 [Solvency II Directive Article 129: MCR](https://www.legislation.gov.uk/eudr/2009/138/article/129?view=plain) — The 85% calibration and the 25%–45% corridor.
- 📄 [Solvency II Directive 2009/138/EC](https://eur-lex.europa.eu/eli/dir/2009/138/oj) — Official text, including Articles 138 and 139 on breaches; check amendments.

### Lesson 68: How does the Solvency II standard formula add up risks?
- 📄 [Solvency II Directive Annex IV: the BSCR correlation matrix](https://www.legislation.gov.uk/eudr/2009/138/annex/IV/adopted?view=plain) — The whole top-level matrix fits on one page, so you can plug in your own standalone SCRs and watch the diversification benefit appear\.
- 📄 [Solvency II Directive 2009/138/EC](https://eur-lex.europa.eu/eli/dir/2009/138/oj) — Official text, including Articles 138 and 139 on breaches; check amendments.
- ▶ [Dissecting the Solvency Capital Requirement](https://www.youtube.com/watch?v=EY3CSAaN3cQ) — Takes the SCR apart module by module, so the square-root formula reads as a way of putting the modules back together\.
- 📑 [On a capital allocation principle coherent with the Solvency 2 standard formula](https://arxiv.org/pdf/1801.09004) — Argues that the two-step square-root aggregation matches no multivariate distribution, a provocative claim that a careful beginner can follow from the first few pages\.
- 📄 [The Standard Formula: A Guide to Solvency II – Chapter 8: Capital Requirements](https://skadden.com/insights/publications/2024/06/the-standard-formula-a-guide-to-solvency-ii-chapter-8) — A plain-English tour that shows why operational risk is added on afterwards and gets no diversification credit\.

### Lesson 69: Why is the Basic SCR not the SCR?
- 📄 [Solvency II Directive Article 103: structure of the standard formula](https://www.legislation.gov.uk/eudr/2009/138/article/103?view=plain) — BSCR plus operational risk plus the loss-absorbing adjustment.
- 📄 [Delegated Regulation Article 203, as adopted: intangible asset module](https://www.legislation.gov.uk/eur/2015/35/article/203/adopted) — The intangible-asset capital charge.
- 📄 [The Standard Formula: A Guide to Solvency II, Chapter 8](https://skadden.com/insights/publications/2024/06/the-standard-formula-a-guide-to-solvency-ii-chapter-8) — A plain-English tour of the final aggregation steps.

### Lesson 70: What does correlation-matrix aggregation miss?
- 📄 [Solvency II Directive 2009/138/EC](https://eur-lex.europa.eu/eli/dir/2009/138/oj) — Official text, including Articles 138 and 139 on breaches; check amendments.
- 📄 [copula (CRAN)](https://cran.r-project.org/package=copula) — Normal, t and Gumbel copulas and sampling.
- 📑 [On a capital allocation principle coherent with the Solvency 2 standard formula](https://arxiv.org/pdf/1801.09004) — Discusses what distribution, if any, the square-root aggregation corresponds to.
- ▶ [Gaussian Copula Explained Simply](https://www.youtube.com/watch?v=2MN2eQOGWbs) — Shows a dependence model with no tail dependence, which is the same blind spot a linear correlation matrix carries into capital aggregation\.

### Lesson 71: How else can a regulator set capital?
- 📄 [NAIC: Risk-Based Capital](https://content.naic.org/insurance-topics/risk-based-capital) — The US answer to the same problem: factor charges and regulatory action levels in place of a 1-in-200 VaR, a useful contrast with Solvency II\.
- 🕹 [IAIS: Insurance Capital Standard \(with the 'ICS Explained' video series\)](https://iais.org/activities-topics/standard-setting/insurance-capital-standard) — The first global group capital standard, adopted in December 2024, with short official videos on how 'five million data points' went into it\.

### Lesson 72: What does a regulator mean by the 'use test'?
- 📄 [Solvency II Directive Article 120: Use test](https://www.legislation.gov.uk/eudr/2009/138/article/120?view=plain) — The legal text is short and has teeth: if the model is not used in real decisions and with matching frequency, it does not get approved\.
- 📄 [Solvency II Directive 2009/138/EC](https://eur-lex.europa.eu/eli/dir/2009/138/oj) — Official text, including Articles 138 and 139 on breaches; check amendments.
- 📄 [DNB: Solvency II Pillar 2 – ORSA](https://dnb.nl/en/sector-information/open-book-supervision/open-book-supervision-sectors/insurers/riskmanagement-and-governance-pillar-2/solvency-ii-pillar-2-orsa) — A supervisor states plainly that the ORSA is not for calculating your own capital requirement, which tends to surprise people\.
- ▶ [KPMG's Insurance Risk and Regulatory Seminar Series: ORSA – next steps](https://www.youtube.com/watch?v=1D7Gamnmmzs) — Practitioners admit that first ORSAs were 'best efforts', which shows the gap between a compliance report and an assessment the business actually uses\.

### Lesson 73: Can you write a risk appetite statement a board could actually enforce?
- ▶ [Risk Appetite Statements: A Quick Guide](https://www.youtube.com/watch?v=-zN9xpXUWKE) — A short primer to set your vocabulary before you write a statement that a board could actually enforce\.
- 📄 [APRA's view: risk appetite](https://www.apra.gov.au/news-and-publications/apras-view-risk-appetite) — A regulator argues that 'target capital of 1\.5× minimum' is not a risk appetite, which is exactly the trap this lesson asks you to avoid\.
- 📄 [PRA SS4/18 §2: Risk appetite statement](https://prarulebook.co.uk/guidance/supervisory-statements/ss04-18-financial-management-and-planning-by-insurers/2-risk-appetite-statement/17-05-2018?p=1) — What a UK supervisor actually expects a board to sign: tolerance limits for each major risk, written down\.
- 📑 [Ordowich: insurer risk appetite case \(CAS ERM\)](https://casact.org/sites/default/files/2022-04/16_ERM_C16-Ordowich.pdf) — A real insurer's two-tier solvency limits and early-warning triggers, kept separately for regulatory, rating-agency and economic capital, show what escalation looks like in practice\.

### Lesson 74: Who checks the model?
- 📄 [Federal Reserve SR 26-2: Revised Guidance on Model Risk Management \(April 2026\)](https://www.federalreserve.gov/supervisionreg/srletters/SR2602.htm) — The current US banking-agency text that formally supersedes SR 11-7, expected to be most relevant to banking organisations over $30 billion; it is not the insurer standard, which is Solvency II Article 124\.
- 📄 [PRA SS1/23 – Model risk management principles for banks](https://www.bankofengland.co.uk/prudential-regulation/publication/2023/may/model-risk-management-principles-for-banks-ss) — Five board-level principles written for banks, and a useful test of how far a bank standard carries over to an insurer's internal model\.
- 📄 [EIOPA Single Rulebook: Solvency II Article 124 – Validation standards](https://www.eiopa.europa.eu/rulebook/solvency-ii-single-rulebook/article-2211_en) — The insurance counterpart: a regular validation cycle with back-testing against experience, stability analysis and sensitivity tests on key assumptions\.
- ▶ [SR Letter 11-7 Supervisory Guidance on Model Risk Management](https://www.youtube.com/watch?v=TEfMb4bogEg) — The guidance that coined 'effective challenge', a useful baseline before seeing what the 2026 replacement kept and what it dropped\.

### Lesson 75: Review: capital, regulation and governance
- ▶ [Solvency II - Simply Explained in 3 Minutes](https://www.youtube.com/watch?v=ceWKmLojnww) — A quick refresher on the whole three-pillar structure, so the review starts with SCR, ORSA and governance back in one picture\.
- ▶ [The Formula That Killed Wall Street](https://www.youtube.com/watch?v=DtRaQqOpqFs) — Its title is a claim to test, not a finding: weigh it against the L38 evidence \(market pricing convention, collateral calls, securities lending\) and MacKenzie & Spears before accepting a single-formula story\.
- 📄 [The Importance of Excel \(Baseline Scenario\)](https://baselinescenario.com/2013/02/09/the-importance-of-excel) — JPMorgan's London Whale VaR model divided by a sum where it should have used an average, and it got past model review anyway, a memorable reason why model governance and validation exist\.
- 📑 [IAA Risk Book: Own Risk and Solvency Assessment \(ORSA\)](https://actuaries.org/app/uploads/2025/08/IAARiskBook_ORSA_2023-05.pdf) — Written by the international actuarial body, it argues that an ORSA succeeds only when it actually changes management decisions, which is the use test in plain words\.

### Lesson 76: Capstone 1: what can you say about the loss tail?
- 📑 [American Academy of Actuaries issue brief on reserve ranges](https://actuary.org/wp-content/uploads/2017/11/range_sept08.4.pdf) — The surprise is that a 'range of reasonable estimates' is much narrower than the range of possible outcomes, so labelling a reserve interval honestly matters as much as calculating it\.
- 📄 [Be clear, be trustworthy \(Plus Magazine\)](https://plus.maths.org/content/be-clear-be-trustworthy) — The Winton Centre's rules for presenting evidence, such as saying exactly what is uncertain and putting the uncertainty into the graphic, work as a checklist for the student's own one-page summary\.
- ▶ [Communicating risk and uncertainty to the public and policy makers - Prof Sir David Spiegelhalter](https://www.youtube.com/watch?v=BDrNFChw-Uo) — Spiegelhalter compares how finance and climate science state what their models cannot know, which is the skill a one-page risk profile with intervals and stated limitations needs \(it is a full lecture, not a short explainer\)\.
- 📄 [Allianz Solvency and Financial Condition Report \(SFCR\)](https://www.allianz.com/en/investor_relations/results-reports/SFCR/) — A real insurer's published risk profile, SCR breakdown and diversification benefit, to compare against the student's own one-page version and see what a regulator actually receives\.

### Lesson 77: Capstone 2: how uncertain are the long-term promises?
- 📑 [American Academy of Actuaries issue brief on reserve ranges](https://actuary.org/wp-content/uploads/2017/11/range_sept08.4.pdf) — A range of reasonable estimates is not the range of possible outcomes.
- ▶ [Communicating risk and uncertainty (Spiegelhalter)](https://www.youtube.com/watch?v=BDrNFChw-Uo) — A full lecture on stating what models cannot know.

### Lesson 78: Capstone 3: can you put the whole insurer on one page?
- 📄 [Allianz Solvency and Financial Condition Report](https://www.allianz.com/en/investor_relations/results-reports/SFCR/) — A real published risk profile to compare with.
- 📄 [Be clear, be trustworthy (Plus Magazine)](https://plus.maths.org/content/be-clear-be-trustworthy) — A checklist for saying what is uncertain.
- ▶ [Communicating risk and uncertainty (Spiegelhalter)](https://www.youtube.com/watch?v=BDrNFChw-Uo) — A full lecture on stating what models cannot know.
