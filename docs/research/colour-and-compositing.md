<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-24 for this project. Its own caveats about unverified points still apply. -->

# Jatraa research — Colour and compositing

*24 December 2026 · 2D motion design and professional editing*

**Recommendation:** Preserve the layer timeline, introduce a small directed graph for grading and reusable compositing operations, and add a persistent analysis system for operations that depend on neighbouring frames. Fix source colour precision before expanding the grading controls.

The latest release I could substantiate was [DaVinci Resolve 21.2.2, 14 December](https://www.newsshooter.com/2026/12/14/blackmagic-design-davinci-resolve-21-2-2/). The latest detailed official manuals I located were [Resolve 21.1](https://documents.blackmagicdesign.com/UserManuals/DaVinciResolveReferenceManual.pdf) and [Fusion 21.1](https://documents.blackmagicdesign.com/UserManuals/FusionManual.pdf). I could not verify a newer patch or every intervening behavioural change.

## 1. What professionals rely on

Estimated frequency across general editing, finishing and motion design. I found no representative usage telemetry. A dedicated compositor would rank tracking and keying considerably higher.

| Rank | Capability | Typical use |
|---|---|---|
| 1 | Colour management, exposure, white balance, contrast, saturation | Nearly every shot |
| 2 | Waveform, RGB parade, vectorscope, reference comparison | Checking exposure, casts and shot consistency |
| 3 | Serial corrections, curves, stills, copying grades | Matching and developing looks |
| 4 | Layer compositing, transforms, masks, blend modes | Titles, graphics, transitions, overlays |
| 5 | Qualifiers, feathered windows, tracking | Faces, skies, product colours, local lighting |
| 6 | Shared corrections, group grades, parallel mixing | Sequences, repeated setups, revisions |
| 7 | Stabilisation, noise reduction, lens correction | Repairing acquisition problems |
| 8 | Chroma keying, despill, matte refinement | Green-screen and screen replacement |
| 9 | Rotoscoping, object isolation, planar tracking | Selective effects and complex composites |
| 10 | Optical-flow retiming, elaborate branching composites | Slow motion and specialist effects |

Workflow evidence comes from Blackmagic’s [Color page](https://www.blackmagicdesign.com/products/davinciresolve/color), [Fusion page](https://www.blackmagicdesign.com/products/davinciresolve/fusion), [training curriculum](https://www.blackmagicdesign.com/products/davinciresolve/training) and the manuals above.

## 2. Gap analysis

Paths below are relative to `src/film/`.

| Capability | Jatraa today | Missing |
|---|---|---|
| Colour management | `host/colour.ts:45–145` bakes OCIO camera and display transforms into cubes | Scene-referred inputs, pinned configuration, independent monitoring and delivery |
| Source precision | `host/clips.ts:100–108` tone-maps HDR and requests 8-bit formats. `host/colour.ts:73–78` develops EXR to uint8 PNG | Original high-bit-depth pixels throughout |
| Primaries | `format.ts:297–316`, `draw/shaders.ts:272–289` provide exposure, balance, tonal wheels, saturation | Explicit LGGO, log wheels, CDL, negative-value preservation |
| Curves | Linear brightness curve, 16 shader points, eight hue bands | Channel curves, continuous secondary curves, editable interpolation |
| Grade ordering | `edit.ts:129–176`, `draw/projector.ts:237–260` support ordered named effects and adjustment layers | Branching, shared corrections, grades by group, versioned stills |
| Masks | `format.ts:150–151,201`, `scene.ts:539–551` support animated paths and layer mattes | Per-correction windows, feather, qualifiers, tracked spline controls |
| Scopes | `agent.ts:342`, `host/camera-page.ts` expose colours, measurements and comparisons | Interactive GPU scopes and exact numerical distributions |
| Compositing | `format.ts:124` has 12 blends. `draw/projector.ts` isolates layers and handles mattes | Keyers, matte arithmetic, multiple image inputs, additional blends |
| Tracking | `agent.ts:372–375` measures authored layer movement | Source-pixel analysis, point/plane tracking, stabilisation, AI masks |
| Restoration and timing | `format.ts:222–225,290` has video skip and artistic lens distortion | Calibrated correction, denoise, time mapping, motion interpolation |
| Delivery | `export.ts:18–30`, `draw/shaders.ts:353` support limited-range BT.709 video including 10-bit | Float masters, configurable output transforms, HDR metadata |
| Human/agent parity | `agent.ts:508`, `host/colour.ts` expose recorded space, matching, view and cube saving | Equivalent creation and inspection controls in the window |

The **largest immediate defect** is irreversible conversion before grading. Half-float compositing and 10-bit encoding cannot recover discarded source information.

## 3. Concrete design

### 3.1 Film representation

Introduce format 2 with a lossless format-1 compatibility renderer. Illustrative TypeScript follows. Persist ordinary JSON.

```ts
interface Colour {
  config: string
  configHash: string
  working: 'ACEScg' | 'linear-rec709'
  display: string
  view: string
  output: string
  referenceNits: number
}

interface GradeNode {
  id: string
  type: string
  inputs: Record<string, string>
  params: Record<string, Animated>
  mask?: string
  shared?: string
  mix?: Animated<number>
  off?: boolean
}

interface Graph {
  nodes: GradeNode[]
  output: string
}

interface Analysis {
  id: string
  kind: 'point' | 'plane' | 'flow' | 'mask' | 'stabilise'
  media: string
  from: number
  to: number
  algorithm: string
  version: string
  params: Record<string, unknown>
  hash: string
  file: string
}
```

Add these fields:

- `Film.colour`, `Film.graphs`, `Film.analyses`, `Film.sharedGrades`, `Film.stills`, `Film.gradeGroups`, `Film.timelineGrade`.
- `Media.inputSpace`, `range`, `matrix`, `transfer`, `primaries`, `alphaMode`, `sourceHash`, `ptsFile`.
- `Layer.grade`, `gradeGroup`, `composite`, `sourceTime`, `interpolation`, `stabilise`, `lensProfile`.
- `gradeGroups[id]={pre,post}` referencing graphs.
- `stills[id]={file,at,layer,graph,colourHash}` with a frozen graph snapshot.
- `sourceTime` is animated source milliseconds, defaulting to `skip+t`.

Extend `format.ts` with `NODES`, using the existing `Spec` machinery plus typed image, mask and transform sockets. Generate validation, inspector controls and agent reference from it.

**Invariants**

- Stable IDs, explicitly typed ports, one reachable output, no cycles or dangling references.
- Keys remain layer-relative milliseconds. Analysis records use source presentation timestamps, including variable-frame-rate media.
- Source coordinates use full-resolution square pixels, centred with positive Y downward. Record any pixel-aspect conversion.
- Validate edits atomically in `edit.ts`. Extend rename, split, duplicate, deletion and undo to graph references.
- Shared definitions are immutable revisions. Editing a shared grade explicitly updates its consumers. Unlink creates a private copy.

### 3.2 Colour pipeline

```text
Original pixels → range/matrix decode → input transform
→ scene-linear working RGB → source restoration
→ group pre → clip grade → group post
→ layer effects and compositing → timeline grade
→ display OR delivery transform → quantisation
```

Use ACEScg for new managed films. Convert generated sRGB graphics and existing colour controls into working space explicitly. Retain legacy linear Rec.709 behaviour for existing films.

Use external FFmpeg to decode high-depth RGB or float planes and OIIO for float stills. Upload directly into float textures, bypassing browser image colour conversion. Keep original media authoritative.

Pin the OCIO configuration and transform hashes. Bake log-shaped LUTs with explicit domains and tetrahedral interpolation. Compare against OCIO CPU results before accepting a bake. Preserve unsupported transforms through an external conversion cache.

Use [ACEScct](https://docs.acescentral.com/encodings/acescct/) for log grading. Keep scene-linear compositing. Separate display calibration from exported pixels.

Unpremultiply before nonlinear colour operations, zero RGB when alpha is zero, then premultiply again. Preserve negative and above-one values until the selected output transform.

### 3.3 Primaries and curves

Resolve's precise proprietary wheel mathematics were **not verified**. Publish Jatraa's own versioned equations.

For RGB lift `L`, gamma `G>0`, gain `K`, offset `O`, propose:

```text
u = x*(K-L)+L
y = sign(u)*abs(u)^(1/G)+O
```

Defaults are `0,1,1,0`. Provide master and channel controls.

For log wheels evaluate ACEScct luminance `q`. Define shadow and highlight weights using adjustable smoothstep boundaries, with midtone weight `1-shadow-highlight`. Require nonoverlapping transitions. Add weighted RGB offsets in log space.

Implement exact ASC CDL `Fwd` from the [CLF specification](https://docs.acescentral.com/clf/specification/):

```text
p = clamp(x*slope+offset,0,1)^power
Y = dot(p,[0.2126,0.7152,0.0722])
out = clamp(Y+saturation*(p-Y),0,1)
```

`FwdNoClamp` omits both clamps and leaves negative bases unpowered. Store `style` and grading space.

**Curves:** Store sorted `[x,y]` knots with unique abscissas. Generate 4096-entry float textures using monotone cubic Hermite interpolation. Use periodic interpolation for hue.

Provide master, R, G, B and five secondary curves:

| Curve | Output |
|---|---|
| Hue vs hue | Angular displacement |
| Hue vs saturation | Saturation multiplier |
| Hue vs luminance | Exposure adjustment in stops |
| Luminance vs saturation | Saturation multiplier |
| Saturation vs saturation | Saturation multiplier |

Use a declared grading space and suppress hue adjustments near zero chroma. Sample every secondary curve from the node's original input to avoid order-dependent selection.

### 3.4 Qualifiers, windows and mixing

```ts
qualifier = {
  space: 'HSL',
  h: [centre, width, softness],
  s: [low, high, softLow, softHigh],
  l: [low, high, softLow, softHigh],
  invert: false
}
window = {
  shape: 'ellipse' | 'rect' | 'polygon' | 'bezier',
  points, transform, featherIn, featherOut,
  track, invert, combine
}
```

Multiply soft interval memberships. Hue distance is `min(abs(h-c),1-abs(h-c))` for normalized hue. Exclude undefined hue at low saturation when hue selection is active.

For signed distance `d`, negative inside, coverage is `1-smoothstep(-featherIn,featherOut,d)`. Rasterize complex splines into mask textures. Support union, intersection, subtraction and inversion.

**Graph semantics**

- Serial nodes consume the preceding result.
- Parallel branches receive the same input `x`. Combine as `x+Σ wi*(Fi(x)-x)` with mask-weighted strengths and optional normalization.
- Layer mixer composites ordered branch results using their masks and blend modes.
- Shared nodes reference common parameters. Group grades surround individual clip grades. Timeline grade follows compositing.

These are explicit Jatraa semantics. Resolve mixer equivalence remains unverified.

For blends implement the [W3C compositing equations](https://www.w3.org/TR/compositing-1/). Add exclusion, dodge, burn, hue and saturation. Declare working versus display-referred blend space.

**Does Jatraa need a node graph?** Yes, internally and as an optional advanced editor. Nested layers remain excellent for ordering, timing and motion. Branch reuse, clean plates, multiple mattes and independent grading paths require additional connections. Compile both interfaces into the same render plan.

### 3.5 GPU scopes

Implement `draw/scopes.ts` beside the projector.

Draw one `GL_POINTS` vertex per sampled pixel using `gl_VertexID` and `texelFetch`. Map points into a density framebuffer with additive blending.

| Scope | Coordinates |
|---|---|
| Waveform | Source X, encoded Y′ |
| RGB parade | `(channel+x)/3`, channel value |
| Vectorscope | `0.5+(B′-Y′)/1.8556`, `0.5+(R′-Y′)/1.5748` |
| Histogram | Quantized channel or luminance, channel row |

The vectorscope coefficients follow [ITU-R BT.709](https://www.itu.int/dms_pubrec/itu-r/rec/bt/r-rec-bt.709-6-201506-i%21%21pdf-e.pdf).

Display `log(1+density*gain)`. Offer 10-bit code values, IRE, legal-range guides, selected-layer isolation and pre/post-view taps.

Use float32 accumulation when [EXT_float_blend](https://developer.mozilla.org/en-US/docs/Web/API/EXT_float_blend) is available. Otherwise use sampled half-float visualization and a separate exact CPU histogram. Avoid half-float accumulation for quantitative counts. Read back small bins asynchronously.

### 3.6 Keying and matte refinement

Implement independent shaders informed by [Smith and Blinn’s Blue Screen Matting](https://alvyray.com/Papers/CG/blusig96.pdf), [Adobe’s keying documentation](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/work-with-keying-effects/keying-effects.html) and [Blender’s spill controls](https://docs.blender.org/manual/en/latest/compositing/types/keying/color_spill.html).

Proposed initial equations:

```text
chroma = distance(CbCr(pixel), CbCr(key))
luma = dot(rgb, luminanceWeights)
difference = length(rgb-cleanPlate)
alpha = smoothstep(low,high,selectedMetric)
spill = max(0,G-mix(R,B,balance))
G = G-strength*spill
```

Allow inverted luma, blue-screen permutation, sampled key regions, holdout and garbage masks. Difference keying requires a registered clean plate.

Refine alpha with separable min/max erosion and dilation, black/white remapping, feather and a [guided filter](https://people.csail.mit.edu/kaiming/publications/eccv10guidedfilter.pdf). For guidance `I`, matte `p`, compute local `a=cov(I,p)/(var(I)+ε)`, `b=mean(p)-a*mean(I)`, then `q=mean(a)*I+mean(b)`.

Show matte, edge and despill views separately.

### 3.7 Motion analysis and restoration

| Operation | Persistent analysis | WebGL2 per frame |
|---|---|---|
| Point tracker | Pyramidal Lucas–Kanade, forward/backward error | Apply position or similarity transform |
| Planar tracker | Feature correspondences, RANSAC homography | Corner pin using inverse homography |
| Rotoscoping | Optional tracked spline vertices and confidence | Interpolate Bézier handles, rasterize feather |
| Stabilisation | Estimate camera path `P`, smooth to `S` | Warp by `S·inverse(P)`, crop |
| AI isolation | Prompted SAM 2 propagation | Decode mask, refine and combine |
| Retiming | Bidirectional Farnebäck flow, occlusion confidence | Warp neighbouring frames and blend |
| Denoise | Optional motion correspondence | Spatial bilateral or motion-compensated temporal average |
| Lens | Calibration or imported coefficients | Inverse sampling with radial/tangential distortion |

Algorithms are documented in [OpenCV tracking](https://docs.opencv.org/4.13.0/dc/d6b/group__video__track.html) and [camera calibration](https://docs.opencv.org/4.x/d9/d0c/group__calib3d.html).

For fractional time `t`, warp frame A approximately by `-tF_AB` and B by `-(1-t)F_BA`. Reject inconsistent vectors where `|F_AB(x)+F_BA(x+F_AB(x))|` exceeds tolerance. Fall back to the nearest frame at cuts. Offer manual correction keys for tracking failures.

SAM 2 produces segmentation masks. Treat hair, transparency and motion blur as refinement problems requiring separate controls.

Store immutable results under `analysis/<hash>/` including timestamp index, algorithm version, parameters and source hashes. Use compressed mask tiles and quantized flow fields. Invalidate only when upstream inputs change. Missing required analysis blocks final export with a repair command.

Keep audio independent initially. `sound/mix.ts` currently places separate sound layers. Require explicit audio-retiming behaviour before introducing linked speed changes.

### 3.8 Agent and window parity

Extend existing MCP tools without increasing their number. Proposed requests:

```json
{"edit":[{"node":"add","graph":"shotGrade","id":"skin","type":"primary","inputs":{"image":"balance"},"params":{"gain":[1.04,1,0.98]}}]}
{"color":{"still":"grab","layer":"shot","at":3200}}
{"media":{"analyse":"plane","layer":"shot","region":[[0,0],[120,0],[120,80],[0,80]]}}
{"measure":{"scope":"waveform","at":3200,"tap":"output","exact":true}}
{"look":{"layer":"shot","node":"skin","show":"matte","at":3200}}
```

Add graph connect, insert, bypass, share, detach, snapshot, apply, analysis status and cancellation operations. Return confidence, clipping percentages and percentile values alongside pictures.

Expose identical operations through `person.ts`. Window layout should include clip strip, viewer, scopes, still gallery with wipe, grade strip, optional graph, wheels, curve picker, qualifier eyedropper, draggable windows and tracking controls. Every completed gesture produces one undoable edit.

### 3.9 Performance

Compile graphs topologically in `scene.ts`. In `draw/projector.ts`, fuse adjacent pointwise operations, reuse surfaces after their last consumer and cache static subgraphs. Include colour configuration, mask dependencies and source time in cache keys.

One UHD RGBA16F surface occupies approximately 63 MiB. Budget surfaces explicitly. Use half-resolution interactive playback, full-resolution paused inspection, reduced-frequency scopes and background analysis workers. Benchmark 1080p/30 playback before promising UHD real time.

## 4. Decisions expensive to reverse

1. Scene-linear working space, alpha convention and transform ownership.
2. Source timestamps and coordinate systems shared by tracking, masks and retiming.
3. Stable graph IDs and typed ports independent of visual layout.
4. Immutable, portable analysis assets with reproducible versioning.
5. Versioned numerical equations and legacy rendering.
6. One editing API and one compositor for both users.

## 5. Build slices and acceptance tests

| Slice | Deliverable | Acceptance |
|---|---|---|
| 1 | High-depth decode, managed colour, float EXR | Preserve negative and above-white ramps. Compare OCIO reference patches. Legacy films unchanged |
| 2 | GPU scopes and window colour controls | Known bars land in expected bins. Exact histogram totals equal pixel count |
| 3 | Primaries, CDL, curves | CDL matches reference vectors within `1e-5` in float32. Neutral controls preserve input. Hue seam continuous |
| 4 | Graphs, stills, groups | Reject cycles atomically. Shared revisions propagate. Undo restores prior pixels |
| 5 | Windows, keying, blends | Synthetic transparent edges composite correctly over black and white. Matte inversion and feather deterministic |
| 6 | Point, plane, roto, stabilisation | Synthetic transforms recover under one-pixel median error. Occlusions flag low confidence |
| 7 | Flow, denoise, lens | No cross-cut interpolation. Static noise decreases. Calibration grid straightens |
| 8 | Optional AI masks | Positive/negative prompts propagate. Corrections survive reopening. Existing cached masks export without model installation |

Run each slice through MCP, window and hidden-camera export tests.

## 6. Sources and licensing

The linked specifications and manuals above are behavioural references. Implement the algorithms independently.

| Component | Verified upstream licence | Recommendation |
|---|---|---|
| [OpenColorIO](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/main/LICENSE), [ACES config](https://github.com/AcademySoftwareFoundation/OpenColorIO-Config-ACES) | BSD-3-Clause | Pin and retain notices |
| [OpenImageIO](https://github.com/AcademySoftwareFoundation/OpenImageIO) | Apache-2.0 on current upstream | Keep external |
| [OpenCV 4.x](https://github.com/opencv/opencv/blob/4.x/LICENSE) | Apache-2.0 | Minimal external analysis worker |
| [SAM 2 code](https://github.com/facebookresearch/sam2/blob/main/LICENSE) and [official checkpoints](https://github.com/facebookresearch/sam2/blob/main/README.md#license) | Apache-2.0 for both | Optional local inference |
| [PyTorch](https://github.com/pytorch/pytorch/blob/main/LICENSE) | BSD-style core licence | Audit packaged dependencies separately |
| [ImageMagick](https://imagemagick.org/script/license.php/) | Permissive ImageMagick licence | Keep external |
| [FFmpeg](https://ffmpeg.org/legal.html) | LGPL or GPL depending on build | Separate optional executable, exclude nonfree builds |

I could not verify the exact installed binaries’ complete dependency licences, hardware-runtime terms or downloaded checkpoint hashes. Require a release-level dependency manifest before redistribution. No non-commercial weights are recommended.

**Bottom line:** Source precision, scopes, reproducible grading and tracked masks will deliver the greatest professional improvement. The graph and analysis foundations make more advanced compositing possible without replacing Jatraa’s existing timeline or multiplying MCP tools.

No repository files were changed or transmitted externally.