# Goodhart's Law and Metric Gaming — Teaching Notes

## Approach

Teach story first, then structure. Open every lesson with a concrete gaming incident, then name the mechanism using the Manheim & Garrabrant taxonomy (regressional, extremal, causal, adversarial). The core skill is diagnosis and prediction: given a metric and an incentive, the student should say how it will be gamed and why. Recognising the law is not enough. Keep the maths to toy tables and simple plots, and keep returning to the point that measurement is still valuable. Goodhart describes a pressure, not an inevitability.

## Common Misconceptions

1. **'Goodhart's law means metrics are bad.'**
   - Why it happens: the anecdotes are memorable and cynical.
   - Correction: have the student steelman each target before critiquing it. NHS waits really were long, and crime data really did help. Module 5 shows that well-designed measurement survives pressure better.
2. **'The famous one-liner is Goodhart's own words.'**
   - Why it happens: the phrase 'when a measure becomes a target, it ceases to be a good measure' is quoted everywhere under his name.
   - Correction: that wording is Marilyn Strathern's 1997 paraphrase. Goodhart's 1975 wording is about statistical regularities collapsing under control pressure, in a monetary-policy context. The difference matters, because the original is about relationships breaking, not only people cheating.
3. **'Gaming always means someone is cheating.'**
   - Why it happens: adversarial Goodhart is the most vivid variant.
   - Correction: only adversarial Goodhart needs an agent. Regressional and extremal Goodhart happen with no bad actor at all, for example picking the top scorer, or a model pushed out of distribution. Use the top-1% toy example to show failure with nobody gaming.
4. **'Correlation that has held for years will keep holding.'**
   - Why it happens: a long track record feels like proof.
   - Correction: this is exactly the Lucas critique and extremal Goodhart. Past data were generated without the optimisation pressure that is about to be applied.
5. **'More data or a better metric would fix it.'**
   - Why it happens: it sounds like an engineering problem with an engineering fix.
   - Correction: any single proxy under enough pressure diverges from the goal. Better proxies raise the bar, but they do not remove the dynamic. That is why portfolios, audits and judgement matter.
6. **'AI reward hacking is a separate, exotic problem.'**
   - Why it happens: the AI examples look strange and novel.
   - Correction: frame it as the same phenomenon with a more relentless and literal optimiser. Map each AI example back to a variant.
7. **'Reward-model overoptimisation means the reward model is simply wrong.'**
   - Why it happens: the obvious explanation is a broken reward model.
   - Correction: the reward model can be a good proxy within its training distribution. Gao, Schulman & Hilton (2022) show the gold score rises and then falls as optimisation increases. The failure comes from the pressure.

## Factual Care Points

- **Cobra bounty in colonial Delhi.** It is widely told, but historical documentation is thin. 'Cobra effect' was popularised as a term by economist Horst Siebert. Present it as an illustrative story. The Hanoi rat-tail bounty under French rule is better documented (historian Michael Vann).
- **The Soviet nail factory.** It is a satirical anecdote, not a documented event. Label it as such.
- **Campbell's law.** The source is Campbell (1979), 'Assessing the impact of planned social change', *Evaluation and Program Planning*.
- **Wells Fargo.** Cite figures from the Wikipedia article and its sources rather than from memory. The 'Eight is great' cross-selling goal is well documented.
- **NHS gaming.** Base claims on Bevan & Hood (2006), 'What's measured is what matters'. Do not invent specific tricks.
- **CoastRunners.** The source is OpenAI's 2016 'Faulty reward functions in the wild' post.
- **Benchmark overfitting.** Recht et al. (2019) found accuracy drops on a freshly collected ImageNet test set. Their own interpretation stresses distribution shift more than adaptive overfitting, so present the nuance.

## Level Adjustments

The student is intermediate: comfortable with correlation and regression to the mean, but not an economist or ML researcher.

- **Formal vocabulary.** Use the formal taxonomy names freely once defined.
- **Regressional Goodhart.** Teach it with a numbers table: true ability plus noise equals score, select the top N, compare the means.
- **Extremal Goodhart.** Teach it with a sketch of a relationship that bends outside the observed range.
- **Economics.** Skip monetary-policy mechanics beyond 'the Bank of England targeted money-supply measures, and the relationship moved'.
- **Principal-agent theory.** Teach it as intuition, without contract-theory maths.
- **ML.** Explain RLHF as: humans compare outputs, a model learns to predict those preferences, and the chatbot is optimised against that model. Do not use RL algorithms or policy-gradient maths. Mention the KL penalty only as 'a leash that keeps the model near where it started'.
- **If the student is strong.** Point them to the Manheim & Garrabrant paper and the Gao et al. scaling curves.

## Rabbit Holes

- **Surrogate endpoints in medicine.** Drugs have improved a lab marker while worsening outcomes. Drop this in at lesson 6 as a high-stakes causal Goodhart case.
- **The optimiser's curse.** Decision analysts found that the option with the best estimated value is systematically overestimated. It is the same maths as regressional Goodhart, and fits lesson 7.
- **Simulated creatures exploiting physics bugs.** Krakovna's specification-gaming list holds dozens of examples, and students love browsing it after lesson 18.
- **Search engine optimisation.** A decades-long adversarial Goodhart arms race between ranking signals and spammers. Use it at lesson 10.
- **Constitutional AI.** An attempt to reduce reliance on a single human-preference proxy by using written principles and AI feedback. Bring it in at lesson 21 to discuss whether it changes the Goodhart dynamic or just moves it.
- **Strathern's audit culture.** An anthropologist's view of how universities reshape themselves around ratings. Use it as a wild card at lesson 16.
- **Wild card.** In evolutionary biology, honest signalling theory (costly signals, the peacock's tail) asks how a signal can stay reliable when signallers have every incentive to fake it. It is Goodhart's problem from nature's side.
