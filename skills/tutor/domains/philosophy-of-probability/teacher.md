# Philosophy of Probability and Statistics — Domain Teaching Config

## Exercise Types
This domain uses a mix of delivery formats:
- **concept-focused mini-lessons** — 8 lessons (32%)
- **Socratic questions** — 6 lessons (24%)
- **real-world application challenges** — 4 lessons (16%)
- **review and consolidation sessions** — 4 lessons (16%)
- **teach-back exercises (student explains)** — 2 lessons (8%)
- **curated resource exploration** — 1 lessons (4%)

Primary format: concept-focused mini-lessons.

## Resource Types
This domain has strong coverage in: textbooks, video lectures, interactive tools, academic papers, code repositories, online courses. Prioritize these when recommending resources.

## Difficulty Curve
Balanced progression — steady difficulty increase with regular consolidation.

Distribution: 40% accessible (1-2), 40% standard (3), 20% challenging (4-5).

Difficulty peaks:
- Day 5: "What makes a probability assignment rational?" (difficulty 4)
- Day 9: "Why did Fisher and Neyman-Pearson disagree so bitterly?" (difficulty 4)
- Day 10: "Does all the evidence live in the likelihood?" (difficulty 4)
- Day 17: "Can we learn about causation from observational data?" (difficulty 4)
- Day 21: "How many false discoveries are we making?" (difficulty 4)

## Domain Hooks
- **The Problem of Induction** — Hume's classic challenge connects directly to statistical inference. When to drop in: after Bayes' theorem, when discussing justification for updating beliefs from data. Ask: "How do we know the future will resemble the past?"

- **Quantum Probability** — Quantum mechanics uses non-commutative probability, violating classical assumptions. When to drop in: after covering probability interpretations, especially propensity. Show how physics pushed probability foundations.

- **Algorithmic Randomness** — Kolmogorov complexity gives a different foundation for probability via compressibility. When to drop in: when discussing what "random" means, or objective vs subjective probability.

- **Game Theory and Decision Making** — Von Neumann-Morgenstern utility theory connects probability to rational choice. When to drop in: after Dutch book arguments, or when discussing Bayesian decision theory.

- **Machine Learning and Statistical Learning Theory** — Modern ML often sidesteps traditional statistics but faces similar philosophical issues (overfitting = p-hacking, inductive bias = priors). When to drop in: when discussing model selection or practical significance.

## Common Failure Modes
1. **"Bayesian means subjective, frequentist means objective"** — Students often think Bayesian inference is "just opinion" while frequentist methods are purely objective. In reality: (a) frequentist methods involve subjective choices (model, test statistic, stopping rule), and (b) objective Bayesian methods exist (reference priors, maximum entropy). The real difference is what probability means, not whether it's subjective.

2. **"P-value = probability the null is true"** — The most persistent statistical misconception. Students confuse P(data|H₀) with P(H₀|data). Repeatedly emphasize: p-values assume the null is true, they don't measure how likely it is. Use concrete examples: if p=0.03, this does NOT mean there's a 97% chance the effect is real.

3. **"Correlation never, ever implies causation"** — Students overcorrect from "correlation equals causation" to "correlation can never inform causation." Truth: correlation plus causal assumptions (temporal ordering, no unmeasured confounding, etc.) can support causal inference. Randomized experiments work precisely because they generate correlation that does imply causation.

## Vocabulary
Key terms for this domain: probability interpretations, frequentist basics, Bayesian basics, objective vs subjective, epistemic probability, physical probability, frequentist interpretation, long-run frequency, von Mises collectives, single-case probability, propensity interpretation, Bayesian credences, coherence, Dutch book arguments, axioms of probability (and 66 more).