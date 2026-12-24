import { HAIR, isHeard, isTrack, type Layer, type Media } from '../../../film/format.ts';
import { contentAt, coverOf, isBent, whenAt } from '../../../film/pace.ts';
import { outline } from '../../../film/sound/listen.ts';
import { madeFrom } from '../../../film/sound/mix.ts';
import { levelFor, MOST_LEVEL, PER_SHEET, SHEET_COLUMNS, SHEET_HEIGHT, stepOf } from '../../../film/sheets.ts';
import { startOf } from '../../../film/tracks.ts';

/** Small pictures of the files in the film, cut from the sheets the engine makes. A few are fetched at a time: the preview must never wait for them. */
interface Sheet { url: string; picture: ImageBitmap | null; wanted: number; state: 'waiting' | 'coming' | 'here' | 'failed'; /** When one that failed is asked for again. */ again: number; failed: number }
export interface Small { picture: ImageBitmap; x: number; y: number; width: number; height: number }

const KEPT = 90;
const AT_ONCE = 2;
const sheets = new Map<string, Sheet>();
const listeners = new Set<() => void>();
let [clock, busy, told] = [0, 0, 0];
let asked = false;

/** Something that was missing has arrived. */
export const onFootage = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const tell = () => { told ||= requestAnimationFrame(() => { told = 0; for (const listener of listeners) listener(); }); };

const ask = () => { if (!asked) { asked = true; queueMicrotask(next); } };
function next() {
  asked = false;
  while (busy < AT_ONCE) {
    // What was asked for last is what is seen now.
    let best: Sheet | null = null;
    for (const sheet of sheets.values()) if (sheet.state === 'waiting' && (!best || sheet.wanted > best.wanted)) best = sheet;
    if (!best || best.wanted < clock - 4000) return;
    const own = best;
    own.state = 'coming';
    busy++;
    fetch(own.url).then(async (answer) => { if (!answer.ok) throw new Error(); own.picture = await createImageBitmap(await answer.blob()); own.state = 'here'; tell(); }).catch(() => { own.state = 'failed'; own.again = performance.now() + 4000 * 2 ** own.failed++; setTimeout(tell, own.again - performance.now()); }).finally(() => { busy--; next(); });
  }
}
function want(url: string): Sheet {
  let sheet = sheets.get(url);
  if (!sheet) {
    sheets.set(url, (sheet = { url, picture: null, wanted: 0, state: 'waiting', again: 0, failed: 0 }));
    if (sheets.size > KEPT) for (const old of [...sheets.values()].sort((a, b) => a.wanted - b.wanted).slice(0, sheets.size - KEPT)) if (old.state !== 'coming') { old.picture?.close(); sheets.delete(old.url); }
  }
  if (sheet.state === 'failed' && sheet.failed < 5 && performance.now() >= sheet.again) sheet.state = 'waiting';
  if (sheet.state === 'waiting') ask();
  sheet.wanted = ++clock;
  return sheet;
}

const wide = (m: Media) => Math.max(2, Math.round((SHEET_HEIGHT * (m.width ?? 16)) / (m.height ?? 9) / 2) * 2);
const sheetOf = (base: string, id: string, level: number, t: number) => `${base}sheet/${encodeURIComponent(id)}/${level}/${Math.floor(t / stepOf(level) / PER_SHEET + 1e-6)}`;
function cell(picture: ImageBitmap, media: Media, level: number, t: number): Small {
  const n = Math.round(t / stepOf(level)) % PER_SHEET;
  const width = Math.min(wide(media), Math.floor(picture.width / SHEET_COLUMNS));
  return { picture, x: (n % SHEET_COLUMNS) * (picture.width / SHEET_COLUMNS), y: Math.floor(n / SHEET_COLUMNS) * SHEET_HEIGHT, width, height: SHEET_HEIGHT };
}

/** The level at which one sheet shows a whole clip. */
const roughLevel = (media: Media): number => Math.max(4, Math.min(MOST_LEVEL, Math.ceil(Math.log2((media.length ?? 1000) / PER_SHEET / 125))));
/** What a clip shows at a time of its file. `apart` is how far the next picture is, in milliseconds, and `within` the part that may be shown. Until the right one is there, one from nearby stands in. */
export function smallAt(base: string, media: Media, t: number, apart: number, [from, to]: [number, number]): Small | null {
  const level = levelFor(Math.min(apart, (to - from) / 2));
  const step = stepOf(level);
  const onStep = Math.max(Math.ceil(from / step - 1e-6), Math.min(Math.round(t / step), Math.floor((to - 1) / step))) * step;
  const own = want(sheetOf(base, media.id, level, onStep));
  if (own.picture) return cell(own.picture, media, level, onStep);
  // Whole pictures far apart are quick to find, and tell already what a clip is about.
  const rough = roughLevel(media);
  if (level < rough) want(sheetOf(base, media.id, rough, onStep));
  for (let other = level + 1; other <= rough; other++) { const known = sheets.get(sheetOf(base, media.id, other, onStep)); if (known?.picture) { known.wanted = ++clock; return cell(known.picture, media, other, Math.floor(onStep / stepOf(other)) * stepOf(other)); } }
  for (let other = level - 1; other >= 0; other--) { const known = sheets.get(sheetOf(base, media.id, other, onStep)); if (known?.picture) return cell(known.picture, media, other, onStep); }
  return null;
}

/** The small picture nearest to a moment of a clip, of those that are there already. Where there is none, the coarse ones are fetched, which takes a moment. */
export function roughOf(base: string, media: Media, t: number): { key: string; t: number; width: number; height: number; draw(): OffscreenCanvas } | null {
  const last = (media.length ?? Infinity) - 1;
  for (let level = 0; level <= MOST_LEVEL; level++) {
    const step = stepOf(level);
    const at = Math.max(0, Math.min(Math.round(t / step), Math.floor(last / step))) * step;
    const known = sheets.get(sheetOf(base, media.id, level, at));
    if (!known?.picture) continue;
    known.wanted = ++clock;
    const { picture, x, y, width, height } = cell(known.picture, media, level, at);
    return { key: `${media.id} ${level} ${at}`, t: at, width, height, draw: () => { const canvas = new OffscreenCanvas(width, height); canvas.getContext('2d')!.drawImage(picture, x, y, width, height, 0, 0, width, height); return canvas; } };
  }
  want(sheetOf(base, media.id, roughLevel(media), Math.max(0, Math.min(t, last))));
  return null;
}

const stills = new Map<string, Small | null>();
/** A picture among the files, made small. */
export function stillOf(base: string, media: Media): Small | null {
  const url = `${base}media/${encodeURIComponent(media.id)}`;
  if (stills.has(url)) return stills.get(url)!;
  stills.set(url, null);
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  image.decode().then(async () => {
    const height = SHEET_HEIGHT * 2;
    const width = Math.max(2, Math.round((height * image.naturalWidth) / Math.max(1, image.naturalHeight)));
    stills.set(url, { picture: await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' }), x: 0, y: 0, width, height });
    if (stills.size > 200) stills.delete(stills.keys().next().value!);
    tell();
  }).catch(() => {});
  return null;
}

/** The shape of a sound: the lowest and highest point of every hundredth of a second, then of 8 of them, of 64 and so on. */
export type Wave = Int8Array[];
const waves = new Map<string, Wave | null>();
function shapes(first: Int8Array): Wave {
  const all = [first];
  for (let last = first; last.length > 512;) {
    const next = new Int8Array(Math.ceil(last.length / 16) * 2);
    for (let i = 0; i < last.length; i += 2) { const k = (i >> 4) * 2; next[k] = Math.min(next[k]!, last[i]!); next[k + 1] = Math.max(next[k + 1]!, last[i + 1]!); }
    all.push((last = next));
  }
  return all;
}
/** Of a file in the film, or of a made sound. Null until it is there. */
export function waveOf(base: string, layer: Partial<Layer>): Wave | null {
  const made = typeof layer.make === 'string' && layer.make !== '';
  const key = made ? JSON.stringify([layer.id, layer.make, layer.length, layer.weight, layer.pitch]) : `${base}wave/${encodeURIComponent(String(layer.src))}`;
  const known = waves.get(key);
  if (known !== undefined) return known;
  if (made) { const { samples } = madeFrom(layer as Layer); const wave = shapes(Int8Array.from(outline({ left: samples, right: samples }))); waves.set(key, wave); return wave; }
  if (!layer.src) return null;
  waves.set(key, null);
  fetch(key).then(async (answer) => { if (!answer.ok) throw new Error(); waves.set(key, shapes(new Int8Array(await answer.arrayBuffer()))); tell(); }).catch(() => { setTimeout(() => { waves.delete(key); tell(); }, 10_000); });
  return null;
}
/** The lowest and highest point between two moments given in hundredths of a second, from -1 to 1. */
export function peakOf(wave: Wave, a: number, b: number): [low: number, high: number] {
  const level = Math.max(0, Math.min(wave.length - 1, Math.floor(Math.log2(Math.max(1, b - a)) / 3)));
  const [list, size] = [wave[level]!, 8 ** level];
  let [low, high] = [0, 0];
  const first = Math.max(0, Math.floor(a / size));
  for (let i = first; i < Math.max(first + 1, b / size); i++) { low = Math.min(low, list[i * 2] ?? 0); high = Math.max(high, list[i * 2 + 1] ?? 0); }
  return [low / 127, high / 127];
}

/** The footage that can be seen in a layer at one of its own times, or heard: in a compound clip, that of what lies in front. */
export function footageIn(layer: Layer, t: number, media: ReadonlyMap<string, Media>): { media: Media; t: number; part: [number, number] } | null {
  if (layer.type === 'video' || layer.type === 'image' || layer.type === 'sound') {
    const file = media.get(String(layer.src));
    if (!file) return null;
    const [first, last] = layer.length === undefined ? (isBent(layer) ? [0, Infinity] : [contentAt(layer, 0), Infinity]) : coverOf(layer, 0, layer.length);
    return { media: file, t: contentAt(layer, t), part: [Math.max(0, first), Math.min(file.length ?? Infinity, last)] };
  }
  if (!layer.layers) return null;
  const own = isTrack(layer) ? t : contentAt(layer, t);
  for (const kid of [...layer.layers].reverse()) {
    if (isHeard(kid) || kid.hidden) continue;
    const from = isTrack(kid) ? 0 : startOf(kid);
    if (own < from - HAIR || own >= from + (kid.length ?? Infinity) - HAIR) continue;
    const found = footageIn(kid, own - from, media);
    if (found) return found;
  }
  return null;
}

/** When a layer shows some moment of a file for the first time, in its own time, or null when it does not. */
export function whenShown(layer: Layer, file: string, t: number): number | null {
  if (layer.src === file) return whenAt(layer, t, 0, layer.length ?? Infinity);
  for (const kid of [...(layer.layers ?? [])].reverse()) {
    if (isHeard(kid) || kid.hidden) continue;
    const found = whenShown(kid, file, t);
    if (found === null) continue;
    const own = (isTrack(kid) ? 0 : startOf(kid)) + found;
    const at = isTrack(layer) ? own : whenAt(layer, own, 0, layer.length ?? Infinity);
    if (at !== null) return at;
  }
  return null;
}
