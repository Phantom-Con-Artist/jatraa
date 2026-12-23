<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-23 for this project. Its own caveats about unverified points still apply. -->

# 1. Engine selection

**[I] Build the production renderer on `three@0.188.0`, using `WebGLRenderer`. Keep the film format independent of Three.js. Introduce WebGPU as a second rendering backend when a particular feature justifies it, starting with path tracing.** [Three r188 release](https://github.com/mrdoob/three.js/releases/tag/r188) · [WebGLRenderer source](https://github.com/mrdoob/three.js/blob/r188/src/renderers/WebGLRenderer.js)

The decisive feature is the ability to render directly into a framebuffer owned by the existing compositor. That removes a texture transfer, a second graphics context, and a substantial class of colour and synchronization problems.

### Evidence and version conventions

- **[P]** Peer-reviewed research or a published standard.
- **[D]** Official documentation, implementation, release, package metadata or licence.
- **[B]** Practitioner experience or measurements.
- **[I]** My engineering recommendation, derivation, estimate or proposed budget.

**[D]** The version snapshot below is based on sources available on **23 December 2026**. Some package indexes disagree with upstream releases. For example, the Three.js repository and current distribution contain r188, even though some search results still advertise r187. [Three releases](https://github.com/mrdoob/three.js/releases) · [Distribution](https://cdn.jsdelivr.net/npm/three/build/)

**[I] Measurement limitation.** I could inspect upstream sources and published distribution information. I could not run a local bundler or GPU benchmarks. The sandbox blocked direct registry access and the approval request for that access failed. I distinguish published sizes, calculated memory requirements and suggested engineering budgets below. I found no credible, directly comparable December 2026 benchmark covering all these engines on a Vega 8.

## 1.1 Engine comparison

### Integration and distribution

| Engine | Version and licence [D] | Distribution size | Existing WebGL2 context and framebuffer | Headless Chromium | Determinism [I] |
|---|---|---|---|---|---|
| Three.js `WebGLRenderer` | [0.188.0, MIT](https://github.com/mrdoob/three.js/tree/r188) | [D] Core 1.43 MB + renderer module 659.19 KB, unminified. [Files](https://cdn.jsdelivr.net/npm/three/build/) | [D] Existing context, external framebuffer, explicit state reset. [Source](https://github.com/mrdoob/three.js/blob/r188/src/renderers/WebGLRenderer.js) | [I] Excellent fit, subject to actual GL capabilities | High control over evaluation and rendering |
| Three.js `WebGPURenderer`, WebGL2 backend, TSL | [0.188.0, MIT](https://github.com/mrdoob/three.js/tree/r188) | [D] WebGPU module 1.37 MB, nodes module 1.04 MB, plus shared code, unminified. [Files](https://cdn.jsdelivr.net/npm/three/build/) | [D] Existing GL context and backend reset. [I] External framebuffer integration requires additional backend work. [Source](https://github.com/mrdoob/three.js/blob/r188/src/renderers/webgl-fallback/WebGLBackend.js) | [I] GL fallback viable | High control, more hidden render infrastructure |
| Babylon.js | [9.40.0, Apache-2.0](https://github.com/BabylonJS/Babylon.js/releases) | [I] Budget 0.5–1.5 MB gzip for a selective PBR integration. Unmeasured | [D] Accepts GL context and has state-cache invalidation. [I] Direct foreign framebuffer use needs an adapter. [Engine](https://doc.babylonjs.com/typedoc/classes/BABYLON.Engine) | [I] Good | Requires disabling autonomous scene updates |
| PlayCanvas | [2.25.0, MIT](https://github.com/playcanvas/engine/releases) | [I] Budget 0.4–1 MB gzip. Unmeasured | [D] `options.gl` supported. [I] External framebuffer ownership less convenient. [Source](https://github.com/playcanvas/engine/blob/main/src/platform/graphics/webgl/webgl-graphics-device.js) | [I] Good | Good with manual frame control |
| Google Filament WASM | [1.82.0, Apache-2.0](https://github.com/google/filament/releases/tag/v1.82.0) | [D] **1.82 MB** compressed web release archive. [Release](https://github.com/google/filament/releases) | [D] Emscripten-managed GL integration. [I] Poor fit for arbitrary borrowed FBOs. [Bindings](https://github.com/google/filament/blob/main/web/filament-js/extensions.js) | [I] Possible, more integration testing | Strong native rendering model, less accessible state |

**[I]** For Three.js WebGL, reserve approximately **180–300 KB gzip** for an initial tree-shaken renderer integration, excluding loaders, fonts, compressed texture decoders and assets. This is a planning allowance. I found no reproducible minimal PBR bundle measurement for r188 that I would quote as a measured result.

**[I]** An Electron application should give considerably more weight to initialization time, shader compilation, GPU memory, dependency stability and debugging than to another few hundred kilobytes of application distribution.

### Physical material support

The categories below distinguish an implemented physical material parameter from full light transport. A supported transmission property does not establish correct nested dielectric refraction.

| Feature | Three WebGL | Three TSL | Babylon | PlayCanvas | Filament |
|---|---|---|---|---|---|
| Transmission/refraction | Yes | Yes | Yes | Yes | Yes |
| Dispersion | Yes | Yes | Yes | Unverified | Unverified |
| Clearcoat | Yes | Yes | Yes | Yes | Yes |
| Sheen | Yes | Yes | Yes | Yes | Cloth model |
| Iridescence | Yes | Yes | Yes | Yes | Unverified |
| Anisotropic specular | Yes | Yes | Yes | Yes | Yes |
| Subsurface scattering | Custom approximation | Custom/node material | Built-in approximation | Custom/unverified | Dedicated shading model |
| Custom shaders | GLSL | TSL, generated GLSL/WGSL | GLSL/WGSL, node materials | Shader chunks | Compiled material language |

[D] Sources by column — [Three MeshPhysicalMaterial](https://threejs.org/docs/pages/MeshPhysicalMaterial.html), [Three physical node material](https://github.com/mrdoob/three.js/blob/r188/src/materials/nodes/MeshPhysicalNodeMaterial.js), [Babylon PBR](https://doc.babylonjs.com/features/featuresDeepDive/materials/using/masterPBR), [PlayCanvas StandardMaterial](https://api.playcanvas.com/engine/classes/StandardMaterial.html), [Filament materials](https://google.github.io/filament/main/materials.html).

[I] Unverified means I did not establish the corresponding feature in the current public web implementation. It should not be interpreted as proof that the engine lacks it.

### Lighting, shadows and post-processing

| Engine | Shadows | AO | Reflections | DOF |
|---|---|---|---|---|
| Three WebGL | Shadow maps, PCF, VSM | GTAO/SAO/SSAO add-ons | PMREM, cube capture, planar, SSR add-on | Bokeh add-ons or custom accumulation |
| Three WebGPU/TSL | Shadow nodes and maps | GTAO nodes | Environment, reflector and screen-space nodes | DOF nodes |
| Babylon | PCF, PCSS, cascaded and other filters | SSAO2 | Reflection probes, mirrors, SSR | Rendering pipeline |
| PlayCanvas | Filtered maps, cascades, shadow atlas | Camera frame/post effects | Environment atlas, probes, custom planar | Camera frame/post effects |
| Filament | PCF, VSM, contact-shadow options | Native SSAO | IBL and screen-space functionality | Native post-processing |

[D] [Three shadow maps](https://threejs.org/docs/pages/WebGLRenderer.html) · [Three add-ons](https://github.com/mrdoob/three.js/tree/r188/examples/jsm/postprocessing) · [Three TSL nodes](https://github.com/mrdoob/three.js/tree/r188/examples/jsm/tsl) · [Babylon shadows](https://doc.babylonjs.com/features/featuresDeepDive/lights/shadows) · [PlayCanvas CameraFrame](https://api.playcanvas.com/engine/classes/CameraFrame.html) · [Filament View](https://github.com/google/filament/blob/main/filament/include/filament/View.h).

[I] Filament's native feature set and its JavaScript bindings need separate qualification. I could not verify that every native post-processing control is exposed by the 1.82 WASM API.

**[I] Other serious option:** retain the current compositor and develop an entirely custom mesh renderer. This gives maximum control of sorting, AOVs, transparency and sampling. It also makes the editor responsible for skinning, morph targets, glTF materials, IBL prefiltering, shadow rendering and shader permutation management. I would develop custom subsystems selectively underneath the Three integration.

## 1.2 Exact shared-context integration

[D] Three r188 implements `setRenderTargetFramebuffer()` inside `WebGLRenderer`. Its external-framebuffer branch binds the supplied framebuffer, applies the target viewport and scissor state, and returns before allocating the usual render-target attachments. This is the most important implementation detail in the comparison. [r188 source, lines 2779 onward](https://github.com/mrdoob/three.js/blob/r188/src/renderers/WebGLRenderer.js#L2779-L2825)

[D] `resetState()` invalidates the renderer's cached GL state and binding state. [Implementation](https://github.com/mrdoob/three.js/blob/r188/src/renderers/WebGLRenderer.js#L3439)

### Proposed adapter

[I] The following is a source-derived TypeScript integration for r188. I have not executed it against your compositor. The compositor owns `fbo`, its colour texture and its depth attachment.

```ts
import * as THREE from "three";

type ExternalFboRenderer = THREE.WebGLRenderer & {
  setRenderTargetFramebuffer(
    target: THREE.WebGLRenderTarget,
    framebuffer: WebGLFramebuffer
  ): void;
};

export function createSceneRenderer(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext
) {
  if (!gl.getExtension("EXT_color_buffer_float")) {
    throw new Error("RGBA16F rendering unavailable");
  }

  const renderer = new THREE.WebGLRenderer({
    canvas,
    context: gl,
    alpha: true,
    premultipliedAlpha: true,
    antialias: false
  }) as ExternalFboRenderer;

  renderer.setPixelRatio(1);
  renderer.autoClear = false;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  return renderer;
}

export function createTargetDescriptor(
  width: number,
  height: number
) {
  const target = new THREE.WebGLRenderTarget(width, height, {
    format: THREE.RGBAFormat,
    type: THREE.HalfFloatType,
    colorSpace: THREE.LinearSRGBColorSpace,
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false,
    samples: 0
  });

  target.viewport.set(0, 0, width, height);
  target.scissor.set(0, 0, width, height);
  target.scissorTest = false;

  return target;
}

export function renderSceneLayer(
  renderer: ExternalFboRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget,
  fbo: WebGLFramebuffer,
  invalidateCompositorState: () => void
) {
  const gl = renderer.getContext() as WebGL2RenderingContext;

  renderer.resetState();

  try {
    renderer.setRenderTargetFramebuffer(target, fbo);
    renderer.setRenderTarget(target);

    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);

    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
  } finally {
    renderer.setRenderTarget(null);
    renderer.resetState();
    invalidateCompositorState();
  }
}
```

[I] For a dedicated 3D layer, allocate its attachments once and reuse them.

```ts
gl.bindTexture(gl.TEXTURE_2D, colorTexture);

gl.texStorage2D(
  gl.TEXTURE_2D, 1, gl.RGBA16F, width, height
);

gl.texParameteri(
  gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR
);
gl.texParameteri(
  gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR
);

gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer);

gl.renderbufferStorage(
  gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height
);

gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

gl.framebufferTexture2D(
  gl.FRAMEBUFFER,
  gl.COLOR_ATTACHMENT0,
  gl.TEXTURE_2D,
  colorTexture,
  0
);

gl.framebufferRenderbuffer(
  gl.FRAMEBUFFER,
  gl.DEPTH_ATTACHMENT,
  gl.RENDERBUFFER,
  depthBuffer
);

if (
  gl.checkFramebufferStatus(gl.FRAMEBUFFER) !==
  gl.FRAMEBUFFER_COMPLETE
) {
  throw new Error("Incomplete 3D framebuffer");
}
```

[D] `EXT_color_buffer_float` supplies floating-point renderability in WebGL2. [Khronos extension](https://registry.khronos.org/webgl/extensions/EXT_color_buffer_float/)

### Seven integration details that matter

1. **[D] External FBO support is source-level API.** Pin Three to an exact release and maintain a small compatibility adapter. Its public TypeScript declarations might not expose this function. [Renderer source](https://github.com/mrdoob/three.js/blob/r188/src/renderers/WebGLRenderer.js)

2. **[I] Do not call `renderer.setSize()` on the borrowed canvas.** That can resize the compositor's drawing buffer. Configure the target descriptor instead.

3. **[I] Treat `target.texture` as a descriptor.** The supplied attachment is the actual colour texture. Three has not necessarily initialized a normal Three-owned texture for that descriptor.

4. **[I] Keep attachment ownership explicit.** Use a separate descriptor for each allocation lifetime. Audit the disposal path before calling `target.dispose()` on an externally backed target. Three's ordinary target cleanup contains framebuffer deletion code. [D] [WebGLTextures](https://github.com/mrdoob/three.js/blob/r188/src/renderers/webgl/WebGLTextures.js)

5. **[I] Both renderers must invalidate their caches.** Restore the compositor's framebuffer, viewport, VAO, program, active texture, samplers, blending, depth, stencil, scissor, pixel-store and colour-mask settings. Avoid hundreds of `gl.getParameter()` calls per frame.

6. **[I] Eliminate feedback loops.** A scene cannot sample the same attachment to which it is currently rendering. Render a 2D input layer into a separate texture before the 3D pass.

7. **[I] Keep `scene.background = null` for transparent output.** Supply lighting through `scene.environment`. A visible background is a separate operation.

### Premultiplied alpha

[D] The renderer constructor's `premultipliedAlpha` affects canvas integration. Three materials also have their own `premultipliedAlpha` setting and blending implementation. [Material](https://threejs.org/docs/pages/Material.html) · [WebGLState](https://github.com/mrdoob/three.js/blob/r188/src/renderers/webgl/WebGLState.js)

[I] Make the actual framebuffer contract testable:

\[
C_{\text{out}}=C_s\alpha_s+C_d(1-\alpha_s)
\]

\[
\alpha_{\text{out}}=\alpha_s+\alpha_d(1-\alpha_s)
\]

[I] With a custom shader returning premultiplied colour, use:

```glsl
outColor = vec4(linearRadiance * coverage, coverage);
```

```ts
gl.blendFuncSeparate(
  gl.ONE, gl.ONE_MINUS_SRC_ALPHA,
  gl.ONE, gl.ONE_MINUS_SRC_ALPHA
);
```

[I] Do not apply this multiplication twice to stock Three materials. Test straight and premultiplied custom materials separately.

[I] The first automated integration tests should include a 50%-opaque linear-red quad over transparent black, two overlapping quads, an HDR emissive value of 4.0, a textured transparent edge and an opaque object against a transparent background. Read back the linear values before display conversion.

## 1.3 WebGPU, TSL and the other engines

[D] Three's WebGL fallback accepts the existing context via its backend parameters. It also implements a backend state reset. [WebGLBackend r188](https://github.com/mrdoob/three.js/blob/r188/src/renderers/webgl-fallback/WebGLBackend.js#L213)

```ts
import * as THREE from "three/webgpu";

const renderer = new THREE.WebGPURenderer({
  canvas,
  context: gl,
  forceWebGL: true,
  alpha: true
});

await renderer.init();
```

[D] [WebGPURenderer](https://threejs.org/docs/pages/WebGPURenderer.html) · [TSL documentation](https://github.com/mrdoob/three.js/wiki/Three.js-Shading-Language).

[I] I did not find a verified equivalent of the classic renderer's arbitrary external-FBO hook in the common WebGPU renderer API. The WebGL fallback can be adapted by modifying the backend's render-pass attachment handling.

[I] A native WebGPU device cannot directly consume a `WebGLFramebuffer` object. Plan an explicit transfer boundary or eventually move the compositor to WebGPU.

[D] Babylon's relevant integration calls include:

```ts
const engine = new BABYLON.Engine(gl, false, {
  preserveDrawingBuffer: false,
  stencil: false
});

engine.wipeCaches(true);

scene.imageProcessingConfiguration.isEnabled = false;
scene.render(false);

engine.wipeCaches(true);
```

[D] [Babylon Engine API](https://doc.babylonjs.com/typedoc/classes/BABYLON.Engine) · [Image processing](https://doc.babylonjs.com/features/featuresDeepDive/postProcesses/usePostProcesses).

[I] The code demonstrates context borrowing and cache invalidation. It does not establish a safe route for rendering into an arbitrary pre-existing FBO. Babylon's `bindFramebuffer()` operates on its own render-target abstractions. I would require a tested adapter before choosing it.

[D] PlayCanvas accepts:

```ts
const device = new pc.WebglGraphicsDevice(canvas, {
  gl,
  antialias: false,
  alpha: true
});
```

[D] [PlayCanvas WebGL device source](https://github.com/playcanvas/engine/blob/main/src/platform/graphics/webgl/webgl-graphics-device.js).

[I] I found no complete supported public sequence for PlayCanvas or Filament that accomplishes all of foreign-FBO rendering, linear half-float output, state restoration and borrowed resource lifetime management. I would not invent one.

### Headless Chromium

[D] Chromium documents SwiftShader's explicit software-rendering configuration and the security implications of enabling software WebGL fallback. [Chromium SwiftShader documentation](https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md)

[I] At export-worker startup, run a capability test rather than identifying support by the user agent.

```text
WebGL2 context creation
EXT_color_buffer_float
actual RGBA16F framebuffer completeness
RGBA16F draw, blend and readback
MAX_TEXTURE_SIZE
MAX_RENDERBUFFER_SIZE
MAX_DRAW_BUFFERS
MAX_TEXTURE_IMAGE_UNITS
MAX_SAMPLES
shader precision
context-loss recovery
```

[I] Keep a software renderer profile with smaller targets and fewer expensive passes. Do not make WebGPU availability a prerequisite for exporting an ordinary film.

---

# 2. Offline quality from rasterization

## 2.1 Use one multidimensional sample sequence

[P] Distributed ray tracing established the use of distributed samples across lens position, time, light position and reflection direction. Low-discrepancy sequences improve coverage over independent random sampling. [Cook, Porter and Carpenter, 1984](https://dl.acm.org/doi/10.1145/800031.808590) · [Sobol samplers](https://www.pbr-book.org/4ed/Sampling_and_Reconstruction/Sobol_Samplers)

[I] A rasterizer can use the same sampling organization for the dimensions that can be expressed through camera, object and light parameters.

**[I] Use a single sequence of 16–256 joint samples.** Do not multiply 16 antialiasing passes by 16 DOF passes by 16 shutter passes by 16 shadow passes.

| Dimensions | Parameter | Mapping [I] |
|---|---|---|
| 0–1 | Pixel filter | Subpixel projection jitter |
| 2–3 | Lens | Concentric square-to-disk mapping |
| 4 | Shutter | Uniform or inverse shutter-weight CDF |
| 5–6 | Key-light surface | Sample rectangle or disk |
| 7–8 | Secondary light | Independently scrambled surface sample |
| 9–10 | Glossy reflection | GGX-compatible direction sample where supported |
| 11+ | Other stochastic effects | Independently assigned dimensions |

[P] [Sampling a multidimensional function](https://www.pbr-book.org/4ed/Sampling_and_Reconstruction) · [Square-to-disk mapping](https://www.pbr-book.org/4ed/Monte_Carlo_Integration/Transforming_between_Distributions).

[I] Generate a fixed Owen-scrambled Sobol table offline or deterministically at startup. Use an immutable sampling revision in the film schema. Prefer powers of two for sample counts.

[D] ASWF's OpenQMC is a relevant C++ implementation and reference, with Apache-2.0 and additional third-party licensing material. [OpenQMC](https://github.com/AcademySoftwareFoundation/openqmc)

[I] A 4,096-sample, 16-dimensional float32 table occupies 256 KiB. This is small enough to ship as editor data.

## 2.2 Recommended starting presets

All figures in this table are **[I] proposed starting points**, subject to actual image tests.

| Preset | Joint samples | Shadow map | Lens | Motion | Intended use |
|---|---:|---:|---|---|---|
| Interactive | 1 | 512–1024 | Off | Off | Dragging and playback |
| Paused preview | 8–16 | 1024 | Optional | Optional | Evaluating composition |
| Draft export | 8–16 | 1024 | Optional | Yes | Timing and review |
| Standard export | 32–64 | 2048 | Yes | Yes | Most motion graphics |
| High-quality | 128 | 2048–4096 | Yes | Yes | Product close-ups |
| Difficult shot | 256–512 | 2048–4096 | Yes | Yes | Large apertures, large light sources, fine motion |

[I] Convergence should determine the final count. Compute the difference between the accumulated results at 16, 32, 64 and 128 samples. Report luminance RMS, 99th percentile and maximum differences in protected regions such as title edges.

## 2.3 Antialiasing

[D] Three implements camera view offsets and an SSAA render pass. [PerspectiveCamera](https://threejs.org/docs/pages/PerspectiveCamera.html) · [SSAARenderPass](https://threejs.org/docs/pages/SSAARenderPass.html)

[I] Starting from a freshly evaluated, unjittered projection matrix:

```ts
camera.updateProjectionMatrix();

camera.projectionMatrix.elements[8] += 2 * dx / width;
camera.projectionMatrix.elements[9] += 2 * dy / height;

camera.projectionMatrixInverse
  .copy(camera.projectionMatrix)
  .invert();
```

[I] Here `dx,dy` are offsets in film pixels in `[-0.5,0.5]`. Establish the sign convention with a one-pixel test. When rendering tiles, use the full-film dimensions and derive the tile projection from the same camera sample.

[I] Eight to sixteen samples are a good initial target for static solid geometry. Fine type, thin metallic highlights and alpha-tested foliage can need 32–64.

[I] Reuse exactly the same shutter and pixel samples when evaluating 2D elements that are embedded into the 3D scene.

## 2.4 Soft area shadows

[D] Three's `RectAreaLight` provides physically motivated area illumination. Ordinary WebGL shadow-map support for this light is absent. [RectAreaLight](https://threejs.org/docs/pages/RectAreaLight.html)

[I] There are three practical methods.

| Method | Cost [I] | Quality and limitations [I] |
|---|---|---|
| PCF/PCSS | One light-space shadow render plus filtering | Fast. Penumbra approximation, bias and contact issues |
| Sample positions on emitter | One shadow render per sampled position | Excellent controllable area shadows |
| Ray queries against a BVH | Per shaded pixel, per light sample | Supports arbitrary emitters. Expensive in WebGL |

[P] Percentage-closer soft shadows estimate blocker depth and change the filter width with separation. [Fernando, PCSS](https://developer.download.nvidia.com/shaderlibrary/docs/shadow_PCSS.pdf)

[I] For an offline rectangular key light:

1. Generate one point \(L_i\) on its surface.
2. Build a light camera covering the caster-receiver bounds.
3. Render one depth map.
4. Shade using that sample's distance, emitter orientation, BRDF, visibility and sampling PDF.
5. Accumulate the result.

[P] The relevant area-light estimator contains the emitter cosine, receiver cosine, inverse squared distance, BRDF and visibility. [Area-light sampling](https://www.pbr-book.org/4ed/Light_Sources/Area_Lights)

[I] A cheaper approximation keeps the analytic area-light shading and multiplies it by sampled visibility. It can be visibly wrong when visibility varies strongly across a highly specular reflection.

[I] For a 1 m-wide softbox, 32–64 shadow samples are a useful initial range. Use 128–256 for close-up penumbrae. A static scene can reuse shadow renders across camera-only samples.

## 2.5 True depth of field through camera sampling

[P] A thin-lens camera samples the aperture and directs each sampled ray toward the corresponding point on the focal plane. [PBRT camera models](https://www.pbr-book.org/4ed/Cameras_and_Film/Projective_Camera_Models)

[I] Store focal length, sensor dimensions, f-number and focus distance in physical units.

\[
r_{\mathrm{aperture}} = \frac{f}{2N}
\]

[I] With a 50 mm lens at f/2.8, the aperture radius is approximately 8.93 mm.

[I] For each lens sample:

- Translate the camera along its local right and up vectors.
- Preserve its orientation.
- Offset the projection frustum so that the original focal plane stays registered.
- Render the complete scene.

[I] One robust way to implement this is to construct the off-axis frustum directly. For a horizontal lens displacement \(a_x\), near distance \(n\) and focus distance \(F\), shift both horizontal frustum bounds by \(-a_x n/F\). Apply the corresponding vertical shift.

[I] This correctly reveals geometry behind foreground objects at aperture samples. A screen-space depth blur cannot reconstruct all of those missing surfaces.

[I] Start at 32 samples for mild DOF and 128–256 for large bright bokeh. Polygonal aperture shapes can be sampled as triangles for stylized looks.

## 2.6 Motion blur

[I] Preserve the editor's existing temporal evaluator.

\[
t_i =
t_{\text{frame}}+
\frac{\theta}{360\,f_{\text{fps}}}
(u_i-0.5)
\]

[I] At 24 fps and 180° shutter, the exposure spans 20.833 ms. At 60 fps it spans 8.333 ms.

[I] Evaluate the entire dependent scene at \(t_i\), including:

- Camera and parent transforms.
- Bones, morph targets and expressions.
- Geometry modifiers.
- Physics tracks.
- Video textures and animated drawn cels.
- Lights and shadow casters.
- Particle births and deaths.

[I] Eight samples suffice for some short movements. Fast rotation of thin typography or a moving fan can require 64–256.

[I] Avoid a second full shutter integration in the parent compositor when the 3D layer already contains shutter-integrated samples. The ideal arrangement is one shared sample scheduler for the complete film.

## 2.7 Reflections

[D] Three supplies PMREM generation, cube cameras and planar reflection helpers. [PMREMGenerator](https://threejs.org/docs/pages/PMREMGenerator.html) · [CubeCamera](https://threejs.org/docs/pages/CubeCamera.html) · [Reflector](https://threejs.org/docs/pages/Reflector.html)

| Method | Cost [I] | Recommended use [I] |
|---|---:|---|
| Prefiltered HDR environment | Approximately one filtered lookup per shading evaluation | Default rough and polished materials |
| Static reflection probe | Six renders when generated | Studio product shots |
| Dynamic cube probe | Six renders per update | Moving object near reflecting geometry |
| Planar reflection | One mirrored scene render | Floor, mirror, water |
| SSR | Approximately 16–64 ray-march steps per pixel | Optional contact detail |
| BVH ray reflection | One or more traversal operations per pixel | Selective offline rendering |
| Path tracing | Multiple ray paths per pixel | Complex interreflection |

[P] Environment prefiltering approximates the specular integral for a distribution of microfacet normals. [Real Shading in Unreal Engine 4](https://cdn2.unrealengine.com/Resources/files/2013SiggraphPresentationsNotes-26915738.pdf)

[I] Repeated camera jitter cannot create accurate rough reflections by itself. You must also sample an appropriate reflection distribution or use a prefiltered representation.

[I] A particularly effective product-rendering combination is an HDR studio environment, one local probe, one shadowed key, a controlled rim light and a planar floor reflection.

## 2.8 Accumulation precision

[I] Use RGBA16F for ordinary scene outputs. Prefer RGBA32F for the offline accumulator. At high sample counts, half precision can lose small contributions, especially around bright highlights.

[D] Floating-point blending to 32-bit targets requires attention to `EXT_float_blend`. [Khronos extension](https://registry.khronos.org/webgl/extensions/EXT_float_blend/)

[I] An alternative is ping-pong accumulation with a full-screen shader.

```glsl
vec4 previous = texelFetch(previousMean, pixel, 0);
vec4 sampleValue = texelFetch(currentSample, pixel, 0);

outColor = previous +
           (sampleValue - previous) / float(sampleIndex + 1);
```

[I] Accumulate premultiplied HDR colour and alpha together. Apply the view transform once, after integration.

### Cost model

[I] At 1920×1080:

| Samples | Pixel samples/frame | At 10 ms per complete sample |
|---:|---:|---:|
| 8 | 16.6 million | 80 ms |
| 32 | 66.4 million | 320 ms |
| 64 | 132.7 million | 640 ms |
| 128 | 265.4 million | 1.28 s |
| 256 | 530.8 million | 2.56 s |

[I] A 60-second film at 24 fps contains 1,440 frames. At 640 ms per frame, its rendering time is 15.36 minutes before encoding, loading and overhead. At 30 ms per sample, the same 64-sample render takes 46.08 minutes.

[I] Those are arithmetic scenarios, not Vega 8 measurements.

---

# 3. Path tracing

## 3.1 Important December 2026 change

**[D] `three-gpu-pathtracer@0.0.31` is now a WebGPU-first implementation. The project removed `WebGLPathTracer` in v0.0.29.** [Release history](https://github.com/gkjohnson/three-gpu-pathtracer/releases) · [0.0.31 package manifest](https://github.com/gkjohnson/three-gpu-pathtracer/blob/v0.0.31/package.json)

[D] The project explicitly warns that the WebGPU tracer is unstable and that the BVH dependency should be pinned. [Repository](https://github.com/gkjohnson/three-gpu-pathtracer)

| Component | Candidate version | Licence |
|---|---:|---|
| `three` | 0.188.0 | [D] [MIT](https://github.com/mrdoob/three.js/blob/r188/LICENSE) |
| `three-gpu-pathtracer` | 0.0.31 | [D] [MIT](https://github.com/gkjohnson/three-gpu-pathtracer/blob/v0.0.31/LICENSE) |
| `three-mesh-bvh` | 0.10.1 | [D] [MIT](https://github.com/gkjohnson/three-mesh-bvh) |
| `oidn-webgpu` | 0.6.0 | [D] [MIT](https://github.com/pissang/oidn-webgpu) |
| OIDN weights | Pin exact file and content hash | [D] [Apache-2.0](https://github.com/RenderKit/oidn-weights) |

[D] The path tracer's manifest specifies Three ≥0.187.0 and BVH ≥0.10.1. Its WebGPU entry point is `three-gpu-pathtracer/webgpu`. [Manifest](https://github.com/gkjohnson/three-gpu-pathtracer/blob/v0.0.31/package.json)

[I] r188 satisfies the declared version range. I have not established binary or rendering compatibility through an executed test.

### Candidate integration

```ts
import * as THREE from "three/webgpu";

import {
  WebGPUPathTracer
} from "three-gpu-pathtracer/webgpu";

const renderer = new THREE.WebGPURenderer({
  alpha: true
});

await renderer.init();

renderer.toneMapping = THREE.NoToneMapping;

const tracer = new WebGPUPathTracer(renderer);

tracer.maxBounces = 6;
tracer.maxTransparentBounces = 12;
tracer.maxSamples = 128;
tracer.stableNoise = true;
tracer.multipleImportanceSampling = true;
tracer.dynamicLowRes = false;
tracer.adaptiveFrameBudget = false;
tracer.renderToCanvas = false;

tracer.setScene(scene, camera);
```

[D] The current API documents `maxSamples`, `complete`, `stableNoise`, `renderSample()`, `renderTo()`, `maxSubsurfaceBounces`, `maxFogBounces`, auxiliary-buffer denoising and adaptive frame budgeting. [WebGPU API](https://github.com/gkjohnson/three-gpu-pathtracer/blob/v0.0.31/src/webgpu/API.md)

[I] Drive the tracer until `complete`, allowing GPU work to progress and yielding to the event loop. Count completed samples rather than assuming each call to `renderSample()` produces one complete image.

### Limitations

| Issue | Consequence and recommendation |
|---|---|
| [D] WebGPU compute dependency | The WebGL fallback cannot provide this compute tracer. [Source](https://github.com/gkjohnson/three-gpu-pathtracer) |
| [I] Separate GPU API | Transfer the completed HDR image through an explicit bridge. Avoid per-sample transfers |
| [I] Custom materials | Develop a defined material subset and translation layer |
| [I] Changing topology | BVH reconstruction can dominate scene evaluation |
| [I] Skinning and morphs | Generate posed geometry or implement a tested acceleration-structure update path |
| [I] Motion blur | Bake discrete scene states for shutter sampling unless continuous geometric motion is supported |
| [I] Highly reflective interiors | Noise, difficult light transport and long convergence |
| [I] Transparent graphics | Require explicit background and compositing policies |

[D] The current releases include volumetric subsurface scattering functionality and separate limits for subsurface transport. [Changelog](https://github.com/gkjohnson/three-gpu-pathtracer/releases)

[I] For an entirely WebGL2-based experimental tracer, the last pre-removal `0.0.28` branch is a possible isolated compatibility project. Pin its own Three and BVH versions after testing. I would not build the main editor around an implementation already removed upstream.

## 3.2 Sample counts and speed

| Shot | Suggested spp [I] | Maximum bounces [I] |
|---|---:|---:|
| Diffuse object with large HDRI | 32–64 | 3–4 |
| Product on studio floor | 64–128 | 4–6 |
| Glass, polished metal | 128–512 | 6–10 |
| Small emissive lights | 256–1024 | 6–10 |
| Interior indirect lighting | 512–2048 | 6–12 |
| Caustics-heavy shot | Potentially thousands | Scene dependent |

[P] Ordinary Monte Carlo noise tends toward an inverse square-root relationship with the sample count. Four times as many independent samples approximately halves the standard error. [PBRT Monte Carlo integration](https://www.pbr-book.org/4ed/Monte_Carlo_Integration)

[I] For 1080p at 128 spp and an average of four traced path segments, the renderer must process approximately **1.06 billion ray segments per frame**, before extra shadow rays.

[I] I found no trustworthy benchmark for the current 0.0.31 implementation on Vega 8. The following is a useful throughput sensitivity calculation.

| Measured throughput of complete 1080p samples [I] | 128 spp/frame | 1-minute film at 24 fps |
|---:|---:|---:|
| 0.5 spp/s | 256 s | 102.4 hours |
| 2 spp/s | 64 s | 25.6 hours |
| 10 spp/s | 12.8 s | 5.12 hours |
| 50 spp/s | 2.56 s | 1.02 hours |

[I] Have the export dialog render a representative frame for a fixed test duration and predict total rendering time from achieved samples per second. Include BVH updates and denoising in a second timing measurement.

## 3.3 Browser denoising

[D] The most relevant current implementation is `oidn-webgpu`. Its previous package name was `oidn-web`. The newer implementation supports HDR weights and optional auxiliary buffers. [Repository and licence](https://github.com/pissang/oidn-webgpu) · [Earlier implementation](https://github.com/pissang/oidn-web)

| Weights [D] | Inputs | Recommendation [I] |
|---|---|---|
| `rt_hdr.tza` | HDR colour | First integration |
| `rt_hdr_alb_nrm.tza` | Colour, albedo, normal | Standard production option |
| `rt_hdr_alb_nrm_small.tza` | Same | Interactive performance |
| `rt_hdr_calb_cnrm.tza` | Colour, clean albedo and normal | High-quality auxiliary passes |
| `rt_hdr_calb_cnrm_large.tza` | Same | Highest-quality test |

[D] The JavaScript code is MIT. The pretrained weights are Apache-2.0 and are subject to their own licence. [Weights repository](https://github.com/RenderKit/oidn-weights) · [WebGPU port](https://github.com/pissang/oidn-webgpu).

[I] Denoise linear HDR radiance before film grain and view transforms. Preserve alpha separately. Render clean albedo and world- or view-space normals using precisely the convention expected by the selected model.

[I] For animation, evaluate frame-to-frame residuals in still-image strips. A spatially effective denoiser can introduce temporal boiling. Use stable sample dimensions and increase spp before attempting a temporal filter.

[I] I did not establish a maintained, production-ready, cross-platform WebGL2-only OIDN port with performance suitable for Vega 8. A small edge-aware à-trous filter using depth, normals and albedo is a reasonable software-compatible fallback.

## 3.4 When to choose each renderer

| Content | Recommended renderer [I] |
|---|---|
| Extruded text, graphics, charts | Accumulated raster |
| Clay, toon, paper, outlines | Raster |
| Product shots with controlled studio lights | Raster first |
| Accurate multiple glass interfaces | Path tracing |
| Complex interior indirect illumination | Path tracing |
| Metallic product requiring interreflections | Compare both |
| Fast motion with significant changing topology | Raster |
| Integrated GPU, long film | Raster |
| SwiftShader export | Raster, simplified quality profile |

---

# 4. Integrating 3D into the 2D compositor

## 4.1 A pixel-aligned perspective camera

[I] Use a right-handed world with positive Y upwards and a camera looking down negative Z.

[I] For film width \(W\), height \(H\) and vertical FOV \(\phi\), define:

\[
d = \frac{H}{2\tan(\phi/2)}
\]

\[
X = x - W/2,\qquad Y = H/2-y,\qquad Z=0
\]

[I] The camera sits at \((0,0,d)\), looking toward the origin. A unit on the plane at \(z=0\) projects to exactly one film pixel.

```ts
const width = 1920;
const height = 1080;
const fov = 45;

const distance =
  height / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));

const camera = new THREE.PerspectiveCamera(
  fov,
  width / height,
  1,
  20000
);

camera.position.set(0, 0, distance);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);

function filmToWorld(x: number, y: number, z = 0) {
  return new THREE.Vector3(
    x - width / 2,
    height / 2 - y,
    z
  );
}
```

[I] At 1920×1080 with 45° vertical FOV, the distance is approximately **1303.68 world units**.

[D] [Three PerspectiveCamera](https://threejs.org/docs/pages/PerspectiveCamera.html).

### Physical units

[I] Expose `pixelsPerMetre` at the scene level. For example:

```json
{
  "units": {
    "world": "metre",
    "pixelsPerMetreAtReferencePlane": 1000
  }
}
```

[I] Then a 100-pixel object is 0.1 m wide on the reference plane, and the example camera distance is 1.30368 m.

[I] Use metres internally for glTF, lighting, physics and DOF. Convert at the 2D boundary. Fit the near and far planes tightly to the scene.

## 4.2 Three ways for 2D and 3D to interact

[I] Support three independent explicit operations.

| Operation | Behaviour |
|---|---|
| `scene3d` | Returns a normal premultiplied 2D layer with optional depth and auxiliary outputs |
| `layerTexture` | Evaluates a 2D layer or precomposition and presents it as a texture |
| `card3d` | Creates physical planar geometry from a layer, with transform, depth, lighting and shadow settings |

[I] Example:

```json
{
  "id": "screen",
  "type": "card3d",
  "source": {
    "layer": "animated-chart",
    "resolution": [1600, 900]
  },
  "size": [1.6, 0.9],
  "material": {
    "model": "unlit",
    "alphaMode": "mask",
    "alphaCutoff": 0.5
  },
  "castShadow": false,
  "receiveShadow": false
}
```

[I] Support three mapping policies for an embedded layer:

- **Unlit** — preserve its evaluated linear colour.
- **Emissive** — use scene-referred radiance and optional intensity.
- **Base colour** — treat its texture as surface reflectance.

[I] Resolve input layers in a dependency graph. Reject cyclic references with a diagnostic identifying the complete cycle.

### Texture handoff

[D] Three provides `setRenderTargetTextures()` and external target handling in its WebGL renderer. [Source](https://github.com/mrdoob/three.js/blob/r188/src/renderers/WebGLRenderer.js)

[I] For compositor-to-material texturing, implement a version-pinned external texture bridge. A fallback that copies a compositor FBO into a Three-managed texture on the same context is acceptable for the first release.

[I] A 1920×1080 RGBA16F texture represents 16.59 MB. Copying four such textures at 30 fps moves approximately 1.99 GB/s of image data before any other rendering work. Prioritize zero-copy for animated cards.

## 4.3 Depth between 2D and 3D

[I] A flat layer positioned between two virtual objects cannot be correctly composited from one already-flattened 3D RGBA result.

[I] Use the following hierarchy:

1. Draw opaque and cutout cards into the 3D scene.
2. Use the same camera and depth buffer for objects that must mutually occlude.
3. Render ordinary overlay graphics after the 3D scene.
4. Use exported depth for effects and explicitly defined cross-scene comparisons.

[D] Three supports depth textures and depth materials. [DepthTexture](https://threejs.org/docs/pages/DepthTexture.html) · [MeshDepthMaterial](https://threejs.org/docs/pages/MeshDepthMaterial.html).

[I] Expose **linear camera-space depth in metres** as a separate output. Raw perspective hardware depth is nonlinear.

[I] Export the following optional passes:

| Pass | Format [I] | Use |
|---|---|---|
| Beauty | RGBA16F | Main composition |
| Linear depth | R32F | Fog, occlusion tests, focus |
| Normal | RG16F octahedral or RGBA16F | Outlines, shading diagnostics |
| Object ID | R32UI or packed RGBA8 | Picking and visibility analysis |
| Motion | RG16F | Screen motion diagnostics |
| Albedo | RGBA8/16F | Denoising |
| Shadow | R16F or RGB16F | Catchers |
| Emission | RGBA16F | Glow and grading |

[I] Transparent objects need separate treatment. A single depth image cannot encode an arbitrary stack of translucent surfaces.

[P] Weighted blended order-independent transparency is a useful approximation for overlapping particles, hair and translucent cards. [McGuire and Bavoil, 2013](https://jcgt.org/published/0002/02/09/)

## 4.4 Shadow catchers

[D] Three has a `ShadowMaterial` designed to display shadows over an otherwise transparent background. [ShadowMaterial](https://threejs.org/docs/pages/ShadowMaterial.html)

[I] First implementation:

```ts
const catcher = new THREE.Mesh(
  new THREE.PlaneGeometry(20, 20),
  new THREE.ShadowMaterial({
    color: 0x000000,
    opacity: 0.45
  })
);

catcher.rotation.x = -Math.PI / 2;
catcher.receiveShadow = true;
```

[I] For better colour fidelity, render the receiving surface with and without the shadow caster. Calculate the shadow transmission:

\[
S = \frac{L_{\text{shadowed}}}
         {\max(L_{\text{unshadowed}},\epsilon)}
\]

\[
C_{\text{result}} = S \cdot C_{\text{plate}}
\]

[I] Use a per-channel ratio for coloured shadows. Treat reflected light and indirect illumination as an additional radiance pass.

## 4.5 Glass and alpha

**[I] A reusable conventional RGBA layer cannot generally represent refractive glass over an arbitrary future background.**

[P] The light contribution behind glass depends on direction, interface geometry, Fresnel reflection and wavelength-dependent transport. [PBRT dielectric materials](https://www.pbr-book.org/4ed/Reflection_Models/Dielectric_BSDF)

[D] Three's physical transmission material expects `opacity = 1` when transmission is enabled. [MeshPhysicalMaterial](https://threejs.org/docs/pages/MeshPhysicalMaterial.html)

[I] Provide three explicit modes:

| Mode | Representation | Expected result |
|---|---|---|
| `physical` | Render the background inside the scene | Best refraction and reflection |
| `refractPlate` | Background texture plus screen displacement, RGB transmittance and reflected radiance | Useful with an editable 2D plate |
| `transparentApproximation` | Conventional RGBA | Portable, approximate visual treatment |

[I] For the second mode:

\[
C(x)=R(x)+T(x)\,B(x+\Delta x)
\]

[I] Here \(R\) is reflected/emitted radiance, \(T\) is RGB transmission and \(B\) is the background.

[I] This representation supports a useful range of glass effects while preserving the ability to edit the background independently.

---

# 5. Colour management

## 5.1 Establish two colour domains

**[I] Distinguish scene-referred linear radiance from display-referred linear graphics in the film schema.** Both can be floating-point linear RGB and still have fundamentally different meanings.

[D] Three performs its supported lighting calculations in a linear working colour space and provides explicit texture colour-space annotations. [Three colour management](https://threejs.org/manual/en/color-management.html)

[I] A useful initial policy is:

| Input | Interpretation |
|---|---|
| Base colour PNG/JPEG | Decode sRGB to linear |
| Emissive colour texture | Decode according to source metadata |
| Normal, roughness, metallic, depth | Data, no colour transfer |
| EXR/HDR environment | Scene-referred linear, with declared primaries |
| Existing title and vector colours | Display-referred unless explicitly promoted |
| 3D beauty | Scene-referred linear HDR |
| LUT | Declared input/output spaces and interpolation |

### Recommended processing graph

```text
Scene-linear 3D and scene-referred 2D
               │
               ├── shutter integration
               ├── depth, shadows and optical effects
               ├── exposure, bloom and scene grading
               │
               ▼
       Scene-to-display transform
               │
               ▼
       Display-linear RGB
               │
               ├── ordinary titles and vector graphics
               ├── brand colours and UI overlays
               ├── display-referred adjustments
               │
               ▼
       Output encoding and quantization
```

[I] This lets a specified white title remain white while the highlights on a metallic object roll off naturally.

[I] A 2D logo mapped onto a physical product belongs inside the scene-referred branch. A logo overlaid as broadcast graphics normally belongs outside it.

## 5.2 Tone-mapping choices

| Transform | Characteristics | Recommendation |
|---|---|---|
| Khronos PBR Neutral | [D] Designed for faithful rendering of product base colours under neutral lighting. [Specification](https://github.com/KhronosGroup/ToneMapping/tree/main/PBR_Neutral) | [I] Default for product and motion graphics |
| AgX | [D] Three includes an AgX implementation. [Shader](https://github.com/mrdoob/three.js/blob/r188/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js) | [I] Creative filmic option |
| Three ACES Filmic | [D] Compact shader approximation. [Shader](https://github.com/mrdoob/three.js/blob/r188/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js) | [I] Legacy look or quick preview |
| ACES 2.0 | [D] Defined rendering and display output transforms. [ACES documentation](https://docs.acescentral.com/system-components/output-transforms/) | [I] Colour-managed professional workflow |
| OpenColorIO | [D] Colour-management system with configurable transforms and GPU processing. [Documentation](https://opencolorio.readthedocs.io/en/main/) | [I] Backend for managed projects and interchange |

**[D] Three's `ACESFilmicToneMapping` is not the ACES 2.0 output transform.** [Three shader](https://github.com/mrdoob/three.js/blob/r188/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js) · [ACES output transforms](https://docs.acescentral.com/system-components/output-transforms/).

[I] Begin with linear-sRGB primaries and PBR Neutral. Add ACEScg scene working space later if wide-gamut production requires it.

[I] OpenColorIO integration can use an offline-generated GPU shader and LUT resources, or a maintained native/WASM processor. I found no sufficiently verified current official drop-in browser package that I would make a mandatory dependency.

[I] A 33³ RGB half-float LUT requires approximately 211 KiB of raw sample storage. A 65³ LUT requires approximately 1.57 MiB. Include a shaper for HDR inputs and validate interpolation against reference images.

### Alpha around nonlinear transforms

[I] Apply nonlinear transforms to unassociated colour where the transform is defined for ordinary RGB.

```glsl
vec3 straight = alpha > 1e-6
  ? premultiplied / alpha
  : vec3(0.0);

vec3 result = viewTransform(straight) * alpha;
```

[I] This avoids dark edges from applying the transfer curve directly to already-attenuated colour. Preserve additive emissive contributions separately when coverage is zero.

---

# 6. Geometry generated entirely from film data

## 6.1 Geometry architecture

**[I] Define geometry as an immutable operation graph evaluated by workers.** Three should receive compiled `BufferGeometry` objects, materials and instance information.

```json
{
  "id": "wordmark",
  "geometry": {
    "op": "extrude",
    "input": {
      "op": "textOutline",
      "font": "asset:font/inter-bold",
      "text": "NOVA",
      "height": 0.25,
      "tracking": 0.008
    },
    "depth": 0.045,
    "bevel": {
      "profile": "round",
      "radius": 0.004,
      "segments": 5,
      "clamp": "local"
    },
    "tolerance": 0.0001
  },
  "materials": {
    "front": "ivory",
    "side": "brushed-gold",
    "bevel": "polished-gold"
  }
}
```

[I] Separate topology parameters from deformation parameters. A transform or material edit should never cause text triangulation or a boolean operation to rerun.

## 6.2 Library and method matrix

[I] Speed categories here are engineering classifications. **Fast** means suitable for frequent evaluation of modest geometry, **worker** means compile asynchronously, and **bake** means cache the final result before export. They are not benchmark results.

| Operation | Library or method [D/P] | Licence and incremental size | Determinism and speed [I] | Main failure [I] |
|---|---|---|---|---|
| Text shaping | [HarfBuzz.js](https://github.com/harfbuzz/harfbuzzjs) | MIT-style, WASM size unverified | High, worker | Script shaping, missing glyphs |
| Simple extrusion | [ExtrudeGeometry](https://threejs.org/docs/pages/ExtrudeGeometry.html) | MIT, included in Three | High, fast | Bevel self-intersection |
| SVG | [SVGLoader](https://threejs.org/docs/pages/SVGLoader.html) | MIT add-on, size unverified | High, worker | Invalid paths, fill rules |
| Robust closed solids | [Manifold](https://github.com/elalish/manifold) | Apache-2.0, 85.42 KB JS + 587.84 KB WASM | High with pinned build, worker | Bad input solids |
| Interactive CSG | [three-bvh-csg](https://github.com/gkjohnson/three-bvh-csg) | MIT, additionally requires BVH | Moderate, worker | Degenerate/coplanar geometry |
| Lathe | [LatheGeometry](https://threejs.org/docs/pages/LatheGeometry.html) | MIT, included | High, fast | Axis singularity |
| Tubes | [TubeGeometry](https://threejs.org/docs/pages/TubeGeometry.html) | MIT, included | High, fast | Frame twisting |
| Sweep and loft | [Parallel transport frames](https://doi.org/10.1080/10867651.1998.10487487) | Own implementation | High, fast | Mismatched sections |
| Subdivision | [OpenSubdiv](https://graphics.pixar.com/opensubdiv/docs/intro.html) or own Catmull–Clark | OpenSubdiv licence, own code otherwise | High, worker/bake | Nonmanifold edges |
| Displacement | [Three MeshStandardMaterial](https://threejs.org/docs/pages/MeshStandardMaterial.html) or CPU mesh | MIT, included | High with fixed sampling | Insufficient tessellation |
| SDF ray marching | [Sphere tracing](https://doi.org/10.1007/s003710050084) | Own shaders | GPU dependent, fast to expensive | Poor distance bounds |
| SDF meshing | [MarchingCubes](https://threejs.org/docs/pages/MarchingCubes.html) or dual contouring | MIT add-on or own code | Fixed grid, worker/bake | Small features disappear |
| Cloners | [InstancedMesh](https://threejs.org/docs/pages/InstancedMesh.html) | MIT, included | High, fast | Per-instance sorting |
| Surface scattering | [MeshSurfaceSampler](https://threejs.org/docs/pages/MeshSurfaceSampler.html) | MIT add-on | High with seeded generator | Density bias |
| Fracture | Voronoi cells + Manifold intersection | Apache-2.0 + own code | High with stable seeds, bake | Sliver pieces |
| Ribbons and trails | Analytic sampled curves and strips | Own code | High, fast | Orientation flips |
| Hair | Guides, procedural strands, cards | Own code | High when baked | Transparency and overdraw |
| Volumes | [Data3DTexture](https://threejs.org/docs/pages/Data3DTexture.html) + ray marching | MIT + own shaders | GPU dependent | Bandwidth and step count |

[D] Manifold's published 4.0.0 file sizes are available from its [distribution directory](https://cdn.jsdelivr.net/npm/manifold-3d/).

[I] I found no reliable current tree-shaken size for each individual Three add-on or the exact December HarfBuzz WASM distribution. Included does not mean the code necessarily survives tree shaking.

## 6.3 Extruded and bevelled text

### The correct pipeline

[I] For production-quality typography:

```text
Font bytes and variation axes
        ↓
Unicode shaping and glyph positioning
        ↓
Glyph outline extraction
        ↓
Adaptive Bézier flattening
        ↓
Fill-rule classification
        ↓
2D union and contour cleanup
        ↓
Bevel profile and offset contours
        ↓
Cap triangulation and side-wall generation
        ↓
Normal splitting, UVs, material groups
        ↓
Topology validation and caching
```

[D] HarfBuzz performs shaping and provides a JavaScript/WASM integration. [HarfBuzz.js](https://github.com/harfbuzz/harfbuzzjs)

[I] Store the exact font asset hash, glyph IDs, shaping parameters, text direction, language, variable-font axes and font library version.

[I] Reuse the existing editor's shaping code if it already has an accurate, deterministic text implementation. Re-shaping separately for 3D risks mismatches between 2D and 3D titles.

### First implementation

```ts
const geometry = new THREE.ExtrudeGeometry(shapes, {
  depth: 0.045,
  steps: 1,
  bevelEnabled: true,
  bevelThickness: 0.003,
  bevelSize: 0.003,
  bevelOffset: 0,
  bevelSegments: 5,
  curveSegments: 16
});
```

[D] `bevelThickness` extends beyond both ends of the nominal extrusion depth. Extrusion along `extrudePath` has limitations concerning bevel support. [ExtrudeGeometry documentation](https://threejs.org/docs/pages/ExtrudeGeometry.html)

### Faults to expect

[D] The Three implementation generates bevel vertices from contour movement vectors and constructs corresponding rings. It is not a general topology-changing polygon-offset solver. [ExtrudeGeometry source](https://github.com/mrdoob/three.js/blob/r188/src/geometries/ExtrudeGeometry.js)

[I] Consequences include:

- Acute corners producing unusually long bevels.
- Narrow counters closing in letters such as `A`, `B`, `R`, `e` and `8`.
- Overlapping glyph contours creating internal faces.
- Incorrect cap triangulation when contours self-intersect.
- Bad normals where cap, bevel and side should have different smoothing.
- Tiny stray triangles from nearly coincident points.
- Uneven tessellation on large and small glyphs.

[I] These are geometrically predictable failure modes. I did not find a current upstream guarantee resolving all of them.

### Better production approach

[D] Manifold supplies robust solid operations and a 2D `CrossSection` abstraction. [Manifold API](https://manifoldcad.org/docs/jsapi/) · [Source](https://github.com/elalish/manifold)

[I] Use it to union filled glyph regions before extrusion. Generate offset contours at several levels of a rounded bevel and track their changes in connectivity.

[I] For a quarter-circle bevel of radius \(r\):

\[
u_i=r(1-\cos\theta_i),\qquad
z_i=r\sin\theta_i
\]

\[
\theta_i=\frac{i\pi}{2n}
\]

[I] Use 3–5 segments for normal titles and 6–12 for close-ups.

[I] When an offset changes topology, avoid blindly joining vertices by array index. Either:

- Clamp the bevel locally to preserve the feature.
- Build a topology-aware offset surface.
- Generate an SDF solid and extract a mesh.
- Fall back to a reduced bevel and return a structured warning.

[I] Agents should receive diagnostics like:

```json
{
  "geometry": "wordmark",
  "requestedBevelMm": 4,
  "minimumAppliedBevelMm": 1.65,
  "affectedGlyphs": [2, 4],
  "nonManifoldEdges": 0,
  "degenerateTriangles": 0,
  "selfIntersectionCount": 0
}
```

## 6.4 SVG to solids

[D] Three's `SVGLoader` converts supported SVG paths into shapes and can triangulate strokes. [SVGLoader](https://threejs.org/docs/pages/SVGLoader.html)

```ts
const data = new SVGLoader().parse(svgText);

const shapes = data.paths.flatMap(path =>
  SVGLoader.createShapes(path)
);
```

[I] Before solid generation:

- Apply SVG transforms.
- Resolve `viewBox`.
- Convert SVG Y-down coordinates.
- Resolve `nonzero` and `evenodd` filling.
- Expand strokes with intended caps and joins.
- Remove duplicate and near-zero-length segments.
- Merge touching filled shapes where the desired object is one solid.

[I] External CSS, fonts, complex clipping, gradients, masks and filters require an SVG normalization stage. Preserve unsupported visual content as a rasterized texture where appropriate.

## 6.5 Lathe, sweeps, lofts and tubes

[D] Three provides `LatheGeometry`, `TubeGeometry`, `CatmullRomCurve3` and `Curve` utilities. [Geometry documentation](https://threejs.org/docs/pages/LatheGeometry.html) · [CatmullRomCurve3](https://threejs.org/docs/pages/CatmullRomCurve3.html).

[I] A lathe profile is a sequence of radius-height pairs. A 64-segment lathe with 32 profile edges produces approximately 4,096 side triangles.

```ts
const geometry = new THREE.LatheGeometry(
  profile.map(([r, y]) => new THREE.Vector2(r, y)),
  64
);
```

[I] For arbitrary sweeps:

1. Resample the path by arc length.
2. Construct a stable starting normal.
3. Parallel-transport the frame along the path.
4. Apply user-authored twist and taper.
5. Transform the profile into each frame.
6. Connect rings and generate UVs.
7. Correct residual twist for closed paths.

[P] Parallel transport minimizes avoidable rotation along a curve. [Hanson and Ma](https://doi.org/10.1080/10867651.1998.10487487)

[I] A loft uses multiple profiles. Match contour winding and start points, resample corresponding contours, and interpolate between sections. Reject or explicitly resolve changes in hole count.

[I] A 200-section tube with 12 radial divisions uses approximately 4,800 triangles. A ribbon with 200 sections uses approximately 400.

## 6.6 Subdivision and displacement

[P] Catmull–Clark subdivision generalizes bicubic subdivision to arbitrary mesh topology. [Original paper](https://doi.org/10.1016/0010-4485(78)90110-0)

[I] For motion graphics, a deterministic worker implementation with crease weights is reasonable. Use OpenSubdiv's documented algorithms as the reference. I would avoid taking on its native toolchain until a character or modelling requirement demands it.

[I] Quad count approximately scales as:

\[
Q_n=4^nQ_0
\]

[I] A 10,000-quad cage at level 3 yields approximately 640,000 quads or 1.28 million triangles.

[I] Keep the low-resolution cage editable. Cache subdivision connectivity separately from vertex positions.

[I] For displacement:

- Evaluate procedural noise in object or material coordinates.
- Use a fixed seed and explicit frequency.
- Displace vertices along stable normals.
- Recalculate normals and tangents when mesh geometry changes.
- Make GPU-only displacement visible to shadow and depth shaders too.

[I] Bake displaced meshes for path tracing and physics when those systems need the displaced surface.

## 6.7 Booleans

### `manifold-3d@4.0.0`

[D] Manifold emphasizes guaranteed manifold output for supported valid manifold inputs. Its WASM distribution contains approximately 673 KB of published JS and WASM files combined. [Repository](https://github.com/elalish/manifold) · [Distribution](https://cdn.jsdelivr.net/npm/manifold-3d/).

[I] Use as the production default for:

- Logo unions.
- Cutting holes.
- Product shells.
- Mechanical details.
- Fragment generation.
- Watertight assets.

[I] Run operations in a worker. Normalize coordinates to meaningful world units, pin the build and explicitly release WASM objects whose API requires deletion.

### `three-bvh-csg@0.0.19`

[D] MIT-licensed BVH-based boolean library, with documented geometry requirements and limitations. [Repository](https://github.com/gkjohnson/three-bvh-csg) · [Package](https://www.npmjs.com/package/three-bvh-csg).

```ts
const evaluator = new Evaluator();

const result = evaluator.evaluate(
  brushA,
  brushB,
  SUBTRACTION
);
```

[I] Use for an interactive approximation if its speed is materially better for the intended objects. Validate closedness and triangle quality before accepting the output as a production solid.

[I] Keep the original operation graph. Avoid successive destructive conversions of a processed mesh back into the next operation's source.

## 6.8 SDF geometry

[P] Sphere tracing advances rays according to a conservative distance bound. [Hart, 1996](https://doi.org/10.1007/s003710050084)

[I] Film representation:

```json
{
  "op": "smoothUnion",
  "radius": 0.04,
  "a": {
    "op": "roundedBox",
    "size": [1, 0.5, 0.2],
    "radius": 0.03
  },
  "b": {
    "op": "sphere",
    "radius": 0.4,
    "position": [0.3, 0, 0]
  }
}
```

[I] Compile the graph into GLSL for interactive ray marching and into a worker evaluator for mesh generation.

| Parameter | Interactive [I] | Offline [I] |
|---|---:|---:|
| Maximum primary steps | 48–80 | 128–256 |
| Normal samples | 4 | 4–6 |
| Hit threshold | 0.5–1 projected pixel | 0.1–0.25 pixel |
| Secondary AO steps | 0–4 | 6–12 |
| Mesh resolution | 64³–128³ | 256³–512³ |

[I] Restrict marching to projected bounding boxes. Write correct `gl_FragDepth` when combining with ordinary mesh geometry. Strong deformations require a conservative step factor or a valid distance bound.

### SDF grid storage

| Resolution | Float32 scalar field [I] |
|---:|---:|
| 64³ | 1 MiB |
| 128³ | 8 MiB |
| 256³ | 64 MiB |
| 512³ | 512 MiB |

[P] Marching cubes extracts an isosurface from sampled scalar data. Dual contouring can better preserve certain sharp features. [Marching Cubes](https://doi.org/10.1145/37402.37422) · [Dual Contouring](https://doi.org/10.1145/566570.566586).

[I] Prefer sparse bricks or adaptive octrees for high-resolution fields. Cache the meshed output for shadows, conventional materials, BVH tracing and collisions.

## 6.9 Cloners and effectors

**[I] This should be an early feature.** It produces a large range of motion-graphics shots from little JSON and inexpensive geometry.

[D] Three's `InstancedMesh` renders multiple instances of shared geometry using per-instance transforms and colour data. [InstancedMesh](https://threejs.org/docs/pages/InstancedMesh.html)

```json
{
  "type": "cloner",
  "source": "roundedCube",
  "distribution": {
    "type": "grid",
    "count": [32, 16, 1],
    "spacing": [0.12, 0.12, 0.12]
  },
  "effectors": [
    {
      "type": "random",
      "seed": 418,
      "rotation": [0, 0.2, 0]
    },
    {
      "type": "wave",
      "frequency": 2.5,
      "speed": 0.8,
      "position": [0, 0, 0.18]
    },
    {
      "type": "field",
      "shape": "sphere",
      "radius": 0.7,
      "scale": 1.6
    }
  ]
}
```

[I] Distributions should include linear, radial, grid, hexagonal, spline, surface, volume, text glyphs and data rows.

[I] Effectors should include transform, random, time offset, wave, step, noise, field, target, colour, texture and visibility.

[I] Compute each clone from its immutable source and stable ID:

\[
M_i(t)=M_{\text{parent}}(t)
       M_{\text{distribution},i}
       \prod_j E_j(i,t)
\]

[I] Randomness must be indexed by `(filmSeed, objectID, instanceID, propertyID)`. Adding an instance at index 501 should not change the random rotation of instance 500.

[I] A matrix of 16 float32 values costs 64 bytes. Ten thousand instance matrices consume approximately 625 KiB. Geometry complexity and overdraw usually matter much more.

## 6.10 Scattering and fracture

[D] `MeshSurfaceSampler` supports face-area-weighted sampling and a configurable random generator. [Documentation](https://threejs.org/docs/pages/MeshSurfaceSampler.html)

[I] For deterministic surface placement, store face ID and barycentric coordinates. This allows points to follow a skinned or otherwise deformed mesh without resampling the entire distribution.

[I] For controlled minimum separation, use Poisson-disk candidates with a spatial hash. Limit attempts and report the achieved count.

[P] [Bridson, Fast Poisson Disk Sampling](https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph07-poissondisk.pdf).

[I] For fracture:

1. Generate deterministic interior seed points.
2. Construct Voronoi cells.
3. Intersect each cell with the original solid.
4. Assign an interior material.
5. Compute mass, centroid and collision proxies.
6. Bake subsequent motion.

[I] Start with 20–100 pieces for interactive motion-graphics scenes. Allow 200–1,000 through asynchronous processing. Avoid tiny unconstrained fragments by enforcing a minimum fragment volume.

## 6.11 Ribbons, trails and hair

[I] A motion trail is a particularly good fit for a pure evaluator.

\[
P_i(t)=\operatorname{position}(t-i\Delta t)
\]

[I] Generate 32–256 historical positions for an object and construct a camera-facing strip or parallel-transport tube. No previous frame is required.

[I] Store `duration`, `sampleInterval`, `widthCurve`, `colourCurve`, `space` and `orientation`.

[I] For hair and fur:

- Begin with 100–1,000 editable guides.
- Generate child strands deterministically from surface coordinates.
- Use 5–16 segments per strand.
- Render distant hair as textured cards.
- Render closer hair as camera-facing tapered ribbons.
- Bake guide motion with a position-based solver.

[I] Ten thousand strands with eight segments require approximately 160,000 ribbon triangles. Their transparent overdraw and sorting can be more expensive than their triangle count suggests.

[P] Position-based dynamics provides useful constraint methods for strand and cloth animation. [Müller et al., 2007](https://doi.org/10.1016/j.jvcir.2007.01.005).

## 6.12 Volumes

[D] WebGL2 supports 3D textures through Three's `Data3DTexture`. [Documentation](https://threejs.org/docs/pages/Data3DTexture.html)

[I] Implement homogeneous fog and procedural density fields before a full simulation system.

[I] Render a bounding volume, intersect camera rays with the volume, stop against the scene depth and integrate extinction along the ray.

\[
T(s)=\exp\left(-\int_0^s\sigma_t(x)\,dx\right)
\]

[P] [Volume scattering equation](https://www.pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer).

[I] Start with half-resolution volume rendering and 24–48 steps. Use 64–192 steps offline. Jitter sample positions using the shared sample scheduler.

[I] A 256³ R16F density field occupies 32 MiB. Density, temperature and RGB velocity fields increase that cost rapidly.

---

# 7. Asset pipeline

## 7.1 Choose glTF 2.0 as the normalized interchange format

[P] glTF 2.0 defines portable scene, mesh, material, skin, morph-target and animation representations. [Khronos specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)

[I] Retain the original source asset alongside the normalized result. The film references content-addressed assets and exposes editable material, hierarchy, animation and transform overrides.

```text
Original asset
      ↓
Format-specific import
      ↓
Validation and coordinate conversion
      ↓
Normalized glTF / internal geometry
      ↓
Optional mesh and texture optimization
      ↓
Immutable asset cache
      ↓
Render-time scene instance
```

### Recommended packages

| Package | Version | Licence and role |
|---|---:|---|
| Three `GLTFLoader` | 0.188.0 | [D] [MIT, glTF loading](https://threejs.org/docs/pages/GLTFLoader.html) |
| `@gltf-transform/core` | 4.5.1 | [D] [MIT, document representation](https://github.com/donmccurdy/glTF-Transform) |
| `@gltf-transform/extensions` | 4.5.1 candidate | [D] [MIT, extension processing](https://gltf-transform.dev/) |
| `@gltf-transform/functions` | 4.5.1 candidate | [D] [MIT, optimization](https://gltf-transform.dev/functions/) |
| `meshoptimizer` | 1.3.0 | [D] [MIT, geometry compression and optimization](https://github.com/zeux/meshoptimizer) |
| Three `KTX2Loader` | 0.188.0 | [D] [MIT loader](https://threejs.org/docs/pages/KTX2Loader.html) |
| Three `DRACOLoader` | 0.188.0 | [D] [MIT loader](https://threejs.org/docs/pages/DRACOLoader.html) |
| Google Draco | Pin exact bundled decoder | [D] [Apache-2.0](https://github.com/google/draco) |
| `@pixiv/three-vrm` | 3.7.0 | [D] [MIT](https://github.com/pixiv/three-vrm) |

[I] Verify the corresponding extension and functions versions together in the lockfile. Use one compatible glTF-Transform release across its packages.

[D] Meshoptimizer's published decoder JS file is approximately 28.67 KB in the current distribution. [Distribution](https://cdn.jsdelivr.net/npm/meshoptimizer/)

### Loader setup

```ts
import { GLTFLoader } from
  "three/addons/loaders/GLTFLoader.js";

import { DRACOLoader } from
  "three/addons/loaders/DRACOLoader.js";

import { KTX2Loader } from
  "three/addons/loaders/KTX2Loader.js";

import { MeshoptDecoder } from "meshoptimizer";

const draco = new DRACOLoader()
  .setDecoderPath("/decoders/draco/");

const ktx2 = new KTX2Loader()
  .setTranscoderPath("/decoders/basis/")
  .detectSupport(renderer);

const loader = new GLTFLoader()
  .setDRACOLoader(draco)
  .setKTX2Loader(ktx2)
  .setMeshoptDecoder(MeshoptDecoder);

const asset = await loader.loadAsync(assetURL);
```

[D] [GLTFLoader API](https://threejs.org/docs/pages/GLTFLoader.html).

[I] Bundle decoders locally with the application. Avoid runtime CDN dependencies for film export.

### Optimization policy

[I] Recommended import options:

- Validate glTF and its required extensions.
- Preserve named nodes and animation channels.
- Merge duplicate resources.
- Weld identical vertices while preserving intentional UV and normal seams.
- Generate tangents for normal-mapped meshes where required.
- Generate preview LODs.
- Compress geometry using meshoptimizer.
- Transcode appropriate textures to KTX2.
- Preserve full-resolution source textures for high-quality export.

[D] glTF-Transform offers material, texture, geometry and document-processing operations. [Functions](https://gltf-transform.dev/functions/).

[I] Avoid flattening a model hierarchy indiscriminately. Agents need recognizable subassemblies, pivots and material names.

## 7.2 Texture compression

[P] KTX2 and `KHR_texture_basisu` provide standardized compressed texture transport. [KTX specification](https://github.khronos.org/KTX-Specification/) · [glTF extension](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_texture_basisu).

[I] Use ETC1S for storage-sensitive colour textures and UASTC for high-quality normals, masks and hero assets. Choose an actual GPU format through hardware capability detection.

| 4096² texture | Approximate storage with full mip chain [I] |
|---|---:|
| RGBA8 | 85.3 MiB |
| RGBA16F | 170.7 MiB |
| 8 bits/pixel block compression | 21.3 MiB |
| 4 bits/pixel block compression | 10.7 MiB |

[D] KTX-Software includes multiple licensing components. Preserve the relevant notices for the exact binaries and encoders shipped. [Licences](https://github.com/KhronosGroup/KTX-Software/blob/main/LICENSE.md).

[I] Geometry compression primarily reduces storage and transfer. Decoded geometry still consumes runtime vertex and index memory.

## 7.3 USD and USDZ without a native toolchain

**[D] Three r188 has `USDLoader`, supporting USD, USDA, binary USDC and USDZ archives containing those formats.** [Official USDLoader documentation](https://threejs.org/docs/pages/USDLoader.html).

```ts
import { USDLoader } from
  "three/addons/loaders/USDLoader.js";

const loader = new USDLoader();
const model = await loader.loadAsync("product.usdz");
```

[I] This is the first importer I would implement for USD assets because it avoids a separate native conversion installation.

[D] OpenUSD is a substantially wider scene-description system, with composition, references, variants, schemas and other facilities. [OpenUSD documentation](https://openusd.org/release/intro.html).

[I] Supporting a USDC container is different from implementing all USD semantics. Build a fixture library that checks:

- Units and up axis.
- Transform stacks.
- Referenced assets.
- Nested archive paths.
- UV primvars.
- Material bindings and USD Preview Surface.
- Subdivision surfaces.
- Skeletons and animation.
- Variants, payloads and composition arcs.

[I] Return an import report listing supported, approximated and omitted features. I found no evidence that Three's loader achieves full OpenUSD composition and animation parity.

[I] For a film that requires complex USD composition, evaluate an optional prebuilt OpenUSD WASM importer. I did not establish a current lightweight, fully featured distribution with sufficient API and size evidence to recommend as a mandatory dependency.

## 7.4 OBJ and STL

[D] Three provides [OBJLoader](https://threejs.org/docs/pages/OBJLoader.html), [MTLLoader](https://threejs.org/docs/pages/MTLLoader.html) and [STLLoader](https://threejs.org/docs/pages/STLLoader.html).

[I] OBJ needs material and texture-path reconciliation, unit selection and sometimes normal reconstruction. STL imports need an explicit unit assumption and generally arrive without a rich editable material hierarchy.

[I] Preserve material groups where possible. Offer weld, normal correction and solid-validation operations as import options.

## 7.5 VRM, bones and faces

[D] `@pixiv/three-vrm` implements VRM support through Three's glTF loader plugin interface. [Repository](https://github.com/pixiv/three-vrm).

```ts
import { VRMLoaderPlugin } from "@pixiv/three-vrm";

const loader = new GLTFLoader();

loader.register(parser => new VRMLoaderPlugin(parser));

const gltf = await loader.loadAsync(url);
const vrm = gltf.userData.vrm;
```

[D] VRM provides avatar-related semantics including humanoid bones, expressions and secondary-motion features. [VRM specification](https://vrm.dev/en/vrm1/).

[I] Expose normalized humanoid bone names through film data, alongside direct access to original model nodes.

```json
{
  "pose": {
    "head": { "rotationDeg": [3, -15, 0] },
    "leftUpperArm": { "rotationDeg": [0, 0, 30] }
  },
  "expressions": {
    "happy": 0.65,
    "blink": 0.1,
    "aa": 0.4
  }
}
```

[I] Evaluate local transforms from a rest pose at the requested time. Use a deterministic order for constraints, IK, expressions and morph-target combination. Bake spring bones and other stateful secondary motion.

[D] VRM avatar usage permissions are separate from the MIT licence of the loader. [VRM metadata](https://vrm.dev/en/vrm1/).

## 7.6 Commercially reusable source assets

### Recommended sources

| Source | Content | Commercial films | Raw asset redistribution | API |
|---|---|---|---|---|
| [Poly Haven](https://polyhaven.com/license) | HDRIs, materials, models | [D] Yes, CC0 | [D] Yes, CC0 | [D] [Yes](https://polyhaven.com/our-api) |
| [ambientCG](https://docs.ambientcg.com/license/) | Materials, models, HDRIs | [D] Yes, CC0 | [D] Yes, explicitly permitted | [D] [Yes](https://docs.ambientcg.com/api/) |
| [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets) | Test and demonstration models | [D] Per-asset licence | [D] Per-asset licence | [D] GitHub repository access |
| [Kenney](https://kenney.nl/support) | Stylized props and game-style models | [D] CC0 asset collections | [D] CC0 assets may be redistributed | [I] No verified dedicated stable asset API |

[P] CC0 permits copying, modification, distribution and commercial use without a copyright attribution requirement, subject to rights that the dedication cannot cover. [CC0 legal text](https://creativecommons.org/publicdomain/zero/1.0/legalcode).

### Poly Haven's current API terms

[D] The current API page states that commercial API use is free. It requires visible attribution for a live integration and a unique application-identifying `User-Agent`. These API conditions are separate from the asset files' CC0 status. [API terms](https://polyhaven.com/our-api).

```http
GET https://api.polyhaven.com/assets
User-Agent: FilmEditor/1.0 (https://example.com; asset browser)
```

[I] Make these calls through the Electron main process or controlled asset service. Cache asset metadata and immutable downloaded content by hash. The film should export successfully after the initial asset download with no service access.

[D] ambientCG explicitly permits inclusion of original asset files in a commercial project. Its API documentation also warns about service reliability and availability. [Licence](https://docs.ambientcg.com/license/) · [API](https://docs.ambientcg.com/api/).

[I] Store source URL, author, licence identifier, licence text snapshot, download date, file hash and any applicable non-copyright restrictions in the asset manifest.

## 7.7 Optional AI mesh generators

| Generator | Source code | Weights | Integration assessment |
|---|---|---|---|
| TripoSR | [D] MIT | [D] MIT, explicitly covered by release | [I] Best simple permissive first option |
| Microsoft TRELLIS | [D] Majority MIT, exceptions | [D] MIT | [I] Useful, audit bundled submodules |
| Microsoft TRELLIS.2 | [D] MIT repository | [D] MIT `TRELLIS.2-4B` model | [I] More substantial external generation worker |
| Stable Fast 3D | [D] Stability AI Community License | [D] Community License conditions | [I] Optional separately licensed integration |
| Hunyuan3D-2 | [D] Tencent Hunyuan 3D licence | [D] Custom model licence | [I] Additional commercial and geographical review required |

[D] Primary sources:

- [TripoSR repository](https://github.com/VAST-AI-Research/TripoSR) and [model card](https://huggingface.co/stabilityai/TripoSR). The upstream release explicitly includes code and pretrained models in its MIT grant.
- [TRELLIS licence section](https://github.com/microsoft/TRELLIS#%EF%B8%8F-license) and [model card](https://huggingface.co/microsoft/TRELLIS-image-large). The repository identifies separately licensed rasterization and modified FlexiCubes components.
- [TRELLIS.2 source licence](https://github.com/microsoft/TRELLIS.2/blob/main/LICENSE) and [weights](https://huggingface.co/microsoft/TRELLIS.2-4B).
- [Stable Fast 3D licence](https://github.com/Stability-AI/stable-fast-3d/blob/main/LICENSE.md).
- [Hunyuan3D-2 licence](https://github.com/Tencent-Hunyuan/Hunyuan3D-2/blob/main/LICENSE).

[I] I would allowlist TripoSR first. For TRELLIS, distinguish the permissive model weights from third-party training, rendering and mesh extraction dependencies. I have not established that every dependency of each complete executable distribution has a permissive commercial redistribution licence.

[I] A generation request should execute once, save the resulting mesh and textures as immutable assets, and record provenance. Never invoke a generative model while evaluating a frame.

```json
{
  "generator": "TripoSR",
  "weightsHash": "sha256:...",
  "inputHash": "sha256:...",
  "parameters": {
    "meshResolution": 256
  },
  "outputAsset": "sha256:..."
}
```

[I] This also prevents non-repeatable GPU inference from entering the film's deterministic evaluation contract.

---

# 8. Physics and simulation with random frame access

## 8.1 Engine selection

| System | Version and licence | Determinism | Recommendation |
|---|---|---|---|
| Rapier WASM | [D] [`@dimforge/rapier3d-deterministic-compat@0.21.0`](https://www.npmjs.com/package/@dimforge/rapier3d-deterministic-compat), [Apache-2.0](https://github.com/dimforge/rapier.js) | [D] Explicit deterministic build | [I] Primary rigid-body system |
| Jolt Physics JS | [D] [`jolt-physics@1.1.2`](https://www.npmjs.com/package/jolt-physics), [MIT](https://github.com/jrouwe/JoltPhysics.js) | [D] Deterministic compilation option | [I] Evaluate for soft bodies and demanding rigid scenes |
| Own XPBD | [P] [XPBD paper](https://matthias-research.github.io/pages/publications/XPBD.pdf) | [I] High with stable constraint ordering | [I] Cloth, ropes, hair |
| Analytic particles | [I] Own code | [I] Excellent | [I] Default particle system |
| Grid/PBD fluid solver | [P] [Position Based Fluids](https://mmacklin.com/pbf_sig_preprint.pdf) | [I] Bake required for general interaction | [I] Later production feature |

### Important Rapier version detail

[D] Rapier's general determinism documentation explains the requirements for cross-platform repeatability. Its JavaScript changelog also describes the separate deterministic package flavour. Use the explicitly named deterministic package. [Determinism](https://rapier.rs/docs/user_guides/javascript/determinism/) · [Changelog](https://github.com/dimforge/rapier.js/blob/master/CHANGELOG.md).

[D] Jolt's JavaScript project documents the `-DCROSS_PLATFORM_DETERMINISTIC=ON` build setting. [JoltPhysics.js](https://github.com/jrouwe/JoltPhysics.js).

[I] Do not assume the ordinary precompiled Jolt npm package was built with that flag without inspecting the exact artifact.

[I] I could not verify trustworthy current raw WASM sizes for these exact deterministic packages. Reserve approximately 1–4 MB compressed per optional physics engine as a distribution budget until measured.

## 8.2 Simulation is a compiler stage

**[I] The renderer should never call `world.step()` as a consequence of being asked to display the next frame.**

[I] There are three categories of simulation:

| Category | Example | Evaluation |
|---|---|---|
| Analytic | Ballistic particles, damped spring | Directly at time T |
| Stateful, inexpensive | Small rigid-body scene | Restore checkpoint and replay fixed steps |
| Stateful, expensive | Cloth, collision-heavy fragments, fluids | Bake immutable samples and interpolate |

[I] Represent all three through a pure interface.

```ts
interface SimulationAsset {
  id: string;
  inputHash: string;
  solverVersion: string;

  sample(
    timeSeconds: number,
    output: SimulationPose
  ): void;
}
```

[I] The implementation can depend on an immutable baked cache or a canonical replay procedure.

## 8.3 Rigid-body baking

```ts
import RAPIER from
  "@dimforge/rapier3d-deterministic-compat";

await RAPIER.init();

const world = new RAPIER.World({
  x: 0,
  y: -9.80665,
  z: 0
});

world.timestep = 1 / 120;

for (let tick = 0; tick <= endTick; tick++) {
  recordTransforms(tick, world);

  if (tick % 120 === 0) {
    recordCheckpoint(tick, world.takeSnapshot());
  }

  evaluateKinematicInputs(tick / 120, world);

  if (tick < endTick) {
    world.step();
  }
}
```

[D] Rapier supports world snapshots and restoration. [Serialization documentation](https://rapier.rs/docs/user_guides/javascript/serialization/).

[I] Use integer tick indices and derive time by division. For animation at 24 fps, 120 Hz supplies five simulation ticks per frame. For 30 fps it supplies four.

[I] For 60 fps or fast impacts, use 120–240 Hz. Enable continuous collision detection selectively on fast, small bodies.

[I] Use simple collision shapes for simulation:

- Box, sphere, capsule and cylinder.
- Convex hulls for modest irregular bodies.
- Compound colliders for complex moving props.
- Triangle meshes mainly for stationary environments.

[I] Keep the displayed geometry independent from collision proxies.

### Interpolation

[I] Interpolate positions linearly or with velocity-aware Hermite curves. Interpolate rotations with shortest-path quaternion slerp.

[I] At collisions, velocity-aware interpolation can overshoot and produce penetration. Use a discontinuity flag or denser samples around impact intervals.

[I] Evaluate motion blur from the same baked trajectory at the requested shutter time.

## 8.4 Cache keys and invalidation

[I] A simulation-cache key should include:

```text
solver package and build hash
WASM binary hash
numeric and deterministic mode
simulation start and end ticks
integration frequency
solver iterations and contact settings
gravity, wind and fields
initial transforms and velocities
collider geometry hashes
material properties
constraint data
animated kinematic inputs
stable body creation order
random seed and generator revision
unit conversion
```

[I] Store independent caches per connected simulation island where possible.

| Edit | Invalidation [I] |
|---|---|
| Material colour | None |
| Camera movement | None, unless camera drives physics |
| Light change | None |
| Collider scale | Relevant island from earliest affected time |
| Animated obstacle at 5 s | Checkpoint preceding 5 s |
| Gravity change at 7 s | Checkpoint preceding 7 s |
| Solver revision | Entire affected simulation |
| Cloth rest topology | Entire cloth simulation |
| Particle colour | No trajectory invalidation |

[I] If a user requests an unseen frame at 57 seconds, restore the nearest valid checkpoint. If none exists, schedule a deterministic bake from the canonical start. Display progress and an explicitly marked approximation while the cache is being built.

[I] Export should wait for the exact simulation cache.

## 8.5 Cache sizes

[I] An uncompressed rigid transform needs seven float32 values, three for position and four for quaternion, or 28 bytes.

| Bodies | Sampling | Duration | Transform cache [I] |
|---:|---:|---:|---:|
| 100 | 60 Hz | 10 s | 1.68 MB |
| 1,000 | 60 Hz | 10 s | 16.8 MB |
| 1,000 | 120 Hz | 60 s | 201.6 MB |
| 10,000 | 60 Hz | 60 s | 1.008 GB |

[I] Adding linear and angular velocity contributes another 24 bytes per body per sample.

[I] Compress static intervals, quantize positions relative to local bounds where acceptable, use quaternion compression and delta-code large caches.

[I] For a 10-second bake at 120 Hz:

| Measured solver step | Bake time, excluding overhead [I] |
|---:|---:|
| 0.5 ms | 0.6 s |
| 2 ms | 2.4 s |
| 10 ms | 12 s |
| 50 ms | 60 s |

[I] These are sensitivity calculations. I found no directly comparable benchmark for these exact WASM builds on your target hardware.

## 8.6 Cloth, deformable bodies and hair

[P] XPBD introduces compliance into position-based constraints, making stiffness behaviour more controllable as time step and iteration parameters change. [Macklin, Müller and Chentanez, 2016](https://matthias-research.github.io/pages/publications/XPBD.pdf).

[I] A practical first cloth solver:

- 32×32 or 64×64 simulation vertices.
- 120 Hz fixed step.
- 4–12 constraint iterations per step.
- Stretch, shear and bending constraints.
- Sphere and capsule collision proxies.
- Optional self-collision through a spatial hash.
- A higher-resolution display mesh attached to the simulation mesh.

[I] Use the same solver for ropes and hair guides. Add tetrahedral volume or shape-matching constraints for soft objects later.

[D] Jolt's native project includes soft-body functionality. [Jolt Physics](https://github.com/jrouwe/JoltPhysics) · [Architecture](https://github.com/jrouwe/JoltPhysics/blob/master/Docs/Architecture.md).

[I] Check the exact JavaScript bindings required for every soft-body feature before adopting it.

### Cloth storage

[I] A 64×64 cloth with 4,096 particles, float32 XYZ positions, 60 Hz samples and ten seconds of animation requires approximately **29.5 MB** uncompressed.

[I] Reconstruct normals from the baked positions. Cache normals only when their reconstruction cost becomes significant.

## 8.7 Particles

[I] Make most motion-graphics particles analytic.

```ts
function particleAt(
  id: number,
  t: number,
  seed: number
) {
  const birth = birthTime(id, seed);
  const age = t - birth;
  const life = lifetime(id, seed);

  if (age < 0 || age >= life) return null;

  const p0 = initialPosition(id, seed);
  const v0 = initialVelocity(id, seed);

  return {
    position: p0
      .addScaledVector(v0, age)
      .addScaledVector(gravity, 0.5 * age * age),
    size: sizeCurve(age / life),
    color: colorCurve(age / life)
  };
}
```

[I] The birth schedule and random properties are functions of stable particle IDs. Query only particles whose lives intersect the requested time.

[I] This supports snow, confetti, sparks, stars, many abstract fields and much of the motion-graphics use case without simulation caches.

[I] For collisions, interacting particles and advection through time-varying fields, use fixed-step baking or checkpoints.

[I] A 100,000-particle position cache at 60 Hz over ten seconds consumes approximately **720 MB**, before velocities and IDs. Analytic evaluation has a substantial advantage.

## 8.8 Fluids

[P] Position-based fluids provide a particle-based approach. Stable fluids provides a grid-based approach suited to smoke-like motion. [Position Based Fluids](https://mmacklin.com/pbf_sig_preprint.pdf) · [Stable Fluids](https://doi.org/10.1145/311535.311548).

[I] Implement in this order:

1. Procedural animated noise fields and fake smoke.
2. 2D velocity/dye simulation for graphics.
3. Baked 3D smoke on a sparse grid.
4. Particle fluids with surface reconstruction.

[I] A 128³ RGBA16F grid is 16 MiB. Two velocity grids plus density, pressure and temporary fields can easily require 80–150 MiB. A 256³ version multiplies the voxel count by eight.

[I] Realistic large-scale 3D fluid simulation should remain optional on a Vega 8.

---

# 9. Performance budget for integrated graphics

## 9.1 Target frame times

[I] The following are **initial acceptance budgets**, designed for calibration on the actual AMD Vega 8 machine. They are not claims of measured capacity.

| Item | 1080p at 30 fps | 960×540 at 30–60 fps |
|---|---:|---:|
| Total frame allowance | 33.3 ms | 16.7–33.3 ms |
| Film evaluation and scene update | 3–5 ms | 2–4 ms |
| Main 3D rendering | 10–15 ms | 5–10 ms |
| Shadows | 2–4 ms | 1–3 ms |
| Existing 2D compositor | 5–8 ms | 3–6 ms |
| Remaining overhead | 2–5 ms | 1–3 ms |

[I] Set an initial **20 ms target for all 3D work at full HD**, leaving around 13 ms for existing processing and variability.

## 9.2 Geometry and effects limits

| Resource | 1080p playback [I] | Half-resolution playback [I] | Paused refinement [I] |
|---|---:|---:|---:|
| Visible triangles | 100k–250k | 150k–400k | 500k–1.5M |
| Draw submissions | 50–120 | 75–180 | 200–500 |
| Shadow-casting lights | 1 | 1 | 1–3 |
| Other direct lights | 2–4 | 2–4 | 4–8 |
| Key shadow resolution | 1024² | 512²–1024² | 2048² |
| Environment map | 256–512 cube | 256–512 | 512–1024 |
| Typical texture maximum | 1024–2048 | 1024–2048 | 2048–4096 |
| Skinned characters | 1–2 modest rigs | 1–3 modest rigs | Scene dependent |
| Transparent particles | 2k–10k | 5k–20k | 20k+ |
| Full-screen effects | 1–3 simple | 2–4 simple | Selected quality effects |
| Joint samples | 1 | 1 | 8–64 progressive |

[I] Halving each dimension reduces the number of shaded pixels by four. It does not reduce draw submissions, geometry processing or animation evaluation by four.

[I] A scene containing 100,000 triangles of clear glass can be more expensive than one containing a million simple opaque triangles.

## 9.3 Memory calculations

| Target | 1920×1080 [I] | 960×540 [I] | 3840×2160 [I] |
|---|---:|---:|---:|
| RGBA8 | 7.91 MiB | 1.98 MiB | 31.64 MiB |
| RGBA16F | 15.82 MiB | 3.96 MiB | 63.28 MiB |
| RGBA32F | 31.64 MiB | 7.91 MiB | 126.56 MiB |
| Depth24, assuming 4-byte storage | 7.91 MiB | 1.98 MiB | 31.64 MiB |
| RG16F | 7.91 MiB | 1.98 MiB | 31.64 MiB |

[I] A 1080p beauty target, depth target, two RGBA32F accumulation buffers, normal target and an ID target together occupy approximately **103 MiB** before shadow maps, source textures, mesh buffers or the existing compositor.

[I] An integrated GPU shares physical memory bandwidth and capacity with the CPU. On a 13 GB system, start with these resource limits:

| Resource category | Budget [I] |
|---|---:|
| Resident scene textures | 256–512 MiB |
| Geometry and instance buffers | 64–192 MiB |
| 3D target pool | 96–256 MiB |
| Environment and shadows | 32–96 MiB |
| CPU geometry and decoding cache | 256–512 MiB |
| Simulation RAM cache | 128–384 MiB |

[I] Spill completed simulation chunks and inactive decoded assets to disk. Never allocate a private set of full-resolution render targets for every film layer.

### Bandwidth example

[I] A 1080p full-screen pass reading two RGBA16F inputs and writing one RGBA16F output moves approximately 49.8 MB of nominal pixel data. At 30 fps, ten such passes correspond to roughly 14.9 GB/s before texture filtering, depth, blending and other traffic.

[I] This is why eliminating intermediate full-screen passes is especially valuable on integrated graphics.

## 9.4 Playback versus paused quality

[I] During playback:

- Render a single sample.
- Disable true lens DOF.
- Disable temporal shutter integration.
- Use a cached environment.
- Disable SSR or use a cheap static substitute.
- Limit real-time shadow updates.
- Use lower subdivision levels and mesh LOD.
- Reduce transparent particle counts using stable ID selection.
- Reduce volume step counts.
- Disable expensive AO or render it at half resolution.
- Read baked simulation data.
- Reuse the current material program set.

[I] When paused:

1. Restore full resolution.
2. Restore final mesh LOD and texture residency.
3. Update shadow maps and reflection probes.
4. Render 4, 8, 16, 32 and 64 samples progressively.
5. Cancel refinement when any dependency changes.

[I] Preserve the camera, evaluated time, random seed and layout between these profiles. Only quality parameters should change.

## 9.5 Benchmark instrumentation

[D] WebGL provides `EXT_disjoint_timer_query_webgl2` where supported. [Khronos timer query extension](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/). Three exposes draw-call and geometry statistics through `renderer.info`. [WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html).

[I] Measure and store:

```json
{
  "frame": 144,
  "resolution": [1920, 1080],
  "cpuEvaluationMs": 2.8,
  "gpuSceneMs": 11.4,
  "gpuShadowMs": 2.2,
  "gpuCompositeMs": 5.3,
  "triangles": 184320,
  "drawCalls": 71,
  "textureResidentMiB": 286,
  "estimatedRenderTargetMiB": 119,
  "shaderCompiles": 0,
  "quality": "playback"
}
```

[I] These values illustrate the reporting format. Collect P50, P95 and worst-frame timings after shader warm-up. Measure shader-compilation frames separately and avoid synchronous GPU readbacks during ordinary playback.

---

# 10. Determinism and agent control

## 10.1 Define the reproducibility contract

**[I] Separate scene determinism, simulation determinism and pixel reproducibility.** They are different engineering guarantees.

| Level | Guarantee [I] |
|---|---|
| Scene | Identical evaluated transforms, geometry inputs and material values |
| Simulation | Identical fixed-tick simulation output or immutable baked tracks |
| Same renderer configuration | Identical or tightly bounded pixels on the same qualified environment |
| Different GPU, driver or platform | Defined numeric and image tolerances |
| Strict archival rendering | Pinned renderer, software stack, assets, sampling and validated execution environment |

[P] WebGL specifies rendering behaviour and precision requirements without guaranteeing identical floating-point evaluation across arbitrary hardware. [WebGL 2 specification](https://registry.khronos.org/webgl/specs/latest/2.0/).

[I] Neither Three, Babylon, PlayCanvas nor Filament provides a general guarantee of bit-identical GPU imagery across Linux, macOS, Windows and different GPUs.

[I] For export reproducibility:

- Pin engine, shader, asset and decoder versions.
- Use fixed integer frame and tick indices.
- Evaluate every animated property from canonical inputs.
- Use stable sorted IDs and a defined transparency tie-break.
- Disable wall-clock-driven material animation.
- Avoid unseeded procedural randomness.
- Reset temporal histories on arbitrary frame requests.
- Generate sampling dimensions independently of evaluation order.
- Include quality profile and colour configuration in cache identities.
- Render simulation effects from baked tracks.

[I] Validate random frame access with a test such as rendering frames `100, 4, 70, 100, 4`, then comparing repeated outputs and their evaluation records.

## 10.2 Agent-facing representation

[I] Keep the agent interface at the film-data level. Do not require a language model to know Three scene-graph object references.

```json
{
  "type": "scene3d",
  "id": "hero",
  "camera": "camera-main",
  "environment": "studio-02",
  "objects": [
    {
      "id": "title",
      "geometry": {
        "op": "text",
        "text": "NOVA",
        "depth": 0.03,
        "bevelRadius": 0.003
      },
      "material": "brushed-aluminium",
      "transform": {
        "position": [0, 0.1, 0]
      }
    }
  ],
  "outputs": [
    "beauty",
    "depth",
    "objectId"
  ]
}
```

[I] Extend the existing MCP toolset through typed operations that read and modify this data.

| Suggested operation | Returned information |
|---|---|
| `scene.inspect` | Hierarchy, world matrices, names, bounds |
| `scene.project` | Camera-space and screen-space coordinates |
| `scene.visibility` | Visible percentage, overlap, occluding IDs |
| `scene.contacts` | Contacts, penetration and floor distances |
| `scene.sampleMotion` | Positions, velocity, acceleration and projected movement |
| `scene.evaluateLighting` | Luminance, exposure, clipping and contrast |
| `scene.renderPasses` | Beauty, IDs, normals, depth, shadow |
| `scene.validate` | Unsupported materials, bad meshes, asset problems |
| `simulation.bake` | Progress, cache identity and tick range |
| `render.profile` | CPU, GPU, draws, triangles and memory |

### Assertions

[I] Allow checks such as:

```text
title.screenBounds.bottom < underline.screenBounds.top - 20

product.visibleFraction > 0.97

camera.near < product.minCameraDepth

hand.worldY > table.surfaceY - 0.002

heroLogo.projectedHeightPx >= 180

title.silhouetteOverlap(face) < 0.02

product.contactPenetrationMm < 1

scene.clippedHighlightFraction < 0.005
```

[I] Visibility should be measurable through two ID renders, one with normal occlusion and one showing the queried object alone.

\[
\text{visibleFraction}=
\frac{\text{visible object pixels}}
{\text{object pixels without occluders}}
\]

[I] A useful agent diagnostic is a still contact sheet combining beauty, object IDs, depth, normals, shadow, projected bounding boxes and motion arcs at five selected times.

[I] For complex 3D scenes, include an automatically selected secondary camera view showing spatial relationships that are ambiguous from the final camera.

---

# 11. Recommended stack

## 11.1 Exact initial dependency choices

| Priority | Package | Pin | Licence | Size evidence |
|---|---|---:|---|---|
| Core | `three` | **0.188.0** | [D] [MIT](https://github.com/mrdoob/three.js/blob/r188/LICENSE) | [D] 1.43 MB core + 659.19 KB WebGL module, raw |
| Geometry | `manifold-3d` | **4.0.0** | [D] [Apache-2.0](https://github.com/elalish/manifold) | [D] 85.42 KB JS + 587.84 KB WASM |
| Asset processing | `@gltf-transform/core` | **4.5.1** | [D] [MIT](https://github.com/donmccurdy/glTF-Transform) | [I] Runtime bundle unverified |
| Asset optimization | `meshoptimizer` | **1.3.0** | [D] [MIT](https://github.com/zeux/meshoptimizer) | [D] Decoder CJS 28.67 KB |
| Rigid bodies | `@dimforge/rapier3d-deterministic-compat` | **0.21.0** | [D] [Apache-2.0](https://github.com/dimforge/rapier.js) | [I] Exact payload unverified |
| Characters | `@pixiv/three-vrm` | **3.7.0** | [D] [MIT](https://github.com/pixiv/three-vrm) | [I] Unverified |
| Ray queries | `three-mesh-bvh` | **0.10.1** | [D] [MIT](https://github.com/gkjohnson/three-mesh-bvh) | [I] Unverified |
| Optional CSG | `three-bvh-csg` | **0.0.19** | [D] [MIT](https://github.com/gkjohnson/three-bvh-csg) | [I] Unverified |
| Optional path tracing | `three-gpu-pathtracer` | **0.0.31** | [D] [MIT](https://github.com/gkjohnson/three-gpu-pathtracer) | [I] Unverified |
| Optional denoising | `oidn-webgpu` | **0.6.0** | [D] [MIT](https://github.com/pissang/oidn-webgpu) | Separate weights |
| Denoising weights | OIDN HDR auxiliary weights | Content hash | [D] [Apache-2.0](https://github.com/RenderKit/oidn-weights) | [I] Exact selected file size unverified |

[D] Published file references — [Three](https://cdn.jsdelivr.net/npm/three/build/), [Manifold](https://cdn.jsdelivr.net/npm/manifold-3d/), [meshoptimizer](https://cdn.jsdelivr.net/npm/meshoptimizer/).

[I] Keep HarfBuzz, Draco, Basis Universal and other optional decoders as separately pinned assets. The exact decoder artifacts matter more than a loose top-level version range.

[I] MIT and Apache-2.0 components can be distributed alongside MIT application code when their respective licence obligations are satisfied. Maintain third-party notices and preserve applicable Apache notices and modification information. [D] [MIT text](https://opensource.org/license/mit) · [Apache-2.0 text](https://www.apache.org/licenses/LICENSE-2.0).

## 11.2 Suggested module boundaries

```text
film-core
  scene3d-schema
  scene3d-evaluator
  deterministic-sampling
  projection-and-assertions

geometry-worker
  text-and-svg
  primitives
  modifiers
  manifold
  subdivision
  procedural-meshes

asset-worker
  gltf
  usd
  vrm
  mesh-optimization
  texture-transcoding

simulation-worker
  rapier
  xpbd
  particles
  bake-and-checkpoints

renderer-three-webgl
  shared-context
  scene-synchronization
  materials
  shadows
  reflection-probes
  auxiliary-passes

renderer-webgpu-optional
  material-translation
  path-tracing
  denoising

compositor
  shared-sample-scheduler
  scene-linear-composition
  display-transform
  display-linear-composition
  encoding
```

[I] The renderer synchronizes the evaluated scene into reusable Three objects. Do not create thousands of new JavaScript meshes and materials on each frame. Cache objects by stable film IDs, and release resources when their dependencies disappear.

[I] The film core should import no Three renderer classes. Geometry and material contracts should remain serializable and independently testable.

---

# 12. Staged implementation

All effort estimates are **[I] approximate engineering estimates for one experienced graphics engineer**, assuming the existing compositor, evaluator, editor UI framework and export infrastructure are already functional.

## Stage 1 — Good-looking 3D titles and products

**[I] Approximately 2–4 engineer-weeks.**

Implement:

- Shared WebGL2 context and external RGBA16F framebuffer.
- Pixel-aligned perspective camera.
- Groups and 3D transforms.
- Basic primitives.
- Extruded text and SVG.
- `MeshStandardMaterial` and a restricted `MeshPhysicalMaterial`.
- HDRI environment and PMREM.
- One shadowed key light and two unshadowed lights.
- Shadow catcher.
- GLB loading.
- Eight-sample paused preview.
- 32-sample export.
- PBR Neutral view transform.
- Screen-space bounds and object-ID inspection.

[I] The first demonstration should be an extruded metallic wordmark on a matte floor with a large soft studio light, a moving camera and a 2D title overlay.

[I] A useful starting look is a 3 mm rounded bevel on a 250 mm-high title, roughness 0.18–0.32, a soft HDR studio environment, one warm key, one cool rim and a restrained floor shadow.

[I] Acceptance criteria:

- A plane at the reference depth matches the existing 2D pixel coordinates.
- Black transparent pixels remain transparent.
- Linear values above 1 survive the render.
- The title reads clearly at 1080p.
- Random-order frame rendering produces consistent output.
- The same JSON exports through hardware and software GL.
- The existing compositor resumes correctly after each 3D layer.

## Stage 2 — Procedural motion graphics

**[I] Approximately 3–5 additional weeks.**

- Cloners, fields and effectors.
- Surface scattering.
- Lathe, loft, tube and sweep.
- Ribbons and analytic trails.
- Data-driven 3D charts.
- 2D layers as cards and textures.
- Agent-visible projections, occlusion and collisions.
- Toon, clay, paper and outline material presets.

[I] This stage will probably produce the largest increase in creative range per engineering week.

## Stage 3 — Production geometry and optical quality

**[I] Approximately 4–8 additional weeks.**

- Robust font shaping and outline cleanup.
- Manifold-based unions, cutting and fracture.
- High-quality bevel generation.
- Subdivision and displacement.
- SDF meshes and bounded ray marching.
- Joint shutter, lens and area-light sampling.
- Planar reflections and local probes.
- Linear depth, normal, ID and shadow passes.
- Plate-aware glass.

## Stage 4 — Characters and physical animation

**[I] Approximately 5–10 additional weeks.**

- VRM and ordinary glTF character rigs.
- Bones, skinning and morph timeline controls.
- IK constraints and target tracking.
- Rapier rigid-body baking.
- Checkpoint invalidation.
- XPBD cloth and hair guides.
- Secondary motion and particle collisions.

## Stage 5 — Photoreal and specialist rendering

**[I] Approximately 5–12 additional weeks for a useful experimental backend.**

- Optional WebGPU path tracer.
- Material compatibility report.
- BVH generation and updates.
- HDR auxiliary-buffer denoising.
- Production ACES/OCIO pipeline.
- Volumes and optional fluid simulation.
- Hardware qualification and long-render recovery.

[I] The exploratory features in stage 5 should not delay the ordinary renderer's ability to create and export complete films.

---

# 13. Main engineering risks

| Rank | Risk | Exposure [I] | Mitigation [I] |
|---:|---|---|---|
| 1 | Shared GL state corruption | Critical | Pinned Three adapter, alternating renderer tests, explicit state contract |
| 2 | Incorrect alpha and colour transforms | Critical | Numeric HDR/alpha fixtures, linear reference images, separate colour domains |
| 3 | Time-dependent state in an arbitrary-access evaluator | Critical | Analytic evaluation, immutable bakes and canonical checkpoints |
| 4 | Bevel failures on real fonts | High | Outline cleanup, local bevel limits and solid validation |
| 5 | Transparent and refractive composition | High | Explicit background policy and transmission passes |
| 6 | Integrated-GPU memory bandwidth | High | Resolution scaling, target pooling, texture compression and pass fusion |
| 7 | Shader compilation during editing | High | Material presets, program caching and asynchronous precompilation |
| 8 | Path tracer API instability | High | Isolated optional backend, pinned dependencies and material subset |
| 9 | Incomplete USD and material import | High | Fixture suite, import diagnostics and source preservation |
| 10 | Agent actions producing technically valid but visually poor shots | High | Projection, visibility, lighting and image-based validation |
| 11 | Cross-platform pixel differences | Medium–high | Qualified reference backend, numeric tolerances and regression fixtures |
| 12 | Third-party asset and model licensing | Medium–high | Provenance manifests, licence allowlists and independent weight checks |

**[I] The architectural decision I would protect most strongly is the separation between the film evaluator and the rendering engine.** Three.js should draw one deterministic realization of the scene at a specified sample time. The editor should own the scene definition, sampling schedule, asset identity, simulation cache, colour pipeline and compositing order. That makes renderer replacement, offline refinement, manual editing and agent control compatible with the same film representation.