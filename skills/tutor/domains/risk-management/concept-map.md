# Risk Management and Actuarial Science — Concept Map

## Core Concepts (in learning order)

### M1 — Loss Severity and the Data You Actually Have (L1–10)
1. **Frequency, severity, pure premium**: what a premium is built from. (L1)
2. **Excess models above a reporting threshold**: the Danish fire data (evir::danish) record only losses of at least 1M DKK. Model Y = X − 1 for X > 1, *conditional on exceeding* the threshold. Free-θ Lomax is a Pareto II on X; θ = 1 is the Pareto I. (L2) Depends on: 1
3. **Heavy tails**: moments, regular variation, the mean-excess function. (L3) Depends on: 2
4. **Truncation against shifting**: naive, shifted and truncated f(x)/(1 − F(1)) fits are three different models. (L4) Depends on: 2, 3
5. **Diagnosing tail fit**: QQ and mean-excess plots across those fits. (L5) Depends on: 3, 4
6. **Deductibles**: d = 2 on the ground-up loss; bias in the tail if ignored. (L6) Depends on: 4, 5
7. **Policy limits and censoring**: limit 20; fitdistcens handles censoring, not truncation. (L7) Depends on: 6
8. **Model selection and coverage modifications**: AIC/BIC, KS/AD, loss elimination ratio, per loss vs per payment. (L8) Depends on: 7
9. **Parameter intervals**: standard errors, bootstrap, intervals for quantiles. (L9) Depends on: 8

### M2 — Frequency and Aggregate Loss (L11–12)
10. **Claim-count models**: Poisson, negative binomial, (a,b,0), exposure. (L11) Depends on: 1
11. **Aggregate loss**: compound Poisson, Panjer, normal approximation, simulation. (L12) Depends on: 8, 10

### M3 — Measuring Risk (L13–20)
12. **VaR and the failure of subadditivity**. (L13) Depends on: 11
13. **Coherence and expected shortfall** (Artzner et al. 1999). (L14) Depends on: 12
14. **Volatility clustering and rolling forecasts**. (L15) Depends on: 13
15. **GARCH and filtered historical simulation**. (L16) Depends on: 14
16. **Backtesting VaR**: Kupiec, Christoffersen. (L17) Depends on: 15
17. **Backtesting ES**: Acerbi–Székely Z2. (L18) Depends on: 13, 16
18. **Intervals for VaR and ES**. (L19) Depends on: 9, 13, 14, 15

### M4 — Reinsurance, Ratemaking and Ruin (L21–25)
19. **Reinsurance**: quota share vs excess of loss; net mean, VaR, TVaR, tail capital. (L21) Depends on: 11, 12, 13
20. **GLM ratemaking**. (L22) Depends on: 10
21. **Credibility**: Bühlmann, Z. (L23) Depends on: 20
22. **Ruin theory**: Cramér–Lundberg, adjustment coefficient. (L24) Depends on: 11

### M5 — Extreme Value Theory (L26–29)
23. **Block maxima and the GEV**. (L26) Depends on: 3
24. **Peaks over threshold and the GPD**. (L27) Depends on: 3, 4, 23
25. **Clustered extremes**. (L28) Depends on: 14, 24

### M6 — Dependence, Credit and Systemic Failure (L30–41)
26. **Correlation fallacies**. (L30) Depends on: 12
27. **Copulas and tail dependence**. (L31) Depends on: 26
28. **Fitting copulas to censored data**. (L32) Depends on: 7, 27
29. **Complete-case goodness of fit** as a sensitivity check on 28, not its validation. (L33) Depends on: 28
30. **Call payoff, risk-neutral valuation, then the Merton model**. (L35) Depends on: financial mathematics (prerequisite)
31. **Vasicek ASRF**. (L36) Depends on: 27, 30
32. **IRB risk weight**. (L37) Depends on: 31
33. **CDO pricing conventions, tranche losses, and AIG's collateral and securities-lending drains**. (L38) Depends on: 27, 31
34. **Credit portfolio simulation**. (L39) Depends on: 32
35. **Operational risk (LDA)**. (L40) Depends on: 3, 11, 12

### M7 — Life Contingencies (L42–44)
36. **Survival functions and life tables**. (L42)
37. **Annuity and assurance values**. (L43) Depends on: 36
38. **Net premium reserves**. (L44) Depends on: 37

### M8 — Mortality and Longevity (L45–54)
39. **Lee–Carter by SVD**, with Σ_x b_x = 1 and Σ_t k_t = 0, against the Poisson fit. (L45) Depends on: 36
40. **Projection uncertainty**: random-walk intervals, residual bootstrap, residual heatmaps, backtest. (L46–L49) Depends on: 9, 39
41. **CBD and Li–Lee**. (L51–L52) Depends on: 39, 40
42. **Critiquing a forecasting claim**. (L53) Depends on: 40, 41
43. **Longevity risk in annuities**; swaps. (L54) Depends on: 37, 40

### M9 — Loss Reserving (L55–59)
44. **Chain ladder**. (L55) Depends on: 1
45. **Bornhuetter–Ferguson**. (L56) Depends on: 21, 44
46. **Mack's model**: process vs parameter error. (L57) Depends on: 44
47. **Bootstrap ODP and backtesting reserves**. (L58) Depends on: 46

### M10 — ALM, Interest Rates and Guarantees (L60–65)
48. **Asset-liability mismatch**. (L60)
49. **Duration, convexity, Redington immunisation**. (L61) Depends on: 48
50. **Guarantees as options (GAOs)**. (L62) Depends on: 37, 49
51. **GAO valuation**. (L63) Depends on: 30, 50
52. **Equitable Life**. (L64) Depends on: 50, 51

### M11 — Capital, Regulation and Governance (L66–78)
53. **Solvency II balance sheet**. (L66) Depends on: 38, 47
54. **SCR and MCR**. (L67) Depends on: 12, 53
55. **Square-root aggregation** (Annex IV). (L68) Depends on: 26, 54
56. **BSCR to SCR**. (L69) Depends on: 55
57. **Limits of aggregation**. (L70) Depends on: 27, 55
58. **NAIC RBC and IAIS ICS**. (L71) Depends on: 54
59. **Internal models, ORSA, use test**. (L72) Depends on: 54
60. **Risk appetite**. (L73) Depends on: 13, 56
61. **Model-risk governance**. (L74) Depends on: 16, 40, 47, 59
62. **Capstone: integrated risk profile**. (L76–L78) Depends on: 9, 19, 43, 47, 56, 57, 60, 61

## Dependencies

- **Truncation (4) comes before any tail verdict (5, 24).** The Danish data begin at 1M DKK; ignoring that biases the fitted tail.
- **Censoring (7) returns in copula fitting (28).** The loss variable in copula::loss carries a censoring flag.
- **Risk measures (12–13) come before every use of them**: reinsurance (19), operational risk (35), capital (54).
- **Mean excess (3) precedes the diagnostic plots (5) and motivates EVT (23–25).**
- **Copulas (27) underpin credit (31–34) and the critique of aggregation (57).** Claim-level fits (28) show how to fit a copula; they say nothing about dependence between capital modules.
- **The IRB formula (32) is a Gaussian one-factor model**, taught before the CDO/AIG case (33). The case then shows that a pricing convention is not a liquidity model.
- **Life contingencies (36–38) come before longevity cost (43), GAOs (50) and technical provisions (53).**
- **Credibility (21) is the conceptual parent of Bornhuetter–Ferguson (45).**
- **Backtesting recurs**: VaR (16), ES (17), mortality (40), reserves (47), model validation (61).

## Prerequisite Topics

- **Probability and mathematical statistics**: MLE and likelihood construction are critical for 2–9, 23–25 and 28.
- **Linear algebra**: SVD for 39 and 41; quadratic forms for 55.
- **Calculus**: truncated densities, the adjustment coefficient, duration and convexity.
- **R programming**: every code lesson.
- **Financial mathematics**: present value and bond pricing for 30, 37 and 48–49. Option payoffs and risk-neutral valuation are taught in 30 and reused in 50–51.
