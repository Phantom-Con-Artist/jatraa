import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProgramError, run } from '../../programs.ts';
import { closest } from '../check-value.ts';
import { makeCube, readCube, writeCube, type Cube } from '../cube.ts';
import type { Desk, Guest, Step } from '../desk.ts';
import { applyEdits, EditError } from '../edit.ts';
import { isLocal, newFilm, walk, type Effect, type Film, type Layer } from '../format.ts';
import { describeLikeness, likeness, matching, type Likeness } from '../match.ts';
import { moments } from '../outline.ts';
import { pathIn } from '../project.ts';
import type { Rig } from './rig.ts';

/**
 * Colour beyond the film's own sRGB, worked out by OpenColorIO: what cameras record in log, the
 * ACES 2.0 view that lets bright light roll off as on film, and looks from other programs. All of
 * it ends up as .cube files in the film's folder, so that a film needs nothing but itself.
 */
export const RECORDED: Record<string, { name: string; about: string; /** Already looks right, so it is only converted. */ shown?: true }> = {
  'S-Log3': { name: 'S-Log3 S-Gamut3.Cine', about: 'Sony, with S-Gamut3.Cine' },
  'S-Log3 S-Gamut3': { name: 'S-Log3 S-Gamut3', about: 'Sony, with S-Gamut3' },
  'S-Log3 Venice': { name: 'S-Log3 Venice S-Gamut3.Cine', about: 'Sony Venice' },
  LogC4: { name: 'ARRI LogC4', about: 'ARRI Alexa 35 and later' },
  LogC3: { name: 'ARRI LogC3 (EI800)', about: 'ARRI Alexa before the 35' },
  Log3G10: { name: 'Log3G10 REDWideGamutRGB', about: 'RED' },
  'Canon Log 3': { name: 'CanonLog3 CinemaGamut D55', about: 'Canon' },
  'Canon Log 2': { name: 'CanonLog2 CinemaGamut D55', about: 'Canon cinema cameras' },
  'V-Log': { name: 'V-Log V-Gamut', about: 'Panasonic' },
  'D-Log': { name: 'D-Log D-Gamut', about: 'DJI' },
  'Apple Log': { name: 'Apple Log', about: 'iPhone 15 Pro and later' },
  'Apple Log 2': { name: 'Apple Log 2', about: 'iPhone 17 Pro and later' },
  'Blackmagic Film': { name: 'BMDFilm WideGamut Gen5', about: 'Blackmagic, generation 5' },
  'DaVinci Intermediate': { name: 'DaVinci Intermediate WideGamut', about: 'from DaVinci Resolve' },
  ACEScct: { name: 'ACEScct', about: 'from ACES grading' },
  ADX10: { name: 'ADX10', about: 'scanned film negative' },
  'Display P3': { name: 'sRGB Encoded P3-D65', about: 'wide-gamut screens and phones', shown: true },
  'Adobe RGB': { name: 'Gamma 2.2 Encoded AdobeRGB', about: 'photographs', shown: true },
  'Rec. 709 camera': { name: 'Camera Rec.709', about: 'television cameras without log', shown: true },
};
export const VIEWS = { film: 'ACES 2.0 - SDR 100 nits (Rec.709)', plain: 'Un-tone-mapped' } as const;
export type View = keyof typeof VIEWS;

const CONFIG = 'ocio://studio-config-latest';

/** Runs a program that wants to write files, in a folder that is gone afterwards. */
async function aside<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), 'jatraa-colour-'));
  try { return await work(folder); } finally { await rm(folder, { recursive: true, force: true }); }
}

/** A cube from a colour space to the screen. */
export async function bake(from: string, view: View, size = 49): Promise<Cube> {
  return aside(async (folder) => {
    const file = join(folder, 'out.cube');
    await run('ociobakelut', ['--iconfig', CONFIG, '--inputspace', from, '--displayview', 'sRGB - Display', VIEWS[view], '--format', 'iridas_cube', '--cubesize', String(size), file], { seconds: 60 });
    return readCube(await readFile(file, 'utf8'));
  });
}

/** Looks as other programs keep them. They are turned into a .cube when they are added. */
export const OTHER_LUTS = ['.3dl', '.clf', '.ctf', '.csp', '.spi3d', '.spi1d', '.spimtx', '.cub', '.itx', '.look', '.cdl', '.cc', '.ccc', '.icc', '.icm'];
export async function convertLut(path: string): Promise<Cube> {
  return aside(async (folder) => {
    const file = join(folder, 'out.cube');
    const first = /\.(cdl|ccc)$/i.test(path) ? ['--cccid', '0'] : []; // these hold several corrections: take the first
    await run('ociobakelut', [...first, '--lut', path, '--format', 'iridas_cube', '--cubesize', '49', file], { seconds: 60 });
    return readCube(await readFile(file, 'utf8'));
  }).catch((error: Error) => { throw error instanceof ProgramError ? new EditError(`OpenColorIO cannot read this file: ${error.message.split('\n')[0]}`) : error; });
}

/** A picture in linear light, such as an EXR, as a PNG for the screen. Says whether bright light had to be rolled off. */
export async function developPicture(path: string, png: string): Promise<{ view: View }> {
  const { stdout } = await run('oiiotool', ['--stats', path], { seconds: 120 });
  const highest = Math.max(...(/Stats Max:\s*([^\n]+)/.exec(stdout.toString())?.[1]?.match(/-?[\d.]+(e[-+]?\d+)?/gi)?.slice(0, 3).map(Number) ?? [1]));
  const view: View = highest > 1.5 ? 'film' : 'plain';
  await run('oiiotool', ['--colorconfig', CONFIG, path, '--ch', 'R,G,B,A=1.0', '--ociodisplay:from=Linear Rec.709 (sRGB)', 'sRGB - Display', VIEWS[view], '-d', 'uint8', '-o', png], { seconds: 120 });
  return { view };
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);

/** Puts a cube into the film and edits the film with it, all in one step. The same cube is kept once. */
async function useCube(desk: Desk, by: Guest | null, cube: Cube, { name, title, source }: { name: string; title: string; source: string }, what: string, edits: (id: string, film: Film) => unknown[]): Promise<{ id: string; step: Step | null; file: string }> {
  const text = writeCube(cube, title);
  const base = /^[a-z]/.test(slug(name)) ? slug(name) : `lut-${slug(name)}`;
  await mkdir(join(desk.folder, 'media'), { recursive: true });
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    const file = `media/${id}.cube`;
    const path = pathIn(desk.folder, file);
    const known = desk.film.media?.find((m) => m.id === id);
    const there = existsSync(path);
    if ((known && known.file !== file) || (there && (await readFile(path, 'utf8')) !== text)) continue;
    if (!there) await writeFile(path, text);
    const { film } = desk;
    const withFile: Film = film.media?.some((m) => m.id === id) ? film : { ...film, media: [...(film.media ?? []), { id, kind: 'lut', file, source }] };
    const outcome = applyEdits(withFile, edits(id, withFile));
    return { id, file, step: desk.change(by, what, outcome.film, outcome.touched) };
  }
}

const withEffect = (layer: Layer, id: string, effect: Effect | null, first: boolean): Effect[] | null => {
  const rest = (layer.effects ?? []).filter((e) => e.id !== id);
  const next = effect ? (first ? [effect, ...rest] : [...rest, effect]) : rest;
  return next.length ? next : null;
};
const layerOf = (film: Film, id: string): Layer => { const found = [...walk(film.layers)].find(({ layer }) => layer.id === id)?.layer; if (!found) throw new EditError(`There is no layer "${id}"`); return found; };

export function spaceNamed(word: string): string {
  const same = Object.keys(RECORDED).find((k) => k.toLowerCase() === word.toLowerCase() || RECORDED[k]!.name.toLowerCase() === word.toLowerCase());
  if (same) return same;
  const near = closest(word, Object.keys(RECORDED));
  throw new EditError(`"${word}" is no way of recording that Jatraa knows.${near ? ` Did you mean "${near}"?` : ''} There are ${Object.entries(RECORDED).map(([k, { about }]) => `${k} (${about})`).join(', ')}`);
}

/** Says how clips or pictures were recorded, so that they show the way they were meant. Null means they are ordinary. */
export async function setRecorded(desk: Desk, by: Guest | null, ids: string[], as: string | null, view?: View): Promise<{ step: Step | null; lines: string[] }> {
  for (const id of ids) if (!['image', 'video'].includes(layerOf(desk.film, id).type)) throw new EditError(`${id} is a ${layerOf(desk.film, id).type} layer. Only pictures and clips are recorded`);
  if (as === null) {
    const { step } = desk.edit(by, ids.map((id) => ({ set: id, effects: withEffect(layerOf(desk.film, id), 'recorded', null, true) })), { what: `${ids.join(', ')}: ordinary colours` });
    return { step, lines: ['Shown as they are'] };
  }
  const space = spaceNamed(as);
  const { name, shown } = RECORDED[space]!;
  const own = view ?? (shown ? 'plain' : 'film');
  const { id: src, step, file } = await useCube(desk, by, await bake(name, own), { name: `from ${space}${own === (shown ? 'plain' : 'film') ? '' : ` ${own}`}`, title: `${name} to sRGB${own === 'film' ? ', ACES 2.0' : ''}`, source: `${name} to sRGB${own === 'film' ? ' through the ACES 2.0 view' : ''}, made with OpenColorIO` }, `${ids.join(', ')}: recorded in ${space}`,
    (src, film) => ids.map((id) => ({ set: id, effects: withEffect(layerOf(film, id), 'recorded', { type: 'lut', id: 'recorded', src }, true) })));
  return { step, lines: [`${ids.join(', ')} ${ids.length > 1 ? 'are' : 'is'} now read as ${space} (${name})${own === 'film' ? ' and shown through the ACES 2.0 view' : ''}. The effect "recorded" does it, with ${file} (${src})`] };
}

/** The id of the adjust layer that turns light into what a screen can show. */
export const VIEW_LAYER = 'view';
export async function setView(desk: Desk, by: Guest | null, view: 'film' | null): Promise<{ step: Step | null; lines: string[] }> {
  const own = desk.film.layers.find((l) => l.id === VIEW_LAYER);
  const there = own?.type === 'adjust' && !!own.effects?.some((e) => e.type === 'lut' && e.takes === 'ACEScct');
  if (view !== null && !there && [...walk(desk.film.layers)].some(({ layer }) => layer.id === VIEW_LAYER)) throw new EditError(`There is a layer "${VIEW_LAYER}" already that is something else. Rename it first`);
  if (view === null) {
    if (!there) return { step: null, lines: ['The film has no such view'] };
    const { step } = desk.edit(by, [{ remove: VIEW_LAYER }], { what: 'Bright light clips again' });
    return { step, lines: ['Taken off'] };
  }
  const { step } = await useCube(desk, by, await bake('ACEScct', 'film'), { name: 'aces-2-view', title: 'ACEScct to sRGB, ACES 2.0', source: 'The ACES 2.0 view, made with OpenColorIO' }, 'Bright light rolls off as on film (ACES 2.0)',
    (src) => [...(there ? [] : [{ add: { id: VIEW_LAYER, type: 'adjust' } }]), { set: VIEW_LAYER, effects: [{ type: 'lut', src, takes: 'ACEScct' }], note: 'ACES 2.0 view' }]);
  return { step, lines: [`The adjust layer "${VIEW_LAYER}" on top shows the whole film through the ACES 2.0 view: light above white rolls off instead of clipping, and middle tones become a little darker and denser. Its opacity says how much`] };
}

/** Small pictures of a film at some moments, for their colours. */
async function pictures(rig: Rig, film: Film, times: number[], signal?: AbortSignal): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  for (const T of times) out.push((await rig.shoot('frame', { T, scale: Math.min(1, 240 / Math.max(film.width, film.height)), samples: 1, pixels: 'rgba', bare: false }, { film, signal })).body);
  return out;
}
/** A film that shows nothing but one picture or clip. */
const alone = (film: Film, src: string, effects?: Effect[]): Film => {
  const media = film.media?.find((m) => m.id === src);
  if (!media || !['image', 'video'].includes(media.kind)) throw new EditError(`"${src}" is no picture or clip among the media. Add it first`);
  const [width, height] = [Math.max(16, media.width ?? 1000), Math.max(16, media.height ?? 1000)];
  const k = Math.min(1, 1600 / Math.max(width, height));
  return { ...newFilm('alone', { width: Math.max(16, Math.round(width * k)), height: Math.max(16, Math.round(height * k)), length: media.length ?? 1000, fps: media.fps ?? 30, background: '#808080' }), media: film.media, layers: [{ id: 'it', type: media.kind as 'image' | 'video', src, width: Math.round(width * k), height: Math.round(height * k), fit: 'fill', ...(effects?.length ? { effects } : {}) }] };
};
const spreadOver = (length: number, count: number) => Array.from({ length: count }, (_, i) => (length * (i + 0.5)) / count);

export interface Matching { /** A picture or clip among the media, or a moment of the film. */ like: string | number; /** Only this picture or clip is changed; without it, the whole film. */ layer?: string; /** The moments of the film to compare. */ from?: number; to?: number; amount?: number }

/** Gives the film, or one clip in it, the colours of another picture. */
export async function matchTo(rig: Rig, by: Guest | null, { like, layer: id, from, to, amount = 0.85 }: Matching, signal?: AbortSignal): Promise<{ step: Step | null; lines: string[] }> {
  const { desk } = rig;
  const { film } = desk;
  const name = 'match';
  const bare: Film = { ...film, layers: film.layers.filter((l) => l.id !== name && l.id !== VIEW_LAYER) };
  let theirs: Uint8Array[];
  if (typeof like === 'number') theirs = await pictures(rig, bare, [like], signal);
  else { const only = alone(film, like); theirs = await pictures(rig, only, only.layers[0]!.type === 'video' ? spreadOver(only.length, 5) : [0], signal); }
  let mine: Uint8Array[];
  if (id !== undefined) {
    const layer = layerOf(film, id);
    if (!['image', 'video'].includes(layer.type)) throw new EditError(`${id} is a ${layer.type} layer. Match a picture or a clip, or leave the layer out for the whole film`);
    const only = alone(film, String(layer.src), (layer.effects ?? []).filter((e) => e.id === 'recorded'));
    mine = await pictures(rig, only, layer.type === 'video' ? spreadOver(only.length, 5) : [0], signal);
  } else { const [a, b] = [from ?? 0, to ?? film.length]; const times = moments(film, a, b, 7); mine = await pictures(rig, bare, times.length ? times : [(a + b) / 2], signal); }
  const [one, other]: [Likeness, Likeness] = [likeness(mine), likeness(theirs)];
  const change = matching(one, other);
  const label = typeof like === 'number' ? `the film at ${(like / 1000).toFixed(2)} s` : like;
  const { step, file } = await useCube(desk, by, makeCube(33, change), { name: `like ${typeof like === 'number' ? `${Math.round(like)}ms` : like}`, title: `like ${label}`, source: `Colours like ${label}` }, `${id ?? 'The film'}: colours like ${label}`, (src, now) => {
    const effect: Effect = { type: 'lut', id: name, src, amount };
    if (id !== undefined) { const layer = layerOf(now, id); const effects = withEffect(layer, name, null, true) ?? []; const after = effects.findIndex((e) => e.id === 'recorded') + 1; return [{ set: id, effects: [...effects.slice(0, after), effect, ...effects.slice(after)] }]; }
    const there = [...walk(now.layers)].find(({ layer }) => layer.id === name)?.layer;
    if (there && there.type !== 'adjust') throw new EditError(`There is a layer "${name}" already that is something else. Rename it first`);
    if (there) return [{ set: name, effects: withEffect(there, name, effect, true) }];
    const over = ['look', VIEW_LAYER].find((k) => now.layers.some((l) => l.id === k && l.type === 'adjust'));
    return [{ add: { id: name, type: 'adjust', effects: [effect], note: `like ${label}` }, ...(over ? { before: over } : {}) }];
  });
  return { step, lines: [`${id ?? 'The film'}: ${describeLikeness(one)}`, `${label}: ${describeLikeness(other)}`, `${id === undefined ? `The adjust layer "${name}"` : `The effect "${name}" of ${id}`} brings the first to the second with ${file}; its amount is ${amount}. Look at it, and change the amount if it goes too far`] };
}

/** Effects that change every pixel by its colour alone, so that a cube can hold them. */
const HELD = ['grade', 'lut', 'duotone'];

/** Writes the colours of a layer's effects as a .cube file for other programs. */
export async function saveCube(rig: Rig, id: string, file?: string, size = 33, signal?: AbortSignal): Promise<{ file: string; left: string[] }> {
  const { film, folder } = rig.desk;
  const layer = layerOf(film, id);
  const effects = (layer.effects ?? []).filter((e) => !e.off);
  const held = effects.filter((e) => HELD.includes(e.type) && !(e.type === 'lut' && e.takes === 'ACEScct') && !isLocal(e));
  if (!held.length) throw new EditError(`${id} has no effect that a LUT can hold. These can, when they work on the whole picture: ${HELD.join(', ')}`);
  // Every colour of the cube is drawn as one pixel and goes through the very effects the film uses.
  const code = `vec4 paint(vec2 p, vec2 uv, float t) { vec2 q = floor(uv * vec2(${size * size}.0, ${size}.0)); return vec4(decode(vec3(mod(q.x, ${size}.0), floor(q.x / ${size}.0), q.y) / ${size - 1}.0), 1.0); }`;
  const chart: Film = { ...newFilm('chart', { width: size * size, height: size, length: 1000, background: '#000000' }), media: film.media, values: film.values, layers: [{ id: 'chart', type: 'shader', code, width: size * size, height: size }, { id, type: 'adjust', effects: held, ...(layer.type === 'adjust' && typeof layer.opacity === 'number' ? { opacity: layer.opacity } : {}) }] };
  const { body } = await rig.shoot('frame', { T: 0, scale: 1, samples: 1, pixels: 'rgba64le', bare: false }, { film: chart, signal });
  const data = new Float32Array(size ** 3 * 3);
  for (let i = 0; i < size ** 3; i++) { const [r, gb] = [i % size, Math.floor(i / size)]; const at = ((Math.floor(gb / size)) * size * size + (gb % size) * size + r) * 8; for (let c = 0; c < 3; c++) data[i * 3 + c] = body.readUInt16LE(at + c * 2) / 65535; }
  let name = file ?? `renders/${film.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'film'} ${id}.cube`;
  if (!/\.cube$/i.test(name)) name += '.cube';
  if (/^(\.\/)?(media|\.jatraa)\//.test(name)) throw new EditError('Files for other programs go into renders/ or another folder of their own');
  const path = pathIn(folder, name);
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, writeCube({ size, data, low: [0, 0, 0], high: [1, 1, 1] }, `${film.name} ${id}`));
  return { file: name, left: effects.filter((e) => !held.includes(e)).map((e) => `${e.id ?? e.type}${isLocal(e) ? ' (works only on a part of the picture)' : ''}`) };
}
