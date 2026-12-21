# History of cryptography — from Caesar to Enigma — Domain Teaching Config

## Exercise Types
This domain uses a mix of delivery formats:
- **concept-focused mini-lessons** — 8 lessons (32%)
- **real-world application challenges** — 5 lessons (20%)
- **Socratic questions** — 4 lessons (16%)
- **review and consolidation sessions** — 4 lessons (16%)
- **teach-back exercises (student explains)** — 3 lessons (12%)
- **curated resource exploration** — 1 lessons (4%)

Primary format: concept-focused mini-lessons.

## Resource Types
This domain has strong coverage in: textbooks, video lectures, interactive tools, code repositories, online courses. Prioritize these when recommending resources.

## Difficulty Curve
Gentle ramp — heavily front-loaded with accessible material before increasing complexity.

Distribution: 52% accessible (1-2), 28% standard (3), 20% challenging (4-5).

Difficulty peaks:
- Day 16: "Why did Babbage keep his Vigenère breakthrough secret?" (difficulty 4)
- Day 17: "Can you crack a Vigenère cipher using repeating patterns?" (difficulty 4)
- Day 21: "Why did Enigma's reflector make it stronger and weaker?" (difficulty 4)
- Day 22: "How did Polish mathematicians crack Enigma before WWII?" (difficulty 4)
- Day 23: "What were the Bletchley Park bombes really doing?" (difficulty 4)

## Domain Hooks
This field covers history of cryptography — from caesar to enigma, with applications across theory and practice.

## Common Failure Modes
1. **"The Caesar cipher was a good cipher in its time"**
   - **Why students think this:** It seems intuitive that any encryption is better than none.
   - **Why it's wrong:** Even in ancient times, literate adversaries could break it trivially (only 25 keys).
   - **How to correct:** Emphasize that Caesar relied on enemy illiteracy, not mathematical security. Introduce the concept of "security through obscurity" vs. real cryptographic strength.

2. **"Polyalphabetic ciphers defeated frequency analysis"**
   - **Why students think this:** This is how they're described in popular histories.
   - **Why it's wrong:** They obscure frequency analysis but don't eliminate it. With enough ciphertext, the keyword can be found (Kasiski/Babbage).
   - **How to correct:** Show that polyalphabetic ciphers raise the bar but don't eliminate statistical attacks. Demonstrate Kasiski test on a short Vigenère message.

3. **"Enigma was unbreakable because of astronomical key space"**
   - **Why students think this:** The numbers are impressive (158,962,555,217,826,360,000 settings).
   - **Why it's wrong:** Key space alone doesn't guarantee security. Design flaws (reflector involution, no letter encrypts to itself) and operational mistakes (repeated message keys) created vulnerabilities.
   - **How to correct:** Compare Enigma's key space to modern cryptography (AES-128 has ~10^38 keys), then show how design weaknesses matter more than raw numbers.

## Vocabulary
Key terms for this domain: caesar cipher, substitution, military cryptography, key space, brute force, cipher strength, monoalphabetic substitution, general substitution cipher, key complexity, frequency analysis, letter distribution, cryptanalysis, transposition ciphers, scytale, columnar transposition (and 60 more).