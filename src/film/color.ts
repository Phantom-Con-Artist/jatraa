/** Colours. Films store them as text; drawing happens in linear light with the sRGB primaries. */
export type Rgba = [r: number, g: number, b: number, a: number];

const NAMES: Record<string, string> = { white: '#ffffff', black: '#000000', transparent: '#00000000' };
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const toEncoded = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** Linear RGB to OKLab, in which equal steps look equal. Matrices by Björn Ottosson. */
export function toOklab([r, g, b]: ArrayLike<number> & Iterable<number>): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r! + 0.5363325363 * g! + 0.0514459929 * b!);
  const m = Math.cbrt(0.2119034982 * r! + 0.6806995451 * g! + 0.1073969566 * b!);
  const s = Math.cbrt(0.0883024619 * r! + 0.2817188376 * g! + 0.6299787005 * b!);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

export function fromOklab([L, a, b]: [number, number, number]): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

/** Lightness 0 to 1, chroma, hue in degrees. */
export function toOklch(linear: ArrayLike<number> & Iterable<number>): [number, number, number] {
  const [L, a, b] = toOklab(linear);
  return [L, Math.hypot(a, b), (Math.atan2(b, a) * 180) / Math.PI];
}

/** Reads #rgb, #rrggbb, #rrggbbaa, rgb(), hsl() and oklch() into linear light. Null when it is not a colour. */
export function parseColor(text: unknown): Rgba | null {
  if (typeof text !== 'string') return null;
  const value = NAMES[text.trim().toLowerCase()] ?? text.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(value)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
    if (full.length !== 6 && full.length !== 8) return null;
    const at = (i: number) => parseInt(full.slice(i, i + 2), 16) / 255;
    return [toLinear(at(0)), toLinear(at(2)), toLinear(at(4)), full.length === 8 ? at(6) : 1];
  }
  const call = /^(rgba?|hsla?|oklch)\(([^)]*)\)$/.exec(value);
  if (!call) return null;
  const parts = call[2]!.split(/[\s,/]+/).filter(Boolean);
  const number = (i: number, whole = 1) => { const p = parts[i]; if (p === undefined) return NaN; return p.endsWith('%') ? (parseFloat(p) / 100) * whole : parseFloat(p); };
  const alpha = parts[3] === undefined ? 1 : clamp01(number(3));
  let rgb: [number, number, number];
  if (call[1]!.startsWith('rgb')) rgb = [0, 1, 2].map((i) => toLinear(clamp01(number(i, 255) / 255))) as [number, number, number];
  else if (call[1] === 'oklch') {
    const [L, C, h] = [number(0), number(1, 0.4), (number(2) * Math.PI) / 180];
    rgb = fromOklab([L, C * Math.cos(h), C * Math.sin(h)]).map(clamp01) as [number, number, number];
  } else {
    const [h, s, l] = [((number(0) % 360) + 360) % 360, number(1), number(2)];
    const f = (n: number) => { const k = (n + h / 30) % 12; return toLinear(l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    rgb = [f(0), f(8), f(4)];
  }
  return rgb.every(Number.isFinite) && Number.isFinite(alpha) ? [...rgb, alpha] : null;
}

export function formatColor([r, g, b, a]: Rgba): string {
  const two = (n: number) => Math.round(clamp01(n) * 255).toString(16).padStart(2, '0');
  return `#${two(toEncoded(clamp01(r)))}${two(toEncoded(clamp01(g)))}${two(toEncoded(clamp01(b)))}${a < 1 ? two(a) : ''}`;
}

/** Halfway colours that look halfway. */
export function mixColors(a: Rgba, b: Rgba, p: number): Rgba {
  const [x, y] = [toOklab(a), toOklab(b)];
  const rgb = fromOklab([0, 1, 2].map((i) => x[i]! + (y[i]! - x[i]!) * p) as [number, number, number]);
  return [Math.max(0, rgb[0]), Math.max(0, rgb[1]), Math.max(0, rgb[2]), clamp01(a[3] + (b[3] - a[3]) * p)];
}

export const luminance = ([r, g, b]: ArrayLike<number> & Iterable<number>) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;

/** The WCAG contrast ratio, 1 to 21. */
export function contrast(a: ArrayLike<number> & Iterable<number>, b: ArrayLike<number> & Iterable<number>): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
