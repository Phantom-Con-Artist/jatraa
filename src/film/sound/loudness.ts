import { holding } from './dsp.ts';
import { RATE, type Samples } from './samples.ts';

/** How loud people hear it, after ITU-R BS.1770: LUFS for the whole, and the loudest sample in dB. */
export interface Loudness { lufs: number; peak: number; /** Loudness around each 100 ms, for drawing a curve. */ short: number[] }
/** What there is to know about the loudness of a part. The whole follows from its parts. */
export interface Loud { /** How strong it is in each 100 ms, as heard. */ energy: Float64Array; /** The loudest sample. */ peak: number }

const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
const STEP = RATE / 10;
const loud = (energy: number) => -0.691 + 10 * Math.log10(Math.max(1e-12, energy));

/** The two filters that make low sounds count less and high ones a little more. */
function weighted(x: Float32Array): Float32Array {
  const out = new Float32Array(x.length);
  let [a1, a2, b1, b2, c1, c2, d1, d2] = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    const s = 1.53512485958697 * v - 2.69169618940638 * a1 + 1.19839281085285 * a2 + 1.69065929318241 * b1 - 0.73248077421585 * b2;
    a2 = a1; a1 = v; b2 = b1; b1 = s;
    const h = s - 2 * c1 + c2 + 1.99004745483398 * d1 - 0.99007225036621 * d2;
    c2 = c1; c1 = s; d2 = d1; d1 = h;
    out[i] = h;
  }
  return out;
}

/** Listens to a part of a sound. What comes before it only makes the filters settle. */
export function loudIn({ left, right }: Samples, from = 0, to = left.length): Loud {
  const early = Math.max(0, from - RATE / 2);
  const l = weighted(left.subarray(early, to));
  const r = left === right ? l : weighted(right.subarray(early, to));
  const energy = new Float64Array(Math.floor((to - from) / STEP));
  let peak = 0;
  for (let i = from; i < to; i++) { const [a, b] = [Math.abs(left[i]!), Math.abs(right[i]!)]; if (a > peak) peak = a; if (b > peak) peak = b; }
  for (let k = 0; k < energy.length; k++) { let sum = 0; const at = from - early + k * STEP; for (let i = at; i < at + STEP; i++) sum += l[i]! ** 2 + r[i]! ** 2; energy[k] = sum / STEP; }
  return { energy, peak };
}
/** The loudness of a whole whose parts were listened to one by one. */
export function loudnessOf(parts: readonly Loud[]): Loudness {
  const energy = new Float64Array(parts.reduce((n, p) => n + p.energy.length, 0));
  let at = 0;
  for (const p of parts) { energy.set(p.energy, at); at += p.energy.length; }
  // Blocks of 400 ms, each starting 100 ms after the one before.
  const blocks: number[] = [];
  for (let k = 0; k + 4 <= energy.length; k++) blocks.push((energy[k]! + energy[k + 1]! + energy[k + 2]! + energy[k + 3]!) / 4);
  const heard = blocks.filter((e) => loud(e) > -70);
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  const gate = loud(mean(heard)) - 10;
  const counted = heard.filter((e) => loud(e) > gate);
  const short = Array.from(energy, (_, k) => { const part = energy.subarray(Math.max(0, k - 2), k + 2); return Number(loud(part.reduce((a, b) => a + b, 0) / part.length).toFixed(1)); });
  return { lufs: counted.length ? loud(mean(counted)) : -Infinity, peak: db(Math.max(0, ...parts.map((p) => p.peak))), short };
}
export const loudness = (sound: Samples): Loudness => loudnessOf([loudIn(sound)]);

/** The loudest a finished sound may be, in dB. A little is left, as what is made of it for the web can swing further. */
export const CEILING = -1.5;
/** By how much a mix is turned up or down to reach a loudness, in dB. */
export const gainFor = (lufs: number, target: number): number => (Number.isFinite(lufs) ? Math.max(-40, Math.min(30, target - lufs)) : 0);

/** Turns the whole up or down to a loudness, and holds back the few peaks that would be too high. */
export function master(mix: Samples, target: number, ceiling = CEILING): { gain: number; held: number; before: Loudness } {
  const before = loudness(mix);
  if (!Number.isFinite(before.lufs)) return { gain: 0, held: 0, before };
  const gain = gainFor(before.lufs, target);
  const by = 10 ** (gain / 20);
  for (const side of new Set([mix.left, mix.right])) for (let i = 0; i < side.length; i++) side[i]! *= by;
  return { gain, held: hold(mix, 10 ** (ceiling / 20)), before };
}

/** Holds back what would get too loud. Returns by how much at most, in dB. */
export function hold(sound: Samples, most: number): number {
  const by = holding(sound, most);
  if (!by) return 0;
  let deepest = 1;
  for (const x of new Set([sound.left, sound.right])) for (let i = 0; i < x.length; i++) { x[i]! *= by[i]!; if (by[i]! < deepest) deepest = by[i]!; }
  return db(deepest);
}
