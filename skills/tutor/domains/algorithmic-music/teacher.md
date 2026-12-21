# Algorithmic and Generative Music — Domain Teaching Config

## Exercise Types
This domain uses a mix of delivery formats:
- **concept-focused mini-lessons** — 8 lessons (32%)
- **Socratic questions** — 5 lessons (20%)
- **real-world application challenges** — 4 lessons (16%)
- **review and consolidation sessions** — 4 lessons (16%)
- **teach-back exercises (student explains)** — 3 lessons (12%)
- **curated resource exploration** — 1 lessons (4%)

Primary format: concept-focused mini-lessons.

## Resource Types
This domain has strong coverage in: textbooks, video lectures, interactive tools, academic papers, code repositories, online courses. Prioritize these when recommending resources.

## Difficulty Curve
Balanced progression — steady difficulty increase with regular consolidation.

Distribution: 44% accessible (1-2), 40% standard (3), 16% challenging (4-5).

Difficulty peaks:
- Day 9: "Why do genetic algorithms 'evolve' better melodies?" (difficulty 4)
- Day 17: "Why does SuperCollider separate Server and Language?" (difficulty 4)
- Day 20: "How do formal grammars generate musical structure?" (difficulty 4)
- Day 22: "Can you design a constraint system for melody generation?" (difficulty 4)

## Domain Hooks
- **Information theory and music** — Claude Shannon's work on entropy; how much information does a melody contain? Connection to compression, surprise, aesthetics. Drop in during lesson 9 (genetic algorithms) when discussing fitness.

- **Fractals in music** — self-similarity at different time scales. L-systems are one approach, but also: fractal melodies (rescaling), 1/f noise (pink noise), power-law distributions. Drop in during lesson 7 (L-systems).

- **Sonification of data** — using algorithmic mapping to turn data into sound. Not "music" per se, but related techniques. Examples: climate data, network traffic, stock markets. Drop in during lesson 11 (probability distributions).

- **Microtonal and xenharmonic music** — algorithmic systems don't assume 12-tone equal temperament. Explore just intonation, Bohlen-Pierce scale, arbitrary tunings. Drop in during lesson 5 (Markov chains) — what happens when you train on non-Western scales?

- **Algorithmic improvisation** — systems that listen and respond (not just generate). Machine musicianship, interactive systems, human-computer duets. Drop in during lesson 14 (live coding intro).

## Common Failure Modes
1. **"Algorithmic music is just random notes"**
   - **Why students think this**: Early experiments often sound chaotic; they haven't yet learned to balance randomness with structure.
   - **How to correct it**: Show contrasting examples — pure randomness vs. constrained randomness (e.g., random notes within a scale, or Markov chains with musical training data). Emphasize that algorithms encode aesthetic choices.

2. **"I need advanced math to do this"**
   - **Why students think this**: Words like "Markov," "stochastic," and "probability distribution" sound intimidating.
   - **How to correct it**: Start with intuitive explanations (Markov = "what's likely to come next?"), then introduce notation only as needed. Many powerful techniques use high school math. Code examples demystify formalism.

3. **"Live coding is performing pre-written code"**
   - **Why students think this**: They've seen demos where performers type very fast, assume it's scripted.
   - **How to correct it**: Show videos with mistakes, dead ends, improvisation. Emphasize that live coding is real-time composition. Have them try it — the struggle of coding under time pressure makes the point.

## Vocabulary
Key terms for this domain: algorithmic composition, determinism vs randomness, generative systems, stochastic music, historical context, musical formalism, structure vs chaos, musical constraints, aesthetic decisions, pattern recognition, repetition, variation, Markov chains, state transitions, probability matrices (and 58 more).