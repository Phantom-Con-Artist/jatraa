import { isHeard, isTrack, walk, type Film, type Layer } from '../format.ts';
import { contentAt, filmTime, innerOf, isBent, lifeIn, roomOf, spareOf, type Inner } from '../pace.ts';
import { roughly, Scene, type Place } from '../scene.ts';
import { jointsOf } from '../transitions.ts';
import { bend, CHUNK, chunkOf, type Source } from './bend.ts';
import { apply, CONTROL, noiseOf, PROBE, ringing, rings, settling, type Knobs } from './dsp.ts';
import { DEFAULT_SECONDS, landing, makeSound, room } from './make.ts';
import { RATE, type Samples } from './samples.ts';

/** A sound layer placed in the film. Times are film milliseconds. */
export interface Placed {
  id: string; role: string;
  /** A media id, or the name of a made sound. */
  media?: string; make?: string;
  /** The part of the film in which it is heard. */
  from: number; to: number;
  /** The same with what is heard of it beyond that, while one clip fades into the next. */
  wide: Span;
  /** Where it fades in or out because a clip takes over from another: its own ones, and those of the groups it is in. */
  fades: Fade[];
  /** Which moment of its source is due at a film time. NaN where it is silent in between. */
  at(T: number): number;
  /** Whether it plays faster, slower or backwards somewhere, by itself or because of what it is in. */
  bent: boolean;
  place: Place;
}

type Span = [from: number, to: number];
interface Fade { from: number; to: number; comes: boolean; own?: boolean }

/** Sounds may be asked for a little before and after their ends, where one takes over from another. */
const SPARE = 5;
/** Where every sound of a film lies. */
export function placeSounds(film: Film, scene = new Scene(film, roughly)): Placed[] {
  const list: Placed[] = [];
  /** How the time in each group lies in the film. A group that is hidden is left out, with all that is in it. */
  interface Around { inner: Inner; bent: boolean; /** The time in there at a film time. */ time(T: number): number; wide: Span; fades: Fade[] }
  const groups = new Map<string, Around>();
  const top: Around = { inner: filmTime(film.length), bent: false, time: (T) => T, wide: [0, film.length], fades: [] };
  for (const { layer, parent } of walk(film.layers)) {
    const outer = parent ? groups.get(parent.id) : top;
    if (layer.hidden || !outer) continue;
    // Next to a clip that fades into it, or that it fades into, more of it is heard, as far as there is more.
    let [lead, tail] = [0, 0];
    const fades: Fade[] = [];
    if (isTrack(parent) && layer.length !== undefined) for (const { a, b, cut, from, to } of jointsOf(parent, film.fps)) {
      if (b === layer) { lead = a ? Math.min(cut - from, spareOf(film, layer).before) : 0; fades.push({ from: outer.inner.film(cut - lead), to: outer.inner.film(to), comes: true, own: true }); }
      if (a === layer) { tail = b ? Math.min(to - cut, spareOf(film, layer).after) : 0; fades.push({ from: outer.inner.film(from), to: outer.inner.film(cut + tail), comes: false, own: true }); }
    }
    /** From when to when it can be heard at all. */
    const heard = ([begin, end]: Span): Span => [Math.max(outer.wide[0], lead ? outer.inner.film((layer.at ?? 0) - lead) : begin), Math.min(outer.wide[1], tail ? outer.inner.film((layer.at ?? 0) + layer.length! + tail) : end)];
    if (layer.type === 'group') { const at = layer.at ?? 0; groups.set(layer.id, { inner: innerOf(outer.inner, layer, lead, tail), bent: outer.bent || isBent(layer), time: (T) => contentAt(layer, outer.time(T) - at), wide: heard(lifeIn(outer.inner, layer)), fades: [...outer.fades, ...fades.map(({ own: _, ...fade }) => fade)] }); continue; }
    if (layer.type !== 'sound') continue;
    const place = scene.places.get(layer.id)!;
    const read = (name: string) => scene.valueAt(place, name, 0);
    const make = read('make') as string;
    let start = layer.at ?? 0;
    let whole: number;
    if (make) {
      const [seconds, weight, lands] = [layer.length === undefined ? undefined : layer.length / 1000, read('weight') as number, read('lands') as number];
      if (lands >= 0) start = lands - landing(make, seconds, weight) * 1000;
      whole = (seconds ?? DEFAULT_SECONDS[make]!) * 1000;
    } else {
      const media = film.media?.find((m) => m.id === read('src'));
      if (!media) continue;
      whole = Math.min(layer.length ?? Infinity, roomOf(layer, media.length ?? Infinity).after);
    }
    const [begin, end] = outer.inner.span(start, start + whole);
    const [from, to] = [Math.max(outer.inner.open[0], begin), Math.min(outer.inner.open[1], end)];
    if (to <= from) continue;
    const inside = (t: number) => t >= -SPARE - lead && t <= whole + SPARE + tail;
    const at = (T: number) => { const t = outer.time(T) - start; return !outer.bent || inside(t) ? contentAt(layer, t) : NaN; };
    list.push({ id: layer.id, role: read('role') as string, ...(make ? { make } : { media: read('src') as string }), from, to, wide: heard([begin, end]), fades: [...outer.fades, ...fades], at, bent: outer.bent || isBent(layer), place });
  }
  // Two halves of one sound need no fade: it simply goes on.
  for (const a of list) for (const b of list) if (a.fades.length && b.fades.length && meets(a, b)) { a.fades = a.fades.filter((f) => !f.own || f.comes); a.wide[1] = a.to; b.fades = b.fades.filter((f) => !f.own || !f.comes); b.wide[0] = b.from; }
  return list;
}
/** Whether a sound goes on just where another stops, as after a split. */
const meets = (a: Placed, b: Placed) => a !== b && a.media !== undefined && a.media === b.media && Math.abs(a.to - b.from) < 1 && Math.abs(a.at(a.to) - b.at(b.from)) < 1.5;
const keepsPitch = (part: Placed) => part.place.plan.still.keepPitch !== false;

/** Sounds that are bent in one go, because each goes on where the one before was cut. Nobody hears where the cuts are. */
export interface Run {
  /** The same as long as it sounds the same. */
  key: string;
  parts: Placed[];
  /** Its samples in the film. */
  first: number; end: number;
  /** Which sample of the source is due at a sample of the film. */
  at(i: number): number;
}
export function runsOf(parts: readonly Placed[], count: number): Run[] {
  const bent = parts.filter((p) => p.bent);
  const next = new Map<Placed, Placed>();
  for (const a of bent) for (const b of bent) if (meets(a, b) && keepsPitch(a) === keepsPitch(b)) next.set(a, b);
  const later = new Set(next.values());
  return bent.filter((p) => !later.has(p)).map((start) => {
    const list = [start];
    for (let p = next.get(start); p && !list.includes(p); p = next.get(p)) list.push(p);
    const [first, end] = [Math.max(0, Math.round((start.wide[0] / 1000) * RATE) - HALF), Math.min(count, Math.round((list.at(-1)!.wide[1] / 1000) * RATE) + HALF)];
    let k = 0;
    const at = (i: number) => { const T = (i * 1000) / RATE; while (k < list.length - 1 && T >= list[k]!.to) k++; while (k > 0 && T < list[k]!.from) k--; return (list[k]!.at(T) / 1000) * RATE; };
    let sum = 0;
    for (let i = first; i <= end; i += 960) sum = Math.imul(sum ^ Math.round(at(i)), 0x01000193);
    return { key: JSON.stringify([start.media ?? start.place.layer, first, end, Math.round(at(first)), Math.round(at(end)), keepsPitch(start), sum]), parts: list, first, end, at };
  });
}
export const madeFrom = (layer: Layer) => makeSound(layer.make as string, { seconds: layer.length === undefined ? undefined : layer.length / 1000, weight: (layer.weight as number) ?? 0.5, pitch: (layer.pitch as number) ?? 0, seed: layer.id });

const HALF = 72; // half of the 3 ms in which one sound takes over from another
/** How much is worked out beyond the end of a stretch, for whatever looks ahead. */
const BEYOND = 4800;
const samplesAt = (T: number) => Math.round((T / 1000) * RATE);
const linear = (db: number) => (db <= -79 ? 0 : 10 ** (db / 20));
/** How far something that begins at a moment has come, from 0 to 1. */
const share = (T: number, from: number, length: number) => Math.max(0, Math.min(1, (T - from) / Math.max(length, 1e-6)));
const silence = (count: number): Samples => ({ left: new Float32Array(count), right: new Float32Array(count) });
const addTo = (into: Samples, sound: Samples) => { for (const side of ['left', 'right'] as const) { const [a, b] = [into[side], sound[side]]; for (let i = 0; i < b.length; i++) a[i]! += b[i]!; } };

/** Samples of a file that are wanted, from one number up to another. */
export interface Need { media: string; from: number; to: number }
/** What was worked out before and is used again: what noise a file has, and parts that play at another speed. */
export interface Kept { get(key: string): unknown; set(key: string, value: unknown): void }
/** A stretch of the film's sound. It begins some time before what was asked for, at the sample `start`. */
export interface Stretch { start: number; /** Each of the film's own sound tracks, and under '' all that is heard elsewhere. */ stems: Map<string, Samples> }

type Effect = Place['plan']['effects'][number];
interface Reach { settle: number[]; ring: number[]; outer: number[] }
/** How long several effects, one after another, remember something. The slowest decides, and the others add a little to it. */
const inRow = (seconds: readonly number[]): number => { const most = Math.max(0, ...seconds); return most + 0.35 * (seconds.reduce((a, b) => a + b, 0) - most); };
/** Where sounds come together: a track, or a group that has something to say about what is heard in it. */
interface Bus { place: Place | null; into: Bus | null; depth: number; sound: Samples | null; /** Sounds that were made here stand in a small room of their own. */ made: Samples | null }

/**
 * The sound of a film. Any stretch of it can be worked out by itself: it begins early enough for every effect to be what it would be if all had been played from the start.
 * What is seen in the window and what goes into a file are the same stretches.
 */
export class Mixture {
  readonly film: Film;
  readonly parts: Placed[];
  /** How many samples the film has. */
  readonly count: number;
  readonly #scene: Scene;
  readonly #runs = new Map<Placed, Run>();
  /** Where a sound goes on just where another stops, one takes over from the other and nothing is heard of it. */
  readonly #goesOn: ReadonlySet<Placed>;
  readonly #comesOn: ReadonlySet<Placed>;
  readonly #told = new Map<Placed, string>();
  readonly #reaches = new Map<Placed, Reach>();
  #all = '';

  constructor(film: Film, only?: ReadonlySet<string>) {
    this.film = film;
    this.count = Math.ceil((film.length / 1000) * RATE);
    this.#scene = new Scene(film, roughly);
    this.parts = placeSounds(film, this.#scene).filter((p) => !only || only.has(p.id));
    for (const run of runsOf(this.parts, this.count)) for (const part of run.parts) this.#runs.set(part, run);
    this.#goesOn = new Set(this.parts.filter((a) => this.parts.some((b) => meets(a, b))));
    this.#comesOn = new Set(this.parts.filter((b) => this.parts.some((a) => meets(a, b))));
  }

  /** The groups that a sound is in, from the inside out. */
  #around(part: Placed): Place[] { const list: Place[] = []; for (let p = part.place.parent; p; p = p.parent) list.push(p); return list; }
  /** Noise is of a file, so it is taken from each clip by itself, also when a whole track asks for it. */
  #own(part: Placed): Array<[Place, Effect]> { return [...this.#around(part).flatMap((p) => heardEffects(p).filter((e) => e.type === 'denoise').map((e): [Place, Effect] => [p, e])), ...heardEffects(part.place).map((e): [Place, Effect] => [part.place, e])]; }
  /** Seconds that each of the effects on a sound needs to settle and rings on for, and for which each of those on all that it is in remembers it. */
  #reach(part: Placed): Reach {
    let reach = this.#reaches.get(part);
    if (!reach) {
      this.#reaches.set(part, (reach = { settle: [], ring: [], outer: part.make ? [1.5] : [] }));
      for (const [, e] of this.#own(part)) { const of = (name: string) => greatest(e, name); reach.settle.push(settling(e.type, of)); reach.ring.push(ringing(e.type, of)); }
      for (const p of this.#around(part)) for (const e of heardEffects(p)) if (e.type !== 'denoise') reach.outer.push(settling(e.type, (name) => greatest(e, name)));
    }
    return reach;
  }
  #duckOf(part: Placed): number { return Math.max(...[part.place, ...this.#around(part)].map((p) => (p.plan.still.duck as number) ?? 0)); }

  /** The sounds that have to do with a stretch, and at which sample one has to begin for it. */
  #within(first: number, count: number): { start: number; parts: Placed[] } {
    /** Whether something is still heard in the stretch through all that remembers it. */
    const matters = (part: Placed, after: number[]) => samplesAt(part.wide[0]) < first + count + BEYOND && samplesAt(part.wide[1]) + inRow([...this.#reach(part).ring, ...after]) * RATE > first;
    const parts = new Set(this.parts.filter((p) => matters(p, this.#reach(p).outer)));
    // One that begins just before the stretch, or in it, needs nothing from before that.
    let early = 0;
    const needs = (part: Placed, after: number[]) => { early = Math.max(early, Math.min(inRow([...this.#reach(part).settle, ...after]) + 0.6, (first - samplesAt(part.wide[0])) / RATE + 0.1)); };
    for (const p of parts) needs(p, this.#reach(p).outer);
    // Voices for which something gives way matter as long as that takes to come back, and to settle in turn.
    const memories = [...parts].filter((p) => this.#duckOf(p) > 0).map((p) => [3, ...this.#reach(p).settle, ...this.#reach(p).outer]);
    const memory = memories.sort((a, b) => inRow(b) - inRow(a))[0];
    if (memory) for (const p of this.parts) if (tells(p) && matters(p, memory)) { parts.add(p); needs(p, memory); }
    const start = Math.max(0, Math.floor((first - Math.min(20, early) * RATE) / CONTROL) * CONTROL);
    return { start, parts: this.parts.filter((p) => parts.has(p)) };
  }

  /** Says all that decides how a stretch sounds. */
  describe(first: number, count: number): string {
    const { start, parts } = this.#within(first, count);
    return parts.length ? JSON.stringify([first, count, start, this.film.fps, ...parts.map((p) => this.#tell(p))]) : '';
  }
  #tell(part: Placed): string {
    let told = this.#told.get(part);
    if (told === undefined) {
      const { film } = this;
      const { note: _, link: _l, locked: _k, transition: _t, ending: _e, ...layer } = part.place.layer;
      const groups = this.#around(part).map(({ layer: { id, at, length, skip, speed, clock, hold, gain, pan, duck, track, effects } }) => [id, at, length, skip, speed, clock, hold, gain, pan, duck, track, track === 'sound' ? effects : 0]);
      told = JSON.stringify([layer, groups, part.media && film.media?.find((m) => m.id === part.media)?.file, part.from, part.to, part.wide, part.fades, this.#runs.get(part)?.key, this.#goesOn.has(part), this.#comesOn.has(part)]);
      if (/"\$|"expr"/.test(told)) told += JSON.stringify(film.values);
      // A rule may look at anything in the film.
      if (told.includes('"expr"')) told += this.#all ||= JSON.stringify([film.length, film.width, film.height, film.layers]);
      this.#told.set(part, told);
    }
    return told;
  }

  /** Works out a stretch. It asks for the samples of files as it needs them. */
  *stretch(first: number, count: number, kept: Kept = new Map()): Generator<Need, Stretch, Source | null> {
    const { start, parts } = this.#within(first, count);
    const long = Math.max(0, Math.min(this.count, first + count) + BEYOND - start);
    const steps = Math.ceil(long / CONTROL) + 2;
    const base = start / CONTROL;
    const buses = new Map<Place | null, Bus>();
    const busOf = (place: Place | null): Bus => {
      const own = place && (isStem(place) || speaks(place));
      if (place && !own) return busOf(place.parent);
      let bus = buses.get(place);
      if (!bus) { const into = place && !isStem(place) ? busOf(place.parent) : null; buses.set(place, (bus = { place, into, depth: into ? into.depth + 1 : 0, sound: null, made: null })); }
      return bus;
    };
    const knobs = (place: Place, effect: Effect, from: number) => this.#knobs(place, effect, base + from / CONTROL, steps);

    const ducked = parts.filter((p) => this.#duckOf(p) > 0);
    // How loud voices and effects are, for what gives way to them.
    const key = ducked.length ? silence(long) : null;
    const play = function* (this: Mixture, part: Placed, duck: Float32Array | null): Generator<Need, void, Source | null> {
      const bus = busOf(part.place.parent);
      const into = part.make ? (bus.made ??= silence(long)) : (bus.sound ??= silence(long));
      const listens = key && !duck && tells(part) ? key : null;
      const own = this.#own(part);
      const split = own.findIndex(([, e]) => rings(e.type));
      const [before, after] = split < 0 ? [own, []] : [own.slice(0, split), own.slice(split)];
      const [from, to] = [samplesAt(part.wide[0]) - start, Math.min(this.count, samplesAt(part.wide[1])) - start];
      // Filters and the like have settled before the sound begins, if there is something before it in its file.
      const early = before.reduce((sum, [, e]) => sum + Math.min(1.5, settling(e.type, (name) => greatest(e, name))), 0) * RATE;
      const [low, high] = [Math.max(0, Math.floor((from - HALF - early) / CONTROL) * CONTROL), Math.min(long, to + HALF + (before.length ? BEYOND : 0))];
      if (high <= low) { if (!after.length) return; } 
      const sound = high > low ? yield* this.#samples(part, start + low, high - low, kept) : null;
      if (sound) for (const [place, effect] of before) apply(effect.type, sound, knobs(place, effect, low), { first: start + low, noise: effect.type === 'denoise' && part.media ? yield* this.#noise(part.media, kept) : null });
      const wet = after.length ? silence(Math.min(long, to + Math.ceil(inRow(this.#reach(part).ring) * RATE)) - Math.max(0, Math.floor(from / CONTROL) * CONTROL)) : null;
      const begin = wet ? Math.max(0, Math.floor(from / CONTROL) * CONTROL) : 0;
      if (sound) this.#lay(part, sound, low, wet ?? into, begin, { start, from, to, duck, listens: wet ? null : listens });
      if (!wet) return;
      for (const [place, effect] of after) apply(effect.type, wet, knobs(place, effect, begin), { first: start + begin });
      for (const [sum, more] of [[into, wet], ...(listens ? [[listens, wet]] : [])] as Array<[Samples, Samples]>) for (let i = 0; i < more.left.length; i++) { sum.left[begin + i]! += more.left[i]!; sum.right[begin + i]! += more.right[i]!; }
    }.bind(this);

    for (const part of parts) if (!ducked.includes(part)) yield* play(part, null);
    if (key) {
      // How loud it is around each step, looked at a little ahead of time.
      const near = new Float32Array(steps);
      for (let k = 0; k < steps; k++) { let sum = 0; const [a, b] = [k * CONTROL, Math.min(long, (k + 5) * CONTROL)]; for (let i = a; i < b; i += 4) sum += key.left[i]! ** 2 + key.right[i]! ** 2; near[k] = Math.max(0, Math.min(1, (10 * Math.log10(Math.max(1e-9, (sum * 4) / Math.max(1, b - a) / 2)) + 45) / 22)); }
      let level = 0;
      for (let k = 0; k < steps; k++) { level += (near[k]! - level) * (near[k]! > level ? 0.22 : 0.035); near[k] = level; }
      for (const part of ducked) { const down = this.#duckOf(part); yield* play(part, near.map((n) => 10 ** ((-down * n) / 20))); }
    }

    const stems: Stretch['stems'] = new Map();
    for (const bus of [...buses.values()].sort((a, b) => b.depth - a.depth)) {
      const { place, into, made } = bus;
      if (made) { room(made, 0.18); if (bus.sound) addTo(bus.sound, made); else bus.sound = made; }
      const { sound } = bus;
      if (!sound) continue;
      if (place) {
        for (const effect of heardEffects(place)) if (effect.type !== 'denoise') apply(effect.type, sound, knobs(place, effect, 0), { first: start });
        this.#turn(place, sound, base, steps);
      }
      if (into) { if (into.sound) addTo(into.sound, sound); else into.sound = sound; } else stems.set(place?.id ?? '', sound);
    }
    return { start, stems };
  }

  /** The settings of an effect, step by step. */
  #knobs(place: Place, effect: Effect, first: number, steps: number): Knobs {
    const moving = new Map<string, Float32Array>();
    const still = (name: string) => name in effect.still;
    return {
      still,
      at: (name, k) => {
        if (still(name)) return Number(effect.still[name]);
        let list = moving.get(name);
        if (!list) moving.set(name, (list = Float32Array.from({ length: steps + 2 }, (_, i) => this.#scene.valueAt(place, `${effect.id}.${name}`, ((first + i) * CONTROL * 1000) / RATE) as number)));
        return list[Math.min(k, list.length - 1)]!;
      },
    };
  }
  /** One property of a layer at every step. */
  #curve(place: Place, name: string, first: number, count: number): Float32Array {
    const still = place.plan.still[name] as number | undefined;
    return still === undefined ? Float32Array.from({ length: count }, (_, i) => this.#scene.valueAt(place, name, ((first + i) * CONTROL * 1000) / RATE) as number) : new Float32Array(count).fill(still);
  }

  /** The loudness and side of a group, on all that is heard in it. */
  #turn(place: Place, sound: Samples, first: number, steps: number) {
    const { still } = place.plan;
    if (!still.gain && !still.pan && 'gain' in still && 'pan' in still) return;
    const [gain, pan] = [this.#curve(place, 'gain', first, steps), this.#curve(place, 'pan', first, steps)];
    for (const [x, way] of [[sound.left, -1], [sound.right, 1]] as const) for (let k = 0; k * CONTROL < x.length; k++) {
      const by = (n: number) => linear(gain[n]!) * Math.max(0, Math.min(1, 1 + way * pan[n]!));
      const [a, b] = [by(k), by(k + 1)];
      for (let i = k * CONTROL, n = 0; n < CONTROL && i < x.length; i++, n++) x[i]! *= a + ((b - a) * n) / CONTROL;
    }
  }

  /** Puts a sound into the mix with its loudness, fades and side. `low` is where its samples begin, `begin` where those of `into` do. */
  #lay(part: Placed, sound: Samples, low: number, into: Samples, begin: number, { start, from, to, duck, listens }: { start: number; from: number; to: number; duck: Float32Array | null; listens: Samples | null }) {
    const { place } = part;
    const still = (name: string) => place.plan.still[name] as number | undefined;
    // Where a clip takes over from another, that decides.
    const [fadeIn, fadeOut] = [part.fades.some((f) => f.own && f.comes) ? 0 : still('fadeIn') ?? 0, part.fades.some((f) => f.own && !f.comes) ? 0 : still('fadeOut') ?? 0];
    const [first, last] = [Math.max(0, Math.floor((from - HALF) / CONTROL)), Math.ceil(Math.min(into.left.length + begin, to + HALF) / CONTROL) + 1];
    const base = start / CONTROL;
    const gain = this.#curve(place, 'gain', base + first, last - first + 2);
    const pan = this.#curve(place, 'pan', base + first, last - first + 2);
    for (let k = 0; k < gain.length; k++) {
      const T = ((base + first + k) * CONTROL * 1000) / RATE;
      const fade = Math.min(fadeIn ? share(T, part.wide[0], fadeIn) : 1, fadeOut ? share(-T, -part.wide[1], fadeOut) : 1);
      // One goes as the other comes, so that together they stay as loud.
      const passing = part.fades.reduce((all, f) => { const p = (share(T, f.from, f.to - f.from) * Math.PI) / 2; return all * (f.comes ? Math.sin(p) : Math.cos(p)); }, 1);
      gain[k] = linear(gain[k]!) * Math.sin((fade * Math.PI) / 2) * passing * (part.make ? 0.5 : 1);
      pan[k] = Math.max(-1, Math.min(1, pan[k]!));
    }
    // A hard cut in the middle of a wave would click.
    const edge = part.make ? 0 : Math.min(2 * HALF, (to - from) >> 1);
    const [before, after] = [this.#comesOn.has(part), this.#goesOn.has(part)];
    const outer = listens ? this.#outside(part, base + first, gain.length) : null;
    const until = Math.min(into.left.length + begin, low + sound.left.length, after ? to + HALF : to);
    for (let i = Math.max(begin, low, before ? from - HALF : from); i < until; i++) {
      const j = i - low;
      const k = Math.floor(i / CONTROL);
      const p = (i - k * CONTROL) / CONTROL;
      const at = k - first;
      const soft = edge ? Math.min(1, before ? (i - from + HALF + 0.5) / (2 * HALF) : (i - from + 1) / edge, after ? (to + HALF - i - 0.5) / (2 * HALF) : (to - i) / edge) : 1;
      const loud = (gain[at]! + (gain[at + 1]! - gain[at]!) * p) * soft * (duck ? duck[k]! + (duck[k + 1]! - duck[k]!) * p : 1);
      const side = pan[at]! + (pan[at + 1]! - pan[at]!) * p;
      let [l, r] = [0, 0];
      if (part.make) {
        const angle = ((side + 1) * Math.PI) / 4;
        l = sound.left[j]! * loud * Math.cos(angle) * Math.SQRT2;
        r = sound.right[j]! * loud * Math.sin(angle) * Math.SQRT2;
      } else {
        // Turning a stereo sound to one side takes the other side down.
        l = sound.left[j]! * loud * Math.min(1, 1 - side);
        r = sound.right[j]! * loud * Math.min(1, 1 + side);
      }
      into.left[i - begin]! += l;
      into.right[i - begin]! += r;
      if (listens) { const by = outer ? outer[at]! : 1; listens.left[i]! += l * by; listens.right[i]! += r * by; }
    }
  }
  /** What the groups around a sound do to its loudness. */
  #outside(part: Placed, first: number, count: number): Float32Array | null {
    const groups = this.#around(part).filter((p) => !('gain' in p.plan.still) || p.plan.still.gain);
    return groups.length ? groups.map((p) => this.#curve(p, 'gain', first, count).map(linear)).reduce((a, b) => a.map((v, i) => v * b[i]!)) : null;
  }

  /** The samples of a sound that lie on those of the film from `first` on. Where it has none there is silence. */
  *#samples(part: Placed, first: number, count: number, kept: Kept): Generator<Need, Samples, Source | null> {
    const left = new Float32Array(count);
    const out: Samples = { left, right: left };
    const put = (piece: Samples, at: number) => {
      if (piece.left !== piece.right && out.left === out.right) out.right = left.slice();
      for (const side of out.left === out.right ? (['left'] as const) : (['left', 'right'] as const)) { const x = piece[side]; const [a, b] = [Math.max(0, -at), Math.min(x.length, count - at)]; if (b > a) out[side].set(x.subarray(a, b), at + a); }
    };
    const run = this.#runs.get(part);
    const own = (): Source => { const { samples } = madeFrom(part.place.layer); return { left: samples, right: samples }; };
    if (!run) {
      const zero = samplesAt(part.from - part.at(part.from));
      const source = part.make ? own() : yield { media: part.media!, from: Math.max(0, first - zero), to: Math.max(0, first + count - zero) };
      if (source) put(source, zero + (source.from ?? 0) - first);
      return out;
    }
    for (let k = Math.max(0, Math.floor((first - run.first) / CHUNK)); run.first + k * CHUNK < Math.min(run.end, first + count); k++) {
      const name = `bent ${run.key} ${k}`;
      let piece = kept.get(name) as Samples | undefined;
      if (!piece) {
        const chunk = chunkOf(run.at, run.first + k * CHUNK, Math.min(CHUNK, run.end - run.first - k * CHUNK));
        const source = chunk.to <= chunk.from ? null : part.make ? own() : yield { media: part.media!, from: Math.max(0, chunk.from), to: Math.max(0, chunk.to) };
        const none = new Float32Array(chunk.count);
        piece = source ? bend(source, run.at, chunk.first, chunk.count, keepsPitch(part)) : { left: none, right: none };
        kept.set(name, piece);
      }
      put(piece, run.first + k * CHUNK - first);
    }
    return out;
  }

  /** Listens to a file in many places, to learn what noise there is all the time. */
  *#noise(media: string, kept: Kept): Generator<Need, Float32Array | null, Source | null> {
    const { file, length = 0 } = this.film.media!.find((m) => m.id === media)!;
    const name = `noise ${file}`;
    const known = kept.get(name) as Float32Array | null | undefined;
    if (known !== undefined) return known;
    const all = samplesAt(length);
    const probes: Samples[] = [];
    const many = Math.max(1, Math.min(160, Math.floor((2 * all) / PROBE)));
    for (let n = 0; n < many; n++) { const from = Math.floor(((n + 0.5) / many) * Math.max(0, all - PROBE)); const probe = yield { media, from, to: from + PROBE }; if (probe) probes.push(probe); }
    const noise = noiseOf(probes);
    kept.set(name, noise);
    return noise;
  }
}
/** Whether others give way to it. */
const tells = (part: Placed): boolean => part.make !== undefined || part.role === 'voice' || part.role === 'effect';
/** The effects of a layer that is heard. */
const heardEffects = (place: Place): Effect[] => (isHeard(place.layer) ? place.plan.effects : []);
/** One of the film's own sound tracks. */
const isStem = (place: Place): boolean => !place.parent && place.layer.type === 'group' && place.layer.track === 'sound';
const speaks = ({ layer, plan }: Place): boolean => !('gain' in plan.still && 'pan' in plan.still) || !!plan.still.gain || !!plan.still.pan || (isHeard(layer) && plan.effects.length > 0);
/** The largest value that a setting ever has. */
const greatest = (effect: Effect, name: string): number => (name in effect.still ? Number(effect.still[name]) : Math.max(...(effect.moving.find(([n]) => n === name)?.[1].keys ?? []).map((k) => Number(k.v)), 0));

/** Exactly the samples that were asked for, so that it makes no difference how many there are around them. */
function cutTo(source: Source, { from, to }: Need): Source {
  const zero = source.from ?? 0;
  const [a, b] = [Math.max(0, from - zero), Math.max(0, to - zero)];
  const left = source.left.subarray(a, b);
  return { left, right: source.right === source.left ? left : source.right.subarray(a, b), from: zero + a };
}
/** The whole sound of a film at once. `source` has the samples of its files: all of them, or some from a number on. */
export function mix(film: Film, source: (media: string) => Source | null, { only }: { only?: ReadonlySet<string> } = {}): Samples & { parts: Placed[] } {
  const mixture = new Mixture(film, only);
  const work = mixture.stretch(0, mixture.count);
  let step = work.next();
  while (!step.done) { const all = source(step.value.media); step = work.next(all && cutTo(all, step.value)); }
  const out = silence(mixture.count);
  for (const stem of step.value.stems.values()) for (const side of ['left', 'right'] as const) for (let i = 0; i < mixture.count; i++) out[side][i]! += stem[side][i]!;
  return { ...out, parts: mixture.parts };
}
