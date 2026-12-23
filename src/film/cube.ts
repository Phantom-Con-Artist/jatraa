import { toEncoded, toLinear } from './color.ts';
import { applyGrade, type Grade } from './grade.ts';

type Rgb = [number, number, number];
/** A colour cube (3D LUT): what becomes of each colour, red fastest. */
export interface Cube { size: number; data: Float32Array; low: Rgb; high: Rgb }

/** Asks for every point of a cube what becomes of that colour. */
export function makeCube(size: number, change: (rgb: Rgb) => ArrayLike<number>): Cube {
  const data = new Float32Array(size ** 3 * 3);
  for (let b = 0, i = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++, i += 3) data.set(change([r / (size - 1), g / (size - 1), b / (size - 1)]) as ArrayLike<number>, i);
  return { size, data, low: [0, 0, 0], high: [1, 1, 1] };
}

/** A colour through a cube. Four corners of the cell are enough, and keep greys grey; the shader does the same. */
export function throughCube({ size, data, low, high }: Cube, rgb: ArrayLike<number>): Rgb {
  const at = [0, 1, 2].map((c) => Math.max(0, Math.min(1, (rgb[c]! - low[c]!) / (high[c]! - low[c]!))) * (size - 1));
  const cell = at.map((p) => Math.min(size - 2, Math.floor(p)));
  const f = at.map((p, c) => p - cell[c]!);
  const order = [0, 1, 2].sort((a, b) => f[b]! - f[a]!);
  const steps = [1, size, size * size];
  let i = cell[0]! + size * (cell[1]! + size * cell[2]!);
  const out: Rgb = [0, 0, 0];
  const add = (share: number) => { for (let c = 0; c < 3; c++) out[c]! += data[i * 3 + c]! * share; };
  add(1 - f[order[0]!]!);
  for (const [n, axis] of order.entries()) { i += steps[axis]!; add(f[axis]! - (n < 2 ? f[order[n + 1]!]! : 0)); }
  return out;
}

export function writeCube({ size, data, low, high }: Cube, title: string): string {
  const lines = [`TITLE "${title.replace(/["\n]/g, '')}"`, `LUT_3D_SIZE ${size}`];
  if (low.some((v) => v !== 0) || high.some((v) => v !== 1)) lines.push(`DOMAIN_MIN ${low.join(' ')}`, `DOMAIN_MAX ${high.join(' ')}`);
  for (let i = 0; i < data.length; i += 3) lines.push(`${short(data[i]!)} ${short(data[i + 1]!)} ${short(data[i + 2]!)}`);
  return `${lines.join('\n')}\n`;
}
const short = (n: number) => String(Number(n.toFixed(5)));

/** A grade as a cube. In and out are sRGB-encoded. */
export const cubeOf = (g: Grade, size = 33): Cube => makeCube(size, (rgb) => applyGrade(rgb.map(toLinear) as Rgb, g).map((c) => Math.max(0, Math.min(1, toEncoded(Math.max(0, c))))));

/** A .cube file as numbers. Throws in plain words when it is not one. */
export function readCube(text: string): Cube {
  let size = 0;
  let [low, high]: [Rgb, Rgb] = [[0, 0, 0], [1, 1, 1]];
  let data: Float32Array | null = null;
  let filled = 0;
  let whole = true;
  const triple = (words: string[]) => words.slice(1, 4).map(Number) as Rgb;
  for (const line of text.split(/\r?\n/)) {
    const words = line.trim().split(/\s+/);
    const first = words[0];
    if (!first || first.startsWith('#')) continue;
    if (/^[-+.\d]/.test(first)) {
      if (!data || filled + 3 > data.length) { whole = false; break; }
      for (let c = 0; c < 3; c++) data[filled++] = Number(words[c]);
    } else if (first === 'LUT_3D_SIZE') { size = Number(words[1]); if (!(size >= 2 && size <= 129)) break; data = new Float32Array(size ** 3 * 3); }
    else if (first === 'LUT_1D_SIZE') throw new Error('This .cube file holds a curve, not a colour cube');
    else if (first === 'DOMAIN_MIN') low = triple(words);
    else if (first === 'DOMAIN_MAX') high = triple(words);
    else if (first === 'LUT_3D_INPUT_RANGE') { low = [Number(words[1]), Number(words[1]), Number(words[1])]; high = [Number(words[2]), Number(words[2]), Number(words[2])]; }
  }
  if (!data || !whole || filled !== data.length || data.some((v) => !Number.isFinite(v)) || [...low, ...high].some((v) => !Number.isFinite(v))) throw new Error('This is not a complete .cube file');
  return { size, data, low, high };
}
