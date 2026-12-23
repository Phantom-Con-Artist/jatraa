/**
 * How a value gets from one key to the next. An ease is written on the key it arrives at:
 * a name, a cubic-bezier as four numbers, or a spring.
 */
export type Bezier = [x1: number, y1: number, x2: number, y2: number];
export type Ease = string | Bezier;

/** Every named curve is a bezier, so the graph editor shows and changes exactly what is played. */
export const CURVES: Record<string, Bezier> = {
  linear: [0, 0, 1, 1],
  // Named for what they are for.
  settle: [0.23, 1, 0.32, 1], travel: [0.77, 0, 0.175, 1], drive: [0.6, 0, 0.3, 1], fall: [0.5, 0, 0.85, 0.55],
  // As in CSS.
  ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1],
  // As in GSAP.
  'sine.in': [0.12, 0, 0.39, 0], 'sine.out': [0.61, 1, 0.88, 1], 'sine.inOut': [0.37, 0, 0.63, 1],
  'power1.in': [0.11, 0, 0.5, 0], 'power1.out': [0.5, 1, 0.89, 1], 'power1.inOut': [0.45, 0, 0.55, 1],
  'power2.in': [0.32, 0, 0.67, 0], 'power2.out': [0.33, 1, 0.68, 1], 'power2.inOut': [0.65, 0, 0.35, 1],
  'power3.in': [0.5, 0, 0.75, 0], 'power3.out': [0.25, 1, 0.5, 1], 'power3.inOut': [0.76, 0, 0.24, 1],
  'power4.in': [0.64, 0, 0.78, 0], 'power4.out': [0.22, 1, 0.36, 1], 'power4.inOut': [0.83, 0, 0.17, 1],
  'expo.in': [0.7, 0, 0.84, 0], 'expo.out': [0.16, 1, 0.3, 1], 'expo.inOut': [0.87, 0, 0.13, 1],
  'circ.in': [0.55, 0, 1, 0.45], 'circ.out': [0, 0.55, 0.45, 1], 'circ.inOut': [0.85, 0, 0.15, 1],
  'back.in': [0.36, 0, 0.66, -0.56], 'back.out': [0.34, 1.56, 0.64, 1], 'back.inOut': [0.68, -0.6, 0.32, 1.6],
};

/** Not beziers: hold jumps at the key, smooth runs through a key without stopping. */
export const SPECIAL = ['hold', 'smooth', 'spring', 'bounce.out', 'elastic.out'] as const;

const FAMILIES: Record<string, string> = { quad: 'power1', cubic: 'power2', quart: 'power3', quint: 'power4' };
const SPRING = /^spring(?:\(\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\))?$/;
const STEPS = /^steps\(\s*(\d+)\s*(?:,\s*(?:jump-)?end\s*)?\)$/;
const ELASTIC = /^elastic\.out\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/;
const BACK = /^back\.(in|out)\(\s*([\d.]+)\s*\)$/;
/** What GSAP and CSS call things that have a name here. */
const ALIASES: Record<string, string> = { none: 'linear', 'step-end': 'hold' };

/** One spelling for each ease, so easeOutExpo, out-expo and expo.out are the same thing. Null when unknown. */
export function canonicalEase(ease: unknown): Ease | null {
  if (Array.isArray(ease)) return ease.length === 4 && ease.every((n) => typeof n === 'number' && Number.isFinite(n)) && ease[0] >= 0 && ease[0] <= 1 && ease[2] >= 0 && ease[2] <= 1 ? ease as Bezier : null;
  if (typeof ease !== 'string') return null;
  const text = ALIASES[ease.trim()] ?? ease.trim();
  if (text in CURVES || (SPECIAL as readonly string[]).includes(text) || SPRING.test(text) || STEPS.test(text) || ELASTIC.test(text)) return text;
  const back = BACK.exec(text);
  if (back) { const by = Math.round((Number(back[2]) / 3) * 1000) / 1000; return back[1] === 'out' ? [0.3333, 1 + by, 0.6667, 1] : [0.3333, 0, 0.6667, -by]; }
  const bezier = /^cubic-bezier\(([^)]*)\)$/.exec(text)?.[1];
  if (bezier) return canonicalEase(bezier.split(',').map(Number));
  const words = text.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase().split(/[-_. ]+/).filter((w) => w !== 'ease');
  const side = words.includes('in') ? (words.includes('out') || words.includes('inout') ? 'inOut' : 'in') : words.includes('inout') ? 'inOut' : words.includes('out') ? 'out' : null;
  const family = words.find((w) => !['in', 'out', 'inout'].includes(w));
  // GSAP means the .out when only the family is given.
  if (!side) return family && words.length === 1 && `${FAMILIES[family] ?? family}.out` in CURVES ? `${FAMILIES[family] ?? family}.out` : null;
  if (!family) return { in: 'power2.in', out: 'power2.out', inOut: 'power2.inOut' }[side];
  const name = `${FAMILIES[family] ?? family}.${side}`;
  return name in CURVES || (SPECIAL as readonly string[]).includes(name) ? name : null;
}

/** The y of a cubic-bezier at x, and its slope there. */
export function bezierAt([x1, y1, x2, y2]: Bezier, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x1 === y1 && x2 === y2) return x;
  const at = (a: number, b: number, u: number) => { const v = 1 - u; return 3 * v * v * u * a + 3 * v * u * u * b + u * u * u; };
  let low = 0;
  let high = 1;
  let u = x;
  for (let i = 0; i < 40 && high - low > 1e-7; i++) {
    const off = at(x1, x2, u) - x;
    if (Math.abs(off) < 1e-8) break;
    if (off > 0) high = u; else low = u;
    const slope = 3 * (1 - u) ** 2 * x1 + 6 * (1 - u) * u * (x2 - x1) + 3 * u * u * (1 - x2);
    const next = slope > 1e-6 ? u - off / slope : -1;
    u = next > low && next < high ? next : (low + high) / 2;
  }
  return at(y1, y2, u);
}

/** A mass on a spring released at 0, pulled to 1. `omega` in radians per second. */
export function springAt(seconds: number, omega: number, damping: number): number {
  if (seconds <= 0) return 0;
  const decay = Math.exp(-damping * omega * seconds);
  if (damping < 0.9999) {
    const wd = omega * Math.sqrt(1 - damping * damping);
    return 1 - decay * (Math.cos(wd * seconds) + ((damping * omega) / wd) * Math.sin(wd * seconds));
  }
  if (damping > 1.0001) {
    const s = omega * Math.sqrt(damping * damping - 1);
    const [a, b] = [-damping * omega + s, -damping * omega - s];
    return 1 + (b * Math.exp(a * seconds) - a * Math.exp(b * seconds)) / (a - b);
  }
  return 1 - Math.exp(-omega * seconds) * (1 + omega * seconds);
}

/** spring(damping) settles by the key it is written on; spring(hz, damping) has a pitch of its own and may take longer. */
export function springOf(ease: Ease, lengthS: number): { omega: number; damping: number } | null {
  const match = typeof ease === 'string' ? SPRING.exec(ease) : null;
  if (!match) return null;
  const [first, second] = [match[1], match[2]].map((n) => (n === undefined ? undefined : Number(n)));
  if (second !== undefined) return { omega: 2 * Math.PI * Math.max(0.01, first!), damping: Math.max(0.02, second) };
  const damping = Math.max(0.05, first ?? 0.6);
  return { omega: 5.3 / (Math.min(1, damping) * Math.max(1e-3, lengthS)), damping };
}

function bounce(p: number): number {
  const n = 7.5625;
  if (p < 1 / 2.75) return n * p * p;
  if (p < 2 / 2.75) return n * (p - 1.5 / 2.75) ** 2 + 0.75;
  if (p < 2.5 / 2.75) return n * (p - 2.25 / 2.75) ** 2 + 0.9375;
  return n * (p - 2.625 / 2.75) ** 2 + 0.984375;
}

/** Progress for a share of the way p through a segment that takes lengthS seconds. A spring may still move after p = 1. */
export function easeAt(ease: Ease | undefined, p: number, lengthS = 1): number {
  if (ease === undefined) return easeAt('power2.inOut', p, lengthS);
  if (Array.isArray(ease)) return bezierAt(ease, p);
  const curve = CURVES[ease];
  if (curve) return bezierAt(curve, p);
  const spring = springOf(ease, lengthS);
  if (spring) return springAt(p * lengthS, spring.omega, spring.damping);
  if (p >= 1) return 1;
  if (ease === 'hold' || p <= 0) return 0;
  const steps = STEPS.exec(ease)?.[1];
  if (steps) return Math.floor(p * Number(steps)) / Number(steps);
  if (ease === 'bounce.out') return bounce(p);
  const elastic = ease === 'elastic.out' ? [1, 0.3] : ELASTIC.exec(ease)?.slice(1).map(Number);
  if (elastic) { const [size, period] = [Math.max(1, elastic[0]!), Math.max(0.05, elastic[1]!)]; return size * 2 ** (-10 * p) * Math.sin(((p - (period / (2 * Math.PI)) * Math.asin(1 / size)) * 2 * Math.PI) / period) + 1; }
  return p;
}

/** The bezier behind an ease, or null when it is not one. */
export const bezierOf = (ease: Ease | undefined): Bezier | null => (ease === undefined ? CURVES['power2.inOut']! : Array.isArray(ease) ? ease : CURVES[ease] ?? null);
export const isSpring = (ease: Ease | undefined): boolean => typeof ease === 'string' && ease.startsWith('spring');
