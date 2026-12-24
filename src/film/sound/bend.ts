import type { Samples } from './samples.ts';

/** Sound that is not played as it was recorded: faster, slower or backwards, with its pitch kept or not. What comes out lies on the samples of the film. */

/** The samples of a source, from some number on. */
export type Source = Samples & { from?: number };

const GRAIN = 1200; // half of the 50 ms that are taken from the source at a time
const SEEK = 720; // how far around its place a piece may be taken from, so that it fits the one before
const COARSE = 8;
/** Slower than this nothing is heard any more: a sound that stands still is silence. Nor is one that rushes by. */
const [SILENT, FULL] = [0.02, 0.05];
const [FAST, TOO_FAST] = [16, 20];
/** The rise of a piece over the end of the one before. */
const RISE = Float32Array.from({ length: GRAIN }, (_, n) => 0.5 - 0.5 * Math.cos((Math.PI * n) / GRAIN));
const loudAt = (speed: number): number => Math.max(0, Math.min(1, (Math.abs(speed) - SILENT) / (FULL - SILENT), (TOO_FAST - Math.abs(speed)) / (TOO_FAST - FAST)));

/** `at` says which sample of the source is due at a sample of the film. NaN is silence. */
export function bend(source: Source, at: (i: number) => number, first: number, count: number, keepPitch: boolean): Samples {
  const from = source.from ?? 0;
  const place = (i: number) => at(i) - from;
  return keepPitch ? pieced(source, place, first, count) : resampled(source, place, first, count);
}

/** How many samples of the film are worked out at a time. Such parts fit each other exactly, so that a source of any length needs little room. */
export const CHUNK = 400 * GRAIN;
export interface Chunk { first: number; count: number; /** The samples of the source it needs. */ from: number; to: number }
export function chunkOf(at: (i: number) => number, first: number, count: number): Chunk {
  let [low, high, last] = [Infinity, -Infinity, NaN];
  for (let n = -240; n <= count + 240; n += 240) {
    const now = at(first + n);
    // What rushes by is not heard, so it is not needed either.
    if (Number.isFinite(now) && !(Math.abs(now - last) > TOO_FAST * 240)) { low = Math.min(low, now); high = Math.max(high, now); }
    last = now;
  }
  return { first, count, ...(low <= high ? { from: Math.floor(low) - GRAIN - SEEK - 240 * TOO_FAST, to: Math.ceil(high) + GRAIN + SEEK + 240 * TOO_FAST } : { from: 0, to: 0 }) };
}

const ZEROS = 8;
const FINE = 256;
/** Half of the curve that a sample is smeared with, so that a sound can be read between its samples. */
const CURVE = Float32Array.from({ length: ZEROS * FINE + 2 }, (_, i) => { const x = i / FINE; return x >= ZEROS ? 0 : x === 0 ? 1 : (Math.sin(Math.PI * x) / (Math.PI * x)) * (0.5 + 0.5 * Math.cos((Math.PI * x) / ZEROS)); });

/** Plays like a tape: faster is higher. Above its own speed the highest tones are left out, as they would come back as wrong ones. */
function resampled({ left, right }: Source, place: (i: number) => number, first: number, count: number): Samples {
  const stereo = left !== right;
  const a = new Float32Array(count);
  const b = stereo ? new Float32Array(count) : a;
  let here = place(first);
  for (let n = 0; n < count; n++) {
    const next = place(first + n + 1);
    const p = here;
    const speed = next - here;
    here = next;
    if (!Number.isFinite(p)) continue;
    const loud = Number.isFinite(speed) ? loudAt(speed) : 1;
    if (!loud) continue;
    const wide = Math.max(1, Math.min(16, Math.abs(speed) || 1));
    const reach = ZEROS * wide;
    const [low, high] = [Math.max(0, Math.ceil(p - reach)), Math.min(left.length - 1, Math.floor(p + reach))];
    let [x, y] = [0, 0];
    for (let k = low; k <= high; k++) {
      const off = (Math.abs(p - k) / wide) * FINE;
      const i = off | 0;
      const w = CURVE[i]! + (CURVE[i + 1]! - CURVE[i]!) * (off - i);
      x += left[k]! * w;
      if (stereo) y += right[k]! * w;
    }
    a[n] = (x / wide) * loud;
    if (stereo) b[n] = (y / wide) * loud;
  }
  return { left: a, right: b };
}

/** How well two stretches of a sound are alike, from -1 to 1. Beyond its ends there is silence. */
function alike(list: Float32Array, p: number, q: number, way: number, long: number, step: number): number {
  const [low, high] = way > 0 ? [Math.min(p, q), Math.max(p, q)] : [Math.min(p, q) - long, Math.max(p, q) - long];
  // Only what lies inside for both can be compared.
  const [first, last] = way > 0 ? [Math.max(0, -low), Math.min(long, list.length - high)] : [Math.max(0, high + long - list.length + 1), Math.min(long, low + long + 1)];
  let [sum, one, two] = [0, 0, 0];
  for (let n = Math.ceil(first / step) * step, a = p + way * n, b = q + way * n; n < last; n += step, a += way * step, b += way * step) { const v = list[a]!; const w = list[b]!; sum += v * w; one += v * v; two += w * w; }
  // A few samples are always alike, so a short overlap counts for less.
  return one * two > 1e-12 ? ((sum / Math.sqrt(one * two)) * Math.max(0, last - first)) / long : 0;
}

const TICK = 64;
/** Where something strikes, from 0 to 1, for every 64 samples: a consonant, or a drum. */
function strikesOf(sound: Float32Array): Float32Array {
  const loud = new Float32Array(Math.ceil(sound.length / TICK));
  for (let k = 0; k < loud.length; k++) { let sum = 0; for (let i = k * TICK; i < Math.min(sound.length, (k + 1) * TICK); i++) sum += sound[i]! ** 2; loud[k] = Math.sqrt(sum / TICK); }
  return loud.map((now, k) => { let before = 0; for (let j = Math.max(0, k - 12); j < k; j++) before = Math.max(before, loud[j]!); return Math.max(0, (now - 1.5 * before) / (now + 0.004)); });
}

/** Puts short pieces of the sound together again, closer or further apart. Each is taken from where it goes on most smoothly from the one before, so the pitch stays. */
function pieced({ left, right }: Source, place: (i: number) => number, first: number, count: number): Samples {
  const stereo = left !== right;
  const a = new Float32Array(count);
  const b = stereo ? new Float32Array(count) : a;
  const all = left.length;
  // Both sides together, and a rough version of that for a first look.
  const both = stereo ? new Float32Array(all) : left;
  if (stereo) for (let i = 0; i < all; i++) both[i] = (left[i]! + right[i]!) / 2;
  const rough = new Float32Array(Math.ceil(all / COARSE));
  for (let k = 0; k < rough.length; k++) { let sum = 0; for (let i = k * COARSE; i < Math.min(all, (k + 1) * COARSE); i++) sum += both[i]!; rough[k] = sum / COARSE; }

  /**
   * When it plays faster, some of the sound is left out, but a strike must not be.
   * A piece in which one is due is taken so that the strike comes when it is due, and the piece next to it does the same.
   */
  let strikes: Float32Array | null = null;
  const struck = (goal: number, way: number, fast: number): number | null => {
    strikes ??= strikesOf(both);
    let [best, most]: [number | null, number] = [null, 0.5];
    for (let k = Math.max(0, Math.ceil((goal - GRAIN * fast) / TICK)); k < Math.min(strikes.length, (goal + GRAIN * fast) / TICK); k++) {
      if (strikes[k]! <= most) continue;
      const due = ((k * TICK - goal) * way) / fast;
      const worth = strikes[k]! * (1 - Math.abs(due) / (2 * GRAIN));
      if (worth > most) [best, most] = [Math.round(k * TICK - way * due), worth];
    }
    return best;
  };
  /** How far beside `goal` a piece starts that goes on from `next`, as they overlap for some time. */
  const fitting = (goal: number, next: number, way: number, long: number): number => {
    let [best, most] = [0, -Infinity];
    const [g, t] = [Math.round(goal / COARSE), Math.round(next / COARSE)];
    // Of places that fit as well as each other, the nearest is taken.
    for (let d = -SEEK / COARSE; d <= SEEK / COARSE; d++) { const fit = alike(rough, t, g + d, way, long / COARSE, 1) - (Math.abs(d) * COARSE * 0.02) / SEEK; if (fit > most) [best, most] = [d * COARSE, fit]; }
    const around = best;
    most = -Infinity;
    for (let d = around - COARSE; d <= around + COARSE; d++) { const fit = alike(both, Math.round(next), Math.round(goal) + d, way, long, 2) - (Math.abs(d) * 0.02) / SEEK; if (fit > most) [best, most] = [d, fit]; }
    return best;
  };

  // Where the pieces have their middle. The last one has it at the very end, so that it can meet what goes on there.
  const middles: number[] = [];
  for (let n = 0; n < count - GRAIN / 4; n += GRAIN) middles.push(n);
  middles.push(count);
  let before = null as { at: number; way: number } | null;
  for (const [k, middle] of middles.entries()) {
    const goal = place(first + middle);
    const [early, late] = [place(first + middle - 240), place(first + middle + 240)];
    const speed = Number.isFinite(early) && Number.isFinite(late) ? (late - early) / 480 : Number.isFinite(late) ? (late - goal) / 240 : (goal - early) / 240;
    const loud = Number.isFinite(goal) ? loudAt(speed || 0) : 0;
    if (!loud) { before = null; continue; }
    const way = speed < 0 ? -1 : 1;
    const [rise, fall] = [middle - (middles[k - 1] ?? middle), (middles[k + 1] ?? middle) - middle];
    let own = Math.round(goal);
    // At both ends it is exactly where it should be.
    if (k > 0 && k < middles.length - 1) {
      const strike = Math.abs(speed) > 1.02 ? struck(goal, way, Math.abs(speed)) : null;
      if (strike !== null) own = strike; else if (before && before.way === way) own += fitting(goal - way * rise, before.at, way, rise);
    }
    const [up, down] = [GRAIN / Math.max(1, rise), GRAIN / Math.max(1, fall)];
    for (let n = middle - rise; n < middle + fall; n++) {
      const i = own + way * (n - middle);
      if (i < 0 || i >= all) continue;
      const w = (n < middle ? RISE[((n - middle + rise) * up) | 0]! : 1 - RISE[((n - middle) * down) | 0]!) * loud;
      a[n]! += left[i]! * w;
      if (stereo) b[n]! += right[i]! * w;
    }
    before = { at: own, way };
  }
  return { left: a, right: b };
}
