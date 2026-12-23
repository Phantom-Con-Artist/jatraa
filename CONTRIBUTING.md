# Contributing

Thank you for looking under the hood. Jatraa changes quickly, so for anything larger than a fix, please open an issue first and say what you have in mind.

## Set up

```sh
git clone https://github.com/Phantom-Con-Artist/jatraa.git
cd jatraa
npm install
npm start
```

You need Node 24 or newer, FFmpeg and ImageMagick (`sudo apt install ffmpeg imagemagick`).

## Before you send a change

```sh
npm run typecheck
npm test
```

The tests draw real frames and open the real window, so they take a few minutes. One file at a time is quicker: `node --test test/film-edit.test.ts`.

## Good to know

- Node runs the TypeScript files as they are. Only the window is bundled, with `npm run build`. Run that after changes in `src/film/draw/`, `src/film/scene.ts`, the fonts or `src/app/ui/`.
- Everything a layer can do stands in one table, `src/film/format.ts`. Checking, drawing, the inspector and the agent's reference all read it, so a new property belongs there first.
- Whatever an agent can do, a person can do by hand, and the other way round.
- An edit works completely or not at all, and it can always be taken back.
- Errors are read by agents. Say what is wrong and what to write instead.
- Comments and texts are in plain words.

## Reporting a problem

Say what you did, what happened and what you expected, with your system and `node --version`. If a film shows the problem, attach its `film.json`. It is plain text, so have a look that nothing private is in it.
