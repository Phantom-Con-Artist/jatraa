import { isAnimated, isTrack, skipOf, type Film, type Layer, type Spec } from './format.ts';
import { keyedValue, readProperty } from './track.ts';
import { lastsFor } from './web/acts.ts';

/**
 * How time runs inside a layer: which moment of its content belongs to which moment of its own.
 * Everything that has to know this asks here, so that pictures, sound, edits and the timeline agree.
 * `skip` is the moment of the content at the layer's start, and from there `speed` says how fast it goes on.
 */

const SPEED: Spec = { kind: 'number', rest: 1, about: '' };
/** Speeds nearer to a standstill than this stand still. */
const STILL = 1e-6;

interface Pace {
  /** The one speed there is, or null when it changes. */
  even: number | null;
  /** Moments in the layer's own time, and how far the content has come there, counted from the layer's start. */
  times: Float64Array; ways: Float64Array;
  speed(t: number): number;
}
const PLAIN: Pace = { even: 1, times: new Float64Array(), ways: new Float64Array(), speed: () => 1 };
const known = new WeakMap<object, Pace>();

function paceOf(layer: Layer): Pace {
  const raw = layer.speed;
  if (raw === undefined || layer.clock !== undefined) return PLAIN;
  if (typeof raw === 'number') return { ...PLAIN, even: raw, speed: () => raw };
  if (!isAnimated(raw)) return PLAIN;
  let pace = known.get(raw);
  if (!pace) known.set(raw, (pace = work(raw)));
  return pace;
}

/** Adds the speed up in small steps, once for each set of keys. */
function work(raw: object): Pace {
  const read = readProperty(SPEED, raw, undefined);
  if ('still' in read) { const even = Number(read.still); return { ...PLAIN, even, speed: () => even }; }
  const { track } = read;
  const speed = (t: number) => keyedValue(track, t) as number;
  const keys = track.keys ?? [];
  if (!keys.length) return PLAIN;
  const times = [keys[0]!.t];
  for (let i = 1; i < keys.length; i++) {
    const [a, b] = [keys[i - 1]!, keys[i]!];
    // A speed that is held, or stays the same, needs no steps.
    const steps = b.ease === 'hold' || a.v === b.v ? 1 : Math.max(32, Math.min(1000, Math.ceil((b.t - a.t) / 10)));
    for (let n = 1; n <= steps; n++) times.push(a.t + ((b.t - a.t) * n) / steps);
  }
  const ways = [0];
  for (let i = 1; i < times.length; i++) ways.push(ways[i - 1]! + piece(speed, times[i - 1]!, times[i]!));
  const pace: Pace = { even: null, times: Float64Array.from(times), ways: Float64Array.from(ways), speed };
  const start = wayAt(pace, 0);
  pace.ways = pace.ways.map((way) => way - start);
  return pace;
}
/** The way made in a short time. Neither end is looked at, as the speed may jump there. */
function piece(speed: (t: number) => number, a: number, b: number): number {
  const [middle, half] = [(a + b) / 2, (b - a) / 2];
  return half * (speed(middle - half * 0.5773502691896257) + speed(middle + half * 0.5773502691896257));
}
/** The way made at one speed. What stands still gets nowhere, not even in endless time. */
const going = (speed: number, time: number): number => (speed === 0 ? 0 : speed * time);
function wayAt({ times, ways, speed }: Pace, t: number): number {
  const last = times.length - 1;
  if (t <= times[0]!) return ways[0]! + going(speed(times[0]!), t - times[0]!);
  if (t >= times[last]!) return ways[last]! + going(speed(times[last]!), t - times[last]!);
  let [low, high] = [0, last];
  while (high - low > 1) { const middle = (low + high) >> 1; if (times[middle]! <= t) low = middle; else high = middle; }
  return ways[low]! + piece(speed, times[low]!, t);
}

/** Whether a layer plays its content at another speed than it was made. */
export const isBent = (layer: Layer): boolean => paceOf(layer).even !== 1;
/** How fast the content goes at a moment of the layer's own time: 1 as it was made, 0 standing still, below 0 backwards. */
export function speedAt(layer: Layer, t: number): number { const pace = paceOf(layer); return pace.even ?? pace.speed(t); }
/** The moment of the content that belongs to a moment of the layer's own time. */
export function contentAt(layer: Layer, t: number): number { const pace = paceOf(layer); return skipOf(layer) + (pace.even === null ? wayAt(pace, t) : going(pace.even, t)); }

/** Moments between which the content runs evenly enough to look for something there. */
function stepsOf(pace: Pace, from: number, to: number): number[] {
  return [from, ...[...pace.times].filter((t) => t > from && t < to), to];
}
/** The earliest and the latest moment of the content that is reached between two moments of the layer. */
export function coverOf(layer: Layer, from: number, to: number): [first: number, last: number] {
  const pace = paceOf(layer);
  const seen = (pace.even === null ? stepsOf(pace, from, to) : [from, to]).map((t) => contentAt(layer, t));
  return [Math.min(...seen), Math.max(...seen)];
}
/** Up to which moment of its content a layer of this length plays: what lies in it cannot be seen after that. */
export const contentEnd = (layer: Layer, length: number): number => coverOf(layer, 0, length)[1];

/** When the content comes to a moment for the first time, in the layer's own time, or null if it never does. */
export function whenAt(layer: Layer, content: number, from = -Infinity, to = Infinity): number | null {
  const pace = paceOf(layer);
  const inside = (t: number) => (t >= from - 1e-6 && t <= to + 1e-6 ? Math.max(from, Math.min(to, t)) : null);
  if (pace.even !== null) return Math.abs(pace.even) < STILL ? (Math.abs(content - skipOf(layer)) < 1e-6 ? Math.max(from, Math.min(to, 0)) : null) : inside((content - skipOf(layer)) / pace.even);
  const { times } = pace;
  const steps = stepsOf(pace, from, to);
  let [a, off] = [steps[0]!, contentAt(layer, steps[0]!) - content];
  if (Math.abs(off) < 1e-6) return a;
  for (const b of steps.slice(1)) {
    const next = contentAt(layer, b) - content;
    if (Math.abs(next) < 1e-6) return b;
    if (off < 0 !== next < 0) {
      // Before the first key and after the last one the speed stays the same.
      if (b <= times[0]!) return b - next / pace.speed(times[0]!);
      if (a >= times.at(-1)!) return a - off / pace.speed(times.at(-1)!);
      let [low, high] = [a, b];
      for (let i = 0; i < 60 && high - low > 1e-7; i++) { const middle = (low + high) / 2; if (contentAt(layer, middle) - content < 0 === off < 0) low = middle; else high = middle; }
      return (low + high) / 2;
    }
    [a, off] = [b, next];
  }
  return null;
}

/** The part of a layer's own time in which some stretch of its content is reached: from the first moment of it to the last. */
export function whileIn(layer: Layer, [first, last]: [number, number], from: number, to: number): [number, number] | null {
  const pace = paceOf(layer);
  if (pace.even === 1) { const [a, b] = [Math.max(from, first - skipOf(layer)), Math.min(to, last - skipOf(layer))]; return b > a ? [a, b] : null; }
  const inside = (t: number) => { const c = contentAt(layer, t); return c >= first - 1e-6 && c < last - 1e-6 + (speedAt(layer, t) < 0 ? 2e-6 : 0); };
  const marks = [from, whenAt(layer, first, from, to), whenAt(layer, last, from, to), to];
  // Content that turns back may come by several times, so every step is looked at as well.
  const steps = [...new Set([...marks.filter((t) => t !== null), ...(pace.even === null ? stepsOf(pace, from, to).flatMap((t, i, all) => (i ? [all[i - 1]!, whenAt(layer, first, all[i - 1]!, t), whenAt(layer, last, all[i - 1]!, t), t] : [t])).filter((t) => t !== null) : [])])].sort((a, b) => a - b);
  let span: [number, number] | null = null;
  for (let i = 1; i < steps.length; i++) if (steps[i]! - steps[i - 1]! > 1e-6 && inside((steps[i - 1]! + steps[i]!) / 2)) span = [span?.[0] ?? steps[i - 1]!, steps[i]!];
  return span;
}

/** How long content that lasts from 0 to `whole` still plays: before the layer's start, and from some moment of it on. */
export function roomOf(layer: Layer, whole: number, after = 0): { before: number; after: number } {
  return { before: escape(layer, whole, 0, -1), after: escape(layer, whole, after, 1) };
}
function escape(layer: Layer, whole: number, start: number, way: 1 | -1): number {
  const pace = paceOf(layer);
  const off = (c: number) => c < -1e-3 || c > whole + 1e-3;
  /** From some moment on the speed stays the same. */
  const evenly = (t: number, speed: number): number => { if (Math.abs(speed) < STILL) return Infinity; const c = contentAt(layer, t); return Math.max(0, (speed * way > 0 ? whole - c : c) / Math.abs(speed)); };
  if (pace.even !== null) return evenly(start, pace.even);
  const steps = [...pace.times].filter((t) => (t - start) * way > 0);
  if (way < 0) steps.reverse();
  let a = start;
  for (const b of steps) {
    if (off(contentAt(layer, b))) {
      let [inside, outside] = [a, b];
      for (let i = 0; i < 60 && Math.abs(outside - inside) > 1e-6; i++) { const middle = (inside + outside) / 2; if (off(contentAt(layer, middle))) outside = middle; else inside = middle; }
      return Math.abs(inside - start);
    }
    a = b;
  }
  return Math.abs(a - start) + evenly(a, pace.speed(a + way * 1e6));
}

/** Up to when something lies in a group, in the time inside it. Endless when a layer in it has no end of its own. */
export const filledTo = (group: Layer): number => Math.max(0, ...(group.layers ?? []).filter((l) => !l.hidden && l.type !== 'camera').map((l) => (isTrack(l) ? filledTo(l) : l.length === undefined ? Infinity : (l.at ?? 0) + l.length)));

/** How much more a clip has of what it plays, before its start and after its end. What does not come from a file or a group never runs out. */
export function spareOf(film: Film, clip: Layer): { before: number; after: number } {
  if (clip.type === 'sound' && clip.make) return { before: 0, after: 0 };
  const whole = clip.clock !== undefined ? Infinity : clip.type === 'group' ? filledTo(clip) : clip.type === 'video' || clip.type === 'sound' ? film.media?.find((m) => m.id === clip.src)?.length || Infinity : Infinity;
  const { before, after } = whole === Infinity && clip.type !== 'group' ? { before: Infinity, after: Infinity } : roomOf(clip, whole, clip.length ?? 0);
  return { before, after: clip.length === undefined ? 0 : after };
}

/** What to show at a moment. Content that runs backwards is taken from the end of the frame, so that a piece played backwards begins with its last picture and ends with its first. */
export const shownAt = (layer: Layer, t: number, frame: number): number => contentAt(layer, speedAt(layer, t) < -1e-3 ? t + frame : t);

/** How the time inside a group lies in the film. Its layers count by that time. */
export interface Inner {
  /** The film time at which it is some time in there: the first, if it comes by more than once. */
  film(t: number): number;
  /** From when to when in the film a stretch of that time is passed. A stretch that never comes has no length. */
  span(from: number, to: number): [from: number, to: number];
  /** Up to when that time goes. */
  end: number;
  /** The part of the film in which the group is seen. */
  open: [from: number, to: number];
  /** The film time at which it is 0 in there, as long as nothing on the way plays at another speed. */
  zero: number | null;
}
/** The time of the film itself. */
export const filmTime = (length: number): Inner => ({ film: (t) => t, span: (from, to) => [from, to], end: length, open: [0, length], zero: 0 });

/** The length a layer has of its own. What a person does in a page takes as long as it takes, unless the film says so. */
export const ownLength = (layer: Layer): number | undefined => layer.length ?? (layer.type === 'act' ? lastsFor(layer) : undefined);
/** How long a layer is there, in the time of what it lies in. */
export const lastsIn = (outer: Inner, layer: Layer): number => ownLength(layer) ?? Math.max(0, outer.end - (layer.at ?? 0));
/** From when to when in the film a layer is there, as far as it goes by itself. */
export const lifeIn = (outer: Inner, layer: Layer): [from: number, to: number] => { const long = ownLength(layer); return outer.span(layer.at ?? 0, long === undefined ? Math.max(layer.at ?? 0, outer.end) : (layer.at ?? 0) + long); };
/** The time inside a group that lies in another one, or in the film. During a transition a clip goes on for a little before its start or after its end: `lead` and `tail` say for how long. */
export function innerOf(outer: Inner, layer: Layer, lead = 0, tail = 0): Inner {
  const [at, long, skip] = [layer.at ?? 0, lastsIn(outer, layer), skipOf(layer)];
  const [from, to] = lifeIn(outer, layer);
  const open: [number, number] = [Math.max(outer.open[0], from), Math.min(outer.open[1], to)];
  const end = coverOf(layer, -lead, long + tail)[1];
  if (!isBent(layer) && outer.zero !== null) { const zero = outer.zero + at - skip; return { film: (t) => zero + t, span: (a, b) => [zero + a, zero + b], end, open, zero }; }
  if (!isBent(layer)) return { film: (t) => outer.film(at + t - skip), span: (a, b) => outer.span(at + a - skip, at + b - skip), end, open, zero: null };
  const film = (t: number) => outer.film(at + (whenAt(layer, t, -lead, long + tail) ?? whenAt(layer, t) ?? t - skip));
  return { film, span: (a, b) => { const seen = whileIn(layer, [a, b], -lead, long + tail); if (seen) return outer.span(at + seen[0], at + seen[1]); const T = film(a); return [T, T]; }, end, open, zero: null };
}
