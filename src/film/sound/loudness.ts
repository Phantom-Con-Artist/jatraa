import { RATE, type Samples } from './samples.ts';

/** How loud people hear it, after ITU-R BS.1770: LUFS for the whole, and the loudest sample in dB. */
export interface Loudness { lufs: number; peak: number; /** Loudness around each 100 ms, for drawing a curve. */ short: number[] }

const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));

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

export function loudness({ left, right }: Samples): Loudness {
  const [l, r] = [weighted(left), left === right ? null : weighted(right)];
  const step = RATE / 10;
  const count = Math.floor(left.length / step);
  const energy = new Float64Array(count);
  let peak = 0;
  for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i]!), Math.abs(right[i]!));
  for (let k = 0; k < count; k++) { let sum = 0; for (let i = k * step; i < (k + 1) * step; i++) { sum += l[i]! ** 2 + (r ? r[i]! ** 2 : l[i]! ** 2); } energy[k] = sum / step; }
  const loud = (e: number) => -0.691 + 10 * Math.log10(Math.max(1e-12, e));
  // Blocks of 400 ms, each starting 100 ms after the one before.
  const blocks: number[] = [];
  for (let k = 0; k + 4 <= count; k++) blocks.push((energy[k]! + energy[k + 1]! + energy[k + 2]! + energy[k + 3]!) / 4);
  const heard = blocks.filter((e) => loud(e) > -70);
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  const gate = loud(mean(heard)) - 10;
  const counted = heard.filter((e) => loud(e) > gate);
  const short = Array.from({ length: count }, (_, k) => { const part = energy.subarray(Math.max(0, k - 2), k + 2); return Number(loud(part.reduce((a, b) => a + b, 0) / part.length).toFixed(1)); });
  return { lufs: counted.length ? loud(mean(counted)) : -Infinity, peak: db(peak), short };
}

/** Turns the whole up or down to a loudness, and holds back the few peaks that would be too high. */
export function master(mix: Samples, target: number, ceiling = -1.5): { gain: number; held: number; before: Loudness } {
  const before = loudness(mix);
  if (!Number.isFinite(before.lufs)) return { gain: 0, held: 0, before };
  const gain = Math.max(-40, Math.min(30, target - before.lufs));
  const by = 10 ** (gain / 20);
  for (const side of new Set([mix.left, mix.right])) for (let i = 0; i < side.length; i++) side[i]! *= by;
  return { gain, held: hold(mix, 10 ** (ceiling / 20)), before };
}

/** A limiter that sees peaks coming. Returns how much it had to hold back, in dB. */
export function hold({ left, right }: Samples, most: number): number {
  const ahead = Math.round(RATE * 0.004);
  const count = left.length;
  // Halfway between two samples the wave can be higher than either, so that point is looked at too.
  const between = (x: Float32Array, i: number) => Math.abs((x[i]! + x[Math.min(count - 1, i + 1)]!) * 0.5625 - ((x[Math.max(0, i - 1)]! + x[Math.min(count - 1, i + 2)]!) * 0.0625));
  const need = new Float32Array(count);
  let deepest = 1;
  for (let i = 0; i < count; i++) { const p = Math.max(Math.abs(left[i]!), Math.abs(right[i]!), between(left, i), between(right, i)); need[i] = p > most ? most / p : 1; deepest = Math.min(deepest, need[i]!); }
  if (deepest >= 1) return 0;
  // The lowest of the next few milliseconds, then smoothed: down in time for the peak, slowly back up.
  const queue: number[] = [];
  let head = 0;
  const low = new Float32Array(count);
  for (let i = 0; i < count + ahead; i++) {
    if (i < count) { while (queue.length > head && need[queue.at(-1)!]! >= need[i]!) queue.pop(); queue.push(i); }
    if (i < ahead) continue;
    while (queue[head]! < i - ahead) head++;
    low[i - ahead] = need[queue[head]!]!;
    if (head > 4096) { queue.splice(0, head); head = 0; }
  }
  const [down, up] = [1 - Math.exp(-5 / ahead), 1 - Math.exp(-1 / (RATE * 0.08))];
  let g = 1;
  for (let i = 0; i < count; i++) {
    g += (low[i]! - g) * (low[i]! < g ? down : up);
    const by = Math.min(g, need[i]!);
    left[i]! *= by;
    if (left !== right) right[i]! *= by;
  }
  return db(deepest);
}
