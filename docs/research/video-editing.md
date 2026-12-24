<!-- Written by GPT 6.3 Astra (medium effort, web search) on 2026-12-24 for this project. Its own caveats about unverified points still apply. -->

# Jatraa research — Professional video editing

**Reference baseline:** DaVinci Resolve 21.1.2, the latest release I could verify, and its [21.1 reference manual](https://documents.blackmagicdesign.com/UserManuals/DaVinciResolveReferenceManual.pdf?_v=1788850812000). [Release listings](https://www.blackmagicdesign.com/support).

**Recommendation:** Build a non-destructive editorial timeline alongside Jatraa’s existing motion-design layers. Both should compile into the same scene, compositor and audio mixer. The foundational work is an exact time model, a source-frame index and a transactional editing engine.

I inspected the requested repository files and relevant window code locally. No files were changed or repository content transmitted.

## 1. What professionals rely on

Ranked by estimated frequency in general-purpose professional editing. I found no representative public telemetry establishing actual command frequencies. Documentary, commercial, narrative and multicamera editing will differ.

| Rank | Capability | Resolve reference |
|---|---|---|
| 1 | Playback, scrubbing, frame stepping, source in/out, navigation | [Edit](https://www.blackmagicdesign.com/products/davinciresolve/edit/) |
| 2 | Select, move, overwrite, insert, blade, ripple delete, snapping | [Edit](https://www.blackmagicdesign.com/products/davinciresolve/edit/) |
| 3 | Ripple and roll trims, linked A/V, split edits, slip and slide | [Edit](https://www.blackmagicdesign.com/products/davinciresolve/edit/) |
| 4 | Media organization, bins, metadata, relinking, waveforms, proxies | [Media](https://www.blackmagicdesign.com/products/davinciresolve/media/) |
| 5 | Multiple tracks, overlays, titles, transforms, fades and dissolves | [Edit](https://www.blackmagicdesign.com/products/davinciresolve/edit/) |
| 6 | Delivery presets, range renders, render queue | [Deliver](https://www.blackmagicdesign.com/products/davinciresolve/media/) |
| 7 | Speed changes, freezes, compound clips, nested timelines | [Manual](https://documents.blackmagicdesign.com/UserManuals/DaVinciResolveReferenceManual.pdf) |
| 8 | Captions, transcription, dialogue editing, silence removal | [Studio](https://www.blackmagicdesign.com/products/davinciresolve/) · [Silence removal](https://documents.blackmagicdesign.com/SupportNotes/DaVinci_Resolve_20_New_Features_Guide.pdf#page=90) |
| 9 | Multicam, waveform synchronization, fast assembly, source tape | [Cut](https://www.blackmagicdesign.com/products/davinciresolve/cut/) |
| 10 | Scene detection, conform, interchange, individual-clip delivery | [Manual](https://documents.blackmagicdesign.com/UserManuals/DaVinciResolveReferenceManual.pdf) |

Resolve’s Cut page is especially useful inspiration for Jatraa. Its overview and detailed timelines can share one editing model. Agents can assemble a rough cut while the person inspects individual decisions.

## 2. Gap analysis

Paths are relative to `src/film/` unless indicated.

| Capability | Jatraa today | Missing |
|---|---|---|
| Timeline | `format.ts:82–98` ordered layers, numeric fps, ms | Tracks, exact rates, sequences, timecode |
| Source editing | `format.ts:224`, `edit.ts:489,586` skip, trim, split | Source ranges, handles, three-point edits |
| Trimming | `edit.ts:234–279` adjusts animation and source offsets | Ripple, roll, slip, slide, linked edits |
| Navigation | `../app/ui/film/timeline.tsx:217–409` snapping, ranges, dragging | Source viewer, track targeting, trim viewer |
| Media | `host/media.ts` probes and imports | Bins, stream identity, VFR index, proxy management |
| Video decoding | `host/clips.ts` FFmpeg readers, 300 MB cache | PTS selection, exact seeking, hardware scheduling |
| Composition | `scene.ts:254`, `draw/projector.ts:488` clock and frame lookup | Editorial time mapping, transition evaluation |
| Audio | `sound/mix.ts:17–43`, `sound/samples.ts` stereo 48 kHz placement | Linked streams, stretch, sample-accurate trims |
| Analysis | `sound/listen.ts`, `timeline.tsx:484` outlines and beats | Persistent waveforms, thumbnails, synchronization, ASR |
| Nesting | `edit.ts:586–610` groups and clock-based splitting | Referenced sequences, multicam |
| Captions/interchange | Text layers and markers in `format.ts` | Semantic captions, transcripts, OTIO, EDL, FCPXML |
| Delivery | `export.ts:15–47,64–112` nine formats, ranges, loudness | Rational rates, saved jobs, handles, caption output |
| Automation | `agent.ts:254,476`, `person.ts:105` shared edits | Editorial commands, dry runs, analysis jobs |

## 3. Proposed implementation

### 3.1 Data model and compatibility

Introduce format 2. Continue reading and writing untouched format-1 films. Upgrade explicitly when editorial features are used. Preserve existing layer order, millisecond timing, expressions and keyframes.

Proposed TypeScript schema, abbreviated to essential fields:

```ts
type Q = [number, number] // reduced rational seconds
type Rate = [number, number]

interface Sequence {
  id: string
  rate: Rate
  startFrame: number
  dropFrame: boolean
  durationFrames: number
  tracks: Track[]
  layers: Layer[]
  stack: { kind: 'track' | 'layer'; id: string }[]
  transitions: Transition[]
}

interface Track {
  id: string
  kind: 'video' | 'audio' | 'caption'
  locked: boolean
  syncLock: boolean
  muted: boolean
  clips: Clip[]
}

interface Clip {
  id: string
  source: { kind: 'media' | 'sequence' | 'multicam'; id: string }
  stream: number
  start: Q
  duration: Q
  sourceIn: Q
  speed: { at: Q; rate: Q }[]
  pitch: 'preserve' | 'follow' | 'mute'
  link?: string
  syncOffset?: Q
  appearance: Layer
}

interface Transition {
  id: string
  left: string
  right: string
  before: number
  after: number
  type: 'dissolve' | 'wipe' | 'audioFade'
  curve: string
}
```

Add `Film.sequences`, `Film.activeSequence`, `Film.bins`, `Film.multicams`, `Film.captions`, `Film.deliveryPresets`. Extend `Media` with `hash`, `streams`, `timeBase`, `startPTS`, `durationPTS`, `sourceTC`, `proxy`.

Use safe integer JSON pairs with `BigInt` intermediate arithmetic. Reject unrepresentable values. Keep derived indexes outside film JSON.

**Invariants**

- Half-open intervals `[start,end)`. Video boundaries on sequence frames, audio boundaries on samples.
- Sorted, non-overlapping clips per track. Gaps are implicit.
- Stable IDs survive moves. Splits produce new IDs with ancestry.
- `stack` defines compositing order across free layers and video tracks.
- Editorial clips own source mapping. Their appearance uses existing property tables and layer-relative keys. Disallow a second source clock.
- Sequence references form an acyclic graph.
- Every edit validates the complete resulting film before one undoable commit.

### 3.2 Time, footage and playback

For rate `N/D`, frame `f` occurs at `fD/N` seconds. Convert to milliseconds only at the existing Scene boundary. Audio sample boundaries use `round(f × 48000D/N)`, calculated independently to prevent cumulative drift.

Support 24000/1001, 30000/1001 and 60000/1001 explicitly. Drop-frame affects labels only. At nominal 30/60, skip 2/4 frame numbers each minute except multiples of ten. Reject invalid labels. [Avid timecode](https://developer.avid.com/ctms/api/timecodes_in_mcam.html) · [FFmpeg reference algorithm](https://ffmpeg.org/doxygen/trunk/timecode_8c_source.html).

Replace `floor(time × averageFPS)` and the host’s `fps=` conversion for editorial footage. Index each stream’s presentation timestamps, durations, decode order, seek points and edit-list offsets. Use [ffprobe](https://ffmpeg.org/ffprobe.html) or a demuxer.

```text
sourceTime = map(sequenceTime - clip.start)
frame = upperBound(presentationTimes, sourceTime) - 1
seek preceding random-access point
decode in decode order until requested presentation frame exists
```

Preserve original VFR timestamps. Define explicit final-frame duration and discontinuity behavior.

**Chrome implementation**

- Implement `FrameProvider.request(media,stream,pts,quality,signal)`.
- Use [MP4Box.js](https://github.com/gpac/mp4box.js) (BSD-3-Clause) for MP4 sample extraction and [WebCodecs](https://www.w3.org/TR/webcodecs/) in workers.
- Test `VideoDecoder.isConfigSupported`, bound `decodeQueueSize`, reuse sequential decoders, cancel stale seeks and close consumed `VideoFrame` objects. [API behavior](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API).
- Retain an optional external FFmpeg backend for unsupported codecs and formats. Preserve PTS and avoid JPEG intermediates for mastering.
- Schedule all visible clips, transition handles and nested sources together. Audio drives playback. Interactive playback may drop presentation frames and report misses. Paused inspection and export must await every exact frame.
- Maintain shared CPU/GPU byte budgets, initially 512/256 MiB, adaptive to hardware. Benchmark two and four simultaneous 1080p streams. No universal Chrome decoder-count guarantee was verified.
- Generate content-addressed proxies with original-PTS mappings, thumbnail tiles and multiresolution min/max waveform pyramids. Cache keys include stream, source hash, decode configuration and colour transform.

### 3.3 Editorial engine

Add pure `editorial.ts` operations called by `edit.ts`. Centralize `splitAt`, `extractRange`, `shiftSuffix`, `validateHandles` and `resolveLinks`.

| Operation | Exact behavior |
|---|---|
| Insert | Split crossing clips on participating tracks, shift suffix by source duration, insert |
| Overwrite | Remove intersecting portions on destination tracks, retain outside fragments |
| Replace | Preserve target duration, align source and record playheads, validate source bounds |
| Append | Insert at sequence end |
| Ripple overwrite | Replace selected interval and shift following material by duration difference |
| Place on top | Choose first free higher video track or create one |
| Fit to fill | Set speed to source duration divided by record duration |
| Blade | Split at cursor, preserve source mapping and animation continuity |
| Ripple trim | Change one boundary and move downstream material by resulting duration delta |
| Roll | Move shared boundary, preserving combined duration |
| Slip | Change source range while retaining record interval |
| Slide | Move clip without changing its source range, trimming both neighbors |
| Lift / ripple delete | Remove range leaving a gap / close range across participating tracks |

Lock conflicts fail atomically. Distinguish destination targeting from sync-lock participation. Preserve absolute free-layer positions unless explicitly attached to an edit.

Link separately addressable audio and video clips. Default edits propagate through `link`. Temporary independent edge trimming enables J-cuts and L-cuts. Display offset errors and offer resynchronization.

Reuse six-pixel snapping in `timeline.tsx`, adding source boundaries, neighboring edits, sync points, markers and playhead. Break ties deterministically. MCP supplies explicit times.

### 3.4 Retiming, transitions and nesting

For local elapsed time `u`, define source position by integrating signed speed:

`S(u) = sourceIn + ∫₀ᵘ v(t) dt`

For a linear speed ramp from `a` to `b` over duration `h`, displacement at `x` is `ax + (b−a)x²/(2h)`. Precompute cumulative displacement at knots.

Constant speed, reverse and freeze use positive, negative and zero rates. For reverse, anchor to the actual last selected frame. Splits evaluate `S(cut)` and divide ramps at the interpolated speed. Check bounds at endpoints and zero crossings.

Apply the same map to audio. `follow` uses band-limited resampling. `preserve` uses locally implemented WSOLA initially, with analysis hops following mapped displacement, overlap correlation and exact output sample counts. Reverse PCM before stretching reverse segments. Freeze defaults to silence. [Time-scale modification review](https://www.audiolabs-erlangen.de/content/resources/MIR/00_PCD_AudioLabs/2016_DriedgerMueller_TSMOverview_AppliedSciences_ePrint.pdf).

Transitions occupy `[cut−before,cut+after)`. Require incoming head and outgoing tail handles under their speed maps. Report maximum legal length. Dissolve premultiplied linear frames with `(1−w)A+wB`. Offer equal-power audio fades.

Compound clips reference child sequences. Evaluate child time recursively and render into existing offscreen targets. Preserve instance transforms and permit independent duplication.

### 3.5 Multicam, dialogue and captions

- **Multicam:** Store `{id,angles:[{media,offset,drift}],switches:[{at,angle}],audioAngle}`. Synchronize by timecode, markers or normalized cross-correlation of downsampled audio envelopes. Refine using PCM. Estimate drift from separated windows and reject ambiguous peaks. Provide angle grid, numbered switches and audio-follow toggle.
- **Transcription:** Optional local [whisper.cpp](https://github.com/ggml-org/whisper.cpp) with original [OpenAI Whisper weights](https://github.com/openai/whisper). Both MIT. Convert verified originals using the documented [conversion workflow](https://github.com/ggml-org/whisper.cpp/blob/master/models/README.md). Treat word timings as approximate.
- **Captions:** Store `{id,track,start,end,text,style,words:[{text,start,end,confidence}]}`. Import/export [SRT](https://www.loc.gov/preservation/digital/formats/fdd/fdd000569.shtml) and [WebVTT](https://www.w3.org/TR/webvtt1/). Render through existing text layers, including word highlighting.
- **Text editing:** Keep source-anchored transcripts. Selecting words generates previewable source-range edits. Handle repeated footage by clip occurrence.
- **Silence:** Use 20 ms RMS windows, adjustable threshold, hysteresis, minimum duration and speech padding. Preview removable intervals before ripple deletion.
- **Scene detection:** Compare consecutive downscaled luma histograms and pixel differences against rolling median plus MAD. Suppress flashes and enforce minimum shot length. Return markers before committing blades.

### 3.6 Shared commands and window

Keep the existing eleven MCP tools. Extend their actions.

```json
{
  "edits": [
    {"insert":{"media":"m1","in":[5,1],"out":[12,1],
               "atFrame":240,"video":"V1","audio":"A1"}},
    {"roll":{"left":"c7","right":"c8","frames":-4}},
    {"slip":{"clip":"c9","sourceFrames":12}}
  ],
  "expectedRevision":42,
  "dryRun":true
}
```

`media` handles bins, relink, source marks, proxies, transcript and sync jobs. `measure` returns gaps, handles, silence and cuts. `look` adds source, trim and multicam views. `edit` accepts all operations above. `check` validates conform and sync. `export` manages presets, interchange and queues.

Return affected intervals, generated IDs, duration changes, conflicts and revision. Generate command documentation, validation and window controls from a shared operation registry.

Window workspaces:

- **Media:** bins, metadata, thumbnails, source monitor, I/O marks, JKL shuttle.
- **Cut:** source tape, overview timeline, detailed timeline, fast assembly.
- **Edit:** dual viewers, track headers, linked selection, contextual trim cursors, four-frame trim display, speed graph and transcript.
- **Deliver:** preset editor, range, estimated size, render queue, QC report.

### 3.7 Interchange and delivery

Start with [OpenTimelineIO](https://github.com/AcademySoftwareFoundation/OpenTimelineIO), mapping tracks, clips, gaps, transitions and media references. Preserve Jatraa-specific data in namespaced metadata. See [OTIO timeline semantics](https://opentimelineio.readthedocs.io/en/latest/tutorials/otio-timeline-structure.html).

Add CMX3600 EDL for simple reel/timecode cuts and FCPXML for richer exchange using [Apple rational-time semantics](https://developer.apple.com/documentation/professional-video-applications/fcpxml). Produce explicit loss reports for unsupported animation, ramps, effects and nesting. Offer baked renders with handles.

Preset fields should include `format,codec,rate,width,height,pixelFormat,colorTags,bitrate,audioCodec,sampleRate,loudness,captions,range,individual,handles`. Queue immutable film snapshots. Default exports to originals, retain rational FFmpeg input rates and verify encoded frame/sample counts.

## 4. Decisions expensive to reverse

1. Rational editorial time and original PTS identity.
2. Separate source time, placement time and motion-key time.
3. Shared transactional operations for agents and people.
4. Stable IDs, linked streams and referenced sequences.
5. Revisioned, disposable caches outside film JSON.
6. One compositor with strict export frame acquisition.
7. Explicit interchange loss reporting and licence boundaries.

## 5. Build order and acceptance tests

| Slice | Deliverable | Acceptance gate |
|---|---|---|
| 1 | Rational time, sequences, tracks | Existing films render identically. Ten-hour timecode round trips. Test every DF minute boundary. |
| 2 | PTS indexing, decoder scheduler, caches | Random seeks match sequential frame IDs on VFR, B-frame and fractional-rate fixtures. Bounded memory. |
| 3 | Source viewer and assembly operations | Every insert/overwrite case preserves untouched fragments. Undo restores original JSON. |
| 4 | Trims, links, gaps, snapping | Random operation sequences preserve invariants. J/L cuts survive save/reopen. Locked-track conflicts roll back. |
| 5 | Speed maps and transitions | Split ramps match unsplit evaluation. Reverse and freeze select expected frames. Audio duration within one sample. |
| 6 | Compounds and multicam | Reject cycles. Nested renders match flattened references. Recover synthetic sync offsets and drift. |
| 7 | Captions, transcript, silence, scene detection | Unicode subtitle round trips, reviewed edits, measured precision/recall on labelled fixtures. |
| 8 | Delivery and interchange | Reimport OTIO/EDL/FCPXML fixtures, compare record/source boundaries, verify loss reports and output QC. |

Each slice ships with equivalent window and MCP integration tests.

## 6. Source and licence decisions

Primary references are linked throughout. Dependency decisions:

| Component | Verified licence | Recommendation |
|---|---|---|
| [MP4Box.js](https://github.com/gpac/mp4box.js/blob/main/LICENSE) | BSD-3-Clause | Adopt |
| [Mediabunny](https://github.com/Vanilagy/mediabunny) | MPL-2.0 | Exclude from in-process code under requested policy |
| [OTIO](https://github.com/AcademySoftwareFoundation/OpenTimelineIO), [EDL adapter](https://github.com/OpenTimelineIO/otio-cmx3600-adapter/blob/main/LICENSE), [FCPXML adapter](https://github.com/OpenTimelineIO/otio-fcpx-xml-adapter/blob/main/LICENSE) | Apache-2.0 | Optional interchange helper |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [Whisper weights](https://github.com/openai/whisper) | MIT | Local transcription |
| [FFmpeg](https://ffmpeg.org/legal.html) | LGPL/GPL depending on build | Separate optional executable, reject nonfree builds |

**Unverified:** Exact Resolve command-frequency statistics, device-specific simultaneous decoder capacity, interchange fidelity against current commercial applications, transcription accuracy by language, and licences of future pinned transitive dependencies and distributed binaries. These require release-specific audits and fixture testing.

**First milestone:** exact multi-clip playback and reversible three-point editing. Those two capabilities determine whether subsequent motion design, intelligent editing and professional delivery can remain trustworthy.