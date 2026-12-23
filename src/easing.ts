import type { Easing } from './timeline.ts';

type Curve = (t: number) => number;

function bezier(x1: number, y1: number, x2: number, y2: number): Curve {
  const at = (a: number, b: number, m: number) => 3 * (1 - m) ** 2 * m * a + 3 * (1 - m) * m * m * b + m ** 3;
  return (t) => {
    let low = 0;
    let high = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      if (at(x1, x2, mid) < t) low = mid;
      else high = mid;
    }
    return at(y1, y2, (low + high) / 2);
  };
}

function family(name: string, easeIn: Curve): Array<[string, Curve]> {
  return [
    [`${name}.in`, easeIn],
    [`${name}.out`, (t) => 1 - easeIn(1 - t)],
    [`${name}.inOut`, (t) => (t < 0.5 ? easeIn(2 * t) / 2 : 1 - easeIn(2 - 2 * t) / 2)],
  ];
}

/** Named as in GSAP and CSS. Earlier entries win ties. */
const CURVES: Array<[string, Curve]> = [
  ['linear', (t) => t],
  ...[1, 2, 3, 4].flatMap((n) => family(`power${n}`, (t) => t ** (n + 1))),
  ...family('sine', (t) => 1 - Math.cos((t * Math.PI) / 2)),
  ['ease', bezier(0.25, 0.1, 0.25, 1)],
  ['ease-in', bezier(0.42, 0, 1, 1)],
  ['ease-out', bezier(0, 0, 0.58, 1)],
  ['ease-in-out', bezier(0.42, 0, 0.58, 1)],
  ...family('expo', (t) => (t <= 0 ? 0 : 2 ** (10 * (t - 1)) * t + t ** 6 * (1 - t))),
  ...family('circ', (t) => 1 - Math.sqrt(1 - t * t)),
  ...family('back', (t) => t * t * (2.70158 * t - 1.70158)),
];

const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** Finds the pair (a, b) with the lowest cost: a coarse grid, then a shrinking local search. */
function minimise(cost: (a: number, b: number) => number, as: number[], bs: number[]): [number, number, number] {
  let best: [number, number, number] = [as[0]!, bs[0]!, Infinity];
  const attempt = (a: number, b: number) => {
    const c = cost(a, b);
    if (c < best[2]) { best = [a, b, c]; return true; }
    return false;
  };
  for (const a of as) for (const b of bs) attempt(a, b);
  let stepA = Math.abs(as[1]! - as[0]!) / 2;
  let stepB = Math.abs(bs[1]! - bs[0]!) / 2;
  for (let i = 0; i < 60 && best[2] > 1e-6; i++) {
    const [a, b] = best;
    let moved = false;
    for (const da of [-stepA, 0, stepA]) for (const db of [-stepB, 0, stepB]) if (da || db) moved = attempt(a + da, b + db) || moved;
    if (!moved) { stepA /= 2; stepB /= 2; }
  }
  return best;
}

const range = (from: number, to: number, count: number) => Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));

export interface Fit { easing: Easing; startUs: number; endUs: number }

/**
 * Names the easing behind measured progress (0 at the start value, 1 at the end value).
 * Start and end are fitted too, because motion rarely begins or ends exactly on a frame,
 * and slow tails fall below what can be measured.
 */
export function fitEasing(times: number[], progress: number[], frameUs: number): Fit {
  const start = times[0]!;
  const end = times.at(-1)!;
  const span = end - start;
  const error = (curve: Curve, s: number, e: number) => {
    if (e - s < frameUs / 2) return Infinity;
    let sum = 0;
    for (let i = 0; i < times.length; i++) sum += (curve(clamp01((times[i]! - s) / (e - s))) - progress[i]!) ** 2;
    return Math.sqrt(sum / times.length);
  };

  // Rank with a cheap grid, then refine only the promising curves.
  const slack = Math.max(frameUs * 2, span * 0.15);
  const starts = range(start - slack, start + frameUs, 5);
  const ends = range(end - frameUs, end + slack, 5);
  const ranked = CURVES.map(([name, curve], order) => {
    let rough = Infinity;
    for (const s of starts) for (const e of ends) rough = Math.min(rough, error(curve, s, e));
    return { name, curve, order, rough };
  }).sort((a, b) => a.rough - b.rough).slice(0, 6).sort((a, b) => a.order - b.order);

  let best: Fit = { easing: { name: 'custom', error: Infinity }, startUs: start, endUs: end };
  for (const { name, curve } of ranked) {
    const [s, e, err] = minimise((a, b) => error(curve, a, b), starts, ends);
    if (err < best.easing.error! - 5e-4) best = { easing: { name, error: err }, startUs: Math.round(s), endUs: Math.round(e) };
  }

  if (best.easing.error! > 0.004 && times.length > 8) {
    const spring = fitSpring(times, progress, frameUs);
    if (spring.easing.error! < best.easing.error! * 0.7) best = spring;
  }
  best.easing.error = Number(best.easing.error!.toFixed(4));
  if (best.easing.error > 0.03) {
    const at = (t: number) => progress[Math.round(t * (progress.length - 1))]!;
    return { easing: { name: 'custom', error: best.easing.error, points: range(0, 1, 11).map((t) => Number(at(t).toFixed(3))) }, startUs: start, endUs: end };
  }
  return best;
}

function fitSpring(times: number[], progress: number[], frameUs: number): Fit {
  const step = (zeta: number, omega: number, t: number) => {
    if (t <= 0) return 0;
    if (zeta >= 0.999) return 1 - Math.exp(-omega * t) * (1 + omega * t);
    const damped = omega * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * omega * t) * (Math.cos(damped * t) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(damped * t));
  };
  let best = { zeta: 1, omega: 1, start: times[0]!, error: Infinity };
  for (const start of range(times[0]! - frameUs, times[0]! + frameUs, 9)) {
    const cost = (zeta: number, logOmega: number) => {
      if (zeta < 0.03 || zeta > 1) return Infinity;
      let sum = 0;
      for (let i = 0; i < times.length; i++) sum += (step(zeta, Math.exp(logOmega), (times[i]! - start) / 1e6) - progress[i]!) ** 2;
      return Math.sqrt(sum / times.length);
    };
    const [zeta, logOmega, error] = minimise(cost, range(0.08, 1, 12), range(Math.log(2), Math.log(80), 24));
    if (error < best.error - 1e-5) best = { zeta, omega: Math.exp(logOmega), start, error };
  }
  const { zeta, omega } = best;
  return {
    startUs: Math.round(best.start),
    endUs: times.at(-1)!,
    easing: {
      name: 'spring',
      error: best.error,
      spring: { stiffness: Number((omega * omega).toFixed(1)), damping: Number((2 * zeta * omega).toFixed(2)), dampingRatio: Number(zeta.toFixed(3)) },
    },
  };
}
