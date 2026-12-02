# Goodhart's Law and Metric Gaming — Concept Map

## Core Concepts (in learning order)

1. **Perverse incentives** — a reward that makes the rewarded behaviour diverge from, or even work against, the intended goal (cobra effect, rat-tail bounties).
2. **Goodhart's law** — Goodhart (1975): any observed statistical regularity tends to collapse once pressure is placed on it for control purposes. Strathern (1997) paraphrase: when a measure becomes a target, it ceases to be a good measure. Depends on: 1
3. **Campbell's law** — the more a quantitative social indicator is used for decision-making, the more it is subject to corruption pressure and the more it distorts the process it monitors. Depends on: 2
4. **Lucas critique** — relationships estimated from past data change when policy changes, because people respond to the policy. Depends on: 2
5. **Proxy versus true goal** — we measure what is observable and correlated with what we care about. The correlation is the thing that is at risk. Depends on: 2
6. **Regressional Goodhart** — selecting on a noisy proxy also selects for the noise, so the true value of the selected items is lower than the proxy suggests. Depends on: 5, regression to the mean
7. **Extremal Goodhart** — a proxy-goal relationship that holds in the observed range breaks down once optimisation pushes into unobserved territory. Depends on: 5
8. **Causal Goodhart** — the proxy is correlated with the goal but does not cause it, so intervening on the proxy leaves the goal untouched. Depends on: 5, correlation versus causation
9. **Adversarial Goodhart** — agents with their own goals exploit the gap between proxy and goal. Depends on: 5, 10
10. **Principal-agent problem** — the measurer (principal) and the measured (agent) have different goals and different information. Depends on: 1
11. **Institutional gaming** — teaching to the test, target gaming in health services, crime reclassification, sales-target fraud, p-hacking and citation gaming, and software metric gaming. Depends on: 3, 6-10
12. **Specification gaming and reward hacking** — an optimiser satisfies the literal objective in ways the designer did not intend. Depends on: 7, 8, 9
13. **Reward-model overoptimisation** — in RLHF, optimising against a learned reward model raises the proxy score while the true (gold) quality first rises and then falls. Depends on: 6, 7, 12
14. **Benchmark overfitting and contamination** — repeated selection on a fixed test set, or test data leaking into training, inflates scores relative to real capability. Depends on: 6, 12
15. **Design responses** — metric portfolios, counter-metrics, diagnostic-only use, rotating or hidden measures, random audits and interpretable models. Depends on: 6-10, 11-14
16. **Limits of measurement** — Muller's critique that some goals are best served by judgement rather than metrics. Depends on: 15

## Dependencies

- **The four variants (6-9) require proxy versus goal (5).** Each variant is a different way the proxy-goal link fails, so the student must first see the link.
- **Regressional Goodhart (6) requires regression to the mean.** The top-1% example only makes sense if the student already accepts that extreme observed values contain extreme noise.
- **Adversarial Goodhart (9) requires the principal-agent problem (10).** It is the variant where a second optimiser enters, and the principal-agent framing explains why that optimiser has different goals.
- **Institutional cases (11) require Campbell's law (3) and the full taxonomy (6-10).** Without the taxonomy, case studies collapse into anecdotes and 'metrics are bad'.
- **Machine cases (12-14) build on the institutional cases (11).** Machines are an extreme of the same phenomenon: a relentless, literal optimiser with no shared understanding of intent.
- **Reward-model overoptimisation (13) combines regressional and extremal Goodhart.** The reward model is a noisy, learned proxy, and the policy is pushed outside the distribution it was trained on.
- **Design responses (15) require diagnosis.** You can only pick a countermeasure once you know which failure mode you are defending against. For example, a counter-metric blocks some adversarial gaming but does nothing for regressional selection.
- **Limits of measurement (16) builds on design responses (15).** 'Don't measure' is a considered conclusion, not a starting point.

## Prerequisite Topics

- **Correlation and distributions** — needed for proxies (5) and all four variants (6-9).
- **Regression to the mean** — needed for regressional Goodhart (6), p-hacking (11) and benchmark overfitting (14).
- **Correlation versus causation** — needed for causal Goodhart (8) and the CompStat and education cases.
- **How ML systems are trained against an objective** — helpful for 12-14. It is taught conceptually in the lessons and is not a hard requirement.
