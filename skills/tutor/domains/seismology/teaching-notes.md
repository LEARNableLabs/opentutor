# Seismology — Teaching Notes

## Approach

Seismology is an inverse-problem science: almost everything is inferred from wiggles recorded at the surface. Teach every lesson as a pairing of a physical picture with the governing equation, then ask what the data can and cannot constrain. At this level, expect derivations at difficulty 4–5 and short Python tasks on frozen real or prepared data (NumPy, pandas, Matplotlib; ObsPy only for an optional live path). Scripts run in seconds, but a data lesson with a pick, a fit, a plot and an interpretation takes 15–35 minutes, and the multipart capstones 20–45. Do downloads and installs as untimed setup (budgets in teacher.md, "Pacing"). Contested areas (earthquake prediction in L39, PSHA in L48) are taught as debates in which both sides cite primary literature, and L41 scores one published claim with numbers.

## Common Misconceptions

1. **The Richter scale is the magnitude scale** — students conflate all magnitudes with ML. Correct it by showing that ML, mb and Ms are amplitude measurements at specific periods, while Mw is defined from seismic moment (Hanks & Kanamori 1979). Revisit in L25 and L27.
2. **Magnitude and intensity are the same** — magnitude describes the source; intensity describes effects at a place. One earthquake has one Mw but many intensities. Use the Mexico City 1985 case (L45).
3. **Smaller amplitude far away means the rock absorbed it** — students attribute all decay to attenuation. Separate geometric spreading (idealized: 1/r for a spherical body-wave front in a uniform whole space, 1/√r for a cylindrical surface-wave front on a flat half-space) from intrinsic Q, whose forward factor is e^(−πft/Q). Make them correct an amplitude for each separately by multiplying by the reciprocals (L5).
4. **A tomographic image is a photograph** — colours look like truth. Insist on a checkerboard test and a ray-coverage plot before any interpretation (L13). Smearing along dominant ray directions is the default, not the exception.
5. **Lehmann proved the inner core is solid** — Lehmann (1936) inferred the existence of an inner core from P-wave arrivals inside the shadow zone. Its solidity was argued later and was confirmed by normal-mode evidence (Dziewonski & Gilbert 1971). Make the distinction in L11 and close it in L12.
6. **Bigger earthquakes have bigger stress drops** — stress drop is roughly constant across a wide magnitude range; larger events are larger mainly because their ruptures are larger. Use the Brune model (L26).
7. **Magnitude saturation is an instrument limitation** — it is mainly a source-spectrum effect: a scale loses sensitivity when its measurement frequency is above fc (equivalently, its measurement period is shorter than 1/fc). The measured amplitude then lies on the ω⁻² falloff. At constant stress drop it still grows, but only as about M0^(1/3), so the magnitude rises about half as fast as Mw. As rupture size increases, fc drops past the fixed band, passing the short-period mb and ML bands at smaller sizes than the 20 s Ms band. The observed plateaus are empirical and also reflect measurement windows and rupture duration. Mw uses the low-frequency plateau (M0) (L27).
8. **Friction is a single coefficient** — rate-and-state friction makes stability depend on the sign of a−b and on the loading stiffness. a−b < 0 is necessary, and instability also needs k < kc = σn(b−a)/Dc (L32–33). The spring-slider model predicts a spectrum of slip speeds, including slow slip (L34), near k ≈ kc; on faults, slow slip is observed geodetically, while tremor is observed seismically.
9. **Aftershocks are a separate kind of earthquake** — they obey the same physics. The standard ETAS formulation (L40) assumes that background and triggered events share one G–R distribution, and treats every event as a potential parent whose productivity grows with magnitude. Present the shared distribution as a model assumption, not a fact.
10. **A forecast that fails was wrong; a prediction that hits was right** — evaluate against base rates and probabilistic scoring, not single outcomes (L39, L41, L48).
11. **Low hazard means low risk** — risk combines hazard, exposure and vulnerability. "Hazard × exposure × vulnerability" is shorthand: losses are computed by combining the whole hazard curve with damage functions for the exposed assets. A moderate-hazard city with vulnerable buildings can carry high risk, but one exceedance rate cannot rank two cities (L48).

## Level Adjustments

This student has university physics and mathematics, so derive the wave equation from Newton's law and Hooke's law, write the ray-parameter integrals explicitly, and treat tomography and location as least-squares problems with stated covariances. Do not re-teach tensor notation or eigen-decomposition, but check them briefly before L2 and L23. Skip exploration-style reflection processing and full adjoint tomography (concept level only). Treat structural engineering only through the hazard, exposure and vulnerability framework. At difficulty 4–5, ask for one derivation step or one inversion step rather than a whole derivation, and keep each lesson to one assessable skill. Data lessons and capstones need the longer budgets in teacher.md. Teach-backs (L10, L27, L33, L47) consolidate only; they never introduce new material.

## Rabbit Holes

- **Earth as a bell** — after the 2004 Sumatra and 2011 Tohoku earthquakes, normal modes were observable for days to weeks. Drop this in at L12.
- **Ambient noise** — ocean microseisms, once just noise, are now used to image the crust by cross-correlating stations. Drop it in at L13 or L19.
- **Mars InSight** — single-station seismology on another planet constrained the Martian crust and core. Save it for L51, or tease it in L14 (receiver functions were used on Mars).
- **Helioseismology** — the Sun's acoustic oscillations reveal its interior rotation; the mathematics echoes Earth's normal modes. Link L12 to L51.
- **Nuclear test monitoring** — discriminating explosions from earthquakes using mb versus Ms and moment tensors. Drop it in at L23 or L25.
- **Power laws everywhere** — the Gutenberg–Richter law shares its form with city sizes and word frequencies (Newman 2005). Drop it in at L37.
- **Oklahoma's earthquake surge** — a human-made seismic region that rose and fell with injection volumes. Use it at L42.

## References

- Aki & Richards, *Quantitative Seismology*, 2nd ed. (University Science Books, 2002)
- Shearer, *Introduction to Seismology* (Cambridge University Press)
- Stein & Wysession, *An Introduction to Seismology, Earthquakes, and Earth Structure* (Blackwell, 2003)
- Scholz, *The Mechanics of Earthquakes and Faulting*, 3rd ed. (Cambridge University Press, 2019)
- Hanks & Kanamori 1979, JGR — https://doi.org/10.1029/JB084iB05p02348
- Dziewonski & Gilbert 1971, Nature — https://doi.org/10.1038/234465a0
- Brune 1970, JGR — https://doi.org/10.1029/JB075i026p04997
- Newman 2005, Contemporary Physics — https://doi.org/10.1080/00107510500052444
- Stein, Geller & Liu 2012, Tectonophysics — https://doi.org/10.1016/j.tecto.2012.06.047
- Frankel 2013, Tectonophysics (comment on Stein, Geller & Liu) — https://doi.org/10.1016/j.tecto.2012.11.032
- Hanks, Beroza & Toda 2012, Seismological Research Letters — https://doi.org/10.1785/0220120043
