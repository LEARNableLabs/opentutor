# Mathematics of Juggling — Domain Teaching Config

## Exercise Types
This domain uses a mix of delivery formats:
- **concept-focused mini-lessons** — 7 lessons (28%)
- **Socratic questions** — 5 lessons (20%)
- **teach-back exercises (student explains)** — 4 lessons (16%)
- **review and consolidation sessions** — 4 lessons (16%)
- **real-world application challenges** — 3 lessons (12%)
- **curated resource exploration** — 2 lessons (8%)

Primary format: concept-focused mini-lessons.

## Resource Types
This domain has strong coverage in: textbooks, video lectures, interactive tools, academic papers, code repositories, online courses. Prioritize these when recommending resources.

## Difficulty Curve
Balanced progression — steady difficulty increase with regular consolidation.

Distribution: 36% accessible (1-2), 44% standard (3), 20% challenging (4-5).

Difficulty peaks:
- Day 8: "Why do we need the permutation test?" (difficulty 4)
- Day 9: "Can you prove that 441 is valid but 442 is not?" (difficulty 4)
- Day 14: "Why are state diagrams Cayley graphs?" (difficulty 4)
- Day 19: "What happens when you throw multiple balls from one hand?" (difficulty 4)
- Day 20: "How do passing patterns extend to multiple jugglers?" (difficulty 4)

## Domain Hooks
- **Pattern 441 and mathematical discovery** — Drop in Lesson 4 or 8. Emphasize that math predicted a jugglable pattern before any human tried it. This flips the usual "observe then model" paradigm: here, formalism led practice.

- **Ron Graham's contributions** — Drop in Lesson 10 or 20. Graham (famous for Graham's number) was a world-class juggler and mathematician who co-developed juggling theory with Claude Shannon. Shows math/play intersection in unexpected biographical context.

- **Juggling robots** — Drop in Lesson 22. MIT, CMU, and others have built juggling robots using state-space control and feedback. Links abstract theory to cutting-edge robotics research.

- **Change ringing and bell patterns** — Drop in Lesson 13 (Cayley graphs). English change ringing (church bell patterns) uses group theory and permutation constraints nearly identical to juggling state diagrams. A beautiful cross-domain connection.

- **Siteswap world records** — Drop in Lesson 9 or 15. The "most complex 3-ball pattern" or "highest ball-count pattern ever juggled" provides real-world stakes for enumeration and physical limits.

## Common Failure Modes
1. **"You need to know how to juggle to understand the math"**
   - **Why students believe this**: The topic name suggests physical skill is required.
   - **How to correct**: Emphasize early (Lesson 1) that siteswap is a formal system independent of physical ability. Mathematicians discovered pattern 441 before any juggler tried it. The math stands alone; juggling is optional enrichment.

2. **"Higher siteswap numbers mean more difficult patterns"**
   - **Why students believe this**: They conflate throw height with pattern complexity.
   - **How to correct**: Show that 97531 and 55555 both use 5 balls (average = 5) but 55555 is trivial (fountain) while 97531 has extreme variance. Difficulty comes from throw variance, transition complexity, and hand speed demands, not digit magnitude.

3. **"Any sequence of integers is a valid siteswap"**
   - **Why students believe this**: Before learning the permutation test, notation seems unconstrained.
   - **How to correct**: Use 442 as a counterexample early (Lesson 6-7). Show that (0+4) mod 3 = 1, (1+4) mod 3 = 2, (2+2) mod 3 = 1 — collision! Only sequences passing the permutation test avoid conflicts.

## Vocabulary
Key terms for this domain: siteswap notation, throw heights, temporal encoding, beat counting, basic patterns, repetition, average theorem, ball counting, pattern classification, pattern design, constraints, experimentation, ladder diagrams, visualization, graphical notation (and 51 more).