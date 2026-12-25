<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-25 for this project. Its own caveats about unverified points still apply. -->

# Drawing complex places by program

[I] My recommendation is to build a **compiler for architectural drawings**. Its input is a description of a place in metres. Its intermediate representation is a collection of named surfaces, openings, profiles, materials and objects. Its output is a set of drawings, together with the geometry needed to illuminate and project them.

[I] The important economy is that an agent should design **one extraordinary window**, then obtain a street containing 400 related windows, each with its own history, occupants, lighting and state of repair.

[I] Everything below marked **[I]** is a proposed implementation, calculation or experimental target. None has been benchmarked or visually tested here. **[D]** identifies findings from the linked sources. I used live web research only.

---

## 1. Generate the place before drawing it

### 1.1 A small architectural grammar

[D] Müller et al.'s [Procedural Modeling of Buildings](https://www.peterwonka.net/Publications/pdfs/2006.SG.Mueller.ProceduralModelingOfBuildings.final.pdf) describes CGA shape, including subdivision, repetition, component selection and hierarchical building construction. Esri documents the useful distinction between fixed and floating dimensions in its [split operation](https://doc.arcgis.com/en/cityengine/latest/cga/cga-split.htm).

[I] Implement six operations in TypeScript.

| Operation | Result |
|---|---|
| `split(axis,sizes)` | Children occupying consecutive intervals |
| `repeat(axis,target)` | Integral repetitions fitted to available space |
| `inset(l,b,r,t)` | Opening and surrounding strips |
| `extrude(depth)` | Front, back and connecting surfaces |
| `sweep(path,profile)` | Moulding, arch, pipe, railing |
| `instance(prefab,params)` | Reference to reusable named drawing |

[I] A rectangular version should take roughly 300–600 lines excluding rendering, polygon operations and validation.

```ts
type Span = { start: number; size: number };

// Positive = metres, negative = relative weight.
function split(length: number, spec: number[]): Span[] {
  const fixed = spec.reduce((a,b) => a + Math.max(b,0), 0);
  const weight = spec.reduce((a,b) => a + Math.max(-b,0), 0);
  if (fixed > length + 1e-8 || (!weight && Math.abs(fixed-length)>1e-8))
    throw Error("Impossible subdivision");
  let x = 0;
  return spec.map(v => {
    const size = v < 0 ? -v * (length-fixed)/weight : v;
    const start = x;
    x += size;
    return {start,size};
  });
}

function repeat(length: number, target: number): Span[] {
  if (!(length > 0 && target > 0)) throw Error("Bad repeat");
  const n = Math.max(1, Math.round(length/target));
  return split(length, Array(n).fill(-1));
}
```

[I] Example input, in metres.

```json
{
  "id": "quay17",
  "width": 18,
  "depth": 12,
  "floors": [4.2, 3.6, 3.3, 3.3, 2.8],
  "bays": [3, 3, 3, 3, 3, 3],
  "ground": "arcade",
  "upper": "stoneSash",
  "roof": {"kind": "hip", "pitch": 32},
  "seed": 6172
}
```

[I] Compile to addresses such as `quay17/F2/B4/window/shutter/L/hinge`. Persist generated IDs when inserting bays. Hash each address with a property name for variation. Never consume a shared random stream while rendering.

```ts
function variation(id: string): number {
  let h = 2166136261;
  for (let i=0; i<id.length; ++i)
    h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
```

[I] Changing a shop sign must leave every brick elsewhere identical.

### 1.2 Streets, cities and roofs

[D] Parish and Müller's [Procedural Modeling of Cities](https://people.eecs.berkeley.edu/~sequin/CS285/PAPERS/Parish_Muller01.pdf) separates road growth goals from local constraints. It demonstrates population-driven development and several street patterns.

[I] Start with a 1,200 × 800 m district. Draw two arterial splines 22 m wide. Grow secondary roads at 70–110 m intervals, snap endpoints within 12 m, split intersections, extract closed faces. Inset blocks by half the adjoining road width. Divide frontage into 6–18 m parcels, extend inward 12–24 m, reserve courtyards.

[I] Give each block an age, wealth, construction material, height distribution and renovation history. Sample individual buildings conditionally. Independent random architectural styles produce incoherent streets.

[D] A [straight skeleton](https://www.cgal.org/2023/05/09/improved_straight_skeleton/) supplies the ridge and valley structure of equal-pitch polygonal roofs.

[I] For convex footprints, implement an alternative directly. For each inward-facing unit edge normal \(n_i\), edge point \(a_i\), and interior point \(p\),

\[
h(p)=h_e+\tan(\theta)\min_i[n_i\cdot(p-a_i)].
\]

[I] Clip each roof face against the inequalities where its edge distance is smallest. This produces exact planar hips for convex polygons. It fails on concave footprints. Decompose those into interacting rectangular wings initially.

### 1.3 Where Wave Function Collapse belongs

[D] [WFC's original repository](https://github.com/mxgmn/WaveFunctionCollapse) documents contradictions and computational limits. A [JavaScript implementation](https://github.com/kchapelier/wavefunctioncollapse) supports tiled and overlapping models and injected randomness.

[I] Use WFC for a 12 × 8 arrangement of market stalls, roof equipment, shop contents or pavement repairs. Supply authored adjacency constraints, eight deterministic attempts and a known-valid fallback.

[I] Do not ask WFC alone for a functioning apartment or city. Local agreement cannot guarantee a connected escape route, a structural column stack or a useful street network. Establish those constraints first.

### 1.4 Trees and scattering

[D] [L-systems](https://www.algorithmicbotany.org/papers/sigcourse.2003/1-9-L-fundamentals.pdf) describe branching through rewriting. [Runions, Lane and Prusinkiewicz](https://www.algorithmicbotany.org/papers/colonization.egwnp2007.large.pdf) grow trees toward attraction points distributed inside a crown. [Bridson](https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph07-poissondisk.pdf) describes efficient minimum-distance sampling.

[I] Use these three generators.

- **Distant tree:** `F → F[+F]F[-F]F`, four iterations, 23° turns, child length ×0.68. Draw clustered foliage around endpoints.
- **Hero tree:** 2,000 attractors in a 3 × 4 × 3 m ellipsoidal crown, attraction radius 1.2 m, removal radius 0.24 m, growth step 0.16 m. Assign each attractor to its nearest eligible branch node, average unit directions and grow. Set parent radius to the square root of summed child radii squared.
- **Ground litter:** Bridson sampling, 30 candidate attempts, minimum spacing 0.08–0.25 m. Bias density toward walls, drains and windward corners. Exclude doors and walking paths.

[I] Save topology. Animate branches by hierarchical rotations evaluated at absolute time.

---

## 2. Architectural rulebooks an agent can execute

[I] These are illustration presets, not historical surveys or construction standards. Dimensions are metres unless stated otherwise.

| Style | Construction rules |
|---|---|
| **Classical urban** | Ground floor 4.2, piano nobile 3.8, upper floors 3.2. Bays 3.0. Windows 1.35 × 2.25, sill 0.82, reveal 0.18. Alternate triangular and segmental pediments. Cornice projection 0.42. Centre entrance 1.8 × 3.0. |
| **Gothic** | Bay 4.8, pier 0.75, buttress projection 1.2. Window 3.0 wide with spring line 4.5 above sill. Two subordinate lancets, circular tracery, three concentric arch mouldings at 0.07 spacing. |
| **Art Deco** | Bays 2.7, storeys 3.45. Recess glazing 0.18. Continuous 0.38-wide piers rising 0.8 above parapet. Three setbacks of 1.5 at floors 6, 9, 11. Ornament uses 15°, 30°, 45° rays and stepped chevrons. |
| **Modernist** | Structural grid 6 × 6, storey 3.3, exposed slab 0.24, ribbon glazing 1.65 high, mullions every 1.5, columns 0.4 square. Recess ground enclosure 1.8. |
| **Brutalist** | Grid 7.2, storey 3.6. Recess windows 0.65, projecting beams 0.45 × 0.75. Formwork panels 1.2 × 2.4, tie holes radius 0.016, paired 0.15 from edges. Cantilever one room by 1.8. |
| **Japanese timber** | Adopt 1.82 module, half-module 0.91, posts 0.12 square. Sliding panels 0.91 × 1.82, lattice 4 × 8 cells, veranda 0.91 deep, eaves 0.9, roof pitch 28°. |
| **Vernacular cottage** | Footprint 6 × 9, eaves 2.7, roof 42°, overhang 0.35, chimney 0.65 × 0.9. Door 0.9 × 2.05, windows 0.85 × 1.25, stone courses 0.12–0.26. Attach a later lean-to. |

### Classical orders and profiles

[D] The Vignola-derived proportions summarized in [Architectural Columns](https://continuingeducation.bnpmedia.com/architect/courses/crown-column--millwork/architectural-columns-classic-to-current/3/) give total column heights in lower shaft diameters \(D\).

| Order | Height |
|---|---:|
| Tuscan | 7D |
| Doric | 8D |
| Ionic | 9D |
| Corinthian | 10D |
| Composite | 10D |

[I] For a 3.6 m Ionic column, use \(D=0.4\), base 0.5D, capital 0.6D, upper shaft diameter 0.84D, 24 flutes. Construct volutes as mirrored spirals with decreasing radius.

[I] Draw mouldings as swept cross-sections. In normalized coordinates `(projection,height)` use these SVG paths.

```text
Fillet    M0 0 L1 0 L1 1
Ovolo     M0 0 C0.5523 0 1 0.4477 1 1
Cavetto   M0 0 C0 0.5523 0.4477 1 1 1
Cyma      M0 0 C0.55 0 0.45 1 1 1
Torus     M0 0 C1.3333 0 1.3333 1 0 1
```

[I] Sample each curve at 12–24 intervals. Obtain normals from profile tangents. A 0.3 m cornice can contain six named bands, with 8–15 mm fillets catching narrow highlights.

### Gothic tracery by compass

[I] Let the spring points be \((-W/2,0),(W/2,0)\). Draw intersecting circles of radius \(W\) centred at those points. Their upper intersection is \((0,\sqrt3W/2)\). Select the inward-facing arcs.

[I] Repeat on each half-width to form two lancets. A circle centred at \((0,2W/3)\) with radius \(W/6\) is internally tangent to both outer circles and externally tangent to the two inner lancet circles centred at the midpoint. This supplies an exact upper opening.

[I] Repeat recursively, inset the openings by mullion thickness, and boolean-subtract glass apertures from stone.

### Islamic geometric ornament

[D] Craig Kaplan's [Islamic Star Patterns from Polygons in Contact](https://cs.uwaterloo.ca/~csk/publications/Papers/kaplan_2005.pdf) develops Hankin's construction using tilings and intersecting rays.

[I] First implement an eightfold panel. Place eight points at radius 0.45 on a unit square, separated by 45°. Connect every third point, forming an `{8/3}` star. Add a concentric square and a second square rotated 45°. Split crossing segments, alternate over/under, and stroke 0.024-wide ribbons with 0.006 borders.

[I] For continuous fields, share edge midpoints between neighbouring polygons, emit paired inward rays at 60° to each edge, join compatible intersections and validate that no ribbon terminates inside a tile.

### Interiors

[I] Begin with a 5.4 × 4.2 × 3.1 room. Place openings before furniture. Reserve 0.9-wide circulation paths; reject colliding footprints. Use a 0.74-high table, 0.45 seat, 0.6-deep cabinets and 0.28-deep bookshelves.

[I] Generate clutter through support relations. A shelf owns books, books own spines and labels, a table owns a tray, the tray owns cups. Fit 18–35 books per metre with five related colour families and occasional horizontal stacks. Every item inherits its support transform.

---

## 3. Draw flat, project exactly

[D] A camera's projection of a plane can be expressed as a homography, as explained in [OpenCV's homography documentation](https://docs.opencv.org/4.13.0/d9/dab/tutorial_homography.html).

[I] Write a facade in local coordinates \(u,v\). Its world point is \(O+uU+vV\). Let \(C\) be camera position, \(R\) the world-to-camera rotation with positive forward Z, and \(K\) the camera calibration matrix.

\[
H=K[RU\;\;RV\;\;R(O-C)].
\]

[I] Project by dividing the first two components of \(H(u,v,1)\) by the third. For screen coordinates with downward Y, negate the vertical focal length in \(K\) when camera Y points upward.

[I] Use horizontal FOV 50° at 1920 pixels, giving \(f_x=2058.7\) pixels. Camera height 1.6 m.

- **One point:** level camera facing perpendicular to the front wall.
- **Two point:** level camera yawed 28–45° relative to the building axes.
- **Three point:** add 12–25° pitch.
- **Architectural elevation:** keep camera level and shift the principal point vertically to include upper floors.

[I] Draw the rectified facade into an atlas. In the fragment shader, invert the homography.

```glsl
// GLSL ES 3.00, highp float
// screenPx uses the same origin as the calibration matrix.
vec4 facade(vec2 screenPx, mat3 invH, sampler2D atlas) {
    vec3 q = invH * vec3(screenPx, 1.0);
    vec2 uv = q.xy / q.z; // H maps unit-square coordinates
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    if (q.z <= 0.0 || any(lessThan(uv,vec2(0.0))) ||
        any(greaterThan(uv,vec2(1.0)))) return vec4(0.0);
    return textureGrad(atlas, uv, dx, dy);
}
```

[I] Alternatively, rasterize two triangles using true camera-space depth and perspective-correct texture coordinates. An ordinary affine transform of an SVG group cannot perform the general projection.

### Exact shadows on architectural planes

[I] Use \(S\) pointing toward the sun. A point \(P\) on a casting polygon projects onto receiver plane \((A,N)\) at

\[
P'=P-S\,\frac{(P-A)\cdot N}{S\cdot N}.
\]

[I] For a parallel moulding at depth \(d\) above a wall, shift its silhouette by \(-d(S_u,S_v)/S_n\). With \(S=(0.6,0.8,1)\) in wall coordinates and a 0.25 m cornice, the shadow shifts 0.15 m left and 0.20 m down.

[I] Project caster faces, clip to the receiver, union masks, and intersect with the direct-light region. Include the connecting faces of extrusions. Reject behind-receiver intersections. For curved profiles, use the sampled surface strips. This is exact for polygonal geometry and a directional point sun, subject to numerical and raster precision.

[I] A window assembly deserves at least five depths: wall, projecting sill, recessed frame, glass and curtain. Draw connecting reveals. When camera travel exposes missing sides, switch that assembly to actual geometry.

---

## 4. A small hidden 3D renderer

[D] Three.js supplies [instanced meshes](https://threejs.org/docs/pages/InstancedMesh.html), [render targets](https://threejs.org/docs/pages/WebGLRenderTarget.html) and [GTAOPass](https://threejs.org/docs/pages/GTAOPass.html). WebGL2's [EXT_color_buffer_float](https://developer.mozilla.org/en-US/docs/Web/API/EXT_color_buffer_float) enables rendering to additional floating-point formats.

[I] Use the existing live-page layer for a local Three.js scene. Build masses, openings, stairs, furniture and roofs. Render the following buffers into the studio compositor.

| Buffer | Proposed format | At 1080p |
|---|---|---:|
| Linear depth | R32F | 7.9 MiB |
| View normal | RG16F, octahedral | 7.9 MiB |
| Part ID | RGBA8, unfiltered | 7.9 MiB |
| Albedo | RGBA8 | 7.9 MiB |
| Direct visibility + AO | RG8 | 4.0 MiB |
| Finished colour | RGBA16F | 15.8 MiB |

[I] Approximately 51.4 MiB before hardware depth, intermediate targets and textures. Budget 512 MiB for all scene textures and buffers initially. Check framebuffer support at startup.

[I] Render IDs without blending, colour conversion or multisample averaging. Derive creases from neighbouring normals, occlusions from depth discontinuities, named boundaries from IDs. Multiply ambient illumination by AO, illuminate direct sunlight separately, then apply the selected drawing treatment.

[I] Use geometry when the shot crosses a doorway, sees a staircase, moves around a corner, or requires one building to shadow another. Use flat detail for everything attached closely to a plane.

---

## 5. Make every distance convincing

[I] Compute projected feature width \(p\approx fw/z\), then refine it using projected endpoints for oblique surfaces.

| Projected size | Representation |
|---|---|
| >80 px | Named geometry, profiles, interiors, wear |
| 12–80 px | Layered prefab, baked relief and shadow |
| 2–12 px | Trim texture, simplified silhouette |
| 0.5–2 px | Filtered coverage and tonal variation |
| <0.5 px | Merge into material statistics |

[I] Choose representation from maximum projected size over the shot, or crossfade two representations using absolute camera distance. Avoid stateful LOD hysteresis in a random-access renderer.

**[I] Trim sheets.** Pack 16–32 horizontal moulding, coping, railing and brick bands into a 2048² atlas. Store albedo, normal, height and wear masks. Repeat along the strip in physical units, preserve endcaps and add mip-safe gutters. The same sheet works on projected drawings and meshes.

**[I] Masonry.** Use a 225 × 75 mm brick module including 10 mm mortar. Offset alternate courses by half a module. Vary brick lightness ±6%, hue ±3°, roughness ±0.08; correlate colour over 0.8–2 m patches. Give 3% of bricks chipped corners. For stone, offset joints irregularly and enforce minimum bond overlap.

**[I] Weather.** Generate masks from actual geometry. Accumulate damp below 0.45 m, rain streaks beneath sill ends, splash beside downpipes, chalking on sun-facing planes, polished wear on thresholds and dark deposits inside recesses. Use noise to disturb the boundaries of these masks.

**[I] Street life.** Suspend wires using \(y(t)=\operatorname{mix}(y_0,y_1,t)-4st(1-t)\), sag \(s=0.03\)–\(0.07\) times span. Add sign brackets, utility boxes, balcony plants, bicycle silhouettes and invented figures 1.5–1.9 m tall. Attach feet to the ground plane.

### Windows with rooms inside

[D] Joost van Dongen describes [interior mapping](https://joostdevblog.blogspot.com/2018/09/interior-mapping-real-rooms-without.html), intersecting viewing rays with virtual room surfaces behind a facade.

[I] The following original implementation returns the first wall hit. Local positive Z goes into the room. Both ray and dimensions use the same orthonormal coordinate frame.

```glsl
// GLSL ES 3.00
// Arrays: 0 back, 1 left, 2 right, 3 floor, 4 ceiling.
vec3 room(vec2 uv, vec3 ray, vec3 size, sampler2DArray walls) {
    if (ray.z <= 0.00001) return vec3(0.0);
    vec3 p = vec3(uv * size.xy, 0.0);
    vec3 t = vec3(1e20);

    for (int i=0; i<3; ++i) {
        if (abs(ray[i]) > 1e-6) {
            float stop = ray[i] > 0.0 ? size[i] : 0.0;
            t[i] = (stop-p[i])/ray[i];
        }
    }

    float d = min(t.x,min(t.y,t.z));
    vec3 q = clamp((p+d*ray)/size,0.0,1.0);
    vec2 st = q.xy;
    float layer = 0.0;
    if (t.x <= t.y && t.x <= t.z) {
        st = q.zy;
        layer = ray.x < 0.0 ? 1.0 : 2.0;
    } else if (t.y <= t.z) {
        st = q.xz;
        layer = ray.y < 0.0 ? 3.0 : 4.0;
    }
    return textureLod(walls,vec3(st,layer),0.0).rgb;
}
```

[I] Use a room 3.2 × 2.8 × 4.5 m. Map the aperture into its actual position on the front wall. Add a curtain plane at 0.15 m and furniture cutouts at 1.2 and 2.8 m, testing intersections before the wall hit. Replace fixed LOD with estimated footprint mip selection for distant windows.

[I] Mix reflected environment using \(F=0.04+0.96(1-|N\cdot V|)^5\). At night, assign lit-room probability by household, with connected rooms sharing occupancy. Animate explicitly scheduled changes. An independently flickering checkerboard looks artificial.

---

## 6. Light, atmosphere and illustration

[D] Hoffman and Preetham discuss atmospheric scattering and aerial perspective in [Rendering Outdoor Light](https://www.sci.utah.edu/~jmk/papers/others/GDC02_Scatter_HoffmanPreetham.pdf).

[I] Start in linear RGB with a warm directional sun at elevation 28°, cool hemispherical skylight, and low-frequency ground bounce.

```glsl
vec3 illuminate(vec3 albedo, vec3 n, vec3 sunDir,
                float visibility, float ao, float metres) {
    vec3 sun = vec3(2.6,2.25,1.85)
             * max(dot(n,sunDir),0.0) * visibility;
    vec3 sky = mix(vec3(.18,.13,.10),vec3(.42,.53,.72),
                   clamp(.5+.5*n.y,0.0,1.0));
    vec3 lit = albedo * (sun + sky * mix(.35,1.0,ao));
    float T = exp(-.0025 * metres);
    return mix(vec3(.62,.72,.84),lit,T);
}
```

[I] At extinction 0.0025 m⁻¹, contrast transmission is 78% at 100 m, 47% at 300 m and 8% at 1 km. For dense fog try 0.015 m⁻¹. Grade after atmospheric mixing.

[I] Wet streets use a reflected camera clipped at the pavement plane, sampled through a puddle mask, distorted by 1–4 pixels of normal noise, blurred progressively with roughness. For shafts of sunlight, integrate 12–24 equally spaced shadow-map samples along the visible camera ray at half resolution. Use depth-aware upsampling.

[I] Preserve foreground blacks, middle-distance readable shadows and distant compressed contrast. One sharp foreground occluder, one oblique receding plane and a partially hidden far landmark supply stronger depth cues than uniform blur.

### Seven drawing treatments from the same scene

[D] [Real-Time Hatching](https://gfx.cs.princeton.edu/proj/hatching/) demonstrates coherent, nested hatch textures across tone and resolution.

[I] Apply these treatments to the common buffers.

| Treatment | Recipe at 1080p |
|---|---|
| Pen and ink | Silhouettes 2.2 px, occlusions 1.4, creases 0.8, internal seams 0.45. Multiply weights by `clamp(sqrt(15/z),.35,1.4)`. |
| Watercolour | Quantize into five value washes. Pool pigment within 2–6 px of wet boundaries. Perturb boundaries in surface coordinates. |
| Gouache | Seven opaque value groups, 3–12 px directional patches aligned to surface axes, selectively restored sharp edges. |
| Blueprint | Dark blue ground, white visible edges, 4/3 px dashed hidden edges, dimensions generated from plan coordinates. |
| Etching | Six nested hatch levels, 15°, 65° and 110° families. Place strokes in facade space with filtered line coverage. |
| Matte painting | Full geometry near camera, depth-separated building cards in middle distance, atmospheric skyline plates and independently moving cloud shadows. |
| Pixel art | Render at 480 × 270, palette-map to 32 colours, use fixed ordered dithering, nearest-neighbour ×4 presentation. |

---

## 7. Distance fields and laptop limits

[D] Hart's [Sphere Tracing](https://graphics.stanford.edu/courses/cs348b-20-spring-content/uploads/hart.pdf) describes safe ray advancement using geometric distance bounds.

[I] Use 2D signed distances for decorative cutouts, mortar, repeated arches and mouldings. Reserve 3D marching for limited regions such as carved capitals, caves and elaborate vaulted ceilings.

```glsl
float sdBox(vec3 p, vec3 b) {
    vec3 q = abs(p)-b;
    return length(max(q,0.0))+min(max(q.x,max(q.y,q.z)),0.0);
}

// sceneBound must be a conservative distance bound outside solids.
float march(vec3 ro, vec3 rd, float entry, float exitT, float focal) {
    float t = entry;
    for (int i=0; i<48; ++i) {
        if (t > exitT) break;
        float d = sceneBound(ro+t*rd);
        if (d < max(0.0003,0.35*t/focal)) return t;
        t += 0.9*d;
    }
    return -1.0;
}
```

[I] Normalize `rd` and intersect a tight bounding box first. Nonuniform scale requires a conservative distance correction. Arbitrary noise displacement invalidates safe stepping unless its derivative is bounded.

[I] At 1080p, 48 full-screen steps mean **99.5 million scene evaluations**, before normals or shadows. Restricting marching to 10% coverage and averaging 20 steps reduces that to 4.15 million.

[I] Proposed acceptance budgets are 33 ms for a simplified preview, 100–250 ms for a detailed frame, and 1,000 ms for an offline hero frame. I could not verify throughput on the target laptop. Avoid promising full-screen procedural-city raymarching at interactive rates.

[I] For repeatability, bake procedural topology, pin assets and shader versions, use fixed sample sequences indexed by pixel and absolute frame, and avoid temporal accumulation. Same-machine repeatability should be tested bitwise. Cross-GPU floating-point identity remains unverified; provide a fixed-point CPU raster export path if that guarantee is essential.

---

## 8. Licensing and implementation choices

| Component | Verified source and decision |
|---|---|
| [D] Three.js | [MIT licence](https://raw.githubusercontent.com/mrdoob/three.js/dev/LICENSE). Use `InstancedMesh`, `WebGLRenderTarget`, `examples/jsm/postprocessing/GTAOPass.js`. |
| [D] JavaScript WFC | [`wavefunctioncollapse` 2.1.0](https://raw.githubusercontent.com/kchapelier/wavefunctioncollapse/master/package.json), [MIT](https://raw.githubusercontent.com/kchapelier/wavefunctioncollapse/master/LICENSE). `model.js`, `simple-tiled-model.js`, `overlapping-model.js`. No runtime dependencies declared. |
| [D] Straight skeleton | [StrandedKitty wrapper](https://github.com/StrandedKitty/straight-skeleton) is [MIT](https://raw.githubusercontent.com/StrandedKitty/straight-skeleton/main/LICENSE). Its current CGAL [skeleton package is GPL](https://doc.cgal.org/latest/Straight_skeleton_2/group__PkgStraightSkeleton2.html). |
| [D] Material data | ambientCG [Bricks001](https://ambientcg.com/view?id=Bricks001), 2K-JPG ZIP 15 MB, described as an approximation. [CC0 asset licence](https://docs.ambientcg.com/license/). |
| [D] Geographic data | [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) public domain. Suitable scales include 1:10 million. |
| [D] Detailed maps | [OpenStreetMap](https://www.openstreetmap.org/copyright) uses ODbL. [Full licence](https://opendatacommons.org/licenses/odbl/1-0/), especially §§4.3–4.6. |

[I] Keep CGAL in a separate optional roof-generation executable exchanging polygon and mesh files. I did not verify the complete numerical robustness or dependency licensing of the older pure-TypeScript skeleton implementation.

[D] The [OSM Foundation's film guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines) allow attribution in credits for fictional productions with the copyright URL. Public use of a produced work from a derivative database can trigger database-access obligations under ODbL §4.6.

[I] Keep OSM processing in a separate optional importer, track derived data separately and preserve applicable attribution and database obligations. Separation alone does not discharge them. For the MIT distribution, default to invented maps. Natural Earth lacks street-level detail.

[I] No learned model, model weights, training corpus or human scan is required. Author WFC samples and architectural prefabs internally. I did not verify third-party example tiles, external model packs or raw capture provenance behind individual material products beyond the publisher's asset declarations. Exclude them where provenance is insufficient.

---

## 9. Three proposed inventions

[I] These are untested combinations. I make no claim of patent novelty.

### A. Compile a facade twice, once for drawing and once for rain

[I] Compile every projecting architectural profile into both visual geometry and a directed drainage graph. Roofs feed gutters, gutters feed leaking joints, joints feed ledges, ledges divide runoff around windows.

[I] Accumulate water flux on a 20 mm facade grid. At each downward step, transfer 80% along the downhill direction and spread 20% laterally. Store age-integrated deposits, clean runoff channels and dampness separately.

**Why it might work.** [I] Realistic complexity would follow the same construction that produced the building. Moving a sill would move its stain.

**Failure.** [I] Excessive streaking or an incorrect runoff model makes every building look abandoned.

**Cheapest falsification.** [I] Generate one 8 × 8 m wall with six windows. Move one sill 0.4 m. Reject if its stain fails to follow within 40 mm or if unrelated deposits change.

### B. Spend detail using a predicted image-error budget

[I] Compile every ornament into three representations: actual profile geometry, shaded flat relief and filtered colour. Render an isolated high-detail sample of each unique prefab at 32, 64, 128 and 256 pixels. Measure the error of its cheaper representations over eight lighting directions.

[I] Store the resulting table with the prefab. At shot compilation, select the cheapest version satisfying a given error threshold across its projected sizes and orientations.

**Why it might work.** [I] A tiny iron railing affecting silhouettes could receive more effort than a large nearly featureless wall.

**Failure.** [I] Isolated tests miss shadows cast onto neighbours and view-dependent reflections.

**Cheapest falsification.** [I] Compare a 100-window facade against full detail. Reject if the adaptive version saves less than 40% of rendering time or exceeds 2/255 mean absolute display-RGB error.

### C. Generate a city from its simultaneous shadow drawing

[I] Before choosing individual buildings, supply a coarse desired shadow composition, such as three diagonal dark bands leading toward a lit square.

[I] Rasterize candidate building shadows into a 256 × 144 ground grid. Optimize legal parcel heights, setbacks, rooflines and canopy depths using deterministic coordinate descent. Score shadow disagreement, skyline smoothness, road clearance and deviation from district rules. Test three sun positions to avoid brittle solutions.

**Why it might work.** [I] It turns lighting composition into a problem of arranging real geometry. All subsequent viewpoints inherit coherent shadows.

**Failure.** [I] The optimizer might create implausible tower clusters or overfit one shot.

**Cheapest falsification.** [I] Use 40 rectangular parcels with five height options each. Reject if 20 sweeps cannot reduce shadow-mask error by 30% while keeping every building within its prescribed height range.

---

## 10. Automatic fault detection

[I] Export geometry, part IDs and a diagnostic image for every check.

| Fault | Proposed failure threshold |
|---|---|
| Perspective | Projected structural edges deviate from their predicted vanishing-point lines by >1 px RMS. |
| Verticals | Level camera produces vertical-edge deviation >0.1°. For pitched cameras compare against projected world-up. |
| Scale | Door outside 1.85–2.6 m without explicit exception; displaced furniture support >10 mm. |
| Floating parts | Foot, post or furniture contact gap >5 mm in world space. |
| Repetition | More than three adjacent occupied windows share identical curtain, light, plant and clutter states. |
| Lighting | Predicted shadow endpoint differs from rendered endpoint by >2 px on a hard-shadow test receiver. |
| Occlusion | A hidden ID appears through an opaque nearer surface at any interior test pixel. |
| Animation | Rendering frames 0, 37, 12, 37 produces unequal hashes for frame 37 on the pinned renderer. |
| Detail loss | More than 5% of hero architectural edges disappear against their immediate background at final resolution. |

[I] Reject geometry errors before evaluating artistic quality. Perspective, contact, occlusion and direct shadow agreement have computable answers.

---

## 11. Ranking by expected quality for effort

[I] Subjective engineering estimates, assuming the studio capabilities described in the question.

| Rank | Procedure | Quality / effort | First prototype |
|---:|---|---:|---:|
| 1 | Rectified facade grammar, profiles, projections and shadow masks | 10/10 | 1 day |
| 2 | Hidden geometry with illustrated render passes | 9/10 | 2–4 days |
| 3 | Trim sheets, physical masonry and weather masks | 9/10 | 1 day |
| 4 | Interior mapping and layered window contents | 9/10 | ½–1 day |
| 5 | Support-based furniture and clutter generation | 8/10 | 1–2 days |
| 6 | Atmospheric perspective and depth-based drawing styles | 8/10 | 1 day |
| 7 | Tree growth, scattering and street attachments | 8/10 | 1–2 days |
| 8 | Drainage-derived weathering, invention A | 8/10 | 1–2 days |
| 9 | Procedural districts and optional map import | 7/10 | 3–5 days |
| 10 | Convex roofs and optional straight skeletons | 7/10 | 1–3 days |
| 11 | Measured detail allocation, invention B | 7/10 | 2–4 days |
| 12 | Local WFC decoration | 6/10 | 1 day |
| 13 | Shadow-driven city optimization, invention C | 6/10 | 2–3 days |
| 14 | Local 3D distance-field ornaments | 5/10 | 2 days |
| 15 | Full-screen raymarched cities | 2/10 | Uncertain |

### The one I would build first

[I] **The rectified facade compiler with physical depth and projected shadow masks.** It uses the studio's existing strengths in named drawings, SVG, shaders and compositing. It can produce a detailed architectural still without first implementing a general-purpose scene editor.

### The one-day test picture

[I] **A corner bakery at four in the afternoon.**

[I] Render 1920 × 1080. Two visible walls of an 18 × 12 m, four-storey stone building. Floors 4.2, 3.6, 3.3 and 3.3 m. Six front bays, four side bays. Camera height 1.6 m, yaw 32°, horizontal FOV 56°, shifted principal point. Sun elevation 32°.

[I] Include 30 upper windows, six shop or entrance openings across the visible ground floor, one striped awning, three cornice profiles, recessed glass, two hanging signs, nine balcony planters, three wires, two invented pedestrians, pavement joints and one neighbouring building fading into haze.

[I] Spend two hours on projection and subdivision, two on the window and cornice prefab, two on light and glass, one on weathering and street objects, one on measurement.

**[I] Pass only if all of the following hold.**

- At least 300 independently addressable visible parts.
- Structural perspective error below 1 pixel RMS.
- Twelve measured shadow endpoints within 2 pixels.
- At least six windows with visibly distinct interiors at full resolution.
- No unsupported physical objects or exposed gaps at the building corner.
- A 0.35 m camera translation reveals consistent recess parallax.
- Opening one selected shutter changes its own drawing, occlusion and shadow without regenerating unrelated details.
- Two renders of the same moment match bitwise on the same pinned machine.
- Final frame below 1,000 ms after warm-up, with peak application memory below 4 GB on the target laptop.

[I] If that picture passes, the same compiler can produce a street by instancing buildings, an interior by reversing the surface normals and adding support relations, and a city by replacing distant buildings with progressively cheaper representations. The reusable asset is the construction procedure itself.