import { partCount } from '../../../film/events.ts';
import { isAnimated, isHeard, isTrack, skipOf, type Film, type Key, type Layer } from '../../../film/format.ts';
import { contentAt, filmTime, innerOf, isBent, lifeIn, whenAt, type Inner } from '../../../film/pace.ts';
import { unitTiming } from '../../../film/scene.ts';
import { placeSounds } from '../../../film/sound/mix.ts';
import { inOrder } from '../../../film/tracks.ts';

/** Something about a layer that changes over time, by keys or by a rule. */
export interface Moving { /** layer.property */ address: string; name: string; keys: Key[]; rule: string | null }
/** Letters, words or children that come or go one after another, in the layer's own time. */
export interface Ramp { from: number; to: number; kind: 'in' | 'out' | 'effect'; by: string }

/** A clip on a track, in film time, and how the time of that track lies in the film. */
export interface Clip { layer: Layer; start: number; end: number; outer: Inner }

/** How high rows are, in pixels: ordinary ones, and tracks unless someone has pulled them taller or flatter. */
export const ROW = 26;
export const TALL = { picture: 52, sound: 42 } as const;
export const heightOf = (track: Layer, own: Readonly<Record<string, number>>): number => own[track.id] ?? TALL[track.track === 'sound' ? 'sound' : 'picture'];

export interface Row {
  key: string;
  layer: Layer;
  parent: Layer | null;
  depth: number;
  /** In film time. A layer never outlasts what it is in. */
  start: number; end: number;
  /** Whether there is something to unfold, and whether it is. */
  foldable: boolean; open: boolean;
  moving: Moving[];
  ramps: Ramp[];
  /** Times of all keys inside a folded group, in film time. */
  inner: number[];
  /** Set for the rows of single properties. */
  property: Moving | null;
  /** Set for tracks: what lies on them, in order. */
  clips: Clip[] | null;
  /** Where the row lies in the list, and how high it is. */
  top: number; height: number;
  /** The film time at which the layer's own time is t, and the other way round. */
  when(t: number): number; own(T: number): number;
}

/** Every property of a layer that moves, with the address edits know it by. */
export function movingOf(layer: Layer): Moving[] {
  const list: Moving[] = [];
  const add = (name: string, value: unknown) => { if (isAnimated(value)) list.push({ address: `${layer.id}.${name}`, name, keys: (value.keys as Key[] | undefined) ?? [], rule: value.expr ?? null }); };
  for (const [name, value] of Object.entries(layer)) if (!['effects', 'units', 'layers', 'copies', 'values'].includes(name)) add(name, value);
  for (const effect of layer.effects ?? []) for (const [name, value] of Object.entries(effect)) add(`${effect.id ?? effect.type}.${name}`, value);
  for (const group of ['copies', 'values'] as const) for (const [name, value] of Object.entries((layer[group] as object | undefined) ?? {})) add(`${group}.${name}`, value);
  for (const [i, unit] of (layer.units ?? []).entries()) for (const [name, value] of Object.entries(unit.range ?? {})) add(`units.${i}.range.${name}`, value);
  return list;
}

const rampsOf = (layer: Layer, length: number): Ramp[] => (layer.units ?? []).map((unit) => { const { at, end } = unitTiming(unit, partCount(layer, unit), length); const own = (t: number) => (unit.by === 'child' ? whenAt(layer, t) ?? t - skipOf(layer) : t); return { from: own(at), to: own(end), kind: unit.from ? 'in' : unit.to ? 'out' : 'effect', by: unit.by }; });

/** Times of all keys and cuts inside a group, in film time, as far as they are seen. */
function inside(group: Layer, outer: Inner, start: number, end: number, sounds: ReadonlyMap<string, { from: number }>): number[] {
  const visit = (layers: Layer[], inner: Inner): number[] => layers.flatMap((l) => {
    const at = l.at ?? 0;
    const from = sounds.get(l.id)?.from ?? inner.film(at);
    const own = l.layers ? innerOf(inner, l) : null;
    return [...(l.type === 'sound' || isTrack(l) ? [from] : []), ...(isTrack(l) ? l.layers.map((c) => lifeIn(own!, c)[0]) : []), ...movingOf(l).flatMap((m) => m.keys.map((k) => inner.film(at + k.t))), ...(own ? visit(l.layers!, own) : [])];
  });
  return [...new Set(visit(group.layers ?? [], innerOf(outer, group)))].filter((T) => T > start + 0.5 && T < end - 0.5).sort((a, b) => a - b);
}

/** The rows of the timeline from top to bottom: what lies in front comes first, then tracks for sound, then other sounds. */
export function rowsOf(film: Film, open: ReadonlySet<string>, heights: Readonly<Record<string, number>> = {}): Row[] {
  const sounds = new Map(placeSounds(film).map((s) => [s.id, s]));
  const rows: Row[] = [];
  let top = 0;
  const push = (row: Omit<Row, 'top' | 'height'>, height = ROW) => { rows.push({ ...row, top, height }); top += height; };
  /** `outer` says how the time of these layers lies in the film, and `time` what it is there at a film time. */
  const visit = (layers: Layer[], parent: Layer | null, outer: Inner, time: (T: number) => number, depth: number) => {
    const [from, until] = outer.open;
    const seen = [...layers].reverse();
    const heard = seen.filter(isHeard);
    for (const layer of [...seen.filter((l) => !isHeard(l)), ...heard.filter(isTrack).reverse(), ...heard.filter((l) => !isTrack(l))]) {
      const sound = sounds.get(layer.id);
      const at = layer.at ?? 0;
      const [first, last] = lifeIn(outer, layer);
      const begin = sound ? sound.from : first;
      const start = sound ? begin : Math.max(from, begin);
      const end = sound ? sound.to : Math.min(until, layer.length === undefined ? until : last);
      // A sound that was made to land somewhere begins on its own account.
      const off = sound && layer.make ? time(sound.from) : at;
      const moving = movingOf(layer);
      const isOpen = open.has(layer.id);
      const own = { layer, parent, start: begin, end, when: (t: number) => outer.film(off + t), own: (T: number) => time(T) - off };
      const inner = layer.layers ? innerOf(outer, layer) : null;
      const within = (T: number) => contentAt(layer, time(T) - at);
      const foldable = moving.length > 0 || !!layer.layers?.length;
      if (isTrack(layer)) {
        const clips = inOrder(layer.layers).map((l): Clip => { const [start, end] = lifeIn(inner!, l); return { layer: l, start, end, outer: inner! }; }).filter((c) => c.end > from && c.start < until);
        push({ ...own, key: layer.id, depth, foldable, open: isOpen, moving, ramps: [], inner: [], property: null, clips }, heightOf(layer, heights));
        for (const property of isOpen ? moving : []) push({ ...own, key: property.address, depth: depth + 1, foldable: false, open: false, moving: [], ramps: [], inner: [], property, clips: null });
        // An open track lists its clips below, a closed one only those that are open themselves.
        visit(clips.map((c) => c.layer).filter((l) => isOpen || open.has(l.id)).reverse(), layer, { ...inner!, open: outer.open }, within, depth + 1);
        continue;
      }
      push({ ...own, key: layer.id, depth, foldable, open: isOpen, moving, ramps: rampsOf(layer, layer.length === undefined ? outer.end - at : layer.length), inner: layer.layers && !isOpen ? inside(layer, outer, start, end, sounds) : [], property: null, clips: null });
      if (!isOpen) continue;
      for (const property of moving) push({ ...own, key: property.address, depth: depth + 1, foldable: false, open: false, moving: [], ramps: [], inner: [], property, clips: null });
      if (layer.layers) visit(layer.layers, layer, inner!, within, depth + 1);
    }
  };
  visit(film.layers, null, filmTime(film.length), (T) => T, 0);
  return rows;
}

/** Everything that happens inside a clip, for the marks on it. */
export const marksOf = (clip: Clip): number[] => (clip.layer.type === 'group' ? inside(clip.layer, clip.outer, clip.start, clip.end, NO_SOUNDS) : []);
const NO_SOUNDS = new Map<string, { from: number }>();

/** The clips that belong to these: picture and sound of one file, wherever they lie. */
export function matesOf(film: Film, ids: readonly string[]): Set<string> {
  const mates = new Set<string>();
  const visit = (layers: Layer[]) => {
    const tracks = layers.filter(isTrack);
    const links = new Set(tracks.flatMap((t) => t.layers.filter((l) => l.link && ids.includes(l.id)).map((l) => l.link)));
    if (links.size) for (const t of tracks) for (const l of t.layers) if (l.link && links.has(l.link) && !ids.includes(l.id)) mates.add(l.id);
    for (const l of layers) if (l.layers) visit(l.layers);
  };
  visit(film.layers);
  return mates;
}

/** Times worth meeting while something is dragged: frames of others, markers, the playhead, the ends of the film. */
export function magnets(film: Film, rows: Row[], without: ReadonlySet<string>, playhead: number): number[] {
  const times = new Set<number>([0, film.length, playhead]);
  for (const m of film.markers ?? []) { times.add(m.at); if (m.length) times.add(m.at + m.length); }
  for (const row of rows) {
    if (row.clips) { for (const c of row.clips) if (!without.has(c.layer.id)) { times.add(c.start); times.add(c.end); } continue; }
    if (without.has(row.layer.id) || row.property) continue;
    times.add(row.start);
    times.add(row.end);
    for (const { keys } of row.moving) for (const k of keys) times.add(row.when(k.t));
    for (const T of row.inner) times.add(T);
  }
  return [...times].sort((a, b) => a - b);
}

/** Moves a time to the nearest magnet when one is close, else to the nearest frame. */
export function snap(T: number, targets: number[], reach: number, frame: number): { T: number; met: number | null } {
  let met: number | null = null;
  for (const target of targets) if (Math.abs(target - T) <= reach && (met === null || Math.abs(target - T) < Math.abs(met - T))) met = target;
  return met === null ? { T: Number((Math.round(T / frame) * frame).toFixed(3)), met: null } : { T: met, met };
}

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000];
/** The distance in milliseconds between two numbers of the ruler, so that they have room, and the lines between them. */
export function rulerSteps(px: number, frame: number): { label: number; line: number; frames: boolean } {
  if (frame * px >= 7) {
    // Close enough to see single frames: numbers stand on frames, and every whole second still has one.
    const fps = Math.max(1, Math.round(1000 / frame));
    for (let n = 1; n <= fps; n++) if (fps % n === 0 && n * frame * px >= 76) return { label: n * frame, line: frame, frames: true };
  }
  const label = STEPS.find((s) => s * px >= 76) ?? STEPS.at(-1)!;
  return { label, line: [10, 5, 4, 2].map((n) => label / n).find((s) => s * px >= 7) ?? label, frames: false };
}

/** 3500 as 0:03.500, or as 0:03 when the ruler shows whole seconds only. */
export function clock(T: number, digits = 3): string {
  const ms = Math.round(T);
  const seconds = Math.floor(ms / 1000) % 60;
  return `${Math.floor(ms / 60_000)}:${String(seconds).padStart(2, '0')}${digits ? `.${String(ms % 1000).padStart(3, '0').slice(0, digits)}` : ''}`;
}
