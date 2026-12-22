# Acoustics and Psychoacoustics — Domain Teaching Config

## Exercise Types
This domain uses a mix of delivery formats:
- **concept-focused mini-lessons** — 8 lessons (29%)
- **Socratic questions** — 6 lessons (21%)
- **real-world application challenges** — 5 lessons (18%)
- **review and consolidation sessions** — 4 lessons (14%)
- **curated resource exploration** — 3 lessons (11%)
- **teach-back exercises (student explains)** — 2 lessons (7%)

Primary format: concept-focused mini-lessons.

## Resource Types
This domain has strong coverage in: textbooks, video lectures, interactive tools, academic papers, code repositories, online courses. Prioritize these when recommending resources.

## Difficulty Curve
Balanced progression — steady difficulty increase with regular consolidation.

Distribution: 43% accessible (1-2), 39% standard (3), 18% challenging (4-5).

Difficulty peaks:
- Day 10: "How does the cochlea perform a Fourier transform mechanically?" (difficulty 4)
- Day 20: "Why can't you hear conversations at loud concerts?" (difficulty 4)
- Day 23: "Why is it hard to tell if a sound is in front or behind you?" (difficulty 4)
- Day 26: "How does temporal masking let MP3s sound good at low bitrates?" (difficulty 4)
- Day 27: "How can you design an audio effect that exploits psychoacoustic principles?" (difficulty 4)

## Domain Hooks
- **Nonlinear dynamics in the cochlea** — The cochlea exhibits compression, distortion products, and even chaotic oscillations. Otoacoustic emissions are sounds *produced by the ear itself*. Drop this in when discussing active hearing mechanisms (lesson 8-9).

- **Virtual pitch and music theory** — The missing fundamental explains why bass-light laptop speakers can still convey bass notes (you hear the implied fundamental from harmonics). Connect to lesson 13-16 on pitch perception.

- **Cocktail party problem** — How do we separate one voice from many? This is unsolved in computational auditory scene analysis but connects to masking (lesson 19) and spatial hearing (lessons 21-23).

- **Auditory illusions** — Shepard tones (infinitely ascending pitch), tritone paradox, McGurk effect (vision influences auditory perception). These are engaging "party tricks" that reveal processing principles. Sprinkle throughout for engagement.

- **Binaural beats and auditory driving** — Presenting slightly different frequencies to each ear creates a perceived beat at the difference frequency, generated *in the brain*, not in the air. Connects to neural encoding (lesson 10) and binaural hearing (lesson 21).

## Common Failure Modes
1. **"Pitch and frequency are the same thing"** — Students conflate the physical stimulus (frequency) with the perceptual response (pitch). The missing fundamental illusion is the best corrective: hearing a pitch at 200 Hz when only 400, 600, 800 Hz are present proves pitch is a constructed perception, not a direct readout of frequency. Emphasize that frequency is measurable with a microphone; pitch is what the brain computes.

2. **"Doubling the intensity doubles the loudness"** — Linear intuitions about perception are pervasive. Demonstrate that a 10 dB increase (10× intensity) is perceived as roughly a doubling in loudness, not a 10× increase. Use the example of adding one more violin to a string section: you need to double the number of instruments (double the power) to get a 3 dB increase, which is barely noticeable.

3. **"The cochlea is a passive microphone"** — Students initially imagine the ear as a simple transducer. Correct this by emphasizing the cochlea's active amplification (outer hair cells), nonlinear compression, and its role as a mechanical spectrum analyzer. The basilar membrane is not a sensor; it's a frequency decomposer.

## Vocabulary
Key terms for this domain: sound waves, longitudinal waves, compression and rarefaction, harmonics, overtones, Fourier analysis, spectral content, decibels, sound pressure level, logarithmic scales, reference pressure, interference, constructive interference, destructive interference, standing waves (and 79 more).