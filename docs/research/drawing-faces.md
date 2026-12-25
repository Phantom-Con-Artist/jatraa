<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-25 for this project. Its own caveats about unverified points still apply. -->

# Drawing people by program

**[I] Build a hidden anatomical model, then write a renderer that draws on it.** Give the agent control over the anatomy, the lighting, the placement of individual marks, and the amount of information each part of the picture carries.

[I] The important distinction is between the **surface that determines where something belongs** and the **marks that determine what the audience sees**. A cheek can be 600 triangles underneath, 12 painted planes at medium scale, 300 irregular colour marks at small scale and 8,000 almost invisible pores at the finest scale.

[I] I would implement this initially inside the existing live web layer, with three.js, WebGL2 render targets, instanced triangles and TypeScript. No additional inference engine is necessary.

**Evidence key.** [D] means documented in the linked source. [I] means my design, calculation, estimate or proposed experiment. I researched this using the web only. I have not downloaded, executed or benchmarked anything locally. All proposed rendering results and performance figures remain untested.

---

## 1. The anatomical material

### What I would admit into the studio

| Source | Geometry and controls | Download and licence | Decision |
|---|---|---|---|
| **[D] [Google GNM Head](https://github.com/google/GNM/blob/main/gnm/shape/README_HEAD.md)** | 17,821 vertices, 253 identity components, 383 local expression components, four articulated joints. Skin, neck, eyes, cornea, teeth, gums, tongue. | [Apache-2.0 code](https://github.com/google/GNM/blob/main/LICENSE), [Apache-2.0 weights](https://huggingface.co/google/gnm-v4). [166 MB complete v4 repository](https://huggingface.co/google/gnm-v4/tree/main), including other variants. | [I] Best long-term head. |
| **[D] [ICT-FaceKit Light](https://github.com/USC-ICT/ICT-FaceKit)** | 26,719 vertices, 26,384 polygons, including 9,409 face vertices. 100 identity modes, 53 expressions. | [MIT](https://github.com/USC-ICT/ICT-FaceKit/blob/master/LICENSE), explicitly applied to the released toolkit and model in its README. | [I] Easiest high-detail first implementation. |
| **[D] [GNM Body Preview](https://github.com/google/GNM/blob/main/gnm/shape/README_BODY.md)** | 37,105 vertices, 74,000 triangles, 88 joints. Includes hands and internal mouth and eye geometry. | [Apache-2.0 code and model weights](https://huggingface.co/google/gnm-v4). Included above. | [I] Best integrated adult figure candidate. |
| **[D] [Anny](https://github.com/naver/anny)** | [13,380 original body vertices, 13,378 quads](https://arxiv.org/html/2511.03589v1), excluding eyes and tongue. Age, muscle, weight, height, proportions, hands, expressions. | [Apache-2.0 code](https://github.com/naver/anny/blob/main/LICENSE), CC0 MakeHuman and face-unit assets. [0.6.2 wheel, 47.7 MB](https://pypi.org/project/anny/). | [I] Best for varied ages and builds. |
| **[D] [MakeHuman / MPFB](https://static.makehumancommunity.org/about/concepts/basemesh.html)** | 13,380 body vertices, 19,158 including helpers. Thousands of combinations through targets and fitted assets. | [CC0 core graphics, AGPL MakeHuman code, GPL MPFB code](https://static.makehumancommunity.org/about/license.html). [Faceunits 01, 0.2 MB](https://static.makehumancommunity.org/assets/assetpacks/faceunits01.html). | [I] Import core data directly. Keep applications separate. |
| **[D] [MediaPipe canonical face](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/modules/face_geometry/data/canonical_face_model.obj)** | [468 landmarks, metric canonical face](https://github.com/google-ai-edge/mediapipe/wiki/MediaPipe-Face-Mesh), UVs, static geometry. | 44.9 KB OBJ, [Apache-2.0 repository](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE). | [I] Correspondence and lightweight warping. |
| **[D] [SMK Apollo Belvedere](https://sketchfab.com/3d-models/apollo-belvedere-fe5c0cffdc2a4f3985872212c692af0c)** | Scan of sculpture cast. 145,200 vertices, 290,500 triangles. | CC0 on museum's download listing. | [I] Study planes, curls and anatomy. No expression rig. |

### What the licences actually cover

[D] GNM's [paper](https://arxiv.org/html/2607.23687v1) describes approximately 5,000 individuals and 150,000 captures. Its [body documentation](https://github.com/google/GNM/blob/main/gnm/shape/README_BODY.md) describes participant consent and privacy evaluation. Its released model weights have an explicit Apache-2.0 grant.

[I] I found no separate public redistribution licence for those original captures. Do not ship them. Similarly, ICT's MIT release covers its published model. I could not establish redistribution rights for the original Light Stage scans.

[D] Anny's [licence inventory](https://github.com/naver/anny#license) distinguishes its CC0 source assets from optional restricted topology mappings. Its [paper](https://arxiv.org/html/2511.03589v1) describes the artist-authored parametric construction.

[I] Use native Anny topology. Exclude its restricted compatibility downloads. This is the cleanest provenance route if the studio requires independent permission for every underlying anatomical asset.

[D] **FLAME requires special treatment.** The [official model licence](https://flame.is.tuebingen.mpg.de/modellicense.html) distinguishes FLAME 2023 Open from the earlier restricted releases. Open explicitly permits commercial adaptation under attribution, but the same page adds content restrictions. The [project](https://flame.is.tuebingen.mpg.de/) describes 300 shape and 100 expression components, articulated jaw and eyes, and training on over 33,000 scans.

[I] I would exclude FLAME from the default bundle under the studio's strict licence list pending clarification of those additional terms. The familiar topology has approximately 5,023 vertices. I could not verify the exact Open archive topology, archive size, dental additions, or an independent permissive licence for all its underlying scans and reference implementation. GNM makes this compromise unnecessary.

[I] Other unverified quantities are the compressed ICT, Apollo and standalone MakeHuman asset downloads, the individual GNM v4 file sizes, and Anny's exact current default vertex count after its mesh edits. I have not substituted guessed download sizes.

### Getting them into TypeScript

**[D] ICT is unusually straightforward.** Its [actual loader](https://github.com/USC-ICT/ICT-FaceKit/blob/master/Scripts/face_model_io.py) reads these files:

```text
FaceXModel/generic_neutral_mesh.obj
FaceXModel/vertex_indices.json
FaceXModel/identity000.obj
...
FaceXModel/identity099.obj
FaceXModel/<expression-name>.obj
```

[D] Its [deformation implementation](https://github.com/USC-ICT/ICT-FaceKit/blob/master/Scripts/ict_face_model.py) subtracts the neutral positions to make displacement bases and adds weighted contributions. Random identities use normally distributed coefficients.

[I] Parse original `v` lines in order. Preserve separate OBJ position and UV indices. Expanding UV seams before subtracting morphs is an easy way to corrupt the entire face.

```ts
// [I] Positions and deltas are interleaved xyz arrays.
function deform(
  neutral: Float32Array,
  deltas: Float32Array[],
  weights: ArrayLike<number>
): Float32Array {
  const p = neutral.slice();
  for (let k = 0; k < deltas.length; ++k) {
    const w = weights[k];
    if (!Number.isFinite(w)) throw Error("Bad coefficient");
    if (w === 0) continue;
    const d = deltas[k];
    if (d.length !== p.length) throw Error("Topology mismatch");
    for (let i = 0; i < p.length; ++i) p[i] += w * d[i];
  }
  return p;
}
```

[I] ICT's 153 dense float32 displacement arrays cost 46.8 MiB. Bake identity once. Keep expressions sparse or accumulate only active ones. Eight active expressions require about 641,000 scalar contributions per frame.

[D] ICT includes mouth cavity, teeth, gums, tongue, eyelids, eyeballs, lacrimal surfaces, lashes, head and neck. Its published Light version lacks albedo components and the FBX rig. [Geometry inventory](https://github.com/USC-ICT/ICT-FaceKit#ict-face-model).

[I] Supply scalp hair, eyebrows, skin materials and a verified ear mask. Check whether the tongue is sufficiently independently movable before using close speech shots.

**[D] GNM** supplies `v4_0/gnm_head.npz`, `gnm_body.npz`, `gnm_openxr_head.npz`, checksums, and separate anatomical UV regions. Head and body identity coefficients are incompatible. [Model card](https://huggingface.co/google/gnm-v4).

[I] Convert the NumPy reference implementation's outputs into typed arrays at asset-build time. Export neutral positions, triangles, UVs, joints, skinning weights and sampled expression deltas. Initially bake each actor's identity. For full fidelity, port the NumPy deformation equations and compare reference coordinates within 0.05 mm. Add hair, brows, lashes and materials.

[I] MakeHuman's `base.obj` plus sparse `.target` files are another direct route. Apply each target's vertex-indexed XYZ offsets. Retain helper geometry until skinning and attachments are constructed. Supply eyes, teeth, tongue and hair separately. For Anny, export a fixed identity and rig, or reproduce its phenotype interpolation. For MediaPipe, supply everything behind the facial patch, including skull, ears, neck and oral anatomy.

---

## 2. Making somebody who does not exist

[D] These are measured interpupillary distances, in millimetres, from a [1,500-person Iranian study, table 1](https://pmc.ncbi.nlm.nih.gov/articles/PMC3520592/).

| Age | Mean | Standard deviation |
|---|---:|---:|
| 5–9 | 54.94 | 3.9 |
| 10–19 | 59.75 | 3.7 |
| 20–29 | 61.48 | 3.6 |
| 30–50 | 62.07 | 3.5 |
| Over 50 | 63.10 | 4.4 |

[D] A separate [Malaysian anthropometric survey](https://pmc.ncbi.nlm.nih.gov/articles/PMC9459016/) reports group means around 138 mm cheekbone width, 108 mm jaw width and 118 mm nose-root-to-chin length. These are population-specific measurements.

[D] For build, [US NHANES table 23](https://www.cdc.gov/nchs/data/series/sr_03/sr03-046-508.pdf#page=34) gives adult male upper-arm circumference at the 5th, 50th and 95th percentiles of 27.5, 34.4 and 42.8 cm. At age 80+ these become 25.4, 30.5 and 36.9 cm.

**[I] Use the following as drawing priors, not measured population distributions.**

| Parameter | Initial range |
|---|---:|
| Adult body height in head heights | 6.8–8.0 |
| Approximately six-year-old | 5.5–6.3 |
| Cheek width divided by pupil distance | 2.05–2.42 |
| Jaw width divided by cheek width | 0.68–0.91 |
| Eye opening width | 25–33 mm |
| Mouth width | 42–59 mm |
| Nose-root-to-chin divided by cheek width | 0.77–0.98 |
| Left/right brow height difference | 0.5–2.5 mm |

[I] Sample the anatomical model jointly. For ICT, draw 100 seeded Gaussian coefficients, scale by 0.75 and clamp at ±2.2. Generate 32 candidates. Measure them. Select one that meets four authored descriptors, for example long lower face, wide-set eyes, narrow chin and heavy upper lids.

[I] Store the selected coefficients permanently. Apply 3–6 small asymmetric corrections. Never reroll the face when changing the shot. Random generation reduces intentional resemblance but cannot guarantee uniqueness against every living person.

[I] For children and older figures, change the underlying age model. Enlarging the eyes of an adult leaves the jaw, cranium, limbs and hands wrong.

---

## 3. Turning geometry into a drawing

### The rendering contract

[I] Render a hidden geometry pass with named outputs:

```text
linearDepth | worldNormal | anatomicalUV | regionID
diffuseLight | shadowVisibility | cavity | curvature
strokeDirection | thickness | triangleID
```

[I] Generate masks for approximately 45 regions. Split forehead, temples, cheekbone, cheek hollow, lower cheek, nose bridge, nose side, nostril wing, philtrum, chin, jaw, lids, lips and ears. Mirror masks initially, then permit independent edits.

[I] At 1080p, four RGBA16F targets cost 63.3 MiB together. Reuse them between passes. A 2048² RGBA8 atlas costs 16 MiB before mipmaps. Aim for under 400 MiB resident graphics allocations.

### Planes and light

[I] Build an original plane study from the anatomical mesh, following the principle of a faceted teaching head. Partition into 60–110 connected patches by anatomical boundaries and normal similarity. Fit a mean normal to each. Blend 35–75% toward it, preserving soft edges at eyelids and lips.

[I] Start with a large key 40° to camera left and 30° above, fill at 12–22% of key, ambient occlusion radius 4–12 mm and a 2048² shadow map. Use smaller secondary occlusion around lashes, lips and nostrils.

[D] Skin scatters light beneath the surface. Texture-space diffusion and wavelength-dependent transport are described in [GPU Gems 3, chapter 14](https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-14-advanced-techniques-realistic-real-time-skin).

[I] This cheaper artistic approximation separates the terminator, core shadow, reflected light, warm transmission and cast shadow. Inputs are linear RGB, normalized vectors, and scalar masks in `[0,1]`.

```glsl
// [I] GLSL ES 3.00
vec3 paintSkin(vec3 albedo, vec3 n, vec3 lightDir,
               float visibility, float ao, float thin) {
    float d = dot(normalize(n), normalize(lightDir));
    float lit = smoothstep(-0.10, 0.18, d);
    float halfTone = smoothstep(0.08, 0.78, d);
    float core = exp(-pow((d + 0.18) / 0.14, 2.0));
    float bounce = smoothstep(0.24, 0.80, -d);
    float edge = exp(-pow(d / 0.16, 2.0));

    vec3 indirect = vec3(.17,.19,.23)
                  + bounce * vec3(.10,.075,.055)
                  - core * vec3(.055);
    vec3 direct = lit * mix(vec3(.32,.27,.23),
                            vec3(.85,.78,.68), halfTone);
    vec3 warm = vec3(.10,.025,.009) * edge * visibility;
    vec3 through = thin * max(-d,0.0) * vec3(.22,.035,.012);

    return albedo * (ao * indirect + visibility * direct)
         + albedo * (warm + through);
}
```

[I] Replace both `pow(x,2.0)` expressions above with `x*x` through a helper **before compiling**, because GLSL `pow` is undefined for negative bases. The safe helper and replacements are:

```glsl
float sq(float x) { return x*x; }
// float core = exp(-sq((d + 0.18) / 0.14));
// float edge = exp(-sq(d / 0.16));
```

[I] Use thickness masks on ear rims, nostril wings and fingers. Cast the nose shadow onto the cheek, the upper lip onto the lower lip, and the chin onto the neck. Add a separate specular pass after diffuse painting. Preserve dark contact shadows.

### Lines and hatching

[D] [Suggestive contours](https://gfx.cs.princeton.edu/gfx/pubs/DeCarlo_2003_SCF/DeCarlo2003.pdf) use radial curvature zero crossings and its directional derivative. [Apparent ridges](https://people.csail.mit.edu/tjudd/apparentridges.html) use maxima of view-dependent curvature. [Real-Time Hatching](https://gfx.cs.princeton.edu/proj/hatching/) maintains coherent strokes across tones and scales.

[I] Implement in this order:

1. Extract visible silhouette edges between front- and back-facing triangles. Depth-test strokes.
2. Add authored creases for lid folds, lip opening, nostrils, ear cartilage and jaw.
3. Fit local quadratic patches over 3–7 mm neighbourhoods. Extract suggestive contours where radial curvature crosses zero with positive derivative toward the projected viewer.
4. Add only the strongest apparent ridges. Suppress lines over the central cheek.
5. Trace hatch strokes along the principal-curvature field, with manually supplied guides near singularities. Use 6–24 px strokes, spacing 3–9 px, width 0.6–1.4 px, and a second family rotated 55° in deep shadow.

[I] Store every persistent mark as triangle index plus barycentric coordinates. Keep the triangulation fixed.

```ts
// [I] One component of an attached point. axis = 0,1,2.
function attached(p: Float32Array, a: number, b: number, c: number,
                  u: number, v: number, axis: number): number {
  return (1-u-v)*p[3*a+axis]
       + u*p[3*b+axis] + v*p[3*c+axis];
}
```

[I] For poster style use four diffuse values and 8–14 colours. For ink use mostly blank lit planes, tapered contours and three hatch densities. For oil use 3,000–12,000 overlapping, shape-following opaque dabs, 3–35 px wide, with smaller strokes around the eyes and mouth.

---

## 4. The details that survive a close-up

[I] All counts below are proposed starting values for a face approximately 750 px wide.

| Part | Procedure |
|---|---|
| **Skin** | 2048² or 4096² anatomical atlas. Low-frequency pigment variation at 12–45 mm, mottling at 1–5 mm, pores at 0.1–0.45 mm. Use the smallest scale predominantly in roughness and normals. Fade below one pixel. |
| **Colour zones** | Apply warm yellow forehead, redder nose and cheeks, cooler jaw as optional glazes at 2–6% opacity. Derive colours from the actor's palette. Avoid a fixed blue beard on every face. |
| **Freckles** | 15–180 persistent clustered marks, 0.25–1.8 mm diameter. Irregular outlines, 5–25% local darkening. |
| **Wrinkles** | 10–45 authored curves with a dark groove and narrow light-facing bank. Width 0.3–1.5 mm. Activate with local compression and age. |
| **Eyes** | Approximately 12 mm eyeball radius, 11–12.5 mm iris diameter. Shade sclera by curvature and upper-lid occlusion. Use 120–260 irregular radial fibres, dark outer ring 0.3–0.8 mm, pupil 2.5–6 mm. |
| **Eye moisture** | Separate corneal highlight reflected from the key, a soft opposite-side iris caustic, lower wet line 0.6–1.5 px, and a 2–6 px lid shadow. Clip everything to the moving aperture. |
| **Lips** | Dark opening, softer upper lip, interrupted broad lower-lip reflection. Add 25–60 short curved fissures perpendicular to the mouth seam. Avoid outlining the whole lip. |
| **Brows** | 90–220 tapered strokes each. Medial hairs point upward, middle diagonally outward, tail increasingly horizontal. Width 0.7–2.2 px. |
| **Lashes** | 45–90 visible upper and 15–40 lower per eye. Group in twos through fives. Roots 0.8–1.8 px, tips approach zero. Vary length and angle together. |

### Hair has three scales

[I] First build 5–12 large silhouette masses. Subdivide into 35–120 curved clumps. Place 1,200–6,000 visible strands inside those clumps, plus 40–150 silhouette flyaways.

[I] In 2D use chained cubic curves with width envelopes. In 2.5D use ribbons attached to a scalp mesh, each with 8–20 longitudinal samples. Give each clump a front and back depth. For curly hair, curl the guide itself before adding correlated strand variation.

[I] Compute broad shine across the mass and narrower highlights along strands using the tangent `T` and half-vector `H`. Offset the second lobe by bending the tangent slightly toward the surface normal.

```glsl
// [I] T and H must be unit vectors.
float hairLobe(vec3 T, vec3 H, float exponent) {
    float d = dot(T,H);
    return pow(max(0.0,1.0-d*d),0.5*exponent);
}

float hairWidth(float t, float rootWidth) {
    return rootWidth * (1.0-smoothstep(.55,1.0,t));
}
```

[I] Start with exponents 18 and 75. Limit individual bright strands to 3–8% of the total. Uniformly bright individual hairs produce wire wool.

---

## 5. Movement, hands and measurement

[I] Make animation a pure evaluation of stored identity, time, expression curves, pose, light and seeded marks. Never integrate hair motion from the previously rendered frame. Use analytic delayed waves or precomputed animation caches.

[I] For speech, author eight controls covering closure, jaw opening, lip funnel, spread, lip bite, tongue contact, rounding and asymmetric corner movement. Blend over 40–100 ms. Enforce mouth closure geometrically on M/B/P. Attach upper teeth to skull, lower teeth to jaw.

[I] For blinks start with 65 ms closing, 25 ms closed and 110 ms opening. Move the upper lid through approximately 80% of the aperture. Slide both lids over the eyeball and deform lashes with the lid margin.

[I] Approximate safe yaw ranges for a close-up are ±8° for simple layered warps, ±15–20° for a depth-aware triangular warp, and ±30° with explicitly authored replacement side features. Beyond that, render hidden 3D. Switch earlier whenever a nostril, cheek edge or far eye changes visibility. These are engineering hypotheses.

[I] For hands use the body rig plus separate nail surfaces, knuckle pads, joint creases, finger-web masks and contact shadows. Round finger cross-sections into flattened ellipses. Inspect thumb opposition and finger intersections before drawing detail.

### Automatic inspection

[I] Build an independent geometry inspector first. A detector is useful as a second opinion, particularly for unusually stylized drawings. I did not verify a complete permissive training-data chain for a pretrained face detector, so I would keep it outside the shipped algorithm.

| [I] Test | Proposed acceptance |
|---|---|
| Independent landmark redetection on neutral frontal drawing, when available | Median error <3% of pupil distance, 95th percentile <7% |
| Symmetry after removing pose | Paired landmarks differ by <3 mm except authored asymmetry |
| Closed blink | Visible iris area <1% of open eye |
| Closed mouth | Visible tooth area <0.5% of normal smile |
| Shadow structure | Median lit cheek luminance 1.7–3.5 times shadow cheek |
| Surface attachment | Median mark reprojection error <0.5 px |
| Temporal stability | Render frames 20, 4, 20. Identical output hashes on the same renderer |
| Anatomy | No exposed eyeball beyond lids, penetrating teeth or detached lashes |

---

## 6. Three inventions worth falsifying

### A. Paint that appears when the skin compresses

[I] Draw a permanent network of wrinkle candidates on the neutral face. Measure each triangle's current deformation relative to its rest tangent plane. For each wrinkle, measure compression **across** its direction. Reveal the groove, raise its banks, increase local pigment contrast and slightly bunch nearby pores together.

[I] A smile then produces the correct local family of cheek marks without the agent keyframing a drawing of every wrinkle.

[I] Failure mode: mesh stretching from poor blend shapes creates false wrinkles. Gate by anatomical region and smooth compression over 4 mm.

[I] **Cheapest disproof:** one eye, 20 candidate wrinkles, five squint strengths. Reject if more than two wrinkles appear outside the specified compression zone or visibly slide by over 1 px.

### B. A portrait made of nested painted planes

[I] Prepare three independently painted partitions of the same face with 18, 75 and 300 regions. Each finer partition inherits its parent's hue and receives a bounded lightness difference. Use curvature, feature importance and projected area to choose how deeply each region subdivides.

[I] This gives the agent an explicit detail budget. A cheek can remain broad while the adjacent eyelid gains twenty little planes. Because the hierarchy belongs to the surface, it survives a turn.

[I] Failure mode: artificial mosaic edges and distracting changes of subdivision.

[I] **Cheapest disproof:** render one face at yaw 0°, 15° and 35°, with a fixed partition and with adaptive subdivision. Reject adaptive mode if a stationary-light turn produces visible popping across more than 2% of facial pixels after reprojection.

### C. Hair as a shared moving highlight field

[I] Build a smooth enclosing shell over the hair masses. Compute the broad strip of reflected light on that shell. Transfer the strip to each embedded clump, then let individual strands interrupt, split and partially offset it.

[I] The shell supplies visual unity. The strands supply texture. A highlight can travel continuously across hundreds of separately editable curves.

[I] Failure mode: an overly smooth shell makes curls look metallic. Split the shell by major curl groups.

[I] **Cheapest disproof:** 12 clumps, 400 strands, one moving rectangular light. Reject if highlights cross open gaps, or if the broad light direction cannot be recovered from a 128 px thumbnail.

---

## 7. What I would avoid

- **[I] Subdividing MediaPipe until it looks smooth.** Additional triangles cannot recover missing eyelid anatomy, teeth or skull.
- **[I] Optimizing thousands of SVG paths independently for every frame.** Even excellent stills can have unrelated strokes at adjacent times.
- **[I] Screen-space procedural pores.** The face swims beneath them.
- **[I] Hard thresholds on every shading band.** Small normal changes produce moving staircases. Use derivative-based antialiasing and a narrow transition.
- **[I] Independent random choices for eyes, nose, jaw and skull.** Joint statistical shape models preserve relationships that independent sliders lose.
- **[I] Drawing every visible edge.** The result describes the mesh more strongly than the person.
- **[I] Assuming a permissive inference library clears its weights or training examples.** Maintain a separate asset manifest for each.

---

## 8. Ranking by expected quality for effort

[I] Ranked for this particular studio. Effort estimates assume one experienced graphics engineer and exclude production art direction.

| Rank | Procedure | Expected quality /10 | First useful implementation |
|---:|---|---:|---:|
| 1 | ICT hidden head, painted planes, detailed eyes | 9 | 2–5 days |
| 2 | GNM Head with anatomical painting and strokes | 9.5 | 5–12 days |
| 3 | Anny or MakeHuman figure with painted anatomy | 8.5 | 3–7 days |
| 4 | Nested painted planes | 9 | 2–4 additional days |
| 5 | Hair shell and instanced strands | 9 | 2–4 additional days |
| 6 | GNM Body with articulated hands | 9 | 6–15 days |
| 7 | Compression-driven wrinkle drawing | 8.5 | 2–5 additional days |
| 8 | Curvature lines and coherent hatching | 8.5 | 4–8 days |
| 9 | Licensed sculpture scan adapted to a rig | 8 | 5–15 days |
| 10 | MediaPipe patch plus layered drawing | 6.5 | 1–2 days |

## The one I would build first

**[I] ICT-FaceKit Light, with a five-value painted diffuse shader, independently drawn eyes, and persistent anatomical strokes.** Its OBJ-based model makes it possible to investigate the actual drawing problem immediately. Keep the renderer independent of the mesh supplier so that GNM can replace it later.

## The one-day test picture

**[I] “The passenger at the window.”** An invented adult with dark cropped hair, a slightly crooked mouth, one raised eyebrow, a muted green coat and warm afternoon light crossing the face. Three-quarter view, closed mouth, gaze out of frame. Background reduced to three blurred colour masses.

[I] Use 1920×1080, head height 980 px, yaw 24°, pitch −4°, a 65 mm-equivalent lens, 12 identity coefficients for the initial prototype, five light values, 30 named masks, 60 hair clumps, 1,500 strands, 300 iris strokes combined, 220 brow hairs and 60 freckles.

[I] Budget two hours for loading and identity, two for lighting and masks, two for eyes and mouth, one for hair and one for inspection.

**[I] Pass only if all of these hold:**

- The 100% crop shows separate lid margin, lashes, iris fibres, wet line, lip seam and cast nose shadow.
- At 160×90 the gaze, light direction and three-quarter pose remain legible.
- The actor can blink, smile and turn from 10° to 40° without reauthoring the face.
- Twenty selected freckles move with their assigned triangles within 0.5 px.
- Three identical-time renders match exactly on the same machine.
- The warm frame takes under 100 ms at 1080p on the target integrated GPU, excluding file loading and image encoding.
- Changing the left eyebrow, key direction or iris colour requires editing one named control each.

[I] If the still fails, inspect the silhouette, eyelids, nose shadow and value grouping before adding another single pore.