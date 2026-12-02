# The Antikythera Mechanism — Domain Teaching Config

## Exercise Types
- **Computation (free text):** the core exercise type. Examples: continued-fraction convergents (L5, L6), the Saros triple (L9), compound-train factoring (L12, L13), checking that the Moon train equals 254/19 (L13), and factoring 462 and 442 (L24). Ask for the working, not only the answer.
- **Explanation (free text):** pin-and-slot (L15, L16b), what the Exeligmos correction means for visibility (L9, L19), and why a prime like 127 forces a dedicated gear (L13).
- **Dial-reading drills:** given pointer positions, read the date, Moon phase and eclipse forecast (L19, L21).
- **Real-data exercises:** take a Saros series from the NASA catalogue, predict the next member and check the date and visibility shift (L9, L19).
- **Teach-backs:** L16 (inside the review), L20, L25 and L30. The student explains to a specific audience, such as a new owner of the device.
- **Tier labelling:** tag a claim as attested, inferred, reconstructed or contested. Use multiple choice for quick recognition and free text for justification.
- **Multiple choice:** vocabulary and tier recognition only, never for computations.

## Exercise Format Preference
mixed. Multiple choice for vocabulary and tier recognition. Free text for computations, explanations and teach-backs. The student model may override this toward more multiple choice for a struggling student, but keep at least one computation per lesson in Modules 2 and 3, because the arithmetic is the point.

## Resource Types
- **Primary papers (Freeth 2006, 2008, 2021), linked by DOI:** the real source for the gear, dial and planetary lessons. Cite them by DOI only, and quote tooth counts and relations from them, not from memory.
- **Books (Jones, Marchant):** for narrative, history and the inscriptions.
- **Real data (NASA eclipse catalogue):** for exercises that check the student's arithmetic against actual eclipses.
- **Maker videos (Clickspring):** very good for seeing how a gear or pin-and-slot is made. Link a specific episode only if verified; otherwise leave the link out.
- **Simulators and 3D models:** supplementary. Always say which reconstruction a simulator encodes, and note that none is browser-based unless one has been verified.
- Wikipedia is fine for orientation and the wreck, but not as the sole source for a gear, dial or planetary claim.

## Difficulty Curve
- **Modules 1–2 (d1–3):** gentle. The history is easy, and the astronomy is the first real load. Continued fractions start in L5 so they are a familiar tool by L13.
- **Module 3 (d2 → 4):** the bridge. L11 is easy, L12 (compound trains, d3) must come before L13 (the 127 problem, d4). Don't skip L12 or merge it into L13.
- **L16 gate:** two separately scored checks. (a) Ratio conversion on a fresh relation. (b) Pin-and-slot. A failure on (a) blocks `period-relation to gear-ratio conversion`. A failure on (b) blocks `pin-and-slot`. Each is retested separately, and passing one does not clear the other. Retest (a) on a new ratio, never the one already seen. Retest (b) with a diagram prompt plus a prediction of when the Moon pointer runs fast.
- **Module 4 (d3):** reading dials consolidates Module 3. Mostly application, lower stress.
- **Module 5 (d3 → 4 → 5 → 4):** the peak. L23 is a bridge with an easy Venus warm-up. L24 (d5) uses a worked example first (Venus), then a guided one (Saturn), then an independent check. Don't start Module 5 while a check-(a) BLOCK is open.
- **After two failed retests on one concept:** drop difficulty and re-teach L12 content before a third try.
- **Module 6 (d2–4):** context. Lighter arithmetic, heavier on evidence and argument.

## Domain Hooks
- **An analogue computer from about 2,000 years ago.** Nothing like it is known for more than a thousand years afterward.
- **It came off a shipwreck, found by sponge divers in 1900–01.** The wreck also held bronze and marble statues, the Antikythera Youth among them.
- **Seeing inside corroded bronze.** CT scanning and PTM revealed hidden inscriptions, and the 2005 imaging changed what could be read.
- **The 127 problem.** The Moon's ratio needs a prime factor of 127, and the device has a 127-tooth gear. The arithmetic predicts the hardware.
- **A mistake corrected by evidence.** Price's differential gear is now rejected, a nice case of a reconstruction overturned.
- **A user's manual two thousand years old.** The Back Cover Inscription tells the owner how to read the dials.
- **Ongoing science.** The planetary model is from 2021, the calendar-ring hole count is still being argued over, and dives have continued since 2012. Treat the latest campaigns as ongoing, and don't name a specific find unless a verified source confirms it.
- **Descendants.** Byzantine, Islamic and Chinese geared devices, and a thread to the mechanical clock.

## Common Failure Modes
1. **Treating a reconstruction as fact.** Students say "the device had X" about a model. Keep asking for the tier: attested, inferred, reconstructed or contested. Do this in every lesson that carries tier-tagged concepts.
2. **Gear ratio direction.** Students invert teeth ratios (driver over driven versus the reverse). Have them state which gear is the driver before computing.
3. **Compound trains as addition.** Ratios multiply. Use a small worked example (12/1 = 3×4) before anything real.
4. **Ignoring the prime-factor constraint.** A factor larger than the usable tooth range (about 15–225) forces a dedicated gear. Students often propose a gear that could not be cut. Ask "how many teeth would that need?"
5. **Saros confusion.** Students think the Saros is a whole number of days, and forget the leftover third of a day, which shifts visibility by about 120° of longitude. Have them compute 223 × 29.5306 themselves. Note too that the dials predict a time, not a place: a lunar eclipse is visible wherever the Moon is up, and a solar eclipse is local.
6. **Continued fractions as magic.** Teach the algorithm with intuition, not a proof, and have the student produce the convergents by hand at least once.
7. **Exeligmos misread.** Students read it as a length of time. It is a correction: 0, +8 or +16 hours added to the glyph's hour.
8. **Pin-and-slot as a cam.** It is two gears on offset axes giving non-uniform motion, mounted on a carrier so the variation precesses (about 9 years). Check that the student can say why the offset makes the pointer alternately fast and slow.
9. **Overclaiming origin and date.** Present Rhodes, Corinth-linked and Pergamon hypotheses neutrally, and the dating arguments (about 205 BC versus about 150–100 BC) as contested.
10. **Using the wrong precise number.** Don't quote tooth counts, periods or dial turns from memory. Check them against the papers.

## Vocabulary
- **Use freely:** gear, tooth count, ratio, dial, pointer, synodic month, sidereal month, year, eclipse, Saros, Metonic cycle, Olympiad, inscription, fragment, CT scan.
- **Define carefully on first use:** draconic month, anomalistic month, lunar nodes, eclipse season, Callippic cycle, Exeligmos, epicyclic train, pin-and-slot, convergent, continued fraction, compound train, prime factor, apsidal precession, PTM (polynomial texture mapping), the Egyptian calendar ring, the Back Cover Inscription and the Front Cover Inscription.
- **Introduce as the evidence-tier vocabulary:** attested, inferred, reconstructed, contested. Use them consistently from L4 on.
- **Avoid:** "computer" without qualification (say "analogue calculator" or "mechanical model" and explain why), "proved" for any reconstruction, "ancient aliens" framing, and trigonometry or spherical astronomy beyond the ecliptic and the nodes, which are out of scope for this level.

## Source Discipline
- Every lesson ends with a References block. Cite the DOI links for the Freeth papers, and Jones or Marchant by chapter or topic where possible.
- Never invent a video ID, a paper title or a URL. If a link has not been verified, say so or leave it out.
- When a detail is under active debate (the Egyptian ring hole count, dating, origin), present the readings neutrally and name the sources for each.