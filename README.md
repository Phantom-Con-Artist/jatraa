# Jatraa

A desktop app in which you and your AI agents work on web animation together. Agents can't watch video, so Jatraa runs the page on a clock that can stop at any moment and gives them the motion as text and still frames. You see the same page, play it, and decide what changes.

![The window, with a page, its timeline, a person's note and an agent's proposal](assets/window.png)

## Start

You need Node 24 or newer. So far Jatraa has only been tried on Linux Mint.

```sh
npm install
npm start
```

The first page takes longer to open, because Jatraa downloads a headless Chrome of its own. **Try the sample** opens a page to practise on, and F1 lists the keyboard shortcuts.

To have Jatraa in the menu like any other program, make an installer for Debian, Ubuntu or Linux Mint. It needs no Node once installed.

```sh
npm run package
sudo apt install ./dist/jatraa_0.2.0_amd64.deb
```

## Connect an agent

For Claude Code, run this once and then start a new session:

```sh
claude mcp add --scope user jatraa -- node /absolute/path/to/jatraa/src/cli.ts mcp
```

**Connect an agent** in the window shows this command with the right path, and the settings for other agents that speak MCP.

While the window is open, agents share its page:

- What an agent changes is a proposal. Only you can accept it.
- Your notes, edits and decisions reach an agent with its next Jatraa call, or at once while it waits for you.
- Jatraa never edits your files. Once you accept a change, the agent puts it in the source and Jatraa checks that the motion matches.
- Motion run by a script can't be changed from outside. Dragging its bar sends agents a request to edit the source instead.

While the window is closed, an agent works alone on a page of its own.

| Tool | What it does for the agent |
|---|---|
| `status` | Tells what is open, what was decided and what the person is looking at |
| `open` | Loads a page with time stopped at 0 |
| `describe` | Lists what moves, when, how far and with what easing |
| `sheet` | Shows labelled frames, zoomed in on an element or laid over each other as a trail |
| `inspect` | Gives exact values for an element at one moment |
| `act` | Clicks, hovers, types, presses or scrolls at a chosen time |
| `patch` | Tries new timing, easing, keyframes or CSS |
| `reload` | Loads the edited source and says how the motion differs |
| `note`, `ask`, `wait` | Write to the person, ask them something, or wait for them |

## Use it from the command line

```sh
node src/cli.ts app page.html
node src/cli.ts describe page.html --to 2000
node src/cli.ts sheet page.html --selector '#panel' --at 500,550,600 --click '#open@500'
```

## Behaviour to know about

- CSS and Web Animations can be placed at any microsecond. Scripts only draw on frames, as in a real browser, so raise the frame rate for finer steps.
- Time stands still while a script waits for the network, for up to 3 seconds at a stretch, so data arrives at the same moment in every run.
- Going back in time loads the page again and repeats the actions.
- Every load is a first visit: nobody is logged in and nothing is stored.
- `<video>`, iframes and shadow DOM are neither controlled nor described. Canvas and WebGL follow the clock, but show up only in frames, not in the description.
- Motion of pseudo-elements, clip paths, shadows and SVG path shapes is described only when CSS or Web Animations declare it.
- Sounds are listed by name and starting time. Jatraa does not listen to them.
- Notes, changes and actions are saved per page and are there again when you open it.

## How it fits together

| File | Role |
|---|---|
| `src/timeline.ts` | The motion format. Times are whole microseconds. |
| `src/capture.ts` | What any source of motion must provide. The browser is the only one so far. |
| `src/browser.ts`, `src/clock.ts` | The browser as a source, and the clock that runs inside the page |
| `src/analyze.ts`, `src/easing.ts` | Turn values per frame into named moves |
| `src/describe.ts`, `src/diff.ts`, `src/sheet.ts` | Motion as text, as differences and as contact sheets |
| `src/session.ts`, `src/feed.ts` | One page shared by a person and agents, with notes, proposals, decisions and undo |
| `src/studio.ts` | Films the page ahead of time, so the window can play and scrub |
| `src/human.ts`, `src/agent.ts` | What each side may do. Only the human's side can accept a change. |
| `src/link.ts`, `src/mcp.ts`, `src/cli.ts` | How agents and the command line get in |
| `src/app/` | The Electron app. `engine.ts` runs the session in its own process and `ui/` is the window. |

`npm test` checks all of it on real pages, including the app itself. On Linux it does so without showing a window.
