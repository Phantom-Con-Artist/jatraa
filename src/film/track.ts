import { mixColors, parseColor, type Rgba } from './color.ts';
import { canonicalEase, easeAt, isSpring, springAt, springOf, type Ease } from './ease.ts';
import { compile, fillIn, type Env, type Expression } from './expr.ts';
import { HAIR, isAnimated, type Animated, type Key, type Kind, type Spec } from './format.ts';
import { align, bendPaths, mixPaths, parsePath, type Path } from './path.ts';

export interface Gradient { gradient: 'linear' | 'radial' | 'conic'; angle: number; x: number; y: number; radius: number; stops: Array<[number, Rgba]> }
export type Paint = Rgba | Gradient;
type Values = Record<string, Animated> | undefined;

/** The value behind $name, at the beginning when it changes over time. */
export function lookUp(values: Values, value: unknown): unknown {
  for (let depth = 0; typeof value === 'string' && value.startsWith('$') && depth < 8; depth++) {
    const found = values?.[value.slice(1)];
    value = isAnimated(found) ? found.keys?.[0]?.v ?? found.value : found;
  }
  return value;
}

export function parsePaint(value: unknown, values?: Values): Paint | null {
  value = lookUp(values, value);
  if (typeof value === 'string') return parseColor(value);
  if (typeof value !== 'object' || value === null) return null;
  const g = value as Record<string, unknown>;
  if (!['linear', 'radial', 'conic'].includes(g.gradient as string) || !Array.isArray(g.stops) || g.stops.length < 2) return null;
  const stops = g.stops.map((stop: unknown, i) => {
    const [at, color] = Array.isArray(stop) ? stop : [i / ((g.stops as unknown[]).length - 1), stop];
    return [Number(at), parseColor(lookUp(values, color))] as const;
  });
  if (stops.some(([at, color]) => !Number.isFinite(at) || !color)) return null;
  const n = (name: string, rest: number) => (typeof g[name] === 'number' ? (g[name] as number) : rest);
  return { gradient: g.gradient as Gradient['gradient'], angle: n('angle', 90), x: n('x', 0.5), y: n('y', 0.5), radius: n('radius', 0.5), stops: stops.map(([at, color]) => [at, color!] as [number, Rgba]).sort((a, b) => a[0] - b[0]) };
}

export function mixPaints(a: Paint, b: Paint, p: number): Paint {
  if (Array.isArray(a) && Array.isArray(b)) return mixColors(a, b, p);
  const like = (paint: Paint, other: Gradient): Gradient => (Array.isArray(paint) ? { ...other, stops: other.stops.map(([at]) => [at, paint]) } : paint);
  const [x, y] = [like(a, b as Gradient), like(b, a as Gradient)];
  if (x.gradient !== y.gradient || x.stops.length !== y.stops.length) return p < 0.5 ? x : y;
  const mix = (m: number, n: number) => m + (n - m) * p;
  return { gradient: x.gradient, angle: mix(x.angle, y.angle), x: mix(x.x, y.x), y: mix(x.y, y.y), radius: mix(x.radius, y.radius), stops: x.stops.map(([at, color], i) => [mix(at, y.stops[i]![0]), mixColors(color, y.stops[i]![1], p)]) };
}

/** Text from the file as the value the drawing code works with. Null when it does not fit. */
export function parseValue(kind: Kind, value: unknown, values?: Values): unknown {
  switch (kind) {
    case 'number': { const n = lookUp(values, value); return typeof n === 'number' && Number.isFinite(n) ? n : null; }
    case 'color': return parseColor(lookUp(values, value));
    case 'paint': return parsePaint(value, values);
    case 'path': { const line = lookUp(values, value); return typeof line === 'string' ? parsePath(line) : null; }
    case 'flag': return typeof value === 'boolean' ? value : null;
    case 'text': case 'choice': case 'code': case 'media': { const text = kind === 'text' && /^\$[A-Za-z_]\w*$/.test(String(value)) ? lookUp(values, value) : value; return typeof text === 'string' ? text : typeof text === 'number' ? String(text) : null; }
    default: return value;
  }
}

interface Parsed { t: number; v: unknown; ease: Ease }
export interface Track {
  kind: Kind;
  rest: unknown;
  keys: Parsed[] | null;
  /** Neighbouring outlines with equal points, by the key they lead to. */
  morphs?: Array<[Path, Path]>;
  /** Those outlines turn and bend into each other. */
  bends?: boolean;
  /** An outline with {expressions} in it, as it is written. */
  outline?: string;
  expr: Expression | null;
  /** Text with {expressions}. */
  template: boolean;
}

const HAS_SLOT = /\{[^{}]+\}/;
/** An outline whose rules all give the same number: what it is before they are worked out, and how its writing is checked. */
export const plainOutline = (text: string): Path | null => parsePath(text.replace(new RegExp(HAS_SLOT, 'g'), '1'));

/** Reads a property from the file. Anything that never changes becomes a plain value. */
export function readProperty(spec: Spec, raw: unknown, values: Values): { still: unknown } | { track: Track } {
  const rest = parseValue(spec.kind, spec.rest, values);
  if (raw === undefined || raw === null) return { still: rest };
  const live = typeof raw === 'string' && raw.startsWith('$') && spec.kind !== 'code' && isAnimated(values?.[raw.slice(1)]);
  if (live) return { track: { kind: spec.kind, rest, keys: null, expr: compile(raw as string), template: false } };
  if (spec.kind === 'path' && !spec.still && typeof raw === 'string' && HAS_SLOT.test(raw)) return { track: { kind: 'path', rest: plainOutline(raw) ?? rest, keys: null, expr: null, template: false, outline: raw } };
  if (!isAnimated(raw)) {
    const still = parseValue(spec.kind, raw, values) ?? rest;
    return spec.kind === 'text' && !spec.still && typeof still === 'string' && HAS_SLOT.test(still) ? { track: { kind: 'text', rest: still, keys: null, expr: null, template: true } } : { still };
  }
  const keys = raw.keys?.length ? raw.keys.map((k: Key) => ({ t: k.t, v: parseValue(spec.kind, k.v, values) ?? rest, ease: canonicalEase(k.ease) ?? 'power2.inOut' })) : null;
  const base = raw.value === undefined ? rest : parseValue(spec.kind, raw.value, values) ?? rest;
  const track: Track = { kind: spec.kind, rest: base, keys, expr: raw.expr ? safeCompile(raw.expr) : null, template: spec.kind === 'text' && !!keys?.some((k) => HAS_SLOT.test(String(k.v))) };
  if (spec.kind === 'path' && keys) track.morphs = keys.slice(1).map((k, i) => align(keys[i]!.v as Path, k.v as Path));
  if (!track.expr && keys?.length === 1 && !track.template) return { still: keys[0]!.v };
  if (!track.expr && !keys) return { still: base };
  return { track };
}

function safeCompile(source: string): Expression {
  try { return compile(source); } catch (error) { return Object.assign(() => { throw error; }, { refs: [] }); }
}

/** The slope through a key, in value per millisecond, that never makes the curve swing past its keys. */
function slopeAt(keys: Parsed[], i: number): number {
  const [before, here, after] = [keys[i - 1], keys[i]!, keys[i + 1]];
  if (!before || !after || here.ease !== 'smooth' || after.ease !== 'smooth') return 0;
  const [h0, h1] = [here.t - before.t, after.t - here.t];
  const [d0, d1] = [((here.v as number) - (before.v as number)) / h0, ((after.v as number) - (here.v as number)) / h1];
  if (d0 * d1 <= 0) return 0;
  const [w0, w1] = [2 * h1 + h0, h1 + 2 * h0];
  return (w0 + w1) / (w0 / d0 + w1 / d1);
}

function atKeys({ kind, keys, morphs, bends }: Track, t: number): unknown {
  const list = keys!;
  const last = list.length - 1;
  if (t <= list[0]!.t || last === 0) return list[0]!.v;
  let k = last;
  if (t < list[last]!.t - HAIR) { let low = 0; while (k - low > 1) { const mid = (low + k) >> 1; if (list[mid]!.t <= t + HAIR) low = mid; else k = mid; } k = low; }
  const [a, b] = [list[k]!, list[k + 1]];
  const length = b ? b.t - a.t : 0;
  const p = b ? Math.max(0, (t - a.t) / length) : 0;
  if (kind === 'number') {
    const from = a.v as number;
    let value = from;
    if (b) {
      const to = b.v as number;
      if (b.ease === 'smooth') {
        const [m0, m1] = [slopeAt(list, k) * length, slopeAt(list, k + 1) * length];
        const [p2, p3] = [p * p, p * p * p];
        value = (2 * p3 - 3 * p2 + 1) * from + (p3 - 2 * p2 + p) * m0 + (3 * p2 - 2 * p3) * to + (p3 - p2) * m1;
      } else value = from + (to - from) * easeAt(b.ease, p, length / 1000);
    }
    // A spring keeps swinging after its key, under whatever comes next.
    for (let j = k; j > 0; j--) {
      const key = list[j]!;
      if (!isSpring(key.ease)) continue;
      const before = list[j - 1]!;
      const spring = springOf(key.ease, (key.t - before.t) / 1000)!;
      const seconds = (t - before.t) / 1000;
      if (Math.min(1, spring.damping) * spring.omega * seconds > 14) continue;
      value += (springAt(seconds, spring.omega, spring.damping) - 1) * ((key.v as number) - (before.v as number));
    }
    return value;
  }
  if (!b) return a.v;
  if (!['color', 'paint', 'path'].includes(kind) || b.ease === 'hold') return a.v;
  let eased = b.ease === 'smooth' ? p * p * (3 - 2 * p) : easeAt(b.ease, p, length / 1000);
  if (isSpring(b.ease)) eased /= easeAt(b.ease, 1, length / 1000);
  if (kind === 'path') { const [x, y] = morphs![k]!; return (bends ? bendPaths : mixPaths)(x, y, eased); }
  const share = Math.max(0, Math.min(1, eased));
  return kind === 'color' ? mixColors(a.v as Rgba, b.v as Rgba, share) : mixPaints(a.v as Paint, b.v as Paint, share);
}

/** What the keys say at a moment, before any expression. t in milliseconds of the layer. */
export const keyedValue = (track: Track, t: number): unknown => (track.keys ? atKeys(track, t) : track.rest);

/** The value at a moment. `env` is only asked for when the property follows a rule. */
export function readTrack(track: Track, t: number, env: (value: unknown) => Env): unknown {
  const value = keyedValue(track, t);
  if (track.template) return fillIn(String(value), env(value));
  if (track.outline !== undefined) { const text = fillIn(track.outline, env(value)); const path = parsePath(text); if (!path) throw new Error(`its rules give no path: ${text.slice(0, 80)}`); return path; }
  if (!track.expr) return value;
  const made = track.expr(env(value));
  switch (track.kind) {
    case 'number': { const n = Number(made); if (!Number.isFinite(n)) throw new Error('the expression does not give a number'); return n; }
    case 'color': case 'paint': { const color = Array.isArray(made) || (typeof made === 'object' && made) ? made : parsePaint(made); if (!color) throw new Error('the expression does not give a colour'); return color; }
    case 'path': return typeof made === 'string' ? parsePath(made) ?? value : made;
    case 'flag': return !!made;
    default: return String(made);
  }
}

/** Whether the value stays as it is around this moment, so that it is worth drawing with care. */
export function standsStill({ keys, expr, template, outline }: Track, t: number): boolean {
  if (expr || template || outline !== undefined) return false;
  if (!keys || t <= keys[0]!.t) return true;
  let k = keys.length - 1;
  while (keys[k]!.t > t + HAIR) k--;
  const next = keys[k + 1];
  if (next && next.ease !== 'hold' && JSON.stringify(next.v) !== JSON.stringify(keys[k]!.v)) return false;
  for (let j = k; j > 0; j--) if (isSpring(keys[j]!.ease)) { const spring = springOf(keys[j]!.ease, (keys[j]!.t - keys[j - 1]!.t) / 1000)!; if (Math.min(1, spring.damping) * spring.omega * ((t - keys[j - 1]!.t) / 1000) < 14) return false; }
  return true;
}
