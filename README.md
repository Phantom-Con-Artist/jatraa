# Jatraa

Lets AI agents that can't watch video understand and control animation. It runs a page in headless Chrome on a clock that only moves when asked, then reports the motion as text and contact sheets.

Needs Node 24 or newer.

```sh
npm install
npx puppeteer browsers install chrome-headless-shell

node src/cli.ts describe page.html --to 2000
node src/cli.ts sheet page.html --selector '#panel' --at 500,550,600 --click '#open@500'
npm test
```

## Use it from an agent

```sh
claude mcp add jatraa -- node /absolute/path/to/jatraa/src/cli.ts mcp
```

| Tool | Purpose |
|---|---|
| `open` | Load a page with time stopped at 0 |
| `describe` | List what moves, when, how far and with what easing |
| `sheet` | Labelled frames, zoomed on an element or overlaid as a trail |
| `inspect` | Exact values for an element at one moment |
| `act` | Click, hover, type, press or scroll at a chosen time |
| `patch` | Try new timing, easing, keyframes or CSS without editing files |

## How it fits together

| File | Role |
|---|---|
| `src/timeline.ts` | The motion format. Times are integer microseconds. |
| `src/capture.ts` | What any motion source must provide |
| `src/browser.ts`, `src/clock.ts` | The browser source and the clock inside the page |
| `src/analyze.ts`, `src/easing.ts` | Turn per-frame values into named moves |
| `src/sheet.ts`, `src/describe.ts` | Output for the agent |
| `src/mcp.ts`, `src/cli.ts` | Ways in |

## Behaviour to know about

- CSS and Web Animations can be placed at any microsecond. Scripts only draw on frames, as in a real browser, so raise `fps` for finer steps.
- Going back in time reloads the page and repeats the actions.
- Network responses arrive in real time. A page that animates on late data can differ between runs.
- Not controlled or described: `<video>`, iframes, shadow DOM. Canvas and WebGL are controlled but only visible in sheets. `describe` lists these when present.
- Motion of pseudo-elements, clip paths, shadows and SVG path shapes is only described when it is declared in CSS or Web Animations.
