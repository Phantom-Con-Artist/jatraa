<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-23 for this project. Its own caveats about unverified points still apply. -->

1. **Make motion verification executable, with automatic repair.**

   The strongest research result is that agents improve substantially when given precise, machine-generated descriptions of their mistakes.

   | System | Evidence and design implication |
   |---|---|
   | [LLM animation control, 2023](https://arxiv.org/abs/2310.17838) | Structured instructions driving rigged models demonstrate the value of separating semantic direction from execution. |
   | [Keyframer, 2024](https://arxiv.org/abs/2402.06071) | Study with 13 participants supports incremental prompting, exploration and direct code editing. Autonomous quality was not established. |
   | [LogoMotion, 2024–25](https://doi.org/10.1145/3706598.3714155) | Visual self-repair addressed positioning and scaling. Unchecked properties such as shadows and background changes escaped verification. |
   | [MoVer, 2025](https://arxiv.org/abs/2502.13372) | Across 5,600 prompts, correctness rose from 58.8% initially to 93.6% with up to 50 repair iterations. Correctness covers specified predicates, not artistic quality. |
   | [Code2Video, 2025](https://arxiv.org/abs/2510.01174) | Planner, coder and visual critic with spatial anchors. Authors report 40% improvement over direct generation in their educational-video evaluation. |
   | [TimelineBench, 2026](https://timelinebench.tensortest.com/paper) | Preprint covering 896 runs on 56 editing jobs. Agents claimed completion in 93% of runs, while 14% actually resolved. Independent replication unverified. |

   Implement temporal assertions as `{id,subject,predicate,target,intervalUs,tolerance,severity,source}`. Support `before`, `during`, `inside`, `touches`, `avoids`, `movesToward`, `settles`, `remainsReadable`, `matchesBeat`.

   Return counterexamples with earliest failure, worst failure, measured value, expected value, responsible properties and diagnostic frames.

   Default repair budget of three local attempts, two structural attempts. Retain the best passing revision. Stop after two consecutive attempts without improvement. An independent evaluator decides completion.

   **All numerical defaults below are proposed studio heuristics unless explicitly attributed to a standard.** They require calibration against professional work.

2. **Turn production into an explicit sequence of approval gates.**

   Store each gate as `{stage,inputHash,artifacts,assertions,status,reviewer,approvedHash}`. Invalidate dependent approvals when inputs change.

   | Gate | Required exit condition |
   |---|---|
   | Brief | Audience, message, CTA, duration, formats, mandatory copy, prohibitions and delivery specifications populated. |
   | Treatment | Two distinct concepts scored 1–5 on clarity, brand fit, originality and feasibility. Selected concept scores ≥4 on each. |
   | Style frames | Three representative compositions, including the densest and final frame. Typography, palette, lighting and spacing approved. |
   | Storyboard | Every shot has purpose, focal subject, composition, transition motivation and narration span. Every mandatory claim mapped. |
   | Animatic | Scratch narration and music placed. Duration within one frame. Reading, pacing and beat checks pass. |
   | Blocking | Stepped poses establish entrances, extremes, contacts, exits and hierarchy. Every temporal assertion passes. |
   | Spline | Curve continuity, trajectories, overshoot and settling checked. |
   | Polish | Secondary movement, stagger, blur and transitions inspected at delivery cadence. |
   | Sound | Dialogue, effects, timing and loudness pass. |
   | Grade | Palette, luminance, gamut and gradient checks pass. |
   | QC | Decoded deliverable independently checked against the approved revision. |

   Autonomous projects use a separate critic with the original brief. Enterprise projects can require named human approvals.

   Sources: [Frame.io motion-design production](https://blog.frame.io/2022/05/16/how-to-manage-motion-designers/), [animation production workflow](https://blog.frame.io/2021/05/03/made-in-frame-wolfwalkers/).

3. **Give agents a temporal inspection instrument.**

   Run inexpensive measurements on **every output frame**. Select expensive visual inspections using measured risk.

   - Sample shot start, end, 25%, 50%, 75%, every keyframe, motion extrema, nearest approaches, peak acceleration and minimum contrast.
   - Around every cut, visibility change or detected anomaly, sample frames `−2,−1,0,+1,+2`.
   - Generate chronological 4×3 sheets with 320×180 cells, frame numbers, timestamps and subject IDs. Keep labels outside artwork.
   - Supply 1:1 pixel crops of suspect regions with 32px padding. Inspect final typography at intended display size.
   - Onion skins at offsets `−3,−1,+1,+3`, previous cyan, future magenta, opacity `0.15,0.35,0.35,0.15`.
   - Difference view `min(1,8|Fₜ−Fₜ₋₁|)` in linear RGB, alongside motion-compensated differences.
   - Draw centroid and corner trajectories with one dot per frame, velocity arrows and marked acceleration extrema.

   For GPT-4.1-mini, a 1280×576 sheet costs approximately `40×18×1.62 ≈ 1,167` image tokens, excluding text and overhead. A 512² crop costs approximately 415. Model-specific accounting varies.

   Sources: [OpenAI vision accounting](https://developers.openai.com/api/docs/guides/images-vision), [Code2Video visual anchoring](https://arxiv.org/abs/2510.01174).

4. **Enforce readability throughout motion.**

   | Check | Calculation and threshold |
   |---|---|
   | Reading time | `Tmin=max(1.2,60W/150,C/17)+0.25` seconds, with words `W` and visible characters `C`. Add 0.5s for unfamiliar names or numbers. |
   | Effective hold | Count contiguous time with opacity ≥0.95, displacement ≤0.5px/frame and passing contrast. Require `hold≥Tmin`. |
   | Size | At 1080p, minimum x-height 24px for body, 36px for primary copy. Scale by `H/1080`. |
   | Contrast | WCAG ratio `(Llight+0.05)/(Ldark+0.05)` ≥4.5:1 ordinary text, ≥3:1 qualifying large text. Measure against the actual animated background using a text-disabled render. |
   | Safe areas | ITU-R BT.1848-1 widescreen graphics inset 5% per edge, action inset 3.5%. Add platform-specific exclusion masks. |
   | Copy fidelity | Exact normalized source-string comparison plus OCR on settled frames. Flag any mismatch. |

   Reading-rate estimates need language-specific segmentation and calibration.

   Sources: [W3C synchronization research](https://w3c.github.io/saur/), [WCAG contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum), [ITU-R BT.1848-1](https://www.itu.int/rec/R-REC-BT.1848-1-201510-I/en).

5. **Measure motion quality mathematically.**

   Use world-space transforms after parenting, camera projection and expressions. Let `D` be frame diagonal, `f` output fps.

   - **Judder:** warn when high-contrast sustained motion exceeds `W/168` pixels/frame. For 1920px width:

     | fps | Warning speed | Screen crossing |
     |---|---:|---:|
     | 24 | 274px/s | 7s |
     | 30 | 343px/s | 5.6s |
     | 60 | 686px/s | 2.8s |

     This extrapolation is unverified as a universal perceptual limit. For repeating patterns of pitch `p`, flag `|v|/f≥p/2` for temporal aliasing. Test 180° shutter blur with eight temporal samples.

   - **Velocity continuity:** compute one-sided derivatives. Warn if `‖v⁺−v⁻‖/max(‖v⁺‖,‖v⁻‖,0.01D/s)>0.10`.
   - **Acceleration continuity:** equivalent relative jump >0.30 with floor `0.1D/s²`. Exempt explicitly tagged impacts, holds and deliberate discontinuities.
   - **Settling:** final position error ≤0.5px, rotation error ≤0.1°, scale error ≤0.2% for three frames.
   - **Overshoot:** measure maximum excursion beyond target divided by move distance. Default 0–8%, maximum two reversals.

   Sources: [W3C easing functions](https://www.w3.org/TR/css-easing-1/), [RED shutter and judder](https://docs.red.com/955-0013/REDMOTIONMOUNTOperationGuide/Content/3_MM_Operation/ShutterTypes/Soft.htm).

6. **Block photosensitive flashing before delivery.**

   Evaluate every sliding one-second window, including across cuts. Count opposing transitions, retaining spatial masks.

   - **WCAG 2.3.1:** general flashes require relative luminance change ≥0.10 with darker state <0.80. Red flashes involve saturated red `R/(R+G+B)≥0.8` and CIE 1976 `Δu′v′>0.2`. Require ≤3 general and ≤3 red flashes, or concurrent flashing area ≤0.006 steradians within any 10° visual field. Use the specified viewing geometry.
   - **ITU-R BT.1702-3:** below 160cd/m² dark-state luminance, detect changes ≥20cd/m². For HDR darker states ≥160cd/m², detect Michelson contrast `(Lmax−Lmin)/(Lmax+Lmin)>1/17`. Include saturated-red transitions. Flag >3 flashes within one second covering >25% of displayed screen.
   - Screen for more than five discernible stripe pairs covering >40% stationary or >25% moving, oscillating, flashing or reversing.

   Implement the complete standards, including display assumptions and exceptions. Require validated specialist analysis for contractual broadcast certification. These abbreviated checks alone cannot certify safety.

   Sources: [WCAG flashing criteria](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold), [ITU-R BT.1702-3](https://www.itu.int/rec/R-REC-BT.1702-3-202311-I/en).

7. **Detect composition, pacing and temporal defects.**

   - **Occlusion:** isolated alpha masks `A,B`. Flag `Σmin(A,B)/ΣA>0.02` for protected foreground content. Require zero unintended glyph clipping.
   - **Clipping:** `1−visibleAlpha/unclippedAlpha>0.01`. Exempt registered entrances, exits and masks.
   - **Dead air:** motion affecting <1% of pixels for >1.5s without narration, reading, sound cue or intentional hold. Changed pixel threshold `|ΔY|>0.03`.
   - **Pile-ups:** more than three independent salient events beginning within 250ms, or two competing primary focal subjects.
   - **Beat alignment:** `e=min|cut−beat−intentionalOffset|`. Require ≥90% of designated synchronized cuts within 50ms. Store beat confidence and exclude uncertain detections below 0.7.
   - **Flicker:** motion-compensated luminance reversal with `|Yₜ−(Yₜ₋₁+Yₜ₊₁)/2|>0.08` over >1% of frame.
   - **Popping:** adjacent-frame residual above local median plus six median absolute deviations over a ±12-frame window. Inspect unexplained one-frame visibility changes.

   Sources: [MoVer implementation](https://github.com/jama1017/MoVer), [FFmpeg measurement filters](https://ffmpeg.org/ffmpeg-filters.html).

8. **Expose twelve composable MCP tools.**

   `outline`, `query`, `inspect`, `plan`, `edit`, `preview`, `measure`, `verify`, `diff`, `checkpoint`, `restore`, `deliver`.

   Give `edit` both semantic operations (`stagger`, `retime`, `distribute`, `matchBeat`, `fitText`) and precise operations (`setKey`, `setTangent`, `setValue`, `replaceCode`).

   ```json
   {
     "baseRev": 184,
     "transactionId": "intro-07",
     "dryRun": true,
     "ops": [{
       "op": "setKey",
       "target": "layer:hero-title",
       "property": "transform.x",
       "keyId": "key:arrival",
       "timeUs": 1250000,
       "value": 960
     }]
   }
   ```

   Use immutable IDs, readable aliases, atomic batches of ≤200 operations, idempotency keys and one undo unit per transaction. Dry runs return affected intervals, downstream dependencies and predicted violations.

   Errors include `{code,path,actual,expected,revision,suggestedFix,retryable}`.

   Default context contains shot summaries, active assertions and changed properties only. Paginate at 50 results. Return large curves, sheets and reports through resource URIs. Checkpoint every accepted gate.

   Source: [MCP tools specification](https://modelcontextprotocol.io/specification/2025-11-25/server/tools).

9. **Coordinate agents through explicit ownership and revision checks.**

   Assign director, animator, sound designer and independent critic roles. Maintain a shared immutable brief and versioned shot contracts.

   - Lease `{entityId,propertyPath,startUs,endUs}` for 30s, renew every 10s.
   - Expand write ranges to adjacent interpolated segments and dependent expressions.
   - Accept disjoint edits immediately. Reject conflicting writes with `REV_CONFLICT` and a minimal current-state diff.
   - Give human edits priority. Rebase interrupted agent plans.
   - Store per-author inverse operations with preconditions. Undo preserves unrelated subsequent changes.
   - Serialize global retiming, hierarchy changes and final delivery. Critics receive read-only access.

   Source: [Automerge conflict semantics](https://automerge.org/docs/reference/documents/conflicts/).

10. **Verify the encoded master, including audio, colour and banding.**

   - Broadcast EBU R128 file target `−23±0.5 LUFS`, true peak ≤−1dBTP. Configurable web default −14±1 LUFS, ≤−1dBTP.
   - Measure decoded audio with `ebur128=peak=true`. Require A/V end mismatch ≤one frame.
   - Require matching primaries, transfer, matrix and range metadata. For limited-range 8-bit SDR, nominal Y′ 16–235, Cb/Cr 16–240. Flag excursions separately.
   - Compare protected solid brand patches using CIEDE2000, median ΔE00 ≤2, maximum ≤5.
   - Run Netflix CAMBI on decoded gradients. Provisional warning p95 >5 or increase >2 versus master. Universal perceptual thresholds unverified.
   - Check frame count, monotonic timestamps, expected cadence, alpha, missing assets and unintended duplicates.

   Sources: [EBU R128](https://tech.ebu.ch/publications/r128/), [FFmpeg filters](https://ffmpeg.org/ffmpeg-filters.html), [Netflix CAMBI](https://github.com/Netflix/vmaf/blob/master/resource/doc/cambi.md).

11. **Make enterprise delivery reproducible and auditable.**

   - Version brand policies with permitted font hashes, colour tokens, logo clear-space rules, minimum sizes, prohibited effects and required disclaimers. Fail closed on mandatory violations.
   - Bind templates to JSON Schema with typed slots, locale, maximum lengths, fallback assets and overflow policies. Test every data row.
   - Attach frame-accurate review comments and approvals to revision hashes. Require role-based sign-off where configured.
   - Append audit records `{actor,model,tool,time,inputsHash,beforeHash,afterHash,reason,approval}`.
   - Sign C2PA manifests containing ingredients, editing actions and applicable AI provenance. Preserve the internal audit trail separately.
   - Support offline operation with packaged fonts, assets, local inference and disabled network access.
   - Provide headless CI commands `validate`, `render`, `verify`, `sign`. Pin Chromium, renderer, fonts, encoders, seeds and colour profiles. Compare frame hashes on identical rendering environments.
   - Audit bundled binary licences independently of the studio's MIT licence, especially FFmpeg build options.

   Sources: [C2PA specifications](https://spec.c2pa.org/), [JSON Schema](https://json-schema.org/specification), [FFmpeg licensing](https://ffmpeg.org/legal.html).