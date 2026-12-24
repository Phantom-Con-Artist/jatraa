# Notices

Jatraa is under the [MIT License](LICENSE). It contains or uses the following work of others.

## In the library
- **Craft guides and collections** (directions, joins, camera moves, light set-ups, physics, sound): from [Unparalleled Motion Design](https://github.com/Phantom-Con-Artist/unparalleled-motion-design), MIT License, by the author of Jatraa.
- **Colour combinations of Sanzo Wada** (*Haishoku Sōkan*, 1933 and 1934): dataset by Matt DesLauriers, MIT License, © 2020. Its source is the digitised edition by Dain M. Blodorn Kim.
- **Colour names**: results of the [xkcd colour survey](https://xkcd.com/color/rgb/), CC0.

## Fonts
All fonts come through [Fontsource](https://fontsource.org) under the SIL Open Font License 1.1, except Permanent Marker, which is under the Apache License 2.0. The licence of each lies next to its files.

## Packages
| Package | Licence |
|---|---|
| Model Context Protocol SDK, zod, React, esbuild | MIT |
| puppeteer-core, @puppeteer/browsers | Apache-2.0 |
| Electron | MIT, with Chromium and Node.js under their own licences |

React and esbuild also turn components in web layers into pages. Packages that a page of yours uses, such as GSAP, Lottie, Three.js or Remotion, do not come with Jatraa. They are fetched for your film and keep their own licences; Remotion asks larger companies for a paid one.

## Programs
Jatraa starts these as separate programs. It does not contain their code.
| Program | Licence |
|---|---|
| FFmpeg and ffprobe | GPL-3.0-or-later or LGPL-2.1-or-later, depending on the build |
| ImageMagick | ImageMagick License, similar to Apache-2.0 |
| OpenColorIO, with the ACES transforms built into it (optional, fetched by `npm run tools`) | BSD-3-Clause |
| OpenImageIO (optional, fetched by `npm run tools`) | Apache-2.0 |
| Google Chrome or Chromium | their own terms |
