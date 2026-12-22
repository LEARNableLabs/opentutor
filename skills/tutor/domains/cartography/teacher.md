# Cartography — the art and science of maps — Domain Teaching Config

## Exercise Types
This domain uses a mix of delivery formats:
- **concept-focused mini-lessons** — 9 lessons (33%)
- **Socratic questions** — 5 lessons (19%)
- **real-world application challenges** — 4 lessons (15%)
- **curated resource exploration** — 3 lessons (11%)
- **teach-back exercises (student explains)** — 3 lessons (11%)
- **review and consolidation sessions** — 3 lessons (11%)

Primary format: concept-focused mini-lessons.

## Resource Types
This domain has strong coverage in: textbooks, video lectures, interactive tools, code repositories, online courses. Prioritize these when recommending resources.

## Difficulty Curve
Balanced progression — steady difficulty increase with regular consolidation.

Distribution: 48% accessible (1-2), 41% standard (3), 11% challenging (4-5).

Difficulty peaks:
- Day 8: "How do Tissot's ellipses reveal a map's secrets?" (difficulty 4)
- Day 20: "Why do election maps lie about landslides?" (difficulty 4)
- Day 22: "How can you visualize multivariate data on one map?" (difficulty 4)

## Domain Hooks
These are fascinating tangents to deploy when students are ready:

1. **Peters Projection Controversy (Lesson 9-10)** — The 1970s-80s debate about Eurocentric maps. Peters promoted his equal-area projection as "fairer" but got roasted by cartographers for bad design. Introduces politics of projection choice.

2. **The Mercator Origin Story (Lesson 6-7)** — Gerardus Mercator designed this in 1569 for *maritime navigation* (loxodromes/rhumb lines appear straight). It became a classroom standard by accident, not imperialism. Shows how contexts shift.

3. **The Dymaxion Map (Lesson 24)** — Buckminster Fuller's icosahedral projection with no "up." Unfolds into multiple configurations. Shows there's no natural orientation for Earth.

4. **ColorBrewer's Perceptual Science (Lesson 14-15)** — Cynthia Brewer's research on how humans perceive color gradients. Sequential schemes must be perceptually uniform (equal perceived steps). Connects cartography to vision science.

5. **How Gerrymandering Exploits the Modifiable Areal Unit Problem (Lesson 20)** — Political districts are arbitrary boundaries; redrawing them changes the data patterns you see. Cartography meets political manipulation.

## Common Failure Modes
1. **"The Mercator projection is wrong"**
   - **Why students think this:** Popular science articles and social media posts frame Mercator as a villain
   - **Correction:** Mercator is *conformal* (preserves angles), which makes it perfect for navigation. It's not wrong, it's *misused* when people use it for area comparisons. Teach projection properties, not projection morality

2. **"Google Maps uses Mercator"**
   - **Why students think this:** It looks like Mercator
   - **Correction:** Google Maps uses *Web Mercator* (EPSG:3857), a modified version that treats Earth as a sphere instead of ellipsoid. Explain why: it makes tile math simpler for web rendering

3. **"Bigger/brighter/redder means more important"**
   - **Why students think this:** Perceptual intuition
   - **Correction:** Visual salience (what stands out) is separate from data magnitude. Color, size, and saturation can encode data *or* hierarchy—students must consciously choose which

4. **"You can just pick pretty colors"**
   - **Why students think this:** Design seems subjective
   - **Correction:** Color schemes must match data type (sequential for ordered data, diverging for data with a meaningful midpoint, qualitative for categories). Introduce ColorBrewer and the Brewer taxonomy

## Vocabulary
Key terms for this domain: map as representation, abstraction, generalization, cartographic license, coordinate systems, datums, ellipsoids, WGS84, scale, representative fraction, scale bar, large-scale vs small-scale, cartographic generalization, selection, simplification (and 88 more).