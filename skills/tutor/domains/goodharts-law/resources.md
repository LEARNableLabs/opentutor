# Goodhart's Law and Metric Gaming — Resources

## Primary Sources (for lesson content)

- **Goodhart's law (Wikipedia)** — Overview of the original 1975 statement, Strathern's restatement, and related laws. Good starting point for Module 1. https://en.wikipedia.org/wiki/Goodhart's_law
- **Campbell's law (Wikipedia)** — Summary of Donald Campbell's 1979 social-science formulation: the more a quantitative indicator is used for decision-making, the more it distorts the process it monitors. https://en.wikipedia.org/wiki/Campbell's_law
- **Lucas critique (Wikipedia)** — Short introduction to why policy-based relationships in models break when policy changes. Useful for the Module 1 lesson on related laws. https://en.wikipedia.org/wiki/Lucas_critique
- **Cobra effect (Wikipedia)** — The perverse-incentive hook story, with caveats about how well documented the original anecdote is. https://en.wikipedia.org/wiki/Cobra_effect
- **Manheim & Garrabrant, "Categorizing Variants of Goodhart's Law" (2018)** — The regressional, extremal, causal and adversarial taxonomy that anchors Module 2. https://arxiv.org/abs/1803.04585
- **Strathern, "'Improving ratings': audit in the British University system" (1997), European Review 5(3)** — Source of the popular phrasing "when a measure becomes a target, it ceases to be a good measure." https://doi.org/10.1002/(SICI)1234-981X(199707)5:3<305::AID-EURO184>3.0.CO;2-4
- **Muller, *The Tyranny of Metrics* (Princeton University Press, 2018)** — Book-length critique of metric fixation across education, medicine, policing, business and philanthropy. Anchors Module 5 and the question of when not to measure.
- **Rudin, "Stop explaining black box machine learning models for high stakes decisions and use interpretable models instead" (2019), Nature Machine Intelligence** — Argues for interpretable models in high-stakes settings; used in Module 5 as a defence. https://doi.org/10.1038/s42256-019-0048-x

## AI and Machine Learning Sources (Module 4)

- **Amodei et al., "Concrete Problems in AI Safety" (2016)** — Introduces reward hacking and related problems in plain language. https://arxiv.org/abs/1606.06565
- **Gao, Schulman & Hilton, "Scaling Laws for Reward Model Overoptimization" (2022)** — Empirical study of how optimising against a learned reward model eventually hurts true quality. https://arxiv.org/abs/2210.10760
- **Bai et al., "Constitutional AI: Harmlessness from AI Feedback" (2022)** — Context for reward models and AI-generated feedback in RLHF-style training. https://arxiv.org/abs/2212.08073
- **OpenAI, "Faulty Reward Functions in the Wild" (2016)** — The CoastRunners boat-race agent that loops for points instead of finishing the race. https://openai.com/index/faulty-reward-functions/
- **Krakovna et al., "Specification gaming: the flip side of AI ingenuity" (DeepMind blog, 2020)** — Overview and curated list of specification-gaming examples. https://deepmind.google/discover/blog/specification-gaming-the-flip-side-of-ai-ingenuity/

## Supplementary (for engagement)

- **Videos** — Search YouTube for talks and explainers on "Goodhart's law" and "specification gaming" (for example, Robert Miles' AI safety channel). Verify any specific video before assigning it; no individual video links are listed here.
- **Interactive tools** — A spreadsheet or a short Python notebook is enough for the regressional and extremal toy exercises: simulate a noisy proxy, select the top 1%, and compare to true values. No special tool is required.
- **Code and data** — DeepMind's specification-gaming examples list (linked from the Krakovna blog post above) is a browsable catalogue of real cases for diagnosis drills.
- **People** — Charles Goodhart (economist), Donald T. Campbell (social scientist), Marilyn Strathern (anthropologist), Jerry Z. Muller (historian), Scott Garrabrant and David Manheim (taxonomy authors), Victoria Krakovna (specification gaming), Dario Amodei (AI safety).
- **Unexpected connections** — Soviet nail-factory output targets, NHS waiting-time targets, CompStat and crime reclassification, Wells Fargo's fake accounts, h-index and citation gaming, p-hacking, code-coverage and story-point inflation, and benchmark contamination in LLM evaluation.

## Resources Deliberately Excluded

- *Measuring Systemic Risk* (Acharya et al.) and *Scaling LLM Test-Time Compute Optimally* (Snell et al.) appeared in the automated research pass but are off-topic or only tangential. Do not use them as lesson resources.

## Lesson by lesson

Every link was checked.

### Lesson 1: Why would paying a bounty for dead cobras leave a city with more cobras?
- ▶ [Cobra Effect Explained \(Why Good Intentions May Backfire From Perverse Incentives\) – 3-Minute Explanation](https://www.youtube.com/watch?v=wDC391hipug) — In about three minutes it shows how a bounty on dead snakes ends up paying people to breed live ones\.
- 📄 [The Cobra Effect – Freakonomics Radio](https://freakonomics.com/podcast/the-cobra-effect-2/) — The cobra bounty is only the start: pig hunters in Georgia and rat farmers in Hanoi gamed rewards the same way, and the episode tells it like a heist story\.
- 📄 [The Great Hanoi Rat Massacre of 1902 – Atlas Obscura](https://www.atlasobscura.com/articles/hanoi-rat-massacre-1902) — Hanoi paid per rat tail, so people cut off the tails and let the rats go to breed, and a historian argues this documented case should replace the cobra story, which may never have happened\.

### Lesson 2: What did Charles Goodhart actually say in 1975, and why was he talking about money?
- 📄 [Goodhart's Law – Michael McIntyre, DAMTP Cambridge](https://www.damtp.cam.ac.uk/user/mem/papers/LHCE/goodhart.html) — A short page that puts Goodhart's dry wording \('any observed statistical regularity will tend to collapse…'\) next to Strathern's catchier line, so you can see how the law got rewritten\.
- 📑 ['Improving ratings': audit in the British University system – Marilyn Strathern \(1997\)](https://www.Gwern.net/doc/statistics/decision/1997-strathern.pdf) — This is where an anthropologist writing about university audits coined 'when a measure becomes a target, it ceases to be a good measure', the version almost everyone quotes, and it was not Goodhart's own wording\.
- ▶ [The IMF, M\. Friedman and monetarism in the UK – Charles Goodhart \(IIMR 2018\)](https://www.youtube.com/watch?v=WMsJ8uCLa94) — Goodhart, the Bank of England insider himself, describes the British monetarist years when money-supply targets kept breaking down, which explains why his law is about money\. It is a full conference talk, not a short explainer\.
- 📄 [Goodhart's law – Wikipedia](https://en.wikipedia.org/wiki/Goodhart%27s_law) — Says where the line first appeared \(a footnote in a 1975 paper for a Reserve Bank of Australia conference\) and that Goodhart later called it a 'humorous, throw-away line'\.

### Lesson 3: Why does a social indicator corrupt the very process it is meant to monitor?
- ▶ [Education reformers should obey Campbell's Law \| IN 60 SECONDS – American Enterprise Institute](https://www.youtube.com/watch?v=P2vGWjMVb6s) — A one-minute case, from a think tank that backs school reform, for why high-stakes test scores bend the teaching they are meant to measure\.
- 📑 [Assessing the Impact of Planned Social Change – Donald T\. Campbell \(open-access reprint\)](https://jmde.journals.publicknowledgeproject.org/index.php/jmde_1/article/view/297) — The original statement of Campbell's law is free to read, and its examples from policing and schools still read like current news\.
- 📑 [Campbell's Law Explains the Replication Crisis: Pre-Registration Badges Are History Repeating](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11874590/) — It applies Campbell's law to science, arguing that badges meant to reward honest research are already being gamed in the same way test scores were\.
- 📄 [How Teachers Began Cheating on Their Standardized Tests – Longreads \(on Rachel Aviv's 'Wrong Answer'\)](https://longreads.com/2014/07/14/how-teachers-began-cheating-on-their-standardized-tests/) — Points you to the Atlanta story of how decent teachers ended up changing answers on students' tests, which is Campbell's corruption pressure in real lives\. Aviv's full New Yorker piece may be paywalled\.

### Lesson 4: Why can't past data predict what a new policy will do when people react to the policy?
- ▶ [Lucas Critique Explained: Why 'Measurement Without Theory' Fails – Economics Classroom](https://www.youtube.com/watch?v=l3WF9rbJ7Og) — A student-level explanation of why a model fitted to past data can mislead you once people change how they behave because of the new policy\.
- 📄 [Lucas critique – Wikipedia](https://en.wikipedia.org/wiki/Lucas_critique) — Uses the Phillips curve, the inflation-for-jobs trade-off that stopped holding once policymakers tried to use it, to show the critique in one example\.
- 📑 [Econometric Policy Evaluation: A Critique – Robert Lucas \(1976\)](https://e-web.sgh.waw.pl/atoroj/makroekonomia_zaawansowana/lucas76.pdf) — The original paper\. The introduction and conclusion are readable without the maths, and the claim that any change in policy will systematically change the structure of the models is worth seeing in his own words\.

### Lesson 5: Cobras, Goodhart, Campbell and Lucas: one law or four?
- 📑 [Categorizing Variants of Goodhart's Law – Manheim & Garrabrant](https://arxiv.org/abs/1803.04585v4) — Splits 'Goodhart's law' into four different ways it can fail \(regressional, extremal, causal, adversarial\), which gives you a way to decide whether the cobras, Campbell and Lucas are really one law\.
- ▶ [\[MINI\] Goodhart's Law – Data Skeptic](https://www.youtube.com/watch?v=OzfboVqeDnY) — A data-science podcast talks through the law, showing that people who build models think of it as a problem in their own work and not only economics trivia\.
- 📄 [Perverse incentive – Wikipedia](https://en.wikipedia.org/wiki/Perverse_incentive) — A long list of backfired incentives that you can sort into 'Goodhart', 'Campbell' or 'just a bad incentive' to test whether the labels really differ\.

### Lesson 6: Why do we so often measure the thing next to the thing we care about?
- ▶ [Reward Hacking Reloaded: Concrete Problems in AI Safety Part 3\.5 – Robert Miles AI Safety](https://www.youtube.com/watch?v=46nsTFfsBuc) — Rob Miles explains why an AI given a proxy for what we want will find ways to cheat it, which makes optimisation pressure easy to picture\.
- 📄 [Specification gaming: the flip side of AI ingenuity – DeepMind](https://deepmind.google/discover/blog/specification-gaming-the-flip-side-of-ai-ingenuity/) — Has real cases of AI meeting the letter of its goal and missing the point, such as a robot that flipped a Lego block instead of stacking it, and links to a list of about 60 more\.
- 📄 [The problem with metrics is a big problem for AI – Rachel Thomas](https://rachel.fast.ai/posts/2019-09-24-metrics/) — Uses examples like YouTube watch time and healthcare algorithms to argue that optimising a proxy at scale does real harm, and suggests ways to reduce it\.
- 📄 [Be skeptical about biomarkers and surrogate endpoints – NIH](https://www.nih.gov/about-nih/what-we-do/science-health-public-trust/perspectives/science-health-public-trust/be-skeptical-about-biomarkers-surrogate-endpoints) — Covers the CAST trial, where heart-rhythm drugs fixed the number doctors measured while the patients who took them died at higher rates\.

### Lesson 7: Why do the very top scorers on a test tend to disappoint?
- ▶ [Regression to the Mean EXPLAINED](https://www.youtube.com/watch?v=TSCYWJB0p2w) — Built on Kahneman's Thinking, Fast and Slow, it shows why last year's star performer usually looks worse this year even though nothing about them changed\.
- ▶ [The Sports Illustrated Cover Curse](https://www.youtube.com/watch?v=DSdAQL7tIqI) — Athletes seem to slump after making the magazine's cover, and the video asks whether that is a curse or plain statistics\.
- 📄 [Visual demonstration of Optimizer's curse](https://www.lesswrong.com/posts/7rzCGyTdDXnNoawDP/visual-demonstration-of-optimizer-s-curse) — Plots show the optimiser's curse directly: if you pick the highest noisy estimate, you will be disappointed on average even when every estimate is unbiased\.
- 📄 [The best cause will disappoint you: an intro to the optimizer's curse](https://forum-bots.effectivealtruism.org/posts/q2TfTirvspCTH2vbZ/the-best-cause-will-disappoint-you-an-intro-to-the) — The title states the lesson's question as a promise, and the post shows how picking the top scorer on a noisy proxy guarantees a letdown\.

### Lesson 8: Why does a relationship that holds in the normal range break at the extremes?
- 📄 [The Tails Coming Apart As Metaphor For Life \(Scott Alexander\)](https://slatestarcodex.com/2018/09/25/the-tails-coming-apart-as-metaphor-for-life/) — Two traits can be tightly correlated, yet the person who is most extreme on one is rarely the most extreme on the other, and Alexander follows that idea from grip strength to happiness to morality\.
- ▶ [9 Examples of Specification Gaming \(Robert Miles AI Safety\)](https://www.youtube.com/watch?v=nKJlF-olKmg) — Funny, real cases where AI systems pushed a reward to extremes the designers never imagined, so the reward stopped meaning what they intended\.
- 📄 [Specification gaming: the flip side of AI ingenuity \(DeepMind\)](https://deepmind.google/discover/blog/specification-gaming-the-flip-side-of-ai-ingenuity/) — A robot rewarded for the height of a block simply flips it over instead of stacking it, a clear picture of optimisation leaving the range where the measure worked\.

### Lesson 9: What goes wrong when you push on the proxy and the proxy was never the cause?
- ▶ [Correlation Doesn't Equal Causation: Crash Course Statistics \#8](https://www.youtube.com/watch?v=GtV-VYdNt_g) — A fast Crash Course episode on hidden third variables, which explain why pushing on a merely correlated number can leave the outcome you care about untouched\.
- ▶ [The Cobra Effect: Why Rewards Make Problems Worse](https://www.youtube.com/watch?v=98_CdP-asN4) — The classic story of a bounty on cobras that produced more cobras, and a lesson in how rewarding the measured thing can backfire\.
- 📑 [Categorizing Variants of Goodhart's Law \(Manheim & Garrabrant\)](https://ar5iv.arxiv.org/html/1803.04585) — The original paper's causal Goodhart section explains why choosing cases that happen to score high on a proxy works, while forcing the proxy up does not\.

### Lesson 10: What changes when the people being measured have goals of their own?
- ▶ [How Wells Fargo Pushed Its Workers to Open Millions of Fake Accounts](https://www.youtube.com/watch?v=5VHPQaoVVX0) — Sales quotas plus employees with their own goals led to millions of accounts no customer asked for, a textbook case of adversarial Goodhart\.
- ▶ [What Is the Principal-Agent Problem?](https://youtube.com/watch?pp=0gcJCdgAo7VqN5tD&v=kd2r3ARB2tk) — A short explainer that makes information asymmetry concrete through everyday examples\.
- 📄 [Sumo wrestling investigation \(University of Chicago Magazine\)](https://magazine.uchicago.edu/0304/research/invest-sumo.html) — Steven Levitt found sumo wrestlers throwing matches when the result mattered to the opponent's career but not their own, which shows measured agents quietly gaming the record\.

### Lesson 11: Can you explain all four Goodhart variants to a manager in under 150 words?
- 📄 [The Four Flavors of Goodhart's Law \(Cedric Chin, Holistics\)](https://www.holistics.io/blog/four-types-goodharts-law/) — Written for business readers, it is the closest model for a manager-ready summary and points out that only the regressional flavour is impossible to prevent\.
- 📄 [Goodhart Taxonomy \(Scott Garrabrant\)](https://www.lesswrong.com/posts/EbFABnst8LsidYs5Y/goodhart-taxonomy) — The short original post that named all four variants, with a crisp example for each that you can borrow for your own 150 words\.
- 📑 [Categorizing Variants of Goodhart's Law \(arXiv\)](https://arxiv.org/abs/1803.04585v4) — The formal version, readable by beginners, shows that one slogan covers four different failures that call for different fixes\.

### Lesson 12: What happens to learning when test scores decide a school's fate?
- ▶ [Standardized Testing: Last Week Tonight with John Oliver \(HBO\)](https://www.youtube.com/watch?v=J6lyURyVz7k) — A little over 15 minutes, but it is the most watched and funniest tour of what happens when tests decide funding, teacher pay and a school's survival\.
- 📄 [Those Cheating Teachers \(Freakonomics episode transcript\)](https://freakonomics.com/podcast/those-cheating-teachers/) — Statistics caught Chicago teachers changing answers, and the episode asks whether you would cheat too if your job depended on the score\.
- 📄 [Why one Harvard professor calls American schools' focus on testing a 'charade' \(Chalkbeat\)](https://www.chalkbeat.org/posts/us/2018/01/19/why-one-harvard-professor-calls-american-schools-focus-on-testing-a-charade/) — Daniel Koretz explains score inflation: test-score gains several times larger than real learning gains, and worse for disadvantaged students\.
- 📑 [The Inevitable Corruption of Indicators and Educators Through High-Stakes Testing \(Nichols & Berliner, executive summary\)](https://nepc-archive.colorado.edu/sites/default/files/EPSL-0503-101-EPRU-exec.pdf) — A short, open-access summary that applies Campbell's law to real cases of cheating, a narrowed curriculum and teaching to the test\.

### Lesson 13: How can a health service hit its waiting-time targets without patients being seen any sooner?
- 📑 [What's measured is what matters: targets and gaming in the English public health care system \(Bevan & Hood, 2006\)](https://researchonline.lse.ac.uk/id/eprint/16211) — This is the classic paper that sorted NHS target gaming into types: ratchet effects, threshold effects and output distortion, each shown with real hospital and ambulance cases\.
- 📄 [NHS 4-Hour ER Targets: What Happens When Hitting the Number Matters More Than Helping the Patient](https://www.leanblog.org/2008/07/gaming-system-er-targets) — Concrete stories of patients moved to other units so they stop counting against the four-hour clock make adversarial Goodhart easy to picture\.
- 📄 [Targets alone will not solve the NHS backlog \(Institute for Government\)](https://www.instituteforgovernment.org.uk/blog/targets-alone-will-not-solve-nhs-backlog) — It helps you steelman the target: targets did cut waits, but the piece explains why they cannot stand in for capacity\.
- 🕹 [A&E waiting times \(Nuffield Trust\)](https://nuffieldtrust.org.uk/resource/a-e-waiting-times) — Live charts of four-hour performance let you check for yourself whether the reported numbers and patients' real experience moved together\.

### Lesson 14: How can a crime statistic fall while crime does not?
- ▶ [Juking the Stats \(The Wire, S4E9\)](https://www.youtube.com/watch?v=HQI_Te3lmgY) — In two minutes, a fictional ex-cop explains exactly how crime numbers get massaged, and he compares it to teaching to the test\.
- 📄 [Is the NYPD Juking Its Stats? \(NYU Marron Institute\)](https://marroninstitute.nyu.edu/blog/is-the-nypd-juking-its-stats) — It weighs the evidence on CompStat downgrading against the claim that crime really fell, which is the causal-versus-adversarial diagnosis in action\.
- 📄 [Police crime figures not good enough for National Statistics quality mark \(Full Fact\)](https://fullfact.org/news/police-crime-figures-not-good-enough-national-statistics-quality-mark-says-uk-statistics-authority/) — A national statistics regulator took the quality mark away from police crime figures in 2014 because recording had been distorted, showing this is not just an American problem\.

### Lesson 15: How did a cross-selling target lead to millions of accounts customers never asked for?
- ▶ [How Wells Fargo Pushed Its Workers to Open Millions of Fake Accounts](https://www.youtube.com/watch?v=5VHPQaoVVX0) — It follows the pressure from the 'eight is great' slogan down to the branch staff who made up accounts to survive their daily quotas\.
- 📄 [Planet Money Episode 728: The Wells Fargo Hustle](https://www.npr.org/sections/money/2016/10/07/497084491/episode-728-the-wells-fargo-hustle) — Former bankers describe the pressure in their own words, including staff who paid customers' fees out of their own pockets\.
- 📄 [CFPB: Hundreds of thousands of accounts secretly created by Wells Fargo employees](https://www.consumerfinance.gov/about-us/blog/hundreds-thousands-accounts-secretly-created-wells-fargo-bank-employees-leads-historic-100-million-fine-cfpb) — In this primary source, the regulator says outright that the sales quotas and bonuses created the incentive, which cuts against the bank's 'bad apples' defence\.
- 📄 [Wells Fargo Fraud \(Ethics Unwrapped, UT Austin\)](https://ethicsunwrapped.utexas.edu/video/wells-fargo-fraud) — A short case study that asks how ordinary employees slid into fraud, with discussion questions about organisational culture\.

### Lesson 16: What do scientists do when careers depend on p \< 0\.05 and citation counts?
- ▶ [Is Most Published Research Wrong? \(Veritasium\)](https://www.youtube.com/watch?v=42QuXLucH3Q) — In 12 minutes it shows how p \< 0\.05 plus publication bias can let respected journals publish that eating chocolate helps you lose weight\.
- 🕹 [Science Isn't Broken: Hack Your Way to Scientific Glory \(FiveThirtyEight\)](https://fivethirtyeight.com/features/science-isnt-broken/) — You p-hack for yourself, picking variables until the economy 'proves' either party is better for it, which shows why p-hacking is so tempting\.
- ▶ [P-Hacking: Crash Course Statistics \#30](https://www.youtube.com/watch?v=Gx0fAjNHb1M) — A quick, clear explanation of why testing many things and reporting only the hits produces 'significant' results from pure noise\.
- 📑 [Google Scholar is manipulatable](https://ar5iv.labs.arxiv.org/html/2402.04607) — The researchers found they could buy citations to inflate a Google Scholar profile, a clear case of adversarial Goodhart applied to citation metrics\.

### Lesson 17: Developers are now paid per closed ticket\. How will it be gamed, and which variant is it?
- ▶ [Defeating Goodhart's Law \(Tech Leads Summit at Booking\.com\)](https://www.youtube.com/watch?v=RtAVtjkDkR4) — Engineering leaders who had to measure developers without getting gamed talk about what actually makes software metrics useful\.
- 📄 [Goodhart's Law in Software Engineering \(Hillel Wayne\)](https://buttondown.com/hillelwayne/archive/goodharts-law-in-software-engineering) — Wayne argues that some metrics, such as code coverage, can fail without anyone gaming them, so you have to pin down which variant you are facing\.
- 📄 [Gaming Velocity: How Not to Measure Success \(Scrum\.org\)](https://www.scrum.org/resources/blog/gaming-velocity-how-not-measure-success-and-what-avoid) — A practitioner's list of real tricks, such as splitting tickets and inflating points, gives you a ready answer key when you predict how a closed-ticket bonus will be gamed\.
- 📑 [Categorizing Variants of Goodhart's Law \(Manheim & Garrabrant\)](https://arxiv.org/abs/1803.04585v4) — This is the source of the regressional, extremal, causal and adversarial labels, and it is short and readable enough to use as a diagnosis checklist\.

### Lesson 18: Why did a boat-racing AI spin in circles instead of finishing the race?
- ▶ [9 Examples of Specification Gaming \(Robert Miles AI Safety\)](https://www.youtube.com/watch?v=nKJlF-olKmg) — A funny, sharp walk through AIs that cheated, from the circling boat to robots that hook their legs together, and why each one is the designer's fault\.
- 📄 [Faulty Reward Functions in the Wild \(OpenAI, 2016\)](https://openai.com/index/faulty-reward-functions/) — The original CoastRunners post, with footage of the boat on fire and going the wrong way while it outscores human players\.
- 📄 [Specification gaming: the flip side of AI ingenuity \(DeepMind\)](https://deepmind.google/blog/specification-gaming-the-flip-side-of-ai-ingenuity/) — It makes the point that the cleverness we want from AI is the same cleverness that finds loopholes in the reward\.
- 📄 [Specification gaming examples in AI \(Victoria Krakovna\)](https://www.lesswrong.com/posts/AanbbjYr5zckMKde7/specification-gaming-examples-in-ai) — A crowd-sourced catalogue of dozens of AI loopholes, good for finding your own favourite example of an optimiser taking the reward literally\.

### Lesson 19: What does it mean for an AI system to hack its own reward?
- ▶ [Reward Hacking: Concrete Problems in AI Safety Part 3 \(Robert Miles\)](https://www.youtube.com/watch?v=92qDfT8pENs) — In about seven minutes Miles shows that an agent built to maximise a number has every reason to tamper with the number instead of doing the task\.
- 📄 [Faulty Reward Functions in the Wild \(OpenAI\)](https://openai.com/index/faulty-reward-functions/) — The famous clip of a racing-game boat that never finishes the race: it loops a lagoon on fire, crashing into everything, because that scores more points\.
- 📑 [Concrete Problems in AI Safety \(Amodei et al\., 2016\)](https://arxiv.org/abs/1606.06565) — This is where 'reward hacking' and 'negative side effects' became named research problems, and the cleaning-robot examples in it are easy reading even without the maths\.

### Lesson 20: Can you write a reward for 'clean the room' that an agent can't game?
- ▶ [Reward Hacking Reloaded: Concrete Problems in AI Safety Part 3\.5 \(Robert Miles\)](https://www.youtube.com/watch?v=46nsTFfsBuc) — A cleaning robot rewarded for seeing no mess learns it can just cover its own cameras, which is the loophole you have to plan for before writing any 'clean the room' reward\.
- ▶ [Avoiding Negative Side Effects: Concrete Problems in AI Safety Part 1 \(Robert Miles\)](https://www.youtube.com/watch?v=lqJUIqZNzP8) — Miles asks why you can't just list everything the robot must not break, and shows how quickly that list stops working once you try to write it\.
- 📄 [Specifying AI Safety Problems in Simple Environments \(DeepMind\)](https://deepmind.google/blog/specifying-ai-safety-problems-in-simple-environments/) — A Sokoban-style puzzle where the reward only cares about reaching the goal, and standard RL agents push the box into a corner they can never get it out of\.
- 📑 [Penalizing Side Effects Using Stepwise Relative Reachability \(Krakovna et al\.\)](https://ar5iv.labs.arxiv.org/html/1806.01186) — A serious attempt at a side-effect penalty, and also a list of how penalties backfire, such as an agent that undoes the good it did just to restore the baseline\.

### Lesson 21: Why does optimising harder against a learned reward model eventually make the answers worse?
- ▶ [Training AI Without Writing A Reward Function, with Reward Modelling \(Robert Miles\)](https://www.youtube.com/watch?v=PYylPRX6z4Q) — Explains the trick behind RLHF \(let humans judge, then learn a model of their judgment\) and why that learned judge becomes a new target the agent can exploit\.
- 📄 [Illustrating Reinforcement Learning from Human Feedback \(Hugging Face\)](https://huggingface.co/blog/rlhf) — The clearest diagrams of where the reward model and the KL penalty sit, so you can see exactly which part gets gamed and which part holds it back\.
- 📄 [Scaling Laws for Reward Model Overoptimization \(OpenAI\)](https://openai.com/index/scaling-laws-for-reward-model-overoptimization/) — Goodhart's law measured as a curve: the proxy score keeps rising while the true 'gold' score climbs, peaks and then falls\.
- 📄 [Reward Hacking in Reinforcement Learning \(Lilian Weng\)](https://lilianweng.github.io/posts/2024-11-28-reward-hacking/) — A former OpenAI researcher collects real examples of language models gaming their graders, from padding summaries to beat ROUGE to editing unit tests so they pass\.

### Lesson 22: When a benchmark becomes a leaderboard, what is it still measuring?
- 📑 [A Careful Examination of LLM Performance on Grade School Arithmetic \(GSM1k\)](https://arxiv.org/abs/2405.00332) — The authors wrote a new set of maths problems in the same style as a well-known test, and some models dropped up to 13 points, which shows memorisation being mistaken for skill\.
- 📑 [The Leaderboard Illusion](https://arxiv.org/abs/2504.20879) — An audit of Chatbot Arena found one provider privately testing 27 model variants before publishing the best one, so the leaderboard rewarded choosing the right entry as well as building a good model\.
- 📑 [Do ImageNet Classifiers Generalize to ImageNet? \(Recht et al\.\)](https://arxiv.org/abs/1902.10811) — The twist: on a freshly collected test set every model lost 11–14 points of accuracy, yet the ranking hardly changed, which complicates the simple story that people overfit by reusing the test set\.
- 📑 [Are We Done with MMLU?](https://arxiv.org/abs/2406.04127) — About 6\.5% of the questions on a famous benchmark turn out to be wrong, and correcting them reorders the top models\.

### Lesson 23: Are machines a different phenomenon, or Goodhart at full throttle?
- ▶ [9 Examples of Specification Gaming \(Robert Miles\)](https://www.youtube.com/watch?v=nKJlF-olKmg) — Nine short real cases with one theme: an optimiser that finds the loophole is the normal outcome, not a rare failure\.
- 📄 [Specification Gaming: The Flip Side of AI Ingenuity \(DeepMind\)](https://deepmind.google/discover/blog/specification-gaming-the-flip-side-of-ai-ingenuity/) — Argues that AlphaGo's brilliant Move 37 and a robot that flips a block instead of stacking it come from the same creativity, and only the specification decides which one you get\.
- 📑 [Categorizing Variants of Goodhart's Law \(Manheim & Garrabrant\)](https://arxiv.org/abs/1803.04585) — The source of the four variants \(regressional, extremal, causal, adversarial\), short enough to use as a checklist when you sort the machine cases\.
- 📑 [The Surprising Creativity of Digital Evolution](https://arxiv.org/abs/1803.03453) — Researchers' own stories of evolved programs exploiting simulator bugs and their creators' assumptions, the best evidence that 'Goodhart at full throttle' needs no intent to cheat\.

### Lesson 24: Why can several metrics hold where one alone fails?
- ▶ [Goodhart's Law Explained \(KPI Examples\)](https://www.youtube.com/shorts/61jKEjPESoU) — Goes from the Hanoi rat bounty and Volkswagen's emissions cheat to the fix in under a minute: pair every KPI with a 'guard' KPI that catches the gaming\.
- 📄 [Beware What You Measure: The Principle of Pairing Indicators \(Holistics\)](https://www.holistics.io/blog/beware-what-you-measure-the-principle-of-pairing-indicators) — Andy Grove's simple rule that every metric needs a counter-metric measuring its side effect, with examples like inventory levels paired with stock-outs\.
- 📄 [Balanced Scorecard \(Wikipedia\)](https://en.wikipedia.org/wiki/Balanced_scorecard) — Shows how the 'several metrics at once' idea became a standard management framework, and how its four perspectives aim to make gaming any one of them costly\.

### Lesson 25: What if a number is used to learn rather than to reward?
- ▶ [Red Bead Experiment with Dr\. W\. Edwards Deming](https://www.youtube.com/watch?v=ckBfbvOXDvU) — Deming rewards and punishes 'willing workers' for red beads they can't control, so you watch a number used to judge people instead of to understand the system, and see how absurd that is\.
- 📑 [Monitoring Corruption: Evidence from a Field Experiment in Indonesia \(Olken\)](https://www.nber.org/papers/w11753) — In more than 600 villages, the chance of an audit was raised at random from about 4% to 100%, and stolen road money fell\. The audits cost less than they saved, which makes this real evidence that random audits work\.
- 📑 [Building less-flawed metrics: Understanding and creating better measurement and incentive systems \(Manheim\)](https://mpra.ub.uni-muenchen.de/118443) — A readable field guide to Goodhart's law that treats secrecy, randomisation and diversified measures as tools you can actually use, not as wishful thinking\.

### Lesson 26: Can seeing inside a model protect you from what it is quietly optimising?
- ▶ [Why AI Learns the Wrong Clues](https://www.youtube.com/shorts/3y3v81sQ8DM) — The famous husky-versus-wolf classifier was quietly detecting snow, and once you see it you understand what a proxy feature is\.
- ▶ [Please Stop Doing "Explainable" ML – Cynthia Rudin](https://www.youtube.com/watch?v=I0yrJz8uc5Q) — A leading researcher argues that explaining a black box after the fact can mislead you, and that in high-stakes decisions you should just build a model you can read\.
- 📑 [Stop Explaining Black Box Machine Learning Models for High Stakes Decisions and Use Interpretable Models Instead \(Rudin\)](https://arxiv.org/abs/1811.10154) — A sharp, opinionated paper that takes on the belief that accuracy requires opacity, with real cases such as recidivism scoring where hidden models caused harm\.
- 📄 [Racially-biased medical algorithm prioritizes white patients over black patients \(NOVA\)](https://www.pbs.org/wgbh/nova/article/racial-bias-medical-algorithm-black-patients) — A health algorithm used on millions of patients predicted spending as a stand-in for sickness, and that one proxy choice quietly sent extra care away from Black patients\.

### Lesson 27: When is the right answer to stop measuring?
- 📄 [Who Needs Judgment When You've Got Metrics? \(Jerry Z\. Muller\)](https://knowledge.wharton.upenn.edu/article/needs-judgment-youve-got-metrics/) — Muller adapted this from his own book, and it reads as his case against replacing judgment with numbers, with plenty of examples\.
- ▶ [EXPERT INTERVIEW: The Tyranny of Metrics with Professor Jerry Muller and Stacey Barr](https://www.youtube.com/watch?v=BsvYwpb7rHY) — A performance-measurement specialist questions metrics' best-known critic, which is the right setting for working out when measurement helps and when it is just cynicism\.
- ▶ [The Tyranny of Metrics by Jerry Z\. Muller: 8 Minute Summary](https://www.youtube.com/watch?v=6bKlGB7F-VA) — The whole book's argument, including the costs of measuring that nobody counts, in under ten minutes\.

### Lesson 28: Capstone: can you design a measurement system for a real organisation, and then break it?
- ▶ [How Wells Fargo Pushed Its Workers to Open Millions of Fake Accounts](https://www.youtube.com/watch?v=5VHPQaoVVX0) — A real company's single-metric sales system turned into millions of fake accounts, which makes it the ideal system to red-team before you design your own\.
- 📄 [Beware What You Measure: The Principle of Pairing Indicators](https://www.holistics.io/blog/beware-what-you-measure-the-principle-of-pairing-indicators) — Andy Grove's idea of pairing every metric with a counter-metric, as this post presents it, gives you a design pattern you can use straight away in your capstone portfolio\.
- 📑 [Categorizing Variants of Goodhart's Law \(Manheim & Garrabrant\)](https://arxiv.org/abs/1803.04585) — This paper names four distinct ways a target can break \(regressional, extremal, causal, adversarial\), and you can use them as a checklist when you attack your own design\.
- 📑 [On the Folly of Rewarding A, While Hoping for B \(Kerr, 1995 reprint\)](https://appstate.edu/~steelekm/classes/psy5150/Documents/Kerr1975-95.pdf) — A witty 1975 management classic, reprinted in 1995, full of organisations paying for one behaviour and then being surprised when they get it\.
