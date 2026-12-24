import { fromOklab, luminance, toEncoded, toLinear, toOklab } from './color.ts';
import { curvesOf, fromTable, FULL, type Curves } from './curve.ts';
import { HUES } from './format.ts';

/**
 * Colour grading in linear Rec. 709 light. The order and the formulas come from the author's
 * color-grading-mcp: exposure and white balance, levels, pivoted contrast, tone curve on
 * brightness, three-way wheels, curves for red, green and blue, eight hue bands and curves over
 * hue, saturation.
 */
export interface Grade {
  /** Multipliers for red, green and blue that keep brightness the same apart from exposure. */
  gains: [number, number, number];
  black: number; white: number; contrast: number;
  curve: Array<[number, number]>;
  shadows: [number, number, number]; midtones: [number, number, number]; highlights: [number, number, number]; overall: [number, number, number];
  balance: number; blend: number;
  /** For each hue: turn in degrees, strength, brightness. */
  bands: Array<[number, number, number]>;
  saturation: number;
  curves: Curves | null;
}
type Rgb = [number, number, number];

const PIVOT = 0.18;
const CENTRES = Object.values(HUES);
export const MAX_CURVE = 16;

/** The full colour of a hue on a wheel: 0 red, 60 yellow, 120 green, 240 blue. */
export function onWheel(hue: number): Rgb {
  const h = (((hue % 360) + 360) % 360) / 60;
  const x = 1 - Math.abs((h % 2) - 1);
  return ([[1, x, 0], [x, 1, 0], [0, 1, x], [0, x, 1], [x, 0, 1], [1, 0, x]] as Rgb[])[Math.min(5, Math.floor(h))]!;
}
function wheel(params: Record<string, any>, name: string): Rgb {
  const rgb = onWheel(params[`${name}Hue`] ?? 0);
  const y = luminance(rgb);
  return rgb.map((c) => (c - y) * 0.1 * (params[`${name}Color`] ?? 0) + (params[`${name}Lift`] ?? 0)) as Rgb;
}

export function readGrade(params: Record<string, any>): Grade {
  const [warm, tint] = [(params.temperature ?? 0) / 100, (params.tint ?? 0) / 100];
  const raw = [0.5 * warm + 0.25 * tint, -0.25 * tint, -0.5 * warm + 0.25 * tint].map((e) => 2 ** e) as Rgb;
  const keep = 2 ** (params.exposure ?? 0) / luminance(raw);
  const curve = Array.isArray(params.curve) && params.curve.length >= 2 ? (params.curve as Array<[number, number]>).slice(0, MAX_CURVE) : ([[0, 0], [1, 1]] as Array<[number, number]>);
  return {
    gains: raw.map((g) => g * keep) as Rgb,
    black: params.black ?? 0, white: params.white ?? 1, contrast: params.contrast ?? 1, curve,
    shadows: wheel(params, 'shadows'), midtones: wheel(params, 'midtones'), highlights: wheel(params, 'highlights'), overall: wheel(params, 'overall'),
    balance: params.balance ?? 0, blend: params.blend ?? 0.5,
    bands: Object.keys(HUES).map((hue) => [params[`${hue}Shift`] ?? 0, params[`${hue}Sat`] ?? 1, params[`${hue}Light`] ?? 0]),
    saturation: params.saturation ?? 1,
    curves: curvesOf(params),
  };
}

const smooth = (t: number) => { const p = Math.max(0, Math.min(1, t)); return p * p * (3 - 2 * p); };

/** One colour through the grade. The shader does the same on the graphics card. */
export function applyGrade(rgb: Rgb, g: Grade): Rgb {
  const balanced = rgb.map((c, i) => c * g.gains[i]! * (g.white - g.black) + g.black) as Rgb;
  const luma = luminance(balanced);
  const contrasted = g.contrast === 1 ? luma : Math.sign(luma) * PIVOT * (Math.abs(luma) / PIVOT) ** g.contrast;
  const inside = Math.max(0, Math.min(1, contrasted));
  let mapped = g.curve.at(-1)![1];
  if (inside <= g.curve[0]![0]) mapped = g.curve[0]![1];
  else for (let i = 1; i < g.curve.length; i++) { const [[x0, y0], [x1, y1]] = [g.curve[i - 1]!, g.curve[i]!]; if (inside <= x1) { mapped = y0 + ((y1 - y0) * (inside - x0)) / (x1 - x0); break; } }
  mapped += contrasted - inside;
  let out = balanced.map((c) => mapped + c - luma) as Rgb;

  const half = 0.05 + 0.2 * g.blend;
  const shift = 0.125 * g.balance;
  const toMid = smooth((mapped - (0.25 + shift - half)) / (2 * half));
  const toHigh = smooth((mapped - (0.75 + shift - half)) / (2 * half));
  out = out.map((c, i) => c + g.overall[i]! + (1 - toMid) * g.shadows[i]! + (toMid - toHigh) * g.midtones[i]! + toHigh * g.highlights[i]!) as Rgb;

  const { curves } = g;
  if (curves?.levels) out = out.map((c, i) => {
    const e = toEncoded(Math.max(0, c));
    const inside = Math.min(1, e);
    return toLinear(fromTable(curves, 0, 3, fromTable(curves, 0, i, inside)) + e - inside);
  }) as Rgb;

  if (curves?.colours || g.bands.some(([turn, sat, light]) => turn || sat !== 1 || light)) {
    const [L, a, b] = toOklab(out);
    const chroma = Math.hypot(a, b);
    const hue = (Math.atan2(b, a) * 180) / Math.PI;
    const counts = smooth((chroma - 1e-6) / (0.01 - 1e-6));
    let [turn, more, light] = [0, 0, 0];
    for (const [i, centre] of CENTRES.entries()) {
      const distance = ((((hue - centre + 180) % 360) + 360) % 360) - 180;
      const neighbour = distance < 0 ? (centre - CENTRES.at(i - 1)! + 360) % 360 : (CENTRES[(i + 1) % CENTRES.length]! - centre + 360) % 360;
      const weight = smooth(1 - Math.abs(distance) / neighbour) * counts;
      turn += weight * g.bands[i]![0];
      more += weight * (g.bands[i]![1] - 1);
      light += weight * g.bands[i]![2];
    }
    let strength = 1 + more;
    if (curves?.colours) {
      const by = (c: number) => fromTable(curves, 1, c, hue / 360, true);
      turn += by(0) * counts;
      strength *= (1 + (by(1) - 1) * counts) * fromTable(curves, 2, 0, L) * fromTable(curves, 2, 1, chroma / FULL);
      light += by(2) * counts;
    }
    const angle = ((hue + turn) * Math.PI) / 180;
    out = fromOklab([L + light, chroma * strength * Math.cos(angle), chroma * strength * Math.sin(angle)]);
  }
  const y = luminance(out);
  return out.map((c) => y + (c - y) * g.saturation) as Rgb;
}
