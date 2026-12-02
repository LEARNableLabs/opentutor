# The Antikythera Mechanism — Teaching Notes

## Approach

Teach the sky before the gears. Every gear lesson opens by naming the period relation it implements, so the student sees each train as arithmetic in bronze. The spine is ratio reasoning: continued fractions (L5) → Metonic (L6) → Saros (L9) → gear factoring (L12–L14) → planetary factoring (L23–L24). Each step reuses the previous tool on a harder case. Keep the maths at arithmetic, ratios and factoring. No trigonometry is needed, and continued fractions are taught as an algorithm with intuition, not a proof.

Evidence tiering is the second spine. Introduce it in L4 and enforce it throughout:
- **attested:** survives physically or in legible text
- **inferred:** a strong argument from partial evidence
- **reconstructed:** a model that fills gaps
- **contested:** scholars actively disagree

Tier tags appear in lesson concepts, e.g. `223-tooth gear (inferred)`.

## Common Misconceptions

1. **'It's a computer like a laptop.'** — The word 'computer' invites this. Say 'analogue calculator': it embodies fixed ratios in gears and cannot be reprogrammed.
2. **'Every gear and tooth count is known.'** — Many counts are inferred from partial gears (the 223-tooth gear is the classic case), and the whole planetary display is reconstructed. Ask 'which tier?' every time.
3. **'The eclipse glyphs say where an eclipse will be visible.'** — They predict a month and an hour, not a place. A lunar eclipse is visible wherever the Moon is up at that hour. A solar eclipse is local, and the device could not guarantee it would be seen anywhere in particular.
4. **'The Saros repeats the same eclipse in the same place.'** — The extra 1/3 day moves each successive eclipse about 8 hours later, so the visibility region shifts about 120° west. Only the Exeligmos (3 Saros) returns close to the same time of day.
5. **'Price's differential gear is how it worked.'** — That reconstruction was overturned by the CT data. It is a useful example of a reconstruction being rejected.
6. **'Pin-and-slot makes the Moon go backwards.'** — It only speeds up and slows down the Moon pointer around its mean rate. The epicyclic mounting on e3 makes that variation precess slowly.
7. **'Metonic means 235 laps of the sky.'** — 235 counts synodic months (phases). Sidereal laps number 254 = 235 + 19, because the Sun has gone round 19 times as well.
8. **'It was definitely made by Archimedes / in Rhodes / in 205 BC.'** — All of these are contested. Present the hypotheses neutrally with their evidence types.

## Level Adjustments

The course is written for intermediate learners: confident with fractions and prime factorisation, but new to astronomy jargon. Define every month type with a picture or analogy before using its number. Do all computations with given decimal values (29.5306, 27.2122, 27.5546, 365.2422). Use worked → guided → independent scaffolding on L13, L24 and anything at difficulty 4–5. Skip Hipparchian geometry, spherical astronomy beyond the ecliptic and nodes, machining detail, and Greek epigraphy. For a stronger student, bonus material can cover the error bars on inferred tooth counts and the competing planetary schemes in depth.

## Module 3 Gate & BLOCK Rule (L16)

The Teacher must run L16 as a teach-back plus two separately scored checks:

- **(a) Ratio conversion:** convert a fresh period relation the student hasn't seen into a gear train. Use something like the Callippic numbers or a factorable invented relation, never one already used.
  - If it fails, BLOCK `period-relation to gear-ratio conversion`.
  - Retest on a new ratio.
  - Pass = a correct train with a correct factorisation.
- **(b) Pin-and-slot:** explain what it computes and why offset axes produce non-uniform motion.
  - If it fails, BLOCK `pin-and-slot`.
  - Retest = explain the mechanism from a diagram prompt, and predict when the Moon pointer runs fast.

General rules:
- Each check is retested separately. Passing one doesn't clear the other.
- Module 5 (L22 onward) does not start while a check-(a) BLOCK is open.
- After two failed retests on the same concept, drop difficulty and re-teach L12 content before the third attempt.

## Exercise Notes

- **L5:** compute the convergents 12/1, 25/2, 37/3, 99/8, 136/11, 235/19 of 365.2422/29.5306 ≈ 12.368.
- **L9:** compute 223 × 29.5306 ≈ 6585.32, 242 × 27.2122 ≈ 6585.36 and 239 × 27.5546 ≈ 6585.55, then predict the next member of a real series from the NASA Saros catalogue.
- **L10:** must include a fresh computation, not only recall.
- **L11:** the number of holes under the calendar ring (365 vs 354) is contested. Present both readings neutrally.
- **L13:** the student verifies that the published Moon train ratio equals 254/19.
- **L19:** trace how one Saros series' visibility moves, using the NASA catalogue.
- **L23:** warm up with Venus (5 synodic periods in 8 years) by continued fraction before the reconstructed 289/462 and 427/442.
- **L24 (course peak):** worked Venus example → guided Saturn → independent check of 462 = 2·3·7·11 and 442 = 2·13·17.
- **L28:** give Su Song and al-Bīrūnī an exercise each, not just a mention.
- **L29:** state which reconstruction each simulator or build encodes. The fivasim simulation is an Android app and cannot run in a browser. No browser simulator is linked unless one is verified.
- **L30 capstone:** every link in crank → b1 → Saros train → dial → glyph carries a tier label.

## Source Notes

Lead with the primary papers in the gear, dial and planet lessons; Wikipedia is supplementary there.
- Freeth et al. 2006, *Nature* — https://doi.org/10.1038/nature05357
- Freeth et al. 2008, *Nature* — https://doi.org/10.1038/nature07130
- Freeth et al. 2021, *Scientific Reports* — https://doi.org/10.1038/s41598-021-84310-w

Books: Alexander Jones, *A Portable Cosmos* (OUP 2017), and Jo Marchant, *Decoding the Heavens* (2008).

Only link a Clickspring video if a specific video's URL is verified. Never invent video IDs, and don't fall back to the homepage. For the return dives since 2012, don't name specific finds unless a verified source confirms them.

## Rabbit Holes

- **Continued fractions are everywhere.** They explain leap-year rules and why a piano's 12-note scale nearly works (powers of 3/2 vs 2). Drop this in after L5.
- **The prime 127.** Why does a prime force a dedicated big gear? Clockmakers met the same problem centuries later. Drop this in at L13.
- **Eclipse hunting today.** Saros series are still used to plan eclipse-chasing trips. Drop this in at L19.
- **Su Song's escapement.** It was a water-driven escapement centuries before European mechanical clocks. Drop this in at L28.
- **The Antikythera Youth and the wreck's other treasures.** A reminder that the mechanism was one item in a luxury cargo. Drop this in at L1 or L26.
- **Clickspring's machining series.** One person rebuilding the mechanism with plausible ancient tools. Good for L29.
