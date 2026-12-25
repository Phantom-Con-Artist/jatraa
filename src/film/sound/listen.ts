import { RATE, type Samples } from './samples.ts';

/** What a sound does over time, in steps of 10 ms. Levels go from 0 to 1. */
export interface Heard {
  seconds: number;
  all: number[]; low: number[]; mid: number[]; high: number[];
  /** Moments where something begins, with how clear it is, 0 to 1. */
  onsets: Array<[seconds: number, strength: number]>;
  /** 0 when there is no steady beat. */
  tempo: number;
  beats: number[];
  /** How sure the beat is, 0 to 1. */
  sure: number;
  /** Where something is heard, between pauses of a quarter of a second or more: the phrases of a voice. */
  parts: Array<[from: number, to: number]>;
}

const HOP = RATE / 100;
const SIZE = 1024;

/** Lets through what is below or above a pitch. */
function pass(x: Float32Array, hz: number, high: boolean): Float32Array {
  const w = (2 * Math.PI * hz) / RATE;
  const [cos, alpha] = [Math.cos(w), Math.sin(w) / Math.SQRT2];
  const a0 = 1 + alpha;
  const [b0, b1] = high ? [(1 + cos) / 2 / a0, -(1 + cos) / a0] : [(1 - cos) / 2 / a0, (1 - cos) / a0];
  const [a1, a2] = [(-2 * cos) / a0, (1 - alpha) / a0];
  const out = new Float32Array(x.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) { const v = x[i]!; const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; out[i] = y; }
  return out;
}

function levels(x: Float32Array): number[] {
  const out: number[] = [];
  for (let at = 0; at < x.length; at += HOP) { let sum = 0; const end = Math.min(x.length, at + HOP * 2); for (let i = at; i < end; i++) sum += x[i]! ** 2; out.push(Math.sqrt(sum / (end - at))); }
  const loud = [...out].sort((a, b) => a - b)[Math.floor(out.length * 0.97)] || 1e-6;
  return out.map((v) => Number(Math.min(1, v / Math.max(loud, 1e-4)).toFixed(3)));
}

/** Stretches that are clearly louder than the pauses around them. */
function partsOf(x: Float32Array): Array<[number, number]> {
  const loud: number[] = [];
  for (let at = 0; at < x.length; at += HOP) { let sum = 0; const end = Math.min(x.length, at + HOP * 2); for (let i = at; i < end; i++) sum += x[i]! ** 2; loud.push(10 * Math.log10(sum / (end - at) + 1e-12)); }
  const sorted = [...loud].sort((a, b) => a - b), top = sorted[Math.floor(sorted.length * 0.95)] ?? -120, floor = sorted[Math.floor(sorted.length * 0.05)] ?? -120;
  // Between the noise of the room and the voice, closer to the noise.
  const line = Math.max(-60, Math.min(top - 14, floor + (top - floor) * 0.35));
  const found: Array<[number, number]> = [];
  for (const [i, level] of loud.entries()) { if (level < line) continue; const last = found.at(-1); if (last && i - last[1] < 25) last[1] = i + 1; else found.push([i, i + 1]); }
  return found.filter(([a, b]) => b - a >= 8).map(([a, b]) => [Number((a / 100).toFixed(2)), Number((b / 100).toFixed(2))]);
}

const window = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
const turn = Array.from({ length: SIZE / 2 }, (_, i) => [Math.cos((-2 * Math.PI * i) / SIZE), Math.sin((-2 * Math.PI * i) / SIZE)] as const);
const flip = Uint16Array.from({ length: SIZE }, (_, i) => { let r = 0; for (let b = 1, v = i; b < SIZE; b <<= 1, v >>= 1) r = (r << 1) | (v & 1); return r; });
function spectrum(x: Float32Array, at: number, re: Float32Array, im: Float32Array) {
  for (let i = 0; i < SIZE; i++) { re[flip[i]!] = (x[at + i] ?? 0) * window[i]!; im[i] = 0; }
  for (let half = 1; half < SIZE; half *= 2) for (let k = 0; k < half; k++) {
    const [c, s] = turn[(k * SIZE) / (2 * half)]!;
    for (let i = k; i < SIZE; i += half * 2) { const j = i + half; const [r, m] = [re[j]! * c - im[j]! * s, re[j]! * s + im[j]! * c]; re[j] = re[i]! - r; im[j] = im[i]! - m; re[i]! += r; im[i]! += m; }
  }
}

/** How much newly appears in the sound at each step, over bands that grow with pitch as hearing does. */
function novelty(x: Float32Array): Float32Array {
  const edges = Array.from({ length: 25 }, (_, i) => Math.round(1 + (SIZE / 2 - 1) * ((Math.exp((i / 24) * 4.2) - 1) / (Math.exp(4.2) - 1))));
  const count = Math.ceil(x.length / HOP);
  const out = new Float32Array(count);
  const [re, im] = [new Float32Array(SIZE), new Float32Array(SIZE)];
  let before = new Float32Array(24).fill(-8);
  for (let k = 0; k < count; k++) {
    spectrum(x, k * HOP - SIZE / 2, re, im);
    const now = new Float32Array(24);
    let sum = 0;
    for (let b = 0; b < 24; b++) { let e = 0; const [from, to] = [edges[b]!, Math.max(edges[b]! + 1, edges[b + 1]!)]; for (let i = from; i < to; i++) e += re[i]! ** 2 + im[i]! ** 2; now[b] = Math.log(1e-3 + e / (to - from)); sum += Math.max(0, now[b]! - before[b]!); }
    out[k] = sum;
    before = now;
  }
  out[0] = 0;
  // Compared with what is usual around it, so that quiet passages count as well.
  const flat = new Float32Array(count);
  for (let k = 0; k < count; k++) { let sum = 0; let n = 0; for (let j = Math.max(0, k - 30); j < Math.min(count, k + 30); j++) { sum += out[j]!; n++; } flat[k] = Math.max(0, out[k]! - (sum / n) * 1.1); }
  return flat;
}

function onsetsOf(flux: Float32Array): Array<[number, number]> {
  const most = [...flux].sort((a, b) => b - a)[Math.floor(flux.length * 0.002)] || 1;
  const list: Array<[number, number]> = [];
  for (let k = 1; k < flux.length - 1; k++) {
    if (flux[k]! < most * 0.12) continue;
    let top = true;
    for (let j = Math.max(0, k - 5); j <= Math.min(flux.length - 1, k + 5); j++) if (flux[j]! > flux[k]! || (flux[j] === flux[k] && j < k)) top = false;
    if (top) list.push([k / 100, Number(Math.min(1, flux[k]! / most).toFixed(2))]);
  }
  return list;
}

/** The steady beat, if there is one: the spacing that repeats best, then the row of beats that fits it. */
function beatsOf(flux: Float32Array): { tempo: number; beats: number[]; sure: number } {
  const none = { tempo: 0, beats: [], sure: 0 };
  const count = flux.length;
  if (count < 300) return none;
  const mean = flux.reduce((a, b) => a + b, 0) / count;
  const soft = Float32Array.from(flux, (_, k) => ((flux[k - 1] ?? 0) + 2 * flux[k]! + (flux[k + 1] ?? 0)) / 4 - mean);
  const like = (lag: number) => { let sum = 0; for (let k = lag; k < count; k++) sum += soft[k]! * soft[k - lag]!; return sum / (count - lag); };
  const own = like(0) || 1;
  let [best, lag] = [0, 0];
  for (let l = 30; l <= 120; l++) { // 200 down to 50 beats a minute
    const score = ((like(l) + 0.5 * like(l * 2) + (l % 2 ? 0 : 0.25 * like(l / 2))) / own) * Math.exp(-0.5 * (Math.log2(6000 / l / 118) / 0.9) ** 2);
    if (score > best) [best, lag] = [score, l];
  }
  if (!lag || best < 0.06) return none;
  // Finer than one step: the peak between its neighbours, checked over many beats.
  let exact = lag;
  { const many = Math.max(1, Math.min(16, Math.floor(count / lag / 3))); let top = -Infinity; for (let l = lag - 1; l <= lag + 1; l += 0.05) { const far = Math.round(l * many); const v = like(far) + like(far - 1) * 0.5 + like(far + 1) * 0.5; if (v > top) { top = v; exact = l; } } }
  // The best row of beats: each one likes a strong onset, and its distance from the one before.
  const [score, from] = [new Float32Array(count), new Int32Array(count).fill(-1)];
  const spread = Math.sqrt(soft.reduce((a, b) => a + b * b, 0) / count) || 1;
  for (let k = 0; k < count; k++) {
    let [top, prev] = [0, -1];
    for (let j = Math.max(0, Math.round(k - exact * 2)); j <= k - exact / 2; j++) { const v = score[j]! - 60 * Math.log((k - j) / exact) ** 2; if (v > top) [top, prev] = [v, j]; }
    score[k] = soft[k]! / spread + top;
    from[k] = prev;
  }
  let at = count - 1;
  for (let k = Math.max(0, Math.floor(count - exact)); k < count; k++) if (score[k]! > score[at]!) at = k;
  const beats: number[] = [];
  for (; at >= 0; at = from[at]!) beats.unshift(at / 100);
  const steps = beats.slice(1).map((b, i) => b - beats[i]!).sort((a, b) => a - b);
  const usual = steps[Math.floor(steps.length / 2)] ?? exact / 100;
  const regular = steps.filter((s) => Math.abs(s - usual) < 0.03).length / Math.max(1, steps.length);
  return { tempo: Number((6000 / exact).toFixed(1)), beats, sure: Number(Math.min(1, best * 1.6 * regular).toFixed(2)) };
}

export function listen({ left, right }: Samples): Heard {
  const mono = left === right ? left : Float32Array.from(left, (v, i) => (v + right[i]!) / 2);
  const flux = novelty(mono);
  return { parts: partsOf(mono), seconds: Number((mono.length / RATE).toFixed(3)), all: levels(mono), low: levels(pass(pass(mono, 160, false), 160, false)), mid: levels(pass(pass(mono, 200, true), 2500, false)), high: levels(pass(mono, 3000, true)), onsets: onsetsOf(flux), ...beatsOf(flux) };
}

/** A shape to draw: the lowest and highest sample of each stretch, -127 to 127. */
export function outline({ left, right }: Samples, perSecond = 100): number[] {
  const step = Math.max(1, Math.round(RATE / perSecond));
  const list: number[] = [];
  for (let at = 0; at < left.length; at += step) { let [low, high] = [0, 0]; const end = Math.min(left.length, at + step); for (let i = at; i < end; i += 2) { const v = (left[i]! + right[i]!) / 2; if (v < low) low = v; if (v > high) high = v; } list.push(Math.round(Math.max(-1, low) * 127), Math.round(Math.min(1, high) * 127)); }
  return list;
}
