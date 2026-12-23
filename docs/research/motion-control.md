<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-23 for this project. Its own caveats about unverified points still apply. -->

**Ranking criterion:** expressive control gained per unit of implementation complexity. Sources establish the mechanisms. JSON schemas, numerical defaults, algorithms and verification thresholds below are proposed implementations, not verified reproductions of proprietary internals.

**Shared conventions:** integer microseconds in JSON, seconds in equations, radians, pixels, linear-light premultiplied RGBA. Every animatable field accepts a constant or curve reference. `sat(x)=min(1,max(0,x))`, `S(x)=3sat(x)²−2sat(x)³`, `mix(a,b,w)=a+(b−a)w`. Every generated animation retains editable source parameters and supports baking into ordinary keyframes.

## 1. Unified value graph and velocity graph

`{"t":400000,"v":120,"in":[0.33,80],"out":[0.4,200],"linked":false}`

Handles store influence fraction and signed velocity (units/s). For duration D, construct cubic Bézier controls `(0,v₀),(aD,v₀+am₀D),((1−b)D,v₁−bm₁D),(D,v₁)`. Solve `Bx(u)=t−t₀` by bisection, then evaluate `By(u)`. Velocity is `By′/Bx′`. Default influence ⅓, velocity zero. Support hold, linear and cubic segments.

**Agent:** `setVelocityHandles`, `fitCurve`. **Verify:** report extrema, acceleration discontinuities and overshoot percentage.

[After Effects speed graphs](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/speed-between-keyframes/speed.html) · [W3C easing](https://www.w3.org/TR/css-easing-1/)

## 2. Independent spatial paths, timing and roving keys

`{"path":[{"p":[0,0],"out":[80,-40],"rove":false}],"distance":"curve1","orient":true}`

Store relative incoming/outgoing cubic handles. Compute `L(u)=∫₀ᵘ|B′(s)|ds` using adaptive quadrature, tolerance 0.01 px. Invert cumulative length by binary search. Evaluate at `distance(t)·Ltotal`. Roving keys between fixed anchors receive times proportional to cumulative distance under linear timing, or inverse monotonic easing otherwise. Orientation uses `atan2(B′y,B′x)`.

**Agent:** `reshapePath`, `distributeByDistance`. **Verify:** overlay equal-time dots, report speed variation and tangent jumps.

[AE roving](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/speed-between-keyframes/speed.html) · [Path API](https://ae-expressions.docsforadobe.dev/objects/path-property/)

## 3. Additive animation layers and reusable clips

`{"clip":"bounce","start":500000,"rate":1,"weight":0.7,"mode":"add","reference":0,"mask":["y"]}`

Sample clip at `(t−start)·rate`. Additive output `x+w(c−reference)`; override `mix(x,c,w)`; multiplicative `x·mix(1,c/reference,w)` for nonzero references. Evaluate bottom-up. Default weight 1. Use quaternion composition for 3D rotation deltas.

**Agent:** `overlayClip`, `isolateContribution`. **Verify:** return each layer’s numerical contribution and muted comparison frames.

[Blender NLA blending](https://docs.blender.org/api/main/bpy_types_enum_items/nla_mode_blend_items.html)

## 4. Deterministic springs and follow-through

`{"target":"hand.x","frequency":3,"dampingRatio":0.65,"delay":40000,"initialVelocity":0}`

Solve `x″+2ζωx′+ω²(x−g)=0`, `ω=2πf`. Sample delayed target g on a fixed 240 Hz grid using piecewise-linear interpolation. For state `[x,v,g,g′]`, propagate with `exp(AΔt)` using rows `[0,1,0,0],[-ω²,-2ζω,ω²,0],[0,0,0,1],[0,0,0,0]`. Reset target slope per interval. Cache states every 0.5 s.

**Agent:** `attachSpring`, `fitSettlingTime`. **Verify:** measure peak lag, overshoot and time inside 2% error.

[Remotion spring](https://www.remotion.dev/docs/spring) · [Houdini Spring CHOP](https://www.sidefx.com/docs/houdini/nodes/chop/spring.html)

## 5. Stagger and overlap as editable data

`{"targets":"cards","order":"center","step":45000,"duration":320000,"seed":42}`

Assign rank by index, reverse, seeded permutation, or distance from group center. Normalize minimum rank to zero. Local progress `sat((t−start−rank·step)/duration)`. Negative steps permit reversed overlap. Preserve equal ranks for symmetrical entrances.

**Agent:** `setStagger`, `fitGroupDuration`. **Verify:** onset/peak/completion table and contact sheet at successive onsets.

[Motion Canvas flow](https://motioncanvas.io/docs/flow/) · [Cavalry Duplicator](https://cavalry.studio/docs/nodes/shapes/duplicator/)

## 6. Property drivers and expressions

`{"op":"add","args":[12,{"op":"mul","args":[0.4,{"ref":"head.rotation","delay":30000}]}]}`

Typed expression tree supporting arithmetic, remap, clamp, vectors, trigonometry, coordinate conversion and time sampling. Remap uses `mix(c,d,sat((x−a)/(b−a)))`. Topologically sort dependencies. Reject cycles and nonfinite outputs.

**Agent:** `bindProperty`, `traceValue`. **Verify:** expose dependency graph, intermediate values and source timestamps.

[Blender drivers](https://docs.blender.org/manual/en/4.4/animation/drivers/drivers_panel.html)

## 7. Parenting, pivots and transform constraints

`{"parent":"torso","anchor":[20,80],"constraints":[{"type":"aim","target":"cursor","weight":0.8}]}`

Local matrix `T(position)R(rotation)S(scale)T(−anchor)`. World matrix `Wparent·Mlocal`. Preserve world pose on reparenting with `WnewParent⁻¹Wold`. Aim uses target direction in parent space and shortest-angle weighted interpolation.

**Agent:** `reparentPreservingPose`, `constrain`. **Verify:** compare world-space landmarks before/after, tolerance 0.1 px.

[Adobe transforms](https://helpx.adobe.com/mena_en/after-effects/desktop/work-with-layers/layer-properties/layer-properties.html) · [Rive constraints](https://rive.app/marketplace/730-1437-transform-constraints-demo/)

## 8. Per-glyph text animators and range selectors

`{"unit":"grapheme","start":0,"end":0.6,"offset":0,"feather":0.1,"delta":{"y":24,"opacity":-1}}`

For N units, `x=(i+0.5)/N−offset`. Weight `S((x−start)/f)·S((end−x)/f)`; zero feather uses a half-open interval. Apply `base+w·delta`. Support words, lines, shaped glyph clusters, seeded ordering and stacked selectors.

**Agent:** `animateRange`, `inspectGlyphs`. **Verify:** export glyph boxes, weights, baseline positions and overlap counts.

[After Effects text animation](https://helpx.adobe.com/after-effects/desktop/animating-text/text-animation/animating-text.html)

## 9. Arbitrary time remapping

`{"source":"scene2","sourceTime":"curve7","outside":"hold","loop":"pingpong"}`

Curve values represent source microseconds. Playback rate equals its derivative. Constant segments freeze, negative slopes reverse. For duration D, ping-pong maps to `D−|mod(t,2D)−D|`. Pass mapped time through nested scenes and paused code timelines.

**Agent:** `retimeInterval`, `pinSourceFrame`. **Verify:** source/output timestamp table, dropped-frame and reversal markers.

[AE time remapping](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/time-stretching-and-time-remapping/time-stretching-time-remapping.html) · [HyperFrames GSAP](https://github.com/heygen-com/hyperframes/blob/main/docs/guides/gsap-animation.mdx)

## 10. Spatial falloffs and procedural behaviours

`{"field":"radial","center":[640,360],"radius":300,"strength":1,"channel":"scale"}`

Radial weight `w=1−S(distance/radius)`. Evaluate distance from pre-effect object centers. Support signed line distance, nearest-path distance and sampled grayscale fields. Multiply behaviour amplitude by weight. Combine fields using product, maximum or saturated sum.

**Agent:** `applyField`, `animateField`. **Verify:** render weight heatmap and per-object response curves.

[Cavalry Falloff](https://cavalry.studio/docs/nodes/utilities/falloff/)

## 11. Seek-stable procedural noise and curve modifiers

`{"seed":42,"frequency":1.5,"amplitude":6,"octaves":3,"gain":0.5}`

For `q=tf`, interpolate seeded random lattice values `h(⌊q⌋)` and `h(⌊q⌋+1)` in `[−1,1]` using `6r⁵−15r⁴+10r³`, `r=fract(q)`. Use indexed PCG32 streams. Sum octaves with frequency doubling and amplitude multiplied by gain, normalize by total weights.

**Agent:** `addNoise`, `limitAmplitude`. **Verify:** random-seek equality, RMS displacement and peak velocity.

[Blender F-curve modifiers](https://docs.blender.org/manual/fi/latest/editors/graph_editor/fcurves/modifiers.html)

## 12. Trim paths and animated strokes

`{"start":0,"end":0.75,"offset":0.1,"mode":"sequential"}`

Convert normalized endpoints plus offset into arc distances using mechanism 2. Split wrapped intervals at the path seam. Extract exact cubic subsegments with de Casteljau subdivision. Sequential mode concatenates lengths; simultaneous mode trims each independently.

**Agent:** `revealPath`, `syncStrokeTip`. **Verify:** measured visible length and tip-to-target distance.

[AE shape operations](https://helpx.adobe.com/after-effects/desktop/drawing-painting-and-paths/shapes-and-shape-attributes/shape-attributes-paint-operations-path.html)

## 13. Parametric repeaters and instance overrides

`{"source":"dot","count":24,"step":{"rotation":0.261799,"x":12},"offset":0,"overrides":{}}`

For integer instance i, apply repeated transform `Mstepⁱ` around group pivot. Interpolate opacity by `i/max(1,N−1)`. Permit per-instance time offsets, fields and sparse overrides keyed by persistent instance IDs.

**Agent:** `repeat`, `overrideInstance`. **Verify:** centroid, spacing histogram, bounding boxes and collision pairs.

[Cavalry Duplicator](https://cavalry.studio/docs/nodes/shapes/duplicator/)

## 14. Track mattes and animated reveals

`{"source":"shape3","channel":"luma","invert":false,"feather":2}`

Matte weight is alpha or `α(0.2126R+0.7152G+0.0722B)` from straight linear RGB. Gaussian-blur weight with σ equal to feather pixels. Optionally invert, then multiply destination premultiplied RGBA by weight.

**Agent:** `setMatte`, `measureReveal`. **Verify:** alpha-only frames and percentage of original alpha remaining.

[Adobe track mattes](https://helpx.adobe.com/sa_en/after-effects/desktop/work-with-transparency-and-compositing/work-with-track-mattes-and-traveling-mattes/track-mattes-and-traveling-mattes.html)

## 15. Parameter-driven faces and corrective poses

`{"parameters":{"yaw":[-1,0,1],"smile":[0,1]},"keyforms":"grid","correctives":[]}`

Store mesh positions, opacity and drawing selection at parameter knots. Within each grid cell, bilinearly interpolate four corner poses. Add corrective displacement `Δp·wYaw·wSmile`. Default neutral parameters zero.

**Agent:** `setFacePose`, `editCorrective`. **Verify:** 5×5 pose atlas, eyelid closure, landmark symmetry and triangle inversion counts.

[Live2D keyforms](https://docs.live2d.com/en/cubism-editor-manual/edit-parameters/) · [Moho Smart Bones](https://moho.lostmarble.com/pages/features)

## 16. Bones, weighted meshes and two-bone IK

`{"bones":["upper","lower"],"lengths":[80,70],"pole":1,"weights":"vertexWeights"}`

Skin vertex `p′=ΣwᵢWᵢBᵢ⁻¹p`, normalized weights, maximum four influences. Clamp target distance d to reachable range. Elbow angle `±acos((d²−a²−b²)/(2ab))`. Shoulder angle `atan2(y,x)−atan2(b sinθ,a+b cosθ)`.

**Agent:** `pinEffector`, `paintWeights`. **Verify:** endpoint error below 0.5 px and zero flipped triangles.

[Rive features](https://rive.app/features) · [Toon Boom deformation](https://docs.toonboom.com/help/harmony-25/premium/getting-started/deformation.html)

## 17. Drawing exposures and animation on twos

`{"fps":[24,1],"exposures":[{"drawing":"A","frames":2},{"drawing":"B","frames":2}]}`

Frame index `⌊tµs·fpsNumerator/(10⁶·fpsDenominator)⌋`. Binary-search cumulative exposure ends. Reuse drawing IDs. Keep camera and transform animation continuous independently.

**Agent:** `setExposure`, `insertBreakdown`. **Verify:** numbered contact sheets, identical-drawing runs and onion-skin differences.

[Toon Boom exposures](https://docs.toonboom.com/help/harmony-27/premium/timing/about-creating-exposure.html) · [Grease Pencil](https://docs.blender.org/manual/en/4.2/grease_pencil/animation/introduction.html)

## 18. Signal processing and motion envelopes

`{"input":"audio.rms","attack":0.015,"release":0.12,"delay":0,"gain":1}`

At fixed 240 Hz, compute `yₙ=xₙ+(yₙ₋₁−xₙ)e^(−Δt/τ)`, choosing attack when input exceeds previous output, release otherwise. Cache checkpoints. Support differentiation, integration and threshold crossing.

**Agent:** `deriveEnvelope`, `bindBeats`. **Verify:** aligned waveform/property plots and peak timing errors.

[Houdini Lag CHOP](https://www.sidefx.com/docs/houdini/nodes/chop/lag.html)

## 19. Explicit shutter angle and phase

`{"angle":180,"phase":-90,"samples":16}`

For frame duration F, sample `t+F·(phase+angle·(i+0.5)/N)/360`. Average premultiplied linear RGBA. Default centered half-frame exposure. Increase samples to 64 when estimated displacement exceeds 16 px.

**Agent:** `setShutter`, `estimateSmear`. **Verify:** sharp/blurred crops and measured trail length against `speed·F·angle/360`.

[Adobe motion blur](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/assorted-animation-tools/assorted-animation-tools.html)

## 20. Seekable state machines and transition blends

`{"initial":"idle","edges":[{"from":"idle","to":"wave","trigger":"hello","blend":120000}],"events":[]}`

Replay timestamped inputs from cached state snapshots. Resolve simultaneous transitions by explicit priority, then stable ID. Blend outgoing and incoming clips with `S(elapsed/blend)`. Store state entry times and active transitions. Default snapshot interval one second.

**Agent:** `scheduleTrigger`, `inspectTransition`. **Verify:** state trace, transition-boundary pose differences and random-seek reproducibility.

[Rive state machines](https://rive.app/docs/editor/state-machine/state-machine) · [Theatre.js sequences](https://www.theatrejs.com/docs/latest/manual/sequences)