<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-23 for this project. Its own caveats about unverified points still apply. -->

## 1. What the research says about 3D agents

**[I] Build a declarative scene language, a geometric constraint solver, a deterministic animation evaluator and a visual verification system.** Give the agent access to all four. The most useful capability is the ability to ask a geometric question, obtain an exact answer, change a parameter and verify the consequences.

Evidence labels throughout:

- **[P]** Peer-reviewed research or published standard.
- **[D]** Official documentation, source code, licence, or authors' original research manuscript. I explicitly identify preprints.
- **[B]** Practitioner guidance.
- **[I]** My proposed design, calculation or engineering judgement. Numerical defaults with this label require validation in your editor. Links alongside them indicate relevant foundations where available.

**[D] Version correction, checked 23 December 2026.** Electron 45.6.0 ships Chromium 156.0.8078.114 and Node **24.23.0**. Node 26 can be your external development or worker runtime. Check `process.versions` before compiling native dependencies. [Electron release history](https://releases.electronjs.org/history/2026-12-01)

### 1.1 Research with directly applicable lessons

| Research | What was demonstrated | Implication for this editor [I] |
|---|---|---|
| [P] [SceneCraft, ICML 2024](https://proceedings.mlr.press/v235/hu24g.html) | Generates scene-building programs, decomposes scene construction, uses spatial relationships and iterative correction. | Compile semantic instructions into editable operations. |
| [D] [3D-GPT, 2023 manuscript](https://arxiv.org/abs/2310.12945) | Separates task dispatch, conceptualization and procedural modelling. | Maintain a catalogue of parameterized generators with explicit input and output contracts. |
| [P] [Holodeck, CVPR 2024](https://openaccess.thecvf.com/content/CVPR2024/papers/Yang_Holodeck_Language_Guided_Generation_of_3D_Embodied_AI_Environments_CVPR_2024_paper.pdf) | Language-driven environment generation using asset retrieval and placement constraints. | Retrieve assets by function, dimensions, mounting surfaces and clearance requirements. |
| [P] [LayoutVLM, CVPR 2025](https://openaccess.thecvf.com/content/CVPR2025/papers/Sun_LayoutVLM_Differentiable_Optimization_of_3D_Layout_via_Vision-Language_Models_CVPR_2025_paper.pdf) | Combines semantic reasoning with differentiable geometric layout optimization. | Let the agent specify relations. Solve their continuous parameters numerically. |
| [D] [LL3M, 2025 manuscript](https://arxiv.org/abs/2508.08228) | Produces interpretable procedural assets using planning, retrieval, code generation, debugging and visual critique. | Preserve construction history, named parameters and editable parts. |
| [D] [BlenderGym, 2025 manuscript](https://arxiv.org/html/2504.01786v1) | 245 scenes covering geometry, placement, material, lighting and facial editing. Compares model edits with human edits. | Evaluate geometry, appearance and expressions separately. |
| [D] [SpatialGrammar, April 2026 preprint](https://arxiv.org/abs/2604.27555) | Studies a specialized scene-description language for LLM-generated indoor layouts. | Provide a compact grammar with spatial semantics. |
| [D] [NaLA, June 2026 manuscript](https://arxiv.org/html/2606.29395v1) | Represents placement using coarse spatial anchors and continuous pose residuals. | Resolve an approximate location first, then optimize small continuous offsets. |
| [D] [FilmFlow, October 2026 preprint](https://arxiv.org/html/2610.30753v1) | Composes 22 atomic camera operations, with initial viewpoint selection and rendered-result critique. | Represent cinematography as concurrent tracks for orientation, translation, lens and framing. |
| [D] [DyCraft, October 2026 preprint](https://arxiv.org/abs/2610.40754) | Builds static scenes, verifies key poses and animates between them. Evaluated on 24 long-horizon animation tasks. | Require an approved pose storyboard before generating dense motion. |
| [D] [Parametric CAD Bench v3, November 2026 preprint](https://arxiv.org/abs/2611.02659) | Separately evaluates executable parametric artifacts, geometric similarity and specification satisfaction. | Give each generated product explicit dimensional assertions and inspectable features. |
| [D] [FrontierAnimation, 20 December 2026 preprint](https://arxiv.org/abs/2612.33372) | Evaluates complex program-generated 2D and 3D animations with category-specific criteria. | Treat physical correctness as an independent acceptance gate. |

### 1.2 Measured failures

#### Placement, intersection and floating

[D] The following are the authors' reported results in NaLA's comparison. Collision is a voxel-level metric. The other columns use the paper's definitions of invalid placement. They are different measurements. [NaLA, physical plausibility table](https://arxiv.org/html/2606.29395v1)

| Method | Collision ↓ | Out of bounds ↓ | Floating ↓ | Human aesthetics /5 ↑ |
|---|---:|---:|---:|---:|
| LayoutGPT | 2.29% | 18.19% | 15.12% | 2.49 |
| Holodeck | **0.10%** | 10.14% | **0.00%** | 2.69 |
| LayoutVLM | 1.18% | 5.19% | 1.43% | 2.94 |
| NaLA | 0.86% | **1.16%** | 3.36% | **3.42** |

[I] Hard support constraints deserve a permanent place in the editor. A scene generator can improve aesthetics while producing additional floating objects. Keep physical and aesthetic objectives separate.

[P] In LayoutVLM's supplementary user rankings, where lower is better, its position/rotation ranks were 1.79/1.73 versus Holodeck's 3.44/3.50. [Supplementary Table 5](https://openaccess.thecvf.com/content/CVPR2025/supplemental/Sun_LayoutVLM_Differentiable_Optimization_CVPR_2025_supplemental.pdf)

#### Scale

[D] *Measure, Don't Memorize*, December 2026 preprint, rescaled point clouds and tested whether models followed the changed dimensions. Five models had mean scale response slopes between **−0.12 and 0.35**, against an ideal of 1. The authors' geometry-aware approach obtained **0.80 and 0.77**. [Original manuscript](https://arxiv.org/abs/2612.26381)

[I] Every imported asset should expose real dimensions and unit-confidence metadata. Never ask the agent to estimate centimetres from a beauty render when the mesh is available.

#### Spatial feedback

[D] SpaceAct, October 2026 preprint, evaluated ten models on 44 difficult instances. Seven solved at most 27.3% of six-degree-of-freedom tasks. For the strongest three, adding a reference plan left **5.2 collisions per episode**, while adding exact spatial state reduced this to **0.5**. Collision and observation loops accounted for 46% of failures. [SpaceAct](https://arxiv.org/abs/2610.38405)

[I] This is the strongest direct evidence I found for returning machine-readable geometric state alongside images. It concerns embodied spatial tasks, so its percentages should not be transferred directly to film production.

#### Placement, lighting and faces

[D] Selected BlenderGym results, in the authors' displayed units. Lower is better. Human results were measured on an approximately 20% subset with an eight-minute task limit. [Paper, Table 1](https://arxiv.org/html/2504.01786v1) · [Official leaderboard](https://blendergym.github.io/)

| Metric | GPT-4o | Human |
|---|---:|---:|
| Placement photometric loss ×10⁻³ | 11.89 | 0.423 |
| Placement Chamfer distance | 11.22 | 1.532 |
| Lighting photometric loss ×10⁻² | 2.410 | 1.239 |
| Lighting negative CLIP ×10⁻² | 2.398 | 1.632 |
| Blend-shape Chamfer distance | 0.904 | 0.399 |
| Material photometric loss ×10⁻² | 3.653 | 0.629 |

[I] Return actual surface distances, key/fill contributions, highlight masks and facial landmark positions. A single image similarity score hides which control is wrong.

#### Camera movement

[D] FilmFlow's CinemaBench text-directed camera ablation gives the following scores. Probe is the evaluator's mean motion-match probability. [FilmFlow, Tables 2–3](https://arxiv.org/html/2610.30753v1)

| Variant | Motion score ↑ | Probe ↑ |
|---|---:|---:|
| Sequential operations only | 0.536 | 0.775 |
| Without visual critic | 0.430 | 0.770 |
| Full system | **0.555** | **0.829** |

[I] Support parallel camera operations and inspect their combined result at several times. A push-in can occur during an orbit while framing is independently constrained.

#### Animation and CAD

- [D] FrontierAnimation reports 1,265 deliverables from eleven agents. Its highest overall score was 70.1/100. That agent passed 47.3% of physical-dynamics criteria. The highest physical-dynamics result was 50.2%. [December 2026 manuscript](https://arxiv.org/abs/2612.33372)
- [D] Parametric CAD Bench v3 reports a highest overall continuous reward of 61.03% and an image-to-CAD reward of 84.66% in its September snapshot. These are reward scores. [Original benchmark](https://arxiv.org/abs/2611.02659)
- [D] MotionGraphicsBench describes programmatic verification of generated motion graphics, particularly relevant to your existing assertion system. [Figma's benchmark publication](https://huggingface.co/blog/figma-ai/motion-graphics-bench)

[I] I found no defensible universal percentage for how frequently current agents lose the subject during a camera move, choose an incorrect light ratio or make feet slide in a commercial motion-graphics editor. The available benchmarks measure different tasks, models and outputs. Build an internal benchmark covering these exact failures.

### 1.3 Existing MCP products

| Implementation | Useful precedent |
|---|---|
| [D] [ahujasid/blender-mcp](https://github.com/ahujasid/blender-mcp) and [server source](https://raw.githubusercontent.com/ahujasid/blender-mcp/main/src/blender_mcp/server.py) | Live scene inspection, programmatic modification, viewport feedback and external assets. The Python execution capability also illustrates how broad an agent's authority can become. |
| [D] [CoplayDev Unity MCP](https://github.com/CoplayDev/unity-mcp) · [workflow examples](https://github.com/CoplayDev/unity-mcp/blob/beta/unity-mcp-skill/references/workflows.md) | Scene hierarchy, object and component editing, camera screenshots, batch execution and editor inspection. |
| [D] [Official MCP Apps Three.js example](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples/threejs-server) | Interactive 3D content associated with an MCP conversation. |
| [D] [mcplato-ai/blender-mcp](https://github.com/mcplato-ai/blender-mcp) | Another implementation of programmatic access through MCP and a CLI. |

[I] Borrow the live inspection and feedback pattern. Keep your own renderer and scene data model. None of these programs needs to become a production dependency.

[I] Avoid exposing `executeJavaScript`, unrestricted shader source or arbitrary shell execution as the normal modelling interface. Use schema-validated operations, bounded expressions, asset IDs and transactions. This also makes operations replayable and human-editable.

---

## 2. The scene language

### 2.1 Coordinate and evaluation contract

[P] glTF 2.0 establishes a useful interchange convention for metres, right-handed coordinates, Y-up, TRS transforms, quaternion rotations and animation interpolation. [glTF 2.0 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)

[I] Adopt these conventions internally.

| Property | Proposed contract [I] |
|---|---|
| Distance | Metres. Accept `mm`, `cm` and `m` at authoring boundaries. |
| Axes | Right-handed, +X right, +Y up, ground XZ. |
| Camera | Looks along local −Z, +Y up. |
| Asset front | Named `front` anchor. Default +Z for user-created products. |
| Time | Rational frame rate, integer timeline ticks, continuous sample time in seconds. |
| Rotation | Author in degrees, store normalized `[x,y,z,w]` quaternions or explicit unwrapped rotation tracks. |
| Transform | Column vectors, `world = parent × T × R × S`. |
| Pivot | Explicit local point. Preserve it when changing dimensions. |
| Colour | Hex inputs are sRGB, decoded once to linear scene colour. |
| Screen | Origin upper left, pixel coordinates, normalized `[0,1]` frame coordinates. |
| IDs | Permanent strings independent of display names and hierarchy order. |
| Randomness | Hash of film seed, node ID, operation ID and stable instance index. |
| Assets | Content-addressed, immutable source revisions, explicit conversion metadata. |

[I] Create `scene3d` as a film-layer type producing linear premultiplied RGBA16F plus optional depth, normals, IDs, motion vectors and auxiliary mattes. An ordinary 2D layer can bind to a named projection of an object inside it.

[I] Each asset manifest should include:

```json
{
  "id": "bottle-v4",
  "source": "asset:catalog/bottle-v4.glb",
  "unit": "m",
  "unitConfidence": "declared",
  "size": [0.078, 0.241, 0.078],
  "frontAxis": "+Z",
  "anchors": {
    "base": {"p": [0, 0, 0], "n": [0, -1, 0]},
    "cap": {"p": [0, 0.241, 0], "n": [0, 1, 0]},
    "label": {"p": [0, 0.122, 0.039], "n": [0, 0, 1]}
  },
  "parts": {
    "body": "mesh:0",
    "cap": "mesh:1",
    "label": "mesh:2"
  },
  "collider": {"type": "cylinder", "radius": 0.039, "height": 0.241}
}
```

[I] For OBJ/STL or ambiguous USD imports, preserve an unresolved unit state until the scale is confirmed through metadata, a dimension constraint or a person. Record the import's axis conversion exactly once.

### 2.2 Relations

[I] A relation constrains particular degrees of freedom. It should retain its intent after the source dimensions, font, lens or animation change.

| Relation | Meaning and solver residual [I] |
|---|---|
| `restsOn` | Lowest supported points coincide with the support surface. Require normal agreement and adequate footprint overlap. |
| `touches` | Signed distance between named surfaces equals `gap`. |
| `faces` | Rotate a named forward axis towards a target, optionally restricted to yaw. |
| `alignedWith` | Match selected world, local or projected coordinates. |
| `spacedBy` | Constrain edge-to-edge or centre-to-centre distance. |
| `inside` | Contain an object's collision proxies in a volume with a margin. |
| `insideFrame` | Project selected geometry into a camera-safe rectangle. |
| `above`, `below` | Ordered separation along a specified axis. |
| `visibleFrom` | Penalize occlusion from a named camera. |
| `attachedTo` | Maintain a point or rigid offset in another object's local frame. |
| `avoids` | Signed distance must exceed a specified clearance. |
| `looksAt` | Aim a camera, head, eye or light at a target. |

[I] Example:

```json
{
  "relations": [
    {
      "id": "support",
      "op": "restsOn",
      "a": "bottle.base",
      "b": "table.top",
      "gap": 0,
      "priority": "required"
    },
    {
      "op": "faces",
      "a": "bottle.label",
      "b": "camera",
      "axes": "yaw",
      "weight": 2
    },
    {
      "op": "spacedBy",
      "a": "bottle",
      "b": "box",
      "axis": "X",
      "mode": "edges",
      "distance": 0.035
    },
    {
      "op": "insideFrame",
      "a": "bottle",
      "camera": "camera",
      "marginPx": [96, 54, 96, 54]
    }
  ]
}
```

[I] Solver architecture:

1. Resolve hierarchy, anchors, known dimensions and locked degrees of freedom.
2. Solve exact equalities where possible.
3. Generate candidates for discrete choices such as left/right, support face and camera side.
4. Optimize continuous degrees of freedom with bounded damped least squares or a projected nonlinear optimizer.
5. Run collision and visibility verification using actual geometry.
6. Return conflicting constraints and individual residuals.

[I] Normalize every residual before combining it.

\[
E(x)=\sum_i w_i\,\rho\left(\frac{r_i(x)}{\tau_i}\right)^2
\]

[I] Use illustrative tolerances of 0.5 mm for product contacts, 2 mm for character contacts, 0.1° for facing, and 1 px for projection. Handle inequalities through the positive part of their violation. Required constraints must be evaluated separately from the weighted objective.

[I] Limit an interactive solve to 8 iterations, a final solve to 32 iterations and 8 candidate configurations initially. Return `unsatisfied` if the tolerance is missed. These are starting budgets, not measured performance.

### 2.3 Deterministic solving

[I] A solver that begins from whatever happened on the previous rendered frame violates your evaluation contract.

Use three classes of operation:

| Class | Evaluation [I] |
|---|---|
| Algebraic | Direct evaluation at time `t`. Suitable for parenting, projections, expressions, cloners and analytic paths. |
| Solved | Compute from a fixed initial construction or immutable reference pose with deterministic tie-breaking. |
| Baked | Solve a time interval offline, store versioned curves or samples, then interpolate by absolute time. |

[I] Bake dynamics, cloth, secondary bone motion, path-dependent IK, collision avoidance and temporal camera optimization. Choose a fixed simulation step such as 1/120 s or 1/240 s. Store an immutable cache keyed by input assets, settings, seed and solver version. Invalidate affected intervals when editing.

[I] A motion-blur sample is an ordinary scene evaluation at its own timestamp. Never advance simulation state once per shutter sample.

### 2.4 Camera language and solver

[I] A camera should accept this kind of instruction:

```json
{
  "id": "camera",
  "shot": "mediumClose",
  "subject": "presenter",
  "frame": {
    "bounds": ["presenter.chest", "presenter.crown"],
    "fillY": 0.78,
    "eyesY": 0.36,
    "lookRoom": 0.12,
    "lookDirection": "right"
  },
  "lensMm": 65,
  "sensorMm": [36, 20.25],
  "angle": {"azimuth": 15, "elevation": 3, "roll": 0},
  "limits": {"near": 0.02, "far": 100},
  "focus": "presenter.eyes"
}
```

[I] Suggested shot presets:

| Shot | Framing target | Default lens |
|---|---|---:|
| Establishing | Scene occupies 55–75% width | 24 mm |
| Wide | Full action area plus clearance | 28 mm |
| Full | Feet to crown, 82% height | 45 mm |
| Medium | Waist to crown | 50 mm |
| Medium close | Chest to crown | 65 mm |
| Close-up | Chin to crown | 85 mm |
| Product hero | Whole product, 70–80% height | 70 mm |
| Detail | Named feature, 55–75% width | 100 mm |

[I] Use a fixed 36 mm horizontal sensor unless the film declares another gate. For a 16:9 film, its height is 20.25 mm.

\[
FOV_y=2\arctan \frac{S_y}{2f}
\]

\[
d=\frac{Hf}{S_y q}
\]

[I] Here `H` is subject height in metres, `q` its desired fraction of image height, `f` and `Sy` are millimetres, and `d` is the initial subject-plane distance.

[I] A 0.24 m bottle at 70 mm filling 75% of frame height starts at **1.106 m**.

[I] For finite-depth geometry, refine against the camera-space vertices of a bounding hull. Given camera-space offsets \(x_i,y_i,z_i\) with positive \(z_i\) pointing towards the camera from the subject centre:

\[
d \geq \max_i \left[
 z_i+\frac{|x_i|}{q_x\tan(FOV_x/2)},
 z_i+\frac{|y_i|}{q_y\tan(FOV_y/2)}
\right]
\]

[I] For asymmetric framing, solve left, right, top and bottom inequalities independently. Permit lens shift as an explicit operation. Use a short numerical refinement to satisfy eye line, look room and visible area simultaneously.

[I] Camera vocabulary should include `eyeLevel`, `lowAngle`, `highAngle`, `overhead`, `threeQuarter`, `profile`, `overShoulder`, `dutch`, `orbit`, `truck`, `pedestal`, `dolly`, `crane`, `rackFocus` and `dollyZoom`.

[I] Every solve should return its derived pose, lens, focus distance, framing error, occlusion and clearance. The person can convert the solved result to ordinary camera keyframes.

### 2.5 Material, light and procedural language

[P] Use glTF's metallic-roughness model and its transmission, volume, IOR, clearcoat, sheen, anisotropy and iridescence extensions as interchange vocabulary. [Khronos glTF extensions](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos)

[I] Authoring presets should expand to a small editable parameter set.

```json
{
  "materials": {
    "shell": {
      "preset": "glossyPlastic",
      "color": "#286BFA",
      "roughness": 0.23,
      "coat": 0.36
    },
    "rim": {
      "preset": "brushedAluminium",
      "roughness": 0.32,
      "anisotropy": 0.75
    }
  },
  "lighting": {
    "preset": "softProduct",
    "subject": "product",
    "space": "cameraRelative",
    "key": {"azimuth": -40, "elevation": 40, "sizeH": 2},
    "fill": {"azimuth": 35, "elevation": 15, "relative": 0.32},
    "rim": {"azimuth": 150, "elevation": 35, "relative": 0.8}
  }
}
```

[I] Cloners generate stable indexed instances. Effectors take instance attributes, fields and time, and return transform/material overrides.

```json
{
  "id": "rings",
  "type": "cloner",
  "source": {"type": "torus", "radius": 0.3, "tube": 0.012},
  "distribution": {
    "mode": "linear",
    "count": 48,
    "step": [0, 0, -0.16]
  },
  "effectors": [
    {"type": "step", "rotateZDeg": 7.5},
    {"type": "wave", "period": 2.4, "phasePerIndex": 0.18, "scaleAmount": 0.16},
    {"type": "random", "seed": 84, "rotateXDeg": [-4, 4]},
    {"type": "delay", "secondsPerIndex": 0.025}
  ]
}
```

[I] Provide linear, radial, grid, spline, vertex, surface-area, volume and explicit-data distributions. Provide step, random, formula, time-offset, noise, attractor, spherical-field, plane-field and spline-field effectors. Record whether a field is evaluated in source, instance, parent or world coordinates.

---

## 3. Five complete shot descriptions

[I] The following five documents constitute proposed executable semantics for a `scene3d/1` language. They are design examples, untested by an existing implementation.

[I] Common defaults apply to every document:

- 1920×1080, 30 fps, metres, Y-up, 36×20.25 mm gate.
- Times in seconds. `keys` contain `[time,value]` entries with endpoint holds.
- `smooth` means cubic smoothstep. `smoother` means quintic smootherstep. `linear` means constant interpolation.
- Shapes are centred unless a pivot is declared. Text uses cap height and centre alignment. Extrusion is centred along local Z.
- `studio`, `clay`, `softProduct`, `neon` and other presets are defined by section 7.
- `asset:` references resolve to immutable library entries. `builtin:` references shipped geometry, fonts or templates.
- `fitAt` freezes automatic framing at a reference time. A zoom or an animated object will otherwise fight a continuously evaluated framing constraint.
- `checks` are acceptance conditions. Pixel coordinates use the final delivery resolution.

### 3.1 Bevelled logo reveal

[I] Five-second reveal. The logo turns into the key light, overshoots slightly and holds. The bevel stays thick enough to catch a highlight.

```json
{
  "schema": "scene3d/1",
  "id": "logo-reveal",
  "duration": 5,
  "seed": 41,
  "background": "#101724",
  "materials": {
    "face": {
      "preset": "glossyPlastic",
      "color": "#F5F7FA",
      "roughness": 0.22,
      "coat": 0.4
    },
    "edge": {
      "preset": "metal",
      "color": "#DFAA55",
      "metallic": 1,
      "roughness": 0.25
    }
  },
  "nodes": [
    {
      "id": "logo",
      "type": "text3d",
      "text": "NOVA",
      "font": "builtin:Inter-Black",
      "capHeight": 0.48,
      "trackingEm": 0.035,
      "depth": 0.105,
      "bevel": {"radius": 0.012, "segments": 5},
      "materials": {"front": "face", "bevel": "edge", "side": "edge"},
      "pivot": "boundsCenter"
    }
  ],
  "camera": {
    "id": "cam",
    "subject": "logo",
    "lensMm": 75,
    "frame": {"fillX": 0.68, "center": [0.5, 0.5]},
    "angle": {"azimuth": 0, "elevation": 3},
    "fitAt": 3.5,
    "focus": "logo"
  },
  "lighting": {
    "preset": "softProduct",
    "subject": "logo",
    "key": {"azimuth": -50, "elevation": 38, "sizeH": 2.4},
    "rim": {"azimuth": 135, "relative": 1.1}
  },
  "tracks": [
    {
      "target": "logo.rotateYDeg",
      "ease": "smooth",
      "keys": [[0, -78], [1.85, 5], [2.45, -1.5], [3, 0]]
    },
    {
      "target": "logo.rotateXDeg",
      "ease": "smooth",
      "keys": [[0, 16], [2.6, 0]]
    },
    {
      "target": "logo.position.y",
      "ease": "smoother",
      "keys": [[0, -0.18], [2.3, 0]]
    },
    {
      "target": "cam.distanceFactor",
      "ease": "smoother",
      "keys": [[0, 1.28], [3.4, 1]]
    },
    {
      "target": "lighting.key.azimuth",
      "ease": "smooth",
      "keys": [[0, -70], [2.8, -28]]
    }
  ],
  "render": {"shutterDeg": 150, "samples": 12},
  "checks": [
    {"op": "insideFrame", "node": "logo", "range": [2.5, 5], "marginPx": 90},
    {"op": "visibleFraction", "node": "logo", "range": [3, 5], "min": 0.99},
    {"op": "screenSpeed", "node": "logo", "range": [3.5, 5], "maxPxS": 1}
  ]
}
```

[I] Validate the bevel against the smallest glyph feature. Automatically reduce the radius or issue a specific error when offsets collapse a counter or self-intersect. Sample the highlight at 0.5, 1.3, 1.85, 2.45 and 3.5 s.

### 3.2 Product turntable with attached callouts

[I] A procedural cylindrical product avoids relying on an unavailable model. Labels remain ordinary editable 2D text. The front-port annotation fades when the port moves behind the body.

```json
{
  "schema": "scene3d/1",
  "id": "product-turntable",
  "duration": 10,
  "seed": 8,
  "background": "#E9EDF4",
  "materials": {
    "bodyMat": {"preset": "glossyPlastic", "color": "#2455C6", "roughness": 0.26},
    "capMat": {"preset": "brushedAluminium", "roughness": 0.3, "anisotropy": 0.7},
    "dark": {"preset": "matte", "color": "#10151D"},
    "floorMat": {"preset": "matte", "color": "#E9EDF4"}
  },
  "nodes": [
    {"id": "floor", "type": "plane", "axis": "XZ", "size": [4, 4], "material": "floorMat"},
    {"id": "product", "type": "group", "pivot": [0, 0, 0]},
    {
      "id": "body",
      "parent": "product",
      "type": "cylinder",
      "radius": 0.052,
      "height": 0.19,
      "segments": 96,
      "position": [0, 0.095, 0],
      "bevel": {"radius": 0.003, "segments": 4},
      "material": "bodyMat"
    },
    {
      "id": "cap",
      "parent": "product",
      "type": "cylinder",
      "radius": 0.049,
      "height": 0.03,
      "position": [0, 0.205, 0],
      "material": "capMat",
      "anchors": {"pointer": [0, 0.015, 0]}
    },
    {
      "id": "port",
      "parent": "product",
      "type": "roundedBox",
      "size": [0.024, 0.009, 0.004],
      "radius": 0.002,
      "position": [0, 0.045, 0.052],
      "material": "dark",
      "anchors": {"pointer": [0, 0, 0.002]}
    }
  ],
  "relations": [
    {"op": "restsOn", "a": "body.bottom", "b": "floor.top", "priority": "required"},
    {"op": "touches", "a": "cap.bottom", "b": "body.top", "gap": 0}
  ],
  "camera": {
    "id": "cam",
    "subject": "product",
    "lensMm": 80,
    "angle": {"azimuth": 0, "elevation": 12},
    "frame": {"fillY": 0.72, "center": [0.5, 0.53]},
    "fitAt": 0
  },
  "lighting": {"preset": "softProduct", "subject": "product"},
  "tracks": [
    {
      "target": "product.rotateYDeg",
      "interpolation": "unwrapped",
      "ease": "linear",
      "keys": [[0, 0], [10, 360]]
    }
  ],
  "overlays": [
    {
      "id": "capText",
      "type": "callout",
      "anchor": "cap.pointer",
      "text": "Anodised aluminium",
      "fontPx": 38,
      "color": "#17253D",
      "labelCenter": [0.78, 0.22],
      "leader": {"widthPx": 2, "elbow": true, "dotPx": 7},
      "occlusion": "fade",
      "fadeSeconds": 0.12
    },
    {
      "id": "portText",
      "type": "callout",
      "anchor": "port.pointer",
      "text": "USB-C charging",
      "fontPx": 38,
      "color": "#17253D",
      "labelCenter": [0.22, 0.75],
      "leader": {"widthPx": 2, "elbow": true, "dotPx": 7},
      "occlusion": "fade",
      "fadeSeconds": 0.12
    }
  ],
  "render": {"shutterDeg": 120, "samples": 8},
  "checks": [
    {"op": "anchorError", "node": "capText", "maxPx": 1},
    {"op": "anchorError", "node": "portText", "maxPx": 1},
    {"op": "noLabelOverlap", "nodes": ["capText", "portText"], "paddingPx": 16},
    {"op": "contactGap", "a": "body", "b": "floor", "maxM": 0.0005}
  ]
}
```

[I] Compute annotation visibility by comparing the projected anchor depth against scene depth, with a local normal-facing test. Precompute the visibility intervals before applying fades so that seeking backwards produces identical opacity.

### 3.3 Flight through words in space

[I] A 12-second continuous flight. Each word has a lateral offset that leaves a physical corridor through the centre. The camera travels past the actual text geometry.

```json
{
  "schema": "scene3d/1",
  "id": "word-flight",
  "duration": 12,
  "seed": 107,
  "background": "#070919",
  "materials": {
    "cyan": {"preset": "neon", "color": "#38D5FF", "emission": 2.5},
    "pink": {"preset": "neon", "color": "#FF5199", "emission": 2},
    "white": {"preset": "neon", "color": "#F4F8FF", "emission": 1.5}
  },
  "nodes": [
    {
      "id": "make",
      "type": "text3d",
      "text": "MAKE",
      "font": "builtin:Inter-Black",
      "capHeight": 0.8,
      "depth": 0.12,
      "bevel": {"radius": 0.012, "segments": 3},
      "position": [-1.85, 0, 0],
      "material": "cyan"
    },
    {
      "id": "space",
      "type": "text3d",
      "text": "SPACE",
      "font": "builtin:Inter-Black",
      "capHeight": 0.8,
      "depth": 0.12,
      "position": [2.1, 0.15, -8],
      "material": "pink"
    },
    {
      "id": "for",
      "type": "text3d",
      "text": "FOR",
      "font": "builtin:Inter-Black",
      "capHeight": 0.8,
      "depth": 0.12,
      "position": [-1.6, -0.12, -16],
      "material": "cyan"
    },
    {
      "id": "ideas",
      "type": "text3d",
      "text": "IDEAS",
      "font": "builtin:Inter-Black",
      "capHeight": 0.8,
      "depth": 0.12,
      "position": [0, 0, -25],
      "material": "white"
    },
    {
      "id": "stars",
      "type": "cloner",
      "source": {"type": "sphere", "radius": 0.009, "material": "cyan"},
      "distribution": {
        "mode": "volume",
        "count": 600,
        "bounds": [[-5, -3, -30], [5, 3, 4]],
        "excludeCylinder": {"axis": "Z", "radius": 1.3},
        "seed": 90
      }
    }
  ],
  "camera": {
    "id": "cam",
    "lensMm": 32,
    "near": 0.03,
    "far": 70,
    "position": [0, 0, 6],
    "aim": [0, 0, 0]
  },
  "lighting": {"preset": "neon", "subject": "ideas"},
  "tracks": [
    {
      "target": "cam.position",
      "ease": "monotoneCubic",
      "keys": [
        [0, [0, 0, 6]],
        [3, [0, 0.06, -1]],
        [6, [0, -0.04, -9]],
        [9, [0, 0.03, -17]],
        [11.3, [0, 0, -20]]
      ]
    },
    {
      "target": "cam.aim",
      "ease": "smooth",
      "keys": [
        [0, [-1.2, 0, 0]],
        [1.5, [-1.1, 0, -2]],
        [2.8, [1.4, 0.15, -8]],
        [4.4, [1.2, 0.15, -10]],
        [5.8, [-1, -0.12, -16]],
        [7.5, [-0.8, -0.12, -18]],
        [9, [0, 0, -25]]
      ]
    }
  ],
  "post": [{"type": "bloom", "threshold": 1.2, "radiusPx": 14, "strength": 0.18}],
  "render": {"shutterDeg": 100, "samples": 16},
  "checks": [
    {"op": "cameraClearance", "nodes": ["make", "space", "for", "ideas"], "minM": 0.15},
    {"op": "textCapHeight", "node": "make", "range": [0, 0.9], "minPx": 55},
    {"op": "textCapHeight", "node": "space", "range": [3, 3.9], "minPx": 55},
    {"op": "textCapHeight", "node": "for", "range": [6, 6.9], "minPx": 55},
    {"op": "insideFrame", "node": "ideas", "range": [10.5, 12], "marginPx": 60}
  ]
}
```

[I] Treat reading intervals and passing intervals differently. Require full word visibility during the former. Permit deliberate clipping during the latter. Validate the actual font outlines against the camera corridor.

### 3.4 Growing 3D bar chart

[I] The perspective-free camera maintains consistent scale. Bars share a baseline, constant depth and a single data-to-height transformation. Labels display the exact values independently of perspective.

```json
{
  "schema": "scene3d/1",
  "id": "quarterly-chart",
  "duration": 6,
  "seed": 202,
  "background": "#F5F7FA",
  "data": {
    "sales": [
      {"id": "q1", "label": "Q1", "value": 42},
      {"id": "q2", "label": "Q2", "value": 68},
      {"id": "q3", "label": "Q3", "value": 55},
      {"id": "q4", "label": "Q4", "value": 91}
    ]
  },
  "materials": {
    "bar": {"preset": "clay", "color": "#5478E8"},
    "accent": {"preset": "clay", "color": "#158969"},
    "base": {"preset": "matte", "color": "#B7C3D5"}
  },
  "nodes": [
    {
      "id": "baseline",
      "type": "box",
      "size": [4.8, 0.04, 0.8],
      "position": [0, -0.02, 0],
      "material": "base"
    },
    {
      "id": "bars",
      "type": "cloner",
      "distribution": {
        "mode": "data",
        "source": "sales",
        "idField": "id",
        "start": [-1.65, 0, 0],
        "step": [1.1, 0, 0]
      },
      "source": {
        "type": "roundedBox",
        "size": [0.68, 1, 0.48],
        "radius": 0.025,
        "pivot": "bottomCenter",
        "material": "bar"
      },
      "bindings": {
        "height": {"field": "value", "factor": 0.025},
        "material": {"ifId": "q4", "then": "accent", "else": "bar"}
      },
      "effectors": [
        {
          "type": "grow",
          "axis": "Y",
          "origin": "bottom",
          "start": 0.45,
          "duration": 1.25,
          "delayPerIndex": 0.22,
          "ease": "smoother"
        }
      ]
    }
  ],
  "relations": [
    {"op": "restsOn", "a": "bars[*].bottom", "b": "baseline.top"}
  ],
  "camera": {
    "id": "cam",
    "projection": "orthographic",
    "orthoHeight": 3.9,
    "aim": [0, 1.15, 0],
    "angle": {"azimuth": 12, "elevation": 10},
    "distance": 12
  },
  "lighting": {"preset": "clay", "subject": "bars"},
  "overlays": [
    {
      "id": "title",
      "type": "text",
      "text": "Quarterly sales · $M",
      "position": [0.5, 0.08],
      "fontPx": 48,
      "color": "#12233A"
    },
    {
      "id": "values",
      "type": "projectedLabels",
      "source": "bars[*].top",
      "field": "value",
      "format": "0",
      "offsetPx": [0, -32],
      "fontPx": 36,
      "color": "#12233A",
      "showAfterGrowth": true
    },
    {
      "id": "categories",
      "type": "projectedLabels",
      "source": "bars[*].bottom",
      "field": "label",
      "offsetPx": [0, 42],
      "fontPx": 32,
      "color": "#12233A"
    }
  ],
  "render": {"shutterDeg": 90, "samples": 6},
  "checks": [
    {"op": "dataHeight", "nodes": "bars[*]", "factor": 0.025, "range": [3, 6], "toleranceM": 0.0001},
    {"op": "noLabelOverlap", "nodes": ["values", "categories", "title"], "paddingPx": 10},
    {"op": "equalBaseline", "nodes": "bars[*]", "axis": "Y", "toleranceM": 0.0001},
    {"op": "visibleFraction", "node": "bars[*]", "range": [3, 6], "min": 0.98}
  ]
}
```

[I] When growth is zero, emit no bar geometry. Recompute the bevel radius as `min(0.025, height/2, width/2, depth/2)`. Avoid singular zero-scale matrices and inverse-transpose failures.

### 3.5 A character that waves and speaks

[I] This example assumes two rights-cleared assets, a VRM 1.0 character with normalized humanoid bones and a recorded voice file. It also references a derived lip-sync asset generated from that exact recording. Their contents are dependencies, not embedded media.

```json
{
  "schema": "scene3d/1",
  "id": "presenter-wave",
  "duration": 6,
  "seed": 76,
  "background": "#F3EDE4",
  "assets": {
    "actor": "asset:presenter-v3.vrm",
    "voice": "asset:welcome-48k.wav",
    "mouth": "asset:welcome-rhubarb-v1.json"
  },
  "materials": {
    "floorMat": {"preset": "matte", "color": "#F3EDE4"}
  },
  "nodes": [
    {
      "id": "ground",
      "type": "plane",
      "axis": "XZ",
      "size": [8, 8],
      "material": "floorMat"
    },
    {
      "id": "host",
      "type": "character",
      "asset": "actor",
      "rig": "vrm1",
      "height": 1.72,
      "pose": "standRelaxed",
      "position": [0, 0, 0],
      "footLocks": ["leftFoot", "rightFoot"]
    }
  ],
  "relations": [
    {"op": "restsOn", "a": "host.leftSole", "b": "ground.top"},
    {"op": "restsOn", "a": "host.rightSole", "b": "ground.top"},
    {"op": "looksAt", "a": "host.eyes", "b": "cam", "weight": 0.8}
  ],
  "camera": {
    "id": "cam",
    "subject": "host",
    "shot": "medium",
    "lensMm": 58,
    "angle": {"azimuth": 0, "elevation": 2},
    "frame": {
      "bounds": ["host.waist", "host.crown"],
      "fillY": 0.76,
      "eyesY": 0.28,
      "center": [0.54, 0.5]
    },
    "fitAt": 0,
    "focus": "host.eyes"
  },
  "lighting": {"preset": "softProduct", "subject": "host"},
  "audio": [
    {"asset": "voice", "start": 0.65, "gainDb": -3}
  ],
  "motions": [
    {
      "id": "wave",
      "type": "armGesture",
      "rig": "host",
      "side": "right",
      "space": "character",
      "solver": "twoBoneIK",
      "pole": [-0.62, 1.14, 0.12],
      "handKeys": [
        [0, [-0.29, 0.87, 0.08]],
        [0.42, [-0.38, 1.04, 0.18]],
        [0.95, [-0.48, 1.62, 0.22]],
        [2.65, [-0.48, 1.62, 0.22]],
        [3.35, [-0.29, 0.87, 0.08]]
      ],
      "palmFaces": "cam",
      "wristWave": {
        "start": 0.95,
        "end": 2.65,
        "amplitudeDeg": 18,
        "cycles": 3,
        "fadeSeconds": 0.18
      },
      "fingerSpread": 0.28
    },
    {
      "type": "breath",
      "rig": "host",
      "period": 3.8,
      "chestRotationDeg": 1.4,
      "shoulderLiftM": 0.004
    },
    {
      "type": "lipSync",
      "rig": "host",
      "source": "mouth",
      "start": 0.65,
      "map": "rhubarbToVRM",
      "coarticulationMs": 65
    },
    {
      "type": "blink",
      "rig": "host",
      "times": [0.34, 2.91, 5.18],
      "closeMs": 65,
      "holdMs": 24,
      "openMs": 105
    },
    {
      "type": "eyeDart",
      "rig": "host",
      "keysDeg": [[0, [0, 0]], [1.8, [3, -1]], [2.05, [0, 0]], [4.3, [-2, 1]], [4.5, [0, 0]]],
      "transitionMs": 60
    }
  ],
  "tracks": [
    {
      "target": "host.expression.happy",
      "ease": "smooth",
      "keys": [[0, 0.12], [0.8, 0.48], [3, 0.28], [5.6, 0.45]]
    }
  ],
  "render": {"shutterDeg": 144, "samples": 10},
  "checks": [
    {"op": "insideFrame", "node": "host.rightHand", "range": [0.95, 2.65], "marginPx": 36},
    {"op": "footSlide", "node": "host", "maxM": 0.005},
    {"op": "visibleFraction", "node": "host.face", "min": 0.98},
    {"op": "ikResidual", "node": "host.rightHand", "maxM": 0.015}
  ]
}
```

[I] The hand positions require reachability checks against the actual avatar. Constrain arm length before accepting the pose. A short-armed avatar may require different hand targets or shoulder participation.

---

## 4. Animation craft and implementation

### 4.1 Readable camera movement

[B] RED's cinematography guidance recommends approximately seven seconds for a complete image-width pan under traditional 24 fps, 180° shutter conditions. It describes this as a starting point for controlling judder. [RED, Camera Panning Speed](https://www.red.com/red-101/camera-panning-speed)

[I] At 1920 pixels this is 274 px/s, or 11.4 px/frame at 24 fps. Apply the criterion to prominent stationary scene detail moving through the image.

[I] Use different budgets for an object the viewer must read and background movement.

| Motion | Starting recipe [I] | Suggested acceptance limit [I] |
|---|---|---|
| Product orbit | 20–40° over 4–6 s, lens 65–85 mm | 6–12°/s, projected hero-centre drift under 50 px/s |
| Turntable | 360° in 12–20 s | 18–30°/s during inspection, faster for stylized reveals |
| Dolly | Move 0.2–0.5 subject heights per second | Track closest foreground screen speed |
| Push-in | Fill fraction 0.55→0.75 over 3 s | Fractional image-size growth below 20%/s during reading |
| Truck | 0.5 subject heights over 3 s | Background detail near 0.14 frame widths/s |
| Crane | Rise 0.6 subject heights in 4 s | Elevation change below 10°/s |
| Dolly zoom | Distance 4→2 m, lens 70→35 mm over 3.5 s | Subject size drift below 2% |
| Whip | 70–110° over 0.35–0.55 s | Deliberate exception to reading limits. Reserve 0.4 s settling time |
| Follow | 0.15–0.35 s positional lag | Subject centre error under 8% frame width |
| Rack focus | 0.6–1.2 s with 0.25 s hold | Focus point reaches the named feature within 2% depth error |

[I] For a camera translating laterally with focal length \(f_{px}\), a point at depth \(z\) approximately moves:

\[
v_{px}=\frac{f_{px}v_x}{z}
\]

[I] With a 50 mm lens on a 36 mm gate at 1920 px, \(f_{px}=2666.7\). A 0.2 m/s truck produces approximately 267 px/s at 2 m and 1,067 px/s at 0.5 m. This is why a camera-speed limit in metres alone fails.

[I] For a dolly zoom preserving a fixed subject plane:

\[
f(t)=f_0\frac{d(t)}{d_0}
\]

[I] Compute this at every shutter sample. Validate the actual projected subject silhouette because a thick object changes perspective.

### 4.2 Shutter and blur

[I] Approximate shutter displacement:

\[
B_{px}=\frac{v_{px}}{\mathrm{fps}}\frac{\theta}{360}
\]

[I] Example: 600 px/s at 30 fps and 180° gives 10 pixels of blur.

| Use | Shutter [I] | Samples [I] |
|---|---:|---:|
| Static chart and hold | 0–90° | 1–4 |
| Talking head | 120–180° | 6–12 |
| Product | 90–150° | 8–16 |
| Ordinary cinematic movement | 180° | 8–16 |
| Fast flight | 90–144° | 12–24 |
| Whip transition | 180–270° | 16–32 |

[I] Select samples adaptively from estimated maximum blur length. A useful initial policy is `clamp(ceil(Bpx/1.5), 4, 32)`. Use a deterministic stratified shutter pattern. Apply blur before display transforms.

### 4.3 Easing, arcs and physical movement

[I] Use these functions in the evaluator:

\[
\mathrm{smooth}(u)=3u^2-2u^3
\]

\[
\mathrm{smoother}(u)=6u^5-15u^4+10u^3
\]

[I] The second function gives zero endpoint velocity and acceleration. It is useful for camera moves that must settle completely.

[I] For a damped spring, expose frequency and damping ratio directly. For \(0<\zeta<1\):

\[
x(t)=1-e^{-\zeta\omega t}
\left[
\cos(\omega_dt)+
\frac{\zeta}{\sqrt{1-\zeta^2}}\sin(\omega_dt)
\right]
\]

\[
\omega=2\pi f,\qquad \omega_d=\omega\sqrt{1-\zeta^2}
\]

| Use | Frequency [I] | Damping ratio [I] |
|---|---:|---:|
| Heavy product settle | 1.2 Hz | 0.85 |
| Logo overshoot | 1.8 Hz | 0.65 |
| UI callout | 2.8 Hz | 0.8 |
| Playful geometry | 2.2 Hz | 0.45 |
| Camera follow | 0.8–1.5 Hz | 1.0, critically damped branch |

[I] Compute a new analytic response from the initial position and velocity at each key change. For arbitrary moving targets, use a precomputed curve or deterministic convolution over the target history.

**[I] Arcs and overlap**

- Add a control point displaced 5–15% of travel distance perpendicular to a straight path.
- Lead a reach with the chest by 60–100 ms, upper arm by 40–70 ms and wrist by 20–50 ms.
- Delay loose decorative parts by 50–150 ms.
- Settle a rotated product through approximately 3–7° of overshoot.
- Use a 5–10% anticipatory motion for 0.15–0.3 s before a prominent movement.
- Offset consecutive letters by 30–65 ms.
- Offset repeated chart elements by 120–250 ms.

[I] For volume-preserving stretch along Y, use:

\[
S=(1/\sqrt{k},\,k,\,1/\sqrt{k})
\]

[I] At \(k=1.25\), X and Z become 0.8944. Keep the contact point fixed. Apply a deformation cage for a flexible object. Avoid stretching an industrial product unless the design explicitly calls for it.

### 4.4 Rotation and path constraints

[P] glTF specifies quaternion animation and normalized interpolation requirements. [glTF animation specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#animations)

[P] Shoemake's foundational quaternion interpolation paper describes spherical interpolation for rotational animation. [Animating Rotation with Quaternion Curves, SIGGRAPH 1985](https://doi.org/10.1145/325334.325242)

[I] Implementation rules:

1. Normalize all key quaternions.
2. For shortest-path interpolation, negate the next quaternion if the dot product is negative.
3. Evaluate `slerp(q0,q1,ease(u))`.
4. Use spherical cubic interpolation for continuous angular velocity where required.
5. Preserve an explicit spin axis and signed accumulated angle for intentional multiple revolutions.
6. Subdivide authored spins into intervals below 180° when exporting to an ordinary shortest-path representation.

[I] Start and end orientations alone cannot distinguish a stationary object from an intentional 360° spin.

[I] A look-at constraint needs a forward direction, an up reference, a roll policy and a pole fallback. When forward and up become nearly parallel, use an authored fallback axis or a precomputed continuous orientation frame.

[I] For spline follow:

- Construct an adaptive arc-length lookup table.
- Refine until chord error is below 0.1 mm for product paths or 1 mm for room-scale paths.
- Map eased travel distance back to the curve parameter.
- Use parallel-transport frames to prevent unintended twist.
- Add authored banking independently.
- Cache the frame field by path revision.

[I] On a parent switch at time \(t_s\), preserve world-space pose:

\[
L_{\text{new}}(t_s)=W_{\text{new parent}}(t_s)^{-1}W_{\text{child}}(t_s)
\]

[I] Compute and store this offset during edit compilation. Detect shear caused by non-uniform parent scale. Preserve affine matrices when necessary or expose the incompatibility.

### 4.5 Characters without a DCC application

#### Packages

| Package | Verified information |
|---|---|
| [D] [`three` r188](https://github.com/mrdoob/three.js/releases) | Release page lists r188. [MIT licence](https://raw.githubusercontent.com/mrdoob/three.js/r188/LICENSE). Can be used for skeletal processing without adopting its renderer. |
| [D] [`@pixiv/three-vrm` 3.7.0](https://github.com/pixiv/three-vrm/releases) | Release page lists v3.7.0. [MIT repository](https://github.com/pixiv/three-vrm). |
| [D] [`three/addons/animation/CCDIKSolver.js`](https://threejs.org/docs/pages/CCDIKSolver.html) | CCD skeletal IK. Configurable target, effector, links, iterations and joint limitations. Part of Three.js. |
| [D] [`IK.ts`, repository version 1.3.4](https://github.com/minitoine/IK.ts/blob/master/package.json) | TypeScript/JavaScript FABRIK implementation. [MIT repository](https://github.com/minitoine/IK.ts). |
| [D] [Rhubarb Lip Sync 1.14.0](https://github.com/DanielSWolf/rhubarb-lip-sync/releases) | Offline command-line mouth-cue extraction. [MIT and dependency notices](https://raw.githubusercontent.com/DanielSWolf/rhubarb-lip-sync/master/LICENSE.md). |

[I] Check the actual peer-dependency ranges before selecting a single shared Three.js installation. I verified the release listings, not a running integration of those versions.

#### Bone naming

[D] VRM 1.0 defines standardized humanoid bone roles and parent relationships. [VRM humanoid specification](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/humanoid.md)

[D] The three-vrm repository provides a JavaScript Mixamo animation conversion example using `getNormalizedBoneNode()`. [Source](https://github.com/pixiv/three-vrm/blob/dev/packages/three-vrm/examples/humanoidAnimation/loadMixamoAnimation.js)

[I] Canonical mapping for common Mixamo rigs:

| VRM role | Typical Mixamo name |
|---|---|
| `hips` | `mixamorigHips` |
| `spine` | `mixamorigSpine` |
| `chest` | `mixamorigSpine1` |
| `upperChest` | `mixamorigSpine2` |
| `neck` | `mixamorigNeck` |
| `head` | `mixamorigHead` |
| `leftShoulder` | `mixamorigLeftShoulder` |
| `leftUpperArm` | `mixamorigLeftArm` |
| `leftLowerArm` | `mixamorigLeftForeArm` |
| `leftHand` | `mixamorigLeftHand` |
| `leftUpperLeg` | `mixamorigLeftUpLeg` |
| `leftLowerLeg` | `mixamorigLeftLeg` |
| `leftFoot` | `mixamorigLeftFoot` |
| `leftToes` | `mixamorigLeftToeBase` |

[I] Mirror left/right names. Strip optional namespace punctuation such as `mixamorig:`. Require explicit confirmation for ambiguous bones. Preserve twist bones and distribute twist as a separate optional operation.

#### Retargeting

[D] Three.js r188 provides `retargetClip(target, source, clip, options)` in `SkeletonUtils.js`. [r188 source code](https://raw.githubusercontent.com/mrdoob/three.js/r188/examples/jsm/utils/SkeletonUtils.js)

[I] A practical JavaScript integration:

```ts
import { retargetClip } from
  'three/addons/utils/SkeletonUtils.js';

const clip = retargetClip(
  targetSkinnedMesh,
  sourceSkinnedMesh,
  sourceClip,
  {
    names: targetToSourceNames,
    hip: 'mixamorigHips',
    fps: 60,
    scale: targetLegLength / sourceLegLength,
    preserveBonePositions: true
  }
);
```

[I] Treat this as a starting adapter. Test the target/source naming direction, source rest pose, hip name and root-motion policy per importer. For VRM, prefer normalized humanoid-space conversion and then bake your own canonical representation.

[I] Rest-pose-aware retargeting procedure:

1. Obtain source and target bind poses.
2. Convert source rotation to a rest-relative delta.
3. Transform that delta into the target anatomical basis.
4. Apply it to the target rest rotation.
5. Transfer hip displacement scaled by leg length.
6. Preserve target bone lengths.
7. Recover planted feet and hand contacts through IK.
8. Validate joint limits and reachability.
9. Bake at 60–120 Hz with explicit contact markers.

[I] For an anatomical basis conversion \(C\):

\[
\Delta q_s=q_{s,rest}^{-1}q_s,\quad
q_t=q_{t,rest}C\Delta q_s C^{-1}
\]

[I] The basis must be defined consistently per joint. Merely copying the source local quaternion often produces incorrect shoulder, elbow and wrist orientation.

#### IK

[P] FABRIK is a forward/backward position-based IK algorithm. [Aristidou and Lasenby, Graphical Models, 2011](https://doi.org/10.1016/j.gmod.2011.05.003)

[I] Use analytic two-bone IK for arms and legs, FABRIK for long flexible chains, CCD for general constrained chains and secondary adjustments.

| Setting | Starting value [I] |
|---|---:|
| Two-bone reach clamp | 99.8% of summed segment lengths |
| Near-straight pole threshold | 2° |
| CCD iterations | 8 preview, 20 final |
| FABRIK iterations | 8–16 |
| Hand positional tolerance | 3–8 mm |
| Planted foot tolerance | 1–3 mm |
| IK transition blend | 80–160 ms |

[I] Give each solver explicit `target`, `pole`, `weight`, `space`, `limits`, `stretch`, `priority` and `residual` fields. Preserve a small elbow/knee bend to avoid unstable fully extended limbs.

### 4.6 Procedural walking

[I] A useful starting profile for an approximately 1.7 m adult avatar:

| Parameter | Value [I] |
|---|---:|
| Walking speed | 1.25 m/s |
| Cadence | 110 steps/min |
| Step duration | 0.545 s |
| Stride duration | 1.091 s |
| Step length | 0.682 m |
| Stance fraction | 60% of stride |
| Swing fraction | 40% |
| Foot clearance | 45–75 mm |
| Step width | 0.12–0.18 m |
| Pelvis vertical excursion | 25–45 mm |
| Pelvis yaw amplitude | 5–8° |
| Arm swing amplitude | 15–25° |

[I] Define:

\[
p_L=\operatorname{fract}(t/T),\qquad
p_R=\operatorname{fract}(t/T+0.5)
\]

[I] During stance, keep the chosen foot contact anchor fixed in world space. During swing, move the foot between consecutive world-space footprints using smootherstep horizontally and \(4hu(1-u)\) vertically.

[I] Generate footprints along the walking path first. Then solve pelvis position and leg IK. The foot trajectory is a consequence of the path and contacts. For reliable seeking, bake the footprints, contact intervals and pelvis solution.

[I] For ramps or stairs, raycast each future footprint, fit the sole to the contact plane, reject unreachable placements and shorten the step before solving the leg.

### 4.7 Faces, visemes, blinks and eyes

[D] ARKit exposes facial blend-shape coefficients through `ARFaceAnchor.BlendShapeLocation`. [Apple documentation](https://developer.apple.com/documentation/arkit/arfaceanchor/blendshapelocation)

[D] VRM 1.0 defines expression presets and expression override behaviour. [VRM expression specification](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/expressions.md)

[I] Maintain an internal 52-channel ARKit-compatible vocabulary. Verify the mappings exposed by the specific character asset.

| Group | Channels, with L/R expanding to two channels |
|---|---|
| Brows, 5 | `browDownL/R`, `browInnerUp`, `browOuterUpL/R` |
| Cheeks, 3 | `cheekPuff`, `cheekSquintL/R` |
| Eyes, 14 | `eyeBlinkL/R`, `eyeLookDownL/R`, `eyeLookInL/R`, `eyeLookOutL/R`, `eyeLookUpL/R`, `eyeSquintL/R`, `eyeWideL/R` |
| Jaw, 4 | `jawForward`, `jawLeft`, `jawOpen`, `jawRight` |
| Mouth, 23 | `mouthClose`, `mouthDimpleL/R`, `mouthFrownL/R`, `mouthFunnel`, `mouthLeft`, `mouthLowerDownL/R`, `mouthPressL/R`, `mouthPucker`, `mouthRight`, `mouthRollLower`, `mouthRollUpper`, `mouthShrugLower`, `mouthShrugUpper`, `mouthSmileL/R`, `mouthStretchL/R`, `mouthUpperUpL/R` |
| Nose, 2 | `noseSneerL/R` |
| Tongue, 1 | `tongueOut` |

[I] Store canonical full names such as `eyeBlinkLeft`. The abbreviations above are for compact display.

[D] Rhubarb supports mouth shapes A–F plus extended G, H and X, recognized timing and JSON output. [Rhubarb documentation](https://github.com/DanielSWolf/rhubarb-lip-sync)

```bash
rhubarb -r pocketSphinx -f json \
  --extendedShapes GHX \
  --dialogFile dialogue.txt \
  -o mouth.json voice.wav
```

[D] Use the phonetic recognizer option for language-agnostic recognition when appropriate. Its accuracy must be assessed for the recording. [Recognizer documentation](https://github.com/DanielSWolf/rhubarb-lip-sync#recognizers)

[I] Approximate Rhubarb-to-VRM fallback:

| Cue | VRM mix [I] |
|---|---|
| X | Neutral |
| A | Closed lips, jaw 0 |
| B | `ih` 0.3 |
| C | `ih` 0.65 + `aa` 0.2 |
| D | `aa` 0.95 |
| E | `oh` 0.7 |
| F | `ou` 0.9 |
| G | Custom lower-lip bite if available, otherwise `ih` 0.25 |
| H | Custom tongue raise if available, otherwise `aa` 0.3 |

[I] Prefer custom mouth shapes for consonants. A five-vowel avatar cannot faithfully reproduce all articulation.

[I] Face timing defaults:

- Crossfade mouth cues over 40–80 ms.
- Anticipate a strongly rounded vowel by 30–60 ms.
- Preserve closed-lip consonants for at least one delivery frame.
- Blink by closing for 50–80 ms, holding for 15–35 ms and reopening for 80–140 ms.
- Seed irregular blink intervals between 2 and 5 s, then edit around speech beats.
- Eye darts of 1–5° over 35–80 ms.
- Lead a head turn with the eyes by 70–130 ms.
- Delay the torso by a further 100–200 ms.

[I] Compose emotion, speech, blink and gaze in separate channels with explicit conflict masks. Preserve the resulting facial curves for manual editing.

### 4.8 Motion sources and commercial films

**[D] Check the exact checkpoint and dataset terms independently.** These are findings from the linked terms, not a legal clearance opinion for a particular release.

| Source | Verified terms | Commercial film recommendation [I] |
|---|---|---|
| [D] [CMU Graphics Lab Motion Capture Database](https://mocap.cs.cmu.edu/) | The database states that motions are free for all uses. [Information](https://mocap.cs.cmu.edu/info.php) | Strong starting source. Retain the source notice and check redistribution terms before shipping raw clips in an asset library. |
| [D] [Ubisoft LaFAN1](https://github.com/ubisoft/ubisoft-laforge-animation-dataset) | **CC BY-NC-ND 4.0**. | Exclude from the default commercial motion library. |
| [D] [NVIDIA Kimodo-SOMA-RP-v1](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1) | **NVIDIA Open Model License**. Model card explicitly describes commercial readiness. Outputs root translation and 30 joint rotation matrices per frame. | Candidate for commercial text-to-motion generation. Retarget and remove skating. |
| [D] [NVIDIA Kimodo-G1-RP-v1](https://huggingface.co/nvidia/Kimodo-G1-RP-v1) | **NVIDIA Open Model License**, commercial-ready model card. | Candidate for compatible robotic motion. Requires retargeting for human characters. |
| [D] [NVIDIA Kimodo-SMPLX-RP-v1](https://huggingface.co/nvidia/Kimodo-SMPLX-RP-v1) | **NVIDIA Internal Scientific Research and Development Model License**. Card states non-commercial research only. | Exclude from commercial generation. |
| [D] [Tencent HY-Motion 1.0](https://raw.githubusercontent.com/Tencent-Hunyuan/HY-Motion-1.0/master/License.txt) | **Tencent HY-Motion 1.0 Community License Agreement**. Excludes EU, UK and South Korea. Restricts use and display of outputs outside its territory. Additional licensing threshold above 1 million applicable monthly active users. | Unsuitable as the default for worldwide film delivery. |
| [D] [Rhubarb Lip Sync](https://raw.githubusercontent.com/DanielSWolf/rhubarb-lip-sync/master/LICENSE.md) | MIT, with third-party notices. Its licence explanation says generated lip-sync data belongs to the user. | Suitable offline speech-timing candidate, subject to rights in the input recording. |

[D] The NVIDIA Open Model License allows commercial use and NVIDIA disclaims ownership of generated outputs. Check distribution obligations when embedding models or derivatives. [Full licence](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/)

[I] I could not verify current commercial rights for every commonly suggested motion source, particularly arbitrary Mixamo downloads, AMASS-derived datasets, HumanML3D-derived checkpoints, MotionGPT variants and SMPL-family body-model dependencies. Do not classify those as commercially cleared on the strength of a permissive repository licence.

[I] Maintain a manifest containing `codeLicense`, `weightsLicense`, `datasetLicense`, `bodyModelLicense`, `outputTerms`, `territories`, `attribution`, `releaseURL`, `revision` and `verifiedAt`. Require an explicit commercial-use decision per asset and checkpoint.

[I] Generate motion offline and import editable curves. Running a text-to-motion model during frame evaluation would undermine the pure-function rendering model and substantially raise the minimum hardware requirement.

---

## 5. How an agent proves a shot works

### 5.1 Required pictures

[I] Implement named diagnostic views through the existing `look` tool.

| View | Output | Detects |
|---|---|---|
| Beauty | Final colour-managed frame | Composition, hierarchy and style |
| Clay | Uniform diffuse grey, original lights | Form, bevels and shadow quality |
| Neutral clay | Uniform geometry and neutral lights | Geometry independent of authored lighting |
| Wire | Visible edges, optional hidden-line mode | Tessellation, face structure and bevel failures |
| Depth | Linear camera distance with labelled scale | Incorrect depth ordering, clipping and separation |
| Normals | World or view-space RGB | Inverted faces and smoothing discontinuities |
| Instance ID | Stable categorical object colours | Incorrect hierarchy, visibility and selection |
| Part ID | Material and semantic part segmentation | Callout targets and material assignments |
| UV checker | Numbered squares | Stretch and texture seams |
| Direct diffuse | Linear illumination | Light placement and falloff |
| Specular only | Specular contribution | Reflections and material separation |
| Key/fill/rim solo | Separate light-group images | Lighting ratios |
| Overexposure | Threshold overlay | Clipped highlights and lost detail |
| Collision | Intersections and witness normals | Penetration and support |
| Skeleton | Bones, joint limits, poles, footprints | IK, retargeting and skating |
| Motion trails | Projected and world trajectories | Arcs, speed changes and reversals |
| Before/after | Same camera, same time, old/new revision | Unintentional changes |
| Difference | Linear absolute difference plus gain | Subtle unintended edits |

[I] Default contact sheet:

- Nine frames at normalized times `0, .125, .25, .375, .5, .625, .75, .875, 1`.
- Each tile 384×216.
- Render the final valid frame for the last timestamp.
- Add exact key times, speed extrema, collisions and occlusion transitions as a second sheet.
- Provide individual 960×540 crops when the agent requests detail.

[I] Default spatial sheet:

1. Production camera.
2. Perspective view at +35° azimuth.
3. Perspective view at −35°.
4. Orthographic front.
5. Orthographic side.
6. Orthographic top with camera path and frusta.

[I] The top view should draw near/far bounds, FOV wedges, focal targets, obstacle outlines, floor contacts and camera poses every 0.5 s. Use a real metric grid.

### 5.2 Projected geometry

[I] For each vertex \(p\):

\[
c=PVM[p_x,p_y,p_z,1]^T
\]

\[
x_{px}=W(0.5+0.5c_x/c_w)
\]

\[
y_{px}=H(0.5-0.5c_y/c_w)
\]

[I] Clip before dividing by \(w\). An object crossing the near plane cannot be measured reliably by projecting eight corners and discarding points behind the camera.

[I] Offer three accuracy tiers:

| Tier | Algorithm | Cost [I] |
|---|---|---|
| Bounds | Clip and project transformed bounding box | Approximately constant per object |
| Hull | Clip and project convex hull or extremal geometry | \(O(V_h)\) |
| Visible | Reduce the rendered object-ID map | \(O(WH)\) per image, independent of number of requested IDs after rasterization |

[I] Return both `projectedBounds` and `visibleBounds`. The first describes what should fit in the frame. The second describes what the viewer actually sees.

### 5.3 Visibility and occlusion

[I] For object \(i\):

\[
V_i=\frac{A_{\text{visible},i}}{A_{\text{solo in frame},i}}
\]

\[
O_i=1-V_i
\]

[I] Render a full-scene ID map. For exact hidden-area estimates, render queried objects separately with self-depth testing under the same camera. Compare pixel counts.

[I] Also compute:

\[
C_i=1-\frac{A_{\text{solo in frame},i}}
{A_{\text{solo unclipped},i}}
\]

[I] `C` measures framing loss and `O` measures obstruction. Return `undefined` for an empty denominator, with an explicit reason.

[I] For ordinary opaque geometry, this is approximately one scene pass plus one reduced-resolution isolated pass per queried object. Batch the most important objects first. For glass, hair and particles, report depth-blocking, alpha-weighted coverage and transmittance separately.

### 5.4 Speed, rotation and discontinuity

[I] Estimate central-difference projected velocity:

\[
v(t)=\frac{p(t+\Delta t)-p(t-\Delta t)}{2\Delta t}
\]

[I] Query multiple tracked points such as corners and facial landmarks. A rotating title can have a stationary centre and rapidly moving extremities.

[I] Quaternion angular speed:

\[
\omega=\frac{2\arccos(\mathrm{clamp}(|q_0\cdot q_1|,0,1))}{\Delta t}
\]

[I] Convert to degrees per second. Evaluate unwrapped rotation tracks directly or subdivide to prevent aliasing of fast spins.

[I] Track velocity, acceleration, jerk, blur length and one-frame jumps. Around cuts, reset temporal checks according to explicitly declared discontinuities.

### 5.5 Contact and penetration

[I] Use a hierarchy of increasingly accurate tests:

1. World-space AABB broad phase.
2. Oriented boxes and primitive distance queries.
3. Convex GJK distance and EPA penetration where appropriate.
4. BVH triangle queries for selected mesh pairs.
5. Signed-distance or winding-based tests for sufficiently well-formed closed meshes.

[I] AABB overlap is a candidate list. Return the actual witness points, separating normal, penetration depth and responsible part IDs for confirmed contacts.

[I] Mark open surfaces, non-manifold meshes and ambiguous interior tests as uncertain. Avoid reporting precise signed penetration when the source geometry has no reliable interior.

[I] For a stable resting object, calculate the support polygon in the ground plane and check whether the projected centre of mass lies within it. Use the declared or estimated mass model and expose that confidence.

### 5.6 Foot sliding

[I] Capture a world-space heel or toe reference point at contact onset:

\[
s_{\max}=\max_{t\in[t_a,t_b]} \|
\Pi_{\text{ground}}(p(t)-p(t_a))
\|
\]

[I] Evaluate heel and toe separately. A legitimate heel lift rotates about the toe and should not be counted as sliding of the planted toe.

[I] Suggested warning thresholds:

- Sole-ground separation above 5 mm for more than two frames during plant.
- Penetration above 3 mm.
- Planted-point displacement above 5 mm.
- Average lateral contact velocity above 20 mm/s.
- Any unexplained contact transition during a stationary hold.

### 5.7 Lighting and exposure

[I] Measure on a specified region such as face skin, product front or a hidden diffuse calibration card.

\[
R=\frac{\mathrm{median}(Y_{\text{key}})}
{\max(\epsilon,\mathrm{median}(Y_{\text{fill}}))}
\]

\[
\Delta EV=\log_2 R
\]

[I] Use identical geometry, exposure, sampling and BRDF for the solo light passes. Compare diffuse illumination separately from specular and emission.

[I] A 2:1 key-to-fill contribution equals 1 EV. A 4:1 contribution equals 2 EV. The combined lit-side to shadow-side ratio differs when both sides receive fill.

[I] For a linear sRGB/Rec.709 working space:

\[
Y=0.2126R+0.7152G+0.0722B
\]

[I] If the compositor uses another RGB space, derive coefficients from its colour matrix.

[I] Return:

- Linear `Y` percentiles P1, P5, P50, P95, P99 and P99.9.
- Fraction of scene-linear negative, NaN and infinite values.
- Display-referred clipped pixels after the output transform.
- Subject-specific clipped pixels.
- Highlight area, centroid and continuity.
- Frame-to-frame exposure change in EV.

[I] A value above 1 in RGBA16F can represent a valid highlight. Test clipping at the output transform.

### 5.8 Acceptance profile

[P] WCAG 2.2 specifies 4.5:1 contrast for ordinary text and 3:1 for qualifying large text under its accessibility criteria. These are useful reference values for graphic overlays. [WCAG 2.2, criterion 1.4.3](https://www.w3.org/TR/WCAG22/#contrast-minimum)

[B] RED's seven-second guidance provides the practitioner basis for the general pan-speed limit. [RED](https://www.red.com/red-101/camera-panning-speed)

[I] The following remaining thresholds are proposed production defaults. They have no universal cinematic-standard status.

| Check | Initial threshold [I] |
|---|---:|
| Required title safe margin | 5% on each edge |
| Product safe margin | 4% |
| Hero visibility during hold | ≥98% |
| Required text glyph visibility | ≥99.5% |
| Callout anchor error | ≤1 px |
| Callout separation | ≥12 px |
| Informational cap height at 1080p | ≥28 px |
| Secondary caption cap height at 1080p | ≥22 px |
| Main title cap height at 1080p | ≥54 px |
| Text contrast | ≥4.5:1 by default |
| Blur during critical reading | ≤2 px or 8% of cap height |
| Readable moving title speed | ≤0.08 frame widths/s |
| General steady-pan warning | >0.143 frame widths/s |
| Unintended horizon roll | >0.5° |
| Subject framing error | >2% of frame axis |
| Eye-line error from requested position | >2% frame height |
| Look room | ≥10% frame width beyond facing-side silhouette |
| Product support gap | ≤0.5 mm |
| Character support gap | ≤5 mm |
| Unapproved product penetration | ≤0.25 mm |
| Camera clearance from solid geometry | ≥0.05 m or shot-specific |
| Unintended displayed clipping in hero | <0.1% |
| Unexpected exposure change | <0.1 EV/frame |
| Static hold movement | <0.5 px/frame |
| Unexpected non-finite values | 0 |

[I] Scale pixel thresholds with delivery resolution. For text after perspective, project the actual glyph cap-line and baseline at multiple locations and measure the smallest perpendicular separation. Use actual glyph coverage to test legibility over varying backgrounds.

[I] Offer per-shot profiles such as `product`, `data`, `dialogue`, `action` and `abstract`. A deliberate Dutch angle, whip pan or partially visible silhouette should carry a scoped exception with a time range.

### 5.9 Temporal coverage and cost

[I] A nine-frame contact sheet supplies visual evidence. It cannot establish that every frame is valid.

Use four levels:

| Level | Evaluation [I] |
|---|---|
| Draft | 9–16 selected times, analytic bounds and thumbnails |
| Motion | Every delivery frame, analytic transform checks, 5–10 Hz ID images |
| Final | Every delivery frame for required checks, full-resolution verification at worst cases |
| Critical | Adaptive subframe checks or swept continuous collision tests, including shutter intervals |

[I] For a 10 s, 30 fps shot with 100 objects:

- 300 delivered frames.
- 30,000 object/frame combinations.
- Eight corners per box give 240,000 projected points.
- A 480×270 ID map contains 129,600 pixels.
- At 10 Hz, scanning 100 such maps processes 12.96 million pixels.
- At 4 bytes/pixel, the raw maps amount to approximately 51.8 MB over the shot.

[I] These are work-volume calculations. GPU milliseconds depend on geometry, overdraw, backend and hardware.

[I] Memory at 1920×1080:

| Buffer | Size |
|---|---:|
| RGBA16F | 15.82 MiB |
| RGBA8 ID | 7.91 MiB |
| 32-bit depth | 7.91 MiB |
| RG16F motion | 7.91 MiB |
| RGBA16F normals | 15.82 MiB |
| Combined | 55.37 MiB |

[I] At UHD the same set consumes approximately 221.5 MiB before multisampling, shadows, reflection probes and intermediate buffers. On Vega 8, allocate diagnostic attachments only when requested.

[P] WebGL 2 exposes readback, buffer objects, synchronization and multiple render targets. [WebGL 2 specification](https://registry.khronos.org/webgl/specs/latest/2.0/)

[I] Use `PIXEL_PACK_BUFFER`, `readPixels`, `fenceSync`, `clientWaitSync` and `getBufferSubData` with a small readback ring. Avoid synchronously reading every diagnostic attachment after every frame.

[I] For assertions, return the measurement method and evidence coverage:

```json
{
  "status": "fail",
  "check": "portText.anchorError",
  "revision": 184,
  "method": "projected-anchor-vs-leader",
  "coverage": {
    "frames": 300,
    "subframes": 0,
    "resolution": [1920, 1080]
  },
  "worst": {
    "frame": 142,
    "time": 4.733333,
    "valuePx": 5.7,
    "limitPx": 1,
    "anchorPx": [816.2, 703.4],
    "leaderPx": [821.9, 703.4]
  },
  "affectedFrames": [[139, 147]],
  "evidence": "look:proof-184-07"
}
```

[I] Use `pass`, `fail`, `unknown` and `notApplicable`. Missing geometry, absent light contributions or exhausted query budgets should produce `unknown`.

---

## 6. Shared control with a person

### 6.1 A click is a scene-space annotation

[I] A person should be able to click a surface at a paused timestamp and say “put the highlight here”, “attach this label here” or “make this edge softer”.

[I] Picking procedure:

1. Record timeline time, camera ID, viewport transform, film revision and active take.
2. Map the pointer through the viewer's pan, zoom and letterboxing.
3. Read the object-ID and part-ID pixel.
4. Unproject the pixel into a camera ray.
5. Intersect the selected object's evaluated triangle BVH.
6. Return triangle index, barycentric coordinates, UV, normal, tangent, world point and local point.
7. Resolve the nearest named semantic anchor.
8. Store the annotation as an editable film reference.

[I] Example `talk` payload:

```json
{
  "op": "point",
  "text": "Put the end of the leader here",
  "revision": 184,
  "take": "product-B",
  "time": 2.4,
  "frame": 72,
  "camera": "cam",
  "screenPx": [1134, 462],
  "hit": {
    "node": "product",
    "part": "cap",
    "mesh": "capMesh",
    "triangle": 824,
    "barycentric": [0.22, 0.31, 0.47],
    "uv": [0.63, 0.29],
    "worldPoint": [0.034, 0.214, 0.029],
    "localPoint": [0.034, 0.009, 0.029],
    "normal": [0.76, 0, 0.65],
    "tangent": [-0.65, 0, 0.76],
    "rayDirection": [0.09, -0.13, -0.987],
    "nearestAnchor": "cap.frontRim",
    "topologyRevision": 7
  }
}
```

[I] For a deforming character, retain the bind-mesh triangle and barycentric coordinates. Reconstruct the attachment from the three deformed vertices at each sample. This supports clothing badges, facial markings and annotations.

[I] For regenerated geometry, prefer stable semantic feature references such as `logo.glyph[2].outerBevel` or `box.face.front`. If topology changes, rebind using semantic part, local UV, position and normal. Report low-confidence matches instead of silently attaching to the wrong surface.

[I] Provide a hit stack for glass, hair, occluders and overlapping transparent layers. Support cycling through hits and selecting the visible material separately from the underlying object.

### 6.2 Handles

[I] Every agent-facing operation should have an equivalent manual control.

| Domain | Manual control [I] |
|---|---|
| Transform | Translate, rotate, scale, pivot, local/world/parent/screen axes |
| Geometry | Dimensions, radius, bevel, depth, path points, extrusion direction |
| Relations | Support plane, spacing arrow, alignment guides, constraint strength |
| Camera | Dolly, orbit, truck, lens, sensor shift, focus plane, safe frame |
| Lighting | Direction handle, area-light rectangle, target, brightness and colour |
| Materials | Presets, roughness, IOR, texture transforms, per-face assignment |
| Character | IK goals, pole targets, FK rotation, foot pins, facial sliders |
| Animation | Keys, curves, tangents, timing, amplitude, phase, path and banking |
| Procedural | Count, distribution, falloff volumes, seeds, per-instance overrides |
| Physics | Collider display, mass, gravity, initial velocity, bake range |
| Callouts | Surface endpoint, screen label position, leader elbows |

### 6.3 Locks, takes and conflicts

[I] Use property-level ownership and optimistic transactions.

```json
{
  "op": "lock",
  "targets": [
    "cam.lensMm",
    "host.expression.happy",
    "product.materials.body.color"
  ],
  "owner": "human",
  "mode": "hard"
}
```

[I] Offer three modes:

- `hard` prevents the agent or solver from changing a property.
- `soft` allows alternatives in a separate take.
- `protectResult` constrains the derived result, such as projected logo width, while allowing upstream changes.

[I] A person dragging a handle acquires temporary ownership of the affected properties. The agent can continue modifying independent parts. An overlapping patch returns a conflict containing the changed paths and current revision.

[I] Takes are sparse overrides on a base film revision.

```json
{
  "op": "createTake",
  "id": "lighting-warmer",
  "baseRevision": 184,
  "scope": ["lighting", "grade"],
  "inheritAnimation": true
}
```

[I] Provide A/B viewing, side-by-side frames, differences, selective merge and one-step undo for a complete agent transaction.

[I] The person should always be able to:

- Disable, edit or remove every relation.
- Convert solved controls to editable keys.
- Replace a generator with its realized geometry.
- Reassign materials and imported parts.
- Rebind surface anchors.
- Edit motion curves and contact intervals.
- Recompute or discard simulation caches.
- Modify camera, lighting, timing and every output layer.
- Recover the original source and procedural settings after a bake.

---

## 7. Rasterizer style recipes

[P] The material vocabulary below follows glTF metallic-roughness and related Khronos extensions where applicable. [Khronos material extensions](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos)

[I] The following are proposed starting presets. They require calibration against your rasterizer's BRDF, light integration, colour management and output transform.

### 7.1 Common notation

[I] Let `H` equal the subject bounding-box height.

- Coordinates are subject-centred and camera-relative.
- Azimuth 0° is towards the camera. Positive is camera-right.
- Elevation is above the horizontal.
- `A(az,el,size,power)` is a square area light at distance `3H`, aimed at the subject.
- `size` is the side dimension in units of H.
- `power` is relative incident illuminance at the subject centre.
- `S` is a rectangular strip light with dimensions supplied in H.
- `D` is a directional light.
- The primary key is normalized to 1, approximately 1,000 lux for presets needing a physical reference.
- Exposure is calibrated using an 18% diffuse card.
- Material shorthand uses `r` roughness, `m` metallic, `T` transmission, `a` anisotropy.
- All background colours are sRGB inputs.

### 7.2 Materials, lights and cameras

| Style | Material [I] | Lights [I] | Background and camera [I] |
|---|---|---|---|
| **Clay** | `#D99A7E`, m0, r0.82, IOR1.45, optional fine bump 0.2 mm | A(−40,50,2.5,1), A(40,15,3,0.42), A(145,45,1.5,0.45) | `#F1EAE1`, 65 mm, elevation 15°, 72% fill |
| **Glossy plastic** | `#2458DB`, m0, r0.22, IOR1.49, coat0.45, coatR0.12 | A(−45,40,1.8,1), A(35,20,2,0.25), S(140,25,0.3×2.5,0.9) | `#DCE4EF`, 80 mm, elevation 8° |
| **Clear glass** | `#F6FDFF`, m0, r0.035, T1, IOR1.52, thickness from mesh, attenuation distance 2 m | S(−135,20,0.4×3,1), S(135,20,0.4×3,0.9), A(0,60,2,0.25) | `#E9EEF4`, 85 mm, elevation 6°, black side cards |
| **Frosted glass** | `#E3F5FF`, m0, r0.36, T0.92, IOR1.48, attenuation 0.4 m | A(160,30,2,1), A(−35,45,2.5,0.65), A(45,10,2,0.2) | `#CBD9E8`, 75 mm, elevation 12° |
| **Brushed metal** | `#BFC4C9`, m1, r0.32, a0.78, tangent along machining direction | S(−55,35,0.35×3,1), S(65,20,0.5×3,0.6), A(150,45,2,0.45) | `#20242B`, 90 mm, elevation 10° |
| **Paper cut** | m0, r0.94, thickness 0.5–2 mm at tabletop scale, edge tint −8% | A(−40,55,1.2,1), A(30,15,3,0.3) | `#F7EAD8`, orthographic, elevation 70–90° |
| **Toon** | `#F56B42`, 3 diffuse bands, thresholds 0.28/0.65, r0.6 | D(−45,45,1), D(50,20,0.2), D(145,25,0.5) | `#F7F2D8`, 50 mm or orthographic |
| **Blueprint** | `#0B2A50`, unlit surfaces, `#8BEAFF` lines | Unlit line pass, optional A(−45,50,2,0.2) for faces | `#061C37`, orthographic front or axonometric |
| **Isometric** | m0, r0.65, palette-limited solids | A(−35,55,2,1), A(50,20,3,0.45), A(140,40,2,0.35) | `#EDF1F6`, orthographic, azimuth 45°, elevation 35.264° |
| **Neon** | `#28DFFF`, emissive multiplier 3–8, m0.15, r0.25 | Emissive contribution plus matched A(−45,25,1,0.25), A(135,30,1,0.4) | `#060817`, 35–55 mm |
| **Risograph** | Matte neutral input, r0.95, two ink colours `#E84052`, `#155BA5` | A(−35,50,2,1), A(50,15,3,0.35) | `#F4EBD7`, orthographic or 70 mm |
| **Halftone** | m0, r0.7, luminance-driven dot coverage | D(−45,40,1), D(55,20,0.25) | `#F5F1E8`, 50 mm |
| **Iridescent** | m0.15, r0.21, iridescence0.95, film IOR1.35, thickness 180–650 nm | A(−45,40,2,1), S(65,20,0.4×3,0.65), A(145,35,1.5,0.7) | `#181C2F`, 85 mm, elevation 8° |
| **Soft pastel product** | `#E9B6C8`, m0, r0.38, coat0.15, coatR0.25 | A(−35,45,3,1), A(40,20,3.5,0.55), A(145,35,2,0.45) | `#F4E7E3`, 70 mm, elevation 12°, 70% fill |

### 7.3 Post-processing and failure cases

| Style | Post-processing [I] | Most common mistake [I] |
|---|---|---|
| Clay | Contact AO radius 0.04H, strength 0.22, gentle contrast, grain 0.5% | Strong black cavity shading makes the material look dirty. |
| Glossy plastic | Soft highlight shoulder, bloom 0.03, small contact shadow | Point lights produce tiny spots and fail to describe curvature. |
| Clear glass | Refracted opaque-colour pyramid, Fresnel reflection, thickness-dependent absorption | Using alpha blending alone makes the product look like transparent paint. |
| Frosted glass | Roughness-dependent 6–24 px transmission blur at 1080p | Uniform screen blur leaks background colours across silhouettes. |
| Brushed metal | Anisotropic highlights, controlled dark reflection cards | Missing tangents or a featureless environment creates flat grey metal. |
| Paper cut | Layer shadow offsets 2–8 px, softness 3–12 px, paper grain 1% | Excessive depth or AO makes separate sheets resemble blocks. |
| Toon | Depth/normal/ID outlines 1.5–3 px at 1080p, optional stepped specular | Equal outline weight on every internal edge damages readability. |
| Blueprint | Visible lines 1.5 px, hidden lines dashed 0.75 px at 25% opacity, 40 px grid | Drawing every triangle edge obscures design intent. |
| Isometric | Low AO 0.15, 10–20 px soft contact shadow | Perspective convergence or inconsistent projected axes. |
| Neon | Linear bloom threshold 1.1, 6/18/48 px radii, total strength 0.2–0.45 | Bloom erases the bright core and nearby lettering. |
| Risograph | Two ink separations, 0.5–1.5 px registration offsets, 2–4% seeded grain | Regenerating noise independently every frame causes distracting flicker. |
| Halftone | 5–9 px cell pitch, 15°/45°/75° screens, derivative anti-aliasing | Unfiltered dots shimmer and create moiré. |
| Iridescent | Thin-film spectral approximation, restrained saturation and bloom | A static rainbow gradient fails to move with viewing angle. |
| Soft pastel product | Shallow S-curve, neutral whites, low bloom, 0.3% grain | Excessive fill eliminates contact and flattens the silhouette. |

### 7.4 Rasterization implementation details

[I] **Area lights.** A rasterizer can approximate rectangular emitters using linearly transformed cosines, sampled virtual sources or precomputed environment contributions.

[P] Linearly transformed cosines provide an established technique for polygonal area-light evaluation. [Heitz et al., SIGGRAPH 2016](https://doi.org/10.1145/2897824.2925895)

[I] Use a quality ladder:

- Integrated graphics: one shadowed key, two unshadowed fills, environment map, 1024² shadow.
- Standard: two shadowed lights, 2048² shadows, local reflection probe.
- High: additional shadowed lights, higher-resolution probes and stochastic soft-shadow accumulation.

[I] **Glass.** Render opaque scene colour and depth, generate a colour mip chain, then evaluate front/back surface thickness, Fresnel and refracted screen coordinates. Refract through the opaque scene where available. Use an environment probe for missing rays. Document limitations involving nested transparent objects, off-screen objects, multiple refractions and caustics.

[I] **Outlines.** Combine object-ID discontinuities, relative depth discontinuities and normal-angle discontinuities. Start with relative depth threshold 0.015 and normal threshold 30°. Render selected silhouettes more strongly than internal contours.

[I] **Reflections.** Use prefiltered environment maps, local box-corrected probes, planar reflections for a hero floor and optionally screen-space reflections. Make reflection source visible in diagnostic mode.

[I] **Dither and grain.** Give every noise operation an explicit coordinate system. Screen-locked noise resembles a print screen. Object-locked noise resembles a material. Time-varying noise resembles grain. Store that distinction in the film.

[I] **Determinism.** Use explicitly seeded sampling and fixed math order. Pixel-identical output across GPU vendors, drivers and SwiftShader is a separate requirement requiring empirical qualification. I found no basis for promising universal bitwise agreement for this WebGL2 pipeline.

---

## 8. The MCP surface

### 8.1 Extend the ten existing tools

[I] Keep the tool count unchanged. Give each tool a discriminated `op` field and a shared selection language.

| Tool | New operations [I] |
|---|---|
| `film` | `describe3d`, `hierarchy`, `resolve`, `evaluate`, `cameraState`, `dependencies`, `capabilities` |
| `edit` | `create3d`, `patch`, `relate`, `solve`, `extrude`, `bevel`, `clone`, `effect`, `material`, `light`, `camera`, `rig`, `ik`, `motion`, `simulate`, `bake`, `attach`, `reparent` |
| `look` | `views`, `contactSheet`, `passes`, `plan`, `frusta`, `trail`, `onion`, `crop`, `compare`, `difference` |
| `measure` | `bounds`, `distance`, `contact`, `visibility`, `projection`, `motion`, `lighting`, `exposure`, `pose`, `footSlide`, `framing`, `raycast` |
| `check` | `assert`, `profile`, `validateRig`, `validateGeometry`, `validateMaterial`, `sweep`, `regression`, `determinism` |
| `library` | `search3d`, `inspectAsset`, `generator`, `materialPreset`, `lightRig`, `motionClip`, `character`, `license` |
| `media` | `import3d`, `inspectMesh`, `convertUnits`, `extractMotion`, `lipSync`, `prepareTexture`, `deriveLOD`, `generateMotion` |
| `history` | `begin`, `commit`, `rollback`, `take`, `compare`, `merge`, `lock`, `unlock` |
| `export` | `testFrames`, `render3d`, `passes`, `geometry`, `animation`, `proofReport`, `validateOutput` |
| `talk` | `point`, `selection`, `annotation`, `intent`, `review`, `resolveAmbiguity` |

### 8.2 Concrete requests

#### `film` — discover the scene

[I]

```json
{
  "op": "describe3d",
  "scene": "hero",
  "time": 1.25,
  "include": [
    "hierarchy",
    "dimensions",
    "anchors",
    "materials",
    "relations",
    "locks",
    "camera"
  ],
  "depth": 3,
  "limit": 40
}
```

[I] Return stable IDs, local and world units, summarized dimensions, revisions and available actions. Avoid returning vertex arrays.

#### `library` — retrieve objects with constraints

[I]

```json
{
  "op": "search3d",
  "query": "minimal cylindrical speaker",
  "filters": {
    "heightM": [0.15, 0.3],
    "trianglesMax": 80000,
    "commercialUse": "verified",
    "requiredParts": ["body", "button"],
    "formats": ["glb", "gltf", "usd"]
  },
  "limit": 6
}
```

#### `media` — normalize an imported asset

[I]

```json
{
  "op": "import3d",
  "source": "media:42",
  "id": "speaker",
  "normalize": {
    "unit": "m",
    "up": "+Y",
    "front": "+Z",
    "heightM": 0.22,
    "pivot": "bottomCenter"
  },
  "derive": [
    "bounds",
    "semanticParts",
    "materialSlots",
    "collisionProxy",
    "thumbnail"
  ]
}
```

#### `edit` — one atomic scene transaction

[I]

```json
{
  "op": "batch",
  "baseRevision": 184,
  "take": "hero-A",
  "atomic": true,
  "operations": [
    {
      "op": "create3d",
      "id": "speaker",
      "asset": "library:speaker"
    },
    {
      "op": "relate",
      "type": "restsOn",
      "a": "speaker.base",
      "b": "plinth.top"
    },
    {
      "op": "camera",
      "id": "cam",
      "subject": "speaker",
      "shot": "productHero",
      "lensMm": 75,
      "fillY": 0.72
    },
    {
      "op": "light",
      "preset": "softProduct",
      "subject": "speaker"
    },
    {
      "op": "solve",
      "scope": ["speaker", "cam"],
      "maxIterations": 24
    }
  ]
}
```

[I] The result should contain changed paths, resulting revision, unsatisfied constraints, affected caches and estimated cost.

#### `look` — spatial verification

[I]

```json
{
  "op": "views",
  "scene": "hero",
  "time": 2.5,
  "views": [
    "camera",
    "front",
    "left",
    "topWithFrusta",
    "perspective35",
    "perspectiveMinus35"
  ],
  "pass": "clay",
  "tile": [384, 216],
  "overlays": ["ids", "bounds", "contacts", "metricGrid"]
}
```

#### `measure` — time-series data

[I]

```json
{
  "op": "motion",
  "nodes": ["speaker", "speaker.button", "cam"],
  "camera": "cam",
  "range": [0, 8],
  "sample": "everyFrame",
  "metrics": [
    "boundsPx",
    "visibleFraction",
    "screenSpeedPxS",
    "angularSpeedDegS",
    "cameraDistanceM"
  ],
  "reduce": ["min", "max", "p95", "worstTimes"],
  "worstCount": 5
}
```

#### `check` — enforce constraints

[I]

```json
{
  "op": "assert",
  "range": [1, 7],
  "sample": "everyFrame",
  "assertions": [
    {
      "expr": "speaker.visibleFraction >= 0.98",
      "severity": "error"
    },
    {
      "expr": "speaker.bounds.left >= 96",
      "severity": "error"
    },
    {
      "expr": "abs(contact(speaker,plinth).gapM) <= 0.0005",
      "severity": "error"
    },
    {
      "expr": "title.bottom < speaker.bounds.top - 20",
      "severity": "error"
    },
    {
      "expr": "cam.rollDeg.abs <= 0.5",
      "severity": "warning"
    }
  ],
  "return": "violationsAndWorstCases"
}
```

[I] Implement expressions as a small typed AST supporting arithmetic, comparisons, selectors, geometric functions and dimensional units. Impose evaluation budgets and forbid arbitrary code.

#### `history` — preserve alternatives

[I]

```json
{
  "op": "take",
  "action": "fork",
  "fromRevision": 185,
  "id": "hero-low-angle",
  "scope": ["cam", "lighting"]
}
```

#### `talk` — interpret a point

[I]

```json
{
  "op": "annotation",
  "selection": "pick:583",
  "intent": "attach",
  "instruction": "Move the charging label to this socket",
  "preserve": ["label.style", "label.screenPosition"]
}
```

#### `export` — proof and delivery

[I]

```json
{
  "op": "testFrames",
  "take": "hero-A",
  "frames": [0, 22, 59, 90, 147, 210, 239],
  "resolution": [1920, 1080],
  "quality": "final",
  "passes": ["beauty", "depth", "objectId"],
  "comparePreview": true,
  "include": ["renderStats", "assertions", "assetRevisions"]
}
```

### 8.3 Output limits

[I] Keep routine tool responses small enough for repeated agent inspection.

| Output | Default limit [I] |
|---|---:|
| Text JSON | 24 KiB |
| Large explicit inspection | 96 KiB |
| Hierarchy | 50 nodes, cursor pagination |
| Asset candidates | 6 |
| Material candidates | 8 |
| Contact-sheet tiles | 12 |
| Contact-sheet image | 1536×1024 |
| Individual diagnostic still | 960×540 |
| Requested detail crop | 1024×1024 |
| Full-resolution images | 2 per ordinary call |
| Time-series rows | 32 plus aggregates |
| Reported violations | 20 grouped intervals |
| Worst timestamps per metric | 5 |
| Collision pairs | 20 deepest, plus total |
| Mesh sample vertices | 32 unless explicitly requested |
| Agent edit batch | 64 operations |
| Candidate camera solves | 8 by default |

[I] Store larger outputs under immutable result handles. Follow-up requests should accept `resultId`, `cursor`, `node`, `range`, `crop` and `detail`.

[I] Always return units, revision, take, evaluation time, quality tier, measurement accuracy, omitted count and warnings. A truncated response must advertise truncation.

---

## 9. Ordered agent procedure

[I] Implement this as the default working procedure for a 3D-capable agent. Every gate produces data the agent can inspect without playing video.

| Gate | Actions | Required evidence before proceeding [I] |
|---|---|---|
| **1. Brief** | Read film, delivery dimensions, duration, visual references, protected properties and intended message. | Explicit subject list, readable intervals, timing and required outputs. |
| **2. Assets** | Inspect available models, licences, units, axes, rig, material slots and dimensions. | All critical dependencies resolved. Commercial-use status recorded. |
| **3. Blocking** | Construct primitives, support surfaces, rough camera and approximate layout. | Front, side, top and perspective views. Correct scale and no obvious intersection. |
| **4. Relations** | Establish supports, alignment, spacing, facing and contact constraints. | Required residuals pass. Any inconsistency is identified by relation ID. |
| **5. Camera** | Generate 3–6 candidate views. Compare fill, occlusion, clearance, silhouette and negative space. | Selected framing satisfies constraints with useful spare margin. |
| **6. Storyboard** | Create beginning, anticipation, action apex, contact, settle and final poses. | Contact sheet and static geometry/pose checks at each key moment. |
| **7. Motion** | Animate pose intervals. Add arcs, timing offsets, camera tracks and secondary movement. | Motion trails, velocity plots, rotation continuity, camera clearance and readable intervals pass. |
| **8. Physical verification** | Evaluate support, collision, foot plants, deformation and attachment. Bake required stateful simulations. | No unapproved penetration, floating, slipping or unresolved solver errors. |
| **9. Materials** | Apply material families and textures. Inspect neutral light, normals, UVs and specular passes. | Correct part assignments, valid geometry and clear material separation. |
| **10. Lighting** | Establish key, fill, rim, shadow and reflection environment. | Solo-light images, subject histogram, light ratio and clipping report. |
| **11. Graphic integration** | Bind callouts, type and charts. Check screen-space layout. | Legible text, correct values, clear hierarchy, attached leaders and no accidental overlaps. |
| **12. Full temporal validation** | Run every-frame checks, adaptive checks around fast motion and worst-case image inspection. | Machine-readable violations resolved or explicitly accepted. |
| **13. Human review** | Present beauty sheet, selected full-resolution frames, alternative takes and editable controls. | Human changes retained. No modification of locked properties. |
| **14. Export verification** | Render representative frames through headless Chromium using final sampling. Compare with preview. | Matching asset revisions, expected colour transform, valid alpha and accepted numerical differences. |
| **15. Delivery** | Export, inspect output metadata, decode selected frames and compare with rendered references. | Correct duration, resolution, frame count, audio synchronization and final proof report. |

### 9.1 Regression benchmark for the editor

[I] Build a 100-shot internal acceptance suite before expanding the vocabulary indefinitely.

| Category | Shots | Main failure measurements |
|---|---:|---|
| Extruded typography and logos | 12 | Counter collapse, bevel intersections, readable size |
| Product construction and layout | 12 | Dimensions, support, semantic parts |
| Camera direction | 12 | Framing, occlusion, collision, motion |
| Procedural motion | 10 | Stable instance identity, timing and randomness |
| Character pose and IK | 12 | Reachability, joint limits, foot sliding |
| Speech and facial animation | 8 | Mouth closures, gaze and expression conflicts |
| Data graphics | 8 | Value accuracy, baseline and labels |
| Lighting and materials | 10 | Exposure, reflection, highlight and colour |
| Physics and particles | 8 | Contact, reproducibility and cache invalidation |
| Human/agent co-editing | 8 | Lock compliance, undo and unintended changes |

[I] Run each task under at least four feedback conditions:

1. Scene JSON only.
2. JSON plus beauty stills.
3. JSON plus multiview diagnostic stills.
4. JSON plus diagnostic stills, exact measurements and constraint solving.

[I] Record first-attempt pass rate, final pass rate, repair count, tool calls, tokens, render time, peak memory, human correction time and unintended change count. Hold the model, task, assets and budget constant when comparing conditions.

[I] Initial engineering targets, to be validated against actual hardware:

- 100% successful random-order evaluation of baked and analytic test scenes.
- Zero unauthorized edits to locked properties.
- Zero unresolved required constraints in accepted shots.
- At least 95% exact dimensional and data-chart checks.
- At least 90% of routine product shots accepted within three repair cycles.
- Every reported failure includes a responsible node, time, numerical residual and an inspectable image.
- Separate performance results for integrated graphics, workstation GPU and SwiftShader.

[I] **Implementation order:** establish stable identities and coordinate conventions first, then projection and picking, primitive generators, relations, camera solving, diagnostic passes, temporal measurements, procedural animation, character controls and finally optional learned motion generation. This order gives the agent measurable control over each new capability as it becomes available.