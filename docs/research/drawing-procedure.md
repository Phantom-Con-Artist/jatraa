<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-25 for this project. Its own caveats about unverified points still apply. -->

# Drawing by construction, inspection and repair

**[I] Build a drawing system in which the agent makes decisions about objects, proportions, light and emphasis. Give the computer responsibility for placing individual marks.** Give the agent instruments that report exactly where its decisions produced a bad picture.

[I] The most promising route to a detailed portrait is an invented three-dimensional head underneath a two-dimensional painting. For architecture, it is a measured construction drawing underneath a collection of reusable, weathered building parts.

[I] Both should produce editable drawings. The construction underneath remains available throughout production.

[D] I consulted live papers, repositories, asset headers, model cards and production documentation. I did no local execution or inspection. [I] All proposed timings, acceptance thresholds, stroke counts and inventions below are untested engineering estimates.

---

## 1. What drawing agents actually accomplish

| Evidence | Result | Consequence for the studio |
|---|---|---|
| [D] [SVGenius, 2025](https://arxiv.org/html/2506.03139v1) | 2,377 queries, 22 models, 24 application domains. GPT-4o perceptual question answering fell from 82.72% on easy SVGs to 42.22% on hard ones. | [I] Never ask the agent to comprehend the entire final SVG. Supply a hierarchy and isolated views. |
| [D] [Lang-SVG, 2026](https://arxiv.org/abs/2611.15941) | Constructs object-part trees using segmentation, semantic labels, simplification and tree-based merging. | [I] Make the tree the permanent editable representation. |
| [D] [IntroSVG, 2026, Table 3](https://arxiv.org/html/2603.09312v1) | Adding iterative rendering and criticism to its trained generator improved FID from 29.76 to 26.18 and CLIP alignment from 0.2480 to 0.2529. | [I] Inspect rendered output; retain earlier versions. This result concerns a specially trained model. |
| [D] [BlenderAlchemy, ECCV 2024, Table 1](https://arxiv.org/html/2404.17672v1) | Material-editing CLIP score went from 25.7 without vision to 27.8 when only the evaluator had vision, then 28.2 with vision throughout. | [I] A visual evaluator deserves its own budget. |
| [D] [Visual Sketchpad, 2024](https://arxiv.org/html/2406.09403v1) | Tool-assisted drawing and inspection yielded reported average improvements of 8.6% on vision tasks and 12.7% on mathematics. | [I] Give agents temporary geometric drawings, crops and measurement tools. |
| [D] [SPaRC, 2026](https://arxiv.org/abs/2608.21170) | Visual scaffolding improved spatial planning accuracy by up to 34 percentage points on a grid-based benchmark. | [I] Try labelled grids. The result does not establish an equivalent improvement in painting. |
| [D] [Procedural Scene Programs, 2025](https://arxiv.org/abs/2510.16147) | Participants preferred its imperative scene programs with automatic repair over two declarative alternatives in 82% and 94% of comparisons. | [I] Execute constructive instructions first. Solve residual conflicts afterwards. |
| [D] [Evaluating Self-Correcting Vision Agents, 2026](https://arxiv.org/abs/2601.11637) | Reported 62% task success, only 25–33% correction success, and diminishing returns after three retries. | [I] Replace open-ended self-criticism with measurable, bounded repairs. |

[I] These experiments do **not** establish that a language model can paint a convincing close-up or produce a production-ready puppet. Some are recent preprints. I found no comparable benchmark measuring full-resolution artistic finish, editability and animation together.

### What I would stop doing

- [I] **Writing hundreds of absolute Bézier coordinates.** A misplaced skull changes the correct position of every facial feature. Independent numbers cannot express that dependency.
- [I] **Drawing details before establishing light.** A thousand accurately placed hairs cannot repair a head whose cheek and forehead face incompatible directions.
- [I] **Tracing every colour boundary.** This produces islands following highlights, shadows and compression artefacts. Those islands have no anatomical meaning.
- [I] **Asking “does this look good?”** The answer supplies neither a location nor an operation. Require observations that can be disproved.
- [I] **Maximising one image similarity score.** A blurred face, a duplicated ornament or an immovable reference photograph can score well while failing the actual assignment.

---

## 2. Borrow the order of work from artists

[D] The [Bargue sight-size demonstration](https://www.nma.art/videolessons/intermediate-bargue-plate-project-blocking-in-the-contours-and-shadows/) spends 1 h 20 min 45 s demonstrating contour and shadow block-in, comparing positive and negative shapes. The course lasts eight weeks.

[D] [Loomis construction as taught by Proko](https://www.proko.com/course-lesson/how-to-draw-the-head-front-view/) establishes a cranial mass, side planes and facial divisions. [Reilly abstraction](https://www.proko.com/course-lesson/the-abstraction-reilly-method-for-caricature-drawing/) connects features through construction lines and rhythms. [Light and shadow](https://www.proko.com/course-lesson/elements-of-light-and-shadow) and [edge control](https://www.proko.com/course-lesson/intro-to-edges) receive separate instruction.

[D] [Disney Animation Layout](https://disneyanimation.com/process/layout/) establishes lens, framing, staging and camera movement before animation, then returns for final adjustments. [Weta's matte painters](https://www.foundry.com/insights/film-tv/nuke-ocula-avatar) describe projecting painted layers onto geometry for parallax. [Toon Boom](https://docs.toonboom.com/help/harmony-20/essentials/cut-out-animation/about-transform-tool.html) documents pivot-based manipulation of cut-out components.

[I] Translate those practices into these gates. Times are proposed human-directed production budgets for a single elaborate illustration once the tools exist. I could not verify industry-wide timings.

| Pass [I] | Minutes | Gate before proceeding |
|---|---:|---|
| 12 thumbnails at 160×90 | 15 | Subject recognisable, focal region unobstructed |
| Perspective or anatomical construction | 30 | Projected landmarks and principal directions agree |
| Straight-line block-in | 25 | Silhouette and negative spaces agree with guide |
| Four values | 20 | Light and shadow remain legible at 96×54 |
| Planes and cast shadows | 45 | One coherent light direction |
| Local colour and edge control | 40 | Sharpest transitions concentrated near attention |
| Ornament, strands, pores, wear | 75 | Density varies with form and scale |
| Transparent colour glazes | 15 | Value grouping survives colour adjustment |
| Finish and movement tests | 35 | No exposed holes, sliding marks or broken pivots |

[I] Total 300 minutes. Automate every geometric gate. Reserve artistic judgement for composition, character, lighting appeal and where to simplify.

---

## 3. A small construction language

[I] Give every part a local coordinate frame, units, named handles, geometry, material and attachment. Coordinates are allowed inside reusable constructors. The film description refers primarily to relationships.

### Vocabulary [I]

| Expression | Meaning |
|---|---|
| `between(A,B,t)` | Fraction along a segment, including extrapolation |
| `offset(P,axis,d)` | Distance in a named frame |
| `mirror(P,line)` | Reflect about a construction axis |
| `third(A,B,i)` | Division at `i/3` |
| `parallel(edge,axis)` | Equal direction modulo 180° |
| `tangent(curve,surface,t)` | Shared point and local direction |
| `follow(surface,u,v,h)` | Surface location plus normal offset |
| `span(A,B,n,inset)` | Repeat with equal physical spacing |
| `project(camera,P)` | Perspective projection |
| `inside`, `clear`, `cover` | Containment, minimum gap, required overlap |
| `prefer(x,target,sigma)` | Soft prior with tolerance |

[I] Head example, in the unturned head frame. Facial thirds are initial preferences, freely adjustable for an invented adult.

```json
{
  "frame": "head.front",
  "let": {
    "brow": ["third", "hairline", "chin", 1],
    "noseBase": ["third", "hairline", "chin", 2],
    "eyeLine": ["between", "brow", "noseBase", 0.22],
    "eyeL": ["offset", "eyeLine", "right", -0.19],
    "eyeR": ["mirror", "eyeL", "midline"],
    "mouth": ["between", "noseBase", "chin", 0.34]
  },
  "units": "faceWidth",
  "prefer": [["eyeWidth", 0.19, 0.018]]
}
```

[I] Facade example, in metres before projection.

```json
{
  "frame": "house07.front",
  "size": [7.2, 9.6],
  "let": {
    "bays": ["span", "left", "right", 3, 1.2],
    "floors": ["span", "ground", "eaves", 3, 1.6]
  },
  "instances": {
    "window": {
      "at": ["product", "bays", "floors"],
      "size": [1.18, 2.05],
      "except": [[1, 0]]
    }
  },
  "require": [["clear", "window", "corner", 0.35]]
}
```

[I] Resolve the dependency graph in topological order. Eliminate exact relations by substitution. For the remaining 10–80 independent parameters use damped Gauss–Newton, finite differences, 12 iterations, increasing damping on rejected steps. Normalise residuals by permitted error. Return conflicting constraints if required tolerances remain unmet.

[I] Useful primitives and a small dependency-free fallback solver follow. The solver uses coordinate descent, appropriate for a first implementation with few independent variables.

```ts
type P = [number, number];

function between(a: P, b: P, t: number): P {
  return [a[0] + (b[0] - a[0]) * t,
          a[1] + (b[1] - a[1]) * t];
}

function mirror(p: P, a: P, b: P): P {
  const x = b[0] - a[0], y = b[1] - a[1];
  const d = x*x + y*y;
  if (d < 1e-12) throw Error("Undefined mirror axis");
  const t = ((p[0]-a[0])*x + (p[1]-a[1])*y)/d;
  const q = between(a, b, t);
  return [2*q[0]-p[0], 2*q[1]-p[1]];
}

function solve(
  initial: number[],
  steps: number[],
  residuals: (x: number[]) => number[]
) {
  const x = initial.slice(), h = steps.slice();
  const loss = () => residuals(x).reduce((s,r) => s+r*r, 0);
  let best = loss();

  for (let pass = 0; pass < 32; pass++) {
    let improved = false;
    for (let i = 0; i < x.length; i++) {
      const base = x[i];
      let choice = base;
      for (const sign of [-1, 1]) {
        x[i] = base + sign*h[i];
        const e = loss();
        if (Number.isFinite(e) && e < best) {
          best = e;
          choice = x[i];
          improved = true;
        }
      }
      x[i] = choice;
    }
    if (!improved) {
      for (let i = 0; i < h.length; i++) h[i] *= 0.5;
    }
  }
  return { x, loss: best, residuals: residuals(x) };
}
```

[I] Example residuals are `(eyeGap-eyeWidth)/3` in pixels, or `max(0,0.35-cornerGap)/0.01` in metres. Reject invalid geometry independently of preference scores. Mirror anatomy before perspective projection.

---

## 4. Give the agent a measuring bench

[I] Render five auxiliary images alongside beauty, using the same camera and geometry. They contain part IDs, linear depth, normals, diffuse illumination and coverage without foreground occluders.

[I] The following initial thresholds assume 1920×1080 output. Rescale pixel thresholds for larger renders.

| Instrument [I] | Measurement and fault |
|---|---|
| Silhouette | Intersection-over-union against construction mask ≥0.96. Distance transform locates deviations exceeding 5 px. |
| Negative spaces | Compare enclosed gaps between jaw/neck, railings or neighbouring roofs. Flag missing connected components. |
| Squint | Blur luminance with σ=12 px, resize to 96×54, quantise into four values. Flag lost focal separation below 0.10 display luminance. |
| Histogram | Measure each named region separately. Flag more than 2% unintended clipped pixels. |
| Hardness | Sample across an edge normal. Measure 10–90% transition width. Try 1–3 px on focused boundaries, 5–20 px on turning planes. |
| Landmarks | Project guide anchors. Flag displacement above 2% of interocular distance. |
| Perspective | Compare silhouette line segments with projected building axes. Flag median angular error over 0.5°. |
| Symmetry | Reflect in local 3D coordinates. Separate intentional asymmetries from unexplained differences above 3% of face width. |
| Tangencies | Find unrelated contours within 2 px for ≥12 px with direction difference below 8°. Require overlap or separation. |
| Detail | In 64×64 tiles measure high-frequency energy. Aim for 2–4× stronger energy in designated focus than distant background. |
| Repetition | Rectify repeated windows to 64×96. Flag adjacent weathering patches with correlation above 0.95. Exclude deliberate structural repetition. |
| Reference | Register using anchors, compare overlays, absolute difference and structural similarity at three scales. |
| Motion | Reproject persistent surface samples between frames. Flag deviations over 1 px from expected motion. |

[D] [Wang et al.'s SSIM](https://www.cns.nyu.edu/~lcv/ssim/) measures structural similarity to a reference. [I] Implement the formula independently. Compute on aligned luminance patches, with an 11×11 Gaussian window, σ=1.5, range 0–1. Use low scores to locate differences, without requiring a stylised rendering to match photographic texture.

[I] This shader gives the agent a simple detail-density image. Supply linear RGB renders blurred at two different radii.

```glsl
#version 300 es
precision highp float;
uniform sampler2D fine;   // sigma 0.8 px
uniform sampler2D coarse; // sigma 3.2 px
in vec2 uv;
out vec4 fragColor;

float perceptualY(vec3 c) {
    float y = max(0.0, dot(c, vec3(.2126,.7152,.0722)));
    return pow(y, 1.0/2.2);
}

void main() {
    float a = perceptualY(texture(fine,uv).rgb);
    float b = perceptualY(texture(coarse,uv).rgb);
    float e = abs(a-b);
    fragColor = vec4(e, e*e, a, 1.0);
}
```

[I] Average red and green over tiles. Mask silhouettes separately so that one long dark outline cannot masquerade as intricate surface detail.

### What the agent receives

[I] Every reported fault becomes a small actionable record.

```json
{
  "part": "portrait.eye.L.upperLid",
  "frame": 24,
  "box": [703, 382, 867, 459],
  "metric": "landmarkErrorPx",
  "measured": 12.4,
  "allowed": 4.2,
  "direction": [1.1, -12.35],
  "editable": ["lid.arcHeight", "lid.outerAnchor"],
  "locked": ["head.pose", "eye.centre"]
}
```

[I] Return the six worst independent faults, an overview, a 1:1 crop for each, and a contact sheet of the previous and current versions. Add 32 px minor rulers, 128 px major rulers and coordinates in the margin. Keep a clean view beside the annotated one.

[I] The judge sees anonymous A/B images presented in both orders. Ask “Which eyelid intersects the iris incorrectly?”, “Count the visible lintels”, “Which cheek contains the darkest plane?” Permit abstention. Accept a judgement only if order reversal agrees or a measurement confirms it.

[I] A separate judge agent cannot edit. Its output contains a region, observation and predicted measurement. This precise protocol remains unverified.

---

## 5. Licences and optional local vision

### The dependable starting assets

[D] The actual [MakeHuman `makehuman/data/3dobjs/base.obj`](https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/3dobjs/base.obj) header explicitly releases the `hm08` mesh under **CC0**, September 2020. The file contains `g body` and quad faces. The [project licence](https://raw.githubusercontent.com/makehumancommunity/makehuman/master/LICENSE.md) separately identifies its application source as AGPL and discusses CC0 assets.

[I] Import the OBJ directly, select `body`, triangulate consistently and recompute smooth normals. Check and remove auxiliary geometry. Write the importer independently. Do not bundle MakeHuman application code.

[D] [Three.js source licence](https://raw.githubusercontent.com/mrdoob/three.js/dev/LICENSE) is MIT.

[I] The base mesh is a directly licensed authored asset. I could not independently establish the complete historical provenance of every anatomical reference used during its construction. No additional scan collection, pretrained model or texture pack is required in my proposed route.

### Candidate measuring models

[I] These would be useful instruments if their provenance passes review. **I would ship none of the following weights under the stated strict data rule.** They are listed because their respective capabilities are difficult to reproduce on arbitrary reference photographs.

| Model | Code, weights and data checked separately |
|---|---|
| CLIP ViT-B/32 | [D] [Code MIT](https://raw.githubusercontent.com/openai/CLIP/main/LICENSE). [`pytorch_model.bin`, 605 MB](https://huggingface.co/openai/clip-vit-base-patch32/tree/main). [Training card](https://raw.githubusercontent.com/openai/CLIP/main/model-card.md) identifies web crawling and existing datasets including YFCC100M. [I] Weight-specific grant and underlying image permissions insufficiently verified. Useful for broad semantic comparisons. |
| DINO ViT-S/16 | [D] [Repository, Apache-2.0, 21M parameters and ONNX download](https://github.com/facebookresearch/dino). Training uses [ImageNet](https://image-net.org/request). [I] Approximately 84 MB FP32. I could not clear the individual training images or independently verify a separate weight grant. Useful for patch correspondence. |
| MediaPipe Face Landmarker | [D] [Code Apache-2.0](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE), [model card and 478 landmarks](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker), [`face_landmarker.task`, 3.76 MB](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker/tree/main). Card reports Apache-2.0 for the bundle. [I] Training image rights unverified. Useful for pose and landmarks. |
| Depth Anything V2 Small | [D] [Code and Small-model licence](https://github.com/DepthAnything/Depth-Anything-V2), [`depth_anything_v2_vits.pth`, 99.2 MB, Apache-2.0](https://huggingface.co/depth-anything/Depth-Anything-V2-Small/tree/main). [Paper](https://arxiv.org/abs/2406.09414) describes synthetic data, a larger teacher and pseudo-labelled real images. [I] Could not clear the complete data and teacher chain. Useful for ordinal depth. |

[I] For internally constructed scenes, the renderer already knows depth, landmarks, corresponding surface points and identities. Use those exact measurements. For an authorised photograph, begin with manually specified or agent-selected anchors, edge intersections and projective registration.

---

## 6. How to spend 100 renders

[I] At the supplied 50 ms per render the following consumes **5,000 ms of rendering**, excluding readback, compilation, analysis and model calls.

| Renders [I] | Work |
|---:|---|
| 24 | Vary composition, pose or street camera |
| 16 | Four lighting variants for each of four survivors |
| 24 | Mutate six construction or colour parameters around four survivors |
| 12 | Six paired local repairs |
| 8 | Competing edge and detail distributions |
| 8 | Extreme animation poses |
| 8 | Final resolution, diagnostic and repeatability checks |

[I] Reject hard violations first. Rank survivors using 30% silhouette/landmarks, 25% value structure, 15% perspective/light coherence, 15% detail placement and 15% blind judgement. Renormalise for unavailable measures.

[I] Keep the top two plus two visibly different valid candidates. Mutate one family at a time by ±5–15%. Discard a branch after three unsuccessful repair attempts or less than 1% gain over eight variants. Preserve immutable seeds for every object.

[I] A single 1080p RGBA16F target occupies approximately 15.8 MiB. Reuse targets, keep diagnostic reductions on the GPU, and read back small summaries. Budget 256 MiB for working render targets initially. The 50 ms target needs measurement on actual hardware.

---

## 7. Three inventions

### A. Portrait made from a moving Bargue plate

[I] The invention combines a continuously projected anatomical drawing, Reilly-like curves attached to the surface, and a painting made of separate value and edge layers.

[I] **Budget** — 65–100 named parts, 350–700 filled shapes, 4,000–12,000 generated strokes, 12–18 authoring and judging calls, 100 candidate renders.

1. **[I] Invent the sitter.** Input the CC0 mesh and six invented proportions. Use smooth local deformation fields to vary jaw width ±8%, cheek prominence ±6%, chin length ±6%, nose projection ±8%, brow height ±4% and cranial width ±5%. Output a neutral head. Reject flipped triangles or collapsed eyelids. Reduce deformation.
2. **[I] Establish construction.** Input the head. Set 12° yaw, −3° pitch, 70 mm equivalent lens and approximately 970 px head height. Project 36 named anchors. Output the Loomis divisions and silhouette. If eye spacing or jaw contour appears implausible, change the underlying construction.
3. **[I] Make a Bargue plate.** Render normals, depth and directional illumination. Place the key 40° camera-left and 35° above. Start with linear diffuse levels 0.07, 0.18, 0.38 and 0.67. Extract connected shadow masses. Merge islands below 80 px² except eyes and lips. Check the 96×54 view. Move the light if the nose and cheek merge confusingly.
4. **[I] Draw rhythms.** Connect brow–temple–cheek–jaw and nose–mouth–chin with 12 surface splines. Store each control point as triangle ID and barycentric weights. Generate cheek hatching and colour transitions along the splines. Reject crossings over anatomical region boundaries. Shorten or redirect offending curves.
5. **[I] Build eyes and mouth independently.** Input socket anchors. Construct complete eyeballs, irises, pupils, lids, tear lines, lip borders, mouth interior and teeth band. Use the lid opening as a stencil. Check blink at 0%, 50%, 100%. Correct lid geometry if iris leaks.
6. **[I] Paint hair by locks.** Generate 30–50 scalp-attached ribbons, each containing 40–120 tapered fibres and 2–5 broad highlights. Vary width along the ribbon. Check silhouette at thumbnail scale. Change locks before editing fibres.
7. **[I] Finish skin.** Input diffuse planes and attention mask. Add translucent warm cheek and cooler jaw glazes at 3–12% opacity. Generate 1–3 px marks in surface coordinates. Preserve smooth regions. If texture dominates a squinted view, halve its contrast.
8. **[I] Prove mobility.** Render yaw ±8° from the chosen pose, one blink, a smile and a moving key. Check attachments, hidden fills and identity landmarks. Repair the corresponding surface or parent attachment.

[I] **Why it might work.** Anatomy, shading and stroke flow share one deformable surface. The artistically important decisions remain independently adjustable.

[I] **Likely failure.** The base mesh may have insufficient eyelid, nostril or lip structure. Quantised lighting may resemble plastic.

[I] **Cheapest disproof.** Make a 512×512 eye–nose–cheek crop with four values and 150 strokes. If independent viewers cannot read the planes and eyelid depth at three light angles, abandon this shading implementation before building hair.

### B. Street built from measured facades and a shared history of wear

[I] Generate each building as a construction drawing. Generate ageing from simulated events shared across the building, so marks have plausible causes.

[I] **Budget** — 12 houses, 140–220 authored part definitions, 2,000–5,000 instances, 20,000–60,000 generated wear marks, 10–16 agent calls.

1. **[I] Lay out the street.** Input a 7 m road, two 1.6 m pavements, camera height 1.58 m, 35 mm equivalent lens. Place six houses on either side, widths 4.8–8.4 m, heights 7–13 m. Output a perspective grid. Reject intersecting lots or blocked focal building.
2. **[I] Establish the evening thumbnail.** Render sky, buildings, road and illuminated windows in four values. Set focal doorway near `(1220,650)`. Check it survives at 160×90. Adjust sky exposure or opening placement.
3. **[I] Construct facade families.** Generate three floor plans, four window types, two arch types, three cornices and two roof types. Use shared physical floor heights of 2.8–3.5 m. Check sill alignment, pier widths and projected vanishing directions. Repair in facade space.
4. **[I] Give ornament depth.** Extrude window reveals 12–25 cm, cornices 18–40 cm and trims 3–8 cm. Generate railings along measured spans. Cull ornament below 0.75 projected pixels, replacing it with averaged colour. Check for crawling lines at camera offsets.
5. **[I] Simulate history.** Input roof edges, pipes, sills, road and masonry joints. Generate downward water trails, dirt accumulation within 0.45 m of pavement, plaster repairs crossing older stains and cleaner patches beneath overhangs. Store events in wall UV coordinates. Reject repeated weathering correlations above 0.95.
6. **[I] Light the street.** Use a low directional key at 8° elevation, cool sky fill and 25–40% occupied windows. Place three interior depth cards behind hero windows at 0.3, 1.2 and 2.5 m. Check visible interiors during camera movement. Extend cards where holes appear.
7. **[I] Add painted finish.** Project facade-local washes, hand-shaped shadow masks, signs, curtains and cables. Put approximately 60% of individually authored ornament in the nearest three buildings. Measure detail energy. Remove distant marks first if the whole street competes for attention.
8. **[I] Animate.** Move the camera 0.6 m sideways, open a shutter 35°, change two lamps and move curtains. Check parallax, reveals, street reflections and persistent wear. Repair missing backs and attachment frames.

[I] **Why it might work.** Repeated geometry supplies expensive-looking regularity. Water, maintenance and occupation create differences related to that geometry.

[I] **Likely failure.** Uniform random variation yields a miniature village appearance. Unmotivated dirt produces noise.

[I] **Cheapest disproof.** Render three copies of one facade with identical geometry. Compare random noise, event-driven wear and clean plaster blind. If event-driven wear does not improve perceived age or differentiation, simplify it.

### C. A painting assembled by removing unnecessary marks

[I] Instead of asking the agent to decide which thousands of marks to draw, generate an excess and remove them under constraints.

1. [I] Input an accepted four-value guide, surface directions and attention mask. Generate 20,000 deterministic candidate marks in 256 spatial groups.
2. [I] Render all marks, then suppress alternating groups. Measure changes to local reference structure, focal contrast, silhouette and edge hardness.
3. [I] Remove groups whose absence improves the prescribed measurements. Split valuable groups into smaller units and repeat for three rounds.
4. [I] Restore any group needed at another animation pose. Save the surviving marks by stable ID, with their original surface attachments.

[I] **Why it might work.** An agent can specify where richness belongs more readily than it can design every stroke.

[I] **Likely failure.** The measurements prefer a sterile drawing or retain mutually redundant marks.

[I] **Cheapest disproof.** On one hair lock compare 500 generated strokes with a selected subset of 150 and a random subset of 150. Reject the procedure if blind observers show no preference for its selection.

---

## 8. Keeping the work editable across films

[I] Assign one agent ownership of camera, palette, construction and lighting. Other agents own bounded subtrees such as eyes, hair, windows and street furniture. Exchange a frozen contract containing units, anchors, allowed overlap, material IDs and projected examples. A judge receives renders only.

[I] Use paths such as `human.ada.eye.L.lid.upper`, `street.h07.floor02.bay03.shutter.R`. Every movable part has a pivot in parent coordinates, a complete hidden contour, a defined motion range and a persistent seed.

[I] Extend hidden fills by the maximum expected reveal plus 4 px. Build complete wall surfaces behind shutters, scalp behind hair, mouth cavity behind lips and clothing behind forearms.

[I] Promote a part to the library only after three sizes, two lighting conditions, extreme poses and deterministic replay pass. Store source URL, licence, attribution, source hash, version, handles, dependencies, preview, construction parameters and test fixtures. Pin versions per film.

---

## 9. Ranking and first build

[I] These are predictions of finished quality relative to engineering effort.

| Rank | Procedure | Quality / 5 | Effort / 5 |
|---:|---|---:|---:|
| 1 | Measured street with event-driven wear | 5 | 3 |
| 2 | Licensed-reference tracing into semantic parts | 4 | 2 |
| 3 | Moving Bargue portrait | 5 | 4 |
| 4 | Hidden geometry with projected matte painting | 4 | 3 |
| 5 | Constraint-built flat puppet | 3 | 2 |
| 6 | Excess marks followed by measured removal | 4 | 4 |
| 7 | Repeated direct SVG generation with visual critique | 2 | 3 |

**[I] Build the measured street first.** It exercises the construction language, instancing, projection, diagnostic passes, search, selective detail, hidden fills and animation without depending on a learned model or anatomical interpretation.

### One-day test picture — The last lit shop

[I] One 1920×1080 evening illustration. Three adjoining old houses, a warm corner shop, upstairs curtains, a drainpipe, a projecting sign, an iron balcony, wet paving and a glimpse down a side street.

[I] Allocate 90 minutes to construction and camera, 90 to reusable doors and windows, 60 to light, 60 to ornament and wear, 60 to inspection and 60 to motion tests. Use the existing live web layer and three.js.

[I] **Pass only if all of these hold.**

- At least 24 windows, 120 separately addressable objects and 1,000 generated detail marks.
- Median perspective error below 0.5°.
- No unintended contour contacts longer than 12 px.
- Shop entrance identifiable by four of five blind viewers at 160×90.
- Four of five viewers can distinguish three different building histories at full resolution.
- A 60-frame, 0.4 m camera move and a shutter rotation expose zero unpainted holes.
- Rendering frames 37, 4, 37 on the same machine gives identical pixel hashes for both copies of frame 37.
- Each shutter, lamp, curtain and sign can be changed independently without regenerating the street.
- Median warmed render time below 100 ms on the target laptop, including required compositing.

[I] The decisive result is whether the picture remains convincing when examined closely **and** a subsequent agent can open one upstairs window without having to redraw anything else.