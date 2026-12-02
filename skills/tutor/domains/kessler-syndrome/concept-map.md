# Kessler Syndrome and Orbital Debris: Concept Map

## Core Concepts (in learning order)

1. **Space debris**: human-made objects in orbit that no longer serve a purpose (dead satellites, spent rocket stages, fragments, mission-related objects).
2. **Orbital velocity**: an orbiting object is in continuous free fall, moving sideways fast enough (about 7.8 km/s in LEO) to keep missing the Earth. Depends on: 1
3. **Orbital regimes**: LEO (below about 2,000 km), MEO and GEO (about 35,786 km). Useful orbits are crowded orbits. Depends on: 2
4. **Decay lifetime by altitude**: residual atmospheric drag removes objects, and its strength falls steeply with altitude and changes with solar activity. Depends on: 2, 3
5. **Debris population by size**: catalogued objects (roughly 10 cm and up in LEO) versus far larger statistical populations of smaller fragments. Depends on: 1
6. **Relative velocity and impact energy**: crossing orbits meet at about 10 km/s, and KE = 1/2 mv^2 makes even small objects destructive. Depends on: 2
7. **Fragmentation events**: explosions from leftover propellant or batteries. Depends on: 1, 6
8. **Destructive ASAT tests**: Fengyun-1C, USA-193, Mission Shakti and Kosmos 1408. Their altitude decides how long the debris lasts. Depends on: 4, 6
9. **Accidental collisions**: Iridium 33 and Cosmos 2251 (2009). Depends on: 6
10. **Reinforcing feedback loops**: growth that feeds itself, set against a removal (sink) term. Depends on: none (general systems idea)
11. **Critical density**: the altitude-band density above which collisions create fragments faster than drag removes them. Depends on: 4, 6, 10
12. **Collision outcomes and fragment counts**: catastrophic versus non-catastrophic, and the size distribution of fragments. Depends on: 6, 9
13. **Evolutionary debris modelling**: LEGEND-style Monte Carlo projections under different scenarios. Depends on: 11, 12
14. **Tracking and the catalogue**: radar and optical sensors, orbit uncertainty. Depends on: 5
15. **Conjunction assessment**: miss distance, collision probability, manoeuvre thresholds. Depends on: 14, 6
16. **Megaconstellations**: thousands of manoeuvrable satellites at fairly low altitude. Depends on: 4, 15
17. **GEO graveyard orbits**: disposal where there is no drag. Depends on: 3, 4
18. **Mitigation rules**: FCC 22-74 (five-year disposal), IADC guidelines, passivation, design for demise. Depends on: 4, 7, 11
19. **Active debris removal and its cost**: capture technologies, mission cost, removal rate needed. Depends on: 11, 13, 18
20. **Governance**: Outer Space Treaty, Liability Convention, A/RES/77/41, space traffic management. Depends on: 8, 15, 18, 19

## Dependencies

- Decay lifetime (4) needs orbital velocity and regimes (2, 3), because drag only matters as a slow loss of orbital energy at a given altitude.
- Every case study (8, 9) is read through two gates: altitude, which sets lifetime (4), and relative velocity, which sets destructiveness (6).
- Critical density (11) is the meeting point of a feedback loop (10), a source term from collisions (6, 12) and a sink term from drag (4). Students who skip lesson 4 cannot see why the cascade is altitude-specific.
- Modelling (13) puts numbers on critical density, so it needs both the loop idea and fragment counts.
- Conjunction assessment (15) needs the catalogue (14) and its uncertainty. Only after it is taught can students judge what would have prevented Iridium-Cosmos.
- Mitigation (18) targets the source terms students met in lessons 7-9. Removal (19) targets the stock of large objects that modelling (13) says drives future collisions.
- Governance (20) closes the loop: who is responsible for the sources (8), who coordinates avoidance (15), and who pays for prevention or cleanup (18, 19).

## Prerequisite Topics

- Kinetic energy and velocity from high-school physics, needed for concepts 2, 6 and 12
- Scientific notation and order-of-magnitude estimation, needed for concepts 5, 6, 12, 15 and 19
- Exponential growth and simple feedback, needed for concepts 10, 11 and 13
- Basic probability (an event with a 1 in 10,000 chance), needed for concept 15
