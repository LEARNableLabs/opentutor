# Seismology: Domain Teaching Config

## Exercise Types
- **Derivations:** elastic wave equation from momentum balance and Hooke's law; P and S speeds; ray parameter; Herglotz–Wiechert; stability condition from rate-and-state friction. Expected at difficulty 4–5.
- **Data tasks** (L6, L9 and L38 need a runnable environment to pass; Python with NumPy, pandas and Matplotlib; ObsPy only for the optional live path in L6; every assessed task runs on data frozen in this file; starter code, data and answer keys under "Data Tasks" below; time budgets under "Pacing"):
  - L6: remove the instrument response from a frozen three-component record and pick P and S
  - L8: forward quadrature of Δ(p) and T(p) for a ray in a spherical Earth, then a tabulated triplication
  - L9: recover v(r) from p(Δ) by Herglotz–Wiechert
  - L13: toy 2-D straight-ray checkerboard inversion showing smearing
  - L18: locate an event from supplied picks, map the misfit surface and its approximate confidence region
  - L26: fit a Brune ω⁻² corner frequency to a prepared spectrum and compute stress drop
  - L37: maximum-likelihood b-value fit (Aki 1965) to a frozen Ridgecrest table, with the completeness magnitude chosen and justified
  - L38: Omori–Utsu p- and c-value fit to frozen Ridgecrest time bins
  - L47: toy PSHA hazard curve from Gutenberg–Richter recurrence and a ground-motion model, and its 475-year value
- **Hand calculation with a frozen record:** L41 scores a published alert against a Poisson null and a clustering forecast.
- **Plot interpretation:** seismograms, travel-time curves, focal spheres, source spectra, splitting measurements, receiver functions, hazard curves.
- **Debates:** prediction claims (L39) and PSHA critique (L48). Free-text argument, with both sides citing primary literature. Grade on evidence, testability, comparison with a null forecast and stated uncertainty, not on which side is taken. L41 then scores one documented claim numerically.
- **Teach-backs** (L10, L27, L33, L47): consolidation only, never new material. Required answers are in "Lesson Notes" (L27, L33), the L10 section under "Data Tasks" and the L47 data task.
- **Capstones** (L52–L57): one targeted item per exit criterion, two criteria per lesson, in order (L52: 1–2; L53: 3–4; L54: 5–6; L55: 7–8; L56: 9–10; L57: 11–12). Where a criterion needs a lab-sized task (numerical inversion, a real-catalog fit, a full claim evaluation), the capstone item is a short check and the criterion is evidenced by the named lab pass in "Criterion Evidence Map". Items and answer keys under "Capstone Items" below.

## Exercise Format Preference
Mixed. Multiple choice for vocabulary and recognition; free text for derivations and critiques; code for the data tasks. Pair each lesson's physical picture with its governing equation.

## Resource Types
- Textbooks for derivations (Aki and Richards, Shearer, Stein and Wysession, Lay and Wallace, Scholz)
- Primary papers for sources, statistics and contested questions
- Real waveforms and catalogs
- Software documentation (ObsPy, NonLinLoc, OpenQuake)
- Wave-propagation animations, linked only once the exact page is verified
- Cite only entries in resources.md; never invent chapter numbers

## Difficulty Curve
- Module 1 starts at 2–3: instrument response, elasticity and waves gate everything that reads a seismogram.
- Peaks of 4–5 at L9 (Herglotz–Wiechert), L13 (inverse problems), L23 (moment tensors), L26 (source spectra), L32 (rate-and-state), L40 (ETAS) and L46 (PSHA). A teach-back, review or applied lesson follows each peak (L41 applies L39–L40).
- Key gates: wave equation before ray theory; ray geometry and forward travel times (L8) before inversion (L9); travel times before location; M0, the amplitude magnitudes and corner frequency before saturation; rate-and-state stability before slow slip; Gutenberg–Richter before PSHA.
- Every module closes with a review (L7, L16, L21, L29, L36, L43, L50). Capstones (L52–L57) are difficulty 4.

## Pacing
A lesson is the assessed work, not the script's run time. Do setup (installing packages, downloading a catalog, opening the frozen tables) before the lesson starts, untimed. Budget the assessed part as follows; a lesson may run over two sittings if the student prefers.
- Concept mini-lessons, teach-backs and reviews: 10–15 minutes.
- L9, L13: 15–20 minutes (one blank step, one table or plot, one interpretation question).
- L8, L26: 20–30 minutes (the blank step and its table, plus the triplication table in L8 or the scaling step in L26).
- L6, L18, L47: 20–30 minutes (response removal or grid search, a plot or table, picks or a read-off value, and interpretation).
- L37, L38: 25–35 minutes each (choose a cutoff, fit, compare with the keyed table, explain).
- L39 (test design) and L41 (claim scoring): 25–35 minutes each, because they include reading a source excerpt and a follow-up calculation.
- Capstones (two multipart items each): L52 25–35 minutes; L53 30–40; L54 25–35; L55 20–30; L56 25–35; L57 35–45. These assume the named lab passes are already done.
Writing any data task from scratch instead of filling the blank adds about 15–20 minutes; say so first.

## Domain Hooks
- A single three-component record carries information about the source, the path and the instrument.
- The core was mapped from waves that failed to arrive where expected, and Lehmann inferred an inner core from faint arrivals.
- Seafloor geodesy showed very large near-trench displacement in the 2011 Tohoku earthquake.
- Faults can slip slowly over days to weeks, accompanied by tremor.
- Early warning exploits the speed of electronic signals relative to seismic waves.
- Mexico City in 1985: strong damage far from the source because of basin sediments.
- Normal-mode physics extends to the Sun, stars and planets.

## Common Failure Modes
- Treating a raw seismogram as ground motion without removing instrument response.
- Confusing particle velocity with wave speed.
- Assuming density alone raises wave speed; speed depends on moduli divided by density.
- Mixing geometric spreading with intrinsic attenuation; using body-wave spreading for surface waves.
- Applying Herglotz–Wiechert across a low-velocity zone, where its assumptions fail.
- Reading tomographic colours as truth without resolution tests; assuming a good checkerboard result guarantees accuracy.
- Saying Lehmann proved the inner core solid. She inferred its existence in 1936; solidity was argued later and supported by normal modes.
- Ignoring the trade-off between depth and origin time, or quoting a location without uncertainty.
- Calling a Δχ² cutoff region a probability cloud. It is an approximate joint confidence region under the stated model; a probability statement needs a prior and a normalized posterior.
- Expecting a focal mechanism alone to identify which nodal plane is the fault.
- Confusing magnitude with intensity; treating all magnitude scales as interchangeable.
- Forgetting that stress drop depends strongly on corner frequency (cubed) and on the assumed source model.
- Saying a magnitude saturates because its measurement period is long compared with 1/fc. It is the reverse: the scale loses sensitivity when its measurement frequency is above fc (period shorter than 1/fc).
- Saying an amplitude magnitude stops growing the moment fc crosses its band. In a constant-stress-drop Brune model the fixed-frequency amplitude above fc still grows, as M0^(1/3); the observed plateaus are empirical.
- Reading velocity-weakening friction (a−b < 0) as sufficient for instability; stiffness relative to the critical stiffness also matters.
- Treating slow slip and tremor as the same measurement: slow slip is geodetic (GNSS displacement), tremor is seismic (seismometer records).
- Treating a positive Coulomb stress change as a guarantee of triggering.
- Fitting b-values below the completeness magnitude or by least squares on cumulative counts.
- Confusing deterministic prediction with probabilistic forecasting; judging a claim without a null model or false-alarm rate.
- Counting a reported success as evidence of skill without the full list of alarms issued in advance.
- Reading a 475-year return period as a schedule; it corresponds to about 10% exceedance probability in 50 years under a Poisson assumption.
- Equating hazard with risk. Risk combines hazard, exposure and vulnerability over the whole hazard curve; one exceedance rate cannot rank losses.
- Assuming every large earthquake produces a large tsunami.

## Vocabulary
- **Use freely** (listed as prerequisites): tensor, eigenvalue, PDE, Fourier spectrum, convolution, likelihood, Poisson process.
- **Define on first use:** Lamé parameters, ray parameter, Q, corner frequency, seismic moment, moment tensor, double couple, nodal plane, stress drop, rate-and-state variables, critical stiffness, Coulomb failure stress, completeness magnitude, branching ratio, ground-motion model, exceedance probability, probability gain, receiver function, shear-wave splitting.
- **Use with care:** 'prediction' (specified time, place and size) versus 'forecast' (probabilities); 'Richter scale' (say ML or Mw as appropriate); 'overdue' (avoid unless a recurrence model is stated); 'hazard' versus 'risk'; 'probability cloud' (only for a normalized posterior).

## Debate Source Pairs
- **L39:** the claim is Elshin & Tronin 2021. Against deterministic prediction: Geller et al. 1997. Scoring: Schorlemmer et al. 2007 test likelihood forecasts against observations and against each other. Parkfield: Bakun et al. 2005. A passing test plan names time, region and magnitude windows in advance, a null model, hits, misses and false alarms. L41 applies this plan to the paper's own Ridgecrest alert.
- **L48:** critique: Stein, Geller & Liu 2012. Defence: Hanks, Beroza & Toda 2012, who argue that critics have confused earthquake-occurrence observations with ground-motion hazard calculations, and that discarding PSHA would have important consequences for risk analysis and design. Frankel 2013 is a published comment on Stein et al.; its text was not read when this course was revised, so do not attribute specific arguments to it without reading it. Grade whether the student separates "an earthquake occurred" from "a mapped ground-motion level was exceeded more often than stated", and separates hazard from risk.

## Lesson Notes
Content the lessons must teach before the exercises that use it. Keys are checked numbers. Notes for L3, L8–L10, L34, L40, L46 and L48 are in that lesson's section under "Data Tasks", which is delivered with the lesson.

- **L4 (dispersion).** Teach dispersion as speed depending on period, and say which speed: phase velocity (a crest) or group velocity (the energy envelope). The familiar case, long periods arriving first, is an example: in many continental structures fundamental-mode group velocity rises with period because longer periods sample deeper, faster rock. It is not a rule for every mode and structure. The linked IRIS Nepal animation labels the event with a 2016 date in its page address; the M7.8 Gorkha earthquake occurred on 25 April 2015 (USGS event us20002926). Say so if the student opens it.
- **L5 (spreading and Q).** Spreading laws are idealized: 1/r for a spherical body-wave front in a uniform whole space, 1/√r for a cylindrical surface-wave front on a flat half-space, both far from the source; real Earth structure bends rays and changes both. The forward attenuation factor is e^(−πft/Q) (t = travel time); to correct an observed amplitude for loss, multiply by its reciprocal e^(+πft/Q). Example: 1.00 at 100 km to 400 km, f = 2 Hz, Q = 200, β = 3.5 km/s: Δt = 85.7 s, spreading factor 0.25, forward Q factor 0.068, predicted amplitude 0.017; the corrections are ×4 and ×14.8.
- **L14 (receiver functions), worked example to show before L53.** A Ps conversion arrives t = 4.0 s after P; α = 6.5 km/s, β = 3.75 km/s, p = 0.06 s/km. The Ps and P paths differ only in the layer, so t = H(√(1/β² − p²) − √(1/α² − p²)) = H(0.25983 − 0.14166). H = 4.0/0.11817 = 33.9 km. Stress that H trades off against the assumed velocities (the H–κ ambiguity).
- **L15 (splitting), worked example.** A shear wave crossing an anisotropic layer of thickness L with fractional S-speed difference k splits into fast and slow waves; delay δt ≈ L·k/β. With δt = 1.2 s, β = 4.5 km/s and k = 0.04, L ≈ 135 km. In olivine-rich mantle deformed in simple shear, the fast polarization direction tends to align with the shear (flow) direction, but fabric type, water and stress can change this, so a fast direction is evidence for, not proof of, a flow direction.
- **L18 (location uncertainty).** The data task computes χ² on a grid with t0 solved at each node. The set Δχ² ≤ 3.53 is an approximate 68% joint confidence region for the three position parameters, valid if pick errors are Gaussian with the stated σ and the velocity model is exact; in this small nonlinear problem it is not an ellipsoid. Its min/max are projected coordinate bounds. A linearized (Geiger) error ellipsoid approximates this region near the best point. A probability cloud requires a prior; with a uniform prior on the grid, exp(−χ²/2) normalized over nodes is a grid posterior (optional extension in the task).
- **L25 (magnitudes).** ML (Richter 1935) is the log of the maximum amplitude on a Wood–Anderson torsion seismometer (natural period 0.8 s; the IASPEI standard uses magnification 2080), plus a distance correction calibrated for southern California at local distances; other regions need their own correction. mb uses P-wave amplitude and period near 1 s at teleseismic distances. Ms uses Rayleigh waves near 20 s period at 20–160°. Each scale has its own band and calibration, so they agree only over limited ranges and differ systematically from Mw, which comes from M0 (Bormann & Dewey, IS 3.3).
- **L26 (spectrum).** The frozen spectrum is a source spectrum: path effects (spreading, Q, site) have already been removed, or are assumed absent, so its shape is the Brune ω⁻² form. Say this before the fit. After the fit, teach the scaling that L27 consolidates (worked step in the L26 data task).
- **L27 (teach-back, saturation).** Required answer: in a Brune ω⁻² spectrum the amplitude is flat (∝ M0) below fc and falls as f⁻² above. Magnitudes measured at a fixed frequency above fc lose sensitivity: at constant stress drop fc ∝ M0^(−1/3), so the amplitude ∝ M0·fc² ∝ M0^(1/3), and the magnitude grows about half as fast as Mw. As ruptures grow, fc drops below the band; it passes the short-period bands of mb and ML at smaller sizes than the 20 s band of Ms, so mb and ML fall behind Mw first. The observed plateaus (mb and ML stop rising in the 6–7 range, Ms around 8; Kanamori 1983) are empirical and also reflect short measurement windows and finite rupture duration. Mw uses the low-frequency plateau (M0) and does not saturate. Reject "the period is longer than 1/fc" (reversed) and "the amplitude stops growing as soon as fc crosses the band" (too categorical).
- **L32 (rate and state).** Teach, in order: the friction law μ = μ0 + a ln(V/V0) + b ln(V0θ/Dc); the steady state θss = Dc/V, giving μss = μ0 + (a − b) ln(V/V0), so a − b < 0 is velocity weakening; then the spring-slider: a slider loaded through a spring of stiffness k is unstable to small perturbations only if k < kc = σn(b − a)/Dc (Ruina 1983). With a − b > 0, kc < 0 and sliding is stable for any k.
- **L33 (teach-back).** Pose two sliders with the same friction, a = 0.010, b = 0.014, σn = 50 MPa, Dc = 0.01 m, so kc = 20 MPa/m. Slider A has k = 10 MPa/m, slider B k = 40 MPa/m. Required: A (k/kc = 0.5) produces stick-slip; B (k/kc = 2) slides stably under small perturbations, though a large enough perturbation can still destabilize it; a third slider with a = 0.014, b = 0.010 is stable for any k. Pass: kc computed, both verdicts with the reason, and the statement that a − b < 0 is necessary, not sufficient.
- **L40 (ETAS assumptions).** In the standard ETAS formulation used here, background and triggered events are assumed to share one G–R magnitude distribution, and each event's expected number of direct offspring grows with its magnitude (productivity ∝ 10^(α(M − Mmin))). These are model assumptions, not established facts. ETAS is a statistical triggering kernel; it does not compute Coulomb stress changes, although Coulomb stress transfer (L35) is one physical explanation for triggering.
- **L46 (PSHA, worked term).** From cumulative G–R to bin rates: λ(bin) = N(M_lo) − N(M_hi). With the L47 model (N(≥5) = 0.2 per year, b = 1, truncated at 7.5): N(6.0) = 0.01943, N(6.5) = 0.00571, so the 6.0–6.5 bin rate is 0.01372 per year. At the bin centre 6.25 and R = 20 km, ln PGA median = −3 + 6.25 − 1.5 ln 30 = −1.852 (0.157 g). For x = 0.2 g, z = (ln 0.2 + 1.852)/0.6 = 0.404, P(PGA > 0.2 g) = 0.343, and the term is 0.01372 × 0.343 = 0.00471 per year. The five terms at 0.2 g are 0.00263, 0.00469, 0.00471, 0.00289, 0.00123; their sum, 0.01615, is the hazard at 0.2 g.

## Data Tasks
Give the student the starter code with the line marked `BLANK` left empty; the line shown after `# key:` is the answer and must be removed before sharing.

L6, L9 and L38 require a runnable environment (the student's own is enough): response removal, subsecond picks, a numerical inversion and a grid fit cannot be shown from a summary table or one hand calculation. Without one, their tables may be used for discussion, but the lesson does not pass and criteria 2 and 10 stay open. For the other data tasks, if the platform cannot run code, give the data table; hand work passes only if it produces everything the lesson's Pass line asks for. If it cannot show a plot, print the plotted values as a table and ask the same question about the table. Answer keys were recomputed independently (JavaScript) from the data shown here; the Python starter code has not been executed, so fix any syntax problem without changing data or keys.

### L3: wave-equation derivation (teach before L52)
- **L3 (derivation).** Teach the step L52 item 1(a) assesses: momentum balance ρ ∂²uᵢ/∂t² = ∂ⱼσᵢⱼ (no body force) with σᵢⱼ = λδᵢⱼ ∂ₖuₖ + μ(∂ᵢuⱼ + ∂ⱼuᵢ); for uniform λ and μ, substitute and use ∇²u = ∇(∇·u) − ∇×(∇×u). Then take the divergence and curl.

### L6: remove the response, pick P and S (frozen three-component record)
**Assessed path (frozen synthetic record; deterministic, no random numbers).** The code below is the record: running it produces the raw counts on Z, N and E that the student works from. Response metadata: a 1 Hz velocity sensor, damping h = 0.707, poles −4.442 ± 4.443i rad/s, a double zero at 0, gain G = 500 counts per µm/s at high frequency. Sampling 20 Hz, 60 s.
```python
import numpy as np, matplotlib.pyplot as plt
fs, n = 20, 1200; t = np.arange(n)/fs
def w(s, f, tau): return np.where(s >= 0, np.sin(2*np.pi*f*s)*np.exp(-s/tau), 0.0)
amp = {"Z": (1.0, 0.3), "N": (0.6, 1.5), "E": (0.3, 3.0)}; ph = {"Z": 0.0, "N": 0.7, "E": 1.4}
G, f0, h = 500.0, 1.0, 0.707
f = np.fft.rfftfreq(n, 1/fs); s = 2j*np.pi*f; w0 = 2*np.pi*f0
H = G*s**2/(s**2 + 2*h*w0*s + w0**2)            # response: counts per (µm/s)
raw = {}
for c in "ZNE":
    v = (amp[c][0]*w(t-12.4, 2, 1.5) + amp[c][1]*w(t-21.7, 0.5, 4)
         + 0.03*np.sin(2*np.pi*0.2*t + ph[c]) + 0.02*np.sin(2*np.pi*3.3*t + 1 + ph[c]))
    raw[c] = np.fft.irfft(np.fft.rfft(v)*H, n)    # the frozen record, in counts
# --- student work starts here ---
T = np.zeros_like(f); T[(f >= 0.2) & (f <= 7)] = 1   # pre-filter: cosine tapers 0.1-0.2 Hz and 7-9 Hz
m = (f > 0.1) & (f < 0.2); T[m] = 0.5*(1 - np.cos(np.pi*(f[m] - 0.1)/0.1))
m = (f > 7) & (f < 9);     T[m] = 0.5*(1 - np.cos(np.pi*(9 - f[m])/2))
vel = {}
for c in "ZNE":
    vel[c] = None   # BLANK: ground velocity in µm/s   # key: np.fft.irfft(np.fft.rfft(raw[c])*T/np.where(H == 0, 1, H), n)
fig, ax = plt.subplots(3, 1, sharex=True)
for a, c in zip(ax, "ZNE"): a.plot(t, raw[c]/G, lw=0.6, label="raw/G"); a.plot(t, vel[c], label="corrected"); a.set_ylabel(c)
ax[0].legend(); plt.show()
```
Teacher check table; do not show it before the student submits, because it holds corrected amplitudes (1 s windows cannot support the picks either). Peak |amplitude| in µm/s in the 1 s window starting at the time shown, corrected / raw÷G. If code runs but plots cannot be shown, have the student print every sample from 8 to 30 s and pick from those:
| Window start (s) | 11 | 12 | 13 | 14 | 20 | 21 | 22 | 23 | 24 |
|---|---|---|---|---|---|---|---|---|---|
| Z | 0.03/0.02 | 0.90/0.81 | 0.60/0.67 | 0.30/0.32 | 0.03/0.03 | 0.18/0.08 | 0.27/0.07 | 0.27/0.07 | 0.14/0.06 |
| N | 0.04/0.02 | 0.51/0.47 | 0.38/0.42 | 0.18/0.18 | 0.12/0.02 | 0.83/0.31 | 1.19/0.32 | 1.18/0.27 | 0.77/0.22 |
| E | 0.05/0.02 | 0.28/0.24 | 0.19/0.22 | 0.10/0.09 | 0.25/0.02 | 1.66/0.61 | 2.34/0.64 | 2.32/0.52 | 1.55/0.42 |

**Key.** P = 12.4 s (±0.2 s), clearest on Z; S = 21.7 s (±0.4 s), clearest on E and N. Peak corrected S on E = 2.34 µm/s (accept 2.2–2.5) against 0.64 in raw÷G, a factor of about 3.7, because |H(0.5 Hz)|/G = 0.243 while |H(2 Hz)|/G = 0.97, so the 2 Hz P barely changes. **Pass:** both picks within tolerance, the blank step correct (corrected E peak in range), and the explanation that a 1 Hz sensor suppresses the 0.5 Hz S wave until the response is divided out. Follow-up: the corrected peak is about 10% below the input wavelet's 2.63 because the pre-filter removes energy below 0.2 Hz, and the small rise in the 20 s window is filter leakage before the onset, not an arrival. Do not pick it.

**Optional live path (practice only, not assessed; not executed when this course was written).** ObsPy 1.5 and later name the EarthScope (formerly IRIS) service `EARTHSCOPE`; the `IRIS` key and `attach_response=True` are deprecated. Fetch the response explicitly:
```python
from obspy import UTCDateTime
from obspy.clients.fdsn import Client
c = Client("EARTHSCOPE"); t0 = UTCDateTime("2019-07-06T03:19:53")   # Ridgecrest M7.1
st = c.get_waveforms("IU", "ANMO", "00", "BH?", t0, t0 + 900)
inv = c.get_stations(network="IU", station="ANMO", location="00", channel="BH?",
                     starttime=t0, endtime=t0 + 900, level="response")
st.detrend("linear"); st.taper(0.05)
st.remove_response(inventory=inv, output="VEL", pre_filt=(0.005, 0.01, 8, 10))
st.filter("bandpass", freqmin=0.5, freqmax=5.0); st.plot()
```
The student can compare picks with TauP iasp91 times (`obspy.taup.TauPyModel("iasp91").get_travel_times`) as a self-check. No reference picks exist for this record, so do not grade it.

### L8: forward travel time in a spherical Earth
- **L8 (ray geometry, forward).** Order: Snell's law at each spherical interface gives p = r sin i / v constant along a ray; at the turning point i = 90°, so η = r/v = p there. That is a local condition: a ray from the surface turns at the first radius, going down, where η falls to p, so it needs η > p everywhere above, and η may be non-monotonic elsewhere. Monotonicity (η increasing with r over the whole sampled interval, so no low-velocity zone) is what the simple inversion in L9 assumes. Then Δ(p) = 2∫ p dr / (r√(η² − p²)) and T(p) = 2∫ η² dr / (r√(η² − p²)) from the turning radius to the surface. The data task evaluates these by quadrature, then shows a triplication: a steep velocity increase makes Δ(p) reverse, giving three arrivals at one distance although η is still monotonic.

Model: R = 6371 km, v(r) = 8 (r/R)^(−0.5) km/s, so η = r/v = p0 (r/R)^1.5 with p0 = R/8 = 796.375 s/rad. η increases with r, so every ray turns where η = p, at r_t = R (p/p0)^(2/3).
```python
import numpy as np
R, p0 = 6371.0, 6371.0/8
v = lambda r: 8*(r/R)**-0.5
for p in (769.24, 689.68, 563.12):
    rt = R*(p/p0)**(2/3)                          # turning radius, where r/v = p
    n = 2000; s = (np.arange(n) + 0.5)/n
    r = rt + (R - rt)*s**2; dr = 2*(R - rt)*s/n   # substitution removes the 1/sqrt singularity at rt
    eta = r/v(r); q = np.sqrt(eta**2 - p**2)
    D = np.sum(2*p/(r*q)*dr)
    T = None   # BLANK   # key: np.sum(2*eta**2/(r*q)*dr)
    print(p, round(rt, 1), np.degrees(D), T)
```
| p (s/rad) | turning r (km) | Δ (deg) | T (s) |
|---|---|---|---|
| 769.24 | 6225.4 | 20.00 | 274.8 |
| 689.68 | 5788.4 | 40.00 | 530.9 |
| 563.12 | 5056.7 | 60.00 | 750.8 |

**Triplication (second step, a different model; no code needed).** Same surface speed, v ∝ r^(−0.5) except v ∝ r^(−4) between 5971 and 5871 km (v rises from 8.26 to 8.84 km/s), so η still increases with r. Rays in order of decreasing p:
| p (s/rad) | Δ (deg) | T (s) | turning r (km) |
|---|---|---|---|
| 772.5 | 18.75 | 258.1 | 6243 |
| 743.5 | 28.00 | 380.5 | 6086 |
| 722.6 | 33.15 | 446.4 | 5971 |
| 717.6 | 28.00 | 381.6 | 5963 |
| 693.3 | 24.03 | 332.5 | 5922 |
| 664.1 | 23.00 | 320.3 | 5871 |
| 661.1 | 28.00 | 378.1 | 5854 |
| 644.1 | 36.02 | 469.6 | 5753 |

Ask: plot or sketch T against Δ in table order; how many arrivals are at 28°, which is first, and is η monotonic? **Key:** Δ increases to 33.15°, goes back to 23.00°, then increases again; three arrivals at 28° (T = 380.5, 381.6 and 378.1 s), first the deepest ray (p = 661.1); yes, monotonic, so three branches come from the steep gradient, not a low-velocity zone.

**Pass:** T within 0.5 s and Δ within 0.1°, a hand check of one turning radius from r/v = p, the triplication answers, and one sentence on why a low-velocity zone differs (η rises with depth there, so no surface ray turns inside it, or below until η falls under its earlier minimum). The first model's rays are the ones the L9 inversion recovers.

### L9: Herglotz–Wiechert on a spherical Earth
- **L9 (inversion).** Herglotz–Wiechert runs the other way: from p(Δ), the slope of T(Δ), to v(r). It assumes η increases with r over the interval sampled. The L9 data have one p at each Δ; on the L8 triplication they do not, and the integral must follow every branch in order of decreasing p, with dΔ negative on the reversed branch (checked: this recovers r = 5512 km at p1 = 604.1 s/rad). The L9 pass is the course's evidence for "apply Herglotz–Wiechert inversion numerically" (criterion 2).

Same model as L8. Then p(Δ) = p0 cos(0.75Δ), and T(Δ) = (2 p0/1.5) sin(0.75Δ) (compare the L8 table). The student inverts p(Δ) using ln(R/r1) = (1/π)∫₀^Δ1 arccosh(p(Δ)/p1) dΔ and v(r1) = r1/p1.
```python
import numpy as np
R, p0 = 6371.0, 6371.0/8
p = lambda D: p0*np.cos(0.75*D)
for deg in (20, 40, 60, 80):
    D1 = np.radians(deg); n = 2000; D = (np.arange(n) + 0.5)*D1/n; p1 = p(D1)
    integrand = None            # BLANK   # key: np.arccosh(p(D)/p1)
    r1 = R*np.exp(-np.sum(integrand)*(D1/n)/np.pi)
    print(deg, p1, r1, r1/p1)
```
| Δ (deg) | p (s/rad) | T (s) | turning r (km) | v (km/s) |
|---|---|---|---|---|
| 20 | 769.24 | 274.8 | 6225 | 8.09 |
| 40 | 689.68 | 530.9 | 5788 | 8.39 |
| 60 | 563.12 | 750.8 | 5057 | 8.98 |
| 80 | 398.19 | 919.6 | 4014 | 10.08 |

**Pass:** r within 10 km and v within 0.05 km/s. This pass is the evidence for the numerical-inversion part of criterion 2.

### L10: teach-back on inversion (no new material)
- **L10 (teach-back).** Required: why p is conserved (Snell's law, spherical symmetry), what happens at the turning point, and two complications for the inversion: a low-velocity zone makes η non-monotonic, so a range of depths has no turning ray and there is a shadow (the simple inversion fails); a steep velocity increase folds T(Δ) into a triplication, so p(Δ) is multivalued and the one-p-per-distance recipe fails unless every branch is identified and followed in order of decreasing p. Both were introduced in L8 and L9.

### L13: smearing in a straight-ray test
4×4 cells (i, j = 0…3) of unit side. Rays run only along the diagonals i + j = k (k = 0…6), path length √2 per cell. Damped least squares with ε² = 0.5. Model A is a checkerboard (−1)^(i+j); model B is a single anomaly of 1 in cell (1,1).
```python
import numpy as np
G = np.array([[np.sqrt(2) if i+j == k else 0 for i in range(4) for j in range(4)] for k in range(7)])
A = np.array([(-1.0)**(i+j) for i in range(4) for j in range(4)])
B = np.zeros(16); B[5] = 1
for m in (A, B):
    d = G @ m
    m_hat = None   # BLANK   # key: np.linalg.solve(G.T @ G + 0.5*np.eye(16), G.T @ d)
    print(m_hat.reshape(4, 4).round(3))
```
**Key:** A keeps the right signs with magnitude 2n/(2n + 0.5), where n is the number of cells on that diagonal: 0.800, 0.889, 0.923, 0.941 for n = 1–4. B returns 0.308 in each of cells (0,2), (1,1), (2,0) and 0 elsewhere. **Pass:** values within 0.005, and the student says the checkerboard looks excellent although rays never cross: its pattern happens to be constant along the rays, while the single anomaly smears along the ray. A good checkerboard does not guarantee accuracy.

### L18: grid-search location
Uniform vP = 6.0 km/s, pick σ = 0.05 s. Coordinates x east, y north (km), stations at the surface. Picks are frozen: synthetic with fixed perturbations (no random seed), 5 picks.
| Station | x | y | P arrival (s) |
|---|---|---|---|
| S1 | 0 | 0 | 4.86 |
| S2 | 30 | 5 | 5.95 |
| S3 | 5 | −30 | 6.15 |
| S4 | 35 | −25 | 7.05 |
| S5 | −10 | −15 | 6.10 |
```python
import numpy as np
sta = np.array([[0,0],[30,5],[5,-30],[35,-25],[-10,-15]], float)
obs = np.array([4.86,5.95,6.15,7.05,6.10])
out = []
for x in np.arange(0, 24.1, 0.5):
  for y in np.arange(-20, 4.1, 0.5):
    for z in np.arange(0, 25.1, 0.5):
      tt = np.sqrt((sta[:,0]-x)**2 + (sta[:,1]-y)**2 + z**2)/6.0
      t0 = None   # BLANK: best origin time at this node   # key: np.mean(obs - tt)
      out.append((np.sum(((obs-tt-t0)/0.05)**2), x, y, z, t0))
out = np.array(out); best = out[out[:,0].argmin()]; ok = out[out[:,0] <= best[0] + 3.53]
print(best); print(ok.min(0)); print(ok.max(0))
sl = out[out[:,2] == -7.0]                         # misfit slice y = -7: plot chi2 over x and z
import matplotlib.pyplot as plt; plt.tricontourf(sl[:,1], sl[:,3], np.minimum(sl[:,0], 60), 30); plt.gca().invert_yaxis(); plt.colorbar(); plt.show()
```
**Key:** best node x = 11.5, y = −7.0, z = 15.0 km, t0 = 1.50 s, χ² = 1.68. Approximate 68% joint confidence region (Δχ² ≤ 3.53, three position parameters with t0 solved at each node; 45 nodes), projected bounds: x 11.5–12.0, y −8.0 to −7.0, z 6.0–17.5 km, t0 1.25–2.17 s. The generating source was (12, −8, 9) km, t0 = 2.00 s.

Keyed misfit slice (χ² at y = −7; plot or table):
| z \ x (km) | 10 | 11 | 11.5 | 12 | 13 | 14 |
|---|---|---|---|---|---|---|
| 0 | 211.7 | 94.7 | 60.9 | 43.6 | 59.0 | 140.6 |
| 5 | 174.7 | 71.9 | 43.6 | 30.9 | 52.4 | 136.3 |
| 10 | 103.1 | 30.5 | 13.9 | 10.7 | 44.6 | 132.3 |
| 15 | 49.8 | 6.9 | 1.7 | 7.5 | 52.2 | 141.3 |
| 20 | 30.1 | 10.7 | 14.2 | 26.6 | 78.2 | 165.8 |
| 25 | 37.9 | 35.6 | 45.1 | 61.9 | 117.1 | 201.4 |

Depth profile at (11.5, −7): z = 0, 6, 12, 15, 17.5, 20 km gives χ² = 60.9, 37.5, 6.0, 1.7, 5.1, 14.2 with t0 = 2.29, 2.15, 1.76, 1.50, 1.25, 0.98 s: deeper nodes need earlier origin times.

**Pass:** best node within one grid step; the region quoted as an approximate joint confidence region with its depth range (not a probability cloud and not an ellipsoid); the slice read correctly (elongated in z, narrow in x); and an explanation that depth trades off with origin time, so the best node can sit far from the true depth. This pass is the evidence for criterion 5.

Optional extension (grid posterior): with a uniform prior over the grid nodes, weight each node by exp(−(χ² − χ²min)/2) and normalize. The 68% highest-posterior set is χ² − χ²min ≤ 2.36, and the marginal depth has 16th, 50th and 84th percentiles at 9, 13 and 16 km. These numbers depend on the prior and the grid limits; say so.

### L26: corner frequency and stress drop
Synthetic S-wave displacement source spectrum, 15 points, log10 noise standard deviation 0.08, seed 25 (values frozen below). It represents the source alone: spreading, Q and site effects are assumed already removed. M0 = 1.0×10^16 N·m, β = 3500 m/s.
```python
import numpy as np
f = np.array([0.1,0.15,0.22,0.33,0.5,0.7,1,1.4,2,3,4.5,6.5,10,14,20])
A = np.array([2.24e-5,1.96e-5,2.2e-5,1.58e-5,1.8e-5,1.88e-5,1.54e-5,1.0e-5,6.46e-6,4.78e-6,2.83e-6,1.35e-6,4.56e-7,1.97e-7,1.15e-7])
best = None
for fc in np.arange(0.3, 6, 0.005):
    shape = None   # BLANK: Brune shape   # key: 1/(1 + (f/fc)**2)
    r = np.log10(A) - np.log10(shape); s = np.sum((r - r.mean())**2)
    if best is None or s < best[0]: best = (s, fc, 10**r.mean())
fc = best[1]; radius = 2.34*3500/(2*np.pi*fc); print(fc, best[2], radius, 7*1.0e16/(16*radius**3)/1e6)
```
**Key:** fc = 1.56 Hz, Ω0 = 2.04×10^−5 (arbitrary spectral units), r = 836 m, Δσ = 7.5 MPa. Generating values: fc = 1.5 Hz (r = 869 m, Δσ = 6.7 MPa). **Pass:** fc within 15% of 1.5 Hz (1.28–1.72 Hz) and Δσ equal to 7M0/(16r³) for the student's fc within 5%. Ask what ±15% in fc does to Δσ (about 4.6 to 11 MPa).

**Then teach constant-stress-drop scaling (worked; L27 relies on it).** Δσ = 7M0/(16r³) with Δσ fixed gives r ∝ M0^(1/3); r = 2.34β/(2πfc) gives fc ∝ M0^(−1/3). Far above fc, A = Ω0/(1 + (f/fc)²) ≈ Ω0 fc²/f², and Ω0 ∝ M0, so A ∝ M0·M0^(−2/3) = M0^(1/3). Example: M0 × 1000 (ΔMw = 2) makes fc 10 times lower, the plateau 1000 times higher, and the amplitude at a fixed frequency far above both corners only 10 times higher: one log10 unit, half of ΔMw. Check: ask what M0 × 8 does (fc halves; high-frequency amplitude doubles).

### L34: slow slip and tremor (no code)
- **L34 (slow slip and tremor).** Two distinctions. (1) Mechanics: laboratory slow slip appears near the stability boundary, k ≈ kc (Leeman et al. 2016). Near-neutral a − b is one way to get there because it makes kc small; low effective normal stress (high pore pressure) is another; what matters is k relative to kc, not a − b alone. Keyed item: a deep patch with a − b = −0.001, effective σn = 5 MPa, Dc = 0.01 m has kc = 0.5 MPa/m; with k = 0.45 MPa/m, k/kc = 0.9, near the boundary, so this model predicts behaviour near the boundary, where slow slip is possible; a shallow patch with a − b = −0.004, σn = 100 MPa and the same k = 0.45 MPa/m and Dc = 0.01 m has kc = 40 MPa/m, k/kc ≈ 0.011, so the model predicts fast stick-slip. These are predictions of an idealized spring-slider, not a rule for faults: Leeman et al. observed a spectrum of slip speeds near the stability boundary. (2) Observation: slow slip is geodetic, detected as GNSS displacement over days to weeks; tremor is seismic, weak emergent signals recorded by seismometers. In episodic tremor and slip the two coincide in time and place, but they are different measurements of related processes.

### L37: b-value on the real Ridgecrest catalog
**Frozen real data.** USGS ComCat, retrieved 2026-11-30 with the FDSN event service. Window: 2019-07-06T03:20:00 to 2019-08-05T03:19:53 UTC (30 days after the M7.1 at 03:19:53.040, which is excluded), within 60 km of 35.77°N, 117.6°W, magnitude ≥ 1.45. Magnitudes are binned to 0.1 by rounding half up on the hundredths (2.45 → 2.5). 11,827 events. Counts per bin were derived from cumulative count queries and, above 4.45, from the event list:

1.5: 1573, 1.6: 1393, 1.7: 1296, 1.8: 1115, 1.9: 1031, 2.0: 856, 2.1: 686, 2.2: 587, 2.3: 521, 2.4: 423, 2.5: 374, 2.6: 318, 2.7: 299, 2.8: 212, 2.9: 170, 3.0: 121, 3.1: 142, 3.2: 123, 3.3: 93, 3.4: 89, 3.5: 128, 3.6: 80, 3.7: 43, 3.8: 32, 3.9: 27, 4.0: 22, 4.1: 14, 4.2: 14, 4.3: 9, 4.4: 4, 4.5: 12, 4.6: 8, 4.7: 3, 4.8: 3, 4.9: 3, 5.0: 1, 5.4: 1, 5.5: 1.

Magnitude types are mixed (ml, mlr and mw appear; the largest aftershock is Mw 5.5); the jumps at 3.1 and 3.5 are consistent with that mixing. To reproduce live (numbers may differ slightly if ComCat has been revised since 2026-11-30), save `https://earthquake.usgs.gov/fdsnws/event/1/query?format=csv&starttime=2019-07-06T03:20:00&endtime=2019-08-05T03:19:53&latitude=35.77&longitude=-117.6&maxradiuskm=60&minmagnitude=1.45&orderby=time-asc` as `ridgecrest.csv` during setup.
```python
import numpy as np, pandas as pd
bins = np.round(np.arange(1.5, 5.51, 0.1), 1)
counts = dict(zip(bins, [1573,1393,1296,1115,1031,856,686,587,521,423,374,318,299,212,170,121,142,123,93,89,
                         128,80,43,32,27,22,14,14,9,4,12,8,3,3,3,1,0,0,0,1,1]))
m = np.repeat(list(counts), list(counts.values()))           # frozen table, one entry per event
# live alternative: df = pd.read_csv("ridgecrest.csv"); m = np.floor(np.round(df.mag*100)/10 + 0.5)/10
Mc = None         # CHOOSE: the student's completeness magnitude, justified from the histogram and a b(Mc) scan
s = m[m >= Mc - 1e-9]
b = None   # BLANK   # key: np.log10(np.e)/(s.mean() - (Mc - 0.05))
print(Mc, len(s), round(s.mean(), 4), b, b/np.sqrt(len(s)))
```
**Key (frozen table):**
| Mc | N | mean | b | σ (b/√N) |
|---|---|---|---|---|
| 1.5 | 11827 | 2.0639 | 0.707 | 0.007 |
| 1.8 | 7565 | 2.3289 | 0.750 | 0.009 |
| 2.0 | 5419 | 2.5193 | 0.763 | 0.010 |
| 2.2 | 3877 | 2.7081 | 0.778 | 0.012 |
| 2.5 | 2346 | 2.9814 | 0.817 | 0.017 |
| 2.6 | 1972 | 3.0727 | 0.831 | 0.019 |
| 2.7 | 1654 | 3.1636 | 0.846 | 0.021 |
| 2.8 | 1355 | 3.2659 | 0.842 | 0.023 |
| 2.9 | 1143 | 3.3523 | 0.865 | 0.026 |
| 3.0 | 973 | 3.4313 | 0.902 | 0.029 |
| 3.5 | 405 | 3.7837 | 1.301 | 0.065 |

b rises overall with Mc (0.842 at 2.8 is a slight dip) and shows no stable plateau. Two reasons, which the student should name: short-term incompleteness after the mainshock (small events are missed in the first hours and days, so low Mc biases b downward), and mixed magnitude types, which distort the distribution above about 3.0. Mc = 3.5 rests on 405 events and sits on the irregular bins, so b there is unreliable.
**Pass:** the student states Mc, N and the mean for that Mc exactly as in the table (or within 1% if they used a live download, with the retrieval date stated); b within 0.01 of the keyed value for that Mc, with σ; and a justification. Accept any tenth from Mc 2.5 to 3.0 if the justification uses the histogram or the b(Mc) trend and says the result depends on Mc. Also accept the justified conclusion that this frozen histogram does not establish completeness at any cutoff (no b plateau, irregular bins), provided one keyed row from 2.5 to 3.0 is reported as a conditional estimate. Mc ≤ 2.2 fails unless the student explains why it is still complete, which these data do not support. The pass on this table, together with L38, is the evidence for criterion 10.

**Synthetic practice set (optional, before the real table; b = 1.0, complete from magnitude 2.0, N = 500, seed 36).** Magnitude: count — 1.5:2, 1.6:17, 1.7:38, 1.8:49, 1.9:67, 2.0:55, 2.1:54, 2.2:55, 2.3:37, 2.4:22, 2.5:13, 2.6:19, 2.7:12, 2.8:20, 2.9:12, 3.0:11, 3.1:2, 3.2:3, 3.3:2, 3.4:2, 3.5:2, 3.6:2, 3.7:2, 3.8:1, 4.7:1.
**Key:** Mc = 2.0: N = 327, mean 2.384, b = 1.00, σ = 0.055. For comparison: Mc = 1.5: b = 0.60 (N = 500); Mc = 1.8: b = 0.875 (N = 443); Mc = 2.2: b = 1.08 (N = 218). This set practises the method but does not count toward criterion 10.

### L38: Omori–Utsu on the real Ridgecrest catalog
**Frozen real data.** Same source, window and retrieval date as L37, magnitude ≥ 2.45 (binned ≥ 2.5), 2346 events. t = days after the M7.1 origin, 2019-07-06T03:19:53.040 UTC. Bin edges (days): 0, 0.03, 0.1, 0.3, 1, 3, 10, 30. Counts: 174, 319, 416, 430, 294, 387, 326 (sum 2346, checked against the total count). Live parsing during setup: `df = pd.read_csv("ridgecrest.csv"); df["time"] = pd.to_datetime(df["time"], utc=True); t = (df["time"] - pd.Timestamp("2019-07-06T03:19:53.040Z")).dt.total_seconds()/86400; mb = np.floor(np.round(df.mag*100)/10 + 0.5)/10; n = np.histogram(t[mb >= 2.5], e)[0]`.
```python
import numpy as np
e = np.array([0, 0.03, 0.1, 0.3, 1, 3, 10, 30.])
n = np.array([174, 319, 416, 430, 294, 387, 326])      # frozen real counts (live: see parsing line above)
def F(x, p, c):                                        # integral of (t+c)^-p from 0 to x
    return None   # BLANK   # key: np.log((x + c)/c) if p == 1 else ((x + c)**(1 - p) - c**(1 - p))/(1 - p)
best = None
for p in np.round(np.arange(0.8, 1.5001, 0.001), 3):  # includes p = 1 exactly
    for c in np.round(np.arange(0.005, 0.3001, 0.001), 3):
        q = np.diff(F(e, p, c))/F(e[-1], p, c); L = np.sum(n*np.log(q))
        if best is None or L > best[0]: best = (L, p, c)
L, p, c = best; expected = n.sum()*np.diff(F(e, p, c))/F(e[-1], p, c)
print(p, c); print(np.c_[n, expected.round(1)])
```
**Key (frozen real data):** p = 1.122, c = 0.062 days. Profile-likelihood ranges (log-likelihood within 0.5 of the maximum): p 1.10–1.14, c 0.055–0.069 days. Observed / expected per bin at the best fit: 174/208.2, 319/281.5, 416/368.0, 430/439.4, 294/379.5, 387/371.8, 326/297.5. The best fit with p fixed at 1 (c = 0.032 days) is 21.4 log-likelihood units worse, so within this single Omori–Utsu model for the recorded counts, p = 1 is strongly disfavoured against p = 1.122. The best model itself fits poorly: Pearson χ² = Σ(observed − expected)²/expected ≈ 39.7 on 4 nominal degrees of freedom (7 bins − 1 for the fixed total − 2 parameters). So the comparison does not establish the underlying decay rate: p is the fitted slope of recorded counts, which missed early events (and any model error) distort, and its likelihood range understates the uncertainty. If the first two bins are dropped (fit from 0.1 days), p ≈ 1.06 and c runs to the grid's lower limit, which shows that c is constrained mainly by the incompletely recorded first hours.
**Pass:** p within 0.02 of 1.122 and c in 0.05–0.075 days; the expected-count column within ±3 of the key; one comment on misfit (the first bin is below the model, consistent with missed early events, and the 1–3 day bin is well below it); the statement that missing early events raise the apparent c; and the statement that p = 1.122 describes the recorded counts under a poorly fitting model, so rejecting p = 1 is only a comparison within that model.

**Synthetic practice set (optional; p = 1.1, c = 0.05 d, N = 300, seed 37).** Same edges; counts 29, 39, 52, 55, 41, 45, 39. **Key:** p = 1.13, c = 0.052 d (pass: p within 0.03, c 0.03–0.08 d). Does not count toward criterion 10.

### L40: ETAS family size (hand calculation)
- **L40 (branching calculation, worked; teach before L57).** Let n be the mean number of direct offspring per event, averaged over parent magnitudes drawn from G–R. One parent then has on average n children, n² grandchildren and so on, so for n < 1 the expected family size counting the parent is 1 + n + n² + … = 1/(1 − n). With n = 0.5: 1 + 0.5 + 0.25 + … = 2. In the marked model this is an average over parent magnitudes: a parent of known magnitude M with κ(M) expected direct offspring has expected family size 1 + κ(M)/(1 − n) (κ = 10, n = 0.5 gives 21, not 2). As n approaches 1 the mean grows without bound. Ask for n = 0.75 (answer 4).

### L41: scoring a published alert (hand calculation; no code needed)
**Frozen excerpt.** Elshin & Tronin, arXiv:2104.09458 v1 (submitted 19 April 2021; also Open Journal of Earthquake Research 10, 17–29, published 16 April 2021), Figure 5, a table headed "Terra Seismic: Predicted earthquake in California":
| | Date | Time, UTC | Region | Latitude | Longitude | M | Waiting period, days |
|---|---|---|---|---|---|---|---|
| Alert | 30.04.2019 | 10:19 | Southern California | 34.5N±2.0 | 118.5W±2.0 | 6.7+ | 1–306 days |
| First earthquake | 04.07.2019 | 17:33 | Southern California | 35.71N | 117.51W | 6.4 | 65 days |
| Second earthquake | 06.07.2019 | 3:19 | Southern California | 35.79N | 117.58W | 7.1 | 66 days |

The abstract states: "Many strong and major earthquakes can be predicted at least two to five months in advance", and that the technology was used "to retrospectively test against more than 700 strong and major earthquakes since 1970". The paper shows seven alerts with matching earthquakes (Figures 5–11) and states that "12 potentially dangerous earthquakes were predicted" the previous year. It gives no list of all alerts issued, no false alarms, no independent record that the alert existed on 30 April 2019, and no comparison with a null model.

**Frozen catalog numbers** (USGS ComCat, retrieved 2026-11-30; box 32.5–36.5°N, 116.5–120.5°W, i.e. the alert's ±2.0°):
- M ≥ 6.65, 1932-01-01 to the alert time: three events, 1952 Kern County Mw 7.5, 1983 Coalinga ML 6.7, 1994 Northridge Mw 6.7, over 87.33 years.
- M ≥ 4.95 from 2019-01-01 to the alert time: none.
- M ≥ 5.95 from the alert time to 2020-03-01: Mw 6.4 on 2019-07-04 and Mw 7.1 on 2019-07-06 (both Ridgecrest).
- Reasenberg & Jones (1989) generic California aftershock parameters: a = −1.67, b = 0.91, p = 1.08, c = 0.05 days. The rate of events ≥ M at time t after a mainshock Mm is 10^(a + b(Mm − M)) (t + c)^(−p) per day. The USGS now uses updated parameters (Hardebeck et al. 2018) in its California forecasts; the 1989 values are used here because they are published and simple.

**Tasks and key.**
1. Audit the record. Key: the windows are stated (region ±2°, M ≥ 6.7, 1–306 days), but the alert is documented only in a paper published after the events; the paper reports successes only; with no list of all alerts, misses and false alarms cannot be counted, so no skill score can be computed from it. The M6.4 is below the stated M 6.7+ threshold and should not be scored as a hit; only the M7.1 qualifies.
2. Poisson null for this one window. Key: λ = 3/87.33 = 0.0344 per year; window 306 days = 0.838 years; P = 1 − e^(−0.0288) = 0.028 (2.8%). Excluding Coalinga because its magnitude is ML gives 1.9%. Accept 1.8–3.0% with the reasoning stated.
3. What one hit means. Key: a 2.8% event would be unusual for a single pre-registered alert, but with unknown numbers of alerts it says little: if outcomes are independent, 10 such alerts give 25% chance of at least one hit, and 40 give 68%. Skill needs the full alert list scored against the null (Schorlemmer et al. 2007 style likelihood tests).
4. Clustering forecast. Key: ETAS-type forecasts condition on recent seismicity, including smaller events and indirect cascades, so no 30 April 2019 ETAS rate can be inferred from this record, which lists only M ≥ 4.95: having no M ≥ 5 event in the box in the four months before does not show the rate was near background. That needs the catalogue down to completeness and a fitted ETAS model. After the M6.4, the Reasenberg–Jones expected number of M ≥ 6.7 events in the next 1.4 days is 10^(−1.67 + 0.91(6.4 − 6.7)) × [(c)^(−0.08) − (1.4 + c)^(−0.08)]/0.08 = 0.043, so P ≈ 4.2%. The long-term Poisson probability for the same 1.4 days (about 34 hours) is 0.013%, so the probability gain over the same-window baseline is about 300, though 4% is low in absolute terms. Do not conclude that this beat the alert: 4.2% conditions on the M6.4 and covers 1.4 days, chosen here after the outcome; 2.8% is a background probability for the 306-day window; the alert states no probability. Ranking them needs timestamped probability forecasts scored over a common window.
**Pass:** all four points; the Poisson probability within the accepted range with the rate, window and formula shown; the Reasenberg–Jones number within 10%; and a conclusion that the record cannot establish skill and why. Claiming either forecast outperformed the other does not pass. This pass is the evidence for criterion 12.

### L46: reading a value off a hazard curve (no code)
- **L46 (design-value read-off, worked; teach before L47).** A different illustrative curve has λ = 0.004 per year at 0.2 g and 0.0008 at 0.4 g; find the 475-year value, λ = 1/475 = 0.002105. Log–log interpolation: w = ln(0.002105/0.004)/ln(0.0008/0.004) = 0.399; PGA = 0.2 × (0.4/0.2)^w = 0.264 g (linear interpolation would give 0.318 g and is wrong for a curve that is near straight in log–log axes). Root-solving: when λ(x) can be computed, bracket the target, try the geometric mean √(0.2 × 0.4) = 0.283 g, keep the half whose end rates still bracket 0.002105, and repeat. Here the interpolated λ at 0.283 g is 0.00179, below the target, so the next bracket is 0.2–0.283 g.

### L47: toy hazard curve
One point source at R = 20 km. Rate of M ≥ 5 is 0.2 per year, truncated Gutenberg–Richter with b = 1, M 5–7.5, five bins of width 0.5. Toy ground-motion model (invented for this exercise, not for real use): ln PGA[g] = −3 + M − 1.5 ln(R + 10), σ = 0.6. The worked term from L46 is the 6.0–6.5 bin at 0.2 g.
```python
import numpy as np
from math import erf, log, sqrt, exp
edges = np.arange(5, 7.51, 0.5)
N = lambda M: 0.2*(10**-(M-5) - 10**-2.5)/(1 - 10**-2.5)
def lam(x):
    total = 0
    for lo, hi in zip(edges[:-1], edges[1:]):
        mu = -3 + (lo+hi)/2 - 1.5*log(30)
        P = 0.5*(1 - erf((log(x) - mu)/(0.6*sqrt(2))))
        total += 0   # BLANK: replace 0   # key: (N(lo) - N(hi))*P
    return total
xs = [0.05, 0.1, 0.2, 0.4, 0.8]
for x in xs: print(x, lam(x), 1 - exp(-50*lam(x)))
import matplotlib.pyplot as plt; plt.loglog(xs, [lam(x) for x in xs], "o-"); plt.axhline(1/475); plt.xlabel("PGA (g)"); plt.ylabel("annual rate"); plt.show()
lo, hi = 0.2, 0.8                                     # root-solve lam(x) = 1/475 by bisection in log x
for _ in range(50):
    mid = sqrt(lo*hi); lo, hi = (mid, hi) if lam(mid) > 1/475 else (lo, mid)
print("475-year PGA", lo)
```
Bin rates (per year) for M 5.25, 5.75, 6.25, 6.75, 7.25: 0.1372, 0.04338, 0.01372, 0.004338, 0.001372. Median PGA (g): 0.058, 0.095, 0.157, 0.259, 0.427.
| PGA (g) | λ (per year) | P in 50 years |
|---|---|---|
| 0.05 | 0.1379 | 0.999 |
| 0.1 | 0.0610 | 0.953 |
| 0.2 | 0.0162 | 0.554 |
| 0.4 | 0.00303 | 0.140 |
| 0.8 | 0.000387 | 0.019 |

**Key:** the 475-year PGA (λ = 1/475 = 0.002105) is 0.458 g by root-solving. By hand, log–log interpolation between the 0.4 g and 0.8 g rows gives 0.452 g. **Pass:** λ within 2%, the curve plotted (or tabulated), the 475-year value 0.44–0.47 g with the method stated, and each term (bin rate, exceedance probability, sum) explained. This pass is the evidence for "build a toy PSHA hazard curve" (criterion 11).

### L48: testing a hazard map (discussion; no code)
- **L48 (map testing), qualitative prompt with a keyed example.** Hypothetical map: 200 sites, each mapped at 0.3 g with 10% exceedance in 50 years. If the map is right, the expected number of sites exceeding 0.3 g in 50 years is 200 × 0.1 = 20, whether or not the sites are independent. The spread is not fixed by the map: only if sites are independent is the count binomial (σ ≈ 4.2), putting 45 about 5.9 σ high, strong evidence of underestimation. Sites shaken by the same earthquake are correlated, which widens the distribution, so whether 45 is unusual cannot be judged without an independence assumption or a model of correlated shaking (for example simulated shaking histories). One site shaken at 0.6 g is not a map failure. **Pass:** compare the exceedance count or fraction with the stated probability for the same ground-motion measure and exposure period; give 20 as the expectation that needs no independence; and say which assumption or correlation model any verdict on 45 depends on. Calling 45 conclusive without that does not pass.

## Criterion Evidence Map
| Criterion | Evidence (all must pass) |
|---|---|
| 1 Wave equation and speeds | L52 item 1 (a) (from momentum balance and Hooke's law) and (b) |
| 2 Ray parameter, travel times, Herglotz–Wiechert | L8 pass (forward travel time), L9 pass (numerical inversion), L52 item 2 |
| 3 Spreading versus Q | L53 item 3 |
| 4 Tomography, receiver functions, splitting, checkerboard | L13 pass, L53 item 4 (a)–(c) |
| 5 Location and uncertainty | L18 pass, L54 item 5 |
| 6 Focal mechanisms and moment tensors | L54 item 6 |
| 7 Corner-frequency fit and stress drop | L26 pass, L55 item 7 |
| 8 Magnitudes, saturation, intensity | L55 item 8 |
| 9 Rate-and-state stability, slow slip and tremor, Coulomb | L33 teach-back pass, L56 item 9 |
| 10 G–R and Omori on a real catalog | L37 and L38 passes on the frozen Ridgecrest tables, L56 item 10 |
| 11 Hazard curve, PSHA critique, hazard versus risk | L47 pass, L57 item 11 |
| 12 Published claim versus forecasting | L41 pass, L57 item 12 |

## Capstone Items
Pose both items, let the student answer, then compare. Numbers within 5% pass unless stated.

### L52 (criteria 1–2)
1. (a) Start from momentum balance, ρ ∂²uᵢ/∂t² = ∂ⱼσᵢⱼ (no body force), and isotropic Hooke's law, σᵢⱼ = λδᵢⱼ ∂ₖuₖ + μ(∂ᵢuⱼ + ∂ⱼuᵢ), with uniform λ and μ. Derive ρ ∂²u/∂t² = (λ+2μ)∇(∇·u) − μ∇×(∇×u). (b) Derive the wave equations for θ = ∇·u and for ψ = ∇×u, and give α and β for λ = μ = 30 GPa, ρ = 2700 kg/m³. **Key:** (a) ∂ⱼσᵢⱼ = λ∂ᵢθ + μ(∂ᵢθ + ∇²uᵢ) = (λ+μ)∂ᵢθ + μ∇²uᵢ; substituting ∇²u = ∇θ − ∇×(∇×u) gives (λ+2μ)∇θ − μ∇×(∇×u). (b) Take the divergence; ∇·(∇×) = 0 removes the μ term, giving ∂²θ/∂t² = ((λ+2μ)/ρ)∇²θ, so α = √((λ+2μ)/ρ) = 5774 m/s. Take the curl; ∇×∇ = 0 removes the gradient term, and ∇×∇×ψ = −∇²ψ because ∇·ψ = 0, giving ∂²ψ/∂t² = (μ/ρ)∇²ψ, so β = √(μ/ρ) = 3333 m/s. Pass needs the derivation in (a) with uniform moduli stated or used, both operations in (b), the identity used at each step, and both speeds.
2. A travel-time curve has slope dT/dΔ = 8.0 s/deg at some distance. Herglotz–Wiechert places that ray's turning point at r = 5000 km. Give p in s/rad and v there, say why v = r/p at the turning point, and give one condition under which the inversion fails. **Key:** p = 458 s/rad; at the turning point sin i = 1, so p = r/v and v = r/p = 10.9 km/s (a local condition at that ray's deepest point). The inversion fails if r/v does not increase monotonically with r over the interval inverted, as across a low-velocity zone; also accept unresolved triplication branches (p(Δ) multivalued). The numerical inversion itself is evidenced by the L9 pass.

### L53 (criteria 3–4)
3. A body wave has amplitude 1.00 at 100 km and travels on to 400 km; f = 2 Hz, Q = 200, β = 3.5 km/s. Give the spreading factor, the forward Q factor and the expected amplitude, and the factors that correct an observation back. **Key:** 1/r factor 0.25 (spherical front, uniform medium); forward factor exp(−πfΔt/Q) with Δt = 85.7 s gives 0.068; amplitude 0.017. Correcting multiplies by 4 and by 14.8.
4. (a) A Ps conversion arrives 4.4 s after P; α = 6.3 km/s, β = 3.6 km/s, p = 0.06 s/km. Find the Moho depth from H = t / (√(1/β² − p²) − √(1/α² − p²)), the relation worked in L14. (b) Teleseismic SKS at a station shows a fast direction N80°E and δt = 1.2 s. If the anisotropic layer has β = 4.5 km/s and 4% anisotropy, how thick is it, and what does the fast direction suggest? (c) A checkerboard is recovered well where all rays are parallel. Can you trust a small blob there? **Key:** (a) 35.4 km. (b) L ≈ δt·β/k = 135 km; in olivine-rich mantle under simple shear the fast direction tends to follow the shear direction, so roughly E–W flow or deformation is suggested, not proved. (c) No: it can smear along the rays; check crossing coverage and spike tests.

### L54 (criteria 5–6)
5. Three surface stations at (x, y) = (0, 0), (40, 0) and (0, 30) km record S − P times 2.21, 3.80 and 3.20 s. vP = 6.0 km/s, vS = 3.46 km/s, each S − P time σ = 0.10 s, independent. Find the hypocenter and say which coordinate is least certain and why. **Key:** distance d = (S − P)/(1/vS − 1/vP) = (S − P)/0.12235 gives 18.06, 31.06 and 26.15 km. Subtracting the sphere equations: x = (d1² − d2² + 1600)/80 = 12.0 km, y = (d1² − d3² + 900)/60 = 9.0 km, z = √(d1² − x² − y²) = 10.0 km (the mirror solution z = −10 km is above ground). Propagated σ: x 0.7, y 0.9, z 1.2 km. Depth is least certain because all stations are at the surface and z enters only through z² (and, with absolute times, trades off with origin time). Pass: position within 0.3 km and the depth statement. The grid-search uncertainty is evidenced by the L18 pass.
6. In (north, east, down) coordinates Mne = Men = M0 and all other components are zero. Give the fault type, the T, P and B axes, and both nodal planes. **Key:** pure strike-slip double couple; eigenvalues +M0, −M0, 0; T horizontal NE–SW, P horizontal NW–SE, B vertical; vertical planes striking north (left-lateral) or east (right-lateral); the tensor alone cannot say which slipped.

### L55 (criteria 7–8)
7. A source spectrum (path effects removed) has displacement amplitudes 9.85, 9.41, 8.00, 5.00, 2.00, 0.588 and 0.154 (×10^−5) at 0.1, 0.2, 0.4, 0.8, 1.6, 3.2 and 6.4 Hz. Estimate fc, then the Brune radius r = 2.34β/(2πfc) and Δσ = 7M0/(16r³) for M0 = 1.0×10^17 N·m and β = 3500 m/s. **Key:** plateau Ω0 ≈ 1.0×10^−4; the amplitude is Ω0/2 at 0.8 Hz, and the f⁻² asymptote through the high-frequency points meets the plateau at about 0.8 Hz, so fc = 0.8 Hz; r = 1.63 km; Δσ = 10.1 MPa. Pass: fc 0.72–0.88 Hz with the method stated, and Δσ consistent with the student's fc (7.4–13.5 MPa across that range).
8. M0 = 4.0×10^22 N·m. Give Mw = (2/3)(log10 M0 − 9.1). Then explain what ML, mb and Ms each measure, why mb and ML fall behind Mw for smaller earthquakes than Ms does, and why intensity differs from magnitude. **Key:** Mw = 9.0. ML: Wood–Anderson amplitude at local distances with a regional correction; mb: about 1 s P waves, teleseismic; Ms: about 20 s Rayleigh waves. Above fc the fixed-band amplitude grows only as about M0^(1/3) at constant stress drop, so these magnitudes grow about half as fast as Mw; fc passes the short-period mb and ML bands at smaller sizes than the 20 s Ms band, so they fall behind first; observed plateaus are empirical. Mw uses the low-frequency plateau (M0). Intensity describes effects at a place; one earthquake has many intensities.

### L56 (criteria 9–10)
9. a = 0.010, b = 0.015, σn = 50 MPa, Dc = 0.02 m, loading stiffness k = 5 MPa/m. (a) Can the fault slide unstably? (b) Deeper, effective σn drops to 2 MPa with the same friction and k. What slip mode is expected, and is it a−b or k/kc that decides? (c) A separate hypothetical, not a prediction from (b): suppose a slow-slip transient lasting two weeks occurs on a patch of this fault where k/kc is near 1. How would you detect it, and what would tremor add? (d) On a receiver fault Δτ = +0.10 MPa, Δσn = −0.20 MPa (positive = unclamping), μ' = 0.4: give ΔCFS. **Key:** (a) a − b = −0.005 and kc = σn(b − a)/Dc = 12.5 MPa/m > k, so unstable. (b) kc = 2 × 0.005/0.02 = 0.5 MPa/m < k = 5, so k/kc = 10: stable sliding under small perturbations, even though a − b is unchanged; slow slip is expected where k/kc is near 1. It is k/kc that decides. (c) Slow slip is detected geodetically (GNSS displacement over days to weeks); tremor is a seismic signal recorded by seismometers, often coinciding with slow slip (episodic tremor and slip), and helps locate and time the slip. (d) ΔCFS = Δτ + μ'Δσn = 0.10 + 0.4 × (−0.20) = +0.02 MPa (Δσn < 0 is clamping in this convention): slightly closer to failure, but triggering is not guaranteed.
10. A catalog complete at M 3.0 (bin width 0.1) has mean magnitude 3.43 for M ≥ 3.0. Aftershock rate is 100 per day at t = 1 d and 8 per day at t = 10 d, with c negligible. Find b and p. **Key:** b = 0.4343/(3.43 − 2.95) = 0.90; p = log10(100/8) = 1.10. The real-catalog fits are the L37 and L38 passes.

### L57 (criteria 11–12)
11. A site has two magnitude bins: rate 0.010 per year with median PGA 0.15 g, and rate 0.002 per year with median PGA 0.35 g; σ(ln PGA) = 0.6. (a) Build the hazard-curve point at 0.3 g, then give its return period and 50-year exceedance probability (Poisson). (b) City A has this hazard and few, strong buildings; city B has half this exceedance rate at 0.3 g and many weak buildings. Can you say which has the higher expected loss? (c) Give one criticism of PSHA. **Key:** (a) z = ln(0.3/0.15)/0.6 = 1.155, P = 0.124; z = ln(0.3/0.35)/0.6 = −0.257, P = 0.601; λ = 0.010 × 0.124 + 0.002 × 0.601 = 0.00244 per year; return period 409 years; P(50 yr) = 1 − e^(−0.122) = 11.5%. (b) Not from these numbers: one exceedance rate at one PGA does not rank losses. Expected loss needs the whole hazard curve for each city combined with exposure (what is there) and vulnerability (damage at each shaking level). B may well carry more risk, but that is a hypothesis to check. (c) For example, long-recurrence rates are poorly known and maps are hard to test over short observation periods.
12. Elshin & Tronin (2021) show seven alerts that matched earthquakes. (a) What is missing that prevents a skill test? (b) If 40 alerts like the Ridgecrest one (null probability 0.028 each) had been issued, how many hits would chance give, and how likely is at least one? State any assumption each number needs. (c) What would an ETAS forecast add, and what is the expected total family size, counting the parent, at branching ratio 0.8? **Key:** (a) the complete list of alerts registered before the events, with misses and false alarms, and a null probability for each window. (b) 40 × 0.028 = 1.12 expected hits, from the marginal probabilities alone; P(at least one) = 1 − 0.972^40 = 0.68 only if the alert outcomes are independent (overlapping windows or regions are not), and the answer must say so. (c) a time-varying null that includes clustering, so hits after large events are not credited as skill; mean family size 1/(1 − 0.8) = 5. This is an average over parent magnitudes (and random family histories); in standard marked ETAS productivity depends on the parent's magnitude, so a parent of known magnitude has a different mean, 1 + κ(M)/(1 − n). The full claim evaluation is the L41 pass.
