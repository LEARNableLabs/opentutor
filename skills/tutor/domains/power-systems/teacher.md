# Power Systems and the Electrical Grid — Domain Teaching Config

## Exercise Types
This domain uses a mix of delivery formats:
- **concept-focused mini-lessons** — 9 lessons (33%)
- **real-world application challenges** — 6 lessons (22%)
- **Socratic questions** — 6 lessons (22%)
- **review and consolidation sessions** — 3 lessons (11%)
- **teach-back exercises (student explains)** — 3 lessons (11%)

Primary format: concept-focused mini-lessons.

## Resource Types
This domain has strong coverage in: textbooks, video lectures, interactive tools, academic papers, code repositories, online courses. Prioritize these when recommending resources.

## Difficulty Curve
Balanced progression — steady difficulty increase with regular consolidation.

Distribution: 30% accessible (1-2), 41% standard (3), 30% challenging (4-5).

Difficulty peaks:
- Day 9: "How do you measure power flow when voltage and current aren't in phase?" (difficulty 4)
- Day 10: "Build a power flow calculator for a simple grid" (difficulty 4)
- Day 11: "Why do long transmission lines behave differently from short ones?" (difficulty 4)
- Day 16: "Design a radial distribution system for a neighborhood" (difficulty 4)
- Day 19: "How do grid operators decide which power plant runs next?" (difficulty 4)

## Domain Hooks
- **The 2003 Northeast Blackout** — cascading failure case study. Drop in during lesson 15 (transmission limits) or lesson 22 (protection). Discuss N-1 contingency and why Ohio didn't trim trees.

- **HVDC vs. HVAC** — high-voltage DC transmission is making a comeback. When? Why? Mention during lesson 11 (long transmission lines). HVDC has no reactive power—tie to lesson 7.

- **Locational Marginal Pricing (LMP)** — electricity prices vary by location due to transmission constraints. Introduce during lesson 19 (economic dispatch). Students love the economics angle.

- **Frequency as a real-time market signal** — In some grids (ERCOT), frequency dips signal scarcity and trigger price spikes. Discuss during lesson 17 (frequency control).

- **The duck curve** — California's solar generation creates a steep evening ramp. Show the famous duck curve during lesson 20 (renewable variability). Ties to storage (lesson 18) and demand response (lesson 26).

- **Phasor Measurement Units (PMUs)** — GPS-synchronized sensors providing real-time grid visibility. Mention during lesson 26 (smart grid). Compare to traditional SCADA (slower, less granular).

## Common Failure Modes
1. **"Real power is the only power that matters"** — Students dismiss reactive power as "imaginary" or "wasted." Correction: Reactive power is essential for voltage support. Without it, the grid collapses. Use the water pressure analogy: Q is like maintaining pipe pressure even when no water (P) flows.

2. **"Power flows from high voltage to low voltage"** — Conflates voltage with potential energy in DC circuits. Correction: In AC systems, power flows based on **phase angle difference** between buses, not voltage magnitude. Show two buses at the same voltage can exchange real power if angles differ.

3. **"Generators produce power; loads consume it"** — Oversimplifies the grid as one-way. Correction: Modern grids have bidirectional flow (rooftop solar, EVs, storage). Introduce this early (lesson 1) to avoid mental model lock-in.

4. **"Faults immediately cause blackouts"** — Students assume every short circuit crashes the grid. Correction: Protection systems (relays, breakers) isolate faults in milliseconds. Most faults are cleared without cascading. Explain defense-in-depth.

## Vocabulary
Key terms for this domain: grid structure, synchronous interconnections, voltage levels, AC power, three-phase systems, transmission vs distribution, three-phase advantages, balanced loads, Y and delta connections, single-line diagrams, per-unit systems, base quantities, interconnections, frequency control, regional grids (and 58 more).