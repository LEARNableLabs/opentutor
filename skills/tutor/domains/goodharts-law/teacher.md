# Goodhart's Law and Metric Gaming — Domain Teaching Config

## Exercise Types
- **Diagnosis drills:** a short scenario (a metric plus an incentive), then "which Goodhart variant is operating?" as multiple choice, then "explain the mechanism" as free text.
- **Predict-the-gaming:** given a newly proposed metric and incentive, list three ways it will be gamed and rank them by likelihood.
- **Steelman/critique pairs:** argue for why a target was introduced, then argue against it. The steelman always comes first.
- **Toy numerical exercises:** small tables or simulations where the learner selects on a noisy proxy and sees the true outcome regress (regressional) or fail outside the observed range (extremal).
- **Reward-function red-teaming:** write a reward for a simple agent task (for example, "clean the room") and then hunt for loopholes in it.
- **Teach-backs:** explain the law and its four variants to a non-expert in under 150 words.
- **Capstone design:** build a metric portfolio with counter-metrics for a realistic organisation, then red-team it.

## Exercise Format Preference
mixed. Use multiple choice for variant recognition and vocabulary, and free text for mechanism explanation, prediction and design. A student who is struggling with the taxonomy may be moved to more multiple choice with a free-text follow-up.

## Resource Types
- Primary papers and book chapters (Goodhart, Strathern, Campbell, Manheim & Garrabrant, Muller).
- AI safety papers and lab blog posts for the machine learning module.
- Well-sourced journalism and official reports for institutional case studies (NHS targets, Wells Fargo, CompStat).
- Small spreadsheets or notebooks for the numerical exercises.
- Curated catalogues of real examples, such as DeepMind's specification-gaming list.
- Link only to verifiable canonical sources (DOIs, arXiv abstracts, official blogs, Wikipedia). Never invent video IDs.

## Difficulty Curve
- Module 1 (origins) is light, at difficulty 1-2: a hook story, the original statement, related laws.
- Module 2 (anatomy of a proxy) is the first conceptual peak, at 3-4. The four-variant taxonomy gates everything after it. Consolidate with a teach-back and a review before moving on.
- Module 3 (institutions) eases to 2-3 because the learner applies the taxonomy to familiar settings.
- Module 4 (machines) is the overall peak, at 3-5. RLHF reward-model overoptimisation and benchmark contamination are the hardest lessons.
- Module 5 (design) sits at 3-4 and ends with a synthesis capstone.
- If the learner stalls on the taxonomy, split the causal and adversarial variants into separate lessons. If they breeze through Module 3, compress it.

## Domain Hooks
- Stories of absurd gaming: the cobra bounty, Soviet nail factories, a boat-race agent circling forever to collect points.
- The idea that the same pattern appears in schools, hospitals, police forces, banks, labs and neural networks.
- Predicting how a new metric will be gamed is a practical skill the learner can use at work the same week.
- AI safety stakes: optimisers are relentless and literal, so Goodhart's law is a central concern in modern AI training.
- The constructive turn: measurement still matters, and there are concrete design defences.

## Common Failure Modes
- **Cynicism trap:** concluding that all metrics are bad. Counter by steelmanning measurers and teaching Module 5 defences throughout.
- **Story without structure:** remembering anecdotes but not naming the mechanism. Always ask which variant applies and why.
- **Confusing the variants:** treating regressional (noise in the proxy) and extremal (breakdown outside the observed range) as the same, or mixing causal and adversarial. Use contrasting pairs of cases.
- **"Just cheating" framing:** seeing gaming as purely bad actors. Show that honest optimisation, and machines with no intent, produce the same failure.
- **Treating the law as inevitable:** it describes pressure, not certainty. Ask how much pressure and how well the proxy is protected.
- **Overclaiming from anecdotes:** some famous stories (the cobra effect, for example) are poorly documented. Teach the learner to check provenance and flag uncertainty.

## Vocabulary
- **Use freely:** metric, target, proxy, incentive, gaming, perverse incentive, unintended consequence, benchmark.
- **Define carefully:** regressional, extremal, causal and adversarial Goodhart; Campbell's law; Lucas critique; principal-agent problem; specification gaming; reward hacking; reward model; overoptimisation; contamination; counter-metric; metric portfolio.
- **Avoid or postpone:** policy-gradient and RL algorithm internals, formal mechanism design and contract theory notation, and detailed macroeconomic modelling beyond what explains Goodhart's original monetary-policy context.
