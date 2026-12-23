import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Brings the craft guides and collections of the Unparalleled Motion Design skill (MIT, by the
 * author of Jatraa) into Jatraa's library: node scripts/guides.ts <folder of the skill>.
 * Where a guide names one of the skill's scripts, it names what does that job here instead.
 */
const from = resolve(process.argv[2] ?? '../unparalleled-motion-design');
const to = fileURLToPath(new URL('../src/film/library/', import.meta.url));

const GUIDES = ['bans', 'beat-sync', 'cinematography', 'color', 'composition', 'craft-devices', 'direction', 'editing', 'footage', 'grade', 'kinetic-type', 'light', 'lighting-setups', 'logo-and-pattern', 'look-development', 'motion-physics', 'motion-tokens', 'negative-space', 'shots-and-time', 'showreel', 'sound', 'transitions'];

const SCRIPTS: Array<[RegExp, string]> = [
  [/contact-sheet\.mjs --squint/, 'look with a small width'], [/contact-sheet\.mjs --safe/, 'look with show: ["safe"]'], [/contact-sheet\.mjs/, 'look'],
  [/motion-energy\.mjs|motion-pulses\.mjs|join-profile\.mjs|shot-lengths\.mjs/, 'measure change'],
  [/cue_map\.py|voice-check\.mjs|cue-check\.mjs/, 'measure sound'],
  [/palette-library\.mjs/, 'library palette'], [/draw\.mjs/, 'library deal'], [/grade\.mjs read/, 'measure color'], [/grade\.mjs/, 'library "looks"'],
  [/deliver-check\.mjs/, 'the report of export'], [/sound-kit\.mjs/, 'a sound layer with make'], [/brand\.mjs/, 'the film’s brand rules'], [/probe\.mjs/, 'media'],
  [/analyze-boxes\.mjs|curve-audit\.mjs|flash-check\.mjs|lint-determinism\.mjs|slideshow-check\.mjs|report\.mjs|done-gate\.mjs|contrast\.mjs|storyboard\.mjs/, 'check'],
];
/** Sentences that only make sense with the skill's own way of building. */
const SENTENCES: Array<[RegExp, string]> = [
  [/^- Encoder: .*\n/m, ''],
  [/`python tools\/cue_map\.py <audio of the film>` and /, ''],
  [/; in Remotion use the motion-blur package[^.]*\./, '. Jatraa does this by itself; film.shutter sets the angle.'],
  [/ Remotion recipes exist for many: [^.\n]*\./, ' library "joins" says how each is done here.'],
  [/ Remotion's default \(damping 10\) bounces \[D\]; never ship it unreviewed\./, ''],
  [/## `style\.json`[\s\S]*?(?=## Starting values)/, '## The tokens here\nThe named eases are the tokens: `settle` for what arrives, `travel` for what crosses the frame, `drive` for heavy things, `fall` for what drops, `linear` only for a constant rate, `spring(1)` for a settle without bounce, `spring(0.6)` for a snap. Choose three or four for a film, write them into the plan, and give every element a role and a token.\n\n'],
];
/** Then what still speaks of the skill's files, once its scripts have their names from here. */
const AFTER: Array<[RegExp, string]> = [
  // When to read a guide stands in the table of contents. What the marks mean stands here instead.
  [/^Use when: .*$/m, 'Marks: [D] from documentation, [P] from a paper, [O] seen in finished films, [B] common practice, [V] a vendor says so, [I] a value to start from and to try.'],
  [/ \[V: HyperFrames doctrine\]/, ' [V]'],
  [/Write `direction\.md` before any code, inside/, 'Write the direction into the film’s `plan` before the first layer, inside'],
  [/\(record in `direction\.md`\)/, '(it belongs into the film’s `plan`)'], [/in `direction\.md`/g, 'in the film’s `plan`'],
  [/\(`assets\.md`\)/, ''], [/in `assets\.md`/g, 'as the `note` of the file, with `media`'], [/`assets\.md` (BLOCKED|provenance)/g, 'the notes of the media'],
  [/Record in `style\.json`:/, 'Keep them as film values, with one name for each role:'],
  [/Take the landing times from `score\.json`\. /, 'Give the landing as a marker, `"lands": "drop"`. '],
  [/`a sound layer with make` builds effects from a short score: ([^.]*?), each with `at` \(the second it \*\*lands\*\*\), `db`, `weight` \(0 light, 1 heavy\), `length`, `pan`\. It sets the final loudness and lets music dip under hits\./, 'A sound layer with `make` builds effects: $1, each with `lands` (the moment it is loudest), `gain`, `weight` (0 light, 1 heavy), `length`, `pan`. `duck` on the music lets it dip under voice and hits, and `export` sets the final loudness.'],
  [/; the defaults live in a separate program/, ''],
  [/^Convert once with `round\(seconds \* fps\)`[\s\S]*?next to the map\.$/m, 'Set markers from what `measure` hears (`what: "sound"`), and land everything on them by name: `land` for layers, `lands` for made sounds. Times stay exact to the thousandth of a millisecond, so nothing drifts. With a clip or a song that starts later or `skip`s its beginning, measure its layer, not the file: then the times are those of the film.'],
  [/ \(`--half` for half beats\)/, ''], [/After rendering, map the \*\*final mix\*\* and run `measure sound`\. It gives[^\n]*/, 'When the film is cut, compare `measure change` (where the picture jumps) with the beats and hits: which big landings does no cut meet, and does it cut on every beat?'],
  [/`library deal` lists 21 setups; `--light[^\n]*?builds one\. [^\n]*/, 'library "lights" lists 21 set-ups, and each by its name tells its lights and what it is good for.'],
  [/^`library\/recipes\/studio\.tsx`: [\s\S]*?(?=\n\n)/m, 'Glowing things need a pale core and a coloured rim: `glow` with a tint, and light on what stands next to them. Sink things a little into the ground, and darken where they touch it, or they float [O].'],
  [/behind the `studio\.tsx` recipe/, 'of these set-ups'],
  [/ is done here\.\.\/library\/recipes\/README\.md\)\./, ' is done here.'],
  [/ \(`zoom\(\)` in the recipe kit\)/, ' (the camera’s `zoom` does)'],
  [/the direction sheet deals a setup from the direction's own list\.?/gi, ''],
  [/ \[I from another library; check `measureSpring`\]/, ' [I]. Here `spring(1)` never overshoots, `spring(0.6)` a little, `spring(0.3)` for long'],
  [/ \((?:in |before |after )?[Ss]teps? \d[^)]*\)/g, ''],
];
const here = (script: string) => SCRIPTS.find(([pattern]) => pattern.test(script))?.[1] ?? null;

function adapt(text: string): string {
  // Blocks that only run scripts go; the words around them stay.
  let out = SENTENCES.reduce((all, [pattern, words]) => all.replace(pattern, words), text);
  out = out.replace(/```\w*\n([\s\S]*?)```\n?/g, (block, body: string) => (/^(node|uv|python3?) /m.test(body) ? '' : block));
  out = out.replace(/`(?:node )?tools\/([^`]+)`/g, (_, script: string) => { const name = here(script); return name ? `\`${name}\`` : 'a separate program'; });
  out = out.replace(/\[([^\]]+)\]\((?:\.\.\/)?(?:references\/)?([\w-]+)\.md(?:#[^)]*)?\)/g, (_, words: string, name: string) => (GUIDES.includes(name) ? `${words} (library "${name}")` : words));
  out = out.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  out = out.replace(/`([\w-]+\.mjs[^`]*)`/g, (whole, script: string) => { const name = here(script); return name ? `\`${name}\`` : whole; });
  out = out.replace(/`check` and `check`/g, '`check`').replace(/`(\w[\w ]*)`(?:, `\1`)+/g, '`$1`');
  return `${AFTER.reduce((all, [pattern, words]) => all.replace(pattern, words), out).trim()}\n`;
}

mkdirSync(join(to, 'guides'), { recursive: true });
mkdirSync(join(to, 'data'), { recursive: true });
const left = new Set<string>();
for (const name of GUIDES) {
  const text = adapt(readFileSync(join(from, 'references', `${name}.md`), 'utf8'));
  for (const [found] of text.matchAll(/tools\/[\w.-]+|\b[\w-]+\.mjs|npx [\w-]+/g)) left.add(`${name}: ${found}`);
  writeFileSync(join(to, 'guides', `${name}.md`), text);
}
for (const [file, list] of [['directions', 'directions'], ['joins', 'joins'], ['camera', 'camera'], ['lights', 'lights'], ['physics', 'physics'], ['sound', 'sound']] as const) {
  const all = (JSON.parse(readFileSync(join(from, 'library', `${file}.json`), 'utf8')) as Record<string, Array<Record<string, unknown>>>)[list]!;
  const kept = all.map((one) => Object.fromEntries(Object.entries(one).filter(([key, value]) => !['tier', 'seenIn', 'recipe', 'source'].includes(key) && value !== null && value !== '')));
  writeFileSync(join(to, 'data', `${file}.json`), `[\n${kept.map((one) => ` ${JSON.stringify(one)}`).join(',\n')}\n]\n`);
}
// Sanzo Wada's combinations as colour numbers, and the names people give to colours. Origins and licences are in NOTICES.md.
const wada = JSON.parse(readFileSync(join(from, 'tools/palettes/wada.json'), 'utf8')) as { colors: Array<{ name: string; hex: string }>; combinations: unknown };
writeFileSync(join(to, 'data', 'wada.json'), `${JSON.stringify({ colors: wada.colors.map(({ name, hex }) => [name, hex]), combinations: wada.combinations })}\n`);
const { names } = JSON.parse(readFileSync(join(from, 'tools/palettes/xkcd.json'), 'utf8')) as { names: Array<[string, string]> };
/** Names one would not say to a client. */
const RUDE = /ugly|puke|poo|vomit|snot|booger|barf|shit|piss|diarrhea|bile|sick|pee\b|nasty/;
writeFileSync(join(to, 'data', 'names.json'), `${JSON.stringify(names.filter(([name]) => !RUDE.test(name)))}\n`);
console.log(`${GUIDES.length} guides and 6 collections${left.size ? `. Still named: ${[...left].join(', ')}` : ''}`);
