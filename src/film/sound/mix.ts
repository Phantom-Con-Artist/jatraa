import { walk, type Film, type Layer } from '../format.ts';
import { roughly, Scene, type Place } from '../scene.ts';
import { DEFAULT_SECONDS, landing, makeSound, room } from './make.ts';
import { RATE, type Samples } from './samples.ts';

/** A sound layer placed in the film. Times are film milliseconds. */
export interface Placed {
  id: string; role: string;
  /** A media id, or the name of a made sound. */
  media?: string; make?: string;
  /** When the first sample of the source would play, and the part that is heard. */
  zero: number; from: number; to: number;
  place: Place;
}

/** Where every sound of a film lies. */
export function placeSounds(film: Film, scene = new Scene(film, roughly)): Placed[] {
  const list: Placed[] = [];
  const off = new Set<string>();
  for (const { layer, parent } of walk(film.layers)) {
    if (layer.hidden || (parent && off.has(parent.id))) { off.add(layer.id); continue; }
    if (layer.type !== 'sound') continue;
    const place = scene.places.get(layer.id)!;
    const read = (name: string) => scene.valueAt(place, name, 0);
    const outer = place.parent ? scene.filmTime(place.parent, 0) : 0;
    const end = Math.min(film.length, place.parent ? outer + scene.lengthOf(place.parent) : film.length);
    const make = read('make') as string;
    const skip = read('skip') as number;
    let start = outer + place.start;
    let whole: number;
    if (make) {
      const [seconds, weight, lands] = [layer.length === undefined ? undefined : layer.length / 1000, read('weight') as number, read('lands') as number];
      if (lands >= 0) start = outer + lands - landing(make, seconds, weight) * 1000;
      whole = (seconds ?? DEFAULT_SECONDS[make]!) * 1000;
    } else {
      const media = film.media?.find((m) => m.id === read('src'));
      if (!media) continue;
      whole = Math.min(layer.length ?? Infinity, (media.length ?? Infinity) - skip);
    }
    const from = Math.max(0, outer, start);
    const to = Math.min(end, start + whole);
    if (to > from) list.push({ id: layer.id, role: read('role') as string, ...(make ? { make } : { media: read('src') as string }), zero: start - (make ? 0 : skip), from, to, place });
  }
  return list;
}

export const madeFrom = (layer: Layer) => makeSound(layer.make as string, { seconds: layer.length === undefined ? undefined : layer.length / 1000, weight: (layer.weight as number) ?? 0.5, pitch: (layer.pitch as number) ?? 0, seed: layer.id });

const CONTROL = 480; // how often levels are worked out: every 10 ms
const linear = (db: number) => (db <= -79 ? 0 : 10 ** (db / 20));

/** Adds up every sound of the film. `source` has the samples of media files that were read before. */
export function mix(film: Film, source: (media: string) => Samples | null, { only }: { only?: ReadonlySet<string> } = {}): Samples & { parts: Placed[] } {
  const count = Math.ceil((film.length / 1000) * RATE);
  const out: Samples = { left: new Float32Array(count), right: new Float32Array(count) };
  const effects: Samples = { left: new Float32Array(count), right: new Float32Array(count) };
  const scene = new Scene(film, roughly);
  const parts = placeSounds(film, scene).filter((p) => !only || only.has(p.id));
  const steps = Math.ceil(count / CONTROL) + 2;
  let made = false;

  /** The level of one sound at each control step, without ducking. */
  const levels = (part: Placed) => {
    const { place } = part;
    const still = (name: string) => place.plan.still[name] as number | undefined;
    const [fadeIn, fadeOut] = [still('fadeIn') ?? 0, still('fadeOut') ?? 0];
    const at = (name: string, T: number) => still(name) ?? (scene.valueAt(place, name, T) as number);
    const [first, last] = [Math.floor(((part.from / 1000) * RATE) / CONTROL), Math.ceil(((part.to / 1000) * RATE) / CONTROL) + 1];
    const [gain, pan] = [new Float32Array(last - first + 1), new Float32Array(last - first + 1)];
    for (let k = first; k <= last; k++) {
      const T = (k * CONTROL * 1000) / RATE;
      const fade = Math.min(fadeIn ? Math.max(0, Math.min(1, (T - part.from) / fadeIn)) : 1, fadeOut ? Math.max(0, Math.min(1, (part.to - T) / fadeOut)) : 1);
      gain[k - first] = linear(at('gain', T)) * Math.sin((fade * Math.PI) / 2) * (part.make ? 0.5 : 1);
      pan[k - first] = Math.max(-1, Math.min(1, at('pan', T)));
    }
    return { first, gain, pan };
  };

  const add = (part: Placed, samples: Samples, into: Samples, duck: Float32Array | null) => {
    const { first, gain, pan } = levels(part);
    const [from, to] = [Math.round((part.from / 1000) * RATE), Math.min(count, Math.round((part.to / 1000) * RATE))];
    const zero = Math.round((part.zero / 1000) * RATE);
    const stereo = samples.left !== samples.right;
    // A hard cut in the middle of a wave would click.
    const edge = part.make ? 0 : Math.min(144, (to - from) >> 1);
    for (let i = from; i < to; i++) {
      const j = i - zero;
      if (j < 0) continue;
      if (j >= samples.left.length) break;
      const k = Math.floor(i / CONTROL);
      const p = (i - k * CONTROL) / CONTROL;
      const at = k - first;
      const soft = edge ? Math.min(1, (i - from + 1) / edge, (to - i) / edge) : 1;
      const loud = (gain[at]! + (gain[at + 1]! - gain[at]!) * p) * soft * (duck ? duck[k]! + (duck[k + 1]! - duck[k]!) * p : 1);
      const side = pan[at]! + (pan[at + 1]! - pan[at]!) * p;
      if (stereo) {
        // Turning a stereo sound to one side takes the other side down.
        into.left[i]! += samples.left[j]! * loud * Math.min(1, 1 - side);
        into.right[i]! += samples.right[j]! * loud * Math.min(1, 1 + side);
      } else {
        const angle = ((side + 1) * Math.PI) / 4;
        into.left[i]! += samples.left[j]! * loud * Math.cos(angle) * Math.SQRT2;
        into.right[i]! += samples.left[j]! * loud * Math.sin(angle) * Math.SQRT2;
      }
    }
  };
  const samplesOf = (part: Placed): Samples | null => { if (part.make) { const { samples } = madeFrom(part.place.layer); return { left: samples, right: samples }; } return source(part.media!); };

  const ducked = parts.filter((p) => ((p.place.plan.still.duck as number) ?? 0) > 0);
  const others = parts.filter((p) => !ducked.includes(p));
  const front: Samples = ducked.length ? { left: new Float32Array(count), right: new Float32Array(count) } : out;
  for (const part of others) {
    const samples = samplesOf(part);
    if (!samples) continue;
    made ||= !!part.make;
    add(part, samples, part.make ? effects : ['voice', 'effect'].includes(part.role) ? front : out, null);
  }
  if (made) room(effects, 0.18);
  if (ducked.length) {
    // How loud the voices and effects are around each step, looked at a little ahead of time.
    const near = new Float32Array(steps);
    for (let k = 0; k < steps; k++) { let sum = 0; const [a, b] = [Math.max(0, k * CONTROL), Math.min(count, (k + 5) * CONTROL)]; for (let i = a; i < b; i += 4) sum += (front.left[i]! + effects.left[i]!) ** 2 + (front.right[i]! + effects.right[i]!) ** 2; near[k] = Math.max(0, Math.min(1, (10 * Math.log10(Math.max(1e-9, (sum * 4) / Math.max(1, b - a) / 2)) + 45) / 22)); }
    let level = 0;
    for (let k = 0; k < steps; k++) { level += (near[k]! - level) * (near[k]! > level ? 0.22 : 0.035); near[k] = level; }
    for (const part of ducked) { const samples = samplesOf(part); const down = part.place.plan.still.duck as number; if (samples) add(part, samples, out, near.map((n) => 10 ** ((-down * n) / 20))); }
    for (let i = 0; i < count; i++) { out.left[i]! += front.left[i]!; out.right[i]! += front.right[i]!; }
  }
  if (made) for (let i = 0; i < count; i++) { out.left[i]! += effects.left[i]!; out.right[i]! += effects.right[i]!; }
  return { ...out, parts };
}
