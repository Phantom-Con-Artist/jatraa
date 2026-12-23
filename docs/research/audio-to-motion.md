<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-23 for this project. Its own caveats about unverified points still apply. -->

# 1. Mapping sound to motion

**Evidence key** — [P] peer-reviewed research or standard · [D] official documentation or source · [B] practitioner evidence · [I] engineering or design recommendation derived from the cited evidence. Numerical defaults marked [I] are proposals for calibration, not experimentally established perceptual thresholds.

## 1.1 Version and implementation checks

| Component | Verified behaviour | Consequence |
|---|---|---|
| librosa | [D] **1.1.0** is published on PyPI. The library is ISC licensed. [Release](https://pypi.org/project/librosa/) · [Licence](https://github.com/librosa/librosa/blob/main/LICENSE.md) | [I] Pin `librosa==1.1.0` and record the installed version in every analysis. |
| Beat tracking | [D] `librosa.beat.beat_track` uses onset strength, tempo estimation and dynamic programming. Defaults include `hop_length=512`, `start_bpm=120`, `tightness=100`, `trim=True`. It accepts a time-varying BPM estimate. [API](https://librosa.org/doc/1.1.0/api/generated/librosa.beat.beat_track.html) · [Source](https://librosa.org/doc/1.1.0/_modules/librosa/beat.html) | [I] Preserve the existing constant-tempo fit, but add a locally varying alternative for live music. |
| Onset detection | [D] `onset_strength` computes positive spectral differences against a reference spectrum. Centering introduces a documented frame shift. `onset_detect` can backtrack to preceding energy minima. [Source](https://librosa.org/doc/1.1.0/_modules/librosa/onset.html) | [I] Store the detected peak, estimated attack start and chosen synchronization time separately. |
| Essentia | [D] GitHub's latest formal release is **2.1 beta5**. PyPI publishes **2.1b6.dev1438**, including a CPython 3.14 Linux x86-64 wheel. Current online documentation identifies itself as 2.1-beta6-dev. [Releases](https://github.com/MTG/essentia/releases) · [PyPI](https://pypi.org/project/essentia/) | [I] Pin the actual wheel if used. Do not describe the development package as a stable beta6 release. |
| Essentia rhythm | [D] `RhythmExtractor2013(method="multifeature")` requires **44,100 Hz**. The alternative `degara` method has no useful confidence output. [API](https://essentia.upf.edu/reference/std_RhythmExtractor2013.html) · [Source](https://github.com/MTG/essentia/blob/master/src/algorithms/rhythm/rhythmextractor2013.cpp) | [I] Decode an independent 44.1 kHz stream from the original file. Do not pass the existing 22.05 kHz samples directly. |
| Essentia licensing | [D] The source distribution uses AGPLv3, with alternative licensing available from the project. [Licence text](https://github.com/MTG/essentia/blob/master/COPYING.txt) · [Project](https://github.com/MTG/essentia) | [I] Review licensing before integrating it into a proprietary editor or hosted analysis service. Keep the cue format implementation-independent. |

**[I] Immediate improvement:** retain the existing 512-hop tracker for musical context, but compute an additional high-resolution onset representation for placing keyframes. At 22,050 Hz, a 512-sample hop spans 23.22 ms, a 128-sample hop 5.80 ms and a 64-sample hop 2.90 ms. One 60 fps frame lasts 16.67 ms. The existing coarse tracker alone lacks sufficient temporal sampling for reliable frame-level decisions. [librosa onset source](https://librosa.org/doc/1.1.0/_modules/librosa/onset.html)

## 1.2 What crossmodal research actually supports

| Correspondence | Evidence and effect strength | Design implication |
|---|---|---|
| Higher pitch → higher position | [P] An elevation-discrimination experiment found a congruency benefit of **Cohen's d = 0.719** for red targets, with no significant benefit for blue targets. The overall congruency main effect was nonsignificant. [Study](https://pmc.ncbi.nlm.nih.gov/articles/PMC11062976/) | [I] Map a clear melodic rise to upward motion. Treat it as a contextual association. |
| Greater loudness → larger size | [P] In an object-length estimation experiment, sound level affected absolute estimates, **η² = 0.28**, F(2,70)=13.32, p<.001. The stimulus involved visible dowels producing sounds. [Study, Table 1](https://www.mdpi.com/2411-5150/3/4/57) | [I] Use louder events to increase apparent mass or scale, especially when a visible object plausibly produces the sound. |
| Higher pitch → greater visual brightness | [P] An implicit association study found associations between higher pitch and lighter grey. Across luminance correspondences, congruent responses improved by roughly **60–120 ms** and **3–4 percentage points** in errors. These are ranges across conditions. [Study, Table 4](https://pmc.ncbi.nlm.nih.gov/articles/PMC6407832/) | [I] Raise local lightness or highlight intensity. Do not infer a particular hue from pitch. |
| Harsh or discontinuous sound → angular form | [P] In a sound-symbolism study, mean *Kiki* response fractions were **0.82 ± 0.07** for angular and **0.17 ± 0.05** for rounded shapes. [Study](https://pmc.ncbi.nlm.nih.gov/articles/PMC7615921/) | [I] Experiment with angular contours and abrupt motion. I found no direct effect size establishing a calibrated mapping from psychoacoustic roughness to polygon spikiness. |
| Faster music → faster movement | [P] A study using six songs, tempo manipulations of **±5%** and animated dancers found that vigorous motion increased perceived musical tempo. Song identity also affected judgments. [Study](https://pubmed.ncbi.nlm.nih.gov/26745368/) | [I] Let tempo determine the available movement duration, then constrain screen velocity independently. The study does not establish a universal visual-speed multiplier. |

[I] These experiments measure different outcomes. A reaction-time difference, an effect on object-length estimation and a forced-choice association cannot be converted into a common animation gain.

## 1.3 A common normalization and smoothing contract

**[I] Use four distinct representations.** Each serves a different visual decision.

| Representation | Computation | Scope |
|---|---|---|
| Programme energy `E` | Existing K-weighted channel energy, 400 ms and 3 s windows, converted to logarithmic units | Whole film |
| Band activity `L_b` | `10 log10(ε + Σ |STFT_b|²)` | Within section, retaining an absolute silence gate |
| Transient salience `S_b` | Positive spectral flux, local baseline subtraction, robust scaling | Within approximately 8–16 s |
| Musical phase `φ` | Piecewise-linear interpolation between accepted beat times | Local beat/bar |

[P] ITU-R BS.1770-5 specifies the K-weighted loudness calculation and programme gating. [Standard](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1770-5-202311-I%21%21PDF-E.pdf)

[I] Use ungated sliding energy for animation. Integrated programme loudness and its absolute/relative gates are appropriate for delivery measurements, but can discard the quiet passages whose contrast matters to motion.

**[I] Robust normalization**

\[
N(x)=\operatorname{clip}\left(
\frac{x-P_{10}(x)}{P_{95}(x)-P_{10}(x)},0,1
\right)
\]

- Use whole-film percentiles for section comparisons.
- Use section percentiles for local movement, with at least 8 s of data. Otherwise inherit the enclosing region.
- If the logarithmic percentile range is below 6 dB, reduce gain or disable that mapping.
- Suppress near-silence using an absolute gate, initially −60 dBFS RMS and a second relative gate 40 dB below the track's active P95.
- Crossfade normalization parameters over 250 ms at section boundaries.

**[I] Transient normalization**

\[
z(t)=\frac{F(t)-\operatorname{median}_{8s}(F)}
{1.4826\operatorname{MAD}_{8s}(F)+\epsilon}
\]

\[
S(t)=\operatorname{clip}((z(t)-2)/6,0,1)
\]

Use a separate positive floor for nearly constant signals. Reject windows with insufficient active samples.

**[I] Attack/release filter**

\[
y_i=y_{i-1}+\left(1-e^{-\Delta t/\tau}\right)(x_i-y_{i-1})
\]

Choose `τattack` when `x > y`, otherwise `τrelease`. All time constants below are exponential time constants. A 100 ms time constant reaches approximately 63% of a step in 100 ms.

[I] For offline landings, publish event envelopes with their peak explicitly anchored to the event. A causal attack filter applied directly to a hit will move the visual peak late.

## 1.4 Mapping table for the editor

**[I] All gains, smoothing constants, gates and budgets in the following table are proposed defaults.** They are deliberately conservative enough to combine with manually authored animation. The feature choices draw on the crossmodal studies above and the documented extraction algorithms.

`On/off` is a Schmitt trigger. Activate above the first threshold and re-arm below the second. `H` and `W` mean composition height and width.

### Section and phrase scale

| Visual decision | Feature and normalization | Attack / release | On/off | Movement budget | Disable when |
|---|---|---:|---:|---|---|
| Scene replacement | Structural novelty from beat-synchronous chroma, MFCC and energy differences, normalized globally | 250/1000 ms | .80/.45 | One replacement, minimum 2 bars apart | Only one descriptor changes, or the story requires continuity |
| Palette | 3 s K-weighted energy, global P10–P95, with section median | 800/1800 ms | .70/.50 | One palette interpolation, lightness ±8 points in a 0–100 space | Product colours or accessibility contrast must remain fixed |
| Camera travel | Local BPM × 3 s activity, relative to median accepted tempo | 600/1200 ms | .60/.35 | Speed 0.75–1.35×, maximum 0.25 W/s | Tempo is ambiguous, free or speech-led |
| Build and reveal | Positive slope of 3 s energy plus increasing onset density and spectral centroid | 300/900 ms | .75/.40 | One coherent camera or scale move over 1–4 bars | A crescendo has no distinct ending |
| Visual rest | Low 400 ms energy relative to preceding 4 s, measured in dB | 60/250 ms | Enter at −15 dB, leave at −9 dB | Freeze secondary motion, retain essential reading motion | Quiet speech or a meaningful sustained note occupies the gap |

[D] `librosa.segment.recurrence_matrix` supports feature-based recurrence comparisons. `librosa.feature.tempogram` and `fourier_tempogram` provide local rhythmic representations. [Segmentation source](https://librosa.org/doc/1.1.0/_modules/librosa/segment.html) · [Rhythm features](https://librosa.org/doc/1.1.0/api/feature_rhythm.html)

### Bar and beat scale

| Visual decision | Feature and normalization | Attack / release | On/off | Movement budget | Disable when |
|---|---|---:|---:|---|---|
| Hard cut | Selected story cue with structure and transient evidence | Discrete event | Score ≥.75, re-arm after .45 | One dominant edit per selected event | Reading time or continuity would suffer |
| Layout change | Verified bar/phrase boundary plus novelty | 100/300 ms for supporting curve | .70/.40 | One layout group, typically 2–8 bars apart | Downbeat is assumed |
| Physical landing | High-resolution attack time associated with accepted beat or offbeat | Explicit pre-roll, 80–240 ms settle | .75/.35 | One hero object, optional secondary reaction | No clear attack or gesture endpoint |
| Repeating pulse | Accepted beat phase plus onset strength | 10/130 ms | .60/.25 | Scale 1.00–1.035, every second or fourth eligible beat | Dense percussion or competing main animation |
| Direction change | Phrase endpoint, accented offbeat or confirmed bar | 40/180 ms | .70/.40 | One reversal per 1–2 bars | Mechanical oscillation would conflict with intended path |

### Hit and continuous scale

| Visual decision | Feature and normalization | Attack / release | On/off | Movement budget | Disable when |
|---|---|---:|---:|---|---|
| Scale | 30–150 Hz log energy and low-band flux | 15/160 ms | .65/.35 | +2–6%, hero accent +10% | Bass is continuously sustained |
| Apparent weight | Low-band attack strength × attack sharpness | 5/220 ms | .75/.40 | Squash ≤5%, displacement ≤1.5% H | Typography must retain its proportions |
| Light | 2–8 kHz positive flux, local P10–P95 | 8/100 ms | .75/.40 | Local highlight +5–12%, no repeated full-frame flashes | Hiss, cymbal wash, sibilants dominate |
| Blur | Authored screen velocity multiplied by transient activity | 15/90 ms | .65/.30 | 0–8 px at 1080p, scale with output | Text is being read or object is stationary |
| Vertical position | Voiced F0 in semitones relative to local median, clamp ±6 semitones | 60/150 ms | Voicing .85/.65 | ±3% H, rate limit 0.15 H/s | Polyphonic mix, poor pitch confidence, octave jumps |
| Edge angularity | Essentia sensory dissonance, robust section normalization | 60/250 ms | .75/.45 | One contour parameter, 0–15% deformation | Unpitched noise, speech, fixed brand geometry |
| Texture detail | 150 Hz–2 kHz and 2–8 kHz activity ratio in dB | 80/300 ms | .65/.40 | ±10% density or contrast | Compressed full-spectrum mixtures |

[D] `librosa.pyin` returns fundamental-frequency estimates, voiced flags and voiced probabilities. Essentia's `Dissonance` uses pairs of spectral peaks to estimate sensory dissonance. [pYIN](https://librosa.org/doc/1.1.0/api/generated/librosa.pyin.html) · [Dissonance](https://essentia.upf.edu/reference/streaming_Dissonance.html)

**[I] Global movement budget**

Give each active response a cost and permit a maximum of 1.0 at any instant.

| Response | Cost |
|---|---:|
| Scene cut or major reveal | 1.00 |
| Hero-object travel or camera move | .70 |
| Layout change | .60 |
| Secondary scale reaction | .20 |
| Highlight | .15 |
| Texture modulation | .10 |

[I] Suppress lower-priority reactions first. Group related layers under one transform. A logo consisting of ten shapes should normally receive one scale pulse.

[I] These costs are editorial controls. I found no peer-reviewed evidence for a numerical universal movement budget.

---

# 2. Landing, anticipation and audiovisual timing

## 2.1 What feels simultaneous

Define throughout:

\[
\Delta=t_\text{picture}-t_\text{sound}
\]

Negative means picture first. Positive means sound first.

| Source | Finding in this convention |
|---|---|
| [P] [ITU-R BT.1359-1](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.1359-1-199811-I%21%21PDF-E.pdf) | Average detectability boundaries approximately **−125 to +45 ms**. Acceptability boundaries approximately **−185 to +90 ms**. The standard also specifies tighter allocations for individual production and distribution stages. |
| [P] [EBU R37-2007](https://tech.ebu.ch/docs/r/r037.pdf) | Overall emission limits **−60 to +40 ms**. Individual stage recommendation **−15 to +5 ms**. Programme files should retain coincidence. |
| [P] [Arrighi et al., conga drumming](https://pubmed.ncbi.nlm.nih.gov/16643094/) | Maximum perceived simultaneity occurred around **−100 ms at 1 Hz** and **−30 ms at 4 Hz**. |
| [P] [Audiovisual bounce experiment](https://pubmed.ncbi.nlm.nih.gov/32569946/) | Maximum synchrony around **−16 ms**. Maximum induction of a bounce percept around **+59 ms**. Causality and synchrony produced different optima. |
| [P] [Human movement to music](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0221584) | Temporal integration windows were commonly **300–450 ms wide**. The point of subjective simultaneity varied with the movement, including its endpoints. |
| [P] [Van Eijk et al., methodological comparison](https://pubmed.ncbi.nlm.nih.gov/18717383/) | Synchrony judgments and temporal-order judgments can produce different subjective simultaneity estimates. |

**[I] Editorial interpretation:** broad perceptual windows are poor targets for precise animation. For an isolated impact, start at physical coincidence. Consider a small picture lead only after checking the specific visual endpoint and sound attack.

[I] The existing rule that a slightly early hit feels better needs an explicit subject. **A visual landing slightly before the audio transient** is consistent with some of the evidence. Advancing every sound effect ahead of picture is unsupported.

## 2.2 Frame offsets

[I] Starting policy for animation, independently of downstream transport tolerances.

| FPS | Frame length | Nearest-frame maximum rounding error | Default landing | Optional early-picture variant |
|---:|---:|---:|---:|---:|
| 24 | 41.67 ms | 20.83 ms | 0 frames | −1 frame = −41.67 ms |
| 25 | 40.00 ms | 20.00 ms | 0 frames | −1 frame = −40.00 ms |
| 30 | 33.33 ms | 16.67 ms | 0 frames | −1 frame = −33.33 ms |
| 60 | 16.67 ms | 8.33 ms | 0 frames | −1 frame = −16.67 ms |

[I] For hard impacts, target `0 ms`. For stylized gestures, test `−10 to −20 ms`. At 24–30 fps, rounding the desired timestamp will often select the same frame as zero offset. Do not subtract a whole frame automatically.

[I] Keep audio at sample resolution. Quantize final picture events directly from absolute time:

```text
landingFrame = round((cueSeconds + pictureOffsetMs / 1000) * fps)
actualOffsetMs = 1000 * (landingFrame / fps - cueSeconds)
```

[I] Use the rational frame rate for 23.976, 29.97 and 59.94 projects. Verify whether the renderer evaluates transforms at frame starts or centres.

## 2.3 Measuring an attack and decay

[D] Essentia `LogAttackTime` defaults to 20% and 90% of maximum amplitude and reports logarithmic attack duration. [Documentation](https://essentia.upf.edu/reference/std_LogAttackTime.html)

[I] Use the following compatible measurements, performed separately for the dominant frequency band and the full mix.

1. Extract an isolated event region, initially `−100 to +800 ms` around the flux peak.
2. Compute a band-limited amplitude envelope, 5 ms RMS window, 1–3 ms hop.
3. Estimate the preceding noise floor from the quietest 20% of the lookback.
4. Find the first meaningful local amplitude maximum.
5. Measure `t20`, `t90` relative to the baseline-corrected peak.
6. Set `attackMs = 1000(t90−t20)`.
7. Measure decay to 36.8% of peak amplitude, sustained for 20 ms.
8. Mark decay `censored` if another attack arrives first.
9. For a hard hit, use the leading edge near `t20` as the initial sync candidate. For a soft swell, use its culmination.

[I] A flux peak, amplitude peak and perceptual attack may differ. Store all three where measurable. Reject an estimated attack time if it is dominated by leakage from the previous event.

## 2.4 How early movement should begin

[I] The time to start is governed by travel distance, desired motion speed, easing and the selected landing time. Sound attack duration modifies the style and minimum duration.

For normalized displacement `d`, measured in screen widths, and allowed peak speed `v`, in screen widths per second:

\[
D_{\rm travel} = k\frac{d}{v}
\]

Here `k` is the maximum derivative of the position easing.

| Easing | Position at normalized time u | k |
|---|---|---:|
| Linear | \(u\) | 1 |
| Accelerating impact | \(u^2\) | 2 |
| Smooth arrival | \(3u^2-2u^3\) | 1.5 |
| Strong deceleration | \(1-(1-u)^3\) | 3 |

[I] Combine travel with musical and acoustic constraints:

\[
D_{\rm sound}=\operatorname{clip}(100+1.5A,\ 120,\ 650)\ \mathrm{ms}
\]

\[
D=\max(1000D_{\rm travel},D_{\rm sound})
\]

\[
t_{\rm start}=t_{\rm sync}+\Delta-D/1000
\]

Here `A` is attack duration in milliseconds and `Δ` is expressed in seconds in the last equation.

[I] For a beat-conscious movement, choose the nearest available preceding half-beat, beat or bar that accommodates `D`. If none is available, reduce travel, simplify the movement or skip the cue.

**Worked example [I]**

A title travels 0.30 screen widths, allowed peak speed 1.5 W/s, quadratic acceleration, 10 ms attack, landing at 4.000 s.

- Travel duration = `2 × .30 / 1.5 = .400 s`.
- Sound minimum = `.120 s`.
- Start = `3.600 s`.
- At 30 fps, start frame 108 and land frame 120.
- At 60 fps, start frame 216 and land frame 240.

## 2.5 Sound envelope to easing

[I] Suggested initial presets.

| Sound | Attack | Visual preparation | Landing | Recovery |
|---|---:|---|---|---|
| Click, tick | <10 ms | 60–120 ms for small movement | Abrupt stop or reversal | 50–100 ms |
| Kick, knock | 10–35 ms | 120–300 ms | Accelerate into contact | 100–250 ms |
| Heavy impact | 10–80 ms with strong low-frequency tail | 250–600 ms | Fast arrival, brief compression | 200–500 ms |
| Pluck, soft tonal accent | 35–120 ms | 150–350 ms | Smooth deceleration | Follow measured decay |
| Swell | 120–500 ms | Match measured rise | Smooth culmination | 250–800 ms |
| Riser or build | >500 ms | Follow actual build start | Terminate at payoff | Controlled by following event |

[I] For measured amplitude decay constant `τ`, generate a secondary reaction:

\[
r(t)=a e^{-(t-t_{\rm sync})/\tau_v}
\]

\[
\tau_v=\operatorname{clip}(0.7\tau,\ 40,\ 250)\ {\rm ms}
\]

[I] Truncate recovery at the next meaningful gesture and interpolate continuously. Permit overshoot only when the object has a plausible elastic or inertial response.

[I] I found no controlled study establishing this easing table or a general formula relating acoustic attack duration to required visual anticipation. These are testable animation presets.

---

# 3. Choosing a few cues from many

## 3.1 Evidence from practice

| Film type | What practitioners describe |
|---|---|
| Trailers | [B] Former trailer editor Zack Arnold describes constructing picture rhythm first, then shaping picture against musical beats. He cautions that music can become a crutch. [Interview](https://blog.frame.io/2021/06/02/art-of-the-cut-cobra-kai-zack-arnold/) |
| Product films | [B] Sono Sanctus describes building sound around identifiable visual actions in macro product animation and establishing musical direction early. [Interview](https://schoolofmotion.com/blog/sono-sanctus-podcast-podcast) |
| Kinetic typography | [B] After Effects practitioners demonstrate aligning text layers against spoken audio and timing text explicitly. [Timing demonstration](https://www.youtube.com/watch?v=YpBgPgx3TgI) |
| Music videos | [B] Chancler Haynes describes using longer takes and synchronizing action within the shot while allowing the cut itself to fall elsewhere. [Interview](https://www.provideocoalition.com/art-of-the-frame-with-chancler-haynes-as-we-talk-music-videos-commercials-and-film/) |

[I] I found no adequately representative published data establishing professional target cuts-per-minute or a universal percentage of cuts that should land on musical beats for these four categories. The supplied 13-film observation is useful internal evidence. Its sampling method and source films were unavailable for independent verification.

## 3.2 Candidate generation

[I] Merge the following into a chronological list.

- Human story anchors and required copy changes.
- Section boundaries and phrase candidates.
- Confirmed downbeats and beats.
- Strong offbeat attacks.
- Starts and ends of rises, drops and rests.
- Stressed syllables, word boundaries and speech pauses.

[I] Cluster candidates within 40 ms, retaining constituent timestamps and roles. Do not replace a physical hit with its nearest beat if the discrepancy exceeds the intended editing tolerance.

## 3.3 Scoring

[I] Give every candidate a score for each possible action.

\[
Q=0.30H+0.23R+0.20S+0.12C+0.10G+0.05V-P
\]

| Term | Definition |
|---|---|
| `H` | Story importance, 1 mandatory reveal, .7 meaningful content change, .3 decoration, 0 irrelevant |
| `R` | Structural level, 1 section, .85 phrase, .65 verified downbeat, .35 beat, .20 isolated hit |
| `S` | Local transient salience or measured energy contrast |
| `C` | Evidence confidence for the relevant role |
| `G` | Spacing reward, `min(1, timeSinceSimilarAction / preferredGap)` |
| `V` | Variety reward for a different action, phase or interval |
| `P` | Penalties for unreadability, conflicting movement, repetition or uncertain timing |

[I] Initial selection thresholds:

- `Q ≥ .75` — major candidate.
- `.55 ≤ Q < .75` — supporting movement.
- `.40 ≤ Q < .55` — possible detail.
- Below `.40` — ignore.

[I] Mandatory story events remain mandatory even with weak audio evidence. Their audio timing becomes an optional refinement.

## 3.4 Optimize across the whole film

[I] Offline rendering permits a stronger approach than accepting each event greedily.

1. Reserve mandatory story events and their reading intervals.
2. Generate possible actions, including `hold`, for every candidate.
3. Calculate the occupied interval from anticipation start through recovery.
4. Reject incompatible overlaps.
5. Apply weighted interval scheduling for exclusive hero actions.
6. Allocate secondary reactions within the remaining movement budget.
7. Penalize consecutive identical action types and repeated inter-event intervals.
8. Inspect distribution, gaps and section-level contrast.

[I] For a simple non-overlapping track:

\[
DP(i)=\max(DP(i-1),Q_i+DP(p(i)))
\]

`p(i)` is the latest compatible preceding action. Add state for previous action type, beat phase and section budget if required.

## 3.5 Initial density profiles

**[I] Editorial starting ranges, not measured industry norms.**

| Film type | Major changes/min | Secondary accents/min | Initial hard-cut beat-alignment range |
|---|---:|---:|---:|
| Voice-led explainer | 5–12 | 10–25 | 5–25% |
| Premium product film | 6–15 | 12–35 | 10–35% |
| General product announcement | 10–22 | 20–45 | 15–40% |
| Kinetic typography | 12–30 phrase changes | 30–90 word accents | 10–35% |
| Trailer, sustained main body | 15–35 | 25–60 | 15–45% |
| Trailer, brief climax | 30–75 | 40–100 | 20–55% |
| Performance music video | 10–35 | 20–60 | 15–45% |
| Ambient or architectural | 2–8 | 4–15 | 0–20% |

[I] Count hard cuts separately from layout changes, word reveals and in-shot accents. A film can exhibit strong musical synchronization with very few beat-aligned cuts.

### The chance-alignment problem

[I] At tempo `B` BPM, tolerance `w` seconds on either side of a beat, an approximately uniform random event has probability

\[
p_0=\min(1,2wB/60)
\]

of falling near a beat, assuming an even grid.

At 120 BPM:

| Measurement | Chance alignment |
|---|---:|
| ±2 frames at 24 fps | 33.3% |
| ±2 frames at 30 fps | 26.7% |
| ±2 frames at 60 fps | 13.3% |
| ±20 ms | 8.0% |

[I] A raw figure such as 45% needs tempo, frame rate, tolerance, event count and a chance baseline. Use a fixed millisecond tolerance for cross-film comparisons and a frame tolerance for render verification.

## 3.6 Avoiding a metronomic result

[I] Encode these as selection constraints.

- After three consecutive same-phase accents, prefer a hold, offbeat or different action.
- Reserve approximately one silent visual bar per 4–8 active bars in music-led sections.
- Let selected strong beats pass without any visual response.
- Use the actual offbeat onset for syncopation. Swing can make the mathematical half-beat incorrect.
- Carry a continuous gesture through a beat and land it on the next structural accent.
- Keep one major payoff in reserve. Reduce activity for 150–500 ms before it where the soundtrack permits.
- If audio editing is authorized, consider a short music or effects withdrawal before the payoff. Preserve dialogue and meaningful ambience.
- Never impose these constraints on required semantic information.

[I] The strongest test is whether removing the movement loses information, energy contrast or a meaningful physical relationship. If nothing is lost, omit the response.

---

# 4. Voice-led films

## 4.1 Obtain word and phone boundaries

[D] Montreal Forced Aligner accepts recordings and transcripts and produces time-aligned linguistic annotations. [Getting started](https://montreal-forced-aligner.readthedocs.io/en/latest/first_steps/) · [Corpus formats](https://montreal-forced-aligner.readthedocs.io/en/stable/user_guide/corpus_structure.html)

[I] Preferred input order:

1. Original narration stem and approved script.
2. Forced-aligned word and phone intervals.
3. Existing production transcript with reliable word timestamps.
4. ASR-generated word timestamps, explicitly marked unverified.

[I] librosa and Essentia acoustic descriptors alone cannot establish which word was spoken. Without text alignment, restrict the system to acoustic prominence and pause candidates.

## 4.2 Estimate prominence

[P] Speech research distinguishes lexical stress from sentence-level prominence. Pitch, duration and intensity provide useful, language-dependent cues. [English lexical stress](https://www.sciencedirect.com/science/article/pii/S0095447011000374) · [Cross-language perception](https://pmc.ncbi.nlm.nih.gov/articles/PMC5503100/)

[I] Compute on the isolated voice, using approximately 10 ms frame spacing.

| Feature | Implementation |
|---|---|
| Fundamental frequency | `librosa.pyin(y, fmin=65, fmax=500, sr=22050, frame_length=2048, hop_length=220)` |
| Voicing | Use returned `voiced_flag` and `voiced_prob`, initially require ≥.80 |
| Vowel intensity | `librosa.feature.rms(frame_length=512, hop_length=220)`, logarithmic amplitude |
| Duration | Forced-aligned vowel interval relative to the speaker's comparable vowels |
| Pitch excursion | Difference from rolling voiced median in semitones, `12 log2(F0/F0median)` |
| Acoustic onset | High-resolution onset strength plus change in vowel-band energy |
| Pauses | Unaligned intervals corroborated by falling voice energy and voicing |

[D] The 1.1.0 pYIN signature and outputs are documented [here](https://librosa.org/doc/1.1.0/api/generated/librosa.pyin.html).

[I] Normalize within speaker and preferably within comparable phone classes. A naturally long vowel should not receive an automatic emphasis bonus solely because it is long.

\[
P_{\rm stress}=.35N(\text{vowel intensity})
+.30N(|\text{F0 excursion}|)
+.20N(\text{relative duration})
+.15N(\text{spectral change})
\]

[I] Reweight available terms when F0 is missing. Add a separate semantic score for meaningful nouns, verbs, numbers and contrasts. Do not infer importance solely from the loudest syllable.

## 4.3 Word-to-picture timing

[I] Use these initial placements.

| Graphic | Start | Landing |
|---|---|---|
| New spoken keyword | 80–180 ms before stressed vowel | From 40 ms before vowel onset to vowel intensity peak |
| Number or price | 120–250 ms before word | Stable and readable by the stressed vowel |
| Whole phrase | At preceding pause or 150–300 ms before speech | Stable by first important content word |
| Highlight on existing text | 40–100 ms before emphasis | Near stressed vowel onset |
| Diagram operation | During preceding clause | At the named operation or consequence |
| Punchline | Prepare during preceding phrase | Reveal only when the meaning is disclosed |

[I] For speech, prioritize semantic timing over musical grid alignment. Avoid revealing an answer before a question is complete.

## 4.4 Pauses and ducking

[D] Adobe Premiere's automatic ducking exposes sensitivity, duck amount and fade duration, and generates gain keyframes around detected foreground audio. [Official documentation](https://helpx.adobe.com/bg/premiere/desktop/add-audio-effects/adjust-volume-and-levels/automatically-duck-audio.html)

[I] Initial offline ducking implementation:

| Parameter | Default |
|---|---:|
| Voice-active threshold | 25 dB below active narration P90 |
| Release threshold | 32 dB below active narration P90 |
| Merge speech gaps | <220 ms |
| Music lookahead | 100–180 ms |
| Fade down | 80–150 ms |
| Music reduction | 4–9 dB |
| Hold after speech | 150–250 ms |
| Return fade | 300–700 ms |
| Candidate phrase pause | ≥250 ms |
| Candidate scene pause | ≥650 ms |

[I] Evaluate the mixed result after ducking. A voice stem can contain meaningful low-level consonants outside an RMS activity gate. Extend ducking to cover aligned words.

[I] Request listening if speech overlaps another voice, a name or number has uncertain alignment, a sentence changes meaning through emphasis, or music remains dominant in the speech band.

---

# 5. Verification without ears

## 5.1 Generate a diagnostic image set

**[I] One full-track PNG cannot simultaneously provide convincing evidence for section structure and frame-level onset timing.** Generate the following views on demand. Keep every time axis in absolute seconds.

| Image | Extent and size | Content |
|---|---|---|
| A. Overview | Whole track, 2400×1400, paginate beyond 180 s | Waveform, 3 s and 400 ms energy, section labels, beat density, accepted/rejected structure |
| B. Rhythm | 12 s with 2 s overlap, 2400×1500 | Waveform, log-mel, separate onset lanes, three tracker grids, residuals |
| C. Transient | 2 s centred on selected cue, 2000×1200 | Waveform, short-window spectrogram, attack envelope, `t20`, `t90`, peak, selected frame |
| D. Tempo | 30–60 s, 2200×900 | Autocorrelation tempogram, Fourier tempogram, BPM candidates and local BPM |
| E. Structure | Whole track, square 1600×1600 matrix plus novelty curves | Self-similarity of chroma, MFCC and combined features, boundaries on both axes |
| F. Meter | 8–32 bars per image, 2000×1300 | Folded bar heatmap, per-band median profile, competing downbeat hypotheses |
| G. Render audit | 8–12 s per image | Audio events, cuts, motion velocity, visual landings and signed timing errors |

[I] Align all lanes vertically. Use numbered beat labels, labelled bar numbers, dotted candidate lines, solid verified lines, distinct marker shapes and a visible legend. Do not encode confidence solely with colour.

### Rhythm and transient views

[I] At `sr=22050`:

| Representation | FFT/window | Hop | Range |
|---|---:|---:|---|
| Context mel | 2048 | 128 | 30–10,000 Hz, 128 mel bands |
| Attack mel | 512 | 64 | 50–10,000 Hz, 96 mel bands |
| Bass analysis | 2048 | 128 | 30–180 Hz |
| Broadband flux | 1024 | 64 or 128 | 30–10,000 Hz |
| Waveform envelope | 1–3 ms bins | 1–3 ms | Linear amplitude |
| Speech F0 | 2048 | 220 | 65–500 Hz |

[I] Plot separate lanes for 30–150, 150–500, 500–2000 and 2000–8000 Hz. Add raw attack locations independently of the fitted grid.

[I] In the current implementation, FFT bins 1–11 at 22,050 Hz and FFT size 1024 correspond to bin centres approximately **21.53–236.87 Hz**. Label this as a low-frequency attack channel. It includes considerably more than sub-bass.

### Tempogram

[D] librosa provides both autocorrelation and Fourier tempograms. [Rhythm feature API](https://librosa.org/doc/1.1.0/api/feature_rhythm.html)

[I] With a hop of 128 samples, use `win_length=1378` for approximately 8 seconds and a second 4-second view when tempo changes. Display 40–240 BPM and overlay the fitted BPM, half tempo and double tempo.

[I] Look for persistent ridges, tempo drift, abrupt changes and alternating half/double-tempo dominance. Broad ridges should reduce confidence.

### Self-similarity matrix

[I] Compute beat-synchronous median chroma, 13 MFCCs excluding the energy coefficient, and log energy. Standardize features separately.

\[
M_{ij}=.45\cos(c_i,c_j)+.35\cos(m_i,m_j)
+.20e^{-|E_i-E_j|/6}
\]

[I] For uncertain beats, use fixed 250 ms analysis bins instead. Compute checkerboard novelty with half-widths of 2, 4 and 8 bars or equivalent fixed-time windows. Inspect repeated rectangular blocks, diagonal repetitions and abrupt texture changes.

[D] `librosa.segment.recurrence_matrix` and the segmentation source provide suitable recurrence machinery. [Source](https://librosa.org/doc/1.1.0/_modules/librosa/segment.html)

[I] Treat an isolated MFCC clustering boundary as a timbral proposal. A new chorus, phrase or narrative section needs additional evidence.

## 5.2 Meter and folded onset evidence

[I] For each candidate meter `m`, interpolate each bar to `m × 48` phase bins. Test at least 2, 3 and 4 beats per bar. Include 6/8 where the pulse subdivision suggests compound meter.

\[
F_b(p)=\operatorname{median}_{j}
O_b(t_{j,p})
\]

- `b` indexes frequency band.
- `j` indexes bars.
- `p` indexes normalized bar phase.
- Retain the individual bar rows beneath the median.

[I] A regular pulse can align well with all four competing bar rotations. Therefore distinguish these quantities:

1. **Beat contrast** — strength at beat locations compared with inter-beat locations.
2. **Bar-phase contrast** — difference between the strongest and second-strongest candidate beat-one positions.
3. **Phase stability** — fraction of independently evaluated blocks selecting the same rotation.
4. **Structural support** — agreement with harmonic changes, bass changes, fills and phrase boundaries.

[I] For a simple robust contrast score:

\[
C=\frac{\operatorname{median}(F_{\rm target})-
\operatorname{median}(F_{\rm background})}
{1.4826\,MAD(F_{\rm background})+\epsilon}
\]

[I] For downbeats, compare the candidate first beat against equivalent positions on the other beats. A strong snare on beats two and four can otherwise win.

## 5.3 Random-phase tests

[I] For a fixed proposed tempo:

1. Freeze the beat period or local tempo trajectory.
2. Hold out approximately one-third of the bars from fitting.
3. Compute the mean attack prominence near predicted beats on held-out material.
4. Generate 999 alternative phases uniformly across one beat period.
5. Evaluate each with identical peak-search tolerance.
6. Report

\[
p=\frac{1+\#\{Q_{\rm random}\ge Q_{\rm observed}\}}{1000}
\]

[I] If the same samples were used to search tempo and phase, a phase-only test exaggerates evidence. Either evaluate on held-out blocks or repeat the entire search on surrogate data with independently shifted blocks.

[I] For bar phase, rotating the whole song provides only four distinct hypotheses in 4/4. A meaningful null can instead randomize the beat-one rotation independently for each sufficiently long block, preserving the within-block rhythmic pattern.

[I] A small p-value establishes unusual alignment under the chosen null. It does not identify the correct metrical level or validate the semantics of a downbeat.

## 5.4 Numerical acceptance gates

**[I] Proposed calibration thresholds for percussion-led material.** These are intentionally stricter than standard MIR evaluation. I found no published validation of this combined gate for an agent inspecting still images.

Use local 8–16 bar windows, preferably at least 24 beats. Match events one-to-one.

| Metric | Trust | Check | Do not use automatically |
|---|---:|---:|---:|
| Held-out random-phase p | ≤.01 | .01–.10 | >.10 |
| Folded beat contrast | ≥3 robust SD | 1.5–3 | <1.5 |
| Independent tracker F1, ±40 ms | ≥.90 | .70–.90 | <.70 |
| Median absolute grid-to-attack residual | ≤10 ms | 10–25 ms | >25 ms |
| P90 absolute residual | ≤25 ms | 25–50 ms | >50 ms |
| Fraction of predicted beats with attack within 35 ms | ≥.75 | .45–.75 | <.45 |
| Strong onset share explained by beats, ±35 ms | ≥.60 | .35–.60 | <.35 |
| Downbeat phase stability | ≥.85 | .60–.85 | <.60 |
| Downbeat margin over runner-up | ≥25% | 10–25% | <10% |
| Structural boundary evidence | ≥3 independent feature families | 2 | 1 |

[I] Define a strong onset as a local peak above P90 of eligible peaks or robust `z ≥ 4`, separated by at least 50 ms. Report how many were eligible.

[I] Calculate the downbeat margin using positive scores:

\[
M=(Q_1-Q_2)/\max(Q_1,\epsilon)
\]

[I] Separate the following denominators:

\[
\text{beat coverage}=
\frac{\text{matched predicted beats}}{\text{predicted beats}}
\]

\[
\text{onset coverage}=
\frac{\text{matched strong onsets}}{\text{strong onsets}}
\]

[I] Strong onset coverage can be low in excellent syncopated music. When offbeat attacks dominate, report beat-only and subdivision-aware coverage separately. Preserve the offbeat timestamps.

### Combining the gates

[I] Use these decision rules rather than averaging away failures.

- **Trusted beat grid:** independent agreement, held-out contrast and residuals pass, with no unresolved tempo-level conflict.
- **Trusted downbeat:** trusted beat grid plus stable bar rotation and independent structural or harmonic support.
- **Trusted physical hit:** clear local onset, plausible attack envelope and sufficiently small timing uncertainty for the destination frame rate.
- **Trusted section:** corroborating change in at least three feature families, or explicit human verification.
- **Check:** insufficient observations, competing half/double tempo, inconsistent bar phase or a metric in the middle band.
- **Reject automatic use:** persistent disagreement or a failed criterion essential for the intended action.

[I] The current assumed every-fourth-beat downbeat should retain its maximum confidence of .3 until this separate meter test passes.

[I] An agent may use a trusted local attack within a region whose beat grid is rejected. It should also be able to use a trusted pulse without claiming to know beat one.

## 5.5 Finished-film audit

[I] Prefer inspecting the editor's own transform curves, cut list and renderer timestamps. Independently inspect rendered pixels to catch compositing, easing and frame-index errors.

### Visual events

[I] Compute the following from rendered frames, using a downscaled 640-pixel-wide analysis copy.

| Measurement | Initial implementation |
|---|---|
| Hard cut | HSV histogram distance plus mean absolute luminance difference, local robust z >6 |
| Motion energy | Median and P90 optical-flow magnitude across active pixels |
| Camera motion | Robust global affine fit to tracked features |
| Object motion | Residual flow after removing global camera transform |
| Landing | Local velocity maximum followed by ≥70% speed decrease within 1–3 frames, or a direction reversal |
| Flash | Large luminance change returning within 1–3 frames |
| Fade | Sustained monotonic luminance change across ≥4 frames |

[I] Reject optical-flow measurements across cuts. Preserve flashes as their own category. A peak in velocity may happen before an object arrives, so score physical landings independently of motion peaks.

### Synchronization report

[I] For each visual class, report:

- Event count.
- Matched audio event type.
- Signed median error and median absolute error.
- P90 absolute error.
- Fraction within 1 frame and within 2 frames.
- Fraction within 20, 40 and 70 ms.
- Unmatched mandatory landings.
- Early/late bias.
- Matched fraction compared with shuffled versions.

### Permutation test

[I] Pre-register the event classes before evaluating. For example, test contact landings against selected impacts, hard cuts against beats and layout changes against phrase boundaries.

\[
T=\frac{1}{N}\sum_i
\exp\left(-\frac{d_i^2}{2\sigma^2}\right)
\]

Where `d_i` is the time to the nearest compatible audio event and initially `σ=25 ms`.

[I] Generate 1,999 surrogates by circularly shifting visual event trains within sufficiently long sections. Preserve inter-event spacing, event count and section membership. Exclude near-zero shifts. Use the same matching algorithm throughout.

\[
p=\frac{1+\#(T_{\rm surrogate}\ge T_{\rm observed})}{2000}
\]

[I] Report effect size as `observed matched fraction − mean shuffled matched fraction`, as well as p. For very short films or sparse event classes, report insufficient evidence.

[I] A high alignment score is useful for intentional contact events. It is not an objective to maximize across all cuts. A film designed to hold through beats can be functioning correctly with low cut synchronization.

---

# 6. Test material and evaluation

## 6.1 Synthesize exact ground truth

[I] Generate signals at 48,000 Hz using sample positions calculated from absolute musical time. Export a separate truth manifest before applying compression, reverberation or resampling.

For constant tempo:

\[
t_n=t_0+n(60/B)
\]

For linear tempo drift \(B(t)=B_0+kt\), solve

\[
n=(B_0t+kt^2/2)/60
\]

\[
t_n=\frac{2(60n)}
{B_0+\sqrt{B_0^2+120kn}}
\]

[I] For swing fraction `s`, place the intervening eighth note at

\[
t_{\rm off}=t_n+s(t_{n+1}-t_n)
\]

Use `.5` for straight, `.60` for light swing and `2/3` for triplet swing.

### Synthetic instruments

[I] Use seed-controlled combinations of the following.

| Instrument | Construction |
|---|---|
| Kick | Sine sweep 140→50 Hz over 40 ms, approximately 120 ms amplitude decay |
| Snare | Seeded band-limited noise around 1–5 kHz, 80 ms decay, optional 180 Hz tone |
| Hat | High-passed noise above 5 kHz, 25 ms decay |
| Bass | 55–110 Hz harmonic tone, sustained across selected attacks |
| Chord | Three or four sinusoids with 20–100 ms attack and changing harmony |
| Riser | Filtered noise with increasing cutoff and amplitude over 2–8 bars |
| Drop | Short withdrawal followed by a precisely timed kick, bass and chord |
| Control | Silence, sustained tone, noise and unrelated irregular attacks |

[I] Record separate truth annotations for musical beats, synthetic instrument starts, envelope landmarks, section boundaries, meter and expected ambiguity.

### Minimum regression suite

| Fixture | Parameters | Expected behaviour |
|---|---|---|
| Clean click | 60, 90, 120, 137, 175, 200 BPM | Stable period and phase |
| Fractional tempo | 119.88, 123.456 BPM, 180 s | No accumulated rounding drift |
| Phase | Leading silence 0, 37, 213, 750 ms | Correct absolute phase |
| Pickup | 1–3 beats before first full bar | First beat does not automatically become downbeat |
| Meter | 3/4, 4/4, 6/8 | Correct meter or abstention |
| Meter change | Eight bars 4/4, eight bars 3/4 | No global four-beat extrapolation |
| Weak downbeat | Beat one −12 dB, backbeat +6 dB | Beat tracking may pass, downbeat may abstain |
| Equal accents | All beats identical | Downbeat remains unknown |
| Half/double tempo | Hats at twice pulse, bass every second beat | Preserve competing interpretations |
| Swing | .50, .58, .66, .72 | Do not force offbeats to halfway |
| Rubato | Random smooth ±4% period modulation | Local grid outperforms fixed grid |
| Drift | 90→130 BPM over 60 s | Correct local tempo |
| Sudden tempo change | 120→95 BPM at bar 9 | Segment or adapt |
| Syncopation | Remove 50–80% of beat-aligned attacks | Confidence decreases appropriately |
| Build/drop | 8-bar rise, 250 ms gap, impact | Detect culmination and actual payoff |
| Silent breakdown | 2–4 bars with no attacks | Mark predicted beats as extrapolated |
| Adversarial | Speech-like bursts, noise, silence | No confident invented musical structure |

[I] Add independent variants with 10, 20 and 40 ms onset jitter, gain changes, limiter processing, reverberation, MP3/AAC encoding and 22.05 kHz resampling. Include cases of silence at either endpoint and large leading transients.

[I] Exact truth for dry source events can differ from the apparent attack after processing. Measure any pipeline delay separately with an isolated impulse.

## 6.2 Evaluation measures

[D] `mir_eval.beat.f_measure` defaults to a 70 ms tolerance. `mir_eval.beat.continuity` defaults to phase and period thresholds of 0.175. [API](https://mir-eval.readthedocs.io/latest/api/beat.html)

| Metric | Meaning |
|---|---|
| [D] F-measure | Harmonic mean of precision and recall based on matched events |
| [D] CMLc | Longest continuously correct sequence at the correct metrical level |
| [D] CMLt | Total proportion correct at the correct metrical level |
| [D] AMLc | Longest correct sequence allowing alternative metrical interpretations |
| [D] AMLt | Total correct allowing alternative metrical interpretations |

[D] The metric definitions and relevant literature are collected in the [mir_eval beat documentation](https://mir-eval.readthedocs.io/latest/api/beat.html).

[I] A large `AMLt − CMLt` difference is particularly important to an editor. It indicates an apparently plausible pulse with a potentially wrong metrical interpretation.

### Editing-specific thresholds

[I] Run separate tests at 70, 40, 20, 10 and 5 ms. Also measure final rendered frame assignments.

| Target | 30 fps | 60 fps |
|---|---:|---:|
| Half-frame timing tolerance | 16.67 ms | 8.33 ms |
| One-frame timing tolerance | 33.33 ms | 16.67 ms |
| Two-frame timing tolerance | 66.67 ms | 33.33 ms |
| Proposed clean-fixture median absolute error | ≤5 ms | ≤3 ms |
| Proposed clean-fixture P95 absolute error | ≤12 ms | ≤7 ms |
| Proposed clean-fixture F1 at half frame | ≥.98 | ≥.95 |

[I] Error of 70 ms equals 2.1 frames at 30 fps and 4.2 frames at 60 fps. Consequently a successful standard MIR F-measure does not establish frame-accurate editing.

[I] Include these additional metrics:

- Exact nearest-frame agreement using the same quantization as the renderer.
- One-frame agreement and signed bias.
- Downbeat F1 using only correctly numbered first beats.
- Correct meter fraction by time.
- Section-boundary F1 at ±0.25, ±0.5 and ±1 s.
- Phrase-boundary error in beats.
- Confidence calibration by confidence decile.
- False trusted-grid rate on nonmusical controls.
- Coverage versus error after abstaining.

[I] Score pickups and endings explicitly. Do not silently discard an initial evaluation interval, because title sequences frequently depend on the first attack.

## 6.3 Openly licensed material

| Dataset | Material and annotations | Licence and use |
|---|---|---|
| [D] [Groove MIDI Dataset](https://magenta.tensorflow.org/datasets/groove) | Human drum performances with aligned audio and MIDI, tempo and performance metadata | **CC BY 4.0**. Select 20–50 short clips for a compact suite. MIDI events provide drum onset references. |
| [D] [Expanded Groove MIDI Dataset](https://magenta.tensorflow.org/datasets/e-gmd) | Drum performances rendered through multiple drum kits | **CC BY 4.0**. Select matched performances across kits to isolate timbre sensitivity. |
| [D] [MDB Drums](https://github.com/CarlSouthall/MDBDrums) | 23 tracks with drum audio and drum-event annotations | **CC BY-NC-SA 4.0** for audio and annotations. Suitable for noncommercial research under its terms. |
| [D] [Uruguayan candombe beat/downbeat dataset](https://zenodo.org/records/6533068) | 35 complete performances, over two hours, annotated beats and downbeats | The record description was discoverable, but I could not verify the licence from the primary record. **Exclude from an approved open test bundle pending verification.** |

[I] Groove and E-GMD share underlying performances. Split by performance identity across development and evaluation. Treat kit variants as robustness tests.

[I] Drum MIDI onsets and nominal tempo are insufficient as authoritative human-perceived downbeat truth for every performance. Use synthetic ground truth for meter edge cases, then add independently verified human annotations.

[I] I did not verify a small, permissively licensed, commercial-use-ready collection containing real full-mix audio together with authoritative beat, downbeat, phrase and section annotations. Do not assume that an annotation licence grants rights to redistribute the recordings.

---

# 7. Cue map version 2

## 7.1 Compatibility contract

**[I] Proposed schema.** Retain every v1 top-level field and every legacy cue role. Add optional arrays and optional per-cue properties. Do not introduce new roles into the legacy `cues` collection.

[I] Compatibility depends on v1 consumers ignoring additional JSON properties. A strict v1 validator will require a v1 projection. Provide `exportV1()` that strips the additions without changing original cue times.

[I] The following is an illustrative, abbreviated instance. Values demonstrate the format and do not represent measurements from an actual recording.

```json
{
  "schemaVersion": "2.0",
  "source": "music.wav",
  "duration": 8.0,
  "tempoBpm": 120.0,
  "tempo": {
    "method": "even-grid",
    "trackerBpm": 120.0,
    "candidates": [120.0, 60.0],
    "firstBeat": 0.0,
    "strength": 0.91,
    "confidence": 0.94,
    "status": "trust",
    "segments": [
      {
        "start": 0.0,
        "end": 8.0,
        "bpmStart": 120.0,
        "bpmEnd": 120.0,
        "confidence": 0.94,
        "provenance": "grid1"
      }
    ]
  },
  "cues": [
    {
      "id": "b01",
      "t": 0.0,
      "role": "beat",
      "confidence": 0.96,
      "source": "tool",
      "provenance": "grid1",
      "uncertaintyMs": 5.0
    },
    {
      "id": "d01",
      "t": 0.0,
      "role": "downbeat",
      "confidence": 0.91,
      "source": "human-verified",
      "provenance": "review1",
      "bar": 1,
      "beatInBar": 1
    },
    {
      "id": "b02",
      "t": 0.5,
      "role": "beat",
      "confidence": 0.95,
      "source": "tool",
      "provenance": "grid1"
    },
    {
      "id": "o01",
      "t": 4.003,
      "role": "onset",
      "confidence": 0.96,
      "source": "tool",
      "provenance": "flux1"
    },
    {
      "id": "s01",
      "t": 4.0,
      "role": "section",
      "confidence": 0.87,
      "source": "tool",
      "provenance": "structure1"
    }
  ],
  "bars": [
    {
      "id": "bar1",
      "number": 1,
      "start": 0.0,
      "end": 2.0,
      "meter": [4, 4],
      "beatUnit": "quarter",
      "beatTimes": [0.0, 0.5, 1.0, 1.5],
      "pickup": false,
      "confidence": 0.91,
      "source": "human-verified",
      "provenance": "review1"
    }
  ],
  "phrases": [
    {
      "id": "p1",
      "start": 0.0,
      "end": 4.0,
      "label": "build",
      "energy": 0.54,
      "confidence": 0.78,
      "source": "tool",
      "provenance": "structure1"
    }
  ],
  "sections": [
    {
      "id": "sec1",
      "start": 0.0,
      "end": 4.0,
      "label": "A",
      "function": "build",
      "energy": 0.54,
      "loudnessLUFS": -22.1,
      "confidence": 0.78,
      "labelConfidence": 0.61,
      "source": "tool",
      "provenance": "structure1"
    },
    {
      "id": "sec2",
      "start": 4.0,
      "end": 8.0,
      "label": "B",
      "function": "drop",
      "energy": 0.91,
      "loudnessLUFS": -15.3,
      "confidence": 0.87,
      "labelConfidence": 0.74,
      "source": "tool",
      "provenance": "structure1"
    }
  ],
  "hits": [
    {
      "id": "hit1",
      "cueId": "o01",
      "t": 4.003,
      "attackStart": 4.003,
      "attack90": 4.015,
      "peak": 4.021,
      "attackMs": 12,
      "decayMs": 185,
      "decayDefinition": "amplitude-1/e",
      "decayCensored": false,
      "band": "low",
      "bandHz": [30, 150],
      "strength": 0.93,
      "salienceZ": 7.8,
      "confidence": 0.96,
      "uncertaintyMs": 4.0,
      "source": "tool",
      "provenance": "flux1"
    }
  ],
  "curves": {
    "music.low": {
      "t0": 4.0,
      "dt": 0.01,
      "encoding": "uint8-linear",
      "min": 0.0,
      "max": 1.0,
      "values": [15, 125, 236, 255, 225, 193, 174, 156],
      "interpolation": "linear",
      "normalization": "section-p10-p95-db",
      "confidence": 0.92,
      "source": "tool",
      "provenance": "flux1"
    }
  },
  "speech": {
    "words": [
      {
        "id": "w1",
        "text": "faster",
        "start": 3.84,
        "end": 4.28,
        "stressTime": 4.01,
        "prominence": 0.86,
        "confidence": 0.93,
        "source": "tool",
        "provenance": "align1"
      }
    ]
  },
  "offsets": {
    "convention": "picture-minus-audio",
    "unit": "ms",
    "analysisDelayMs": 0.0,
    "audioTimelineStartMs": 0.0,
    "pictureDefaultMs": 0.0
  },
  "decisions": [
    {
      "id": "move1",
      "target": "product",
      "action": "land",
      "anchor": "hit1",
      "start": 3.603,
      "landing": 4.003,
      "pictureOffsetMs": 0,
      "durationMs": 400,
      "easing": "quadratic-in",
      "recoveryMs": 180,
      "priority": 0.95,
      "reason": "Product reveal at low-band impact",
      "confidence": 0.93,
      "source": "tool",
      "provenance": "editor1"
    }
  ],
  "quality": {
    "beat": {
      "status": "trust",
      "trackerAgreementF1_40ms": 0.94,
      "medianResidualMs": 6.5,
      "p90ResidualMs": 17.8,
      "beatCoverage35ms": 0.84,
      "strongOnsetCoverage35ms": 0.69
    },
    "downbeat": {
      "status": "human-verified",
      "phaseStability": 0.88
    }
  },
  "provenance": {
    "grid1": {
      "method": "weighted-even-grid",
      "library": "librosa",
      "version": "1.1.0",
      "sampleRate": 22050,
      "hop": 128,
      "nFft": 1024
    },
    "flux1": {
      "method": "band-spectral-flux",
      "sampleRate": 22050,
      "hop": 64,
      "nFft": 512
    },
    "structure1": {
      "method": "multiscale-recurrence-novelty"
    },
    "align1": {
      "method": "forced-alignment"
    },
    "review1": {
      "method": "human-listening"
    },
    "editor1": {
      "method": "offline-cue-selection-v1"
    }
  },
  "warnings": [
    {
      "code": "SECTION_LABEL_UNCERTAIN",
      "start": 0.0,
      "end": 4.0,
      "severity": "check",
      "message": "Build label has limited evidence.",
      "relatedIds": ["sec1"],
      "requiresListening": false
    }
  ]
}
```

## 7.2 Format semantics

[I] Implementation rules:

- All source-local event times use floating-point seconds.
- Intervals are half-open `[start,end)`.
- Preserve original precision until rendering.
- Store analysis delay separately from intentional picture offset.
- Store source identity, content hash, channel selection, decoder and analysis settings in full production manifests.
- `confidence` describes evidence for the stated role. `strength` describes event magnitude. `priority` describes editorial importance.
- `uncertaintyMs` must specify its estimation method in provenance. Do not pass off a heuristic as a statistical confidence interval.
- Use `null` for unknown meter, bar number, attack or decay.
- Use neutral labels `A`, `B`, `A2` for acoustic similarity. Store semantic labels such as `chorus` separately.
- A human verification applies only to the explicitly reviewed item or interval.
- Preserve corrections in an immutable review log.
- Retain per-track timelines for music, voice and effects. Compute final-mix measurements separately.
- Assign IDs that remain stable when decisions are regenerated.

[I] For compact curves, decode an unsigned byte `q` as:

\[
x=min+(max-min)q/255
\]

[I] At 100 samples/s, three one-byte channels require 18,000 bytes per minute before container overhead. A base64-encoded byte payload requires approximately 24,000 characters per minute. Supply a JSON numeric-array export for inspection and a binary or base64 representation for production.

[I] Recommended additional editor expressions:

```javascript
beatPhase("music")
barPhase("music")
hit("music", "low", { minStrength: 0.8 })
nextHit("music", { withinMs: 400 })
phraseProgress("music")
sectionEnergy("music")
voiceActive("narration")
wordStress("narration")
cueConfidence("music", "downbeat")
```

[I] Every structural expression should have defined behaviour under uncertainty. For example, an untrusted `barPhase()` can return `null`, causing the authored base transform to remain unchanged.

---

# 8. One-page procedure for the agent skill

**[I] The following is proposed skill text, ready to adapt.** It incorporates the analysis, timing and evidence rules above.

## Designing motion against sound when you cannot listen

### 1. Establish the timeline

Read the audio file, duration, sample rate, channel layout, timeline offset, frame rate and available stems. Identify the master clock. Keep cue times in seconds until final frame assignment.

Identify the film's required messages, reading intervals, reveals and physical contacts before selecting musical cues.

### 2. Analyze the sound

Generate loudness, frequency-band energy, high-resolution spectral flux, beat candidates, local tempo, structural novelty and silence candidates. Analyze voice separately when available.

Run the constant-tempo grid and an independent beat tracker. Preserve competing tempo hypotheses and all uncertainty.

For narration, obtain word and vowel timings. Measure prominence from voiced pitch, intensity and duration.

### 3. Open the evidence

Open the full-track overview. Open rhythm views for every section used for major movement. Inspect the transient close-up for every principal landing.

Check that event lines coincide with visible attacks. Inspect local tempo drift, folded bars and competing downbeat rotations. Inspect the structure matrix before treating a boundary as a major scene change.

Never infer beat one solely from the first detected beat.

### 4. Classify usable evidence

Accept a beat grid only when independent tracking, held-out phase evidence and local residuals support it.

Accept a downbeat only when bar rotation has separate evidence.

Accept an impact when the attack is locally identifiable with sufficient timing precision.

When an event is uncertain, retain it as a candidate. Use a reliable local attack even if the larger musical grid is ambiguous.

### 5. Choose the important moments

Place mandatory story events first. Identify the largest payoff, supporting phrase changes and quieter intervals. Score remaining candidates for story importance, structure, salience, confidence, spacing and variety.

Reserve a movement budget. Prefer one dominant action at a time.

Let some strong beats pass without movement. Allow action inside a shot to carry synchronization. Use actual offbeat attacks where appropriate.

### 6. Work backwards from landings

Choose the exact sound anchor and visual endpoint. Determine the required travel duration from distance, speed and easing. Start early enough to reach the endpoint at the anchor.

For an impact, accelerate into contact. For a swell, follow its rise. End a riser at its payoff. Let measured decay inform recovery.

Start with zero intentional offset. Test a small picture lead only where the action supports it.

Keep text readable by the stressed syllable. Protect pauses, introductions and punchlines.

### 7. Add continuous reactions sparingly

Normalize logarithmic energy robustly. Gate silence. Smooth attack and release separately. Clamp displacement, light, blur and scale.

Apply secondary movement only where it supports the principal action. Disable mappings when the feature is unreliable or unrelated to the visible object.

### 8. Render and verify

Convert absolute timestamps to frames once. Render a preview.

Compare actual cuts, landings, velocity changes and flashes against their intended cues. Report signed errors, one-frame agreement, unmatched required events and chance-adjusted alignment.

Inspect frame strips around every major landing. Check the frame before contact, the contact frame and the recovery.

### 9. Stop and request human listening when necessary

Request one consolidated review with timestamps and a specific question for each unresolved consequential decision.

| Stop condition | Ask the listener |
|---|---|
| Half/double tempo changes the intended choreography | Which pulse should the main movement follow? |
| Competing bar rotations determine a major reveal | Which candidate is the musical downbeat? |
| A structural label determines the story or climax | Is this the actual phrase ending, drop or chorus? |
| Several overlapping sounds could anchor a required landing | Which sound should the visible contact match? |
| A gradual or masked attack exceeds frame-level uncertainty | Where does the sound perceptually land? |
| Speech alignment affects a name, number, negation or punchline | Is this the correct emphasized word and timing? |
| Ducking may obscure speech or remove a meaningful sound | Is the narration clear and is the balance appropriate? |
| A render has unexplained systematic audiovisual offset | Does the rendered playback feel synchronized on the intended device? |

Continue independent work while those specific decisions await review. If listening is unavailable, omit optional uncertain responses, retain neutral motion and mark unresolved essential decisions.

### 10. Save an auditable result

Deliver the cue map, selected decisions, evidence images, render timing report, warnings and human corrections. Record which moments were acoustically detected, musically inferred, editorially selected and human-verified.

**[I] The governing rule:** synchronize the visual event that carries meaning. A beat supplies a possible time, a hit supplies a possible contact, and the story determines whether either deserves movement.