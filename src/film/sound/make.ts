import { RATE } from './samples.ts';

/**
 * Sound effects made from scratch, so there is nothing to license. Each comes with the second
 * inside it that has to fall on the picture.
 */
export interface Made { samples: Float32Array; land: number }
interface Wish { seconds?: number; weight: number; pitch: number; random: () => number }

const TURN = Math.PI * 2;
export const DEFAULT_SECONDS: Record<string, number> = { whoosh: 0.7, riser: 1.6, impact: 1.8, click: 0.16, tick: 0.06, swell: 4, drone: 10 };

/** -1 to 1, the same row of numbers for the same seed. */
function randomFrom(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1; };
}
const empty = (seconds: number) => new Float32Array(Math.max(1, Math.round(seconds * RATE)));
const noise = (count: number, random: () => number) => { const x = new Float32Array(count); for (let i = 0; i < count; i++) x[i] = random(); return x; };
/** Lets one band of a noise through whose pitch moves: that gives it a direction. */
function sweep(x: Float32Array, hz: (p: number) => number, q: number) {
  let [low, band] = [0, 0];
  for (let i = 0; i < x.length; i++) {
    const f = 2 * Math.sin(Math.PI * Math.min(0.22, hz(i / x.length) / RATE));
    low += f * band;
    band += f * (x[i]! - low - band / q);
    x[i] = band;
  }
}
function full(x: Float32Array) { let most = 0; for (const v of x) most = Math.max(most, Math.abs(v)); if (most) for (let i = 0; i < x.length; i++) x[i]! /= most; return x; }

const MAKERS: Record<string, (wish: Wish) => Made> = {
  /** Air moved by something passing: grows, peaks, drops away. */
  whoosh({ seconds = DEFAULT_SECONDS.whoosh!, weight, random }) {
    const x = noise(empty(seconds).length, random);
    const [top, peak] = [2600 - 1900 * weight, 0.62];
    sweep(x, (p) => 160 + top * Math.exp(-(((p - peak) / 0.26) ** 2)), 1.1);
    for (let i = 0; i < x.length; i++) { const p = i / x.length; x[i]! *= p < peak ? (p / peak) ** 2.4 : Math.exp(-(p - peak) * 9); }
    return { samples: full(x), land: seconds * peak };
  },
  /** Expectation: ends exactly where it lands. */
  riser({ seconds = DEFAULT_SECONDS.riser!, weight, random }) {
    const x = noise(empty(seconds).length, random);
    sweep(x, (p) => 180 + (2400 - 1400 * weight) * p ** 2.2, 1.6);
    let phase = 0;
    for (let i = 0; i < x.length; i++) { const p = i / x.length; phase += (TURN * (55 + 55 * p * p)) / RATE; x[i] = (x[i]! * 0.8 + Math.sin(phase) * 0.25) * p ** 2.6 * Math.min(1, (1 - p) * 90); }
    return { samples: full(x), land: seconds };
  },
  /** A short knock, a body that falls in pitch, and a low tail. */
  impact({ seconds = DEFAULT_SECONDS.impact!, weight, random }) {
    const x = empty(seconds);
    const n = noise(x.length, random);
    const low = 110 - 45 * weight;
    let [phase, soft] = [0, 0];
    for (let i = 0; i < x.length; i++) {
      const t = i / RATE;
      phase += (TURN * (low * 0.5 + low * Math.exp(-t * 22))) / RATE;
      soft += (n[i]! - soft) * 0.12;
      x[i] = Math.tanh((Math.sin(phase) * Math.exp(-t * (4.5 - 2.5 * weight)) + soft * Math.exp(-t * 42) * 1.1 + n[i]! * Math.exp(-t * 320) * 0.25) * 1.5) * Math.min(1, (seconds - t) * 20);
    }
    return { samples: full(x), land: 0.006 };
  },
  /** A small mechanism: two contacts close together, and the body they sit in. */
  click({ seconds = DEFAULT_SECONDS.click!, weight, random }) {
    const x = empty(seconds);
    const second = 0.022 + 0.01 * weight;
    for (const [at, loud] of [[0, 0.45], [second, 1]] as const) for (let i = Math.round(at * RATE); i < x.length; i++) {
      const t = i / RATE - at;
      x[i]! += loud * (random() * Math.exp(-t * 900) * 0.8 + Math.sin(TURN * (1500 - 900 * weight) * t) * Math.exp(-t * 210) + Math.sin(TURN * (240 - 90 * weight) * t) * Math.exp(-t * 60) * 0.9);
    }
    return { samples: full(x), land: second };
  },
  tick({ seconds = DEFAULT_SECONDS.tick!, weight, random }) {
    const x = empty(seconds);
    for (let i = 0; i < x.length; i++) { const t = i / RATE; x[i] = (Math.sin(TURN * (2600 - 1500 * weight) * t) + random() * 0.3) * Math.exp(-t * 170); }
    return { samples: full(x), land: 0.001 };
  },
  /** A warm chord that opens and closes. */
  swell({ seconds = DEFAULT_SECONDS.swell!, pitch, random }) {
    const x = empty(seconds);
    const parts = [1, 1.5, 2, 2.5198, 3].flatMap((m, k) => [-1, 1].map((side) => ({ hz: (pitch || 110) * m * (1 + side * 0.0016), loud: 1 / (1 + k * 0.9), phase: (random() + 1) * Math.PI, high: k > 1 })));
    for (let i = 0; i < x.length; i++) { const t = i / RATE; const open = Math.sin(Math.PI * Math.min(1, i / x.length)) ** 1.3; let v = 0; for (const q of parts) v += Math.sin(TURN * q.hz * t + q.phase) * q.loud * (q.high ? open : 1); x[i] = v * open; }
    return { samples: full(x), land: seconds / 2 };
  },
  drone({ seconds = DEFAULT_SECONDS.drone!, pitch, random }) {
    const x = empty(seconds);
    const n = noise(x.length, random);
    const hz = pitch || 55;
    const phases = [0, 1, 2].map(() => (random() + 1) * Math.PI);
    let soft = 0;
    for (let i = 0; i < x.length; i++) { const t = i / RATE; soft += (n[i]! - soft) * 0.008; x[i] = (Math.sin(TURN * hz * t + phases[0]!) * 0.7 + Math.sin(TURN * hz * 2.003 * t + phases[1]!) * 0.25 * (0.6 + 0.4 * Math.sin(TURN * 0.13 * t + phases[2]!)) + soft * 5) * Math.max(0, Math.min(1, t / 1.2, (seconds - t) / 1.2)); }
    return { samples: full(x), land: 0 };
  },
};

const kept = new Map<string, Made>();
/** The seed keeps a sound that is used twice from being an exact copy. */
export function makeSound(kind: string, { seconds, weight, pitch, seed }: { seconds?: number; weight: number; pitch: number; seed: string }): Made {
  const key = JSON.stringify([kind, seconds, weight, pitch, seed]);
  let made = kept.get(key);
  if (!made) {
    let number = 13;
    for (const c of seed) number = (Math.imul(number, 31) + c.charCodeAt(0)) | 0;
    made = MAKERS[kind]!({ seconds: seconds ? Math.min(120, Math.max(0.01, seconds)) : undefined, weight, pitch, random: randomFrom(number) });
    if (kept.size > 200) kept.clear();
    kept.set(key, made);
  }
  return made;
}
/** When a made sound is loudest, counted from its start, in seconds. */
export const landing = (kind: string, seconds: number | undefined, weight: number): number => { const s = seconds ?? DEFAULT_SECONDS[kind] ?? 1; return kind === 'whoosh' ? s * 0.62 : kind === 'riser' ? s : kind === 'impact' ? 0.006 : kind === 'click' ? 0.022 + 0.01 * weight : kind === 'swell' ? s / 2 : kind === 'tick' ? 0.001 : 0; };

/** A small room around made sounds, a little different on each side, so that they sit in one place. */
export function room({ left, right }: { left: Float32Array; right: Float32Array }, wet: number) {
  const echo = (source: Float32Array, more: number) => {
    const out = new Float32Array(source.length);
    for (const delay of [1557, 1617, 1491, 1422]) { const line = new Float32Array(delay + more); let [k, soft] = [0, 0]; for (let i = 0; i < source.length; i++) { const y = line[k]!; soft += (y - soft) * 0.45; line[k] = source[i]! + soft * 0.8; out[i]! += y * 0.25; if (++k === line.length) k = 0; } }
    for (const delay of [225, 556]) { const line = new Float32Array(delay + more); let k = 0; for (let i = 0; i < out.length; i++) { const y = line[k]!; line[k] = out[i]! + y * 0.5; out[i] = y - out[i]! * 0.5; if (++k === line.length) k = 0; } }
    return out;
  };
  const [a, b] = [echo(left, 0), echo(right, 37)];
  for (let i = 0; i < left.length; i++) { left[i]! += a[i]! * wet; right[i]! += b[i]! * wet; }
}
