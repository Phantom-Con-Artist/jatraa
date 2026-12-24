import { formatColor, luminance, toEncoded, toLinear, toOklab } from '../../../film/color.ts';
import { FULL, lineThrough, type Points } from '../../../film/curve.ts';
import { EFFECTS, HUES, type Film, type Layer, type Spec } from '../../../film/format.ts';
import { applyGrade, MAX_CURVE, onWheel, readGrade } from '../../../film/grade.ts';
import type { Path } from '../../../film/path.ts';
import type { Point } from './handles.ts';

/** What grading by hand works out: wheels, curves and colours taken from the picture. Nothing here touches the window. */
export type Rgb = [number, number, number];

// Wheels stand as the vectorscope does: a colour that leans one way there is pushed the other way here.

/** Where a hue lies on a wheel, in degrees from the right, counter-clockwise. */
export function angleOf(hue: number): number {
  const [r, g, b] = onWheel(hue);
  const y = luminance([r, g, b]);
  return ((Math.atan2((r - y) / 1.5748, (b - y) / 1.8556) * 180) / Math.PI + 360) % 360;
}
const ANGLES = Array.from({ length: 360 }, (_, hue) => angleOf(hue));
/** The hue that lies at an angle. */
export function hueAt(angle: number): number {
  const away = (hue: number) => Math.abs((((angle - ANGLES[hue]! + 180) % 360) + 360) % 360 - 180);
  let best = 0;
  for (let hue = 1; hue < 360; hue++) if (away(hue) < away(best)) best = hue;
  return best;
}
/** Where the point of a wheel is, from -1 to 1 to the right and up. */
export const spotOf = (hue: number, amount: number): Point => { const angle = (angleOf(hue) * Math.PI) / 180; return [Math.cos(angle) * amount, Math.sin(angle) * amount]; };
/** The hue and how much of it for a point of a wheel. In the very middle the hue stays as it was. */
export function wheelAt([x, y]: Point, was: number): { hue: number; amount: number } {
  const amount = Number(Math.min(1, Math.hypot(x, y)).toFixed(3));
  return { hue: amount < 0.002 ? was : hueAt((Math.atan2(y, x) * 180) / Math.PI), amount };
}

// Curves

export const CURVES: Array<{ title: string; curves: Array<[name: string, label: string]> }> = [
  { title: 'Levels', curves: [['curveAll', 'All'], ['curveRed', 'Red'], ['curveGreen', 'Green'], ['curveBlue', 'Blue']] },
  { title: 'By hue', curves: [['curveHueHue', 'Hue'], ['curveHueSat', 'Strength'], ['curveHueLight', 'Light']] },
  { title: 'Strength', curves: [['curveLightSat', 'By light'], ['curveSatSat', 'By strength']] },
];
export const curveSpec = (name: string): Spec => EFFECTS.grade!.params[name]!;
const straight = (name: string) => name === 'curve' || curveSpec(name).over === 'level';
/** How far a curve reaches to the right: hues go round. */
export const roundOf = (name: string): number => (curveSpec(name).over === 'hue' ? 360 : 0);
/** What a curve says where nothing is changed. */
export const neutral = (name: string, x: number): number => (straight(name) ? x : curveSpec(name).min! < 0 ? 0 : 1);
export function lineOf(name: string, points: Points | null): (x: number) => number {
  if (!points?.length) return (x) => neutral(name, x);
  if (name !== 'curve') return lineThrough(points, roundOf(name));
  // The curve on brightness is the only one with corners.
  return (x) => { const i = points.findIndex(([a]) => a >= x); if (i <= 0) return points.at(i)![1]; const [[a, c], [b, d]] = [points[i - 1]!, points[i]!]; return c + ((d - c) * (x - a)) / (b - a); };
}
/** The lowest and the highest value that is shown. It grows with what the curve needs. */
export function reachOf(name: string, points: Points | null): [low: number, high: number] {
  const most = Math.max(0, ...(points ?? []).map(([, y]) => Math.abs(y)));
  if (straight(name)) return [0, most > 1 ? Math.min(4, Math.ceil(most)) : 1];
  if (curveSpec(name).min! >= 0) return [0, most > 2 ? 4 : 2];
  const near = name === 'curveHueHue' ? [60, 180] : [0.3, 1];
  return most > near[0]! ? [-near[1]!, near[1]!] : [-near[0]!, near[0]!];
}

/** A point on the line at a place, ready to be moved. Where nothing has been changed yet, others beside it keep the rest as it is. */
export function withPoint(name: string, points: Points | null, x: number): { points: Points; index: number } {
  const round = roundOf(name);
  const wide = round || 1;
  const at = (n: number) => Number(n.toFixed(round ? 1 : 4));
  const list: Points = points?.length ? points.map(([a, b]) => [a, b]) : straight(name) ? [[0, 0], [1, 1]] : [];
  const near = list.findIndex(([a]) => Math.abs(a - x) < wide * 0.02);
  if (near >= 0) return { points: list, index: near };
  if (list.length >= MAX_CURVE) return { points: list, index: list.reduce((best, [a], i) => (Math.abs(a - x) < Math.abs(list[best]![0] - x) ? i : best), 0) };
  const own: [number, number] = [at(x), Number(lineOf(name, list)(x).toFixed(4))];
  if (!list.length) {
    const beside = round ? [(x + round - 40) % round, (x + 40) % round] : [0, x - 0.25, x + 0.25, 1].filter((n, i) => i % 3 === 0 || (n > 0.04 && n < 0.96));
    list.push(...beside.map((n): [number, number] => [at(n), neutral(name, n)]));
  }
  list.push(own);
  list.sort((a, b) => a[0] - b[0]);
  return { points: list, index: list.indexOf(own) };
}
/** Moves a point, but not past those beside it. */
export function movePoint(name: string, points: Points, index: number, [x, y]: Point): Points {
  const { min, max } = curveSpec(name);
  const wide = roundOf(name) || 1;
  const gap = wide * 0.01;
  const [low, high] = [index ? points[index - 1]![0] + gap : 0, index < points.length - 1 ? points[index + 1]![0] - gap : wide];
  return points.map((p, i): [number, number] => (i === index ? [Number(Math.max(low, Math.min(high, x)).toFixed(wide > 1 ? 1 : 4)), Number(Math.max(min!, Math.min(max!, y)).toFixed(4))] : p));
}
/** Null when the points change nothing, so that nothing is kept that does nothing. */
export const orNull = (name: string, points: Points): Points | null => (points.length && points.some(([x, y]) => Math.abs(y - neutral(name, x)) > 0.0005) ? points : null);

/** What has become of a colour by the time it reaches a curve: a grade corrects before it bends. */
export function reachingCurve(name: string, params: Record<string, unknown>): (rgb: Rgb) => Rgb {
  const late = new Set(['saturation', ...Object.keys(HUES).flatMap((hue) => [`${hue}Shift`, `${hue}Sat`, `${hue}Light`]), ...CURVES.flatMap(({ curves }, i) => (i || straight(name) ? curves.map(([n]) => n) : []))]);
  const early = Object.entries(params).filter(([key, value]) => !late.has(key) && value !== undefined && value !== null && value !== EFFECTS.grade!.params[key]?.rest);
  if (!early.length) return (rgb) => rgb;
  const grade = readGrade(Object.fromEntries(early));
  return (rgb) => applyGrade(rgb.map(toLinear) as Rgb, grade).map((c) => toEncoded(Math.max(0, Math.min(1, c)))) as Rgb;
}

/** Where a colour of the picture lies along a curve. The colour is as on the screen, from 0 to 1. */
export function alongOf(name: string, rgb: Rgb): number {
  const channel = ['curveRed', 'curveGreen', 'curveBlue'].indexOf(name);
  if (channel >= 0) return rgb[channel]!;
  const linear = rgb.map(toLinear) as Rgb;
  if (name === 'curveAll') return toEncoded(luminance(linear));
  if (name === 'curve') return luminance(linear);
  const [L, a, b] = toOklab(linear);
  const { over } = curveSpec(name);
  return over === 'light' ? L : over === 'strength' ? Math.min(1, Math.hypot(a, b) / FULL) : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
}

// Colours from the picture

/** The film with nothing left but what reaches an effect: its layer up to there, or for an adjust layer all that lies behind it. */
export function reaching(film: Film, id: string, effect?: string): Film {
  let behind = false;
  const plain = (layer: Layer, more: object): Layer => { const { matte, blend, ...rest } = layer; return { ...rest, ...more } as Layer; };
  const cut = (layers: Layer[]): Layer[] | null => {
    for (const [i, layer] of layers.entries()) {
      let own: Layer | null = null;
      if (layer.id === id) {
        behind = layer.type === 'adjust';
        const effects = layer.effects ?? [];
        const at = effect === undefined ? -1 : effects.findIndex((e) => (e.id ?? e.type) === effect);
        own = plain(layer, { effects: at < 0 ? effects : effects.slice(0, at) });
      } else {
        const inside = layer.layers && cut(layer.layers);
        if (inside) own = plain(layer, { effects: [], layers: inside });
      }
      if (own) return [...(behind ? layers.slice(0, i) : []), own];
    }
    return null;
  };
  const layers = cut(film.layers) ?? [];
  return { ...film, layers, ...(behind ? {} : { background: '#00000000' }) };
}

/** The mean colour of the pixels around a place, or null where there is nothing. */
export function colourAt({ data, width, height }: { data: ArrayLike<number>; width: number; height: number }, x: number, y: number, reach = 1): Rgb | null {
  const sum = [0, 0, 0, 0];
  for (let j = Math.round(y) - reach; j <= Math.round(y) + reach; j++) for (let i = Math.round(x) - reach; i <= Math.round(x) + reach; i++) {
    if (i < 0 || j < 0 || i >= width || j >= height) continue;
    const at = (j * width + i) * 4;
    if (data[at + 3]! < 128) continue;
    for (let c = 0; c < 3; c++) sum[c]! += data[at + c]! / 255;
    sum[3]!++;
  }
  return sum[3] ? [sum[0]! / sum[3], sum[1]! / sum[3], sum[2]! / sum[3]] : null;
}
export const written = (rgb: Rgb): string => formatColor([...(rgb.map(toLinear) as Rgb), 1]);

/** Which colours an effect has to take in order to hold all of these. */
export function rangeOf(colours: Rgb[]): { pick: string; pickHue: number; pickSat: number; pickLight: number } {
  const all = colours.map((c) => toOklab(c.map(toLinear) as Rgb));
  const mean = [0, 1, 2].map((i) => all.reduce((sum, c) => sum + c[i]!, 0) / all.length) as Rgb;
  /** All but the few that lie farthest away. */
  const far = (values: number[]) => { const sorted = values.sort((a, b) => a - b); return sorted[Math.floor((sorted.length - 1) * 0.95)] ?? 0; };
  const [chroma, hue] = [Math.hypot(mean[1], mean[2]), Math.atan2(mean[2], mean[1])];
  const turns = all.filter(([, a, b]) => Math.hypot(a, b) > 0.02).map(([, a, b]) => Math.abs((((((Math.atan2(b, a) - hue) * 180) / Math.PI + 180) % 360) + 360) % 360 - 180));
  const two = (n: number) => Number(n.toFixed(2));
  // Greys have no hue that could be held to.
  return {
    pick: formatColor([...(colours.reduce((sum, c) => sum.map((v, i) => v + toLinear(c[i]!) / colours.length) as Rgb, [0, 0, 0] as Rgb)), 1]),
    pickHue: chroma < 0.02 ? 180 : Math.round(Math.max(10, Math.min(180, far(turns) + 6))),
    pickSat: two(Math.max(0.08, Math.min(1, far(all.map(([, a, b]) => Math.abs(Math.hypot(a, b) - chroma) / FULL)) + 0.06))),
    pickLight: two(Math.max(0.1, Math.min(1, far(all.map(([L]) => Math.abs(L - mean[0]))) + 0.08))),
  };
}

/** The warmth and tint that turn a colour of the picture grey. */
export function greyOf(rgb: Rgb): { temperature: number; tint: number } {
  const [r, g, b] = rgb.map((c) => Math.log2(Math.max(1e-4, toLinear(c)))) as Rgb;
  const { min, max } = curveSpec('temperature');
  const whole = (n: number) => Math.round(Math.max(min!, Math.min(max!, n * 100)));
  return { temperature: whole(b - r), tint: whole(2 * g - r - b) };
}

// Outlines

/** A smooth closed outline through points drawn by hand. What lies less than `rough` off it is left out. */
export function outlineOf(drawn: readonly Point[], rough: number): Path | null {
  const points = drawn.filter((p, i) => !i || Math.hypot(p[0] - drawn[i - 1]![0], p[1] - drawn[i - 1]![1]) > rough * 0.5);
  if (points.length < 3) return null;
  const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const few = (list: Point[]): Point[] => {
    if (list.length < 3) return list;
    const [a, b] = [list[0]!, list.at(-1)!];
    const long = distance(a, b);
    let [far, at] = [0, 0];
    for (let i = 1; i < list.length - 1; i++) { const p = list[i]!; const d = long < 1e-6 ? distance(a, p) : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / long; if (d > far) [far, at] = [d, i]; }
    return far <= rough ? [a, b] : [...few(list.slice(0, at + 1)).slice(0, -1), ...few(list.slice(at))];
  };
  const across = points.reduce((best, p, i) => (distance(p, points[0]!) > distance(points[best]!, points[0]!) ? i : best), 0);
  const corners = [...few(points.slice(0, across + 1)).slice(0, -1), ...few([...points.slice(across), points[0]!]).slice(0, -1)].filter((p, i, all) => distance(p, all[(i + 1) % all.length]!) > rough);
  if (corners.length < 3) return null;
  const around = (i: number) => corners[(i + corners.length) % corners.length]!;
  const way = (i: number): Point => { const [a, b] = [around(i - 1), around(i + 1)]; const long = distance(a, b) || 1; return [(b[0] - a[0]) / long, (b[1] - a[1]) / long]; };
  const pts: number[] = [...corners[0]!];
  for (let i = 0; i < corners.length; i++) {
    const [a, b, from, to] = [around(i), around(i + 1), way(i), way(i + 1)];
    const reach = distance(a, b) / 3;
    pts.push(a[0] + from[0] * reach, a[1] + from[1] * reach, b[0] - to[0] * reach, b[1] - to[1] * reach, b[0], b[1]);
  }
  return [{ closed: true, pts }];
}
