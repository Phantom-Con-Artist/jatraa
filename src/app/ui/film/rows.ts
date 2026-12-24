import { partCount } from '../../../film/events.ts';
import { isAnimated, isHeard, isTrack, skipOf, type Film, type Key, type Layer } from '../../../film/format.ts';
import { unitTiming } from '../../../film/scene.ts';
import { placeSounds } from '../../../film/sound/mix.ts';
import { endOf, inOrder, startOf } from '../../../film/tracks.ts';

/** Something about a layer that changes over time, by keys or by a rule. */
export interface Moving { /** layer.property */ address: string; name: string; keys: Key[]; rule: string | null }
/** Letters, words or children that come or go one after another, in the layer's own time. */
export interface Ramp { from: number; to: number; kind: 'in' | 'out' | 'effect'; by: string }

/** A clip on a track, in film time, cut to what is seen of it. */
export interface Clip { layer: Layer; start: number; end: number }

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

const rampsOf = (layer: Layer, length: number): Ramp[] => (layer.units ?? []).map((unit) => { const { at, end } = unitTiming(unit, partCount(layer, unit), length); const off = unit.by === 'child' ? skipOf(layer) : 0; return { from: at - off, to: end - off, kind: unit.from ? 'in' : unit.to ? 'out' : 'effect', by: unit.by }; });

/** Times of all keys and cuts inside a group, in film time, as far as they are seen. */
function inside(group: Layer, start: number, end: number, sounds: ReadonlyMap<string, { from: number }>): number[] {
  const visit = (layers: Layer[], zero: number): number[] => layers.flatMap((l) => {
    const at = sounds.get(l.id)?.from ?? zero + (l.at ?? 0);
    return [...(l.type === 'sound' || isTrack(l) ? [at] : []), ...(isTrack(l) ? l.layers.map((c) => at + startOf(c)) : []), ...movingOf(l).flatMap((m) => m.keys.map((k) => at + k.t)), ...visit(l.layers ?? [], at - skipOf(l))];
  });
  return [...new Set(visit(group.layers ?? [], start - skipOf(group)))].filter((T) => T > start + 0.5 && T < end - 0.5).sort((a, b) => a - b);
}

/** The rows of the timeline from top to bottom: what lies in front comes first, then tracks for sound, then other sounds. */
export function rowsOf(film: Film, open: ReadonlySet<string>, heights: Readonly<Record<string, number>> = {}): Row[] {
  const sounds = new Map(placeSounds(film).map((s) => [s.id, s]));
  const rows: Row[] = [];
  let top = 0;
  const push = (row: Omit<Row, 'top' | 'height'>, height = ROW) => { rows.push({ ...row, top, height }); top += height; };
  /** Zero is where the time of these layers counts from, start and end what is seen of the group they are in. */
  const visit = (layers: Layer[], parent: Layer | null, outer: { zero: number; start: number; end: number }, depth: number) => {
    const seen = [...layers].reverse();
    const heard = seen.filter(isHeard);
    for (const layer of [...seen.filter((l) => !isHeard(l)), ...heard.filter(isTrack).reverse(), ...heard.filter((l) => !isTrack(l))]) {
      const sound = sounds.get(layer.id);
      const begin = sound ? sound.from : outer.zero + (layer.at ?? 0);
      const start = sound ? begin : Math.max(outer.start, begin);
      const end = sound ? sound.to : Math.min(outer.end, layer.length === undefined ? outer.end : begin + layer.length);
      const moving = movingOf(layer);
      const isOpen = open.has(layer.id);
      const own = { layer, parent, start: begin, end };
      const foldable = moving.length > 0 || !!layer.layers?.length;
      if (isTrack(layer)) {
        const clips = inOrder(layer.layers).map((l): Clip => ({ layer: l, start: begin + startOf(l), end: begin + endOf(l) })).filter((c) => c.end > outer.start && c.start < outer.end);
        push({ ...own, key: layer.id, depth, foldable, open: isOpen, moving, ramps: [], inner: [], property: null, clips }, heightOf(layer, heights));
        for (const property of isOpen ? moving : []) push({ ...own, key: property.address, depth: depth + 1, foldable: false, open: false, moving: [], ramps: [], inner: [], property, clips: null });
        // An open track lists its clips below, a closed one only those that are open themselves.
        visit(clips.map((c) => c.layer).filter((l) => isOpen || open.has(l.id)).reverse(), layer, { zero: begin, start: outer.start, end: outer.end }, depth + 1);
        continue;
      }
      push({ ...own, key: layer.id, depth, foldable, open: isOpen, moving, ramps: rampsOf(layer, end - begin), inner: layer.layers && !isOpen ? inside(layer, start, end, sounds) : [], property: null, clips: null });
      if (!isOpen) continue;
      for (const property of moving) push({ ...own, key: property.address, depth: depth + 1, foldable: false, open: false, moving: [], ramps: [], inner: [], property, clips: null });
      if (layer.layers) visit(layer.layers, layer, { zero: begin - skipOf(layer), start, end }, depth + 1);
    }
  };
  visit(film.layers, null, { zero: 0, start: 0, end: film.length }, 0);
  return rows;
}

/** Everything that happens inside a clip, for the marks on it. */
export const marksOf = (clip: Clip): number[] => (clip.layer.type === 'group' ? inside(clip.layer, clip.start, clip.end, NO_SOUNDS) : []);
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
    for (const { keys } of row.moving) for (const k of keys) times.add(row.start + k.t);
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
