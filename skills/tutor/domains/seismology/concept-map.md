# Seismology — Concept Map

Concept numbers match lesson numbers. Reviews (L7, L16, L21, L29, L36, L43, L50) and capstones (L52–57) consolidate and introduce no new concepts. Teach-backs (L10, L27, L33, L47) consolidate the lessons before them.

## Core Concepts (in learning order)

### Module 1: Elastic Waves and Seismograms
1. **Instrument response** — a seismometer is a damped oscillator; recorded counts must be deconvolved to get ground motion.
2. **Stress, strain and Hooke's law** — tensors and elastic moduli (λ, μ, K) for an isotropic solid.
3. **Elastic wave equation; P and S waves** — Helmholtz decomposition gives α = √((λ+2μ)/ρ) and β = √(μ/ρ). Depends on: 2
4. **Surface waves and dispersion** — Rayleigh and Love waves; speed depends on period, stated as phase or group velocity. Long periods arriving first is a common example, not a rule. Depends on: 3
5. **Geometric spreading versus attenuation (Q)** — amplitude falls from wavefront geometry (idealized 1/r spherical, 1/√r cylindrical) and from intrinsic loss, whose forward factor is e^(−πft/Q); the correction multiplies by the reciprocal. Depends on: 3, 4
6. **Data handling** — remove an instrument response from a three-component record and pick P and S. Depends on: 1, 3

### Module 2: Seeing Inside the Earth
8. **Ray geometry and forward travel times** — spherical Snell's law makes p = r sin i / v constant; the ray turns locally where r/v = p; the simple inversion also assumes r/v increases with r over the sampled interval; Δ(p) and T(p) by quadrature; a steep velocity increase gives a triplication. Depends on: 3
9. **Herglotz–Wiechert inversion** — p(Δ) = dT/dΔ inverts to v(r) under the monotonicity condition; triplicated data need every branch, followed in order of decreasing p. Depends on: 8. (Consolidated in teach-back 10.)
11. **Core shadow zones, inner core and PREM** — liquid outer core from S absence and P shadow; Lehmann's 1936 inference of an inner core. Depends on: 3, 9
12. **Normal modes and inner-core solidity** — free oscillations constrain density and rigidity at depth. Depends on: 3, 4, 11
13. **Tomography and resolution** — travel-time residuals as a linear inverse problem; checkerboard tests. Depends on: 8
14. **Receiver functions** — P-to-S conversions image the Moho and the 410/660 km discontinuities. Depends on: 3, 8
15. **Anisotropy and shear-wave splitting** — direction-dependent speed reveals fabric and flow. Depends on: 3, 13

### Module 3: Locating and Detecting Earthquakes
17. **S–P times and Geiger's method** — linearized hypocenter inversion. Depends on: 3, 8
18. **Location uncertainty** — grid search, χ² misfit surface and an approximate joint confidence region; a probability cloud needs a prior and a normalized posterior. Depends on: 17, 13
19. **Detection and picking** — STA/LTA and machine-learning pickers; catalog completeness. Depends on: 6
20. **Earthquake early warning** — exploiting the speed gap between P and S waves. Depends on: 3, 17, 19

### Module 4: The Earthquake Source
22. **Faults and focal mechanisms** — strike, dip, rake and first-motion polarities. Depends on: 3, 17
23. **Double couples and moment tensors** — the equivalent force system; P, T and B axes. Depends on: 2, 22
24. **Seismic moment and Mw** — M0 = μAD; Mw is defined from M0 alone. Depends on: 2, 23
25. **ML, mb, Ms and intensity** — ML from Wood–Anderson amplitudes with a regional distance correction, mb from about 1 s P waves, Ms from about 20 s Rayleigh waves; each has its own band and calibration. Intensity is observed effects. Depends on: 5, 24
26. **Source spectra, corner frequency and stress drop** — the Brune ω⁻² model, applied to a spectrum with path effects removed, links fc to rupture size and Δσ; at constant Δσ, fc ∝ M0^(−1/3) and the fixed-band amplitude above fc ∝ M0^(1/3). Depends on: 5, 24
27. **Magnitude saturation** (teach-back) — above fc a fixed-band amplitude grows only as about M0^(1/3) at constant stress drop, so the magnitude loses sensitivity (about half the slope of Mw). fc passes the short-period mb and ML bands at smaller sizes than the 20 s Ms band. Observed plateaus are empirical. Mw uses the low-frequency plateau (M0). Depends on: 25, 26
28. **Finite faults and directivity** — slip distributions and Tohoku 2011. Depends on: 23, 24

### Module 5: Fault Mechanics and Earthquake Physics
30. **Elastic rebound and plate motions** — loading rates set the seismic cycle. Depends on: 2, 24
31. **Static and dynamic friction** — weakening enables instability. Depends on: 30
32. **Rate-and-state friction and spring-slider stability** — a, b, θ and Dc; steady-state μss = μ0 + (a−b) ln(V/V0); instability needs a−b < 0 and k < kc = σn(b−a)/Dc. Depends on: 31
33. **Stability test** (teach-back) — two velocity-weakening sliders on either side of kc: stick-slip versus stable sliding; velocity strengthening is stable for any k. Depends on: 32
34. **Slow slip and tremor** — in the spring-slider model, a spectrum of slip speeds up to slow slip appears near k ≈ kc (near-neutral a−b and low effective normal stress are two routes there); slow slip is geodetic, tremor is seismic. Depends on: 33
35. **Coulomb stress transfer** — ΔCFS = Δτ + μ'Δσn; triggering and stress shadows. Depends on: 2, 22, 31

### Module 6: Earthquake Statistics and Forecasting
37. **Gutenberg–Richter and b-value** — power-law size distribution; maximum-likelihood fit on a real catalog with a justified Mc. Depends on: 24, 25, 19
38. **Omori–Utsu decay** — aftershock rate ∝ (t+c)^−p, fitted to real time bins. Depends on: 37
39. **Prediction versus forecasting** — testability, base rates, Parkfield. Depends on: 37, 38
40. **ETAS** — self-exciting point process combining G–R and Omori; operational forecasting. A shared G–R distribution for background and triggered events, and magnitude-dependent productivity, are model assumptions. Depends on: 37, 38
41. **Scoring a published claim** — audit an alarm record, compute a Poisson null for its window, and compute a clustering forecast's gain over the same-window baseline; ranking forecasts needs a common scoring window. Depends on: 39, 40
42. **Induced seismicity** — pore-pressure changes lowering effective normal stress. Depends on: 35, 37

### Module 7: Ground Motion, Hazard and Risk
44. **Ground-motion models** — median and σ of shaking given magnitude, distance and site. Depends on: 5, 24, 26
45. **Site and basin effects** — amplification and resonance in soft sediments. Depends on: 4, 5, 44
46. **PSHA** — G–R bin rates times ground-motion exceedance probabilities, summed into exceedance rates; design values are read off by log–log interpolation or root-solving. Depends on: 37, 44
47. **Toy hazard curve** (teach-back) — build the curve and read its 475-year value. Depends on: 46
48. **Hazard versus risk; PSHA critique** — map testing by exceedance fractions (judging a count needs independence or a correlation model), scenarios; risk combines the hazard curve with exposure and vulnerability (not a literal product). Depends on: 46, 39
49. **Tsunami generation** — seafloor uplift, √(gh) propagation and run-up. Depends on: 28, 22

### Module 8: Frontiers
51. **Planetary and stellar seismology** — InSight, helio- and asteroseismology, giant planets. Depends on: 3, 8, 12

## Dependencies

- Wave physics (3) gates almost everything: travel times (8–9), location (17), mechanisms (22) and spectra (26) all read seismograms.
- Herglotz–Wiechert (9) requires the ray geometry of 8: spherical Snell's law, the turning point and the monotonicity condition, applied to the velocities derived in 3.
- Location (17–18) precedes source studies (22–28) because a source analysis starts from a located event.
- Mw (24) needs only M0, so it comes before the amplitude magnitudes (25). Corner frequency (26) precedes saturation (27) because saturation is explained by measurement frequency relative to fc.
- Rate-and-state stability (32–33) is the theory that slow slip (34) tests.
- Coulomb stress (35) is one physical explanation of triggering and drives induced seismicity (42). ETAS (40) does not use it: it is a statistical triggering model.
- G–R recurrence (37) and ground-motion models (44) are the two inputs of PSHA (46); the prediction critique (39) and claim scoring (41) frame the PSHA critique (48).
- Attenuation (5) recurs in magnitudes (25), source spectra (26) and ground-motion models (44).

## Prerequisite Topics

- **Vector calculus** — needed for 2, 3 (divergence, curl, Helmholtz decomposition) and 23.
- **ODEs and PDEs** — needed for 1 (damped oscillator), 3–4 (wave equation, dispersion), 12 (normal modes) and 32–33 (friction stability).
- **Fourier transforms and convolution** — needed for 1 and 6 (instrument response), 14 (receiver-function deconvolution) and 26–27 (source spectra).
- **Linear algebra** — needed for 13 (tomographic inversion), 17 (Geiger's method) and 23 (moment-tensor eigenvectors).
- **Probability and statistics, including the Poisson process** — needed for 18, 37–41 and 46–48.
- **Python with NumPy, pandas and Matplotlib** — needed for the data tasks in 6, 8, 9, 13, 18, 26, 37, 38 and 47.
