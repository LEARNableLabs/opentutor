# Representation theory — Domain Teaching Config

## Exercise Types
This domain uses a mix of delivery formats:
- **concept-focused mini-lessons** — 14 lessons (45%)
- **real-world application challenges** — 5 lessons (16%)
- **review and consolidation sessions** — 4 lessons (13%)
- **teach-back exercises (student explains)** — 4 lessons (13%)
- **Socratic questions** — 2 lessons (6%)
- **curated resource exploration** — 2 lessons (6%)

Primary format: concept-focused mini-lessons.

## Resource Types
This domain has strong coverage in: textbooks, video lectures, interactive tools, academic papers, code repositories, online courses. Prioritize these when recommending resources.

## Difficulty Curve
Steep curve — significant challenge in the second half. Consolidation points are critical.

Distribution: 26% accessible (1-2), 26% standard (3), 48% challenging (4-5).

Difficulty peaks:
- Day 7: "Why do finite group representations always decompose nicely?" (difficulty 4)
- Day 8: "How do characters of different representations interact?" (difficulty 4)
- Day 9: "Can you construct the character table for the dihedral group D₄?" (difficulty 4)
- Day 10: "How do we lift a representation from a subgroup to the whole group?" (difficulty 5)
- Day 11: "What makes the representation theory of the symmetric group special?" (difficulty 4)

## Domain Hooks
- **Representation theory and quantum mechanics** — Angular momentum, spin, Wigner-Eckart theorem, Clebsch-Gordan coefficients. Drop in Lesson 19 (physics applications) or when discussing SU(2)/SO(3).

- **Symmetric functions and Young tableaux** — Connection to generating functions, Schur polynomials, plethysm, Littlewood-Richardson rule. Natural extension of Lesson 10 (symmetric group) for combinatorially-inclined students.

- **Moonshine and sporadic groups** — Monstrous moonshine connects sporadic finite simple groups to modular forms and conformal field theory. Mention as wild frontier when discussing finite group representations.

- **Geometric representation theory** — Flag varieties, D-modules, perverse sheaves, Springer resolution, Kazhdan-Lusztig polynomials. For geometrically-minded students, introduce after Lesson 28.

- **Quiver representations** — Path algebras, Gabriel's theorem, Kac's theorem, cluster algebras. Alternative perspective on representation theory; good for students interested in combinatorial/categorical approaches.

## Common Failure Modes
1. **"Characters are just traces"** — Students reduce characters to computational tools without understanding that they're class functions encoding the entire representation (for finite groups over ℂ). Correct by emphasizing: characters determine representations up to isomorphism; orthogonality relations provide a complete invariant. Show non-isomorphic representations with different characters.

2. **"Irreducible means simple/atomic"** — Students conflate irreducible (no invariant subspaces) with indecomposable (not a direct sum). Correct by showing: over ℂ, irreducible = indecomposable (Maschke), but over other fields or for infinite groups, indecomposable representations can be non-irreducible. Example: 2x2 upper triangular matrices over ℝ.

3. **"The Lie algebra determines the Lie group"** — Students think exp: 𝔤 → G is a bijection or that 𝔤 ≅ 𝔥 implies G ≅ H. Correct by examples: SU(2) and SO(3) both have Lie algebra 𝔰𝔬(3), but SO(3) ≅ SU(2)/{±I}. Exp is not surjective for all groups (e.g., GL(n,ℂ) has matrices not in any one-parameter subgroup).

## Vocabulary
Key terms for this domain: group representations, homomorphisms, linear actions, permutation representations, matrix realizations, concrete examples, irreducible representations, subrepresentations, direct sums, tensor products, dual representations, hom spaces, characters, trace invariance, class functions (and 75 more).