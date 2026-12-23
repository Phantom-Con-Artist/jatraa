import { contrast, formatColor, fromOklab, luminance, parseColor, toEncoded, toLinear, toOklab, toOklch, type Rgba } from './color.ts';

/** Colours that belong together: taken from a picture, built from one colour, checked and repaired. */
export interface Shade { color: string; share: number }

const rad = Math.PI / 180;
const inGamut = (rgb: ArrayLike<number>) => [0, 1, 2].every((i) => rgb[i]! >= -0.0005 && rgb[i]! <= 1.0005);

/** A colour from lightness, chroma and hue, as strong as a screen can show it. */
export function fromLch(L: number, C: number, h: number): Rgba {
  const at = (c: number) => fromOklab([L, c * Math.cos(h * rad), c * Math.sin(h * rad)]);
  let rgb = at(C);
  if (!inGamut(rgb)) {
    let [low, high] = [0, C];
    for (let i = 0; i < 18; i++) { const c = (low + high) / 2; if (inGamut(at(c))) low = c; else high = c; }
    rgb = at(low);
  }
  return [...(rgb.map((v) => Math.max(0, Math.min(1, v))) as [number, number, number]), 1];
}
const lch = (color: string): [number, number, number] => { const rgb = parseColor(color); if (!rgb) throw new Error(`"${color}" is not a colour`); return toOklch(rgb); };
const away = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

/** How different two colours look: 0 the same, 0.02 just visible, 1 black and white. */
export function difference(a: string, b: string): number { return away(toOklab(parseColor(a)!), toOklab(parseColor(b)!)); }

/** The colours a picture is made of, by how much of it they fill. Pixels are 8-bit RGBA. */
export function mainColors(pixels: ArrayLike<number>, most = 6): Shade[] {
  const boxes = new Map<number, { n: number; lab: [number, number, number] }>();
  const step = Math.max(1, Math.floor(pixels.length / 4 / 40_000)) * 4;
  let all = 0;
  for (let i = 0; i < pixels.length; i += step) {
    if (pixels[i + 3]! < 128) continue;
    const key = ((pixels[i]! >> 4) << 8) | ((pixels[i + 1]! >> 4) << 4) | (pixels[i + 2]! >> 4);
    const lab = toOklab([toLinear(pixels[i]! / 255), toLinear(pixels[i + 1]! / 255), toLinear(pixels[i + 2]! / 255)]);
    const box = boxes.get(key) ?? { n: 0, lab: [0, 0, 0] as [number, number, number] };
    box.n++; for (let c = 0; c < 3; c++) box.lab[c]! += lab[c]!;
    boxes.set(key, box);
    all++;
  }
  if (!all) return [];
  const points = [...boxes.values()].map(({ n, lab }) => ({ n, lab: lab.map((v) => v / n) as [number, number, number] })).sort((a, b) => b.n - a.n);
  // The next colour is the one that is both common and unlike those already chosen, so that small accents are not lost.
  const chosen = [points[0]!.lab];
  while (chosen.length < most) {
    let [best, top] = [null as null | (typeof points)[number], 0];
    for (const p of points) { const far = Math.min(...chosen.map((c) => away(c, p.lab))); const score = Math.sqrt(p.n / all) * Math.min(far, 0.35); if (far > 0.075 && p.n / all > 0.0015 && score > top) [best, top] = [p, score]; }
    if (!best) break;
    chosen.push(best.lab);
  }
  let groups = chosen.map((lab) => ({ n: 0, lab }));
  for (let round = 0; round < 6; round++) {
    const next = groups.map(() => ({ n: 0, lab: [0, 0, 0] as [number, number, number] }));
    for (const p of points) { let k = 0; for (let j = 1; j < groups.length; j++) if (away(groups[j]!.lab, p.lab) < away(groups[k]!.lab, p.lab)) k = j; next[k]!.n += p.n; for (let c = 0; c < 3; c++) next[k]!.lab[c]! += p.lab[c]! * p.n; }
    groups = next.map((g, k) => (g.n ? { n: g.n, lab: g.lab.map((v) => v / g.n) as [number, number, number] } : groups[k]!));
  }
  return groups.filter((g) => g.n).sort((a, b) => b.n - a.n).map(({ n, lab }) => ({ color: formatColor([...(fromOklab(lab).map((v) => Math.max(0, Math.min(1, v))) as [number, number, number]), 1]), share: Number((n / all).toFixed(3)) }));
}

/** Changes only the lightness of a colour, by as little as it takes, until it can be read on another. */
export function readable(color: string, on: string, least = 4.5): string {
  const back = parseColor(on)!;
  if (contrast(parseColor(color)!, back) >= least) return color;
  const [L, C, h] = lch(color);
  const tries = [1, -1].flatMap((way) => { for (let d = 0.01; L + way * d <= 1 && L + way * d >= 0; d += 0.01) { const c = fromLch(L + way * d, C, h); if (contrast(c, back) >= least) return [{ d, c }]; } return []; });
  const best = tries.sort((a, b) => a.d - b.d)[0];
  return best ? formatColor(best.c) : luminance(back) > 0.18 ? '#000000' : '#ffffff';
}

/** Where the other hues lie, seen from the first one. */
export const HARMONIES = {
  single: { about: 'one hue in many shades: calm, elegant', turns: [0, 0] },
  neighbours: { about: 'hues next to each other: natural, soft', turns: [0, 32] },
  opposite: { about: 'two hues across the circle: the strongest pull', turns: [0, 180] },
  'split opposite': { about: 'the two hues beside the opposite one: strong, less harsh', turns: [0, 152, 208] },
  triad: { about: 'three hues evenly apart: lively, playful', turns: [0, 120, 240] },
  square: { about: 'four hues evenly apart: rich, needs one to lead', turns: [0, 90, 180, 270] },
} as const;
export type Harmony = keyof typeof HARMONIES;

export interface Palette {
  /** What each colour is for. Films keep them as values, so $accent changes everywhere at once. */
  roles: Record<string, string>;
  notes: string[];
}

/** A full set of colours for a film, built around one. Text is always readable on what it stands on. */
export function buildPalette(base: string, { harmony = 'split opposite', ground = 'dark', strength = 1, turn }: { harmony?: Harmony; ground?: 'dark' | 'light' | 'colour'; strength?: number; turn?: number } = {}): Palette {
  const [L, C, h] = lch(base);
  const turns: readonly number[] = turn === undefined ? HARMONIES[harmony].turns : [0, turn];
  const strong = Math.max(0.02, Math.min(0.37, C * strength));
  const tint = Math.min(0.035, strong * 0.18);
  const hue = (i: number) => h + turns[i % turns.length]!;
  const [bg, surface, text, soft] = ground === 'dark'
    ? [fromLch(0.16, tint, h), fromLch(0.235, tint * 1.2, h), fromLch(0.965, tint * 0.35, h), fromLch(0.74, tint, h)]
    : ground === 'light'
      ? [fromLch(0.965, tint * 0.4, h), fromLch(0.915, tint * 0.7, h), fromLch(0.2, tint, h), fromLch(0.48, tint, h)]
      : [fromLch(Math.max(0.35, Math.min(0.8, L)), strong, h), fromLch(Math.max(0.28, Math.min(0.88, L + (L > 0.55 ? 0.08 : -0.08))), strong * 0.9, h), L > 0.6 ? fromLch(0.18, tint, h) : fromLch(0.98, tint * 0.3, h), L > 0.6 ? fromLch(0.36, tint * 1.5, h) : fromLch(0.88, tint, h)];
  const ground_ = formatColor(bg);
  const lift = (l: number) => (ground === 'light' ? Math.min(0.66, l) : Math.max(0.6, l));
  const accent = ground === 'colour' ? fromLch(L > 0.6 ? 0.42 : 0.88, strong, hue(1)) : fromLch(lift(L), strong, h);
  const second = fromLch(ground === 'light' ? 0.55 : 0.78, strong * 0.9, hue(ground === 'colour' ? 2 : 1));
  const third = turns.length > 2 ? fromLch(ground === 'light' ? 0.62 : 0.72, strong * 0.85, hue(ground === 'colour' ? 3 : 2)) : fromLch(ground === 'light' ? 0.75 : 0.5, strong * 0.55, h);
  const roles: Record<string, string> = { bg: ground_, surface: formatColor(surface), text: readable(formatColor(text), ground_, 7), soft: readable(formatColor(soft), ground_, 4.5), accent: readable(formatColor(accent), ground_, 3), second: readable(formatColor(second), ground_, 3), third: readable(formatColor(third), ground_, 3) };
  roles.onAccent = contrast(parseColor(roles.accent!)!, [1, 1, 1]) >= 4.5 ? '#ffffff' : readable(formatColor(fromLch(0.18, tint, h)), roles.accent!, 4.5);
  return { roles, notes: judge(roles) };
}

/** Gives colours that were chosen elsewhere their roles: the common or extreme one is the ground, the strongest the accent. */
export function assignRoles(colors: string[], ground: 'dark' | 'light' = 'dark'): Palette {
  const known = colors.map((c) => ({ c: formatColor(parseColor(c)!), v: lch(c) }));
  if (!known.length) throw new Error('There are no colours to work with');
  const byLight = [...known].sort((a, b) => a.v[0] - b.v[0]);
  const deep = ground === 'dark' ? byLight[0]! : byLight.at(-1)!;
  const far = ground === 'dark' ? byLight.at(-1)! : byLight[0]!;
  const bg = ground === 'dark' ? (deep.v[0] < 0.32 ? deep.c : formatColor(fromLch(0.17, Math.min(deep.v[1], 0.04), deep.v[2]))) : deep.v[0] > 0.88 ? deep.c : formatColor(fromLch(0.95, Math.min(deep.v[1], 0.03), deep.v[2]));
  const rest = known.filter((k) => k !== deep).sort((a, b) => b.v[1] - a.v[1]);
  const accents = rest.filter((k) => k !== far || rest.length < 3);
  // Fewer colours than roles: the same hue, lighter or darker.
  const next = (i: number) => { if (accents[i]) return accents[i]!.c; const [L, C, h] = (accents[0] ?? far).v; return formatColor(fromLch(ground === 'dark' ? (L > 0.72 ? L - 0.16 * i : L + 0.12 * i) : L < 0.5 ? L + 0.12 * i : L - 0.12 * i, C * 0.7, h)); };
  // Words are read best in a calm colour, so a strong one only lends them its hue.
  const text = readable(formatColor(far.v[1] < 0.05 && Math.abs(far.v[0] - lch(bg)[0]) > 0.5 ? parseColor(far.c)! : fromLch(ground === 'dark' ? 0.955 : 0.21, Math.min(far.v[1], 0.018), far.v[2])), bg, 7);
  const roles: Record<string, string> = { bg, surface: formatColor(fromLch(lch(bg)[0] + (ground === 'dark' ? 0.07 : -0.05), lch(bg)[1] * 1.2, lch(bg)[2])), text, soft: readable(formatColor(fromLch(ground === 'dark' ? 0.72 : 0.5, 0.02, lch(bg)[2])), bg, 4.5), accent: readable(next(0), bg, 3), second: readable(next(1), bg, 3), third: readable(next(2), bg, 3) };
  roles.onAccent = readable(ground === 'dark' ? bg : text, roles.accent!, 4.5);
  return { roles, notes: judge(roles) };
}

/** How the eye sees a colour without its red, green or blue cones. Matrices by Machado, Oliveira and Fernandes (2009), for linear light. */
const SIGHT = {
  'without red cones': [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  'without green cones': [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  'without blue cones': [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
} as const;
export type Sight = keyof typeof SIGHT;
export const seenWithout = (color: string, sight: Sight): string => { const [r, g, b] = parseColor(color)!; return formatColor([...(SIGHT[sight].map((m) => Math.max(0, Math.min(1, m[0] * r + m[1] * g + m[2] * b))) as [number, number, number]), 1]); };

/** What is wrong with a set of colours: too close, unreadable, or the same to a colour-blind viewer. */
export function judge(roles: Record<string, string>): string[] {
  const notes: string[] = [];
  const on = (a: string, b: string, least: number) => { if (roles[a] && roles[b]) { const r = contrast(parseColor(roles[a])!, parseColor(roles[b])!); if (r < least) notes.push(`${a} on ${b} has contrast ${r.toFixed(1)}, below ${least}`); } };
  on('text', 'bg', 4.5); on('text', 'surface', 4.5); on('soft', 'bg', 3); on('accent', 'bg', 3); on('onAccent', 'accent', 4.5);
  const loud = ['accent', 'second', 'third'].filter((n) => roles[n]);
  for (const [i, a] of loud.entries()) for (const b of loud.slice(i + 1)) {
    const [x, y] = [roles[a]!, roles[b]!];
    if (difference(x, y) < 0.06) { notes.push(`${a} and ${b} look nearly the same`); continue; }
    const lost = (Object.keys(SIGHT) as Sight[]).slice(0, 2).filter((s) => difference(seenWithout(x, s), seenWithout(y, s)) < 0.06);
    if (lost.length) notes.push(`${a} and ${b} look the same ${lost.join(' and ')}: never let only the colour tell them apart`);
  }
  return notes;
}

/** Steps from dark to light of one colour. */
export function ramp(color: string, steps = 9): string[] {
  const [, C, h] = lch(color);
  return Array.from({ length: steps }, (_, i) => { const L = 0.16 + (0.8 * i) / Math.max(1, steps - 1); return formatColor(fromLch(L, C * Math.min(1, 1.15 - Math.abs(L - 0.62) * 1.3), h)); });
}

/** The brightness that eyes see, 0 to 1, for an 8-bit colour. */
export const lightOf = (r: number, g: number, b: number) => toEncoded(luminance([toLinear(r / 255), toLinear(g / 255), toLinear(b / 255)]));
