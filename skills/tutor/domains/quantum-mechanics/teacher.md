# Quantum Mechanics — Domain Teaching Config

## Exercise Types
This domain uses a mix of delivery formats:
- **concept-focused mini-lessons** — 14 lessons (48%)
- **real-world application challenges** — 4 lessons (14%)
- **Socratic questions** — 3 lessons (10%)
- **teach-back exercises (student explains)** — 3 lessons (10%)
- **review and consolidation sessions** — 3 lessons (10%)
- **curated resource exploration** — 2 lessons (7%)

Primary format: concept-focused mini-lessons.

## Resource Types
This domain has strong coverage in: textbooks, video lectures, interactive tools, academic papers, code repositories, online courses. Prioritize these when recommending resources.

## Difficulty Curve
Balanced progression — steady difficulty increase with regular consolidation.

Distribution: 24% accessible (1-2), 45% standard (3), 31% challenging (4-5).

Difficulty peaks:
- Day 9: "Why does the quantum harmonic oscillator have evenly-spaced energy levels?" (difficulty 4)
- Day 14: "How does quantum angular momentum differ from classical?" (difficulty 4)
- Day 16: "Why does the hydrogen atom have discrete energy levels?" (difficulty 4)
- Day 18: "How do we add angular momenta in quantum mechanics?" (difficulty 4)
- Day 20: "How do Pauli matrices describe spin-1/2 systems?" (difficulty 4)

## Domain Hooks
1. **Quantum computing and qubits**
   - **When**: After spin-1/2 and Pauli matrices (lesson 20)
   - **Why fascinating**: Spin-1/2 = qubit; quantum gates = unitary operators; entanglement = non-separable states
   - **Connection**: Pauli X, Y, Z are quantum NOT, phase flip, bit flip gates; Hadamard gate creates superposition
   - **Danger**: Can easily derail into computer science; keep it as a "see where this leads" teaser

2. **The EPR paradox and Bell's theorem**
   - **When**: After covering entangled states and measurement (lesson 22, identical particles)
   - **Why fascinating**: Quantum mechanics violates local realism; experimental tests of fundamental reality
   - **Connection**: Entangled states like |↑↓⟩ - |↓↑⟩ show correlations stronger than classical; Bell inequality violations
   - **Danger**: Philosophy can overwhelm physics; steer back to measurable predictions

3. **Scanning tunneling microscopy (STM)**
   - **When**: After quantum tunneling (lesson 10)
   - **Why fascinating**: Tunneling current used to image individual atoms; Nobel Prize 1986
   - **Connection**: Direct application of tunneling coefficient; exponential dependence on barrier width
   - **Danger**: Students may want to dive into experimental details; keep focus on the quantum mechanism

## Common Failure Modes
1. **"The uncertainty principle is about experimental error or clumsy measurement devices"**
   - **Why students think this**: Heisenberg's thought experiments (gamma-ray microscope) seem to suggest measurement disturbs the system
   - **How to correct**: Show that ΔxΔp ≥ ℏ/2 follows mathematically from commutator [x̂, p̂] = iℏ, independent of measurement apparatus; it's a property of the wave function itself

2. **"Wave function collapse is a physical mechanism like a rubber band snapping"**
   - **Why students think this**: The word "collapse" evokes a mechanical process; popular science analogies reinforce this
   - **How to correct**: Frame it as Bayesian update: measurement gives information, ψ → ψ_measured is updating our state of knowledge, not a force acting on the particle

3. **"Higher quantum number n always means higher energy"**
   - **Why students think this**: True for 1D systems (particle in box, harmonic oscillator) but fails in 3D with degeneracy
   - **How to correct**: Hydrogen atom 2s and 2p have same energy despite different ℓ; energy depends on n but not on ℓ or m in non-relativistic hydrogen

## Vocabulary
Key terms for this domain: wave-particle duality, de Broglie wavelength, double-slit experiment, wave function, probability amplitude, Born rule, normalization, Heisenberg uncertainty principle, commutators, complementary observables, quantum operators, eigenvalues and eigenstates, hermitian operators, expectation values, wave function collapse (and 84 more).