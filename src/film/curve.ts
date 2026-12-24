/** Curves of a grade: points [[x, y], …] with a smooth line through them that never swings past them. */
export type Points = Array<[x: number, y: number]>;

/** The line through the points. With `round`, such as 360 for hues, it closes to a circle. */
export function lineThrough(points: Points, round = 0): (x: number) => number {
  let list = [...points].sort((a, b) => a[0] - b[0]);
  if (list.length === 1) return () => list[0]![1];
  if (round) list = [...list.slice(-2).map(([x, y]): [number, number] => [x - round, y]), ...list, ...list.slice(0, 2).map(([x, y]): [number, number] => [x + round, y])];
  const slope = (i: number) => (list[i + 1]![1] - list[i]![1]) / Math.max(1e-9, list[i + 1]![0] - list[i]![0]);
  const last = list.length - 1;
  const slopes = list.map((_, i) => {
    if (i === 0) return slope(0);
    if (i === last) return slope(last - 1);
    const [d0, d1] = [slope(i - 1), slope(i)];
    if (d0 * d1 <= 0) return 0;
    const [h0, h1] = [list[i]![0] - list[i - 1]![0], list[i + 1]![0] - list[i]![0]];
    const [w0, w1] = [2 * h1 + h0, h1 + 2 * h0];
    return (w0 + w1) / (w0 / d0 + w1 / d1);
  });
  return (x) => {
    if (round) x = ((x % round) + round) % round;
    if (x <= list[0]![0]) return list[0]![1];
    if (x >= list[last]![0]) return list[last]![1];
    let i = 0;
    while (x > list[i + 1]![0]) i++;
    const [[x0, y0], [x1, y1]] = [list[i]!, list[i + 1]!];
    const [h, p] = [x1 - x0, (x - x0) / Math.max(1e-9, x1 - x0)];
    const [p2, p3] = [p * p, p * p * p];
    return (2 * p3 - 3 * p2 + 1) * y0 + (p3 - 2 * p2 + p) * h * slopes[i]! + (3 * p2 - 2 * p3) * y1 + (p3 - p2) * h * slopes[i + 1]!;
  };
}

/** So many values stand for a curve on the graphics card. */
export const STEPS = 1024;
/**
 * The curves of a grade worked out beforehand, four numbers to a step: first what becomes of red,
 * green, blue and all three; then by hue its turn, strength and light; then strength by light and by strength.
 */
export interface Curves { key: string; levels: boolean; colours: boolean; rows: Float32Array }
const LEVELS = ['curveRed', 'curveGreen', 'curveBlue', 'curveAll'];
const HUE = ['curveHueHue', 'curveHueSat', 'curveHueLight'];
const STRENGTH = ['curveLightSat', 'curveSatSat'];

const known = new Map<string, Curves>();
export function curvesOf(params: Record<string, unknown>): Curves | null {
  const set = (name: string) => Array.isArray(params[name]) && (params[name] as Points).length > 0;
  if (![...LEVELS, ...HUE, ...STRENGTH].some(set)) return null;
  const key = JSON.stringify([...LEVELS, ...HUE, ...STRENGTH].map((name) => params[name] ?? null));
  let curves = known.get(key);
  if (curves) return curves;
  const rows = new Float32Array(STEPS * 4 * 3);
  const fill = (row: number, names: string[], rest: (x: number, name: string) => number, round = 0) => {
    for (const [c, name] of names.entries()) {
      const line = set(name) ? lineThrough(params[name] as Points, round) : null;
      for (let i = 0; i < STEPS; i++) { const x = round ? (i / STEPS) * round : i / (STEPS - 1); rows[(row * STEPS + i) * 4 + c] = line ? line(x) : rest(x, name); }
    }
  };
  fill(0, LEVELS, (x) => x);
  fill(1, HUE, (_, name) => (name === 'curveHueSat' ? 1 : 0), 360);
  fill(2, STRENGTH, () => 1);
  curves = { key, levels: LEVELS.some(set), colours: [...HUE, ...STRENGTH].some(set), rows };
  if (known.size > 60) known.clear();
  known.set(key, curves);
  return curves;
}

/** One value of a table, as the shader reads it. x runs from 0 to 1. */
export function fromTable({ rows }: Curves, row: number, c: number, x: number, round = false): number {
  const at = round ? (((x % 1) + 1) % 1) * STEPS : Math.max(0, Math.min(1, x)) * (STEPS - 1);
  const i = round ? Math.floor(at) % STEPS : Math.min(STEPS - 2, Math.floor(at));
  const [a, b] = [rows[(row * STEPS + i) * 4 + c]!, rows[(row * STEPS + ((i + 1) % STEPS)) * 4 + c]!];
  return a + (b - a) * (at - Math.floor(at) + (round ? 0 : Math.floor(at) - i));
}

/** The strongest colour a screen shows, as chroma in OKLab: what counts as strength 1. */
export const FULL = 0.32;
