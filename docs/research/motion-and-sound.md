<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-24 for this project. Its own caveats about unverified points still apply. -->

# Jatraa research — Motion design and sound

**Recommendation:** Build on Jatraa’s existing scene evaluator, property registry, compositor and audio mixer. The greatest professional improvements will come from better control over animation, reusable graphics, non-destructive audio routing and predictable delivery. A second animation engine or a separate audio implementation for export would undermine those improvements.

Scope is 2D motion design and audio post-production. I inspected the requested repository files and relevant window code. No files were changed.

## 1. What professionals rely on

This ranking estimates frequency across commercial editing, explainers, advertising and broadcast graphics. I found no credible cross-application usage telemetry establishing exact frequencies.

| Rank | Frequency | Capability and professional benchmark |
|---|---|---|
| 1 | Almost every project | Clip gain, volume automation, fades, crossfades, dialogue balancing, meters. [Fairlight](https://www.blackmagicdesign.com/products/davinciresolve/fairlight) |
| 2 | Almost every graphics project | Value and speed graphs, editable tangents, coordinated timing across layers. [After Effects](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/speed-between-keyframes/speed.html) |
| 3 | Very frequent | Parenting, null controllers, independent stacking order, anchors. [After Effects](https://helpx.adobe.com/after-effects/desktop/work-with-layers/layer-properties/layer-properties.html) |
| 4 | Very frequent | Reusable lower thirds, titles, generators, exposed controls and responsive layouts. [Fusion](https://www.blackmagicdesign.com/products/davinciresolve/fusion), [Essential Graphics](https://helpx.adobe.com/after-effects/desktop/motion-graphics/work-with-motion-graphics-templates/creating-motion-graphics-templates.html), [Rive](https://rive.mintlify.dev/docs/editor/layouts/sizing-and-positioning) |
| 5 | Very frequent | EQ, compression, limiting, buses, automation and loudness delivery. [Fairlight](https://www.blackmagicdesign.com/products/davinciresolve/fairlight) |
| 6 | Frequent | Animated masks, shape operations, repeaters and per-character text animation. [Adobe masks](https://helpx.adobe.com/after-effects/desktop/work-with-transparency-and-compositing/work-with-alpha-channels-and-masks/alpha-channels-masks-mattes.html), [shapes](https://helpx.adobe.com/after-effects/desktop/drawing-painting-and-paths/shapes-and-shape-attributes/shape-attributes-paint-operations-path.html), [text](https://helpx.adobe.com/after-effects/desktop/animating-text/text-animation/animating-text.html) |
| 7 | Frequent on dialogue projects | Recording, de-essing, noise removal, voice isolation and reverb. [Fairlight guide](https://documents.blackmagicdesign.com/UserManuals/DaVinci-Resolve-18-Fairlight-Audio-Post.pdf#page=340) |
| 8 | Frequent on music-led edits | Beat markers, bars, downbeats and synchronized cuts. [Beat This!](https://github.com/CPJKU/beat_this) |
| 9 | Project-dependent | Data-driven graphics and procedural duplication. [Cavalry](https://cavalry.studio/docs/nodes/utilities/spreadsheet/), [Adobe](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/data-driven-animation/data-driven-animations.html) |
| 10 | Specialist | IK, puppet deformation, particles and Lottie interchange. [Rive IK](https://rive.mintlify.dev/docs/editor/constraints/ik-constraint), [Adobe Puppet](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/animate-with-puppet-tools/animating-puppet-tools.html), [Fusion](https://www.blackmagicdesign.com/products/davinciresolve/fusion), [Lottie](https://lottie.github.io/lottie-spec/latest/) |

## 2. Gap analysis

Paths below are relative to `src/film/` unless indicated.

| Capability | Jatraa today | Missing |
|---|---|---|
| Animation curves | Arrival-key easing, Béziers, expressions, editable numerical graph in `ease.ts`, `../app/ui/film/curves.tsx` | Speed graph, multiple curves, linked tangents, roving keys |
| Collective timing | `edit.ts` has stagger, land, shift, retime and recursive stretching | Selected-key transformations across layers, timing pivots, protected regions |
| Hierarchy | Nested groups, pins, anchors, matrices and pose preservation in `scene.ts`, `edit.ts` | Independent transform parents, nulls, constraints, IK |
| Shapes | SVG paths, morphing, trim, dash, wobble, animated copies in `format.ts`, `scene.ts` | Ordered boolean and offset operations, path distribution |
| Typography | Glyph/word/line units, range feathering, expressions, variable font properties in `format.ts`, `scene.ts` | Text on paths, richer selectors, shaped-cluster animation |
| Layout/templates | Auto-sized groups, pins, named values, branded locks | Responsive sizing, reusable instances, published controls, data binding |
| Masks | Single alpha/luma matte, inverted variants, group clipping in `draw/projector.ts` | Multiple local masks, animated feather, expansion and combination modes |
| Deformation | Shader warp, wave, animated paths | Pinned mesh, deterministic particle system, Lottie importer |
| Audio editing | Keyed gain/pan, sinusoidal fades, roles, ducking and seeded effects in `sound/mix.ts`, `make.ts` | Independent clip trim gain, paired crossfades, track automation |
| Mixing | Stereo 48 kHz float, basic synthesized room effect | Tracks, buses, sends, inserts, sidechains, recording |
| Mastering | K-weighting, gated integrated LUFS, sample peak, lookahead limiter in `sound/loudness.ts` | Standards-tested true peak, LRA, delivery presets and parity |
| Music analysis | Spectral flux, onsets, tempo, dynamic-programming beat tracking in `sound/listen.ts` | Downbeats, bars, tempo changes, editable cue maps |
| Preview/export | Cached complete WAV in `host/rig.ts`, `host/sound-files.ts`, Web Audio playback in `../app/ui/film/player.ts` | Block rendering, incremental invalidation, shared mastering |

**Important existing discrepancy:** `Rig.mixed()` limits preview to 0.97. `export.ts:93–101` calls `Rig.mix()` independently and defaults to −14 LUFS mastering. They can sound different today. Also, `Scene.filmTime()` explicitly assumes unbent parent time, which makes nested audio retiming a design risk.

## 3. Concrete design

### 3.1 Animation and rigging

Introduce format version 2 with a lossless v1 reader. Retain milliseconds, layer-relative keys, centre origin, y-down coordinates and arrival-key easing.

Proposed additions, using `A<T>` for existing `Animated<T>`:

```ts
Key: {
  t, v, ease?,
  inSlope?: number, outSlope?: number,
  tangent?: 'auto'|'linked'|'free'|'flat'
}

Layer: {
  parentId?: string,
  bind?: number[],       // six affine coefficients
  motionPath?: {
    knots: {t:number, p:Vec2, in:Vec2,
            out:Vec2, rove?:boolean}[]
  },
  constraints?: {
    id:string, type:'follow'|'aim'|'distance'|'ik',
    target:string, weight:A<number>,
    offset?:Vec2, chain?:string[], bend?:1|-1
  }[]
}
```

Add `null` as a transform-only layer. Keep `layers[]` responsible for containment, clipping, lifetime and drawing order. Initially restrict independent parenting to siblings in the same composition.

Compile dependencies once per revision. Reject cycles involving transforms, constraints, expressions or layout. Report the offending ID chain.

For local matrix `L`, transform parent `P` and bind matrix `B`:

```text
W = P × B × L
B = inverse(Pnew) × Wold × inverse(L)
```

Apply the second equation at the requested reparent time. Reject singular matrices. Preserve animation elsewhere through an optional bake operation.

For numerical curves, support cubic Hermite interpolation with slopes in property units/ms. Display velocity as `1000 × dv/dt`. Preserve existing Bézier evaluation for legacy keys.

For roving spatial knots between fixed endpoints, calculate cumulative arc lengths `sᵢ` by adaptive cubic subdivision:

```text
tᵢ = t₀ + (tₙ − t₀) × sᵢ / sₙ
```

Evaluate distance along the path using a cached arc-length lookup table. Endpoints cannot rove. Handle zero-length spans explicitly.

Use analytic two-bone IK initially. For lengths `a,b` and clamped target distance `d`, elbow angle is `bend × acos(clamp((d²−a²−b²)/(2ab),−1,1))`. Solve the shoulder using `atan2`, then blend angles by shortest rotation.

**Window:** Overlay selected properties in `curves.tsx`, toggle value/speed, box-select keys, drag a common time pivot, edit motion tangents on canvas and connect parents using a pick whip.

### 3.2 Vector graphics, text and masks

```ts
Layer.ops?: {
  id:string, type:'union'|'subtract'|'intersect'|
    'xor'|'offset'|'repeat'|'trim',
  inputs?:string[], amount?:A<number>,
  join?:'round'|'miter'|'bevel', copies?:Copies
}[]

Layer.masks?: {
  id:string, path:A<string>,
  mode:'add'|'subtract'|'intersect'|'difference',
  invert?:boolean, opacity:A<number>,
  feather:A<number>, expand:A<number>
}[]

Text.pathText?: {
  source:string, offset:A<number>, reverse:boolean,
  orient:boolean, align:'start'|'center'|'end'
}
```

Evaluate vector operators left-to-right in local space. Flatten cubics adaptively to approximately 0.25 output pixels, quantize coordinates and use [Clipper2](https://github.com/AngusJohnson/Clipper2) compiled to WASM for clipping and offsets. Preserve original curves in JSON.

Apply local masks before effects and retain the existing external matte after effects. For accumulated coverage `a` and incoming `b`, use:

| Mode | Coverage |
|---|---|
| Add | `a+b−ab` |
| Subtract | `a(1−b)` |
| Intersect | `ab` |
| Difference | `a+b−2ab` |

Initialize subtract/intersect with full coverage and other modes with zero. Expand geometry before feathering. Multiply all premultiplied RGBA channels by coverage. Reuse cropped compositor surfaces and invalidate `projector.ts`’s `same()` cache when mask dependencies change.

Extend `Unit` with `selector:{shape,amount,mode,seed}` supporting ramp, triangle, smooth and random selection. For text on paths, place each shaped cluster at its cumulative advance midpoint and rotate to the path tangent. Test ligatures, Bengali, Devanagari and RTL scripts before claiming international typography support.

### 3.3 Responsive compositions and reusable graphics

```ts
Film.templates?: {
  id:string, version:number, width:number,
  height:number, layers:Layer[],
  controls:{id:string,label:string,spec:Spec,
            targets:string[]}[],
  intro:number, outro:number
}[]

Layer: {
  templateId?:string, overrides?:Record<string,Animated>,
  layout?:{width:'fixed'|'hug'|'fill',
           height:'fixed'|'hug'|'fill',
           padding:number[], gap:number,
           direction:'row'|'column'|'free',
           minWidth?:number, maxWidth?:number},
  bindings?:{target:string,data:string,
             row:number|string,column:string}[]
}
```

Add `Film.formats[]:{id,width,height,safe:[number,number,number,number]}` and `Film.datasets[]:{id,media,hash,columns}`. Import CSV/JSON as immutable local snapshots. Validate types and missing rows. Never execute data as code.

Measure intrinsic content bottom-up and allocate available space top-down. Reject circular hug/fill dependencies. Preserve template intro/outro durations and stretch only the middle.

Expose templates as draggable titles and generators with a controls inspector, dataset preview and simultaneous 16:9, 9:16 and 1:1 previews. Use native JSON templates. Proprietary MOGRT file compatibility remains unverified.

### 3.4 Particles, mesh and interchange

- **Particles:** `emit:{seed,rate,life,velocity,spread,gravity,drag,sprite,maxAlive}`. Compute births from integrated emission rate. Hash `(seed,birthIndex,channel)` for randomness. Evaluate ballistic motion analytically, `p=p₀+vt+½gt²`, and instance sprites through WebGL2. For interacting particles, use fixed simulation steps and cached checkpoints.
- **Puppet:** `mesh:{vertices,uv,triangles,pins:[{id,vertex,x,y,strength}]}`. Start with weighted pin displacement, then introduce an as-rigid-as-possible solver following [Sorkine and Alexa](https://igl.ethz.ch/projects/ARAP/). Cache topology and sparse factorization.
- **Lottie:** Translate a documented subset into native layers, paths, masks, transforms and keys. Convert frames using `1000/frameRate`. Return structured unsupported-feature warnings and reject executable expressions. The [specification](https://lottie.github.io/lottie-spec/latest/) is still incomplete.

### 3.5 Audio architecture

```ts
Film.audio: {
  rate:48000,
  tracks:Strip[], buses:Strip[],
  master:Strip,
  delivery:{targetLUFS:number|null,
            ceilingDBTP:number, profile:string},
  crossfades:{a:string,b:string,at:number,
              length:number,curve:'power'|'linear'}[]
}

Strip: {
  id:string, output?:string,
  gain:A<number>, pan:A<number>,
  mute:boolean, solo:boolean,
  inserts:AudioEffect[],
  sends:{bus:string,gain:A<number>,pre:boolean}[]
}

SoundLayer: {
  trackId:string, clipGain:number,
  gain:A<number>, inserts:AudioEffect[]
}
```

Keep existing `gain` as clip automation. Add a separate static `clipGain` in dB. Define one `AUDIO_EFFECTS` registry alongside `EFFECTS`, including parameter ranges, units, latency and tail duration.

Processing order:

```text
decode → trim/retime → clipGain → inserts → gain/fades
→ track inserts → fader/pan → buses → master → delivery
```

Reject routing and sidechain cycles. Compensate parallel paths for processing latency. Keep sample intervals half-open and calculate boundaries with `round(ms×48)`.

**Shared DSP:** Replace complete-film mixing with a pure `processBlock(plan,state,start,count)` implementation. Use identical compiled DSP for Node export and preview workers. Feed an [AudioWorklet](https://www.w3.org/TR/webaudio/) through a bounded ring buffer. Keep allocation, file reads and inference outside the audio callback.

Use fixed internal blocks, stable summation order, cached source chunks, seek checkpoints and deterministic parameter ramps. Cache delivery gain by complete mix revision. Preview must audition the same delivery profile as export.

| Processor | Implementation |
|---|---|
| Gain | `10^(dB/20)` |
| Equal-power crossfade | `cos(πu/2)`, `sin(πu/2)` for normalized overlap `u` |
| Parametric EQ | Cascaded normalized biquads from the [RBJ cookbook](https://www.w3.org/TR/audio-eq-cookbook/). Expose frequency, Q, gain and filter type |
| Compressor | Reduction `max(0,L−T)×(1−1/R)` dB. Smooth using `exp(−1/(rate×τ))` with separate attack/release |
| De-esser | Band-filtered detector controlling attenuation of the sibilant band |
| Limiter | Oversampled peak detector, lookahead, stereo-linked gain and final true-peak verification |
| Reverb | Predelay, damped feedback-delay network, wet/dry mix and bus sends |
| Noise reduction | Noise-profile spectral attenuation with temporal smoothing |
| Voice cleanup | Optional offline DeepFilterNet processing, stored as reversible derived media |

Implement integrated, momentary and short-term loudness, loudness range and true peak against [ITU BS.1770-5](https://www.itu.int/rec/R-REC-BS.1770-5-202311-I/en) and [EBU R128](https://tech.ebu.ch/publications/r128). Default broadcast preset to −23 LUFS and −1 dBTP. Offer [Spotify’s −14 LUFS guidance](https://support.spotify.com/ua-en/artists/article/loudness-normalization/) as a named preset, alongside custom and unmastered modes.

Measure, apply gain, limit, remeasure and report deviations. Check decoded lossy deliverables separately.

Recording uses [microphone capture](https://www.w3.org/TR/mediacapture-streams/), explicit device permission, armed tracks, countdown, punch-in, latency calibration and recoverable PCM takes.

Extend `Heard` with `downbeats`, `bars`, `tempoMap`, `confidence` and `manualOverrides`. Keep existing lightweight analysis. Offer optional Beat This! analysis and draggable beat/bar markers with musical snapping.

### 3.6 MCP and window parity

Retain the existing tool count. Extend verbs and queries through `agent.ts`, `edit.ts` and `person.ts`.

| MCP operation | Window equivalent |
|---|---|
| `edit {parent, keepPose, at}` | Parent picker |
| `edit {transformKeys, ids, pivot, scale, offset}` | Multi-curve selection |
| `edit {publish, controls}` | Template editor |
| `edit {route, inserts, sends}` | Mixer channel strip |
| `media {record, device, track}` | Arm, record, stop |
| `measure {what:"sound", detail:"bars"}` | Beat ruler |
| `check {profile:"ebu-r128"}` | Delivery meter |

Preserve atomic edits, undo, locks and generated reference documentation. Recording must respect device permission and display an unmistakable live indicator.

## 4. Decisions expensive to reverse

1. Separate transform, containment, rendering and audio-routing relationships.
2. Give masks, operators, inserts, controls and constraints stable IDs.
3. Specify time mapping, geometry spaces, effect order and alpha semantics before publishing templates.
4. Define audio determinism at the pre-encoding PCM boundary. Encoders and playback hardware are separate concerns.
5. Version templates, DSP algorithms, random generators and analysis models.
6. Keep model inference optional and offline. Store original media and reproducible processing metadata.
7. Retain one authoritative property schema and one execution path per subsystem.

## 5. Build order and acceptance tests

| Slice | Deliverable | Acceptance test |
|---|---|---|
| 1 | Format migration, dependency graph, shared audio mastering | Existing films retain appearance. Preview and export PCM agree for identical profiles |
| 2 | Multi-curve editor, parenting, nulls | Reparent preserves pose. Roving motion maintains speed. Cycles rejected atomically |
| 3 | Masks, vector operations, path typography | Golden frames for overlapping masks, holes, offsets and multilingual text |
| 4 | Responsive templates and datasets | One lower third survives long names and all three aspect ratios without manual repositioning |
| 5 | Block mixer, buses, EQ, dynamics, crossfades | Impulse and frequency-response tests. Seek output matches continuous playback |
| 6 | Loudness, recording, beat ruler | Pass [EBU test set](https://tech.ebu.ch/loudness/). Verify recording alignment and editable downbeats |
| 7 | Cleanup and optional inference | Bypass restores original samples. Missing models leave projects usable |
| 8 | IK, puppet, particles, Lottie | Random-frame rendering matches sequential playback. Unsupported imports produce precise warnings |

Every slice should include equivalent MCP and window workflows, undo/redo and serialization tests. Performance targets should include bounded memory on hour-long projects and underrun-free playback on documented reference hardware.

## 6. Sources and licence decisions

Primary feature references are linked throughout the report.

| Candidate | Verified licence and decision |
|---|---|
| [Clipper2](https://github.com/AngusJohnson/Clipper2/blob/main/LICENSE) | Boost Software License 1.0. Permissive. Suitable for a WASM build |
| [Beat This!](https://github.com/CPJKU/beat_this#license) | MIT explicitly covers code and published weights. Exclude training datasets and optional madmom processing |
| [DeepFilterNet](https://github.com/Rikorose/DeepFilterNet#license) | Repository explicitly covers code and model weights under MIT or Apache-2.0. Select MIT |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime/blob/main/LICENSE) | MIT. Candidate inference runtime |
| [madmom](https://github.com/CPJKU/madmom/blob/main/LICENSE) | Non-commercial model restrictions. Exclude |
| [FFmpeg](https://www.ffmpeg.org/legal.html) | LGPL/GPL depending on configuration. Keep as a separate optional executable under the requested policy |

**Unverified:** Transitive dependency licences and exact downloadable binary inventories still require a pinned-release audit. DeepFilterNet’s suitability for separating speech from competing speakers or loud background music requires evaluation. I would ship it as speech enhancement until that capability is demonstrated. Performance and acceptance tests above are proposed engineering criteria, not measured results.