import { readdirSync, readFileSync } from 'node:fs';
import { closest } from '../check-value.ts';
import { rand } from '../expr.ts';
import { difference } from '../palette.ts';
import { otherwise, page, PAGE_NOTES, property, words } from './reference.ts';

/** Guides and collections: craft that cannot be read from the editor's tables. */
const HERE = new URL('./', import.meta.url);
const text = (path: string) => readFileSync(new URL(path, HERE), 'utf8');
const once = <T>(make: () => T) => { let made: { value: T } | null = null; return () => (made ??= { value: make() }).value; };

/** The first ones were written for Jatraa; the others are the craft guides of Unparalleled Motion Design. */
const ABOUT: Record<string, string> = { start: 'the edit language in two pages: read this first', procedure: 'from an idea to a finished film, in eleven steps', cutting: 'from raw clips to a finished cut, on tracks', drawing: 'characters, faces and frame by frame', rigs: 'rules, one number that drives many things, copies, mattes, bent time, depth', person: 'working with the person who has the film open', checking: 'which look, measure and check answers which question',
  storyboard: 'from a claim to shots, markers and a score, kept in the film’s plan', 'brand-kit': 'films about a real product or company: finding and keeping its true look',
  direction: 'choosing a direction that only this subject could have', 'look-development': 'finding the one picture a film is remembered for', 'craft-devices': 'devices that hold a film together: grounds, motifs, density, endings',
  composition: 'placing things in the frame, for each shot', 'negative-space': 'room and silence: what to take away', color: 'choosing colours and giving them roles', 'kinetic-type': 'how words move, and when they should not', 'logo-and-pattern': 'logo stings, end cards and screens without words',
  cinematography: 'camera moves, lenses and product shots, and what they say', 'shots-and-time': 'sizes and angles, slow motion, build-ups', light: 'what light means and how to build it', 'lighting-setups': '21 set-ups, and what to do when a render looks flat',
  'motion-physics': 'weight, settling and drift: when motion looks weightless or stiff', 'motion-tokens': 'a small set of eases and lengths instead of new numbers each time', transitions: 'joins that carry something from one shot to the next', editing: 'where to cut and why', 'beat-sync': 'what in a sound asks for what in the picture', sound: 'risers, whooshes, impacts, music and silence',
  grade: 'how colour changes through a film, and finishing it', 'pixel-motion': 'pixel art and halftones that move by their colours alone: colour cycling, day into night, loops', 'web-pages': 'websites, interfaces, charts and React as layers: what is in them, moving their parts, using them with a pointer', footage: 'working with filmed clips', showreel: 'cutting many pieces of work into one reel', bans: 'what makes a film look cheap or generated, with the reason' };
export const guides = once((): Array<{ name: string; about: string }> => {
  const names = readdirSync(new URL('guides/', HERE)).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
  return [...Object.keys(ABOUT).filter((n) => names.includes(n)), ...names.filter((n) => !(n in ABOUT))].map((name) => ({ name, about: ABOUT[name] ?? '' }));
});
export const guide = (name: string): string | null => (guides().some((g) => g.name === name) ? text(`guides/${name}.md`) : null);

type Item = { id: string; name: string } & Record<string, unknown>;
const NOTES = { directions: 'ideas for a whole film', joins: 'ways from one shot to the next', camera: 'camera moves, lenses and product shots, with what each says', lights: 'light set-ups', physics: 'how things move, by what they are made of', sound: 'kinds of sound design' } as const;
type Collection = keyof typeof NOTES;
const collection = (name: Collection): Item[] => cache[name]();
const cache = Object.fromEntries(Object.keys(NOTES).map((name) => [name, once(() => JSON.parse(text(`data/${name}.json`)) as Item[])])) as Record<Collection, () => Item[]>;

/** Joins that a ready-made move does, or comes close to. */
const DONE_BY: Record<string, string> = { 'whip-pan-pair': 'whip', 'push-through-type': 'through', 'impossible-camera-pass': 'through', 'iris-ground-flip': 'iris', 'ink-bleed': 'bleed', 'focus-pull': 'defocus', 'rack-focus': 'rack', 'crash-zoom': 'crash', 'foreground-arrival': 'slide over', 'object-wipe': 'block', 'light-sweep-wipe': 'sweep', 'board-pan': 'push over', 'push-in': 'push', 'pull-out': 'pull', truck: 'pan', arc: 'circle', 'whip-pan': 'whip', 'one-way-drift': 'drift' };
const LABELS: Record<string, string> = { fits: 'Fits', tones: 'Tones', needs: 'Needs', idea: 'Idea', blueprint: 'Blueprint', joins: 'Joins', sound: 'Sound', physics: 'Physics', camera: 'Camera', light: 'Light', risk: 'The risk', disagrees: 'Against the usual', how: 'How', payoff: 'What it does', energy: 'Energy', note: 'Mind', says: 'Says', use: 'Use for', avoid: 'Avoid', drive: 'How', ratio: 'Key to fill', ground: 'Ground', materials: 'Good on', lights: 'Lights', family: 'Carried by', kind: 'Kind' };
function writeItem(item: Item): string {
  const { id, name, frames, ...rest } = item;
  const value = (v: unknown): string => (Array.isArray(v) ? v.map(value).join(typeof v[0] === 'object' ? '\n    ' : ', ') : typeof v === 'object' && v !== null ? Object.entries(v).map(([k, x]) => `${k} ${String(x)}`).join(', ') : String(v));
  const long = Array.isArray(frames) ? `\n  Length: ${frames.map((f: number) => Math.round((f / 30) * 1000)).join(' to ')} ms` : '';
  return `${name} (${id})${long}\n${Object.entries(rest).filter(([, v]) => !(Array.isArray(v) && !v.length)).map(([key, v]) => `  ${LABELS[key] ?? key}: ${value(v)}`).join('\n')}${DONE_BY[id] ? `\n  Ready-made here: {"move": "${DONE_BY[id]}"}, see library "${DONE_BY[id]}"` : ''}`;
}
const oneLine = (item: Item) => `  ${item.id}  ${String(item.payoff ?? item.says ?? item.idea ?? item.how ?? '').slice(0, 150)}`;

const items = once(() => (Object.keys(NOTES) as Collection[]).flatMap((name) => collection(name).map((item) => ({ from: name, item }))));

/** The table of contents. */
export function contents(): string {
  return [
    'Reference', ...PAGE_NOTES.map(([name, about]) => `  ${name}  ${about}`), '  text, shape, …, glow, grade, …, rise, whip, …  any layer type, effect or move by its name', '',
    'Guides', ...guides().map(({ name, about }) => `  ${name}  ${about}`), '',
    'Collections', ...Object.entries(NOTES).map(([name, about]) => `  ${name}  ${about} (${collection(name as Collection).length})`), '',
    'Also: "search": "words", "deal" three directions for a film, "palette" for colours.',
  ].join('\n');
}

/** What the library has under a word. */
export function lookUp(word: string): string {
  const name = word.trim().toLowerCase();
  const exact = page(name) ?? guide(name) ?? (name === 'contents' ? contents() : null);
  // Some words are both a page and a collection or a guide.
  const list = name in NOTES ? `${name}: ${NOTES[name as Collection]}\n${collection(name as Collection).map(oneLine).join('\n')}\nlibrary "<name>" tells all about one.` : null;
  const extra = guide(name) && page(name) ? `\n\nGuide\n${guide(name)}` : '';
  if (exact || list) return [exact ? `${exact}${extra}` : '', list].filter(Boolean).join('\n\n');
  const found = items().filter(({ item }) => item.id === name || item.name.toLowerCase() === name);
  if (found.length) return found.map(({ from, item }) => `${from}: ${writeItem(item)}`).join('\n\n');
  const other = otherwise(name);
  if (other) return page(other)!;
  const own = property(name);
  if (own) return own;
  const hits = search(word);
  if (hits.length) return `There is no page “${word}”. Found for it:\n${hits.join('\n')}`;
  const near = closest(name, [...words().map(([w]) => w), ...guides().map((g) => g.name), ...items().map(({ item }) => item.id)]);
  throw new Error(`The library has nothing about “${word}”.${near ? ` Did you mean “${near}”?` : ''} Without a word it lists what there is`);
}

/** Pages, guides, moves and collection entries that speak of the words, best of all of those that few others speak of. */
export function search(query: string, most = 14): string[] {
  const wanted = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2).map((w) => w.replace(/(ing|ed|ly|es|s)$/, ''));
  if (!wanted.length) return [];
  const all = [
    ...words().map(([name, about]) => ({ line: `  ${name}  ${about}`, name, body: about })),
    ...guides().map(({ name, about }) => ({ line: `  ${name}  guide: ${about}`, name, body: guide(name)! })),
    ...items().map(({ from, item }) => ({ line: `  ${item.id}  ${from}: ${oneLine(item).trim().slice(item.id.length).trim()}`, name: `${item.id} ${item.name}`, body: Object.values(item).flat().join(' ') })),
  ];
  const found = all.map((entry) => {
    const [name, line, body] = [entry.name, entry.line, entry.body].map((t) => t.toLowerCase());
    const parts = name!.split(/[^\p{L}\p{N}]+/u);
    return { line: entry.line, by: wanted.map((w) => (parts.some((p) => p === w || p.replace(/(ing|ed|ly|es|s)$/, '') === w) ? 8 : name!.includes(w) ? 5 : line!.includes(w) ? 3 : body!.includes(w) ? 1 : 0)) };
  });
  const rare = wanted.map((_, i) => Math.log((all.length + 1) / (1 + found.filter(({ by }) => by[i]).length)));
  const scored = found.map(({ line, by }) => ({ line, score: by.reduce<number>((sum, points, i) => sum + points * rare[i]!, 0) * Math.sqrt(by.filter(Boolean).length / wanted.length) }));
  const best = Math.max(...scored.map((e) => e.score));
  return scored.filter((e) => e.score > 2 && e.score > best * 0.15).sort((a, b) => b.score - a.score).slice(0, most).map((e) => e.line);
}

/** Kinds of film there are directions for, the most usual first. */
export const kinds = once((): string[] => { const count = new Map<string, number>(); for (const d of collection('directions')) for (const kind of d.fits as string[]) count.set(kind, (count.get(kind) ?? 0) + 1); return [...count].sort((a, b) => b[1] - a[1]).map(([kind]) => kind); });

/** Deals directions, so that the choice is among researched ideas and not the first one that comes to mind. */
export function deal({ fits, tones, count = 3, seed = Date.now() % 100_000, not = [] }: { fits?: string; tones?: string[]; count?: number; seed?: number; not?: string[] }): string {
  const all = collection('directions');
  const has = (value: unknown, word: string) => (value as string[]).includes(word);
  const parts = (text: string) => text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  const kind = fits && (kinds().find((k) => k === fits.toLowerCase()) ?? kinds().find((k) => parts(k).some((w) => parts(fits).includes(w))));
  const suited = all.filter((d) => !not.includes(d.id) && (!kind || has(d.fits, kind)) && (!tones?.length || tones.some((t) => has(d.tones, t))));
  const pool = suited.length >= count ? suited : all.filter((d) => !not.includes(d.id));
  const dealt = [...pool].map((d, i) => ({ d, at: rand(i, seed) })).sort((a, b) => a.at - b.at).slice(0, count).map(({ d }) => d);
  return `Seed ${seed}${fits && !kind ? `. There is no kind “${fits}” (there are ${kinds().join(', ')}), so these come from all` : suited.length < count ? '. Too few fit, so these come from all' : ''}. Weigh them against the brief, or take another seed. Adapt the blueprint, do not copy it.\n\n${dealt.map(writeItem).join('\n\n')}`;
}

// Colours by other people

const wada = once(() => JSON.parse(text('data/wada.json')) as { colors: Array<[string, string]>; combinations: number[][] });
/** One of Sanzo Wada's combinations, counted from 1 as in his book. */
export function combination(number: number): Array<{ name: string; hex: string }> {
  const found = wada().combinations[number - 1];
  if (!found) throw new Error(`Wada’s book has the combinations 1 to ${wada().combinations.length}`);
  return found.map((i) => { const [name, hex] = wada().colors[i]!; return { name, hex }; });
}
/** The combinations that hold a colour close to this one, the closest first. */
export function combinationsNear(color: string, most = 8): Array<{ number: number; colors: Array<{ name: string; hex: string }>; off: number }> {
  return wada().combinations.map((list, i) => ({ number: i + 1, off: Math.min(...list.map((c) => difference(color, wada().colors[c]![1]))) })).sort((a, b) => a.off - b.off).slice(0, most).map(({ number, off }) => ({ number, off, colors: combination(number) }));
}
const known = once(() => JSON.parse(text('data/names.json')) as Array<[string, string]>);
/** The everyday name of a colour. */
export function nameOf(color: string): string { let [best, off] = ['', Infinity]; for (const [name, hex] of known()) { const d = difference(color, hex); if (d < off) [best, off] = [name, d]; } return best; }
