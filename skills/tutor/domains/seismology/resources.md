# Seismology: Earthquake Science (Resources)

This file is canonical: every resource string in curriculum.json appears here character for character (URL, or citation text with its DOI). No textbook chapter numbers are given because none have been checked against a table of contents.

**Verification status, revision 5 (2026-11-30, #374):** The NonLinLoc repository (the former alomax address redirects to it) replaced the legacy alomax.free.fr page, which reset the connection in revision 3 and returned HTTP 502 in the review recorded in #374. The Bakun & Lindh, JPL InSight and Richards pages were loaded and their annotations checked against the page text.

**Verification status, revision 4 (2026-11-30):** Leeman et al. 2016 (title, authors, DOI) and Helmstetter & Sornette 2003 (DOI) were confirmed by search. The Reasenberg & Jones parameters were confirmed in USGS Open-File Report 96-266 via search. The EarthScope dataselect page and the ObsPy client source loaded. The Elshin & Tronin PDF was read in full (Figure 5 transcribed into teacher.md). All USGS catalog numbers in teacher.md come from FDSN event count and list queries run that day.

**Verification status (2026-11-30, revision 3):**
- Every DOI in this file resolved: on Crossref, except NMSOP-2 IS 3.3, which resolved on DataCite.
- The documentation and arXiv links under Courses and Documentation and Papers by Topic loaded.
- Not checked online in this revision: citations without a DOI or URL (textbooks, Lehmann 1936, Aki 1965, Lomax et al. 2000), and the links in the Lesson by lesson section, which are carried over from the earlier link search.

## Core Texts

- Stein & Wysession, An Introduction to Seismology, Earthquakes, and Earth Structure (Blackwell, 2003) (L4, L7, L22). The main companion for waves, structure, sources and plate tectonics.
- Shearer, Introduction to Seismology (Cambridge University Press) (L5, L8, L9, L10, L13, L16, L17, L21, L52, L53, L54). Concise treatment of wave theory, ray theory, inversion and sources.
- Lay & Wallace, Modern Global Seismology (Academic Press, 1995) (L4, L22, L25). Global structure and source studies.
- Aki & Richards, Quantitative Seismology, 2nd ed. (University Science Books, 2002) (L2, L3, L8, L9). Reference for derivations, elastodynamics and moment tensors.
- Scholz, The Mechanics of Earthquakes and Faulting, 3rd ed. (Cambridge University Press, 2019) (L31, L34). Friction, rate-and-state behaviour and slow slip.
- Baker, Bradley & Stafford 2021, Seismic Hazard and Risk Analysis (Cambridge University Press) (L50). PSHA and risk.
- Levin & Nosov, Physics of Tsunamis, 2nd ed. (Springer, 2016) — https://doi.org/10.1007/978-3-319-24037-4 (L49). Tsunami generation and propagation theory.

## Courses and Documentation

- [MIT OCW 12.510, Introduction to Seismology](https://ocw.mit.edu/courses/12-510-introduction-to-seismology-spring-2010/): wave theory and ray theory
- [ObsPy documentation](https://docs.obspy.org/): data retrieval, response removal, picking (L1, L6, L19)
- [NonLinLoc project repository and documentation](https://github.com/ut-beg-texnet/NonLinLoc): probabilistic location (L18)
- [JMA Earthquake Early Warning](https://www.jma.go.jp/jma/en/Activities/eew.html) (L20)
- [ShakeAlert](https://www.shakealert.org/) (L20)
- [OpenQuake documentation](https://docs.openquake.org/): hazard and risk calculation (L46, L47, L48)
- [NOAA U.S. Tsunami Warning System](https://www.tsunami.gov/) (L49)
- [USGS earthquake catalog search](https://earthquake.usgs.gov/earthquakes/search/): real catalogs and event data (L6, L37, L38)
- [USGS earthquake catalog web service (FDSN event) documentation](https://earthquake.usgs.gov/fdsnws/event/1/): scripted catalog queries (L6, L37, L38, L41)
- [EarthScope FDSN dataselect service documentation](https://service.earthscope.org/fdsnws/dataselect/docs/1/help/): waveform service formerly run by IRIS; documents `Client("EARTHSCOPE")` for ObsPy 1.5 and later (L6). Loaded 2026-11-30.
- [USGS aftershock forecast overview](https://earthquake.usgs.gov/data/oaf/overview.php): operational aftershock forecasts (L40, L41)
- [Reasenberg & Jones 1989, Earthquake hazard after a mainshock in California (USGS publication page)](https://www.usgs.gov/publications/earthquake-hazard-after-a-mainshock-california): the generic California aftershock parameters a = −1.67, b = 0.91, p = 1.08, c = 0.05 (values confirmed in USGS Open-File Report 96-266) (L41)

## Papers by Topic

### Structure and imaging
- Kennett & Engdahl 1991, Traveltimes for global earthquake location and phase identification, GJI — https://doi.org/10.1111/j.1365-246X.1991.tb06724.x (L9, L10)
- Lehmann 1936, P′, Publications du Bureau Central Séismologique International A14, 87–115 (L11, L12). Inferred an inner core; solidity was argued later and supported by normal-mode evidence.
- Dziewonski & Anderson 1981, Preliminary reference Earth model, PEPI — https://doi.org/10.1016/0031-9201(81)90046-7 (L11, L12, L16)
- Dziewonski & Gilbert 1971, Solidity of the inner core of the Earth inferred from normal mode observations, Nature — https://doi.org/10.1038/234465a0 (L12). Normal-mode argument for a solid inner core.
- Langston 1979, Structure under Mount Rainier, Washington, inferred from teleseismic body waves, JGR — https://doi.org/10.1029/JB084iB09p04749 (L14)
- Silver & Chan 1991, Shear wave splitting and subcontinental mantle deformation, JGR — https://doi.org/10.1029/91JB00899 (L15)
- Long & Silver 2009, Shear wave splitting and mantle anisotropy, Surveys in Geophysics — https://doi.org/10.1007/s10712-009-9075-1 (L15)

### Detection and location
- Allen 1978, Automatic earthquake recognition and timing from single traces, BSSA — https://doi.org/10.1785/BSSA0680051521 (L19)
- Zhu & Beroza 2019, PhaseNet: a deep-neural-network-based seismic arrival-time picking method, GJI — https://doi.org/10.1093/gji/ggy423 (L19)
- Lomax, Virieux, Volant & Berge-Thierry 2000, Probabilistic earthquake location in 3D and layered models, in Advances in Seismic Event Location (Kluwer) (L18)
- Allen & Melgar 2019, Earthquake early warning: advances, scientific challenges, and societal needs, Annu. Rev. Earth Planet. Sci. — https://doi.org/10.1146/annurev-earth-053018-060457 (L20)

### Source and magnitude
- Kanamori & Brodsky 2004, The physics of earthquakes, Rep. Prog. Phys. — https://doi.org/10.1088/0034-4885/67/8/R03 (L22, L29)
- Jost & Herrmann 1989, A student's guide to and review of moment tensors, Seismological Research Letters — https://doi.org/10.1785/gssrl.60.2.37 (L23)
- Hanks & Kanamori 1979, A moment magnitude scale, JGR — https://doi.org/10.1029/JB084iB05p02348 (L24, L27, L29, L55)
- Bormann & Dewey, The new IASPEI standards for determining magnitudes from digital data and their relation to classical magnitudes, NMSOP-2 Information Sheet IS 3.3 — https://doi.org/10.2312/GFZ.NMSOP-2_IS_3.3 (L25)
- Brune 1970, Tectonic stress and the spectra of seismic shear waves from earthquakes, JGR — https://doi.org/10.1029/JB075i026p04997 (L26, L27, L55). Read with the 1971 correction.
- Kanamori 1983, Magnitude scale and quantification of earthquakes, Tectonophysics — https://doi.org/10.1016/0040-1951(83)90273-1 (L25, L27)
- Fujiwara et al. 2011, The 2011 Tohoku-Oki earthquake: displacement reaching the trench axis, Science — https://doi.org/10.1126/science.1211554 (L28)
- Sato et al. 2011, Displacement above the hypocenter of the 2011 Tohoku-Oki earthquake, Science — https://doi.org/10.1126/science.1207401 (L28). Seafloor geodesy.

### Fault mechanics
- DeMets, Gordon, Argus & Stein 1990, Current plate motions, GJI — https://doi.org/10.1111/j.1365-246X.1990.tb06579.x (L30)
- Dieterich 1979, Modeling of rock friction: 1. Experimental results and constitutive equations, JGR — https://doi.org/10.1029/JB084iB05p02161 (L32)
- Ruina 1983, Slip instability and state variable friction laws, JGR — https://doi.org/10.1029/JB088iB12p10359 (L32, L33)
- Marone 1998, Laboratory-derived friction laws and their application to seismic faulting, Annu. Rev. Earth Planet. Sci. — https://doi.org/10.1146/annurev.earth.26.1.643 (L33, L36, L56)
- Leeman, Saffer, Scuderi & Marone 2016, Laboratory observations of slow earthquakes and the spectrum of tectonic fault slip modes, Nature Communications — https://doi.org/10.1038/ncomms11104 (L34). Slow slip near the stability boundary k ≈ kc; open access at PMC4821871.
- Obara & Kato 2016, Connecting slow earthquakes to huge earthquakes, Science — https://doi.org/10.1126/science.aaf1512 (L34, L36)
- King, Stein & Lin 1994, Static stress changes and the triggering of earthquakes, BSSA — https://doi.org/10.1785/BSSA0840030935 (L35)

### Statistics and forecasting
- Gutenberg & Richter 1944, Frequency of earthquakes in California, BSSA — https://doi.org/10.1785/BSSA0340040185 (L37)
- Aki 1965, Maximum likelihood estimate of b in the formula log N = a − bM and its confidence limits, Bulletin of the Earthquake Research Institute 43, 237–239 (L37)
- Newman 2005, Power laws, Pareto distributions and Zipf’s law, Contemporary Physics — https://doi.org/10.1080/00107510500052444 (L37, L43)
- Utsu, Ogata & Matsu'ura 1995, The centenary of the Omori formula for a decay law of aftershock activity, J. Phys. Earth — https://doi.org/10.4294/jpe1952.43.1 (L38)
- Elshin & Tronin 2021, The theoretical and practical foundations of strong earthquake predictability, arXiv — https://arxiv.org/abs/2104.09458 (L39, L41, L57). A preprint making a claim to evaluate, not an established result. Its Figure 5 Ridgecrest alert is frozen in teacher.md for L41.
- Geller, Jackson, Kagan & Mulargia 1997, Earthquakes cannot be predicted, Science — https://doi.org/10.1126/science.275.5306.1616 (L39). Published case against deterministic prediction.
- Bakun et al. 2005, Implications for prediction and hazard assessment from the 2004 Parkfield earthquake, Nature — https://doi.org/10.1038/nature04067 (L39)
- Schorlemmer et al. 2007, Earthquake likelihood model testing, Seismological Research Letters — https://doi.org/10.1785/gssrl.78.1.17 (L39, L41, L57). Likelihood tests for scoring forecasts against observations and against each other.
- Ogata 1988, Statistical models for earthquake occurrences and residual analysis for point processes, JASA — https://doi.org/10.1080/01621459.1988.10478560 (L40)
- Helmstetter & Sornette 2003, Importance of direct and indirect triggered seismicity in the ETAS model of seismicity, Geophysical Research Letters — https://doi.org/10.1029/2003GL017670 (L40). Preprint at arXiv physics/0303070.
- Jordan et al. 2011, Operational earthquake forecasting: state of knowledge and guidelines for utilization, Annals of Geophysics — https://doi.org/10.4401/ag-5350 (L40, L41, L43)
- Ellsworth 2013, Injection-induced earthquakes, Science — https://doi.org/10.1126/science.1225942 (L42)

### Ground motion, hazard and risk
- Bozorgnia et al. 2014, NGA-West2 research project, Earthquake Spectra — https://doi.org/10.1193/072113EQS209M (L44)
- Singh, Lermo, Domínguez, Ordaz, Espinosa, Mena & Quaas 1988, The Mexico earthquake of September 19, 1985: a study of amplification of seismic waves in the Valley of Mexico with respect to a hill zone site, Earthquake Spectra 4(4) — https://doi.org/10.1193/1.1585496 (L45)
- Cornell 1968, Engineering seismic risk analysis, BSSA — https://doi.org/10.1785/BSSA0580051583 (L46, L47, L57)
- Stein, Geller & Liu 2012, Why earthquake hazard maps often fail and what to do about it, Tectonophysics — https://doi.org/10.1016/j.tecto.2012.06.047 (L48, L50). Critique of probabilistic hazard maps.
- Hanks, Beroza & Toda 2012, Have recent earthquakes exposed flaws in or misunderstandings of probabilistic seismic hazard analysis?, Seismological Research Letters — https://doi.org/10.1785/0220120043 (L48, L50). Defence of PSHA against its critics.
- Frankel 2013, Comment on “Why earthquake hazard maps often fail and what to do about it” by S. Stein, R. Geller, and M. Liu, Tectonophysics — https://doi.org/10.1016/j.tecto.2012.11.032 (L48, L50). Published comment on Stein, Geller and Liu (2012).

### Beyond Earth
- Lognonné et al. 2020, Constraints on the shallow elastic and anelastic structure of Mars from InSight seismic data, Nature Geoscience — https://doi.org/10.1038/s41561-020-0536-y (L51)
- Christensen-Dalsgaard 2002, Helioseismology, Reviews of Modern Physics — https://doi.org/10.1103/RevModPhys.74.1073 (L51)
- Gaulme et al. 2014, Seismology of giant planets, arXiv — https://arxiv.org/abs/1411.1740 (L51)

## Animations and Visuals

- Text-only: search EarthScope Consortium animations for 'P and S wave particle motion' (L3)
- Text-only: search EarthScope Consortium animations for 'surface waves and dispersion' (L4)
- Text-only: search EarthScope Consortium animations for 'seismic wave attenuation' (L5)
- Text-only: search EarthScope Consortium animations for 'seismic shadow zone' (L11)
- Text-only: search EarthScope Consortium animations for 'locating earthquakes with S minus P times' (L17)

## Computing Tools

- Python with NumPy, pandas and Matplotlib on data frozen in teacher.md, including the real Ridgecrest catalog tables retrieved 2026-11-30 (L6, L8, L9, L13, L18, L26, L37, L38, L47); ObsPy only for the optional live path in L6. L41 is a hand calculation.

## Unexpected Connections

- Heavy-tailed statistics link earthquake sizes to other power-law phenomena (Newman 2005).
- Normal-mode methods carry over from Earth to the Sun, stars and giant planets.
- ETAS is a self-exciting point process, a class also used for other clustered event data.
## Lesson by lesson

Found by web search; links were checked at that time. Papers and textbooks for each lesson are listed with lesson numbers in the sections above.

### Lesson 1: Why is a seismogram not the ground motion itself, and how does the instrument response hide the truth?
- ▶ [Basic Geophysics: Operating principle of seismometers](https://www.youtube.com/watch?v=qgPSZRImTuE) — It treats the seismometer as a mass on a spring and shows how the sensor's own natural frequency decides which ground motions it records faithfully and which it distorts\.
- ▶ [How a Seismograph works in 3 minutes](https://www.youtube.com/watch?v=f_NTWU-BozU) — In three minutes it explains the inertia trick: a heavy mass tries to stay still while the Earth moves around it\.
- 📄 [What is a seismometer? \(IRIS\)](https://iris.edu/hq/sis/resources/seismometers) — It explains why an undamped spring-and-magnet sensor would keep ringing after a quake, and why damping is essential\.
- 🕹 [Instrument Response notebook \(seismo-live, based on Carl Tape's GEOS 626\)](https://krischer.github.io/seismo_live_build/html/General%20Seismology/instrument_response.html) — You change poles and zeros yourself and watch the same ground motion turn into different seismograms\.

### Lesson 2: How can rock behave like a spring, and what do stress and strain tensors actually describe?
- ▶ [What's a Tensor? \(Dan Fleisch\)](https://www.youtube.com/watch?v=f5liqUk0ZTw) — In about 12 minutes, with arrows and blocks, it shows why one stress needs nine numbers: a force direction for each face direction\.
- ▶ [Mohr's Circle and Transformation of Stress](https://www.youtube.com/watch?v=xjn76OrBZe4) — Rotate your axes and pure compression turns into shear, which shows that the tensor describes something physical, not just a choice of axes\.
- 📄 [Lamé parameters \(Wikipedia\)](https://en.wikipedia.org/wiki/Lam%C3%A9_parameters) — Its conversion table shows that λ, μ, K, E and Poisson's ratio are all ways of describing the same elastic rock\.
- 📄 [Elastic waves and rock properties \(SEG Wiki\)](https://wiki.seg.org/wiki/Elastic_waves_and_rock_properties) — It links the moduli straight to measured wave speeds, so ρVs² gives you the stiffness of real rock\.

### Lesson 3: Why does one equation of motion split into two kinds of body wave, and why can't S waves cross a liquid?
- ▶ [Demonstrating P and S Seismic Waves](https://www.youtube.com/watch?v=gjRGIpP-Qfw) — A hands-on demo where you can see compression and shear as two separate motions before any divergence or curl appears\.
- 🕹 [Seismic Wave Motions — 4 waves animated \(IRIS\)](https://www.iris.edu/hq/inclass/animation/seismic_wave_motions4_waves_animated) — Side-by-side animations show P particles moving along the travel direction and S particles moving across it, which are the gradient and curl parts of the Helmholtz split\.
- 📄 [Why can't S waves travel through liquids? \(Earth Observatory of Singapore\)](https://earthobservatory.sg/faq-on-earth-sciences/why-cant-s-waves-travel-through-liquids) — It gives the one-line reason: zero rigidity means μ = 0, so β = √\(μ/ρ\) is zero too\.
- 📄 [P-wave and S-wave paths through Earth \(USGS\)](https://www.usgs.gov/media/images/p-wave-and-s-wave-paths-through-earth) — The S-wave shadow zone in this one diagram is how seismologists showed that Earth's outer core is liquid\.

### Lesson 4: Why do surface waves arrive late but shake hardest, and why do different periods arrive at different times?
- ▶ [Seismic Waves: Love & Rayleigh Waves Demonstration](https://www.youtube.com/watch?v=ho_ZAJP4-d0) — It shows the rolling, elliptical Rayleigh motion next to the side-to-side Love-wave shaking, which is why buildings suffer most from surface waves\.
- ▶ [Phase and Group Velocity: Multiple Scenarios in one Shot](https://www.youtube.com/watch?v=5yiCA5eAcus) — You watch individual crests slide through the envelope while the envelope moves at a different speed, which makes dispersion visible\.
- 🕹 [Ground Motion Visualization: M7\.8 Nepal earthquake \(IRIS\)](https://www.iris.edu/hq/inclass/animation/ground_motion_visualization_for_the_042516_m78_nepal_earthquake) — Real seismometers light up as the slow, large surface-wave train sweeps across a continent from the far side of the globe\. The page address dates the event 2016; the M7\.8 Gorkha earthquake occurred on 25 April 2015 (USGS event us20002926)\.
- 🕹 [Phase-Velocity and Group-Velocity Maps \(Ekström, GDM52\)](https://www.ldeo.columbia.edu/~ekstrom/Projects/SWP/GDM52/dispersion_maps.html) — It has global maps of how fast surface waves of each period travel, and because longer periods sample deeper, faster rock, these maps reveal the mantle\.

### Lesson 5: Is a quake far away quiet because energy spreads out, or because rock eats it?
- ▶ [Attenuation \(USGS\)](https://www.usgs.gov/media/videos/attenuation) — A short USGS clip on why seismic waves get smaller as they move away from the earthquake\.
- 📄 [East vs West Coast Earthquakes \(USGS\)](https://www.usgs.gov/news/east-vs-west-coast-earthquakes) — A Virginia quake was felt more than twice as far away as a similar California quake, which shows that high-Q cold crust lets waves travel much farther\.
- 📄 [Seismic attenuation \(SEG Wiki\)](https://wiki.seg.org/wiki/Seismic_attenuation) — It separates geometric spreading, intrinsic loss and scattering, the three suspects in this lesson's question\.
- 📑 [Seismic Attenuation — encyclopedia entry \(V\. F\. Cormier\)](https://www.phys.uconn.edu/~cormier/encyclo_geophys_vfc.pdf) — An open-access overview by an attenuation specialist that explains why separating scattering from intrinsic loss is still an open problem in seismology\.

### Lesson 6: Can you take a raw three-component record, remove the instrument response yourself, and find its P and S arrivals?
- ▶ [Download and Process Earthquake Data with ObsPy and Python](https://www.youtube.com/watch?v=PjoLMIsYNzA) — It goes from searching a catalog to plotted waveforms in Python, the same steps you will follow to make your own picks\.
- 🕹 [ObsPy Basic Processing Exercise with solutions \(seismo-live\)](https://seismo-live.github.io/html/ObsPy/07_Basic_Processing_Exercise_solution.html) — A worked notebook that fetches data over FDSN, removes the instrument response and filters it, so you can check your code against the solution\.
- 📄 [FDSN Guide \(AusPass\)](https://auspass.edu.au/xwiki/bin/view/Data/FDSN%20Guide/) — Copy-paste recipes for get\_stations at response level and remove\_response with pre\_filt and water\_level, the settings that cause most beginner mistakes\.
- 📄 [EarthScope FDSN dataselect documentation](https://service.earthscope.org/fdsnws/dataselect/docs/1/help/) — The current waveform service address and the `Client("EARTHSCOPE")` name used in the optional live path\.
- 📄 [Wilber 3 manual \(IRIS DMC\)](https://ds.iris.edu/ds/nodes/dmc/manuals/wilber-3/) — A point-and-click way to choose a real quake and stations and preview a record section, so you can see the P and S arrivals before writing any code\.

### Lesson 7: Review: from moduli to wiggles — can you explain every feature of a seismogram?
- ▶ [3-component Seismograms—Capturing the motion of an earthquake \(IRIS\)](https://www.youtube.com/watch?v=Za_22xo7ZQQ) — It shows why one station records three different-looking traces, so you can see from the motion alone why P shows up on the vertical component and S on the horizontals\.
- ▶ [Basic Geophysics: Surface Waves](https://www.youtube.com/watch?v=3bTI2g-dQ_A) — It explains why the long-period surface waves arrive before the short-period ones, which is dispersion, and why the 'messy tail' of a seismogram is really a readable record of how velocity changes with depth\.
- 🕹 [Seismograms: Illustrated Guide to Reading a Seismogram \(USGS/IRIS\)](https://www.iris.edu/hq/inclass/animation/guide_to_reading_a_seismogram_usgs) — An annotated real record you can use to test yourself: cover the labels and see whether you can name every feature before you look\.
- 📄 [Instrument Response Tutorial \(Saint Louis University, Computer Programs in Seismology\)](https://www.eas.slu.edu/eqc/eqc_cps/TUTORIAL/RESPONSE/index.html) — A working seismologist shows that the raw wiggles are what the instrument hands you, not true ground motion, and why dividing out the response carelessly at very low or high frequencies blows up the noise\.

### Lesson 8: If a ray keeps the same p all the way down, where does it turn and when does it arrive?
- ▶ [Basic Geophysics: The Seismic Slowness](https://www.youtube.com/watch?v=y5KMNAVhljs) — It derives the ray parameter for flat and spherical Earths, the starting point for tracing a ray to its turning point.
- 📑 [Ray theory lecture notes (Igel, LMU Munich)](https://www.geophysik.uni-muenchen.de/~igel/Lectures/Sedi/sedi_ray.pdf) — Lecture notes on seismic ray theory to read alongside the forward travel-time integrals.
- 📄 [Velocity profiles, ray diagrams and travel-time curves (Richards, Lamont-Doherty, supplement to Aki & Richards §9\.4)](https://www.ldeo.columbia.edu/~richards/ARhtml/add_to_Sec9.4.html) — It shows how a velocity profile maps to rays and a travel-time curve, including a triplication from a velocity increase and the shadow added by a low-velocity zone, where r/v rises with depth instead of falling.

### Lesson 9: How did seismologists turn travel-time curves into a velocity profile of a planet they could never drill?
- ▶ [Basic Geophysics: The Structure of the Earth](https://www.youtube.com/watch?v=4MAiSRdfVSw) — It goes from travel-time curves and ray paths to layer thicknesses and velocities, the same inference this lesson asks you to rebuild\.
- 📄 [Earth Structure lecture notes \(Lenhardt, Austrian Geophysical Service ZAMG\)](https://zamg.ac.at/cms/de/dokumente/geophysik/lernunterlagen/earth-structure-univ.doz.dr.-wolfgang-lenhardt) — It shows Herglotz–Wiechert as it is actually used: a numerical integral over discrete slopes of the travel-time curve, not a neat closed-form trick\.

### Lesson 10: Teach-back: why does p stay constant along a ray, and what breaks Herglotz–Wiechert?
- ▶ [Basic Geophysics: The Seismic Slowness](https://www.youtube.com/watch?v=y5KMNAVhljs) — It starts from the question 'why are earthquake ray paths curved?' and derives the ray parameter for both flat and spherical Earths, which is the teach-back you need to give\.
- ▶ [Basic Geophysics: Wide-Angle Seismics](https://www.youtube.com/watch?v=9tTd8fcDne0) — It explains where the separate branches of a travel-time graph come from, which you need before a triplication looks like anything other than noise\.
- 📄 [Velocity profiles, ray diagrams and travel-time curves \(Richards, Lamont-Doherty, supplement to Aki & Richards §9\.4\)](https://www.ldeo.columbia.edu/~richards/ARhtml/add_to_Sec9.4.html) — It puts velocity profile, rays and travel-time curve side by side, so you can watch a low-velocity zone open a shadow while a velocity jump folds the curve into a triplication\. Those are the two cases that break Herglotz–Wiechert\.

### Lesson 11: How did a missing band of arrivals reveal a liquid core, and what did Inge Lehmann actually infer in 1936?
- ▶ [Seismic Shadow Zones—Introduction to P & S wave shadow zones](https://www.youtube.com/watch?v=7eeqzRUg4DU) — A short animation that shows how one missing band of P arrivals and one missing band of S arrivals together force you to conclude there is a liquid core\.
- 📄 [APS News — This Month in Physics History: Lehmann and Earth's inner core](https://www.aps.org/apsnews/2023/08/seismologist-lehmann-earth-inner-core) — It tells the story of faint P arrivals turning up where they shouldn't, inside the shadow zone, and how Lehmann reasoned from that to a second boundary inside the core\.
- 📑 [Lehmann \(1988\), 'Seismology in the Days of Old', Eos](https://courses.seas.harvard.edu/climate/eli/Courses/EPS281r/Sources/Inner-Core/Lehmann-1988-EOS.pdf) — Lehmann describes her own early seismology work in her own words, the nearest thing to a primary source for what she actually inferred\.
- 📄 [Preliminary reference Earth model \(PREM\)](https://en.wikipedia.org/wiki/Preliminary_reference_Earth_model) — It shows where the line of reasoning ends up in 1981: one radial model fitted at once to travel times, surface-wave dispersion and free-oscillation frequencies\.

### Lesson 12: How does the whole Earth ring like a bell, and how did that ringing prove the inner core is solid?
- ▶ [Basic Geophysics: Free Oscillations of the Earth](https://www.youtube.com/watch?v=BpVVdCxzjms) — It covers how the whole planet keeps ringing after a great earthquake, how the modes are classified as spheroidal and toroidal, and how they are measured\.
- ▶ [SeismoRing: Normal Modes of the Earth](https://www.youtube.com/watch?v=vvsFqsw1f9M) — An audiovisual demo that adds standing modes together until a travelling surface wave appears, showing that the 'wave' picture and the 'bell' picture describe the same thing\.
- 📄 [Berkeley Seismo Blog — Today in Earthquake History: Chile 1960](https://seismo.berkeley.edu/blog/2015/05/22/today-in-earthquake-history-chile-1960.html) — The M9\.5 Chile earthquake set the whole Earth ringing for days, and those records gave the first observed free oscillations\.
- 📑 [Revisiting seismological discoveries of the inner core \(USGS\)](https://www.usgs.gov/publications/revisiting-seismological-discoveries-inner-core) — A modern recheck of the 1971 normal-mode argument: once earlier mode misidentifications are corrected, does the data still require a solid inner core?

### Lesson 13: How much of a tomographic image is the Earth and how much is the ray coverage?
- ▶ [The Ring Of Fire from Below](https://www.youtube.com/watch?v=WakfkG7UHwk) — It uses the CAT-scan comparison to show slices of seismic velocity beneath subduction zones\. Watch it with this lesson's question in mind: which features would still be there with different ray coverage?
- 🕹 [Seismic Tomography \(CT scan as analogy\) — IRIS](https://iris.edu/hq/inclass/animation/179) — A short animation of how crossing rays from many earthquakes are combined into an image, which also makes clear where the rays never go\.
- 📑 [Rawlinson & Spakman \(2016\), On the use of sensitivity tests in seismic tomography \(open access\)](https://dspace.library.uu.nl/handle/1874/331162) — The checkerboard test that nearly every tomography paper shows can mislead, and this paper shows how, along with the sparse-spike tests it recommends instead\.
- 📑 [Ritsema & Lekić \(2020\), Annual Review of Earth and Planetary Sciences \(open copy\)](https://par.nsf.gov/servlets/purl/10215604) — A clear review of how damping, regularization and uneven ray coverage decide how much a global mantle image can be trusted\.

### Lesson 14: How can one station see the crust and the 410 and 660 km boundaries beneath it?
- ▶ [Introduction to Seismic Receiver Functions](https://www.youtube.com/watch?v=rDtEsjiIkCA) — It draws the ray paths so you can see how one P wave from a distant earthquake gives off a small S wave at each boundary below the station\.
- 📄 [A brief history of the Wide Receiver Functions \(WHOI blog\)](https://web.whoi.edu/big/a-brief-history-of-the-wide-receiver-functions) — A light, jokey blog post with a real point: the converted waves are so faint that seismologists have to stack many earthquakes before the Moho shows up\.
- 📄 [Transition zone \(Earth\)](https://en.wikipedia.org/wiki/Transition_zone_(Earth)) — It explains that the 410 and 660 are olivine changing into denser crystal forms, and that each moves up or down with temperature, which is why they work as a thermometer for the mantle\.
- 🕹 [Receiver Function Processing tutorial \(Saint Louis University, Herrmann\)](https://www.eas.slu.edu/eqc/eqc_cps/TUTORIAL/RFTN1/rftntut.html) — A step-by-step walkthrough that takes you from raw three-component recordings to a deconvolved receiver function, the same processing researchers run\.

### Lesson 15: Why does a shear wave split in two, and what does that tell us about how the mantle flows?
- ▶ [Anisotropy & Shear Wave Splitting \(short\)](https://www.youtube.com/watch?v=hq4o5_VecjY) — A short animation of one S wave splitting into a fast wave and a slow wave, which is easier to grasp moving than in any diagram\.
- 📄 [Shear wave splitting](https://en.wikipedia.org/wiki/Shear_wave_splitting) — It explains the two numbers every splitting study reports, the fast direction φ and the delay time δt, and how each points back to the rock the wave crossed\.
- 📑 [Inferring upper-mantle flow from seismic anisotropy: an experimental perspective](https://experts.umn.edu/en/publications/inferring-upper-mantle-flow-from-seismic-anisotropy-an-experiment/) — Laboratory deformation experiments test whether the fast direction really points along the mantle flow, and find cases where it does not\.

### Lesson 16: Review: which tool would you use to image a slab, a Moho, or a flow direction?
- ▶ [The Ring Of Fire from Below](https://www.youtube.com/watch?v=WakfkG7UHwk) — It slices through tomography models around the Pacific so you watch cold, fast slabs dive into the mantle, a good test of which tool sees what\.
- 🕹 [Seismic Tomography \(CT scan as analogy\) — IRIS animation](https://iris.edu/hq/inclass/animation/179) — In under three minutes it compares tomography to a hospital CT scan, which helps you explain to someone else why ray coverage limits resolution\.
- 📄 [Eos: 3-D videos of subducting slabs](https://eos.org/?p=136174) — Researchers made fly-through videos of major subduction zones from tomography models, so you can see slabs as three-dimensional shapes, not just cross-sections\.

### Lesson 17: How can a few arrival times pin a hypocenter, and why is depth always the hardest coordinate?
- ▶ [Lecture 7: Locating the Epicenter of an earthquake](https://www.youtube.com/watch?v=UsIn3Czggpg) — A clear walkthrough of turning S–P times at three stations into three distance circles, the hand version of what Geiger's method does with matrices\.
- 🕹 [EQLocate app \(IRIS/EarthScope\)](https://iris.edu/hq/inclass/software-web-app/eqlocate_app) — You pick the arrivals and locate a real earthquake yourself, and you see right away how a poor spread of stations stretches the solution\.
- 📄 [Determining the Depth of an Earthquake \(USGS\)](https://www.usgs.gov/programs/earthquake-hazards/determining-depth-earthquake) — The USGS admits depth is the least-constrained coordinate and explains why so many catalog quakes sit at exactly 10 km: the depth was fixed, not measured\.
- 📑 [Kennett — Earthquake location as an inverse problem \(ANU\)](https://maths.anu.edu.au/files/CMAProcVol31-Kennett.pdf) — A readable account of Geiger's 1910 linearized method and of where it fails: a bad starting guess can trap it in a local minimum\.

### Lesson 18: What does an earthquake location look like when you map its whole misfit surface instead of one best point?
- 🕹 [Earthquake Location: From Grid Search to Iterative Linearization \(UW notebook\)](https://uw-geophysics-edu.github.io/ess-412-512-intro2seismology/notebooks/06a_Earthquake_Location_Practice.html) — You run a grid search, draw the misfit surface, and watch the error ellipsoid stretch when you make the station layout or velocity model worse\.
- 🕹 [Earthquake Absolute Location tutorial \(Python\)](https://cuseistut.readthedocs.io/en/latest/abs_loc/index.html) — A short hands-on tutorial that turns a 3-D grid of misfits into a best location, and shows how the grid spacing itself limits the result\.
- 📄 [NonLinLoc \(Anthony Lomax\) on GitHub](https://github.com/ut-beg-texnet/NonLinLoc) — The standard research code that reports the whole probability density of the location instead of one point, with point-cloud images of those PDFs\.
- 📑 [Lomax & Curtis — Oct-tree importance sampling for earthquake location](https://blogs.ed.ac.uk/curtis/wp-content/uploads/sites/931/2020/12/Lomax_Curtis_Oct-Tree_importance_sampling_EGS_2001-1.pdf) — A clever fix for the cost of grid search: the grid refines itself only where the probability is high, and the figures show clouds that are clearly not ellipses\.

### Lesson 19: How do machines find millions of earthquakes humans never noticed?
- ▶ [Detecting Earthquakes: AI vs\. Citizen Scientists](https://www.youtube.com/watch?v=tfsrOLnKTG4) — Machine pickers and human volunteers go head to head on the same seismograms, which makes the trade between detections and false alarms easy to see\.
- 📄 [Scientists identify almost 2 million previously hidden earthquakes \(Caltech\)](https://seismolab.caltech.edu/news/scientists-identify-almost-2-million-previously-hidden-earthquakes) — Ten years of Southern California data reprocessed on 200 GPUs revealed about ten times more earthquakes than the catalog listed, about one every three minutes\.
- 📑 [Mousavi et al\. \(2020\), Earthquake Transformer, Nature Communications](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7415159/) — An open-access paper on the attention-based model that detects earthquakes and picks P and S together, and does better than earlier pickers on the tiniest events\.
- 🕹 [Earthquake Detection: STA/LTA tutorial](https://cuseistut.readthedocs.io/en/latest/sta_lta/index.html) — You tune the short and long windows and the trigger thresholds yourself and see why this decades-old detector both misses small quakes and fires on noise\.

### Lesson 20: Can you warn a city before the shaking arrives, and how many seconds can physics buy you?
- 📄 [The Blind Zone in Earthquake Early Warning \(USGS\)](https://www.usgs.gov/programs/earthquake-hazards/science/blind-zone-earthquake-early-warning) — It explains why the people nearest the epicentre, who will be shaken hardest, are the ones physics leaves without a warning: about 25 km around the epicentre gets none\.
- 📄 [80 Seconds of Warning for Tokyo \(MIT Technology Review, 2011\)](https://www.technologyreview.com/2011/03/11/119454/80-seconds-of-warning-for-tokyo/) — Written on the day of the M9 Tohoku quake, it shows how distance turned a few seconds of warning into more than a minute for Tokyo\.
- 📄 [JMA early warning performance during the 2011 Tohoku earthquake \(UC Berkeley\)](https://seismo.berkeley.edu/~rallen/research/eew/2011tohoku) — It goes through JMA's alerts one update at a time, so you can see the public warning go out 8\.6 s after the first P-wave detection and how the estimate changed as data came in\.

### Lesson 21: Review: from raw stream to located, warned event — where does each error enter?
- ▶ [5 Earthquakes Equidistant from One Seismic Station \(IRIS\)](https://www.youtube.com/watch?v=D_I2zC-_NF4) — A short IRIS animation that shows why a single station cannot locate an earthquake, which is the starting point for every location method\.
- 📑 [Earthquake Location \(Bill Menke, Lamont-Doherty talk slides\)](https://www.ldeo.columbia.edu/users/menke/talks/eqlocation/eqlocation.pdf) — An inverse-theory expert's slides take Geiger's linearised least squares apart and show where its assumptions about errors and the velocity model break down\.
- 📑 [PhaseNet: A Deep-Neural-Network-Based Seismic Arrival Time Picking Method](https://arxiv.org/abs/1803.03211v1) — Arrival-time picks are where location errors start, and this paper shows a neural network trained on more than 230,000 earthquakes picking P and S arrivals\.
- 🕹 [NonLinLoc \(Anthony Lomax, GitHub\)](https://github.com/ut-beg-texnet/NonLinLoc) — Open code you can run that replaces a single best-fit location with a full probability cloud, so you can see what a linearised location hides\.

### Lesson 22: How does a beach ball tell you which way a fault slipped?
- ▶ [Focal Mechanisms Explained: What are those "beach balls"? \(IRIS\)](https://www.youtube.com/watch?v=MomVOkyDdLo) — This IRIS animation folds a sphere around the hypocentre into the familiar beach ball, and you watch normal, thrust and strike-slip faults turn into orange-slice and cat's-eye patterns\.
- 📄 [Focal Mechanisms\.\.\. or Beachballs \(USGS\)](https://www.usgs.gov/programs/earthquake-hazards/focal-mechanisms-or-beachballs) — A short official reference that addresses the nodal-plane ambiguity directly: every beach ball offers two possible faults, and other evidence has to decide which one slipped\.
- ▶ [Basic Geophysics: Fault Plane Solutions](https://www.youtube.com/watch?v=HX3Q5ljpEYQ) — A step-by-step walkthrough from compressional and dilatational first motions to a finished fault-plane solution\.

### Lesson 23: Why is a slipping fault equivalent to two pairs of forces, and what does a 3×3 tensor say about it?
- 📑 [MIT 12\.510 Introduction to Seismology, Lecture 18: The moment tensor](https://ocw.mit.edu/courses/12-510-introduction-to-seismology-spring-2010/4257bb07282512242970dfa6e98be218_lec18.pdf) — Open MIT lecture notes that derive the double couple and show that the P, T and null axes are the eigenvectors of the 3×3 moment tensor\.
- 🕹 [Global CMT Catalog Search](https://globalcmt.org/CMTsearch.html) — You can retrieve the actual moment tensor of any large earthquake since 1976 and sort faults by the plunge of their T and null axes yourself\.
- 📑 [Non-double-couple earthquakes 1\. Theory \(Julian, Miller & Foulger\)](https://www.usgs.gov/publications/non-double-couple-earthquakes-1-theory) — The classic review of what an earthquake that is not a simple shear slip looks like \(opening cracks, volume change, CLVD sources\), and why volcanoes produce such events\.
- 📑 [Apparent non-double-couple components as artifacts of moment tensor inversion](https://www.usgs.gov/publications/apparent-non-double-couple-components-artifacts-moment-tensor-inversion) — It argues that most non-double-couple components reported for ordinary earthquakes come from the inversion method rather than from real source physics\.

### Lesson 24: Why does seismic moment measure the physical size of an earthquake, and how is Mw built from it?
- ▶ [Moment Magnitude Explained—What Happened to the Richter Scale? \(IRIS\)](https://www.youtube.com/watch?v=HL3KGK5eqaw) — Shows how rigidity × fault area × slip became the standard measure of earthquake size, and why its constants were chosen so Mw agrees with Richter for small quakes\.
- ▶ [Earthquake Magnitude: Using pasta to understand magnitudes \(IRIS\)](https://www.youtube.com/watch?v=64Wzr2nFkUU) — Robert Butler snaps spaghetti to show the jump in energy between magnitude steps, which is hard to forget\.
- 📄 [Earthquake Magnitude, Energy Release, and Shaking Intensity \(USGS\)](https://www.usgs.gov/programs/earthquake-hazards/earthquake-magnitude-energy-release-and-shaking-intensity) — A clear official account of moment and energy scaling, including the warning that seismic moment has the units of energy but does not measure energy\.
- 📄 [Moment magnitude scale \(Wikipedia\)](https://en.wikipedia.org/wiki/Moment_magnitude_scale) — It covers the Hanks–Kanamori formula and explains how the 1960 Chile quake grew from Ms 8\.3 to Mw 9\.5 once size was measured by moment\.

### Lesson 25: Why are there so many magnitudes, and why is intensity a different quantity altogether?
- ▶ [Please Stop Saying 'Richter Scale' \(unless you really mean it\)](https://www.youtube.com/watch?v=xtZYKcOdJp0) — An entertaining case against the most misused term in earthquake news, which explains why ML, mb, Ms and Mw all exist\.
- ▶ [Earthquake Intensity—What controls the shaking you feel? \(IRIS\)](https://www.youtube.com/watch?v=BP7gKXLjqxk) — It shows why a single earthquake has one magnitude but many intensities, which depend on distance, depth and the ground beneath you\.
- 🕹 [Seismology Interactive Lecture: Magnitude \(University of Trieste\)](https://moodle2.units.it/pluginfile.php/818705/mod_resource/content/1/magnitude_7.html) — An interactive lecture where you can watch ML, mb and Ms saturate one after another as earthquakes get bigger\.
- 📄 [What is the difference between magnitude and intensity? \(USGS FAQ\)](https://www.usgs.gov/faqs/what-difference-between-magnitude-and-intensity-what-modified-mercalli-intensity-scale) — A short official explanation of the difference: magnitude is measured with instruments at the source, and Modified Mercalli intensity is rated from damage and from what people felt\.

### Lesson 26: What does the bend in a source spectrum tell you about the size of the rupture and its stress drop?
- 📑 [Resolution and uncertainties in estimates of earthquake stress drop and energy release \(Abercrombie, 2021\)](https://royalsocietypublishing.org/rsta/article/379/2196/20200131/41184/Resolution-and-uncertainties-in-estimates-of) — A leading stress-drop researcher shows that the number you get from a corner frequency can be wrong by a factor of 10, and that changes how much you trust every stress drop you see\.
- 📑 [Kaneko & Shearer \(2014\): Seismic source spectra and estimated stress drop from cohesive-zone models of circular subshear rupture](https://igppweb.ucsd.edu/~shearer/mahi/PDF/2014/kaneko_circular_2014.pdf) — It simulates ruptures on a computer and finds that the Brune and Madariaga models give stress drops 5\.5 times apart from the same spectrum, because any error in fc gets cubed\.
- 📑 [Brune \(1970\): Tectonic stress and the spectra of seismic shear waves from earthquakes](https://ui.adsabs.harvard.edu/abs/1970JGR....75.4997B/abstract) — This is where the ω⁻² model starts, and the abstract states its promise in one line: get stress drop and fault size from the shape of a spectrum\.
- 📄 [Beresnev: What we can and cannot learn about earthquake sources from the spectra of seismic waves](https://faculty.sites.iastate.edu/beresnev/files/inline-files/what_we_can_0.pdf) — A skeptic's view: it argues that source radius can't really be read off a corner frequency, which is a good test of what you just learned\.

### Lesson 27: Teach-back: why do ML, mb and Ms stop keeping pace with Mw for the biggest earthquakes?
- ▶ [Please Stop Saying 'Richter Scale' \(unless you really mean it\)](https://www.youtube.com/watch?v=xtZYKcOdJp0) — A myth-busting video built around the mistake you are about to explain, which makes it a good warm-up for the teach-back\.
- 📑 [Kanamori \(1977\): The energy release in great earthquakes](https://authors.library.caltech.edu/records/rrk02-vn009) — The paper that introduced Mw: once the rupture is longer than the 20-second surface waves Ms measures, Ms stops growing, which is how Chile 1960 went from Ms 8\.3 to Mw 9\.5\.

### Lesson 28: How did Tohoku 2011 slip about 50 m near the trench, and why does rupture direction change the shaking?
- ▶ [The Great Tōhoku-Oki Earthquake: Its Foreshock, Mainshock, and Aftershocks](https://www.youtube.com/watch?v=3r-JVx8yMpw) — An animation of the first six months of the sequence that shows where the plate boundary broke, which gives the slip models something to attach to\.
- 📑 [Large fault slip peaking at trench in the 2011 Tohoku-oki earthquake \(Sun et al\., 2017\)](https://pmc.ncbi.nlm.nih.gov/articles/PMC5241695/) — Seafloor surveys from before and after the quake show the fault slipped about 60 m right up to the trench, which goes against the old idea that shallow sediment can't host big earthquake slip\.
- 📄 [JAMSTEC press release: seafloor moved \~50 m east-southeast at the trench](https://www.jamstec.go.jp/e/about/press_release/20111202) — The research ship's own account of how comparing seafloor-depth surveys from 1999 and 2011 revealed a 50 m sideways and 7–10 m upward shift on the seafloor\.
- ▶ [USGS ShakeMovie: M6\.7 1994 Northridge simulation](https://www.usgs.gov/media/videos/shakemovie-computer-simulation-m67-1994-northridge-ca-earthquake) — In 32 seconds you see directivity: shaking piles up in the direction the rupture ran, which is why areas north of the fault were hit hardest\.

### Lesson 29: Review: from beach ball to stress drop — can you describe a quake completely?
- ▶ [Seismic Beachballs — Focal Mechanisms Explained](https://www.youtube.com/watch?v=5nGRs0GV-sc) — A quick check that you can still read strike-slip, normal and thrust from the shading of a beach ball before you move on to stress drop\.
- 🕹 [IRIS Special Event: Tohoku, Japan earthquake](https://ds.iris.edu/ds/nodes/dmc/specialevents/2011/03/11/tohoku-japan-earthquake/) — One page with a single real quake's back-projection animation, aftershock movie and slip model, so you can practise describing a quake from start to finish\.
- 🕹 [IRIS SourceTimeFunction data product](https://ds.iris.edu/ds/products/sourcetimefunction/) — Real source time functions for recent big quakes, where you can spot squeezed and stretched pulses that give away rupture direction, the finite-fault piece of the review\.

### Lesson 30: Why do faults store strain for centuries and then let it go in seconds?
- ▶ [IRIS: The Earthquake Machine — Modeling Earthquakes in the Classroom](https://www.youtube.com/watch?v=RvEGifbengI) — A block, sandpaper and a rubber band turn the seismic cycle into something you can watch: slow loading, sudden slip, and intervals between events that are never quite regular\.
- ▶ [IRIS: Subduction Zone — Simplified model of elastic rebound](https://www.iris.edu/hq/inclass/animation/subduction_zone_simplified_model_of_elastic_rebound) — Follow one GPS station as it creeps landward for centuries and then snaps seaward in seconds, Reid's elastic rebound idea in a single moving dot\.
- ▶ [IRIS/UNAVCO: Pacific Northwest vs Japan — Similar tectonic settings](https://www.iris.edu/hq/inclass/animation/pacific_northwest_vs_japan_similar_tectonic_settings) — Real GPS shows Japan's coast drifting west for years, then jumping east in 2011, and Cascadia is being loaded the same way right now\.
- ▶ [Caltech Tectonics Observatory: The earthquake cycle in the Los Angeles basin](https://www.tectonics.caltech.edu/outreach/animations/LABasin.html) — Compresses about 250 years of strain build-up and release under LA into one animation, so the plate-rate-to-recurrence arithmetic feels concrete\.

### Lesson 31: Why does friction drop once a fault starts sliding, and why does that matter for earthquakes?
- 📄 [Physics Today: The Physics of Earthquakes](https://physicstoday.aip.org/features/the-physics-of-earthquakes) — States the key rule directly: an earthquake happens only if friction drops fast enough as the fault slips, otherwise the fault just creeps\.
- ▶ [IRIS: Demo of the Earthquake Machine Model, Segments 3–6](https://www.youtube.com/watch?v=wnILc3NcAZ8) — Shows stick-slip on a tabletop: the block holds \(static friction\), lurches when the pull wins \(lower sliding friction\), and sticks again\.
- 📄 [Byerlee's law](https://en.wikipedia.org/wiki/Byerlee%27s_law) — The surprising lab result that almost every rock type, granite to sandstone, slides at about the same friction \(τ ≈ 0\.5 \+ 0\.6σn\) under deep-crust pressures\.
- 📄 [Brown University: Could geometry offer a new explanation for why earthquakes happen?](https://www.brown.edu/news/2024-06-05/earthquakes-fault-lines) — A 2024 Nature study argues that the geometry of a fault network, not just the friction law, decides between stick-slip and smooth creep, which is a good counterpoint to friction-only thinking\.

### Lesson 32: How can friction depend on how fast you slide and how long surfaces have touched?
- ▶ [Modeling Rate and State Friction with Python \(John Leeman, SciPy 2016\)](https://www.youtube.com/watch?v=ZDVxB2kgOao) — A rock-friction researcher builds the rate-and-state equations in code as he talks, so you can watch a, b and Dc change a simulated velocity step\. It is a conference talk, not a short explainer\.
- 📄 [UBC EOSC 256 lecture notes: Friction](https://www.eoas.ubc.ca/courses/eosc256/Mar_12_2012_friction.pdf) — In a few pages the whole law comes down to μ = μ₀ \+ \(a−b\)ln\(V/V₀\), and you can see that one small subtraction decides whether a fault weakens or strengthens as it speeds up\.
- 📄 [ICTP lecture slides on rate-and-state friction](https://indico.ictp.it/event/10219/session/57/contribution/141/material/slides/0.pdf) — The slides treat the direct effect and the evolution effect as two competing forces and show how 'static' and 'dynamic' friction come out of one law\.
- 📑 [arXiv preprint \(2024\) on the limits of the rate-and-state law](https://www.arxiv.org/pdf/2411.14660) — A recent challenge to the law you just learned: the authors argue its parameters have to be re-tuned for every lab or natural setting, so read it skeptically\.

### Lesson 33: Teach-back: two faults with the same velocity-weakening friction — why does only one of them produce earthquakes?
- ▶ [Stick-slip fault demonstration](https://www.youtube.com/watch?v=wDrJkUVrzv8) — Bricks pulled across a surface stick, load and then lurch, and that jerky motion is exactly the instability that a−b\<0 predicts\.
- ▶ [Earthquake Machine — Slow Slip, Time vs\. Strain](https://www.youtube.com/watch?v=sYaXGlwopiI) — Swap the sandpaper and the same block creeps instead of jumping, which shows that friction properties decide between an earthquake and creep\.
- 📑 [Stick-slip spring-slider study \(College of Wooster Junior IS, 2021\)](https://physics.wooster.edu/wp-content/uploads/2021/12/JuniorIS_2021_Stern.pdf) — An undergraduate works through the spring-slider and critical stiffness at a level you can follow from start to finish\. It is a good model for your own teach-back\.
- 📑 [Long Term Friction: from Stick-Slip to Stable Sliding](https://arxiv.org/pdf/cond-mat/0702393) — Lab data show the switch from stick-slip to stable sliding as driving speed, spring stiffness and normal load change, so you can test the k \< k\_c rule against experiments\.

### Lesson 34: How can a fault slip for weeks without anyone feeling it?
- 🕹 [Caltech Tectonics Observatory: Slow slip events and tremors beneath Cascadia](https://tectonics.caltech.edu/outreach/animations/SS_Cascadia.html) — The largest slow slips under Cascadia release strain equal to an M7\.5 earthquake, yet they make almost no seismic waves\.
- 📄 [OPB: Slow slip tremors in Oregon, Washington and California](https://www.opb.org/news/article/slow-slip-tremors-oregon-washington-california-cascadia-earthquake/) — Every 14 months or so the Pacific Northwest shifts about half an inch in a few days and nobody feels it\. This piece covers what scientists make of that\.
- 📑 [Laboratory observations of slow earthquakes and the spectrum of tectonic fault slip modes \(Leeman et al\. 2016\)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4821871/) — In the lab, tuning stiffness relative to the critical stiffness \(k/kc near 1\) gives a spectrum of slip speeds, including slow events, which makes the open-access paper a physical explanation of ETS\.

### Lesson 35: Can one earthquake push its neighbor closer to failure?
- ▶ [Earthquakes and Stress Transfer \(Ross Stein, Temblor\)](https://www.youtube.com/watch?v=DFQED5GqYsM) — One of the scientists who built Coulomb stress triggering explains how one rupture loads, or relieves, the faults around it\.
- 📄 [Ridgecrest earthquake shut down cross-fault aftershocks \(Temblor\)](https://temblor.net/temblor/ridgecrest-earthquake-shut-down-cross-fault-aftershocks-9249/) — A real stress shadow: the M7\.1 Ridgecrest quake seems to have stopped aftershocks on a fault it unloaded\. The same article admits that the Garlock aftershocks don't fit the model\.
- 📑 [Static stress changes and the triggering of earthquakes \(King, Stein & Lin 1994\)](https://www.usgs.gov/publications/static-stress-changes-and-triggering-earthquakes) — The founding paper: aftershocks cluster where Coulomb stress rose by just half a bar and become rare where it fell by the same amount\.
- ▶ [The dynamic Coulomb stresses transmitted by seismic wave propagation](https://www.youtube.com/watch?v=CDdHPDdPpYE) — An animation of the passing seismic waves from the 1944 M7\.2 North Anatolian earthquake shows that triggering isn't only about the permanent static stress left behind\.

### Lesson 36: Review: loading, friction, stability and triggering — what controls when and how a fault fails?
- ▶ [USGS: Elastic Rebound](https://www.usgs.gov/media/videos/elastic-rebound) — A short look back at Reid's 1906 idea, which every later concept in this unit builds on: bent rock snapping back\.
- 📄 [Caltech: Greater insight into earthquake cycles](https://eas.caltech.edu/news/greater-insight-into-earthquake-cycles) — Lapusta's group puts rate-and-state friction, earthquakes and aseismic slip on one simulated fault, which is this whole unit in a single model\.
- 📄 [Megathrust earthquakes impact surrounding seismicity for centuries \(Temblor\)](https://temblor.net/earthquake-insights/megathrust-earthquakes-impact-surrounding-seismicity-for-centuries-14194/) — Aftershocks die out over the high-slip core but carry on for a very long time in a stressed 'corona' around it, a pattern that tests everything from loading to triggering\.

### Lesson 37: Why are there about ten times more M5s than M6s, and can you measure that ratio yourself?
- ▶ [Geological Activity Explained 4: Why are most earthquakes small and only a few ones large?](https://www.youtube.com/watch?v=QEzFquHolWI) — It goes after the 'why' behind the power law rather than only stating the factor-of-ten rule, using examples from real fault zones\.
- 🕹 [SeismoStats notebook: estimating Mc and b-value](https://seismostats.readthedocs.io/latest/notebooks/manual.html) — Run it on the Swiss 2024 catalog: you choose a magnitude of completeness, apply the Aki-type estimator and get b ≈ 1\.06\.
- 📑 [Tinti & Gasperini \(2024\) on b-value estimation](https://cris.unibo.it/retrieve/f8f6a0d6-03be-413e-824d-ea23126faf15/125-Tinti_Gasperini_2024.pdf) — Aki's whole maximum-likelihood estimator is one line, b = 1/\(ln10·\(M̄ − Mc\)\), and this paper shows where it quietly goes wrong\.
- 📄 [UC Davis GEL 056: Earthquake Scaling Laws](https://geo.libretexts.org/Courses/University_of_California_Davis/GEL_056%3A_Introduction_to_Geophysics/Geophysics_is_everywhere_in_geology.../06%3A_Earthquakes/6.05%3A_Earthquake_Scaling_Laws) — A clear open textbook explanation of what a b above or below 1 says about a region's mix of small and large quakes\.

### Lesson 38: Why do aftershocks fade like 1/t, and what does the p-value tell you?
- ▶ [Foreshocks, Mainshocks, and Aftershocks](https://www.youtube.com/watch?v=I1GMKljMc8Y) — Before you fit any curve, it shows that 'mainshock' and 'aftershock' are labels we give afterwards, which is why the Omori and Båth statistics depend on how a sequence is defined\.
- 🕹 [IRIS Aftershocks data product \(sequence animations for large earthquakes\)](https://ds.iris.edu/ds/products/aftershocks) — Each large earthquake gets an animation of its first ten days, so you can watch the 1/t fade happen for real quakes instead of reading about it\.
- 📑 [Utsu, Ogata & Matsu'ura \(1995\), The Centenary of the Omori Formula for a Decay Law of Aftershock Activity](https://www.jstage.jst.go.jp/article/jpe1952/43/1/43_1_1/_article) — Utsu, the seismologist the law is named after, reviews 100 years of fits and explains why p varies from about 0\.9 to 1\.5 between sequences\.

### Lesson 39: Someone claims they can predict big earthquakes months ahead. How would you test them?
- ▶ [IRIS: Take 2 — Can Earthquakes Be Predicted? \(Part 1\)](https://iris.edu/hq/inclass/animation/take_2__can_earthquakes_be_predicted_part_1) — A short, clear animation from IRIS that separates the time-place-magnitude prediction nobody can make from the probabilistic forecast seismologists do make every day\.
- 📄 [USGS FAQ: Can you predict earthquakes?](https://www.usgs.gov/faqs/can-you-predict-earthquakes) — The USGS states plainly that no scientist has ever predicted a major earthquake and lists the three things a real prediction must name, which gives you a checklist for testing any claim\.
- 📄 [USGS Fact Sheet: Parkfield Earthquake Experiment](https://pubs.usgs.gov/fs/old.2002/fs049-02/) — The USGS account of the experiment set up around a famous forecast, written before the awaited quake arrived in September 2004\.
- 📄 [Bakun & Lindh 1985: The Parkfield earthquake prediction experiment \(USGS copy\)](https://earthquake.usgs.gov/learn/parkfield/bakunLindh85.html) — Two different numbers to keep apart: the original regression gives a 95% confidence interval for the predicted date, 1988\.0 ± 5\.2 \(hence “before 1993”\), while a separate long-term probability analysis gives 67% for the earthquake by spring 1993\.

### Lesson 40: If every earthquake can trigger others, how do you forecast the cascade?
- ▶ [How did it feel to forecast aftershocks during the Canterbury earthquake sequence?](https://www.youtube.com/watch?v=o3QnXhgD7Bw) — Seismologist Matt Gerstenberger talks about running cascade forecasts while Christchurch was still shaking and officials needed numbers for real decisions\.
- 📄 [USGS Aftershock Forecast Overview](https://earthquake.usgs.gov/data/oaf/overview.php) — It shows how an operational forecast reaches the public as a day, a week, a month and a year, with a plain-language commentary tab built for non-scientists\.
- 📑 [Helmstetter & Sornette, Importance of direct and indirect triggered seismicity](https://arxiv.org/pdf/physics/0303070) — Its surprising result is that most aftershocks are not triggered by the mainshock at all but by earlier aftershocks, and that is the branching cascade ETAS models\.
- 📑 [ICEF Report: Operational Earthquake Forecasting — State of Knowledge and Guidelines for Utilization](https://rischi.protezionecivile.gov.it/static/b263aeefdd6803efac719b5a4131b912/ICEF_FinalReport_enpdf.pdf) — An international commission wrote this after the deadly L'Aquila earthquake, to say how governments should and shouldn't use short-term forecasts\.

### Lesson 41: A published alert “predicted” the 2019 Ridgecrest earthquakes. What can its record show against a Poisson null and a clustering forecast?
- 📑 [Elshin & Tronin 2021 (arXiv:2104.09458)](https://arxiv.org/abs/2104.09458) — The claim under test. Figure 5 holds the 30 April 2019 Southern California alert that this lesson scores; the excerpt is frozen in teacher.md.
- 📄 [USGS FDSN event web service](https://earthquake.usgs.gov/fdsnws/event/1/) — The count and list queries behind the frozen catalog numbers, so the student can re-run them.
- 📄 [Reasenberg & Jones 1989 (USGS publication page)](https://www.usgs.gov/publications/earthquake-hazard-after-a-mainshock-california) — The published clustering forecast used as the post-M6.4 baseline.
- 📄 [USGS aftershock forecast overview](https://earthquake.usgs.gov/data/oaf/overview.php) — How the USGS turns such models into operational forecasts today.

### Lesson 42: How did Oklahoma become one of the most seismically active places in the US?
- ▶ [Induced Seismicity – The Oklahoma Story](https://www.youtube.com/watch?v=HRzp8nKnDqc) — It tells how a state with almost no earthquakes came to have more felt quakes than California, and why the cause was wastewater disposal rather than fracking itself\.
- 📄 [USGS: Myths and Misconceptions About Induced Earthquakes](https://www.usgs.gov/programs/earthquake-hazards/myths-and-misconceptions-about-induced-earthquakes) — Several 'facts' you probably believe are wrong here: only 1–2% of Oklahoma's quakes are linked to fracking, and quakes can strike 10\+ miles from the well\.
- 📄 [Stanford: Number of manmade earthquakes in Oklahoma declining, but risk remains high](https://news.stanford.edu/stories/2016/11/number-manmade-earthquakes-oklahoma-declining-risk-remains-high) — It shows the natural experiment: regulators cut injection volumes by about 40%, and the earthquake rate fell months later, the delay you'd expect from pore pressure diffusing outward\.
- 📑 [Langenbruch et al\., Physics-based forecasting of man-made earthquake hazards in Oklahoma and Kansas](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6158231/) — An open-access paper that turns injection volumes into pore-pressure maps and then into earthquake forecasts, which is the physics behind a traffic-light protocol\.

### Lesson 43: Review: what can statistics say about the next earthquake, and what can't it say?
- 📄 [The Conversation: What we can and \(still\) can't predict about earthquakes](https://theconversation.com/what-we-can-and-still-cant-predict-about-earthquakes-245456) — A short, current list of what works \(decades-long odds, aftershock forecasts, early warning\) and what still fails \(the date of the next big one\)\.
- 📄 [International collaboration studies the predictability of earthquakes \(CSEP\)](https://www.preventionweb.net/es/node/24848) — It explains how the field stopped arguing and started scoring: 400\+ forecast models tested prospectively against earthquakes that had not happened yet\.

### Lesson 44: How do engineers predict shaking at a site from a magnitude and a distance?
- ▶ [PSHA primer: Ground motion models](https://www.youtube.com/watch?v=J_zW-GUnjwQ) — Part of the 'PSHA primer' series that accompanies the textbook Seismic Hazard and Risk Analysis; it explains why a ground-motion model predicts a full probability distribution of shaking, with σ as important as the median\.
- ▶ [Engineers Are Using This Simple Curve to Predict Earthquake Destruction](https://www.youtube.com/watch?v=IUVJXFPg2io) — A general-audience take on the response spectrum, showing why a 10-storey building and a 2-storey house 'feel' the same earthquake completely differently\.
- 📑 [The Interface Between Empirical and Simulation-Based Ground-Motion Models](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7327539/) — An open-access look at where regression on recorded data runs out \(big quakes at close distances\) and physics simulations have to fill the gap\.

### Lesson 45: Why did Mexico City suffer so badly in 1985 from an earthquake about 350 km away?
- ▶ [Why Mexico City is vulnerable to earthquakes](https://www.youtube.com/watch?v=tVgCiyf7p4Q) — The city sits on a dried-up lake, and that one fact explains why a quake on the coast can flatten buildings hundreds of kilometres inland\.
- 📄 [Mexico City 1985 \(Berkeley Seismo Blog\)](https://earthquakes.berkeley.edu/blog/2008/09/19/mexico-city-1985.html) — Seismologists explain why the old lake-bed sediments amplified the shaking, and why the soil can also lose its strength and behave like a liquid\.
- 📑 [Long Duration of Ground Motion in the Paradigmatic Valley of Mexico](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5146958/) — On the lake bed the shaking can last more than three minutes, and this open-access paper shows that the cause is still an open research question\.
- 📑 [2025 EERI LFE Travel Study — Mexico: Lessons in soft soils, subsidence, and site effects](https://arxiv.org/pdf/2510.00390) — A recent field report covering lake-bed clays with very low shear-wave speeds, up to 10 m of subsidence, and building foundations designed to float on the soft ground\.

### Lesson 46: How do you combine every possible earthquake into one probability of exceeding a shaking level?
- ▶ [Probabilistic Seismic Hazard Analysis \(PSHA\) — An Introduction \(Fawad Najam\)](https://m.youtube.com/watch?v=h2sRVRrxwXs) — A lecture that builds up the idea of adding together every possible earthquake into one probability, with the slides linked so you can follow along\.
- 📄 [What is earthquake hazard? \(USGS Earthquake Hazards 101\)](https://www.usgs.gov/programs/earthquake-hazards/science/earthquake-hazards-101-basics) — It traces how the national hazard maps everyone quotes come from hazard curves, which are the thing this lesson teaches you to build\.
- 📑 [Jack Baker — An Introduction to Probabilistic Seismic Hazard Analysis \(2015 white paper\)](https://www.jackwbaker.com/Publications/Baker_(2015)_Intro_to_PSHA.pdf) — This is the free tutorial most engineers learn PSHA from, and it moves from intuition to the full hazard integral one step at a time\.
- 📄 [Probabilistic Seismic Hazards Assessment \(California Geological Survey\)](https://www.conservation.ca.gov/cgs/pages/psha/shaking-assessment.aspx) — It shows that the familiar '10% in 50 years' design level is just one point read off a hazard curve\.

### Lesson 47: Teach-back: build a hazard curve from scratch and explain each term
- ▶ [Probabilistic Seismic Hazard Analysis \(PSHA\) — The Process \(Fawad Najam\)](https://www.youtube.com/watch?v=OS7_LPNCeYk) — It goes through the calculation in order \(sources, recurrence, ground motion, summation\), which is the order you will follow to build your own curve\.
- 📑 [Jack Baker — Introduction to PSHA \(v1\.3, 2008\)](https://www.jackwbaker.com/Publications/Baker_(2008)_Intro_to_PSHA_v1_3.pdf) — The worked example with one fault and Gutenberg–Richter recurrence is small enough to redo by hand or in a spreadsheet and check your numbers against\.
- 🕹 [USGS Earthquake Hazard Toolbox](https://earthquake.usgs.gov/nshmp/) — Once your toy curve is built, you can compare it with a real USGS hazard curve and disaggregation for any US site\.

### Lesson 48: Do hazard maps fail, and is low hazard the same as low risk?
- 📑 [Stein, Geller & Liu — Why earthquake hazard maps often fail and what to do about it](https://sites.northwestern.edu/sethstein/files/2017/05/mapfailure-2ki42h7.pdf) — Tohoku, Haiti and Wenchuan all struck places the maps rated as fairly safe, and this paper argues that the cause is the mapmakers' assumptions rather than bad luck\.
- 📑 [Have recent earthquakes exposed flaws in or misunderstandings of PSHA? \(USGS\)](https://pubs.usgs.gov/publication/70192319) — The USGS reply to the critics: read it next to Stein to decide for yourself whether the maps failed or were misunderstood\.
- 📑 [Insights into earthquake hazard map performance from shaking history simulations](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5789888/) — It asks how you could tell whether a map is 'wrong' when the events it predicts happen once in hundreds of years, and answers with simulated shaking histories\.
- 📄 [Why Haiti Suffered More Than Chile \(Columbia State of the Planet\)](https://news.climate.columbia.edu/2010/03/02/why-haiti-suffered-more-than-chile/) — Chile's M8\.8 killed hundreds and Haiti's M7\.0 killed hundreds of thousands, a stark case that risk depends on exposure and vulnerability as well as on hazard\.
- ▶ [CEEN 545 Lecture 8 \(Part 1\) — Seismic Hazard Analysis](https://www.youtube.com/watch?v=4fk5zwAMR7c) — A clear comparison of deterministic 'design for the worst plausible scenario' thinking with probabilistic thinking, the two sides of the critique\.

### Lesson 49: How does seafloor slip become a wave that crosses an ocean at jet speed?
- ▶ [How tsunamis work — Alex Gendler \(TED-Ed\)](https://www.youtube.com/watch?v=Wx9vPv-T51I) — In a few animated minutes it shows why a wave you would not notice from a ship becomes a wall of water at the coast\.
- 📄 [Tsunami Propagation \(NOAA JetStream\)](https://noaa.gov/jetstream/tsunamis/tsunami-propagation) — With √\(gh\) you can work out for yourself that a tsunami crosses the deep ocean at airliner speed and slows sharply near shore\.
- 🕹 [NOAA Center for Tsunami Research — 11 March 2011 Honshu tsunami](https://nctr.pmel.noaa.gov/honshu20110311/) — Watch the 2011 tsunami cross the Pacific, and see the model fitted to two DART buoys in near real time, which is how a modern warning works\.
- 🕹 [Japan Tsunami: Wave Propagation — March 11, 2011 \(Science On a Sphere\)](https://sos.noaa.gov/catalog/datasets/japan-tsunami-wave-propagation-march-11-2011/) — Follow the wave as it reaches Hawaii after about 8 hours and the US West Coast after about 9\.5, with the DART buoys marked along the route\.

### Lesson 50: Review: from source to site to society — where does the uncertainty pile up?
- ▶ [ASCR Discovery — Southern California earthquake simulation](https://www.youtube.com/watch?v=1em1SzLulag) — A supercomputer simulation shows seismic waves becoming trapped in the Los Angeles basins and growing there, which is source, path and site uncertainty you can watch\.
- 📑 [Aldama-Bustos & Douglas — Epistemic uncertainty in 30 PSHAs \(Seismica, open access\)](https://seismica.library.mcgill.ca/article/download/1866/3826/35542) — Thirty real hazard studies compared side by side show how widely experts disagree, and which step in the chain contributes most of that spread\.
- 📑 [Ground-motion logic tree for the 2020 European Seismic Hazard Model \(NHESS\)](https://nhess.copernicus.org/articles/24/1795/2024/) — See how a continental hazard model turns 'we don't know which ground-motion model is right' into explicit branches with weights\.
- 📑 [Long Duration of Ground Motion in the Paradigmatic Valley of Mexico](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5146958/) — A good capstone for the unit: even the best-studied basin on Earth still has shaking behaviour that current models cannot fully explain\.

### Lesson 51: How do you do seismology on Mars, the Sun, and Jupiter?
- ▶ [First Likely Marsquake Heard by NASA's InSight \(NASA JPL\)](https://www.youtube.com/watch?v=DLBP-5KoSCc) — You hear the first likely marsquake recorded by InSight \(Apollo seismometers had recorded moonquakes decades earlier\), sped up 60 times, along with Martian wind and the lander's own arm, which shows how noisy data from a single station is\.
- 📄 [NASA's InSight Study Provides Clearest Look Ever at Martian Core](https://www.jpl.nasa.gov/news/nasa-insight-study-provides-clearest-look-ever-at-martian-core/) — Two quakes on the far side of Mars sent waves straight through its core, the first seismic waves ever seen inside another planet's core, and InSight recorded them with one seismometer\.
- ▶ [Listen to the Sun like never before](https://www.youtube.com/watch?v=OtU1fY057P0) — A NASA heliophysicist explains why the Sun is the loudest object in the solar system, and how its trapped sound waves let us see inside it, which no telescope can\.
- 📄 [Cosmic quiver: Saturn's vibrations create spirals in rings](https://news.cornell.edu/index%2Ephp/node/281953) — Saturn has no surface to put a seismometer on, so astronomers used its rings as one: vibrations inside the planet carve spiral waves into the C ring\.

### Lesson 52: Capstone A: can you derive P and S speeds from the equation of motion and invert a travel-time slope at a turning point?
- ▶ [Seismic Waves—P- and S-wave particle motion and relative wave-front speeds \(IRIS\)](https://youtube.com/watch?pp=0gcJCdgAo7VqN5tD&v=Y5xbgsPVfsA) — Watching how the particles move in a P wave and in an S wave shows why the bulk and shear moduli set two different speeds, and why S waves can't cross a liquid\.
- 📑 [Igel \(LMU Munich\): Ray theory, travel times and the Wiechert–Herglotz problem \(lecture notes\)](https://www.geophysik.uni-muenchen.de/~igel/Lectures/Sedi/sedi_ray.pdf) — Short lecture notes that go from the ray parameter to the Wiechert–Herglotz inversion, the 1907 method that first turned travel-time curves into a velocity profile of the Earth\.

### Lesson 53: Capstone B: can you undo a wave’s amplitude loss and say what a receiver function, a splitting measurement and a tomographic image really resolve?
- 📄 [Seismic attenuation (SEG Wiki)](https://wiki.seg.org/wiki/Seismic_attenuation) — Separates geometric spreading, intrinsic loss and scattering, the distinction behind the amplitude correction item.
- ▶ [Seismic Tomography \(CT scan as analogy\), IRIS](https://iris.edu/hq/inclass/animation/179) — In under three minutes, the comparison with a hospital CT scan shows why the regions that rays cross from many directions are imaged sharply and the regions few rays reach stay blurry\.

### Lesson 54: Capstone C: can you locate an earthquake from several stations with an error bar and read its fault motion?
- 📄 [Determining the Depth of an Earthquake (USGS)](https://www.usgs.gov/programs/earthquake-hazards/determining-depth-earthquake) — Why depth is the least-constrained coordinate in a location.
- ▶ [Seismic Beachballs - Focal Mechanisms Explained](https://www.youtube.com/watch?v=5nGRs0GV-sc) — Once you can read the shaded quadrants, one glance at a beachball tells you whether a quake was thrust, normal or strike-slip, and why the fault plane itself is ambiguous\.

### Lesson 55: Capstone D: can you read a corner frequency off a spectrum, size the earthquake, and explain which magnitudes stop keeping pace?
- 📄 [JMA: Lessons Learned from the 2011 Tohoku Tsunami and Improvements \(brochure\)](https://www.data.jma.go.jp/eqev/data/en/tsunami/LessonsLearned_Improvements_brochure.pdf) — Japan's own account of how a saturated first magnitude of 7\.9, for a quake later sized at about 9\.0, led to tsunami warnings of only 3–6 m, and what it changed afterwards\.

### Lesson 56: Capstone E: can you say whether a fault will slip unstably or slowly, what tremor tells you, and read its catalog statistics?
- 📑 [Static stress changes and the triggering of earthquakes (King, Stein and Lin 1994)](https://www.usgs.gov/publications/static-stress-changes-and-triggering-earthquakes) — The source for the Coulomb stress change item.
- 📑 [The Centenary of the Omori Formula (Utsu, Ogata and Matsuura 1995)](https://www.jstage.jst.go.jp/article/jpe1952/43/1/43_1_1/_article) — A review of the aftershock decay law used in the Omori item.

### Lesson 57: Capstone F: can you build a hazard-curve point, say what it cannot tell you about risk, and score a published prediction?
- ▶ [Why We Can't Predict Earthquakes](https://www.youtube.com/watch?v=MRoCsb9qcyQ) — A useful foil for the prediction-versus-forecasting criterion: check its argument against the ETAS and probabilistic hazard thinking you have just learned\.
