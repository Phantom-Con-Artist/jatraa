import { Fourier } from './fft.ts';
import { RATE, type Samples } from './samples.ts';

/**
 * What the effects on sounds do. Each changes a stretch of sound in place, and knows nothing of what came before it.
 * So whoever wants a part from the middle begins a little earlier, by `settling`, and what is heard is the same as if it had run from the start.
 */

/** Settings are read once for so many samples: every 10 ms. A stretch begins on such a step. */
export const CONTROL = 480;
/** How the settings of an effect are read: a number that stays, or one for each step. */
export interface Knobs { /** Whether it stays the same. */ still(name: string): boolean; at(name: string, k: number): number }
export const fixed = (values: Readonly<Record<string, unknown>>): Knobs => ({ still: () => true, at: (name) => Number(values[name]) });

const linear = (db: number) => 10 ** (db / 20);
const db = (x: number) => 20 * Math.log10(Math.max(1e-7, x));
const sidesOf = ({ left, right }: Samples) => (left === right ? [left] : [left, right]);
/** Makes room for two sides that differ. */
const apart = (sound: Samples) => { if (sound.left === sound.right) sound.right = sound.left.slice(); };
/** Goes through a stretch step by step. A setting that moves glides from its value at the start of a step to that at the end of it, by so much with every sample. */
function gliding(count: number, value: (k: number) => number, work: (from: number, to: number, value: number, more: number) => void) {
  let next = value(0);
  for (let k = 0, from = 0; from < count; k++, from += CONTROL) { const now = next; next = value(k + 1); work(from, Math.min(count, from + CONTROL), now, (next - now) / CONTROL); }
}

// Tone

/** Numbers of a filter that looks two samples back. */
export type Filter = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];
type Shape = 'low' | 'high' | 'bell' | 'cutLow' | 'cutHigh';
/** After Robert Bristow-Johnson. `wide` is in octaves for a bell, and otherwise how sharp the corner is. */
export function filterOf(shape: Shape, hz: number, gain = 0, wide = Math.SQRT1_2): Filter {
  const w = (2 * Math.PI * Math.max(1, Math.min(hz, RATE * 0.47))) / RATE;
  const [cos, sin] = [Math.cos(w), Math.sin(w)];
  const alpha = shape === 'bell' ? sin * Math.sinh(((Math.LN2 / 2) * wide * w) / sin) : sin / (2 * wide);
  const A = 10 ** (gain / 40);
  const root = 2 * Math.sqrt(A) * alpha;
  const by = (b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Filter => [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  switch (shape) {
    case 'bell': return by(1 + alpha * A, -2 * cos, 1 - alpha * A, 1 + alpha / A, -2 * cos, 1 - alpha / A);
    case 'low': return by(A * (A + 1 - (A - 1) * cos + root), 2 * A * (A - 1 - (A + 1) * cos), A * (A + 1 - (A - 1) * cos - root), A + 1 + (A - 1) * cos + root, -2 * (A - 1 + (A + 1) * cos), A + 1 + (A - 1) * cos - root);
    case 'high': return by(A * (A + 1 + (A - 1) * cos + root), -2 * A * (A - 1 + (A + 1) * cos), A * (A + 1 + (A - 1) * cos - root), A + 1 - (A - 1) * cos + root, 2 * (A - 1 - (A + 1) * cos), A + 1 - (A - 1) * cos - root);
    case 'cutLow': return by((1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
    case 'cutHigh': return by((1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
  }
}
/** How much a filter turns a pitch up or down, in dB. */
export function responseOf([b0, b1, b2, a1, a2]: Filter, hz: number): number {
  const w = (2 * Math.PI * hz) / RATE;
  const [c1, s1, c2, s2] = [Math.cos(w), Math.sin(w), Math.cos(2 * w), Math.sin(2 * w)];
  return 10 * Math.log10(Math.max(1e-12, ((b0 + b1 * c1 + b2 * c2) ** 2 + (b1 * s1 + b2 * s2) ** 2) / ((1 + a1 * c1 + a2 * c2) ** 2 + (a1 * s1 + a2 * s2) ** 2)));
}
/** Sends a side through a filter, whose numbers may change with every step. */
function pass(x: Float32Array, of: (k: number) => Filter, still = true) {
  let [b0, b1, b2, a1, a2] = of(0);
  let s1 = 0;
  let s2 = 0;
  for (let from = 0, k = 0; from < x.length; from += CONTROL, k++) {
    if (!still && k) [b0, b1, b2, a1, a2] = of(k);
    const to = Math.min(x.length, from + CONTROL);
    for (let i = from; i < to; i++) { const v = x[i]!; const y = b0 * v + s1; s1 = b1 * v - a1 * y + s2; s2 = b2 * v - a2 * y; x[i] = y; }
    // Numbers that are as good as nothing take a processor very long.
    if (Math.abs(s1) + Math.abs(s2) < 1e-15) s1 = s2 = 0;
  }
}

/** The parts of an equalizer: the names of their settings, and what shape each has. */
export const BANDS: ReadonlyArray<{ name: string; shape: Shape; at: string; width?: string; /** How sharp the corner is, one filter after another. */ sharp?: readonly number[] }> = [
  { name: 'cutLow', shape: 'cutLow', at: 'cutLow', sharp: [0.5412, 1.3066] }, { name: 'low', shape: 'low', at: 'lowAt' },
  { name: 'lowMid', shape: 'bell', at: 'lowMidAt', width: 'lowMidWidth' }, { name: 'highMid', shape: 'bell', at: 'highMidAt', width: 'highMidWidth' },
  { name: 'high', shape: 'high', at: 'highAt' }, { name: 'cutHigh', shape: 'cutHigh', at: 'cutHigh', sharp: [0.5412, 1.3066] },
];
/** The filters of one part of an equalizer. None when it does nothing. */
export function bandFilters(band: (typeof BANDS)[number], of: (name: string) => number): Filter[] {
  if (band.sharp) { const hz = of(band.at); return hz > 0 ? band.sharp.map((q) => filterOf(band.shape, hz, 0, q)) : []; }
  const gain = of(band.name);
  return Math.abs(gain) < 0.01 ? [] : [filterOf(band.shape, of(band.at), gain, band.width ? of(band.width) : undefined)];
}
const THROUGH: Filter = [1, 0, 0, 0, 0];
function equalize(sound: Samples, { still, at }: Knobs) {
  for (const band of BANDS) {
    const names = [band.name, band.at, ...(band.width ? [band.width] : [])];
    const stays = names.every(still);
    const now = (k: number) => bandFilters(band, (name) => at(name, k));
    if (stays && !now(0).length) continue;
    const many = band.sharp?.length ?? 1;
    const first = now(0);
    for (const x of sidesOf(sound)) for (let n = 0; n < many; n++) pass(x, stays ? () => first[n]! : (k) => now(k)[n] ?? THROUGH, stays);
  }
}

/** Narrow gaps at a hum and its overtones. They are a little wider higher up, as a hum that drifts takes its overtones further. */
function dehum(sound: Samples, { still, at }: Knobs) {
  const hz = at('at', 0);
  for (let n = 1; n <= at('overtones', 0) && n * hz < 4000; n++) for (const x of sidesOf(sound)) pass(x, (k) => filterOf('bell', n * hz, -at('amount', k), Math.log2(1 + (1.2 + n / 5) / (n * hz))), still('amount'));
}

// Loud and quiet

/** Levels are looked at for so many samples at a time: a third of a millisecond. */
const TICK = 16;
/** The loudest sample of every tick, of both sides, in dB. */
function levelsOf(sound: Samples): Float32Array {
  const { left, right } = sound;
  const out = new Float32Array(Math.ceil(left.length / TICK));
  for (let k = 0; k < out.length; k++) { let most = 0; const to = Math.min(left.length, (k + 1) * TICK); for (let i = k * TICK; i < to; i++) { const a = Math.abs(left[i]!); const b = Math.abs(right[i]!); if (a > most) most = a; if (b > most) most = b; } out[k] = db(most); }
  return out;
}
/** Turns a sound up or down by so many dB at each tick. What it was before each step is kept, so nothing jumps. */
function turn(sound: Samples, gain: Float32Array) {
  for (const x of sidesOf(sound)) {
    let last = linear(gain[0]!);
    for (let k = 0; k < gain.length; k++) {
      const next = linear(gain[Math.min(gain.length - 1, k + 1)]!);
      if (last !== 1 || next !== 1) for (let i = k * TICK, n = 0; n < TICK && i < x.length; i++, n++) x[i]! *= last + ((next - last) * n) / TICK;
      last = next;
    }
  }
}
/** Goes towards what is wanted: fast one way, slowly the other. Times are in ms. */
function follow(wanted: Float32Array, down: (k: number) => number, up: (k: number) => number, stays: boolean) {
  const share = (ms: number) => 1 - Math.exp(-TICK / ((RATE * Math.max(0.05, ms)) / 1000));
  let [d, u] = [share(down(0)), share(up(0))];
  let g = 0;
  for (let k = 0; k < wanted.length; k++) {
    if (!stays && k % 30 === 0) [d, u] = [share(down(k / 30)), share(up(k / 30))];
    const to = wanted[k]!;
    g += (to - g) * (to < g ? d : u);
    if (g > -1e-4 && to === 0) g = 0;
    wanted[k] = g;
  }
}
/** The most of what lies around each place, from so far before it to so far after it. */
function highest(x: Float32Array, before: number, after: number): Float32Array {
  const out = new Float32Array(x.length);
  const queue = new Int32Array(x.length);
  let [head, tail] = [0, 0];
  for (let k = 0, next = 0; k < x.length; k++) {
    for (; next < x.length && next <= k + after; next++) { while (tail > head && x[queue[tail - 1]!]! <= x[next]!) tail--; queue[tail++] = next; }
    while (queue[head]! < k - before) head++;
    out[k] = x[queue[head]!]!;
  }
  return out;
}

/** How much louder a level comes out of a compressor, in dB: below 0 what it is held back by. */
export function heldBack(level: number, threshold: number, ratio: number, knee: number): number {
  const over = level - threshold;
  const by = 1 / Math.max(1, ratio) - 1;
  return 2 * over <= -knee ? 0 : 2 * over >= knee ? by * over : (by * (over + knee / 2) ** 2) / (2 * Math.max(1e-6, knee));
}
function compress(sound: Samples, { still, at }: Knobs) {
  const wanted = levelsOf(sound);
  const stays = ['threshold', 'ratio', 'knee'].every(still);
  let [threshold, ratio, knee] = [at('threshold', 0), at('ratio', 0), at('knee', 0)];
  for (let k = 0; k < wanted.length; k++) { if (!stays && k % 30 === 0) [threshold, ratio, knee] = [at('threshold', k / 30), at('ratio', k / 30), at('knee', k / 30)]; wanted[k] = heldBack(wanted[k]!, threshold, ratio, knee); }
  follow(wanted, (k) => at('attack', k), (k) => at('release', k), still('attack') && still('release'));
  if (!still('gain') || at('gain', 0)) for (let k = 0; k < wanted.length; k++) wanted[k]! += at('gain', Math.floor(k / 30));
  turn(sound, wanted);
}
/** Below the threshold it closes gradually, over 12 dB, so that no word is chopped off. */
function gate(sound: Samples, { still, at }: Knobs) {
  // It hears what comes a few milliseconds early, and so does not cut off how a word begins.
  const loud = highest(levelsOf(sound), Math.round((at('hold', 0) * RATE) / 1000 / TICK), Math.round((0.004 * RATE) / TICK));
  for (let k = 0; k < loud.length; k++) { const c = k / 30; const open = Math.max(0, Math.min(1, (loud[k]! - at('threshold', Math.floor(c)) + 12) / 12)); loud[k] = -at('amount', Math.floor(c)) * (1 - open * open * (3 - 2 * open)); }
  // Closing is going down here, and that is the slow way.
  follow(loud, (k) => at('release', k), (k) => at('attack', k), still('attack') && still('release'));
  turn(sound, loud);
}
/** Sharp sounds are nearly all high. Where high parts are most of what is heard, they are turned down, and nothing else. */
function deess(sound: Samples, { still, at }: Knobs) {
  const all = sidesOf(sound);
  const sharp = all.map((x) => { const high = x.slice(); pass(high, (k) => filterOf('cutLow', at('at', k)), still('at')); return high; });
  const count = sound.left.length;
  const around = 64;
  const wanted = new Float32Array(Math.ceil(count / TICK));
  for (let k = 0; k < wanted.length; k++) {
    let [high, whole] = [1e-9, 1e-9];
    for (let i = Math.max(0, k * TICK - around); i < Math.min(count, k * TICK + around); i += 2) for (let s = 0; s < all.length; s++) { high += sharp[s]![i]! ** 2; whole += all[s]![i]! ** 2; }
    const share = 10 * Math.log10(high / whole);
    wanted[k] = whole / around < 1e-6 ? 0 : -at('amount', Math.floor(k / 30)) * Math.max(0, Math.min(1, (share + 10) / 7));
  }
  follow(wanted, () => 1, () => 40, true);
  // A shelf that sinks and comes up again. Where it is flat it changes nothing at all.
  for (const x of all) {
    let [s1, s2] = [0, 0];
    for (let k = 0; k < wanted.length; k++) {
      if (wanted[k]! > -0.01 && Math.abs(s1) + Math.abs(s2) < 1e-9) { s1 = s2 = 0; continue; }
      const [b0, b1, b2, a1, a2] = filterOf('high', at('at', Math.floor(k / 30)) * 0.75, wanted[k]!);
      for (let i = k * TICK; i < Math.min(count, (k + 1) * TICK); i++) { const v = x[i]!; const y = b0 * v + s1; s1 = b1 * v - a1 * y + s2; s2 = b2 * v - a2 * y; x[i] = y; }
    }
  }
}

/** How much a sound has to be turned down at each sample so that it never gets louder than `most`. Null when it does not. It sees peaks coming. */
export function holding({ left, right }: Samples, most: number): Float32Array | null {
  const ahead = Math.round(RATE * 0.004);
  const count = left.length;
  // Halfway between two samples the wave can be higher than either, so that point is looked at too.
  const between = (x: Float32Array, i: number) => Math.abs((x[i]! + x[Math.min(count - 1, i + 1)]!) * 0.5625 - (x[Math.max(0, i - 1)]! + x[Math.min(count - 1, i + 2)]!) * 0.0625);
  let peak = 0;
  for (let i = 0; i < count; i++) { const [a, b] = [Math.abs(left[i]!), Math.abs(right[i]!)]; if (a > peak) peak = a; if (b > peak) peak = b; }
  if (peak * 1.25 <= most) return null;
  const need = new Float32Array(count);
  let deepest = 1;
  for (let i = 0; i < count; i++) { const p = Math.max(Math.abs(left[i]!), Math.abs(right[i]!), between(left, i), left === right ? 0 : between(right, i)); const n = p > most ? most / p : 1; need[i] = n; if (n < deepest) deepest = n; }
  if (deepest >= 1) return null;
  // The lowest of the next few milliseconds, then smoothed: down in time for the peak, slowly back up.
  const low = highest(need.map((n) => -n), 0, ahead);
  const [down, up] = [1 - Math.exp(-5 / ahead), 1 - Math.exp(-1 / (RATE * 0.08))];
  let g = -low[0]!;
  for (let i = 0; i < count; i++) { const to = -low[i]!; g += (to - g) * (to < g ? down : up); low[i] = Math.min(g, need[i]!); }
  return low;
}
function limit(sound: Samples, { at }: Knobs) {
  const by = (what: (k: number) => number) => { for (const x of sidesOf(sound)) gliding(x.length, what, (from, to, v, more) => { for (let i = from; i < to; i++, v += more) x[i]! *= v; }); };
  // The ceiling counts as 1 while the sound is held below it.
  by((k) => linear(at('gain', k) - at('ceiling', k)));
  const held = holding(sound, 1);
  if (held) for (const x of sidesOf(sound)) for (let i = 0; i < x.length; i++) x[i]! *= held[i]!;
  by((k) => linear(at('ceiling', k)));
}

// Overtones and width

/** Bends the wave gently. Between two samples its mean is taken, which keeps out overtones too high for the sound. */
function drive(sound: Samples, { at }: Knobs) {
  const sum = (v: number) => { const a = Math.abs(v); return a > 20 ? a - Math.LN2 : Math.log(Math.cosh(v)); };
  for (const x of sidesOf(sound)) {
    let [last, under] = [0, 0];
    gliding(x.length, (k) => linear(at('amount', k)), (from, to, hard, more) => {
      // A sound of usual loudness stays as loud as it was.
      let loud = 0.3 / Math.tanh(0.3 * hard);
      const louder = (0.3 / Math.tanh(0.3 * (hard + more * CONTROL)) - loud) / CONTROL;
      for (let i = from; i < to; i++, hard += more, loud += louder) {
        const now = x[i]! * hard;
        const area = sum(now);
        x[i] = (Math.abs(now - last) > 1e-4 ? (area - under) / (now - last) : Math.tanh((now + last) / 2)) * loud;
        last = now;
        under = area;
      }
    });
  }
}
function widen(sound: Samples, { at }: Knobs) {
  const { left, right } = sound;
  if (left === right) return;
  gliding(left.length, (k) => at('width', k), (from, to, width, more) => { for (let i = from; i < to; i++, width += more) { const middle = (left[i]! + right[i]!) / 2; const side = ((left[i]! - right[i]!) / 2) * width; left[i] = middle + side; right[i] = middle - side; } });
}

// Space

function echo(sound: Samples, { at }: Knobs) {
  const [time, repeat, tone, sides] = [Math.max(1, Math.round((at('time', 0) / 1000) * RATE)), at('repeat', 0), at('tone', 0), at('sides', 0) > 0];
  if (sides) apart(sound);
  const { left, right } = sound;
  const two = left !== right;
  const soft = 1 - Math.exp((-2 * Math.PI * (900 * 20 ** tone)) / RATE);
  const [first, second] = [new Float32Array(time), new Float32Array(two ? time : 0)];
  let [a, b, p] = [0, 0, 0];
  gliding(left.length, (k) => at('amount', k), (from, to, loud, more) => {
    for (let i = from; i < to; i++, loud += more) {
      a += (first[p]! - a) * soft;
      if (two) b += (second[p]! - b) * soft;
      // From side to side: what comes back on the left goes on to the right, and the other way round.
      if (sides) { first[p] = (left[i]! + right[i]!) / 2 + b * repeat; second[p] = a * repeat; } else { first[p] = left[i]! + a * repeat; if (two) second[p] = right[i]! + b * repeat; }
      left[i]! += a * loud;
      if (two) right[i]! += b * loud;
      if (++p === time) p = 0;
    }
  });
}

/** Sixteen long ways through a room, in samples, that share no measure, and which side hears each. */
const WAYS = [1123, 1289, 1447, 1613, 1789, 1951, 2129, 2309, 2503, 2687, 2903, 3109, 3331, 3557, 3797, 4051];
const HEARD = [[1, 1, -1, 1, 1, -1, -1, 1, -1, 1, 1, 1, -1, -1, 1, -1], [1, -1, 1, 1, -1, -1, 1, 1, 1, 1, -1, 1, -1, 1, -1, -1]] as const;
/** A room in which everything goes on from wall to wall until it has died away. */
function reverberate(sound: Samples, { at }: Knobs) {
  apart(sound);
  const count = sound.left.length;
  const [seconds, size, before, tone] = [at('seconds', 0), at('size', 0), Math.round((at('before', 0) / 1000) * RATE), at('tone', 0)];
  // What comes in is smeared first, so that a clap does not come back as many single ones.
  const into = [sound.left, sound.right].map((x, side) => {
    const wet = new Float32Array(count);
    if (before < count) wet.set(x.subarray(0, count - before), before);
    pass(wet, () => filterOf('cutLow', 110));
    for (const way of [229, 173, 613, 449]) { const line = new Float32Array(Math.round((way + side * 11) * (0.5 + size))); for (let i = 0, p = 0; i < count; i++, p = p + 1 === line.length ? 0 : p + 1) { const old = line[p]!; const v = wet[i]! + old * 0.62; line[p] = v; wet[i] = old - v * 0.62; } }
    return wet;
  });
  const lines = WAYS.map((way) => new Float32Array(Math.round(way * (0.35 + 1.3 * size))));
  const ends = lines.map((l) => l.length);
  const keep = Float64Array.from(ends, (n) => 10 ** ((-3 * n) / (seconds * RATE)));
  // Walls swallow high parts first.
  const soft = 1 - Math.exp((-2 * Math.PI * (1400 * 12 ** tone)) / RATE);
  // As loud as the sound itself, however long it rings.
  const loud = Math.sqrt((1 - (keep.reduce((a, k) => a + k * k, 0) / keep.length)) / 2);
  const places = new Int32Array(16);
  const low = new Float64Array(16);
  const back = new Float64Array(16);
  const [l, r] = into as [Float32Array, Float32Array];
  gliding(count, (k) => at('amount', k) * loud * 0.5, (from, to, amount, more) => { for (let i = from; i < to; i++, amount += more) {
    let [sum, a, b] = [0, 0, 0];
    for (let n = 0; n < 16; n++) { low[n]! += (lines[n]![places[n]!]! - low[n]!) * soft; const v = low[n]!; back[n] = v * keep[n]!; sum += back[n]!; a += v * HEARD[0][n]!; b += v * HEARD[1][n]!; }
    sum /= 8;
    const [x, y] = [l[i]!, r[i]!];
    for (let n = 0; n < 16; n++) { const p = places[n]!; lines[n]![p] = (n % 2 ? y : x) + back[n]! - sum; places[n] = p + 1 === ends[n] ? 0 : p + 1; }
    sound.left[i]! += a * amount;
    sound.right[i]! += b * amount;
  } });
}

// Noise

const SIZE = 2048;
const HOP = 512;
const fourier = new Fourier(SIZE);
const WINDOW = Float64Array.from({ length: SIZE }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE)));
/** How strong each pitch is in a stretch of sound, both sides together, from a sample on. */
function powerAt({ left, right }: Samples, from: number, re: Float64Array, im: Float64Array) {
  for (let i = 0; i < SIZE; i++) { re[i] = (left[from + i] ?? 0) * WINDOW[i]!; im[i] = (right[from + i] ?? 0) * WINDOW[i]!; }
  fourier.run(re, im);
}
/** How many samples are listened to at a time to learn what noise a file has. */
export const PROBE = SIZE + HOP * 7;
/** What of these stretches is there all the time: the noise. */
export function noiseOf(probes: readonly Samples[]): Float32Array | null {
  const [re, im] = [new Float64Array(SIZE), new Float64Array(SIZE)];
  const all = probes.filter((p) => p.left.length >= PROBE).map((probe) => {
    const power = new Float32Array(SIZE / 2 + 1);
    for (let n = 0; n < 8; n++) { powerAt(probe, n * HOP, re, im); for (let k = 0; k <= SIZE / 2; k++) { const j = (SIZE - k) % SIZE; power[k]! += (re[k]! ** 2 + im[k]! ** 2 + re[j]! ** 2 + im[j]! ** 2) / 16; } }
    return power;
  });
  // Stretches of nothing at all, as between two takes, say nothing about the noise.
  const some = all.filter((p) => p.reduce((a, b) => a + b, 0) > 1e-7);
  if (some.length < 3) return null;
  const list = new Float32Array(some.length);
  const noise = Float32Array.from({ length: SIZE / 2 + 1 }, (_, k) => { for (const [i, p] of some.entries()) list[i] = p[k]!; list.sort(); return list[Math.floor(list.length * 0.12)]! * 2; });
  // One pitch alone can be quiet by chance, so its neighbours have a say.
  return noise.map((v, k) => (k ? (noise[k - 1]! + 2 * v + (noise[k + 1] ?? v)) / 4 : v));
}
/** Turns down every pitch where little more than the noise is heard. After Ephraim and Malah, whose way leaves no chirping behind. `first` is the place of the sound in the film. */
export function denoise(sound: Samples, noise: Float32Array, { at }: Knobs, first: number) {
  const { left, right } = sound;
  const same = left === right;
  const count = left.length;
  const out = [new Float32Array(count), same ? null : new Float32Array(count)] as const;
  const [re, im] = [new Float64Array(SIZE), new Float64Array(SIZE)];
  const before = new Float64Array(SIZE / 2 + 1).fill(1);
  // Every film is cut into the same windows, wherever this stretch of it begins.
  for (let from = -(((first % HOP) + HOP) % HOP) - SIZE + HOP; from < count; from += HOP) {
    const k = Math.max(0, Math.floor(from / CONTROL));
    const [least, more] = [linear(-at('amount', k)), 10 ** (at('threshold', k) / 10)];
    powerAt(sound, from, re, im);
    for (let b = 0; b <= SIZE / 2; b++) {
      const j = (SIZE - b) % SIZE;
      const over = Math.min(1e6, (re[b]! ** 2 + im[b]! ** 2 + re[j]! ** 2 + im[j]! ** 2) / 2 / Math.max(1e-14, noise[b]! * more));
      const likely = 0.98 * before[b]! + 0.02 * Math.max(0, over - 1);
      const share = likely / (1 + likely);
      const v = Math.max(1e-6, share * over);
      const log = Math.log10(v);
      const g = Math.min(1, share * Math.exp(0.5 * (v < 0.1 ? -2.31 * log - 0.6 : v <= 1 ? -1.544 * log + 0.166 : 10 ** (-0.52 * v - 0.26))));
      before[b] = g * g * over;
      const by = Math.max(least, g);
      re[b]! *= by; im[b]! *= by;
      if (j !== b) { re[j]! *= by; im[j]! *= by; }
    }
    fourier.run(re, im, true);
    // Four windows lie over each other everywhere, and together count twice.
    for (let i = Math.max(0, -from); i < SIZE && from + i < count; i++) { const w = WINDOW[i]! / SIZE / 2; out[0][from + i]! += re[i]! * w; if (out[1]) out[1][from + i]! += im[i]! * w; }
  }
  left.set(out[0]);
  if (out[1]) right.set(out[1]);
}

// All of them

type Work = (sound: Samples, knobs: Knobs) => void;
const WORKS: Record<string, Work> = { dehum, gate, eq: equalize, deesser: deess, compressor: compress, drive, stereo: widen, echo, reverb: reverberate, limiter: limit };
/** Whether an effect rings on after the sound has ended. */
export const rings = (type: string): boolean => type === 'reverb' || type === 'echo';
/** How long before a moment an effect has to begin so that it is the same there as if it had run from the start, in seconds. */
export function settling(type: string, of: (name: string) => number): number {
  switch (type) {
    case 'denoise': return 1.2;
    case 'dehum': return 1.2;
    case 'eq': return 0.3;
    case 'gate': return Math.min(10, (of('hold') + 7 * of('release')) / 1000);
    case 'compressor': return Math.min(10, (7 * of('release')) / 1000);
    case 'deesser': return 0.4;
    case 'limiter': return 0.7;
    default: return ringing(type, of);
  }
}
/** How long an effect rings on, in seconds. */
export function ringing(type: string, of: (name: string) => number): number {
  if (type === 'reverb') return of('before') / 1000 + of('seconds') * 1.3 + 0.1;
  if (type !== 'echo') return 0;
  const [time, repeat] = [of('time') / 1000, of('repeat')];
  return Math.min(20, time * (1 + (repeat > 0.01 ? Math.ceil(Math.log(0.0006) / Math.log(repeat)) : 0)) + 0.1);
}
/** Sends a stretch of sound through one effect. Noise reduction also needs to know the noise, and where in the film the stretch begins. */
export function apply(type: string, sound: Samples, knobs: Knobs, { noise = null, first = 0 }: { noise?: Float32Array | null; first?: number } = {}) {
  const work: Work | undefined = type === 'denoise' ? (noise ? (s, k) => denoise(s, noise, k, first) : undefined) : WORKS[type];
  if (!work) return;
  if (knobs.still('mix') && knobs.at('mix', 0) >= 1) { work(sound, knobs); return; }
  const dry = sound.left.slice();
  const other = sound.left === sound.right ? dry : sound.right.slice();
  work(sound, knobs);
  for (const [x, was] of sound.left === sound.right ? ([[sound.left, dry]] as const) : ([[sound.left, dry], [sound.right, other]] as const)) gliding(x.length, (k) => knobs.at('mix', k), (from, to, mix, more) => { for (let i = from; i < to; i++, mix += more) x[i] = was[i]! + (x[i]! - was[i]!) * mix; });
}
