<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-23 for this project. Its own caveats about unverified points still apply. -->

## 1. Extraction decision table

**[I] Recommended architecture:** keep librosa for the core extractor, retain the existing straight-grid estimator, use Essentia as an optional independent analyser, and add Beat This! as an optional beat/downbeat analyser. Keep the editor's existing loudness implementation. The greatest improvements for motion design are likely to come from downbeat detection, repeated-section identification, transient refinement and explicit build/payoff relationships.

**Evidence notation**

- **[P]** Peer-reviewed research or published standard.
- **[D]** Official documentation, source code, licence or release metadata.
- **[B]** Practitioner observations.
- **[I]** My recommendation, inference, experimental result or proposed threshold. These require validation on your material.
- **NR** — I found no defensible published accuracy or comparable three-minute runtime for that particular task and implementation.

[D] Versions checked on 23 December 2026: [librosa 1.1.0](https://pypi.org/project/librosa/1.1.0/), [Essentia 2.1b6.dev1438](https://pypi.org/project/essentia/2.1b6.dev1438/). The latter is a development release. Essentia's online documentation identifies itself as 2.1-beta6-dev.

### 1.1 Rhythm, transients and meter

[I] In these tables, `L` means librosa at 22,050 Hz mono, `E` means Essentia at 44,100 Hz mono unless specified. Parameters beyond documented defaults are my suggested starting points. Runtime measurements are explained in §1.5.

| Extract | librosa | Essentia | Preference, accuracy and failures |
|---|---|---|---|
| Global tempo | [D] [`feature.tempo`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.tempo.html), `ac_size=8`, `max_tempo=220`, plus existing grid | [D] [`PercivalBpmEstimator`](https://essentia.upf.edu/reference/std_PercivalBpmEstimator.html), `minBPM=60,maxBPM=200`; [`RhythmExtractor2013`](https://essentia.upf.edu/reference/std_RhythmExtractor2013.html) | [I] Use all three as candidates. Prefer the fitted grid on quantized music. Percival is especially useful for independent tempo evidence. Half/double tempo remains common. Comparable accuracy NR. |
| Steady versus drifting tempo | [D] [`feature.tempo(aggregate=None)`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.tempo.html); pass framewise BPM into `beat_track`; [`beat.plp`](https://librosa.org/doc/1.1.0/api/generated/librosa.beat.plp.html) | [D] [`BpmRubato`](https://essentia.upf.edu/reference/std_BpmRubato.html), `tolerance=.08`, or analyse `bpmIntervals` | [I] Prefer residuals against your fitted grid and local 8–16-beat regressions. Rubato detection alone misses gradual drift. PLP 0.081 s measured. |
| Beats | [D] [`beat.beat_track`](https://librosa.org/doc/1.1.0/api/generated/librosa.beat.beat_track.html), `trim=False`, `tightness=100`, optionally supplied BPM | [D] [`RhythmExtractor2013(method="multifeature")`](https://essentia.upf.edu/reference/std_RhythmExtractor2013.html), `minTempo=60,maxTempo=200` | [I] Prefer E as a second opinion. L 0.088 s after onset extraction. E confidence above 1.5 through 3.5 corresponds to around 80% AMLt according to its documentation. This metric tolerates metrical alternatives. |
| Downbeats | [D] No dedicated downbeat tracker in [librosa 1.1.0](https://librosa.org/doc/1.1.0/index.html). Use beat-synchronous features. | [D] [`BeatsLoudness`](https://essentia.upf.edu/reference/std_BeatsLoudness.html), [`Beatogram`](https://essentia.upf.edu/reference/std_Beatogram.html) | [I] Neither provides a sufficiently established non-neural downbeat solution. Use the meter procedure in §2 or Beat This! Pickups, displaced bass and half-time grooves are serious failure cases. |
| Meter | [D] Beat-synchronous [`util.sync`](https://librosa.org/doc/1.1.0/api/generated/librosa.util.sync.html), autocorrelation and recurrence | [D] [`Meter`](https://essentia.upf.edu/reference/std_Meter.html) explicitly carries an experimental, unevaluated, do-not-use warning. | [I] Implement candidate grouping and subdivision tests. Return unknown when ambiguous. No accuracy found for this proposed method. |
| Overall onsets | [D] [`onset_strength`](https://librosa.org/doc/1.1.0/api/generated/librosa.onset.onset_strength.html), `n_fft=1024,hop_length=128,max_size=3`; [`onset_detect`](https://librosa.org/doc/1.1.0/api/generated/librosa.onset.onset_detect.html) | [D] [`SuperFluxExtractor`](https://essentia.upf.edu/reference/std_SuperFluxExtractor.html), `hopSize=128,combine=20`; alternatively combine complex and Mel flux through [`Onsets`](https://essentia.upf.edu/reference/std_Onsets.html) | [I] L for integration and adjustable timing. E SuperFlux is useful for vibrato-heavy music. L default envelope 0.212 s measured. Tremolo and compression produce false events. |
| Kick-like attacks | [D] [`onset_strength_multi`](https://librosa.org/doc/1.1.0/api/generated/librosa.onset.onset_strength_multi.html) or positive STFT differences | [D] [`FrequencyBands`](https://essentia.upf.edu/reference/std_FrequencyBands.html), [`Flux`](https://essentia.upf.edu/reference/std_Flux.html), `halfRectify=True` | [I] 30–150 Hz plus simultaneous 2–5 kHz click evidence. Bass notes frequently masquerade as kicks. |
| Snare-like attacks | [D] Same L functions, optionally after HPSS | [D] Same E band/flux pipeline | [I] Combine 150–350 Hz body with 1.5–5 kHz noise. Test coincidence within 25 ms. Claps, consonants and guitar attacks overlap. |
| Hi-hat-like attacks | [D] Same L functions | [D] Same E pipeline, retaining original high frequencies | [I] 5–10.5 kHz at 22,050 Hz. Prefer 5–16 kHz at 44,100 Hz. Short decay helps distinguish closed hats. Cymbals and sibilants remain confounders. |
| Harmonic/percussive separation | [D] [`effects.hpss`](https://librosa.org/doc/1.1.0/api/generated/librosa.effects.hpss.html), `kernel_size=(31,31),margin=(1,3)` | [D] [`HarmonicMask`](https://essentia.upf.edu/reference/std_HarmonicMask.html) requires pitch information and serves a different purpose. | [I] Prefer L. 10.905 s measured with default margins. HPSS separates spectrogram geometry. Sustained cymbals and plucked strings can leak into either component. |
| Attack of isolated hit | [D] [`feature.rms`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.rms.html) or amplitude envelope | [D] [`Envelope`](https://essentia.upf.edu/reference/std_Envelope.html) → [`LogAttackTime`](https://essentia.upf.edu/reference/std_LogAttackTime.html), `startAttackThreshold=.1,stopAttackThreshold=.9` | [I] E for isolated samples. L/custom envelope for in-mix candidates. Report onset, 10–90% time and peak separately. |
| Decay/release | [D] RMS or envelope threshold crossing | [D] [`StrongDecay`](https://essentia.upf.edu/reference/std_StrongDecay.html), [`Decrease`](https://essentia.upf.edu/reference/std_Decrease.html) | [I] Measure time from peak to −20 dB and optionally −40 dB. Neither E descriptor directly supplies that duration. Censor at the next event. |

[P] Percival and Tzanetakis designed their estimator for approximately constant-tempo music. Their paper also reports that its beat-position performance is substantially weaker than its tempo performance. [Streamlined Tempo Estimation Based on Autocorrelation and Cross-Correlation With Pulses, IEEE/ACM TASLP, 2014](https://percival-music.ca/research/2014_taspl_percival.pdf).

[P] HPSS through median filtering originates in FitzGerald's [Harmonic/Percussive Separation Using Median Filtering](https://www.dafx.de/paper-archive/2010/DAFx10/DerryFitzGerald_DAFx10_P15.pdf). SuperFlux addresses vibrato-induced onset errors through maximum filtering. [Böck and Widmer, DAFx 2013](https://www.dafx.de/paper-archive/2013/papers/04.dafx2013_submission_12.pdf).

**[I] Important terminology:** call these `lowAttack`, `snareLike` and `highAttack` until instrument classification has been evaluated. Frequency-band onset detection does not establish drum identity.

### 1.2 Structure, anticipation and payoff

| Extract | librosa | Essentia | Preference and failure cases |
|---|---|---|---|
| Sections | [D] [`segment.agglomerative`](https://librosa.org/doc/1.1.0/api/generated/librosa.segment.agglomerative.html) on synchronized MFCC + chroma | [D] [`SBic`](https://essentia.upf.edu/reference/std_SBic.html) on a features × frames matrix | [I] Combine. Agglomeration forces a requested number of sections. SBic can over-segment timbral fluctuations. L MFCC 0.220 s, reduced clustering 0.009 s. |
| Repeated sections | [D] [`segment.recurrence_matrix`](https://librosa.org/doc/1.1.0/api/generated/librosa.segment.recurrence_matrix.html), `metric="cosine",mode="affinity",sym=True`; [`timelag_filter`](https://librosa.org/doc/1.1.0/api/generated/librosa.segment.timelag_filter.html) | [D] [`ChromaCrossSimilarity`](https://essentia.upf.edu/reference/std_ChromaCrossSimilarity.html), [`CoverSongSimilarity`](https://essentia.upf.edu/reference/std_CoverSongSimilarity.html) | [I] L for within-track recurrence. Compare diagonal runs, avoiding isolated matching chords. Repeated instrumentation can produce false matches. |
| Phrases | [D] Beat-synchronized MFCC, chroma, RMS, recurrence | [D] [`NoveltyCurve`](https://essentia.upf.edu/reference/std_NoveltyCurve.html), SBic and BeatsLoudness | [I] Search 2-, 4-, 8- and 16-bar templates. Treat these lengths as priors. Irregular phrases and pickups require exceptions. |
| Builds | [D] [`spectral_centroid`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.spectral_centroid.html), RMS, onset density | [D] [`SpectralCentroidTime`](https://essentia.upf.edu/reference/std_SpectralCentroidTime.html), [`EnergyBandRatio`](https://essentia.upf.edu/reference/std_EnergyBandRatio.html), NoveltyCurve | [I] Combine energy, brightness, density and harmonic/percussive change across 2–8 bars. Increasing vocal intensity can resemble a build. |
| Drops and breakdowns | [D] Band energy, onset novelty, recurrence | [D] BeatsLoudness, SBic, NoveltyCurve, [`LoudnessEBUR128`](https://essentia.upf.edu/reference/std_LoudnessEBUR128.html) | [I] Detect persistent state changes, then refine their first physical attack. A drop can be quieter than its build. |
| Risers | [D] Spectral centroid, [`spectral_rolloff`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.spectral_rolloff.html), pitch when tonal | [D] [`RollOff`](https://essentia.upf.edu/reference/std_RollOff.html), [`PredominantPitchMelodia`](https://essentia.upf.edu/reference/std_PredominantPitchMelodia.html) | [I] Require a sustained positive spectral or pitch trajectory followed by a termination. Swept filters and cymbal rolls can be visually equivalent. |
| Silence/negative space | [D] [`effects.split`](https://librosa.org/doc/1.1.0/api/generated/librosa.effects.split.html), `top_db=45,frame_length=1024,hop_length=128` | [D] [`SilenceRate`](https://essentia.upf.edu/reference/std_SilenceRate.html), `thresholds=[1e-6,1e-5,1e-4]` | [I] L for interval extraction, supplemented with absolute RMS. Default `split` 0.028 s measured. Relative thresholds fail on consistently quiet recordings. |
| Held notes | [D] [`pyin`](https://librosa.org/doc/1.1.0/api/generated/librosa.pyin.html) for monophonic material, chroma stability otherwise | [D] PredominantPitchMelodia, [`PitchContoursMelody`](https://essentia.upf.edu/reference/std_PitchContoursMelody.html) | [I] Require voiced continuity and low novelty. Vibrato, pads, legato and overlapping notes complicate duration estimation. |

[D] `SBic` defaults are `cpw=1.5`, `inc1=60`, `inc2=20`, `minLength=10`, `size1=300`, `size2=200`. It includes both first and last frame indices in its segmentation result. [SBic reference](https://essentia.upf.edu/reference/std_SBic.html).

[I] At a reduced 10 Hz feature rate, start with `minLength=30,size1=100,size2=50,inc1=10,inc2=2`. Those values express a three-second minimum segment and search contexts of ten and five seconds. Compare the returned boundaries against recurrence and downbeat candidates.

[D] `NoveltyCurve` expects successive frequency-band vectors and defaults to a frame rate of 344.531 Hz. Set `frameRate=sampleRate/hopSize` explicitly. [Algorithm](https://essentia.upf.edu/reference/std_NoveltyCurve.html), [implementation](https://github.com/MTG/essentia/blob/master/src/algorithms/rhythm/noveltycurve.cpp).

[P] A stronger structure approach combines timbral sequence information with longer-range repetition. See McFee and Ellis, [Analyzing Song Structure with Spectral Clustering, ISMIR 2014](https://archives.ismir.net/ismir2014/paper/000127.pdf), and [librosa's structural segmentation example](https://librosa.org/doc/1.1.0/auto_examples/plot_segmentation.html) [D].

[I] I found no defensible generic accuracy figures for classical build, drop, breakdown, riser or phrase detection in either library. In particular, there is no evidence that an MFCC boundary establishes an editorial payoff.

### 1.3 Loudness, timbre, melody and harmony

| Extract | librosa | Essentia | Preference, accuracy and failures |
|---|---|---|---|
| Momentary, short-term, integrated loudness | [D] RMS, perceptual weighting and dB conversions are available in [L](https://librosa.org/doc/1.1.0/index.html). No complete native BS.1770 meter found. | [D] [`LoudnessEBUR128`](https://essentia.upf.edu/reference/std_LoudnessEBUR128.html), `sampleRate=48000,hopSize=.01,startAtZero=True`, stereo | [I] Retain your editor meter. Use E as a cross-check. Preserve stereo and original sample rate. |
| Loudness range | [D] Implement the EBU statistic separately | [D] `LoudnessEBUR128` fourth output | [I] Prefer E or your own standards-tested meter. Supplement whole-program LRA with local contrast. |
| Brightness | [D] [`spectral_centroid`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.spectral_centroid.html), [`spectral_rolloff`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.spectral_rolloff.html), `roll_percent=.85` | [D] [`Centroid`](https://essentia.upf.edu/reference/std_Centroid.html), `range=sr/2`, [`RollOff`](https://essentia.upf.edu/reference/std_RollOff.html) | [I] Prefer L. Report centroid Hz and track-relative percentile. Suppress near-silent frames. |
| Roughness | [D] [`piptrack`](https://librosa.org/doc/1.1.0/api/generated/librosa.piptrack.html) plus a custom interference model | [D] [`SpectralPeaks`](https://essentia.upf.edu/reference/std_SpectralPeaks.html) → [`Dissonance`](https://essentia.upf.edu/reference/std_Dissonance.html) | [I] Prefer E. Its 0–1 sensory-dissonance value is a roughness proxy. Use frequency-sorted peaks. Dense noise can make it misleading. |
| Noisiness | [D] [`spectral_flatness`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.spectral_flatness.html), [`zero_crossing_rate`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.zero_crossing_rate.html) | [D] [`FlatnessDB`](https://essentia.upf.edu/reference/std_FlatnessDB.html), [`SpectralComplexity`](https://essentia.upf.edu/reference/std_SpectralComplexity.html) | [I] L for consistent normalized curves. Loud tonal distortion and layered cymbals may both appear noisy. |
| Main melodic contour | [D] `pyin(fmin=65,fmax=1100,frame_length=2048,hop_length=256)` on an isolated voice or harmonic component | [D] [`PredominantPitchMelodia`](https://essentia.upf.edu/reference/std_PredominantPitchMelodia.html), `frameSize=2048,hopSize=128,guessUnvoiced=False` | [I] E on full mixes. L pYIN on isolated monophonic stems. Expect octave errors, instrument switching and unvoiced gaps. Comparable runtime/accuracy NR. |
| Chords | [D] [`chroma_cqt`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.chroma_cqt.html) or [`chroma_cens`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.chroma_cens.html), templates and Viterbi | [D] [`HPCP`](https://essentia.upf.edu/reference/std_HPCP.html) → [`ChordsDetectionBeats`](https://essentia.upf.edu/reference/std_ChordsDetectionBeats.html), `hopSize=512` | [I] Prefer E for basic major/minor chord labels. Seventh chords, inversions and modulations require a richer model. |
| Key | [D] Aggregate chroma and compare with rotated key profiles | [D] [`KeyExtractor`](https://essentia.upf.edu/reference/std_KeyExtractor.html), `hopSize=2048`, compare `profileType="edma"` and `"krumhansl"` | [I] Prefer E. Relative major/minor confusion and changing keys are common. |
| Harmonic change | [D] [`tonnetz`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.tonnetz.html), chroma cosine distance | [D] HPCP distance or chord-strength change | [I] Prefer L chroma difference for motion cues. Explicit chord identification is optional. L chroma STFT 0.489 s measured. |

[P] Standards for loudness: [ITU-R BS.1770-5](https://www.itu.int/rec/R-REC-BS.1770-5-202311-I/en), [EBU Tech 3341](https://tech.ebu.ch/docs/tech/tech3341.pdf), [EBU Tech 3342](https://tech.ebu.ch/docs/tech/tech3342.pdf).

- [P] Momentary loudness uses 400 ms. Short-term loudness uses 3 s.
- [P] Integrated loudness uses an absolute −70 LUFS gate and a relative gate 10 LU below the preliminary gated loudness.
- [P] LRA uses the 10th and 95th percentiles of gated short-term loudness, with a relative gate of −20 LU.
- [I] For animation, retain a separate fast envelope. A 400 ms measurement cannot accurately locate a short impact.
- [I] Use three quantities for dynamic range: programme LRA, local loudness contrast, and transient crest factor.

[P] For melody, see Salamon and Gómez, [Melody Extraction from Polyphonic Music Signals using Pitch Contour Characteristics](https://doi.org/10.1109/TASL.2012.2188515), and Mauch and Dixon, [pYIN: A Fundamental Frequency Estimator Using Probabilistic Threshold Distributions](https://doi.org/10.1109/ICASSP.2014.6853678).

### 1.4 Groove, vocals and musical character

| Extract | librosa | Essentia | Preference, accuracy and failures |
|---|---|---|---|
| Swing | [D] Onsets, beat alignment and [`feature.tempogram`](https://librosa.org/doc/1.1.0/api/generated/librosa.feature.tempogram.html) | [D] [`RhythmTransform`](https://essentia.upf.edu/reference/std_RhythmTransform.html), beat timestamps | [I] Custom phase histogram. Straight eighths peak near .50, triplet swing near .667. Test sixteenth swing independently. |
| Syncopation | [D] Onsets, beat-synchronous aggregation | [D] BeatsLoudness and band onsets | [I] Custom weighted offbeat accents and absent following strong beats. Meter errors invalidate this descriptor. |
| Speech activity | [D] RMS, spectral features, zero crossings | [D] [Essentia model catalogue](https://essentia.upf.edu/models.html), AudioSet embeddings/classification | [I] Neither classical implementation reliably distinguishes dialogue from singing, instruments or mixed media. Use a dedicated speech VAD on dialogue stems. |
| Singing activity | [D] Harmonic features, pYIN on isolated vocals | [D] [`TensorflowPredictMusiCNN`](https://essentia.upf.edu/reference/std_TensorflowPredictMusiCNN.html) and [voice/instrumental head](https://essentia.upf.edu/models/classification-heads/voice_instrumental/voice_instrumental-msd-musicnn-1.json) | [D] The latter reports 0.98 normalized accuracy, five-fold CV on MTG's in-house collection. [I] This does not validate frame-level singing boundaries. |
| Danceability | [D] Tempo stability, onset periodicity, low-band accents as proxies | [D] [`Danceability`](https://essentia.upf.edu/reference/std_Danceability.html) or [danceability classifier](https://essentia.upf.edu/models/classification-heads/danceability/danceability-msd-musicnn-1.json) | [D] Classical DFA output typically 0–approximately 3. The classifier reports 0.95 normalized five-fold CV accuracy. [I] Different outputs and semantics. |
| Mood | [D] No native learned mood classifier found | [D] [MTG mood models](https://essentia.upf.edu/models.html) | [D] [Happy model](https://essentia.upf.edu/models/classification-heads/mood_happy/mood_happy-msd-musicnn-1.json) reports 0.84 normalized five-fold CV accuracy. [I] Use for broad style selection. |
| Arousal/valence | [D] No native learned estimator found | [D] [DEAM MusiCNN regression model](https://essentia.upf.edu/models/classification-heads/deam/deam-msd-musicnn-2.json) | [D] Reported Pearson correlation 0.773 arousal and 0.738 valence. [I] Use as a slowly varying prior, with licence clearance. |

[I] I would prioritize **arousal over valence** for motion. Arousal can inform density, speed and amplitude. Valence is especially sensitive to creative interpretation.

[I] For swing, store the observed subdivision as a fraction of the enclosing beat:

\[
r_i=\frac{t_{\text{offbeat}}-t_i}{t_{i+1}-t_i}
\]

[I] Estimate the weighted median after selecting plausible offbeats in `[0.35,0.80]`. Require at least 16 supported beats and report the interquartile range. A peak near 0.60 with an IQR of 0.04 is more actionable than forcibly classifying the track as straight or swung.

[I] For syncopation, store the actual offbeat onset timestamps. A scalar syncopation score is useful for deciding visual style but cannot establish the position of a keyframe.

### 1.5 Runtime measurements

[I] I ran an in-memory benchmark on the available machine. No audio files were created. It used installed librosa 1.1.0, Python 3.14.4, AMD Ryzen 5 3450U, Linux x86-64, 180 seconds of mono float32 noise with regular impulses, 22,050 Hz, and a warm-up pass. BLAS/OpenMP were limited to one thread. I disabled Numba's disk caching in memory to respect the read-only workspace.

| Operation | Measured warm time, 180 s input |
|---|---:|
| Default onset strength | 0.212 s |
| `beat_track`, supplied onset envelope | 0.088 s |
| `plp`, supplied onset envelope, 60–200 BPM | 0.081 s |
| Magnitude STFT, 1024/128 | 0.236 s |
| Three positive-flux bands and peak picking, using that STFT | 0.060 s |
| 13 MFCCs | 0.220 s |
| Chroma STFT | 0.489 s |
| Agglomerative clustering, temporally reduced features | 0.009 s |
| Default `effects.hpss` | 10.905 s |
| Default `effects.split` with `top_db=40` | 0.028 s |

[I] These are individual measurements, not an end-to-end throughput guarantee. They exclude decode, rendering, the existing exhaustive grid search, PNG generation and model loading.

[I] The first invocation was much slower. For example, the initial beat-tracking call took 11.858 s including compilation. Keep a persistent analysis worker if the editor processes many clips.

[I] Essentia was unavailable in this environment and direct network installation was blocked. I found no trustworthy current, hardware-matched benchmark covering all these Essentia algorithms. I cannot supply measured Essentia times, nor reliable times for pYIN or the neural alternatives. An estimate presented as a measurement would be misleading.

---

## 2. Consensus, confidence and meter

### 2.1 What the estimators actually contribute

| Estimator | Evidence to retain | Independence and interpretation |
|---|---|---|
| Existing even-grid fit | BPM, phase, low/full-band score, residuals, runner-up candidates | [I] Strongest evidence for rigidly quantized tracks when it explains attacks throughout the recording. |
| [librosa `beat_track`](https://librosa.org/doc/1.1.0/_modules/librosa/beat.html) | BPM and beat timestamps | [D] Dynamic-programming sequence constrained by tempo. |
| [librosa PLP](https://librosa.org/doc/1.1.0/api/generated/librosa.beat.plp.html) | Local pulse maxima and strengths | [D] Uses local Fourier tempograms. [I] Partially dependent on `beat_track` when using the same onset envelope. |
| [RhythmExtractor2013](https://essentia.upf.edu/reference/std_RhythmExtractor2013.html) | BPM, ticks, confidence, estimates, intervals | [D] Provides multiple onset-method evidence and agreement. |
| [BeatTrackerDegara](https://essentia.upf.edu/reference/std_BeatTrackerDegara.html) | Tick timestamps | [D] Faster alternative using Degara tracking. [I] Do not count it as an independent full-strength vote alongside multifeature. |
| [PercivalBpmEstimator](https://essentia.upf.edu/reference/std_PercivalBpmEstimator.html) | Scalar BPM | [D] Autocorrelation/pulse estimator. [I] Useful independent tempo proposal, with no phase vote. |
| [LoopBpmEstimator](https://essentia.upf.edu/reference/std_LoopBpmEstimator.html) | BPM or rejected estimate | [D] Internally combines Percival with LoopBpmConfidence. Default rejection threshold 0.95. |
| [LoopBpmConfidence](https://essentia.upf.edu/reference/std_LoopBpmConfidence.html) | Loop-duration compatibility | [D] Compares signal duration with multiples of a rounded BPM estimate. Assumes a constant-tempo loop. |
| [BeatsLoudness](https://essentia.upf.edu/reference/std_BeatsLoudness.html) | Per-beat energy and band ratios | [I] Evidence for accents and phase. It consumes the proposed beat positions. |
| SBic and NoveltyCurve | Structural changes | [I] Evidence about phrases and bar phase. They should have little influence on raw BPM. |

[D] Correct Essentia unpacking:

```python
bpm, ticks, confidence, estimates, intervals = (
    es.RhythmExtractor2013(method="multifeature")(audio_44100)
)
```

[D] `ticks` and `intervals` are seconds. `estimates` contains BPM values. The implementation selects tempo estimates near the dominant tempo bin. It is inappropriate to treat the returned estimates as independent full-length tempo measurements. [RhythmExtractor2013 source](https://github.com/MTG/essentia/blob/master/src/algorithms/rhythm/rhythmextractor2013.cpp).

[D] Multifeature uses five detection representations: complex spectral difference, RMS energy flux, Mel flux, beat emphasis and modified information gain. Their beat candidates feed `TempoTapMaxAgreement`. [BeatTrackerMultiFeature documentation](https://essentia.upf.edu/reference/std_BeatTrackerMultiFeature.html).

### 2.2 Essentia confidence

[D] Official interpretation from [BeatTrackerMultiFeature](https://essentia.upf.edu/reference/std_BeatTrackerMultiFeature.html):

| Value | Interpretation |
|---:|---|
| `[0,1)` | Very low |
| `[1,1.5]` | Low |
| `(1.5,3.5]` | Good, approximately 80% AMLt |
| `(3.5,5.32]` | Excellent |

[D] Ignore the confidence output when using `method="degara"`. [RhythmExtractor2013](https://essentia.upf.edu/reference/std_RhythmExtractor2013.html).

[I] Do **not** compute `confidence / 5.32` and expose the result as the probability of a correct beat. AMLt permits metrical alternatives, and the reported confidence represents tracker agreement.

### 2.3 One consensus answer

[I] The following is a proposed production algorithm. The weights and thresholds are starting values.

**Step 1 — generate candidates**

- Retain the top five distinct grid solutions, including weakness and alternative phase.
- Add `beat_track`, PLP maxima, multifeature and Percival.
- For each plausible BPM, also examine factors `1/2`, `2`, `2/3` and `3/2`.
- Retain candidate BPMs over 40–240 during adjudication. A 60–200 presentation range can hide valid explanations.

**Step 2 — group dependent estimators**

| Evidence family | Initial weight |
|---|---:|
| Existing grid fit | 0.35 |
| librosa DP and PLP together | 0.20 |
| Essentia multifeature and Degara together | 0.30 |
| Percival | 0.15 |

[I] Renormalize over available families. Reduce the grid's weight when its local support fails. Reduce the Essentia weight when multifeature confidence is below 1.5. Use loop confidence only for known loop assets.

**Step 3 — compare actual beat paths**

[I] For two paths \(A,B\), perform monotone, one-to-one matching within ±40 ms:

\[
F_{40}(A,B)=\frac{2M_{40}}{|A|+|B|}
\]

[I] Repeat at ±20 and ±70 ms. Measure absolute agreement, and separately record agreement after considering double/half tempo and shifted phase.

[D] The conventional `mir_eval.beat.f_measure` tolerance is 70 ms. [mir_eval beat documentation](https://mir-eval.readthedocs.io/latest/api/beat.html).

[I] A 70 ms match is useful for musical tracking evaluation. It is insufficient for landing an individual impact.

**Step 4 — score each candidate**

[I] An implementable initial ranking function is

\[
Q=0.30A+0.25F+0.15T+0.15C+0.10H+0.05S
\]

where each feature is normalized into `[0,1]`:

- \(A\): attack support above local background, using both bass and broadband evidence.
- \(F\): weighted exact-path agreement at 40 ms.
- \(T\): independent tempo support.
- \(C\): fraction of track windows with sufficient pulse support.
- \(H\): chord-change and accented-bar compatibility.
- \(S\): structural-boundary compatibility.

[I] Use local windows of eight or sixteen beats. Evaluate support on held-out windows as well as the windows used to fit the grid.

**Step 5 — select a representation**

[I] Store an even grid if all of these initially hold:

- Median absolute matched-attack residual ≤12 ms.
- 90th-percentile residual ≤30 ms.
- At least 70% of non-silent windows support the grid.
- Local 16-beat BPM varies by less than approximately 1%.
- No persistent residual trend exceeding 20 ms over a phrase.

[I] Otherwise keep a nonuniform beat sequence. For a track with an edited tempo change, fit separate grids with explicit change points.

[I] These numerical tests are heuristics. Validate them separately on quantized electronic, live acoustic, orchestral, spoken-word and mixed soundtrack material.

### 2.4 Half/double tempo

[I] A mathematical grid at 70 BPM can explain many of the same attacks as one at 140 BPM. The available evidence may genuinely leave the perceived pulse underdetermined.

[I] Test competing hypotheses using the following:

1. **Intermediate support.** What fraction of extra pulses at 140 BPM are independently accented?
2. **Alternation.** Do alternate 140 BPM beats differ strongly in low-band accent?
3. **Snare pattern.** Is a two- or four-beat accent cycle better explained at one rate?
4. **Chord duration.** Does one interpretation create consistent integer-beat harmonic changes?
5. **Phrase duration.** Does one produce consistent bar-length recurrence?
6. **Continuity.** Does either produce improbable switches between neighbouring windows?

[I] Avoid a prior that always folds tempo into 90–150 BPM. It will disguise plausible slow songs and fast electronic music.

[I] If the two paths are almost equally supported, expose both:

```json
{
  "tempoBpm": 140,
  "tempo": {
    "alternatives": [
      {"bpm": 70, "relation": "half"}
    ],
    "metricalLevelAmbiguous": true
  },
  "motionPulseBpm": 70
}
```

[I] `motionPulseBpm` is an editorial choice. It allows an agent to animate a slower pulse without altering the analytical beat grid.

### 2.5 Calibrating confidence

**[I] There is no defensible calibrated probability until you collect labelled examples.** A weighted consensus score can rank candidates immediately. Calibration requires measuring its correspondence to correctness.

[I] Create separate prediction targets:

| Target | Proposed correctness definition |
|---|---|
| Tempo | Within 2% of reference at the intended metrical level |
| Beat | One-to-one match within 40 ms |
| Tight beat | One-to-one match within 15 ms |
| Downbeat | Correct bar phase and match within 70 ms |
| Meter | Correct grouping and subdivision interpretation |
| Impact | First intended physical attack within 5 or 10 ms |
| Section | Agreed structural boundary within one beat |
| Repetition | Correct pairwise match to a repeated musical part |
| Build/drop | Correct event class and payoff within one beat |

[I] Suggested training procedure:

1. Label a stratified set of tracks, initially 100–300 tracks or excerpts.
2. Include difficult negative examples where there is no useful beat or payoff.
3. Split by song and artist, keeping related arrangements together.
4. Fit logistic regression to raw features, including estimator disagreement.
5. Apply isotonic or sigmoid calibration on held-out predictions.
6. Evaluate Brier score, reliability diagrams, precision at your automation threshold and coverage.
7. Maintain separate reliability tables for musical style and cue type.

[D] Scikit-learn documents both calibration methods and reliability curves. [Probability calibration](https://scikit-learn.org/stable/modules/calibration.html).

[I] Recommended release policy after calibration:

| Probability | Action |
|---:|---|
| ≥0.95 | Eligible as an automatic precise anchor |
| 0.80–0.95 | Eligible for ordinary rhythm animation |
| 0.55–0.80 | Candidate with visual inspection |
| <0.55 | Avoid using as a structural commitment |

[I] Until calibrated, store `confidence: null` alongside `score`, `agreement`, `review` and `confidenceMethod: "uncalibrated"`. If the existing schema requires a number, retain the existing conservative confidence cap and explicitly identify it as heuristic.

### 2.6 Downbeat detection without a neural network

[D] `BeatsLoudness` defaults:

```python
energy, ratios = es.BeatsLoudness(
    beats=beats_seconds,
    sampleRate=44100,
    beatDuration=0.05,
    beatWindowDuration=0.1,
    frequencyBands=[20, 150, 400, 3200, 7000, 22000]
)(audio)
```

[D] The returned band values are proportions of beat energy. Multiply by total energy before treating them as absolute low-band energy. [BeatsLoudness reference](https://essentia.upf.edu/reference/std_BeatsLoudness.html).

[I] Construct a feature vector for every hypothesized pulse:

| Feature | Initial weight |
|---|---:|
| Low-frequency attack prominence | 0.25 |
| Broadband attack prominence | 0.10 |
| Harmonic change around beat | 0.25 |
| Bar-pattern repetition | 0.20 |
| Longer-range structural novelty | 0.10 |
| First beat after a gap | 0.10 |

[I] Normalize within the surrounding 16–32 beats using median and median absolute deviation. Clip standardized feature values to ±3.

[I] For each grouping \(m\in\{2,3,4,5,6,7\}\) and phase \(p\), construct proposed bars. Compute:

\[
D(m,p)=
\operatorname{mean}(\text{first-beat accent}-\text{other accents})
+0.5R_{\text{bar}}
+0.25R_{\text{phrase}}
\]

[I] Compare bar feature matrices using cosine similarity or normalized correlation at one-, two-, four- and eight-bar lags. Require support across several windows. Penalize hypotheses supported only by the first few seconds.

[I] Estimate stability by resampling whole bars or repeating the estimation over overlapping 8–16-bar windows. Store:

- Best grouping and phase.
- Runner-up grouping and phase.
- Score margin.
- Fraction of windows agreeing.
- Number of supporting bars.
- Whether meter changes are suspected.

**[I] Distinguishing 3/4 from 6/8 requires subdivision evidence.**

| Hypothesis | Coarse pulses | Expected subdivision |
|---|---:|---|
| 4/4 | Four | Mostly binary |
| 3/4 | Three | Mostly binary |
| 6/8 | Two dotted-quarter pulses | Mostly ternary |
| Six equally spaced pulses per bar | Six | Test stronger accents on positions 1 and 4 |

[I] At 120 BPM eighth-note pulse, groups of six may describe 3/4, 6/8, a ternary subdivision pattern or an alternative hearing of the same recording. A waveform can provide grouping evidence without uniquely establishing written notation. Store `pulseGrouping` independently of `timeSignature`.

[P] For a useful comparison, the neural Beat This! system reports the following GTZAN test results in its [ISMIR 2024 paper, Table 2](https://arxiv.org/html/2407.21658v1):

| Metric | Beat | Downbeat |
|---|---:|---:|
| F1 | 89.1% | 78.3% |
| CMLt | 79.8% | 67.3% |
| AMLt | 89.8% | 79.1% |

[P] The smaller model reports 88.8% beat F1 and 77.2% downbeat F1 in the same evaluation.

[I] I found no corresponding validated accuracy for the proposed hand-engineered combination of low-band accents, chord change and bar recurrence. I would not attach a universal percentage to it. Even the published neural system has appreciable downbeat errors.

---

## 3. Time accuracy and constant offsets

### 3.1 Timing error budget

[I] The exact conversion is:

\[
t_{\mathrm{ms}}=1000\frac{n_{\mathrm{samples}}}{f_s}
\]

| Source | Size | Treatment |
|---|---:|---|
| 512-sample hop at 22,050 Hz | 23.220 ms per hop, ±11.610 ms nearest-grid error | [I] Too coarse for precise hits |
| 256-sample hop at 22,050 Hz | 11.610 ms, ±5.805 ms | [I] Marginal |
| 128-sample hop at 22,050 Hz | 5.805 ms, ±2.902 ms | [I] Suitable candidate resolution |
| 64-sample hop at 22,050 Hz | 2.902 ms, ±1.451 ms | [I] Good local refinement resolution |
| 128-sample hop at 44,100 Hz | 2.902 ms, ±1.451 ms | [I] Good local refinement resolution |
| 2048-sample window at 22,050 Hz | 92.880 ms full, 46.440 ms half | [D] Centering convention matters |
| 1024-sample window at 22,050 Hz | 46.440 ms full, 23.220 ms half | [D] Same |
| 2048-sample window at 44,100 Hz | 46.440 ms full, 23.220 ms half | [D] Same |
| 10 ms editor analysis curve | ±5 ms rounding, additional window uncertainty | [I] Preserve a finer transient table |
| Nearest 24 fps frame | ±20.833 ms | [I] Cannot represent arbitrary 5 ms event positions |
| Nearest 30 fps frame | ±16.667 ms | [I] Same |
| Nearest 60 fps frame | ±8.333 ms | [I] Same |
| Nearest 120 fps frame | ±4.167 ms | [I] Meets 5 ms quantization target |

[D] Library references for these conversions: [STFT](https://librosa.org/doc/1.1.0/api/generated/librosa.stft.html), [frames_to_time](https://librosa.org/doc/1.1.0/api/generated/librosa.frames_to_time.html), [frames_to_samples](https://librosa.org/doc/1.1.0/api/generated/librosa.frames_to_samples.html).

### 3.2 STFT and onset centering

[D] `librosa.stft(center=True)` pads the signal so that frame `k` is centered at `k * hop_length`.

```python
# Correct for center=True
t = frames * hop_length / sr
```

[D] For `center=False`, the frame begins at `k * hop_length`. To express the center of an even-length window:

```python
t = (frames * hop_length + n_fft // 2) / sr
```

[D] `frames_to_time(..., n_fft=n_fft)` adds that half-window adjustment. Do not supply it for an already centered STFT. [Conversion documentation](https://librosa.org/doc/1.1.0/api/generated/librosa.frames_to_time.html).

[D] In librosa 1.1.0, `onset_strength(center=True)` applies an additional onset-envelope alignment of:

```python
n_fft // (2 * hop_length)
```

[D] The implementation also accounts for the differencing lag. [Onset source](https://librosa.org/doc/1.1.0/_modules/librosa/onset.html).

[I] With the default `2048/512` analysis, the centering adjustment is two hops, or 46.44 ms. With `1024/128`, it is four hops, or 23.22 ms. These are internal compensation values. Blindly subtracting them again will introduce a new error.

[I] When supplying a precomputed spectrogram, explicitly pass its actual `n_fft`, `hop_length` and centering convention to the onset calculation. A mismatched `n_fft` is an easy way to introduce a persistent shift.

[D] Essentia `FrameCutter` distinguishes starting at sample zero from centering the initial frame on time zero. [FrameCutter implementation](https://github.com/MTG/essentia/blob/master/src/algorithms/standard/framecutter.cpp).

[I] For custom Essentia pipelines, record the `startFromZero` convention for every analysis branch. Treat composite algorithms according to their documented timestamp outputs.

### 3.3 Onset backtracking

[D] [`onset_backtrack`](https://librosa.org/doc/1.1.0/api/generated/librosa.onset.onset_backtrack.html) moves detected events to preceding local energy minima.

[I] This is not a constant offset. On a sharp isolated hit it may move a few milliseconds. On a swelling or overlapping sound it can move considerably farther.

[I] Preserve distinct timestamps:

```json
{
  "attackStart": 12.341,
  "attackPeak": 12.369,
  "fluxPeak": 12.352,
  "previousEnergyMinimum": 12.306
}
```

[I] Use the transient start or peak according to the desired visual behavior. Use a preceding energy minimum for sample slicing or anticipation. Avoid universal backtracking of beat timestamps.

### 3.4 Resampling

[D] Librosa 1.1.0 uses `soxr_hq` by default for resampling. Its audio loading implementation uses SoundFile. [Versioned audio source](https://github.com/librosa/librosa/blob/1.1.0/librosa/core/audio.py).

[I] There is no universal resampling-delay constant to subtract. Offline compensated resampling and streaming resampling have different buffering behavior. Filtering can also change the apparent beginning of an attack.

[I] Test your exact pipeline with impulses at the beginning, middle and end. Compare known input sample positions with output peaks after scaling by the ratio of sample rates.

```python
x = np.zeros(48000 * 5, dtype=np.float32)
x[[4800, 96000, 230400]] = 1

z = librosa.resample(
    x,
    orig_sr=48000,
    target_sr=22050,
    res_type="soxr_hq"
)

# Expected corresponding indices
expected = np.rint(
    np.array([4800, 96000, 230400]) * 22050 / 48000
).astype(int)
```

[I] A changing error across the recording suggests a rate, timestamp or sample-count problem. A repeatable constant shift suggests a compensable origin error.

### 3.5 MP3 and AAC

| Issue | Size and evidence | Recommended treatment |
|---|---|---|
| MP3 decoder delay | [D] FFmpeg defines `MP3_DECODER_DELAY` as `528 + 1` samples. [Header](https://github.com/FFmpeg/FFmpeg/blob/master/libavcodec/mpegaudio.h) | [I] Account for it through metadata-aware decoding. |
| MP3 encoder delay | [D] FFmpeg reads encoder padding from the file and combines it with decoder delay. [MP3 demuxer](https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/mp3dec.c) | [I] Example: 576 + 529 = 1,105 samples, 25.057 ms at 44.1 kHz. |
| MP3 gapless metadata | [D] FFmpeg handles encoder timing information including Xing/LAME and Apple `iTunSMPB` paths. [Source](https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/mp3dec.c) | [I] Missing or rewritten metadata can change which samples become time zero. |
| SoundFile MP3 decoding | [D] libsndfile enables `MPG123_GAPLESS` when using mpg123. [Source](https://github.com/libsndfile/libsndfile/blob/master/src/mpeg_decode.c) | [I] Compare its output against FFmpeg for actual delivery assets. |
| AAC encoder priming | [D] Apple's documented example is 2,112 samples, approximately 47.89 ms at 44.1 kHz or 44 ms at 48 kHz. [Apple timing documentation](https://developer.apple.com/documentation/quicktime-file-format/the_timing_and_synchronization_problem) | [I] Check edit lists and decoder metadata. Avoid a fixed 2,112-sample correction. |
| AAC frame-sized delay | [I] A 1,024-sample priming value corresponds to 23.22 ms at 44.1 kHz or 21.33 ms at 48 kHz. | [I] Apply only when established by metadata and decoded-sample comparison. |
| Browser decode | [P] Web Audio `decodeAudioData` resamples decoded data to the context sample rate. [Web Audio specification](https://www.w3.org/TR/webaudio-1.0/#dom-baseaudiocontext-decodeaudiodata) | [I] No universal inter-browser MP3/AAC sample-origin agreement was established. Measure it. |

[B] The All-In-One developer reports approximately 20–40 ms variation when using different MP3 decoders and recommends standardizing audio to WAV for precise analysis. [All-In-One project documentation](https://pypi.org/project/allin1/).

[I] I found no reliable per-version table of Chrome, Safari, Firefox, FFmpeg and libsndfile delay behavior covering the same MP3/AAC corpus. A universal browser offset table would be unsafe.

### 3.6 Recommended canonical audio pipeline

[I] **Decode once. Analyse and render the identical PCM.** This removes most avoidable cross-decoder discrepancies.

```bash
ffprobe -v error -select_streams a:0 \
  -show_streams -show_packets \
  -read_intervals "%+0.25" \
  -of json input.mp3
```

[I] Inspect the first packet's timestamps and any `Skip Samples` side data.

```bash
ffmpeg -v error -i input.mp3 \
  -map 0:a:0 -vn \
  -c:a pcm_f32le canonical.wav
```

[I] Preserve native sample rate and channels. Derive mono and resampled analysis views from this exact decoded signal. Use the canonical PCM as the soundtrack presented to the editor.

[I] If a final render must use a separate decoder, compare the two decoded signals by normalized cross-correlation at multiple locations. Save the measured offset and drift with the asset.

```json
{
  "analysisTimebase": {
    "sampleRate": 48000,
    "originSample": 0,
    "decoder": "ffmpeg",
    "measuredOffsetSamples": 0,
    "measuredDriftPpm": 0
  }
}
```

[I] Save the native sample index per precise cue. Derive display seconds from that index and derive video frames directly from the original rational frame rate.

```python
from fractions import Fraction

def nearest_frame(sample, sr, fps_num, fps_den=1):
    x = Fraction(int(sample) * fps_num, int(sr) * fps_den)
    return (2*x.numerator + x.denominator) // (2*x.denominator)
```

[I] Preserve the separate creative advance, such as a hit intentionally presented 10 ms early. That artistic choice should never contaminate the measured audio timestamp.

### 3.7 Achieving the 5 ms target

[I] Use the cheap estimator to generate a candidate, followed by local refinement in native PCM:

1. Search ±35 ms around the candidate.
2. Estimate the local background from the preceding 20–50 ms.
3. Calculate an envelope over approximately 1–3 ms.
4. Find the first sustained threshold crossing above background.
5. Find the peak and compute attack duration separately.
6. Reject or censor events with overlapping attacks or low prominence.
7. Test the refined onset against hand-labelled impulses, kicks and claps.

[I] A low-frequency transient can have a physically gradual onset. One cycle at 50 Hz lasts 20 ms. There may be no unique perceptual attack instant to ±5 ms.

[I] The achievable engineering target is **5 ms agreement on well-defined transient anchors in canonical PCM**. A universal guarantee of perceived musical synchronization within 5 ms is unsupported.

---

## 4. Licensing, weights, distribution and wheels

### 4.1 Licence and commercial-use matrix

[D] The following distinguishes the licence of executable code from the licence of downloaded weights. [I] Shipping recommendations are engineering interpretations and require legal review for the final distribution model.

| Component | Code licence | Model/weights licence | Commercial recommendation |
|---|---|---|---|
| librosa 1.1.0 | [D] [ISC](https://github.com/librosa/librosa/blob/1.1.0/LICENSE.md) | No core learned weights | [I] Bundle with MIT editor, preserving notices and checking dependencies. |
| Essentia | [D] [AGPLv3](https://github.com/MTG/essentia/blob/master/COPYING.txt). [PyPI](https://pypi.org/project/essentia/) declares `AGPL-3.0-only`. Commercial licence offered by [UPF](https://essentia.upf.edu/licensing_information.html). | Separate model terms | [I] Keep out of the permissively licensed editor bundle unless satisfying AGPL requirements or purchasing suitable rights. |
| Essentia.js | [D] [AGPL-3.0](https://github.com/MTG/essentia.js/blob/master/LICENSE), [package metadata](https://github.com/MTG/essentia.js/blob/master/package.json) | Separate model terms | [I] Same concerns. Including WASM in a distributed web application is a particularly relevant integration case. |
| Essentia TensorFlow inference code | [D] [Essentia AGPL](https://pypi.org/project/essentia-tensorflow/), TensorFlow itself [Apache-2.0](https://github.com/tensorflow/tensorflow/blob/master/LICENSE) | [D] MTG-created models [CC BY-NC-SA 4.0](https://essentia.upf.edu/licensing_information.html), proprietary licence available | [I] Avoid MTG weights in commercial analysis without appropriate permission. Check externally sourced models individually. |
| Beat This! | [D] [MIT](https://github.com/CPJKU/beat_this/blob/main/LICENSE) | [D] Explicitly MIT for published weights in the [project's licence section](https://github.com/CPJKU/beat_this#license) | [I] Best commercial candidate for beats/downbeats. Avoid its optional madmom dependency unless cleared. |
| madmom | [D] [BSD-2-Clause source code](https://github.com/CPJKU/madmom/blob/main/LICENSE), subject to stated exceptions | [D] [CC BY-NC-SA 4.0 model/data files](https://github.com/CPJKU/madmom_models#license) | [I] Avoid shipped pretrained models in commercial workflows without permission. |
| BeatNet | [D] [CC BY 4.0 repository licence](https://github.com/mjhydri/BeatNet/blob/main/LICENSE) | [I] I found no separate, explicit weight-specific grant distinguishing every included checkpoint. | [I] CC BY allows commercial use with attribution where applicable. Review checkpoints and madmom dependency before shipping. |
| All-In-One | [D] [MIT](https://github.com/mir-aidj/all-in-one/blob/main/LICENSE) | [D] [Official model repository declares MIT](https://huggingface.co/taejunkim/allinone/tree/main) | [I] Promising commercial structure analyser. Audit its complete dependency pipeline, particularly madmom and Demucs. |
| Demucs | [D] [MIT](https://github.com/facebookresearch/demucs/blob/main/LICENSE) | [I] I found no independently verified explicit weight-specific MIT statement covering every remote checkpoint. | [I] Audit the selected checkpoint. Avoid inferring that every downloadable model automatically inherits the repository licence. |
| Basic Pitch | [D] [Apache-2.0](https://github.com/spotify/basic-pitch/blob/main/LICENSE) | [I] Models are distributed with the project. I did not establish a separate checkpoint-specific licence statement. | [I] Useful for note extraction. Verify the bundled model and runtime dependencies before redistribution. |

**[D] Important Essentia licensing nuance.** The [UPF licensing page](https://essentia.upf.edu/licensing_information.html) presents the open licence in the context of non-commercial applications and offers proprietary commercial licences. The actual [AGPLv3 text](https://github.com/MTG/essentia/blob/master/COPYING.txt) is a copyleft software licence with rights to execute and convey software. It is distinct from a Creative Commons non-commercial restriction.

[I] Commercial use of an AGPL program and distribution of a combined proprietary program are different legal questions. Creating a commercial film with an independently operated AGPL tool does not, by itself, establish that the film must be AGPL-licensed. Company deployment, distribution, modified network services, third-party dependencies and model licences require separate consideration.

[D] UPF explicitly cautions that some dependencies have licences for which it cannot grant full sublicensing rights. [Essentia licensing information](https://essentia.upf.edu/licensing_information.html).

[I] An optional executable communicating via ordinary audio files and JSON provides a clearer separation than embedding an AGPL library in the editor. It is not an automatic exemption from licence requirements. Separate execution also does not remove a non-commercial weight restriction.

### 4.2 Published wheels and download sizes

[D] The following reports published package artifacts. A universal Python wheel does not prove installation of all native dependencies.

Notation:

- `Y` published compatible wheel tag and Python requirement.
- `–` no qualifying wheel for that release.
- `U` universal Python wheel, subject to dependency resolution.
- OS columns list Python **3.12 / 3.13 / 3.14**, in that order.

| Package and release | Linux x86-64 | macOS arm64 | Windows x86-64 | Download size |
|---|---|---|---|---|
| [librosa 1.1.0](https://pypi.org/project/librosa/1.1.0/#files) | – / U / U | – / U / U | – / U / U | 392.3 kB |
| [librosa 0.11.0](https://pypi.org/project/librosa/0.11.0/#files) | U / U / U | U / U / U | U / U / U | 260.7 kB |
| [Essentia dev1438](https://pypi.org/project/essentia/2.1b6.dev1438/#files) | – / – / Y | – / – / Y | – / – / – | Linux 14.1 MB, macOS arm64 20.5 MB |
| [Essentia dev1389](https://pypi.org/project/essentia/2.1b6.dev1389/#files) | Y / Y / – | Y / Y / – | – / – / – | Linux 13.8 MB, macOS arm64 20.4 MB for 3.12/3.13 |
| [Essentia TensorFlow dev1438](https://pypi.org/project/essentia-tensorflow/2.1b6.dev1438/#files) | – / – / Y | – / – / Y | – / – / – | Linux 291.9 MB, macOS arm64 98.8 MB |
| [Essentia TensorFlow dev1389](https://pypi.org/project/essentia-tensorflow/2.1b6.dev1389/#files) | Y / Y / – | Y / Y / – | – / – / – | Linux approximately 291.5 MB, macOS arm64 approximately 115 MB |
| [beat-this 1.1.0](https://pypi.org/project/beat-this/1.1.0/#files) | U / U / U | U / U / U | U / U / U | 40.1 kB |
| [madmom 0.16.1](https://pypi.org/project/madmom/0.16.1/#files) | – / – / – | – / – / – | – / – / – | Source distribution |
| [BeatNet 1.1.3](https://pypi.org/project/BeatNet/1.1.3/#files) | U / U / U | U / U / U | U / U / U | 9.2 MB |
| [allin1 1.1.0](https://pypi.org/project/allin1/1.1.0/#files) | U / U / U | U / U / U | U / U / U | 49.8 kB |
| [Demucs 4.1.0](https://pypi.org/project/demucs/4.1.0/#files) | U / U / U | U / U / U | U / U / U | 100.6 kB |
| [Basic Pitch 0.4.0](https://pypi.org/project/basic-pitch/0.4.0/#files) | U / U / U | U / U / U | U / U / U | 758.3 kB |

[D] Librosa 1.1.0 specifies Python ≥3.13 despite publishing `py3-none-any`. [Release metadata](https://pypi.org/project/librosa/1.1.0/).

[D] Essentia's current Linux x86-64 wheels use glibc 2.17+ tags. The macOS arm64 wheels listed above require macOS 15 or newer. I found no corresponding current Windows wheels in these published releases.

[D] [Essentia.js package metadata](https://github.com/MTG/essentia.js/blob/master/package.json) reports version 0.1.3. It is a JavaScript/WASM distribution, so Python wheel coverage does not apply. I could not verify its current npm unpacked size.

**[D] Dependency caveats**

- Beat This! requires PyTorch, torchaudio and additional Python packages. [Dependency file](https://github.com/CPJKU/beat_this/blob/main/pyproject.toml).
- BeatNet explicitly lists madmom as a dependency. [Setup source](https://github.com/mjhydri/BeatNet/blob/main/setup.py).
- All-In-One's installation instructions include NATTEN and a Git version of madmom. [Installation instructions](https://github.com/mir-aidj/all-in-one).
- Basic Pitch's declared TensorFlow restrictions include versions below 2.15.1 for several newer-Python branches. [Dependency source](https://github.com/spotify/basic-pitch/blob/main/pyproject.toml).

[I] A clean Python 3.14 wheel-only installation of those entire dependency trees was not verified. In particular, I would not advertise All-In-One, BeatNet or Basic Pitch as Python 3.14-ready based on their universal top-level wheels.

### 4.3 Weight sizes

| Model | Size and evidence |
|---|---|
| Beat This! full | [P] Approximately 20 million parameters. [Paper](https://arxiv.org/html/2407.21658v1). [I] Approximately 80 MB of FP32 parameter data, excluding checkpoint overhead. |
| Beat This! small | [P] Approximately two million parameters. [Paper](https://arxiv.org/html/2407.21658v1). [I] Approximately 8 MB FP32. |
| All-In-One | [D] Approximately 1.4 MB per listed checkpoint, 23.9 MB across the model repository. [Files](https://huggingface.co/taejunkim/allinone/tree/main). |
| BeatNet | [D] The complete published wheel is 9.2 MB. [PyPI](https://pypi.org/project/BeatNet/#files). [I] Individual checkpoint sizes not independently established. |
| Essentia `msd-musicnn-1.pb` | [D] 3,197,999 bytes. [Model directory](https://essentia.upf.edu/models/autotagging/msd/). |
| Essentia `msd-vgg-1.pb` | [D] 2,442,698 bytes. [Model directory](https://essentia.upf.edu/models/autotagging/msd/). |
| Essentia `deam-msd-musicnn-2.pb` | [D] 82,460 bytes, plus its embedding backbone. [Model directory](https://essentia.upf.edu/models/classification-heads/deam/). |
| Demucs | [I] Exact current checkpoint byte sizes not independently verified here. They are additional to the Python package. |
| madmom | [I] I did not verify the current total size of the separate model collection. |

[I] For commercial distribution, my order of preference is:

1. **Core:** librosa, NumPy, SciPy and the existing JavaScript analyser.
2. **Optional neural rhythm worker:** Beat This! small, with MIT weights.
3. **Optional structure worker:** All-In-One after auditing or replacing its preprocessing dependencies.
4. **Optional specialist analyser:** Essentia under a distribution model satisfying its licence.
5. **Avoid by default:** MTG's CC BY-NC-SA models and madmom pretrained models in commercial film production without separate rights.

---

## 5. Installation on Ubuntu with Python 3.14

**[D] Essentia now publishes a CPython 3.14 Linux x86-64 wheel.** [Release file list](https://pypi.org/project/essentia/2.1b6.dev1438/#files).

[I] These commands follow the verified artifacts and interpreter requirements. I could inspect the installed librosa 1.1.0 and run it locally. The environment did not permit a clean network installation, so the commands below have not received an end-to-end installation smoke test here.

### 5.1 Existing system Python 3.14, using uv

```bash
uv venv --python /usr/bin/python3.14 .venv

uv pip install --python .venv/bin/python \
  --only-binary :all: \
  "librosa==1.1.0" \
  "essentia==2.1b6.dev1438" \
  matplotlib
```

[I] If the system interpreter is elsewhere:

```bash
uv venv --python 3.14 .venv
```

### 5.2 Using pip

```bash
python3.14 -m venv .venv
. .venv/bin/activate

python -m pip install --upgrade pip

python -m pip install --only-binary=:all: \
  "librosa==1.1.0" \
  "essentia==2.1b6.dev1438" \
  matplotlib
```

### 5.3 Verify both numerical implementations

```bash
.venv/bin/python - <<'PY'
import sys
import numpy as np
import librosa
import essentia
import essentia.standard as es

print(sys.version)
print("numpy", np.__version__)
print("librosa", librosa.__version__)
print("essentia", essentia.__version__)

sr = 44100
x = np.zeros(sr * 20, dtype=np.float32)
pulse = np.hanning(256).astype(np.float32)

for i in range(0, len(x) - len(pulse), sr // 2):
    x[i:i + len(pulse)] += pulse

result = es.RhythmExtractor2013(
    method="multifeature",
    minTempo=60,
    maxTempo=200
)(x)

print("Essentia BPM", result[0])
print("Essentia beats", result[1][:8])
print("Essentia confidence", result[2])
print("Essentia intervals", result[4][:8])

y = librosa.resample(x, orig_sr=sr, target_sr=22050)

bpm, beats = librosa.beat.beat_track(
    y=y, sr=22050, units="time"
)

print("librosa BPM", bpm)
print("librosa beats", beats[:8])
PY
```

[I] This checks imports, the compiled Essentia extension, the NumPy interface and both tracking calls. A synthetic pulse can still be interpreted at a different metrical level. It is a smoke test rather than an accuracy benchmark.

### 5.4 Fallback if no compatible Essentia wheel is available

[D] The earlier dev1389 release contains CPython 3.12 and 3.13 wheels for Ubuntu-compatible Linux x86-64. [Published wheels](https://pypi.org/project/essentia/2.1b6.dev1389/#files).

```bash
uv python install 3.13

uv venv --python 3.13 .venv-essentia

uv pip install --python .venv-essentia/bin/python \
  --only-binary :all: \
  "essentia==2.1b6.dev1389" \
  "librosa==1.1.0"
```

[I] Keep the editor and primary tool on Python 3.14. Invoke the 3.13 worker as a separate process, passing canonical PCM and receiving JSON.

[I] For a Python 3.12 worker:

```bash
uv python install 3.12
uv venv --python 3.12 .venv-essentia312

uv pip install --python .venv-essentia312/bin/python \
  --only-binary :all: \
  "essentia==2.1b6.dev1389" \
  "librosa==0.11.0"
```

[D] TensorFlow-enabled Essentia is distributed separately through [essentia-tensorflow](https://pypi.org/project/essentia-tensorflow/).

[I] Install that variant in its own environment when needed:

```bash
uv venv --python 3.14 .venv-essentia-tf

uv pip install --python .venv-essentia-tf/bin/python \
  --only-binary :all: \
  "essentia-tensorflow==2.1b6.dev1438"
```

[I] Avoid installing both Essentia variants into the same environment. They expose the same Python import namespace.

---

## 6. Compact Python reference implementation

[I] The following is a candidate extractor for your existing tool. It accepts normalized mono audio at 22,050 Hz and optionally the existing grid timestamps. Its scores are deliberately uncalibrated. It uses NumPy and librosa directly, with Essentia only inside the optional rhythm branch.

[D] Relevant APIs: [librosa 1.1.0 beat source](https://librosa.org/doc/1.1.0/_modules/librosa/beat.html), [onset source](https://librosa.org/doc/1.1.0/_modules/librosa/onset.html), [segmentation source](https://github.com/librosa/librosa/blob/1.1.0/librosa/segment.py), [Essentia rhythm extraction](https://essentia.upf.edu/reference/std_RhythmExtractor2013.html).

### 6.1 Setup and consensus tempo

```python
import numpy as np
import librosa as L

S = 22050
H = 512


def tempo(t):
    """Robust BPM from multi-beat spans."""
    t = np.asarray(t, dtype=float)
    k = min(8, len(t) - 1)
    if k < 1:
        return 0.0

    return float(60 * k / np.median(t[k:] - t[:-k]))


def match(t, u, tol=.040):
    """One-to-one monotone beat F1."""
    i = j = hits = 0

    while i < len(t) and j < len(u):
        d = t[i] - u[j]

        if abs(d) <= tol:
            hits += 1
            i += 1
            j += 1
        elif d < 0:
            i += 1
        else:
            j += 1

    return 2 * hits / max(1, len(t) + len(u))


def rhythm(y, grid=()):
    """
    grid: existing fitted-grid timestamps in seconds.
    Returns one candidate path plus diagnostic evidence.
    """
    y = np.asarray(y, dtype=np.float32)

    if len(y) < 4 * S:
        return None

    o = L.onset.onset_strength(
        y=y, sr=S, hop_length=H
    )

    if o.max() < 1e-6:
        return None

    kw = dict(
        onset_envelope=o,
        sr=S,
        hop_length=H,
    )

    _, dp = L.beat.beat_track(
        **kw, units="time", trim=False
    )

    pl = L.beat.plp(
        **kw, tempo_min=60, tempo_max=200
    )

    paths = {
        "grid": np.asarray(grid, dtype=float),
        "dp": dp,
        "plp": np.flatnonzero(L.util.localmax(pl)) * H / S,
    }

    raw = {}
    votes = []

    try:
        import essentia.standard as E
    except ModuleNotFoundError as exc:
        if exc.name != "essentia":
            raise
    else:
        x = L.resample(
            y,
            orig_sr=S,
            target_sr=44100
        ).astype(np.float32)

        b, t, c, est, ibi = E.RhythmExtractor2013(
            method="multifeature",
            minTempo=60,
            maxTempo=200,
        )(x)

        paths["mf"] = np.asarray(t, dtype=float)

        p = E.PercivalBpmEstimator(
            minBPM=60, maxBPM=200
        )(x)

        raw = {
            "bpm": float(b),
            "conf": float(c),
            "estimates": np.asarray(est).tolist(),
            "ibi": np.asarray(ibi).tolist(),
            "percival": float(p),
        }

        votes.append((float(p), .6))

    paths = {
        k: t for k, t in paths.items()
        if len(t) >= 4
        and np.all(np.isfinite(t))
        and np.all(np.diff(t) > 0)
    }

    if not paths:
        return None

    weights = dict(
        grid=1.0,
        dp=.7,
        plp=.3,
        mf=.4 + .6 * np.clip(
            raw.get("conf", 0) / 3.5, 0, 1
        ),
    )

    for k, t in paths.items():
        votes.append((tempo(t), weights[k]))

    def support(b):
        total = 0.0

        for v, w in votes:
            if v <= 0:
                continue

            d = abs(np.log2(b / v))
            same = np.exp(-.5 * (d / .05) ** 2)
            octave = np.exp(-.5 * ((d - 1) / .05) ** 2)

            total += w * max(same, .25 * octave)

        return total

    def score(k):
        t = paths[k]

        a = np.interp(
            t,
            np.arange(len(o)) * H / S,
            o,
            left=0,
            right=0,
        )

        hit = np.minimum(
            a / (np.percentile(o, 95) + 1e-6), 1
        ).mean()

        agreement = sum(
            weights[j] * match(t, u)
            for j, u in paths.items()
            if j != k
        )

        return support(tempo(t)) + agreement + hit

    scores = {k: float(score(k)) for k in paths}
    best = max(scores, key=scores.get)
    t = paths[best]

    return {
        "bpm": tempo(t),
        "beats": t.tolist(),
        "method": best,
        "scores": scores,
        "candidates": {
            k: tempo(u) for k, u in paths.items()
        },
        "agreement40": {
            k: match(t, u)
            for k, u in paths.items()
            if k != best
        },
        "raw": raw,
        "confidence": None,
        "confidenceMethod": "uncalibrated",
    }
```

[I] This compact version selects one existing path. It does not manufacture an averaged phase between conflicting trackers. Add the held-out grid residual tests from §2 before promoting its result to an authoritative straight grid.

[I] If the existing grid can return multiple solutions, generalize `paths["grid"]` to `grid0`, `grid1`, etc., while keeping their combined voting weight bounded.

### 6.2 Shared features

```python
def features(y):
    """All arrays share the 512-sample frame grid."""
    a = np.abs(
        L.stft(y, n_fft=2048, hop_length=H)
    )

    f = L.fft_frequencies(sr=S, n_fft=2048)

    def db(mask):
        return 10 * np.log10(
            1e-10 + (a[mask] ** 2).sum(axis=0)
        )

    c = L.feature.chroma_stft(
        S=a**2,
        sr=S,
        tuning=0,
        norm=2,
    )

    mel = L.feature.melspectrogram(
        S=a**2,
        sr=S,
    )

    m = L.feature.mfcc(
        S=L.power_to_db(mel),
        n_mfcc=13,
    )

    return {
        "chroma": c,
        "mfcc": m,
        "low": db((f >= 30) & (f < 150)),
        "high": db(f > 4000),
        "total": db(f >= 0),
    }
```

[I] The dB outputs above are relative spectral-energy measurements. They are appropriate for within-track differences. They are neither LUFS nor calibrated dBFS.

### 6.3 Harmonic-change moments

```python
def changes(c, total=None):
    """
    Compare chroma context before and after each frame.
    Returns novelty and candidate timestamps.
    """
    d = np.zeros(c.shape[1])

    for i in range(5, len(d) - 5):
        a = c[:, i-5:i].mean(axis=1)
        b = c[:, i:i+5].mean(axis=1)

        na = np.linalg.norm(a)
        nb = np.linalg.norm(b)

        if min(na, nb) < .1:
            continue

        d[i] = max(0, 1 - a @ b / (na * nb))

    if total is not None:
        d[total < np.percentile(total, 95) - 45] = 0

    ix = L.util.peak_pick(
        d,
        pre_max=4,
        post_max=5,
        pre_avg=20,
        post_avg=21,
        delta=.12,
        wait=8,
    )

    return d, ix * H / S
```

[I] Each comparison sees approximately 116 ms on either side. Increase context to half a beat for slow harmonic material. Use the nearest well-supported beat for broad animation changes.

### 6.4 Downbeat and meter candidates

```python
def meter(beats, low, harmonic_change):
    """
    Estimate grouping of the supplied pulse.
    A grouping of six does not establish 6/8 notation.
    """
    t = np.asarray(beats, dtype=float)

    if len(t) < 24:
        return None

    i = np.clip(
        np.rint(t * S / H).astype(int),
        0, len(low) - 1
    )

    def z(x):
        return np.clip(
            (x - x.mean()) / (x.std() + 1e-6),
            -3, 3,
        )

    attack = low[i] - low[np.maximum(i - 4, 0)]
    a = z(attack) + .6 * z(harmonic_change[i])

    options = []

    for n in (2, 3, 4, 6):
        for p in range(n):
            u = a[p:]
            bars = u[:len(u) // n * n].reshape(-1, n)

            if len(bars) < 3:
                continue

            contrast = bars[:, 0] - bars[:, 1:].mean(axis=1)

            repeat = np.mean(
                bars[:-1] * bars[1:]
            )

            score = contrast.mean() + .2 * repeat
            stability = np.mean(contrast > 0)

            options.append(
                (float(score), n, p, float(stability))
            )

    options.sort(reverse=True)

    s, n, p, v = options[0]
    s2, n2, p2, _ = options[1]

    margin = s - s2
    review = margin < .2 or v < .7

    return {
        "pulsesPerBar": n,
        "phase": p,
        "downbeats": t[p::n].tolist(),
        "alternative": {
            "pulsesPerBar": n2,
            "phase": p2,
        },
        "margin": margin,
        "stability": v,
        "review": review,
        "timeSignature": None,
        "confidence": None,
        "confidenceMethod": "uncalibrated",
    }
```

[I] This implementation supplies the minimum useful classical estimator. It requires the subdivision analysis described in §2.6 to distinguish compound meter. For production, add structural novelty, multiple bar lags, window stability and meter changes.

[I] Retain the proposed downbeats when `review=True` for visual inspection. Do not automatically promote them to major editorial anchors.

### 6.5 Per-band attacks, attack duration and decay

```python
def band_hits(y):
    """
    Yield candidate band attacks.

    Times in seconds.
    decay20 is peak-to-10%-amplitude duration.
    None means the decay was censored.
    """
    h = 64
    dt = h / S

    a = np.abs(
        L.stft(y, n_fft=1024, hop_length=h)
    )

    f = L.fft_frequencies(sr=S, n_fft=1024)

    bands = [
        ("low", 30, 150),
        ("mid", 150, 3500),
        ("high", 5000, 10500),
    ]

    for name, lo, hi in bands:
        v = a[(f >= lo) & (f < hi)]

        e = np.linalg.norm(v, axis=0)

        flux = np.maximum(
            0,
            np.diff(v, axis=1, prepend=v[:, :1])
        ).mean(axis=0)

        hits = L.onset.onset_detect(
            onset_envelope=flux,
            sr=S,
            hop_length=h,
            delta=.1,
        )

        for j, end in zip(
            hits,
            np.r_[hits[1:], len(e)]
        ):
            j, end = int(j), int(end)

            left = max(0, j - 14)

            p = j + int(
                np.argmax(e[j:min(end, j + 28)])
            )

            floor = e[left:j+1].min()

            if e[p] <= max(1e-8, 1.5 * floor):
                continue

            # Reject low-prominence isolated noise.
            bg = flux[max(0, j-70):j]

            if len(bg) >= 10:
                med = np.median(bg)
                mad = np.median(np.abs(bg - med))

                if flux[j] < med + 4 * mad:
                    continue

            r = (e - floor) / (e[p] - floor)

            start = left + int(
                np.argmin(r[left:j+1])
            )

            def cross(q):
                return start + int(
                    np.argmax(r[start:p+1] >= q)
                )

            t10 = cross(.1)
            t90 = cross(.9)

            tail = np.flatnonzero(
                r[p:min(end, p + 345)] <= .1
            )

            yield {
                "band": name,
                "t": float(t10 * dt),
                "peak": float(p * dt),
                "fluxPeak": float(j * dt),
                "attack": float((t90 - t10) * dt),
                "decay20": (
                    float(tail[0] * dt)
                    if tail.size else None
                ),
                "prominenceDb": float(
                    20 * np.log10(
                        (e[p] + 1e-8) / (floor + 1e-8)
                    )
                ),
            }
```

[I] This is a spectrogram-envelope estimate. The 64-sample hop provides fine spacing, but the 1024-sample analysis window still blurs the transient. Apply native-PCM refinement for impacts.

[I] Additional drum classification can use these starting conditions:

```text
Kick-like:
    dominant low attack
    optional coincident high click

Snare-like:
    mid attack plus coincident high attack
    coincidence within 25 ms

Closed-hat-like:
    dominant high attack
    low energy comparatively weak
    short observable decay
```

[I] Treat the amplitude ratio and temporal thresholds as tunable features. In dense music the decay measurement frequently belongs to a mixture of instruments.

### 6.6 Section boundaries and repetition labels

```python
def sections(c, m, beats, k, duration):
    """
    Coarse contiguous segmentation with repeated-part labels.
    k is a requested maximum number of segments.
    """
    i = np.unique(
        np.clip(
            np.rint(np.asarray(beats) * S / H).astype(int),
            0, c.shape[1]
        )
    )

    # Exclude fragments at the ends.
    i = np.r_[
        0,
        i[(i > 10) & (i < c.shape[1] - 10)],
        c.shape[1],
    ]

    x = L.util.sync(
        np.vstack([
            c,
            (m[1:] - m[1:].mean(axis=1, keepdims=True)) / 30
        ]),
        i,
        pad=False,
    )

    if x.shape[1] > 1:
        b = np.r_[
            L.segment.agglomerative(
                x, k=min(max(1, k), x.shape[1])
            ),
            x.shape[1],
        ]
    else:
        b = [0, 1]

    keep = [0]

    for j in b[1:-1]:
        if min(j - keep[-1], b[-1] - j) >= 4:
            keep.append(j)

    b = keep + [b[-1]]

    representatives = []
    out = []

    for a, e in zip(b, b[1:]):
        v = x[:, a:e].mean(axis=1)
        v = v / (np.linalg.norm(v) + 1e-8)

        sims = [float(w @ v) for w in representatives]
        best = max(sims, default=-1)

        if best < .9:
            representatives.append(v)
            j = len(representatives) - 1
        else:
            j = int(np.argmax(sims))

        out.append({
            "start": float(min(duration, i[a] * H / S)),
            "end": float(min(duration, i[e] * H / S)),
            "label": f"part_{j}",
            "repeatSimilarity": best if best >= .9 else None,
        })

    return out
```

[I] This compact repetition measure compares section-average features. It can merge unrelated sections sharing the same instrumentation.

[I] For production, preserve the ordered feature sequence, resample it to 16 or 32 beat-normalized positions and compare sequences. Require coverage over several consecutive beats. Compare both harmonic and timbral similarity.

[I] Assign labels `A`, `B`, `A′`, `C` separately from semantic names such as verse or chorus. Repetition evidence is valuable even when the semantic section name is unknown.

### 6.7 Builds, drops, breakdowns and possible riser ends

```python
def events(low, high, total):
    """
    Coarse candidates at approximately 500 ms spacing.
    Refine the payoff using a nearby physical attack.
    """
    w = round(.5 * S / H)

    def pool(x):
        return np.array([
            np.median(x[i:i+w])
            for i in range(0, len(x) - w + 1, w)
        ])

    l, h, a = map(pool, (low, high, total))

    previous = -100

    for j in range(8, len(a) - 1):
        jump = l[j:j+2].mean() - l[j-2:j].mean()
        gain = a[j:j+2].mean() - a[j-2:j].mean()
        rise = h[j-2:j].mean() - h[j-8:j-6].mean()

        kind = None

        if jump >= 6 and gain >= 2:
            kind = "buildDrop" if rise >= 5 else "bassReturn"

        elif jump <= -8 and gain <= -3:
            kind = "breakdown"

        elif rise >= 5 and h[j] < h[j-1] - 3:
            kind = "possibleRiserEnd"

        if kind is None or j - previous < 3:
            continue

        previous = j
        t = j * w * H / S

        yield {
            "t": float(t),
            "role": kind,
            "buildStartCandidate": (
                float(max(0, t - 8 * w * H / S))
                if rise >= 5 else None
            ),
            "bassChangeDb": float(jump),
            "totalChangeDb": float(gain),
            "highRiseDb": float(rise),
            "confidence": None,
        }
```

[I] This deliberately detects a narrow class of events, principally bass-backed energy changes. It will miss many musically meaningful drops.

[I] Improve it with tempo-relative windows, onset density, spectral-centroid slope, silence immediately preceding a payoff, and recurrence of a previously established high-energy section.

[I] Keep both broad state boundaries and exact payoff anchors. A four-second build estimate should never determine an exact impact timestamp by itself.

### 6.8 Native-PCM transient refinement

```python
def refine_attack(x, sr, candidate):
    """
    Local broadband refinement.

    x is canonical mono PCM at its original sample rate.
    Returns sample indices or None.
    """
    x = np.asarray(x, dtype=float)
    center = round(candidate * sr)

    left = max(0, center - round(.065 * sr))
    right = min(len(x), center + round(.055 * sr))

    z = x[left:right]

    if len(z) < round(.025 * sr):
        return None

    width = max(1, round(.002 * sr))
    kernel = np.ones(width) / width

    env = np.sqrt(
        np.maximum(0, np.convolve(z*z, kernel, mode="same"))
    )

    bg = env[:max(1, round(.020 * sr))]
    floor = np.median(bg)
    mad = np.median(np.abs(bg - floor))

    lo = max(0, center - left - round(.035 * sr))
    hi = min(len(env), center - left + round(.035 * sr))

    if hi <= lo:
        return None

    peak = lo + int(np.argmax(env[lo:hi]))
    amplitude = env[peak] - floor

    if amplitude <= max(6 * mad, 1e-6):
        return None

    threshold = floor + max(4 * mad, .1 * amplitude)

    above = env[lo:peak+1] >= threshold
    hold = max(1, round(.0015 * sr))

    if len(above) < hold:
        return None

    sustained = np.convolve(
        above.astype(int),
        np.ones(hold, dtype=int),
        mode="valid",
    )

    crossings = np.flatnonzero(sustained >= hold)

    if not len(crossings):
        return None

    onset = lo + int(crossings[0])

    return {
        "sample": int(left + onset),
        "t": float((left + onset) / sr),
        "peakSample": int(left + peak),
        "peak": float((left + peak) / sr),
        "shiftMs": float(
            1000 * ((left + onset) / sr - candidate)
        ),
    }
```

[I] This example is most suitable for distinct attacks emerging from a quieter background. When another instrument is already sounding, the earliest crossing may belong to that instrument. Reject ambiguous cases or run it on a suitable stem.

### 6.9 Example assembly

```python
def analyse(y, existing_grid=(), n_sections=8):
    y = np.asarray(y, dtype=np.float32)

    r = rhythm(y, existing_grid)

    if r is None:
        return {
            "duration": len(y) / S,
            "rhythm": None,
            "review": True,
        }

    f = features(y)

    d, harmonic_times = changes(
        f["chroma"],
        f["total"],
    )

    return {
        "duration": len(y) / S,
        "rhythm": r,
        "meter": meter(
            r["beats"], f["low"], d
        ),
        "harmonicChanges": harmonic_times.tolist(),
        "sections": sections(
            f["chroma"],
            f["mfcc"],
            r["beats"],
            n_sections,
            len(y) / S,
        ),
        "attacks": list(band_hits(y)),
        "events": list(events(
            f["low"],
            f["high"],
            f["total"],
        )),
    }
```

[I] This returns ordinary JSON-compatible data for the proposed features. The optional Essentia path skips an absent Essentia installation and allows genuine import or runtime errors to surface.

### 6.10 Verification status

[I] I exercised the central librosa path, including the beat estimators, feature extraction, meter candidates, section clustering, band attacks and event detection, on an in-memory synthetic test. I made further small changes in the printed reference code for noise rejection, clipping, matching and output formatting. The complete printed listing has not been rerun as one unit.

[I] The test used a 120 BPM impulse signal mixed with noise. It exposed three useful issues:

- A median of individual hop-quantized beat intervals returned **117.45 BPM**. Eight-beat spans returned **120.19 BPM**.
- An unrestricted section boundary produced a very short final segment. Excluding short end fragments removed it.
- The unaccented pulse produced an unstable six-pulse hypothesis. The meter review condition correctly flagged it.

[I] The synthetic noise also produced spurious band detections. The extra median-deviation filter is a proposed mitigation. Its precision and recall remain unmeasured.

[I] I could not execute the Essentia branch, validate against human-labelled recordings, or establish calibrated probabilities under the available conditions.

---

## 7. What to add to the existing skill and editor

### 7.1 Extend the cue representation

[I] Preserve the current simple cue list for compatibility, but add intervals, relationships, evidence and sample locations.

```json
{
  "t": 32.481,
  "sample": 1559088,
  "sampleRate": 48000,
  "role": "impact",
  "source": "tool",
  "confidence": null,
  "confidenceMethod": "uncalibrated",
  "review": false,
  "attackStart": 32.481,
  "peak": 32.503,
  "decay20": 0.34,
  "band": "low",
  "evidence": {
    "gridResidualMs": 4.2,
    "trackerAgreement40": 0.93,
    "bassChangeDb": 9.4
  },
  "relations": {
    "endsBuild": "build_07",
    "beginsSection": "section_B"
  }
}
```

[I] Represent longer events separately:

```json
{
  "id": "build_07",
  "role": "build",
  "start": 28.48,
  "end": 32.481,
  "payoff": "impact_14",
  "features": {
    "brightnessRise": 0.62,
    "onsetDensityRatio": 1.9,
    "preImpactGapMs": 155
  }
}
```

[I] A directed relationship between a build and its payoff is particularly valuable to an offline motion editor. It supplies the endpoint for a curve before the agent decides how to animate the approach.

### 7.2 Add rules exploiting offline access

[I] Suggested editor expressions:

```javascript
nextCue("music", "impact")
previousCue("music", "downbeat")

timeUntil("music", "drop")
timeSince("music", "impact")

phaseBetween("build_07", "impact_14")

beatPhase("music")
barPhase("music")
phrasePhase("music")

levelAhead("music", "low", 0.080)
peakWithin("music", "high", -0.020, 0.100)

attackEnvelope("impact_14")
decayEnvelope("impact_14")

sectionLabel("music")
repetitionIndex("music")
```

[I] `levelAhead` can start movement before an impact. `phaseBetween` can ensure the anticipation completes at the precise payoff. `decayEnvelope` can drive settling after the attack. These make direct use of the editor's knowledge of future sound.

### 7.3 Improve the diagnostic image

[I] A full-track waveform and mel spectrogram are useful for overview, but inadequate to establish precise hit timing on a three-minute recording.

[I] At a width of 1,800 pixels, a 180-second track occupies 100 ms per pixel. A five-millisecond offset occupies 0.05 pixels.

[I] Generate three diagnostic scales:

| View | Recommended contents |
|---|---|
| Whole track | Section labels, recurrence, loudness, bass energy, major builds, silences |
| 8–16 bars | Grid versus tracker beats, downbeat alternatives, harmonic novelty, band attacks |
| ±150 ms around important hits | Native waveform, envelope, physical attack, peak, proposed visual frame |

[I] For agents that cannot hear, print the numerical residuals and conflicting interpretations directly beside the relevant visual traces. Use separate styles for measured attacks, inferred beats and inferred downbeats.

### 7.4 Recommended implementation order

| Priority | Addition | Reason |
|---:|---|---|
| 1 | Canonical PCM and native-sample timing | Prevents systematic errors across every cue |
| 2 | Multi-beat tempo refinement and drift detection | Preserves a straight grid where justified |
| 3 | Beat This! optional worker | Addresses the largest current rhythm gap |
| 4 | Beat-synchronous chroma, novelty and repetition | Gives agents evidence for major visual changes |
| 5 | Per-band attacks with attack/decay measurements | Provides motion durations and physically meaningful landmarks |
| 6 | Build-to-payoff relationships | Enables anticipatory motion with exact endpoints |
| 7 | Labelled calibration corpus | Makes confidence usable for unattended editing |
| 8 | Mood, danceability, vocal activity | Useful additional context with higher dependency and licensing costs |

[I] The most important rule for the written skill is to distinguish **the musical grid, the physical sound event and the chosen visual landing**. Store all three independently. This lets an agent respect a phrase, land an impact accurately and apply a deliberate creative advance without silently changing the underlying audio analysis.