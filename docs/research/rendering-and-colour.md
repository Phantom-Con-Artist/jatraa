<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-23 for this project. Its own caveats about unverified points still apply. -->

1. **Own the linear-light compositor.** This is the most consequential architectural decision.

   Store `workingSpace:"linear-srgb"`, `precision:"rgba16f"`, `alpha:"premultiplied"`, `referenceWhiteNits:100`, `displayTransform:"sRGB"`. Support linear Rec.2020 for wide-gamut projects. Use WebGL2 floating-point framebuffers with `EXT_color_buffer_float`.

   Decode sRGB before compositing:

   ```
   L = E <= .04045 ? E/12.92 : ((E+.055)/1.055)^2.4
   P = L * alpha
   Pout = Ps + Pd*(1-As)
   Aout = As + Ad*(1-As)
   ```

   Blur, resample, interpolate light intensities and accumulate temporal samples in linear premultiplied space. Unpremultiply before nonlinear grading, guarding `alpha<1e-6`.

   Browser rendering can flatten transparency, gradients and blending in encoded space. A 50% white overlay on black should produce sRGB **188**, versus encoded-space **128**. Make this a regression test. Capture code layers independently with transparency. Already-flattened internal blending cannot be repaired afterward. Offer code layers a direct linear framebuffer API.

   [CSS Color 4](https://www.w3.org/TR/css-color-4/) · [HTML Canvas specification](https://html.spec.whatwg.org/multipage/canvas.html)

2. **Implement explicit input, working and output colour transforms.**

   Persist `{primaries,transfer,matrix,range,iccHash,whitePoint}` per asset. Assume untagged web graphics are sRGB and report the assumption. Display-P3 uses the sRGB transfer with different primaries. Convert through D65 XYZ using the CSS specification matrices.

   Rec.709 and sRGB share primaries. Their encoding functions differ. Rec.709 OETF is `4.5L` below `.018`, otherwise `1.099L^.45-.099`. Distinguish this from BT.1886 reference display rendering, approximately gamma 2.4.

   For SDR video, choose a documented display-referred mastering policy. Preview through its inverse display transform. For literal sRGB-to-709 transfer conversion use FFmpeg with zimg:

   ```
   zscale=pin=709:tin=iec61966-2-1:min=gbr:rin=full:p=709:t=709:m=709:r=limited:d=error_diffusion
   ```

   Output metadata:

   ```
   -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv
   ```

   Add `-movflags +write_colr` for MOV/MP4. Display-P3 RGB tags are `smpte432`, `iec61966-2-1`, `rgb`, `pc`, respectively, where supported. Tags alone never convert pixels.

   [ITU BT.709](https://www.itu.int/rec/R-REC-BT.709) · [FFmpeg zscale](https://ffmpeg.org/ffmpeg-filters.html#zscale) · [CSS colour conversions](https://www.w3.org/TR/css-color-4/#color-conversion-code)

3. **Render physically meaningful temporal motion blur.**

   Proposed defaults throughout this answer are engineering starting points unless identified as standards.

   ```
   {shutterAngle:180, phase:-90, samples:16,
    weighting:"box", adaptive:true, maxSamples:64}
   ```

   Let `T=1e6/fps`, `u=(i+.5)/N`. Evaluate at `round(t+T*(phase+u*shutterAngle)/360)` microseconds. Accumulate complete linear premultiplied frames divided by total weight. Optional triangular weight `1-abs(2u-1)` or Hann `.5-.5cos(2πu)`.

   Estimate maximum projected displacement `D` during exposure. Use `N=clamp(ceil(D/.75),4,64)` for moving regions, one sample below `.25px`. Preview 4, final 16–64. Compare N versus 2N on difficult shots. Cost approaches N times rendering cost. Cache static layers and accumulate on GPU.

   Use velocity-buffer blur for interactive previews or expensive opaque 3D scenes with depth rejection. Prefer temporal sampling for changing text, transparency, occlusion, deformation and procedural effects. Prevent samples crossing editorial cuts.

   [Blender vector blur limitations](https://docs.blender.org/manual/en/4.1/compositing/types/filter/blur/vector_blur.html)

4. **Expose a mathematically specified, editable grading stack.**

   Store ordered, independently keyframeable nodes with `id`, `domain`, `enabled`, `mix`, `maskId`, `params`. Suggested formulas, componentwise:

   - Exposure `x*=2^EV`, default zero.
   - Lift/gamma/gain `pow(max(0,x*(gain-lift)+lift),1/gamma)`, defaults `0,1,1`. This is a defined studio convention.
   - ASC CDL `v=clamp(x*slope+offset,0,1)^power`, then `clamp(Y+sat*(v-Y),0,1)`, `Y=dot(v,[.2126,.7152,.0722])`. Defaults `1,0,1,1`. Support explicit no-clamp mode.
   - Log grading `s=log2(max(x,1e-6)/.18)`, inverse `.18*2^s`. Pivot contrast `s'=p+c*(s-p)`, default `p=0,c=1`.
   - Curves use monotone cubic Hermite interpolation, 4096-entry float tables, identity endpoints, separate master and RGB channels.
   - OKLCh bands `{centerDeg,widthDeg:30,featherDeg:15,deltaHue:0,chromaScale:1,deltaL:0}`. Circular distance `d=abs(mod(h-center+180,360)-180)`. Weight `1-smoothstep(width/2,width/2+feather,d)`. Fade selection below chroma `.02`. Compress out-of-gamut chroma by binary search, retaining hue and lightness.

   [OpenColorIO CDL mathematics](https://opencolorio.readthedocs.io/en/v2.1.1/api/transforms.html) · [OKLCh specification](https://www.w3.org/TR/css-color-4/#ok-lab)

5. **Use one LUT implementation contract for preview and export.**

   Bake spatially invariant grades into `.cube`, default `33³`, final `65³`. Write `LUT_3D_SIZE`, `DOMAIN_MIN 0 0 0`, `DOMAIN_MAX 1 1 1`, then RGB float triples with red varying fastest. Bake log shapers separately for extended-range material.

   WebGL2 `RGB32F` 3D texture, nearest sampling, explicit `texelFetch`. Sort fractional coordinates `a≥b≥c` with corresponding axes `i,j,k`. Interpolate cube corners:

   ```
   (1-a)V000 + (a-b)Vi + (b-c)Vij + cV111
   ```

   FFmpeg counterpart:

   ```
   -vf "format=gbrpf32le,lut3d=file=grade.cube:interp=tetrahedral"
   ```

   Match domain, transfer, alpha treatment and precision. Test ramps plus 100,000 seeded colours, targeting maximum error `≤1/1023`. Bit-identical cross-GPU output is unverified. For guaranteed shared rendering, export the preview shader’s framebuffer directly. ImageMagick Hald CLUT is not a verified tetrahedral equivalent.

   [FFmpeg LUT source](https://ffmpeg.org/doxygen/trunk/vf__lut3d_8c_source.html)

6. **Implement AgX and ACES 2 through versioned OpenColorIO configurations.**

   Provide `viewTransform`, `look`, `exposureEV`, `display`, `peakNits`, `configHash`. Default to standard SDR for authored graphics. Opt into scene-referred rendering for HDR lighting.

   Use OCIO GPU processor shader extraction, binding generated LUT textures and uniforms. Adapt generated GLSL to WebGL2 and validate against OCIO CPU output. AgX requires its matched transforms and looks. ACES 2 uses a perceptual JMh rendering pipeline including tone scale, chroma and gamut compression. Avoid substituting an approximate rational filmic curve. Apply display encoding exactly once.

   [AgX configuration](https://github.com/sobotka/AgX/blob/main/config.ocio) · [ACES 2 output transforms](https://docs.acescentral.com/system-components/output-transforms/) · [OCIO GPU processors](https://opencolorio.readthedocs.io/en/stable/api/processors.html)

7. **Give agents numerical scopes with spatial diagnostics.**

   Compute on final display-encoded RGB before delivery quantization, then repeat on decoded exports.

   | Scope | Returned data |
   |---|---|
   | Waveform | 256 horizontal bins × 256 luma bins, p01/p50/p99 per column |
   | Parade | Same separately for RGB |
   | Histogram | 1024 bins/channel, mean, percentiles, clipped fractions |
   | Vectorscope | 256² density, hue peaks, saturation p95/p99 |

   Use `Y'=.2126R'+.7152G'+.0722B'`, `Cb=(B'-Y')/1.8556`, `Cr=(R'-Y')/1.5748`. Report excursion masks, bounding boxes, timestamps and contributing layer IDs. Warn when unintended clipping exceeds `.1%` or adjacent-frame mean luma changes exceed `.15` outside cuts. Exclude transparent pixels and intentional mattes.

   [FFmpeg waveform, vectorscope and signalstats](https://ffmpeg.org/ffmpeg-filters.html#signalstats)

8. **Make finishing effects reproducible and resolution-aware.**

   Proposed defaults at 1080p:

   - Bloom in linear light, threshold `1.0`, soft knee `.5`, Gaussian pyramid radii `4,12,36px`, additive strength `.08`.
   - Halation from highlight mask `smoothstep(.7,1.2,Y)`, blurred difference `max(G12-G2,0)*[1,.22,.06]*.08`.
   - Grain after tone mapping, seeded by project/frame/pixel, monochrome RMS `.008`, chroma `.002`, attenuated near black and white.
   - Final quantization with zero-mean blue noise ±`.5` output code value, or error diffusion. Avoid double dithering. Retain 16-bit intermediates.

   Scale radii by `height/1080`. These artistic recipes are proposed, not verified film-stock simulations.

   [FFmpeg dithering and noise filters](https://ffmpeg.org/ffmpeg-filters.html#zscale)

9. **Choose capture paths by layer type and benchmark throughput.**

   - GPU canvas → `VideoFrame(canvas,{timestamp})` → WebCodecs for fast supported delivery. Bound `encodeQueueSize` to four, close frames promptly, mux separately. Verify accelerated encoding and colour conversions.
   - Master export through asynchronous WebGL2 PBO readback, fences and three buffers, piping raw frames to FFmpeg.
   - DOM capture through `HeadlessExperimental.beginFrame` with PNG screenshot and `--run-all-compositor-stages-before-draw` where supported. Feature-probe the experimental API. Fall back to `Page.captureScreenshot`. Avoid JPEG intermediates.

   Start with two persistent renderer workers, dispatch contiguous 16-frame chunks, tune concurrency by measured throughput and memory. Hash canonical layer JSON, asset/font bytes, microsecond time, shutter settings, renderer build, GPU configuration, colour configuration and seeds. Cache pre-grade layer tiles and completed frames independently. Actual fastest path remains hardware-dependent and unverified.

   [CDP beginFrame](https://chromedevtools.github.io/devtools-protocol/tot/HeadlessExperimental/) · [Chrome WebCodecs](https://developer.chrome.com/docs/web-platform/best-practices/webcodecs)

10. **Ship explicit delivery recipes.** Bash examples assume 30fps straight-alpha 16-bit sRGB PNGs, even dimensions, opaque composites for non-alpha codecs. Commands are documentation-derived and unexecuted.

   ```bash
   I=(-framerate 30 -i 'frames/%06d.png')
   Z='zscale=pin=709:tin=iec61966-2-1:min=gbr:rin=full:p=709:t=709:m=709:r=limited:d=error_diffusion'
   C=(-color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv)

   ffmpeg "${I[@]}" -vf "$Z,format=yuv420p" "${C[@]}" -c:v libx264 -preset slow -crf 17 -movflags +faststart+write_colr h264.mp4

   ffmpeg "${I[@]}" -vf "$Z,format=yuv420p10le" "${C[@]}" -c:v libx265 -crf 19 -tag:v hvc1 -movflags +write_colr hevc.mp4

   ffmpeg "${I[@]}" -vf "$Z,format=yuv420p10le" "${C[@]}" -c:v libsvtav1 -preset 5 -crf 23 av1.mkv

   ffmpeg "${I[@]}" -vf "format=gbrap16le,$Z,format=yuva444p10le" "${C[@]}" -c:v prores_ks -profile:v 4 -alpha_bits 16 -movflags +write_colr master.mov

   ffmpeg "${I[@]}" -vf "format=gbrap16le,$Z,format=yuva420p" "${C[@]}" -c:v libvpx-vp9 -b:v 0 -crf 18 -auto-alt-ref 0 alpha.webm

   ffmpeg "${I[@]}" -filter_complex 'fps=20,split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=sierra2_4a' -loop 0 out.gif

   ffmpeg "${I[@]}" -c:v libwebp_anim -lossless 1 -loop 0 out.webp

   ffmpeg "${I[@]}" -pix_fmt rgba64be -c:v png 'out/%06d.png'
   ```

   Verify alpha using a decoded checkerboard composite, especially VP9 with libvpx decoding. ProRes input here is 10-bit despite 16-bit alpha coding.

   [FFmpeg codecs](https://ffmpeg.org/ffmpeg-codecs.html) · [FFmpeg filters](https://ffmpeg.org/ffmpeg-filters.html)

11. **Normalize audio in two passes.** EBU R128 target −23 LUFS ±0.5 LU, maximum −1 dBTP. Proposed LRA ceiling 11 LU.

   ```bash
   ffmpeg -i mix.wav -af loudnorm=I=-23:TP=-1:LRA=11:print_format=json -f null -
   ffmpeg -i mix.wav -af "loudnorm=I=-23:TP=-1:LRA=11:measured_I=$I0:measured_TP=$TP:measured_LRA=$LRA:measured_thresh=$TH:offset=$OFF:linear=true" -ar 48000 -c:a pcm_s24le normalized.wav
   ```

   Populate variables from first-pass JSON. Inspect fallback to dynamic normalization and remeasure encoded delivery.

   [EBU R128](https://tech.ebu.ch/docs/r/r128.pdf) · [loudnorm](https://ffmpeg.org/ffmpeg-filters.html#loudnorm)

12. **Keep MIT application licensing separate from bundled executable compliance.**

   | Component | Redistribution treatment |
   |---|---|
   | [FFmpeg](https://github.com/FFmpeg/FFmpeg/blob/master/LICENSE.md) | LGPL-2.1+ baseline. GPL configuration for libx264/libx265. Never redistribute `--enable-nonfree` builds. |
   | [ImageMagick](https://imagemagick.org/license/) | Include license, applicable NOTICE, attribution and modification notices. Audit delegates. |
   | [libvips](https://github.com/libvips/libvips) | LGPL-2.1+. |
   | [OpenColorIO](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/main/LICENSE) | BSD-3-Clause. Preserve copyright, conditions and disclaimer. |
   | [G’MIC CLI](https://github.com/GreycLab/gmic/blob/master/src/gmic_cli.cpp) | CeCILL-C or CeCILL 2.1. Verify complete build dependencies. |
   | [Rubber Band](https://breakfastquay.com/rubberband/license.html) | GPL-2.0+ or commercial. |
   | [aubio](https://github.com/aubio/aubio/blob/master/src/aubio.h) | GPL-3.0+. |
   | [Whisper](https://github.com/openai/whisper) | MIT code and weights. Audit runtime dependencies separately. |

   Keep executables independent through conventional CLI/files/pipes. Mere aggregation generally preserves the editor’s MIT license. Ship component licenses, copyrights, notices, exact corresponding source archives including modifications and build scripts alongside downloads. Include LGPL relinking materials where applicable. This avoids relying on written source offers. Audit codec patents separately.

   Prefer reproducible builds from signed upstream releases. [FFmpeg’s download page](https://ffmpeg.org/download.html) links [BtbN](https://github.com/BtbN/FFmpeg-Builds) for Linux/Windows, Gyan for Windows and evermeet for macOS. No individual binary’s integrity, Apple Silicon coverage or redistribution compliance was verified. Pin hashes, inspect build configurations and sign distributed binaries.

   [GPLv2](https://spdx.org/licenses/GPL-2.0-only.html) · [GPLv3](https://spdx.org/licenses/GPL-3.0-only.html) · [LGPL](https://spdx.org/licenses/LGPL-2.1-or-later.html) · [CeCILL-C](https://spdx.org/licenses/CECILL-C.html). Obtain legal review of the actual distribution.