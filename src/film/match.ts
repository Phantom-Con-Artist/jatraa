import { fromOklab, toEncoded, toLinear, toOklab } from './color.ts';

/**
 * Gives one picture the colours of another. Brightness follows how light and dark are spread in
 * the other picture; colour follows what shadows, midtones and lights look like there, and how
 * strongly colours differ. All in OKLab, so that equal steps look equal.
 */
type Lab = [number, number, number];
type Rgb = [number, number, number];

/** What a picture is like, from its pixels: RGBA bytes, sRGB-encoded. Transparent ones do not count. */
export interface Likeness { L: Float32Array; a: Float32Array; b: Float32Array; /** L, sorted. */ sorted: Float32Array }

export function likeness(pictures: Uint8Array[], most = 24_000): Likeness {
  const found: Lab[] = [];
  const every = Math.max(1, Math.floor(pictures.reduce((sum, p) => sum + p.length / 4, 0) / most));
  for (const pixels of pictures) for (let i = 0; i + 3 < pixels.length; i += 4 * every) if (pixels[i + 3]! > 200) found.push(toOklab([pixels[i]!, pixels[i + 1]!, pixels[i + 2]!].map((v) => toLinear(v / 255)) as Rgb));
  if (found.length < 50) throw new Error('There is too little picture to compare');
  const L = Float32Array.from(found, (c) => c[0]);
  return { L, a: Float32Array.from(found, (c) => c[1]), b: Float32Array.from(found, (c) => c[2]), sorted: L.slice().sort() };
}

const quantile = ({ sorted }: Likeness, q: number) => { const at = q * (sorted.length - 1); const i = Math.min(sorted.length - 2, Math.floor(at)); return sorted[i]! + (sorted[i + 1]! - sorted[i]!) * (at - i); };
const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));

/** Points between which brightness is bent. It rises everywhere, and nowhere too steeply for clean gradients. */
function tone(from: Likeness, to: Likeness): Array<[number, number]> {
  const shares = [0.004, 0.02, 0.06, 0.12, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.88, 0.94, 0.98, 0.996];
  const [x, y] = [shares.map((q) => quantile(from, q)), shares.map((q) => quantile(to, q))];
  // Even steps from black to white; between pictures' own ends the spread decides, beyond them the slope stays gentle.
  const STEPS = 32;
  const wanted = Array.from({ length: STEPS + 1 }, (_, i) => {
    const L = i / STEPS;
    if (L <= x[0]!) return y[0]! - (x[0]! - L) * 0.6;
    if (L >= x.at(-1)!) return y.at(-1)! + (L - x.at(-1)!) * 0.6;
    let k = 1;
    while (k < x.length - 1 && x[k]! < L) k++;
    const run = Math.max(1e-4, x[k]! - x[k - 1]!);
    return y[k - 1]! + ((y[k]! - y[k - 1]!) * (L - x[k - 1]!)) / run;
  });
  for (let turn = 0; turn < 3; turn++) for (let i = 1, before = wanted[0]!; i < STEPS; i++) { const own = wanted[i]!; wanted[i] = (before + 2 * own + wanted[i + 1]!) / 4; before = own; }
  const low = 0.25 / STEPS;
  const high = 2.6 / STEPS;
  const middle = STEPS >> 1;
  for (let i = middle + 1; i <= STEPS; i++) wanted[i] = clamp(wanted[i]!, wanted[i - 1]! + low, wanted[i - 1]! + high);
  for (let i = middle - 1; i >= 0; i--) wanted[i] = clamp(wanted[i]!, wanted[i + 1]! - high, wanted[i + 1]! - low);
  return wanted.map((v, i) => [i / STEPS, clamp(v, 0, 1)]);
}
const bend = (points: Array<[number, number]>, L: number) => { const at = clamp(L, 0, 1) * (points.length - 1); const i = Math.min(points.length - 2, Math.floor(at)); return points[i]![1] + (points[i + 1]![1] - points[i]![1]) * (at - i); };

/** The usual tint at each brightness. Where a picture has little of a brightness, its overall tint stands in. */
function tints({ L, a, b }: Likeness): (L: number) => [number, number] {
  const COUNT = 25;
  const overall = [a.reduce((s, v) => s + v, 0) / a.length, b.reduce((s, v) => s + v, 0) / b.length] as const;
  const sums = Array.from({ length: COUNT }, () => [overall[0], overall[1], 1].map((v) => v * a.length * 0.004) as Lab);
  for (let i = 0; i < L.length; i++) {
    const at = clamp(L[i]!, 0, 1) * (COUNT - 1);
    for (let k = Math.max(0, Math.floor(at) - 3); k <= Math.min(COUNT - 1, Math.ceil(at) + 3); k++) { const w = Math.exp(-((k - at) ** 2) / 2.9); const sum = sums[k]!; sum[0] += a[i]! * w; sum[1] += b[i]! * w; sum[2] += w; }
  }
  const list = sums.map(([x, y, n]) => [x / n, y / n] as [number, number]);
  return (light) => { const at = clamp(light, 0, 1) * (COUNT - 1); const i = Math.min(COUNT - 2, Math.floor(at)); const p = at - i; return [list[i]![0] + (list[i + 1]![0] - list[i]![0]) * p, list[i]![1] + (list[i + 1]![1] - list[i]![1]) * p]; };
}

/** Symmetric 2 by 2 matrices: a, b, d for [[a, b], [b, d]]. */
type Sym = [number, number, number];
const spread = ({ L, a, b }: Likeness, tint: (L: number) => [number, number]): Sym => {
  let [xx, xy, yy] = [0, 0, 0];
  for (let i = 0; i < L.length; i++) { const [x, y] = tint(L[i]!); const [u, v] = [a[i]! - x, b[i]! - y]; xx += u * u; xy += u * v; yy += v * v; }
  // A trace of evenly spread colour keeps grey pictures from being blown up.
  return [xx / L.length + 4e-5, xy / L.length, yy / L.length + 4e-5];
};
const root = ([a, b, d]: Sym): Sym => { const s = Math.sqrt(Math.max(0, a * d - b * b)); const t = Math.sqrt(a + d + 2 * s); return [(a + s) / t, b / t, (d + s) / t]; };
const inverse = ([a, b, d]: Sym): Sym => { const det = a * d - b * b; return [d / det, -b / det, a / det]; };
/** p m p, which is symmetric again. */
const around = ([pa, pb, pd]: Sym, [a, b, d]: Sym): Sym => { const [x, y, z, w] = [pa * a + pb * b, pa * b + pb * d, pb * a + pd * b, pb * b + pd * d]; return [x * pa + y * pb, x * pb + y * pd, z * pb + w * pd]; };
/** The gentlest way to turn one spread of colours into another, held within reason. */
function reshape(from: Sym, to: Sym): Sym {
  const [half, back] = [root(from), inverse(root(from))];
  const [a, b, d] = around(back, root(around(half, to)));
  const [middle, reach] = [(a + d) / 2, Math.hypot((a - d) / 2, b)];
  const [large, small] = [clamp(middle + reach, 0.35, 2.1), clamp(middle - reach, 0.35, 2.1)];
  const angle = Math.atan2(b, (a - d) / 2) / 2;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [large * c * c + small * s * s, (large - small) * c * s, large * s * s + small * c * c];
}

/** The nearest colour a screen can show: as bright, less strong. */
function within([L, a, b]: Lab): Rgb {
  const fits = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1.0001);
  let rgb = fromOklab([L, a, b]);
  if (!fits(rgb)) {
    let [low, high] = [0, 1];
    for (let i = 0; i < 12; i++) { const mid = (low + high) / 2; if (fits(fromOklab([L, a * mid, b * mid]))) low = mid; else high = mid; }
    rgb = fromOklab([L, a * low, b * low]);
  }
  return rgb.map((v) => toEncoded(clamp(v, 0, 1))) as Rgb;
}

/** A change of colours, sRGB-encoded in and out. */
export function matching(from: Likeness, to: Likeness): (rgb: ArrayLike<number>) => Rgb {
  const points = tone(from, to);
  const [mine, theirs] = [tints(from), tints(to)];
  const [p, q, r] = reshape(spread(from, mine), spread(to, theirs));
  return (rgb) => {
    const [L, a, b] = toOklab([rgb[0]!, rgb[1]!, rgb[2]!].map(toLinear));
    const light = bend(points, L);
    const [x, y] = mine(L);
    const [u, v] = [a - x, b - y];
    const [tx, ty] = theirs(light);
    // Black and white have no room for a tint.
    const room = clamp(Math.min(light, 1 - light) * 12, 0, 1);
    return within([light, (tx + p * u + q * v) * room, (ty + q * u + r * v) * room]);
  };
}

const NAMES: Array<[number, string]> = [[20, 'pink'], [50, 'red-orange'], [80, 'amber'], [110, 'yellow'], [150, 'green'], [200, 'teal'], [240, 'cyan-blue'], [275, 'blue'], [315, 'violet'], [345, 'magenta'], [361, 'pink']];
/** How a picture is, in a few numbers and words. */
export function describeLikeness(one: Likeness): string {
  const tint = tints(one);
  const word = (L: number) => { const [a, b] = tint(L); const chroma = Math.hypot(a, b); return chroma < 0.012 ? 'neutral' : `${chroma > 0.05 ? 'strongly ' : ''}${NAMES.find(([end]) => ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 < end)![1]}`; };
  const [dark, middle, light] = [0.02, 0.5, 0.98].map((q) => quantile(one, q)) as Lab;
  let chroma = 0;
  for (let i = 0; i < one.a.length; i++) chroma += Math.hypot(one.a[i]!, one.b[i]!);
  const p = (v: number) => `${Math.round(v * 100)}%`;
  return `brightness ${p(dark)} to ${p(light)}, half of it below ${p(middle)}; shadows ${word(dark + 0.05)}, midtones ${word(middle)}, lights ${word(light - 0.03)}; colour ${(chroma / one.a.length).toFixed(3)}`;
}
