<div align="center">

<img src="assets/icon.svg" width="76" alt="">

# Jatraa

*pronounced yeat'rha*

**The motion design studio and video editor you share with your AI agent.**

Ask for a film. Watch your agent build it live, layer by layer, key by key.<br>
Take over whenever you like.

![Status: under active development](https://img.shields.io/badge/status-under_active_development-ed5909)
[![License: MIT](https://img.shields.io/badge/license-MIT-232323)](LICENSE)
![Works with any MCP agent](https://img.shields.io/badge/agents-any_that_speaks_MCP-006887)
![Node 24 or newer](https://img.shields.io/badge/node-%E2%89%A5_24-232323)

[Films](#films-agents-made-with-it) · [Try it](#try-it-in-three-minutes) · [Connect your agent](#connect-your-agent) · [What makes it different](#what-makes-it-different) · [Jatraa and HyperFrames](#jatraa-and-hyperframes) · [Status](#status)

</div>

![The Jatraa window. An agent makes a film in it: layers, keys and frames appear on the timeline as they are made, then the film plays.](assets/readme/studio.webp)

<p align="center"><sub>Claude made this film through Jatraa's tools, in eleven steps. Shown faster than it happened.</sub></p>

## Films agents made with it

One message to an agent, and nothing else. No person touched these films, and there is no stock, no template and no image generator in them: all you see and hear was made with Jatraa's own tools. Click a film for its full length, with sound.

<a href="assets/readme/films/halo.mp4"><img src="assets/readme/films/halo.webp" width="100%" alt="A film for headphones: a halftone print with the words Less noise, the headphones taken apart into four layers, then put together above the name Halo"></a>

**Halo.** A product film in five shots: a close-up, a side view, a halftone print, the product taken apart, and the name. The headphones are drawn from shapes.<br><sub>Claude Code, about 9 minutes from the message to the finished file</sub>

<table>
<tr>
<td width="50%" valign="top"><a href="assets/readme/films/last-ferry.mp4"><img src="assets/readme/films/last-ferry.webp" width="100%" alt="A pixel picture of a harbour at dusk with a ferry at the pier; the sky darkens and the windows light up"></a><br><b>Last ferry.</b> A pixel harbour at dusk. The water glitters, it slowly gets dark, windows light up.<br><sub>Codex, about 6 minutes</sub></td>
<td width="50%" valign="top"><a href="assets/readme/films/city.mp4"><img src="assets/readme/films/city.webp" width="100%" alt="An isometric city grows on an empty island, then day turns to night and its windows light up"></a><br><b>City.</b> An island city grows house by house, a tram goes round, and night falls window by window.<br><sub>Codex, about 6½ minutes</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="assets/readme/films/endless-zoom.mp4"><img src="assets/readme/films/endless-zoom.webp" width="100%" alt="A zoom that never ends: from a city into a window, onto a desk, into a cup of coffee"></a><br><b>Endless zoom.</b> A planet, a city, a window, a desk, a cup, and in its foam the planet again. The end leads into the beginning. Silent.<br><sub>Codex, about 10 minutes</sub></td>
<td width="50%" valign="top"><a href="assets/readme/films/paper-forest.mp4"><img src="assets/readme/films/paper-forest.webp" width="100%" alt="The camera glides through a dark paper forest with fireflies and finds a fox in the moonlight"></a><br><b>Paper forest.</b> A forest cut from paper, many layers deep. The camera glides past the trunks to a fox.<br><sub>Codex, about 11 minutes</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="assets/readme/films/the-walk.mp4"><img src="assets/readme/films/the-walk.webp" width="100%" alt="A drawn character in a teal coat and a red beret walks along a river at sunset, stops and waves"></a><br><b>The walk.</b> Drawn frame by frame: a walk, a stop, a turn, a wave. Scarf and coat follow.<br><sub>Codex, about 4 minutes</sub></td>
<td width="50%" valign="top"><a href="assets/readme/films/fifteen-percent.mp4"><img src="assets/readme/films/fifteen-percent.webp" width="100%" alt="A yellow line of a chart curls up into a ring at 15 percent and becomes the percent sign of the words 15 percent and rising"></a><br><b>Fifteen percent.</b> One line is the chart, then the ring, then the percent sign. No cut, no fade.<br><sub>Claude Code, about 6 minutes</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="assets/readme/films/night-train.mp4"><img src="assets/readme/films/night-train.webp" width="100%" alt="A glowing route draws itself across a map at night, with the time at every station"></a><br><b>Night train.</b> A drawn map from Vienna to Basel. The camera follows the train until sunrise.<br><sub>Claude Code, about 10 minutes</sub></td>
<td width="50%" valign="top"><a href="assets/readme/films/to-do.mp4"><img src="assets/readme/films/to-do.webp" width="100%" alt="A pointer types a task into a to-do list and ticks off another one, and the camera goes close"></a><br><b>To-do app.</b> A real, running web page. The pointer types into it, and the page answers.<br><sub>Claude Code, about 6 minutes</sub></td>
</tr>
</table>

<sub>Made on 25 December 2026 on an ordinary laptop, by Codex with GPT-6.3 Astra and Claude Code with Sonnet 5.6, both at medium effort. The moving pictures are excerpts, the files behind them smaller copies.</sub>

## Why

AI agents can write animation, but they can't watch it the way you do. Too often they set an ease, hope for the best and hand you a video, and all you can do is say "make it smoother" and wait.

Jatraa puts both of you at the same desk. The film is not a video file and not a pile of code. It is a timeline that you see and the agent can measure. Every value has a name, every change is a step, and every step can be taken back.

<p align="center"><img src="assets/readme/nine-frames.webp" width="640" alt="A short film: an eye blinks. The words say: You just blinked. That was nine frames. Your agent can look at each one."></p>

<p align="center"><sub>Also made by an agent, and drawn, animated and exported in Jatraa. It is one of the samples you can take apart.</sub></p>

## Try it in three minutes

You need [Node 24](https://nodejs.org) or newer, and [FFmpeg](https://ffmpeg.org) for exports, clips and imported sound (`sudo apt install ffmpeg`).

```sh
git clone https://github.com/Phantom-Con-Artist/jatraa.git
cd jatraa
npm install
npm start
```

No agent at hand? Open **One frame, then the next** on the start screen, press Space, and drag something.

The first start takes a few minutes, because Electron and a headless Chrome for the renderer are fetched once. After that Jatraa works offline. There is no account, no cloud and no telemetry.

## Connect your agent

Run one line in the `jatraa` folder, then start a new session of your agent.

**Claude Code**

```sh
claude mcp add --scope user jatraa -- node "$PWD/src/cli.ts" mcp
```

**Codex**

```sh
codex mcp add jatraa -- node "$PWD/src/cli.ts" mcp
```

**VS Code, Cursor, Gemini CLI, opencode, Claude Desktop, Zed and others**

Press **Connect an agent** in the window. It shows what to paste for each of them, with the right path already in it, and tells you when the agent has arrived. In a terminal, `node src/cli.ts connect` prints the same.

<p align="center"><img src="assets/readme/ui-connect.webp" width="560" alt="The dialog Connect an agent, with a list of agents and a command to copy"></p>

Now ask for something:

> Use Jatraa to make a 10 second film that introduces my project. One idea, bold type, one move nobody expects, and sound on the hit. Show me stills before you animate.

Or let your agent do the whole setup:

> Clone https://github.com/Phantom-Con-Artist/jatraa, run npm install, register it as an MCP server for yourself as its README says, start the app with npm start, and tell me when to restart you.

## What makes it different

### You work on the same film, at the same time

Everything an agent does appears in your window the moment it happens, marked in blue. Move a layer yourself and the agent learns about it with its next step. Lock what is yours. Take back any single step, yours or the agent's, even one from an hour ago, and keep the work that came after it.

![The studio with a layer selected: conversation on the left, preview in the middle, values on the right, timeline with frames below](assets/readme/ui-studio.webp)

### Point at it instead of describing it

Press N, draw a box around the thing that bothers you, at the very moment it bothers you, and say what should happen. The agent gets the picture with your mark on it, and a list of the layers underneath.

![A box drawn on the preview, with the words: Let this bar arrive a beat earlier, and softer](assets/readme/ui-point.webp)

### Control down to the single key

Curves you can bend, springs, rules such as `follow(ball.x, 2.5, 0.5)`, text that moves by letter, word or line, morphing paths, masks, depth, a camera with a lens that can follow a layer, frame-by-frame drawings. A line can curl up into a ring and keep its length, and the numbers of a path can be rules, so that a rope always joins the two things it is tied to. 57 ready-made movements turn into ordinary keys, so nothing you use is a black box.

![The curve editor, showing the path of a layer over time](assets/readme/ui-curves.webp)

### The agent gets numbers, not a guess

An agent can look at any frame. More often it doesn't have to, because Jatraa tells it what the motion does:

```text
letter_t
  scale 1.35 → 1×  5000–5433 ms (f150–f163, 433 ms), fast in and slow to rest;
  fastest 4.583×/s at 5050; goes 15.2% too far; turns round 2×
```

It can also say what has to be true, and Jatraa tries that on every frame:

```text
holds  line.top > name.bottom + 20: true from 12400 to 14000 ms, on 49 frames
holds  name.left > mark_right.right: true from 12200 to 14900 ms, on 82 frames
```

Before a film counts as finished, a check plays every frame and reports words that are cut off, too pale or gone too soon, flashing, dead air, stiff motion and missing fonts.

### Real websites and interfaces, taken apart

Put a website, a piece of HTML, a React component or a GSAP, Lottie, Three.js or Remotion animation on the timeline. It stays live, runs by the film's clock and is sharp however close the camera goes. Its parts are layers: click a button in the preview to take hold of it, pull it out of the page, tilt the cards one after another, change a headline. A pointer clicks, types, scrolls and drags in it, and the page answers as it would to anybody.

An agent sees what is in a page, with a name for every part, and hears at once when something cannot be done:

```text
.cta  button "Get started"  x 586 to 730, y -413 to -365  can be clicked
.grid article.card:nth-of-type(1)  article "Feature 1"  …  one of 6, all: .card

WENT WRONG IN A PAGE
  nothing in the page fits "text=Get startd" at 3000 ms. There are: “Get started”, “Buy”, “Product”
```

A website is fetched once and kept with the film, so it looks the same next year, without a network, cookie banners or trackers.

### Footage, colour and sound on the same timeline

Cut clips on tracks: trim, ripple, roll, slip, slide, split. Change their speed with ramps, play them backwards, hold a picture, and let one become the next in 15 ways. Grade with wheels, curves and masks while scopes show what is really there, and pick a single colour to change only that one. Every sound track has a fader, a meter and effects, from an equalizer you pull into shape to noise reduction, and 22 ready-made treatments such as *clear voice*, *next door* or *telephone*.

All of it is ordinary layers and keys. A title can follow a clip, an ease can bend a speed ramp, and an agent can do everything a person can.

### A picture that holds up

Light is added up as light, in 16-bit float. Fast things blur because the shutter is open for half a frame, not because somebody put a filter on them. The preview and the export run the same code, so what you see is what you get.

![Colour looks, each shown on the frame of the film](assets/readme/ui-looks.webp)

### It comes with taste

24 colour looks, 22 sound treatments, 24 typefaces, all 348 colour combinations of Sanzo Wada, and 33 craft guides on kinetic type, light, transitions, rhythm and sound. The agent reads them when it needs them. Whooshes, impacts and ticks are made on the spot, so there is no sample to license.

## The eleven tools an agent gets

| Tool | What for |
|---|---|
| `film` | Start or open a film, and see what is in it |
| `edit` | Change anything, as one step that works completely or not at all |
| `look` | Single frames, sheets of moments, close-ups, before and after |
| `measure` | Positions, motion, distances, colours, change from frame to frame, sound, and what is in a web page |
| `check` | Find faults on every frame and try what the agent expects |
| `library` | Movements, looks, sound treatments, palettes, eases and craft guides |
| `media` | Bring in pictures, clips, sounds, fonts and LUTs |
| `color` | Read log footage, take on the colours of a reference, roll off highlights, save a look as a LUT |
| `history` | Take back a step, keep a version, go back to one |
| `export` | MP4, H.265, AV1, ProRes 4444, WebM, GIF, WebP, PNG frames, WAV |
| `talk` | Say, ask, and take on what you asked for |

While the window is closed, agents work with the same tools on their own.

## Jatraa and HyperFrames

[HyperFrames](https://github.com/heygen-com/hyperframes) by HeyGen is the best-known open-source tool in this field, and it is good. The two start from opposite ends: in HyperFrames a video is a web page, in Jatraa it is a timeline.

| | Jatraa | HyperFrames |
|---|---|---|
| **A film is** | Data. Every layer, key and effect has an address, such as `title.glow.radius` | HTML, CSS and JavaScript, animated with libraries such as GSAP |
| **An agent works by** | Calling eleven MCP tools. Each call is checked and becomes one step in the open window | Writing code, guided by skills and a command line that can also edit the timeline. In some browsers, through Studio's own tools |
| **After a change it learns** | Where every changed layer is now, in pixels | What a separate check or snapshot shows |
| **Motion as numbers** | Speed, overshoot, landing time and distances of any layer, without rendering | The keyframes found in the code, and onion-skin pictures. From a rendered video also start, duration, overshoot and closest ease, one element at a time |
| **Own conditions** | Any comparison you can write, on every frame | Four kinds of motion assertions, plus layout and contrast checks |
| **Undo** | Any single step by anyone, keeping what came later, unless the same thing has changed since | In order, a whole agent run, or any single recorded step. It works on whole files: if a file has changed since, you choose whether to overwrite the newer edits |
| **Motion blur** | The whole frame through a 180° shutter, on by default | Per moving element, opt-in |
| **Drawing** | Its own compositor: linear light, 16-bit float | Chrome draws the page |
| **Point at a moment and ask** | Yes | Yes |
| **Web pages, Lottie, Three.js** | As layers: their parts can be moved one by one, and a pointer can use them | Yes, a video is a web page |
| **Cutting footage** | On tracks, by hand or by an agent, with speed ramps, transitions, scopes and a mixer | On a timeline, by an agent, or by cutting words in the transcript, with speed ramps and transitions |
| **Ready-made pieces** | 57 movements, 24 colour looks, 22 sound treatments | About 450 blocks and components |
| **Captions, voices** | Not yet | Yes |
| **HDR, cloud rendering** | Not yet | Yes |
| **Runs on** | Linux so far | macOS, Windows and Linux |
| **Age** | New, changing every week | Public since spring 2026, new releases almost daily, a very large community |
| **License** | MIT | Apache 2.0 |

**Take HyperFrames** if you think in HTML, need captions or voices, work on a Mac or Windows, or render at scale.<br>
**Take Jatraa** if you care about the motion itself, and want you and your agent to shape it on one timeline, down to the single key.

<sub>Compared with the documentation of HyperFrames 0.10.71 on 25 December 2026. Something outdated or unfair? Please open an issue. Jatraa is not affiliated with HeyGen.</sub>

## Status

**Jatraa is under active development.** Expect rough edges and changes from week to week. It has been developed and tested on Linux. macOS and Windows should be close, but nobody has tried them yet, so reports are very welcome.

On 25 December 2026, Codex and Claude Code made 21 test films with it, from a simple lower third to a trailer cut from real footage. Each came out as a finished file. Most of what the agents stumbled over on the way has been repaired since.

| | |
|---|---|
| **Works today** | The studio window, live work with agents, curves, text, shapes, pictures, video, frame-by-frame drawings, shaders, masks and cameras, 23 effects, made and imported sound, nine export formats, undo of any step, checks |
| **New, and less tried** | Pixel motion: pictures and halftones that move because their colours run through still pixels, in 25 styles. Outlines that bend, paths with rules, a camera that follows. Web pages as layers: websites, HTML, React, GSAP, Lottie, Three.js and Remotion, with their parts, clicks and typing. Editing video: tracks and trimming, speed ramps, 15 transitions, 10-bit footage, colour wheels, curves, masks and scopes, a mixer with meters and 11 sound effects. Colour management with OpenColorIO: camera log footage, matching a reference, film-like highlights with ACES 2.0, `.cube` export (run `npm run tools` once to fetch it) |
| **Next, experimental** | Detailed pictures drawn by code, without an AI image model: first faces, then buildings. [More below](#next-detailed-pictures-drawn-by-code) |
| **After that** | Recording a voice, captions |
| **Planned** | Tracking and stabilising, multicam, proxies for heavy footage, EXR and TIFF export, a palette engine, dynamic grids, 3D without Blender, cutting to the beat, installers |

Films are plain JSON files in a folder of your own. Keep them in Git if you like.

### Next: detailed pictures drawn by code

> **This is an experiment: expect rough edges.** It is not in Jatraa yet, so you can't try it today. The pictures below are what the prototype really draws, flaws included. It may take a different shape, or not work out as hoped.

The aim is a detailed face or building that an agent constructs and lights with code instead of asking an AI image model for it. Because it is built and not guessed, the same person should stay the same in every frame while you change the light, the hair or the expression.

<a href="assets/readme/portrait.webp"><img src="assets/readme/portrait-stages.webp" width="100%" alt="Four stages of a portrait drawn by code: a bare head with skin and wrinkles, the head with a white beard, a head with a knitted red hat and a blue collar, and an old man with hat, beard and collar"></a>

<p align="center"><sub>Four stages of the prototype, drawn by code on a laptop on 25 December 2026. An invented person. Click for the latest picture in full size.</sub></p>

- **So far:** four [research reports](docs/research/) on [faces](docs/research/drawing-faces.md), [places](docs/research/drawing-places.md), [techniques](docs/research/drawing-techniques.md) and [procedure](docs/research/drawing-procedure.md), and a first prototype outside the app. It draws one still portrait with 38,000 single hairs and a hat knitted from yarn, in about six seconds on a laptop. The skin still looks waxy, and the shoulders still poke out beside the collar. The basic shape of the head comes from [GNM](https://github.com/google/GNM), Google's open 3D head model, which was learned from data.
- **Next:** better skin, then the portrait as a layer with controls for face, age, hair, light and expression. The test is a short film in which the same person turns their head and smiles.
- **After that:** buildings and streets. For these there is only research so far.

## Also inside: an eye for web animation

Jatraa began as a way to let agents see animation on web pages: it stops time at any microsecond and describes what moves, when and how. That part is still there. [Read about it](docs/web-pages.md).

## How it fits together

| Folder | What it does |
|---|---|
| `src/film/` | The film engine: format, edit language, undo, moves, measuring, checks |
| `src/film/draw/` | The compositor in WebGL 2, shared by the window and the export |
| `src/film/web/` | Live web pages: their clock, their parts, the hand that uses them |
| `src/film/sound/` | Making, mixing and measuring sound |
| `src/film/library/` | Movements, looks, palettes and craft guides |
| `src/app/` | The desktop app: Electron and React |
| `docs/research/` | The research behind the design |

`npm test` runs everything, including the real window, without showing it on Linux. `npm run package` makes a `.deb` for Debian, Ubuntu and Linux Mint.

## Take part

Try it, break it, and [open an issue](https://github.com/Phantom-Con-Artist/jatraa/issues). A film that went wrong is as useful as a stack trace. [CONTRIBUTING.md](CONTRIBUTING.md) tells how to get started with the code.

If you like where this is going, a star helps others find it.

## License

[MIT](LICENSE). What Jatraa builds on is listed in [NOTICES.md](NOTICES.md).
