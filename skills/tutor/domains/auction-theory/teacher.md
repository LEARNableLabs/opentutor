# Auction Theory and Mechanism Design — Domain Teaching Config

## Exercise Types
This domain uses a mix of delivery formats:
- **concept-focused mini-lessons** — 9 lessons (33%)
- **real-world application challenges** — 5 lessons (19%)
- **Socratic questions** — 4 lessons (15%)
- **review and consolidation sessions** — 4 lessons (15%)
- **teach-back exercises (student explains)** — 3 lessons (11%)
- **curated resource exploration** — 2 lessons (7%)

Primary format: concept-focused mini-lessons.

## Resource Types
This domain has strong coverage in: textbooks, video lectures, interactive tools, academic papers, code repositories, online courses. Prioritize these when recommending resources.

## Difficulty Curve
Balanced progression — steady difficulty increase with regular consolidation.

Distribution: 41% accessible (1-2), 33% standard (3), 26% challenging (4-5).

Difficulty peaks:
- Day 10: "What does the revelation principle really tell us?" (difficulty 4)
- Day 11: "How does Myerson's Lemma characterize all truthful mechanisms?" (difficulty 5)
- Day 16: "What are virtual valuations and why do they matter?" (difficulty 5)
- Day 17: "How do Bayesian and dominant-strategy IC differ?" (difficulty 4)
- Day 20: "How do you allocate multiple different items efficiently?" (difficulty 4)

## Domain Hooks
These are fascinating tangents to mention briefly but not dive into at intermediate level:

1. **Roberts' theorem** (Lesson 10) — Only VCG-like mechanisms are DSIC in multi-parameter settings. Mind-blowing impossibility result, but proof is very technical.

2. **Algorithmic mechanism design without money** (Lesson 25) — Matching markets, school choice, kidney exchange. Rich applied area but requires different tools.

3. **Approximate mechanism design** (Lesson 21) — When exact optimization is hard, design approximately optimal mechanisms. Active research area.

4. **Dynamic mechanism design** (Lesson 26) — Multi-period settings where preferences evolve. Technically demanding.

5. **Interdependent values** (Lesson 4) — When your value depends on others' private information (common value auctions). Different equilibrium concepts needed.

6. **Budget constraints** (Lesson 16) — Bidders with limited budgets break standard mechanism design. Rich but complex.

7. **Collusion and shill bidding** (Lesson 24) — Strategic manipulation beyond individual misreporting. Game-theoretic and empirical challenges.

## Common Failure Modes
1. **"Incentive compatibility means the mechanism is optimal or fair"**
   - Why: Students conflate strategic simplicity with normative goals
   - Correction: IC only addresses strategic behavior. A mechanism can be IC but inefficient, unfair, or revenue-poor. IC is a constraint, not an objective.

2. **"The Vickrey auction is the 'best' auction"**
   - Why: Heavy emphasis on DSIC property and theoretical elegance
   - Correction: Vickrey has many advantages but also weaknesses (vulnerability to collusion, requires trust in auctioneer, rare in practice). Different objectives favor different designs.

3. **"Revenue equivalence means all auctions are the same"**
   - Why: Misunderstanding the theorem's scope and assumptions
   - Correction: Revenue equivalence only holds under specific conditions (SIPV, risk neutrality, symmetric equilibrium). Relax any assumption and revenues diverge.

4. **"DSIC is always achievable"**
   - Why: Vickrey and VCG examples suggest it's universal
   - Correction: In multi-parameter settings, DSIC is highly restrictive. Many important problems (budget-constrained bidders, non-quasilinear preferences) make DSIC impossible or impractical.

## Vocabulary
Key terms for this domain: auction formats, English auction, Dutch auction, sealed-bid, Vickrey auction, second-price sealed-bid, truthful bidding, dominant strategy, revenue equivalence, symmetric equilibrium, expected revenue, bid shading, Bayesian Nash equilibrium, risk aversion, auction design (and 65 more).