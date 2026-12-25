<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-25 for this project. Its own caveats about unverified points still apply. -->

# Drawing detailed pictures by program

[I] **Build a painter whose unit of work is a named, deformable patch of material.** Give each patch a boundary, a coordinate system, a colour field, a relief field, a direction field and a collection of marks. Keep illumination separate from colour. Let patches contain other patches.

[I] This gives an agent six relatively easy problems instead of one extremely difficult problem of specifying a finished picture in coordinates. It also gives the renderer somewhere to attach every eyelash, brick, wrinkle and shadow.

[D] means documented, with a primary source linked. [I] means my design, inference, proposed parameter or experimental target. I used web research only. I have not executed the code, benchmarked the proposed renderer or tested the inventions.

## 1. The representation

[I] Use an intermediate drawing document alongside the existing SVG and layer formats. Compile it into textures, meshes and instance buffers.

```ts
type V2 = [number, number];
type RGB = [number, number, number];

interface Patch {
  id: string;
  parent?: string;
  boundary: string;                // SVG path in rest coordinates
  cage: V2[];
  triangles: [number, number, number][];
  colourPins: { p: V2; rgb: RGB }[];
  heightPins: { p: V2; z: number }[];
  guides: { path: string; role: "ridge"|"valley"|"flow" }[];
  material: string;
  marks: {
    id: number;
    uv: V2;
    angle: number;
    length: number;
    width: number;
    opacity: number;
    seed: number;
  }[];
}
```

[I] Store all marks in **rest coordinates**. Derive their screen coordinates from the animated cage. Compute a stable seed from `(document, patch, feature, ordinal)`, never from the frame number. Keep persistent IDs through subdivision.

[I] Use three frequency bands.

| Band | Representation | At 1080p |
|---|---|---|
| [I] Form | Boundary, cage, colour and relief | 40–800 px |
| [I] Structure | Folds, locks, planes, seams, ornament | 4–80 px |
| [I] Material | Bristles, pores, fibres, scratches | 0.5–6 px |

[I] Save the editable description and cache its compilation. A 2048² RGBA16F texture costs 32 MiB. A dozen full-size intermediate textures cost 384 MiB. Allocate cropped atlases, release scratch buffers and keep large fields at reduced resolution.

## 2. Paint smooth colour without hundreds of paths

| Method | What it gives | Implementation decision |
|---|---|---|
| [D] [Gradient meshes](https://cg.cs.tsinghua.edu.cn/papers/Siggraph_2009_imagevectorization.pdf) | Smooth colour over deformable patches | [I] Tessellate bicubic patches to 8×8 or 16×16 cells. Excellent for cheeks, lips and cloth. |
| [D] [Diffusion curves](https://www-sop.inria.fr/reves/Basilic/2013/OBBWTS13/) | Independently coloured sides of curves, with interpolated interiors | [I] Best general-purpose painting control. Bake in local coordinates. |
| [D] [Thin-plate interpolation](https://www.cs.jhu.edu/~misha/ReadingSeminar/Papers/Finch11.pdf) | Smooth values and controlled slopes | [I] Use for specular bands, gentle muscle transitions and ridge profiles. |
| [D] [Polygonal gradient interpolants](https://www.sciencedirect.com/science/article/pii/S0167839619300780) | Colour interpolation over irregular polygons | [I] Mean value coordinates suit small cages. Precompute weights at mesh vertices. |
| [D] [Random-access vector graphics](https://www.hhoppe.com/proj/ravg/) | Spatially indexed vector textures evaluated on GPU | [I] Use for fabric, ornament, banknote engraving and repeated linework. |

[D] Bang et al.'s [2023 hybrid boundary-integral solver](https://www.dgp.toronto.edu/projects/adaptive-hybrid-biem-diffusion-curves/) combines curved boundaries, a nonuniform quadtree and fast multipole acceleration. It addresses discretisation and scaling problems in diffusion curves.

[I] I would implement the following simpler solver first. For each connected material region, rasterise fixed-colour constraints and solve

\[
4u_p-\sum_{q\sim p}u_q=b_p.
\]

[I] Set \(b=0\) for harmonic filling. Set \(b\) to the discrete negative Laplacian of a reference texture for Poisson cloning. Give every connected component at least one fixed constraint.

### WebGL2 solver

[I] Complete fragment pass below. `pins.a` is one at fixed pixels. `region` is an integer texture. `rhs` contains the forcing term, zero for normal filling. Separate neighbouring regions prevent leakage. The outer boundary uses zero normal derivative.

```glsl
#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform sampler2D oldField, pins, rhs;
uniform usampler2D region;
out vec4 result;

void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    ivec2 hi = textureSize(oldField, 0) - 1;
    vec4 c = texelFetch(pins, p, 0);
    uint id = texelFetch(region, p, 0).r;

    if (id == 0u || c.a > 0.5) {
        result = c;
        return;
    }

    vec3 u = texelFetch(oldField, p, 0).rgb;
    vec3 s = texelFetch(rhs, p, 0).rgb;

    const ivec2 d[4] = ivec2[4](
        ivec2(1,0), ivec2(-1,0),
        ivec2(0,1), ivec2(0,-1)
    );

    for (int i=0; i<4; ++i) {
        ivec2 q = clamp(p+d[i], ivec2(0), hi);
        s += texelFetch(region,q,0).r == id
           ? texelFetch(oldField,q,0).rgb : u;
    }
    result = vec4(mix(u, 0.25*s, 0.8), 1.0);
}
```

[I] Use two framebuffer textures, swap after each fullscreen triangle, disable blending, and request `EXT_color_buffer_float`. Use RGBA32F for solving when available, then convert to half float. Half-float iteration can stall before visually smooth convergence.

[I] For a 512² patch, initialise at 32², run 120 passes, bilinearly prolongate to 64, 128, 256 and 512² with 24 passes each. Rerasterise constraints at every level. For isolated pins, conservatively preserve them during reduction. Scale a nonzero continuous Poisson source by grid spacing squared.

[I] This is nested iteration. For final convergence, compute the residual \(r=b-Au\), restrict it, recursively solve \(Ae=r\) with zero correction at pins, prolongate and add the correction. Repeat with three pre/post smoothing passes. Stop at relative residual below \(10^{-4}\).

[I] Test on a rectangle with left and right constraints 0 and 1. The exact answer is a horizontal linear ramp. Require maximum error below 0.003. Open two-sided curves need explicit cut edges or doubled boundary samples so colour can pass around their ends.

[I] Biharmonic filling minimises squared Laplacian with value and slope constraints. Solve the resulting sparse least-squares problem offline. Two ordinary unconstrained harmonic fills do not implement it.

[I] **Frame budget at 30 fps:** aim for 2 ms cached colour meshes, 4 ms relief lighting, 6 ms marks, 4 ms compositing. Full-resolution iterative solving belongs in the editing cache. These are engineering targets, not measured timings.

## 3. Volume without a 3D model

[D] Johnston's [Lumo](https://wwwisg.cs.uni-magdeburg.de/~stefans/npr/entry-Johnston-2002-LIC.html) approximates lighting on drawings using inferred normals. [CrossShade](https://www-sop.inria.fr/reves/Basilic/2012/SBSS12/) uses construction cross-sections to infer shading.

[I] Implement two complementary modes.

- [I] **Silhouette inflation.** Obtain outward planar normals at the boundary. Harmonic-fill their XY components inward. Reconstruct positive Z with `sqrt(max(0,1-dot(n,n)))`. Pin the centre of a rounded feature to `(0,0)`.
- [I] **Sculpted relief.** Store height in pixels. Start with `sqrt(max(0, 2*R*d-d*d))` for inward distance `d` clamped to `R`. Add signed ridge and valley profiles along curves. Smooth medial-axis creases.

[I] For an invented frontal head 700 px wide, start with five eye widths across the face, eye centres near half head height, nose base around 70%, mouth seam around 79%. Use these as adjustable construction proportions. Give the nose 45–75 px relief, brow 10–20, lids 3–7, lips 6–14. Start with 40–70 named patches.

[I] Normal interpolation is cheap but may describe a non-integrable surface. Use actual height for casting shadows.

### GLSL ES 3.00 relief lighting

[I] The following functions assume UV and XY light directions share axes, height increases toward the viewer, and one texture pixel equals one height unit. `heightTex` contains the assembled top surface, including independently moving occluders.

```glsl
uniform sampler2D heightTex;
uniform vec2 texel;

float H(vec2 p) {
    return textureLod(heightTex, clamp(p,0.0,1.0), 0.0).r;
}

vec3 normalAt(vec2 p) {
    vec2 x = vec2(texel.x,0.0), y = vec2(0.0,texel.y);
    return normalize(vec3(H(p-x)-H(p+x),
                          H(p-y)-H(p+y), 2.0));
}

float visibility(vec2 p, vec3 L) {
    float a = length(L.xy);
    if (L.z <= 0.0) return 0.0;
    if (a < 0.0001) return 1.0;
    vec2 dir = L.xy/a;
    float h = H(p), occ = 0.0;

    for (int i=1; i<=20; ++i) {
        float t = float(i);
        float r = t + 0.18*t*t;
        vec2 q = p + dir*r*texel;
        if (any(lessThan(q,vec2(0))) ||
            any(greaterThan(q,vec2(1)))) break;
        float excess = H(q) - h - r*L.z/a - 0.65;
        occ = max(occ, smoothstep(0.0,1.0+0.06*r,excess));
    }
    return 1.0-occ;
}

float ambientVisibility(vec2 p) {
    float h = H(p), sum = 0.0;
    for (int i=0; i<8; ++i) {
        float a = float(i)*0.785398163;
        vec2 d = vec2(cos(a),sin(a));
        float slope = 0.0;
        for (int j=0; j<4; ++j) {
            float r = 2.0*exp2(float(j));
            slope = max(slope,(H(p+d*r*texel)-h-0.5)/r);
        }
        sum += slope*inversesqrt(1.0+slope*slope);
    }
    return 1.0-0.75*sum/8.0;
}

vec3 shade(vec2 p, vec3 albedo, vec3 L) {
    L = normalize(L);
    vec3 N = normalAt(p);
    float v = visibility(p,L);
    float ao = ambientVisibility(p);
    float diffuse = max(dot(N,L),0.0);
    vec3 halfV = normalize(L+vec3(0,0,1));
    float spec = pow(max(dot(N,halfV),0.0),36.0);
    return albedo*(0.32*ao + 0.88*v*diffuse)
         + vec3(0.08)*spec*v*step(0.001,diffuse);
}
```

[I] Bake ambient visibility at half resolution. For accurate contact under hair or fingers, render a separate receiver height and caster height. March from the receiver through the caster atlas. Add a 1–3 px blurred contact matte weighted by their depth separation.

[I] Failure cases include missed narrow blockers, visible stepping, impossible overhangs and dark rims at depth discontinuities. Derive normals within each patch before assembling the global occlusion atlas. Use several depth sheets for crossed fingers and overlapping hair.

## 4. Complexity by copying

[D] [Image quilting](https://people.csail.mit.edu/billf/www/papers/efrosFreeman.pdf) chooses overlapping samples and cuts low-error seams. [PatchMatch](https://gfx.cs.princeton.edu/pubs/Barnes_2009_PAR/index.php) propagates and randomly improves patch correspondences. [Histogram-preserving noise](https://eheitzresearch.wordpress.com/722-2/) and [hex tiling](https://jcgt.org/published/0011/03/05/) address repetition and contrast loss. [Wang tile mapping](https://graphics.stanford.edu/papers/tile_mapping_gh2004/final/paper_final.pdf) uses matching edges.

[I] Implement these as separate operations.

| Material | Recipe |
|---|---|
| [I] Stone, skin grain, plaster | Gaussianise each decorrelated channel, blend three offset samples with weights divided by `sqrt(dot(w,w))`, inverse-transform by LUT. |
| [I] Bricks, scales, shingles | 16 tiles from two edge labels in four directions. Hash shared edges, preconstruct compatible corners. |
| [I] Brocade and foliage | Quilt 64² samples with 12 px overlaps, minimum-cost seams. |
| [I] Missing background | PatchMatch 7×7 patches, five alternating sweeps, decreasing search radius, prohibit invalid source IDs. |
| [I] Architecture | Instance a parametric bay containing cornice, recess, sash, glazing, curtain and sill. |

[I] For a facade, make decisions hierarchically. One material family per building, one window type per floor, six curtain arrangements, 15% open windows, 7% repairs. Vary dirt by drainage direction. Keep structural alignment exact.

[I] Mirror an eye's construction cage, then change lid openness by 3–7%, brow height by 2–4 px and highlight position according to the common light. Mirroring a finished lit eye duplicates the illumination incorrectly.

[D] [Poly Haven's asset licence](https://polyhaven.com/license) is CC0. Its site and API have separate terms.

[I] Photobash the user's own materials or downloaded CC0 assets into named parts. Rectify perspective, remove broad illumination with a 32–96 px low-pass division, retain the residual, then relight. Never use photographs of identifiable people as the invented character.

## 5. The brush engine

[D] [Hertzmann's painterly renderer](https://mrl.cs.nyu.edu/publications/painterly98/) progressively paints finer curved strokes where the current painting differs from a blurred target. [libmypaint](https://github.com/mypaint/libmypaint/blob/master/COPYING) has a permissive ISC-style licence and exposes [`mypaint_brush_stroke_to`](https://github.com/mypaint/libmypaint/blob/master/mypaint-brush.h).

[I] Use libmypaint as an optional reference rasteriser, with original presets. Build the runtime from instanced quads carrying an atlas index, transform, colour, opacity and seed. Twenty thousand instances at 48 bytes each require 960 kB of instance data.

[I] Compute edge tangents from the structure tensor of linear luminance. Combine tangents and authored guides in doubled-angle space so opposite directions agree.

```ts
function flow(
  xx: number, xy: number, yy: number,
  guide: number, weight: number
): number {
  // Tensor's minor eigenvector, blended with an axial guide.
  const x = yy - xx + weight * Math.cos(2 * guide);
  const y = -2 * xy + weight * Math.sin(2 * guide);
  return 0.5 * Math.atan2(y, x);
}
```

[I] At widths 32, 16, 8, 4 and 2 px, blur the target by `0.45*width`; score cells by colour residual multiplied by importance. Use importance 3 around eyelids and lips, 1 on most surfaces and 0.35 in peripheral background. Start strokes at local maxima. Integrate along the direction field in steps of half a width. Stop at boundaries, excessive curvature or worsening error.

| [I] Preset | Width | Length/width | Opacity | Construction |
|---|---:|---:|---:|---|
| Oil | 5–28 px | 3–9 | .65–.98 | 8–24 bristle grooves, raised edges |
| Gouache | 8–40 | 2–5 | .85–1 | Flattened tip, 4% edge erosion |
| Pencil | .7–2.2 | 12–60 | .12–.45 | Paper threshold, three pressure levels |
| Ink | .6–5 | 5–40 | .9–1 | Taper both ends, 0–2% wobble |
| Engraving | .65–1.4 | 20–100 | 1 | Spacing 2–7 px, second hatch at 55° |
| Airbrush | 24–150 | 1–3 | .025–.12 | Gaussian footprint, spacing 10% diameter |

[I] Store each mark's centre and two endpoints in rest-space triangles with barycentric weights. Transform all three with the current deformation. This transports width and direction. Generate the finest stroke set once, then fade detail by projected diameter. Re-running stroke placement per frame produces swimming and popping.

## 6. Turning references into editable layers

[I] The reliable distribution path is classical segmentation plus constrained tracing.

1. [I] Quantise in OKLab to 12–32 colours. Preserve a separate edge image using Gaussian blur σ=1.2 followed by Sobel gradients, nonmaximum suppression and hysteresis.
2. [I] Ask the agent for foreground and background points per named part. Run GrabCut with five iterations. [D] [OpenCV example](https://github.com/opencv/opencv/blob/5.x/samples/python/grabcut.py), [Apache-2.0 licence](https://github.com/opencv/opencv/blob/master/LICENSE).
3. [I] Erode and dilate masks by 3–8 px to form a trimap. Estimate local foreground/background colours and project observed colour onto their connecting line to estimate alpha. Flag low-contrast ambiguous pixels.
4. [I] Trace masks separately, fit colour fields within each, preserve high-frequency residuals and reconstruct concealed margins.

### Tracing choices

| Tool | Evidence and decision |
|---|---|
| [D] [VTracer](https://github.com/visioncortex/vtracer), [MIT](https://github.com/visioncortex/vtracer/blob/master/LICENSE) | Colour clustering, stacked shapes or cutout mosaic. [CPU benchmark discussion](https://github.com/visioncortex/vtracer/discussions/67) reports 7.779 seconds for one release configuration on a 5 MiB JPEG. [I] First choice. |
| [D] [Potrace](https://potrace.sourceforge.net/) | Binary outlines, GPL or separate commercial licence. [I] Optional executable for ink and masks. |
| [D] [AutoTrace](https://github.com/autotrace/autotrace/) | GPL/LGPL components, outline and centreline facilities. [I] Optional executable. |
| [D] [StarVector](https://github.com/joanrod/star-vector), [1B weights](https://huggingface.co/starvector/starvector-1b-im2svg) | Apache-2.0 code and model card, SVG code generation. [I] Approximately 2 GB raw FP16 parameters. [D] [SVG-Stack](https://huggingface.co/datasets/starvector/svg-stack) is the training corpus. [I] I could not establish per-item licensing. Exclude. |

### Small model audit

| Task | Code and weights | Training data and verdict |
|---|---|---|
| [D] Prompted masks | [MobileSAM](https://github.com/ChaoningZhang/MobileSAM), [Apache-2.0 code](https://github.com/ChaoningZhang/MobileSAM/blob/master/LICENSE), `weights/mobile_sam.pt`, 9.66M parameters, authors report ~3 seconds on Mac i5 CPU | [D] Distilled using a subset of [SA-1B](https://ai.meta.com/datasets/segment-anything/), limited licence. [I] Separate weight grant insufficiently verified. Exclude. |
| [D] Portrait alpha | [MODNet](https://github.com/ZHKKKe/MODNet) explicitly licenses code and models Apache-2.0. [`modnet_photographic_portrait_matting.ckpt`](https://github.com/ZHKKKe/MODNet/blob/master/onnx/README.md) | [D] [Paper, p.6](https://arxiv.org/pdf/2011.11961) describes ~3,000 Flickr foregrounds, Open Images backgrounds and SPS pretraining. [I] Individual permissions unverified. Exclude. |
| [D] Relative depth | [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2), [Apache-2.0 weights](https://huggingface.co/depth-anything/Depth-Anything-V2-Small), `depth_anything_v2_vits.pth`, 24.8M parameters | [D] [Training sources](https://arxiv.org/html/2406.09414v2) include 11.1M SA-1B images. [I] ~99 MB FP32 parameters. Exclude. |
| [I] Normals | Derive from authored relief or permitted depth | [I] No downloaded weights. I could not verify a sufficiently small, independently cleared normal estimator including its scan data. |

[I] The data restrictions and model licences are separate questions. These exclusions apply the studio's requested conservative provenance rule. I have not established comparable CPU timings for the remaining models or tracers.

[D] [ONNX Runtime Web](https://onnxruntime.ai/docs/get-started/with-javascript/web.html) supports multiple execution providers including WASM, WebGPU and WebNN. [MIT licence](https://github.com/microsoft/onnxruntime/blob/main/LICENSE). [Transformers.js](https://github.com/huggingface/transformers.js) is Apache-2.0 and supports disabling remote models.

[I] Package runtime binaries locally. Try WebGPU and fall back to WASM. Test WebNN per exported graph. Cache inferred fields as document assets, preserving offline deterministic playback.

## 7. Optimisation as the agent's hand

[D] [DiffVG](https://github.com/BachiLi/diffvg/blob/master/LICENSE) is Apache-2.0. Its [CMake configuration](https://github.com/BachiLi/diffvg/blob/master/CMakeLists.txt) permits `-DDIFFVG_CUDA=OFF`. [LIVE](https://github.com/Picsart-AI-Research/LIVE-Layerwise-Image-Vectorization) progressively fits SVG layers, Apache-2.0. [Optimize & Reduce](https://github.com/ajevnisek/optimize-and-reduce) uses top-down optimisation and pruning, MIT.

[D] Newer representations worth studying include [GaussianImage, ECCV 2024](https://github.com/Xinjie-Q/GaussianImage), MIT, CUDA implementation, and [Bézier Splatting, 2025](https://github.com/xiliu8006/Bezier_splatting), MIT, Gaussian-based curve rendering. The latter repository identifies further work on its layer-wise training configuration.

[I] Reimplement their useful primitives in WebGL2. Fit each named region independently. Use elliptical Gaussian splats for colour residuals and Bézier ribbons for directional features. Do not import their example datasets.

[I] The following closed-form colour fit makes greedy optimisation inexpensive. `a` includes footprint and opacity, `dst` is the current painting, and `target` is one desired channel.

```ts
function fitChannel(
  a: Float32Array, dst: Float32Array, target: Float32Array
): number {
  let numerator = 0, denominator = 0;
  for (let i = 0; i < a.length; i++) {
    numerator += a[i] * (target[i] - (1-a[i])*dst[i]);
    denominator += a[i] * a[i];
  }
  return Math.max(0, Math.min(1, numerator/(denominator+1e-12)));
}
```

[I] Sample 64 candidate shapes around each residual maximum. Evaluate only intersecting 32² tiles. Refine the best four with eight geometry mutations. Accept improvements exceeding a complexity penalty. [D] [Primitive](https://github.com/fogleman/primitive), MIT, demonstrates sequential primitive fitting.

[I] WebGL2 can rasterise candidate tiles into an atlas and reduce squared errors through successive 2×2 passes. WebGPU can use compute workgroups and analytic Gaussian derivatives. Use CMA-ES for 8–24 coupled parameters such as eyelid curvature and nose relief. Avoid full covariance optimisation across thousands of marks.

[I] Optimise against three poses with shared parameters. Penalise displacement from anatomical landmarks, reversed triangles, boundary crossings and unnecessary marks. Otherwise optimisation finds a beautiful static pile of fragments that falls apart when animated.

## 8. Optional local generation

[D] [SinGAN](https://github.com/tamarott/SinGAN) learns from a single image and supports harmonisation. Its [LICENSE.txt](https://github.com/tamarott/SinGAN/blob/master/LICENSE.txt) grants permissive rights.

[I] Train from scratch exclusively on a user-owned texture or CC0 material. Use no supplied checkpoints, demonstration images or pretrained evaluation networks. This is the clearest neural generation route I found under the requested data rules. CPU training time remains unverified.

[D] [Generative Patch Nearest Neighbours](https://github.com/WeizmannVision/DropTheGAN) supports CPU execution. Its quoted two-second generation is for 250×180 on a Tesla V100. [I] Reimplement the algorithm independently because I could not verify a suitable repository licence.

[D] [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp) is MIT. An [M1 CPU benchmark](https://github.com/leejet/stable-diffusion.cpp/discussions/31) reports 251.95 seconds for 512², 20 steps on an early implementation. This measures runtime feasibility only.

[D] [CommonCanvas-S-C](https://huggingface.co/common-canvas/CommonCanvas-S-C) lists CC-BY-SA-4.0. Its catalogue includes [share-alike images](https://huggingface.co/datasets/common-canvas/commoncatalog-cc-by-sa). [I] Keep it outside the studio. I could not clear a general-purpose text-to-image checkpoint and its complete training chain against the stated whitelist.

[I] For controllable generation, condition patch matching on a descriptor containing colour, edge distance, normal XY, depth and material ID. Reject mismatched IDs. Generate once in rest space, recover the residual and attach it to the original drawing. This preserves the agent's geometry regardless of the generator's output.

## 9. Three inventions to test

[I] These are proposed combinations. I have neither tested them nor established research priority.

### A. Paint with imaginary lights

[I] An agent specifies how a cheek or architectural moulding should appear under four imaginary lights using simple gradient curves. Convert opposing light differences into target slopes and recover a single relief by Poisson integration.

[I] For lights \((\pm s,0,c)\), unclipped Lambertian intensities give \(n_x=(I_+-I_-)/(2s\rho)\). Repeat vertically, recover \(n_z\), then integrate slopes \(-n_x/n_z,-n_y/n_z\).

[I] **Why:** describing four broad bands of brightness can be easier than specifying a convincing surface. Integrability removes inconsistent local guesses.

[I] **Breaks:** painted highlights, occlusion and inconsistent opposite views. **Kill test:** give it a known ellipsoid and nose wedge at 256². Reject if median normal error exceeds 8° on illuminated interiors.

### B. A brush that repairs deformation

[I] Precompute where an animated cage stretches. Place reserve strokes in rest coordinates, each with a fixed ID and a continuous activation function of the local deformation's largest singular value. Fade additional fibres in between stretch factors 1.15 and 1.65. Compensate opacity to preserve average darkness.

[I] **Why:** existing marks remain attached while newly exposed surface receives comparable detail. **Breaks:** topology changes and rapid compressions. **Kill test:** stretch an engraved sleeve to twice its width. Reject if mean darkness changes over 5% or tracked marks drift over 0.75 px.

### C. Copy the deviations, not the object

[I] Rectify eight different windows into a common construction cage. Compute their median material and geometry. Extract independent residuals for masonry, dirt, reflected sky, curtains, cracks and opening state. Generate new windows by recombining compatible residuals, retaining a building-wide weather field.

[I] **Why:** the repeated construction gives credibility, while the separately recombined deviations obscure duplication. **Breaks:** distinctive cracks, incompatible perspective and reflections. **Kill test:** render 100 bays using eight sources. Reject if more than 5% of nonadjacent pairs have high-pass normalised correlation above 0.85 after masking common structure.

## 10. Ranking by expected picture quality per engineering effort

[I] Relative ranking for this particular studio, including the proposed inventions.

| Rank | Procedure | Initial engineering effort |
|---:|---|---:|
| 1 | Named material patches, masks and varied instancing | 2–4 days |
| 2 | Relief lighting, contact shadows and baked AO | 2–4 days |
| 3 | Reference segmentation, tracing and residual textures | 3–5 days |
| 4 | Gradient meshes and harmonic colour filling | 3–6 days |
| 5 | Directional, error-driven instanced strokes | 4–7 days |
| 6 | Deviation recombination, invention C | 3–6 days |
| 7 | Quilting, Wang tiles and histogram-preserving noise | 4–7 days |
| 8 | Imaginary-light sculpting, invention A | 3–5 days |
| 9 | Greedy fitted splats and ribbons | 5–10 days |
| 10 | Deformation repair, invention B | 3–6 days |
| 11 | Biharmonic and boundary-integral drawing | 2–4 weeks |
| 12 | Differentiable fitting and CMA-ES | 2–5 weeks |
| 13 | Single-example neural generation | Uncertain |
| 14 | Downloaded general-purpose models | Blocked by provenance audit |

## Build this first

[I] **One new `materialPatch` layer**, with SVG boundary, rest-space UVs, colour pins, relief pins, clipped instanced strokes and directional lighting. Implement it initially inside the existing live web-page layer. Expose its JSON and its diagnostic buffers to the agent.

[I] This one addition supports faces, engraved objects, cloth, buildings and streets. It also supplies the editable structure needed by every subsequent optimiser.

## One-day test picture

[I] **A fictional carved wooden face above an ornate green door, lit through a street awning.** Use a frontal invented carving to test facial proportions, complex relief and architectural repetition in one still.

[I] At 1920×1080, allocate 760×880 px to the face. Construct 36 facial patches, 12 relief curves, 24 colour pins, 16 carved hair locks, 240 engraved grooves, 40 repeated leaf ornaments, 60 brass studs and 8,000 wood-grain marks. Use one CC0 wood material or procedural grain. Animate the eyes, mouth corners, two locks, door and light independently.

| [I] Acceptance test | Pass |
|---|---|
| Semantic editing | At least 50 independently addressable parts |
| Colour solver | Linear-ramp maximum error <0.003 |
| Matte integrity | <0.1% unintended uncovered interior pixels |
| Relief | Nose casts a shadow that changes sides with the light |
| Attachment | <0.75 px error at 100 tracked material points |
| Determinism | Identical same-device frame hashes after random seeks |
| Performance | Cached 1080p render p95 ≤33.3 ms on target laptop |
| Still quality | At least four of five independent viewers recognise convincing carved volume, wood and recessed ornament at 100% zoom |

[I] The decisive test is to extinguish the original light and move another across the carving. If the cheeks, eyelids, hair, wood grain and ornament continue to read as one coherent object, the representation has earned its place in the studio.