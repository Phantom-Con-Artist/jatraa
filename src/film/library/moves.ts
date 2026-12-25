import type { Ease } from '../ease.ts';
import { isAnimated, specsOf, walk, type Animated, type Film, type Key, type Layer, type Spec } from '../format.ts';
import { keyedValue, readProperty as readTrack } from '../track.ts';

/**
 * Ready-made movements. Each one turns into ordinary edits, so that everything it makes
 * can be changed by hand afterwards. Numbers follow the size of the layer or the frame.
 */
type Edit = Record<string, unknown>;
type P = Record<string, any>;
export interface Move {
  about: string;
  kind: 'in and out' | 'accent' | 'loop' | 'camera' | 'join';
  /** Layer types it works on; everything that can be seen when left out. */
  on?: string[];
  /** Usual length in ms. */
  length: number;
  params: Record<string, Spec>;
  /** Layers have their own time, so `at` counts from the layer's start. */
  make(m: Making): Edit[];
}
export interface Making {
  film: Film; id: string; layer: Layer;
  at: number; length: number; out: boolean; p: P;
  /** Film time at which the layer starts. */
  start: number;
  /** For joins: the layer that comes, and its own time at the join. */
  next?: { id: string; layer: Layer; at: number; start: number };
  /** An id that is free. */
  name(base: string): string;
}

const n = (rest: number, unit: Spec['unit'], about: string, more: Partial<Spec> = {}): Spec => ({ kind: 'number', rest, unit, about, ...more });
const pick = (rest: string, options: string[], about: string): Spec => ({ kind: 'choice', rest, options, about });
const color = (rest: string, about: string): Spec => ({ kind: 'color', rest, about });
const SIDES = ['left', 'right', 'up', 'down'];
const side = (about = 'the way it travels') => pick('left', SIDES, about);
const round = (x: number, d = 1) => Number(x.toFixed(d));

/** The value of a property at a time of the layer, as far as it can be known without drawing. */
export function valueOf(layer: Layer, name: string, t: number, film: Film): number {
  const spec = specsOf(layer.type)[name]!;
  const read = readTrack(spec, layer[name], film.values);
  if ('still' in read) return Number(read.still);
  const keyed = read.track.keys?.length ? keyedValue(read.track, t) : (layer[name] as { value?: unknown }).value ?? spec.rest;
  return Number(keyed);
}

/** Arrives at, or leaves from, the value a property has anyway. */
function keyed({ layer, film, at, length, out }: Making, name: string, away: (rest: number) => number, ease: Ease, { from = 0, to = 1 }: { from?: number; to?: number } = {}): P {
  const now = layer[name];
  const [begin, end] = [round(at + length * from), round(at + length * to)];
  const rest = valueOf(layer, name, out ? begin : end, film);
  const old = isAnimated(now) ? (now.keys as Key[] | undefined) ?? [] : [];
  const mine: Key[] = out ? [{ t: begin, v: rest }, { t: end, v: round(away(rest), 4), ease }] : [{ t: begin, v: round(away(rest), 4) }, { t: end, v: rest, ease }];
  const keys = [...(out ? old.filter((k) => k.t < begin) : []), ...mine, ...(out ? [] : old.filter((k) => k.t > end))];
  return { [name]: isAnimated(now) && now.expr ? { keys, expr: now.expr } : { keys } };
}

/** Leaves the value and comes back to it, through the given steps: share of the length, value, ease. */
function through({ layer, film, at, length }: Making, name: string, steps: Array<[share: number, value: (rest: number) => number, ease: Ease]>): P {
  const now = layer[name];
  const rest = valueOf(layer, name, at, film);
  const end = round(at + length);
  const after = valueOf(layer, name, end, film);
  const old = isAnimated(now) ? (now.keys as Key[] | undefined) ?? [] : [];
  const keys: Key[] = [...old.filter((k) => k.t < at), { t: round(at), v: rest }, ...steps.map(([share, value, ease]) => ({ t: round(at + length * share), v: round(value(share === 1 ? after : rest), 4), ease })), ...old.filter((k) => k.t > end)];
  return { [name]: isAnimated(now) && now.expr ? { keys, expr: now.expr } : { keys } };
}

/** Adds a rule to what a property does already. */
function ruled({ layer }: Making, name: string, rule: string): P {
  const now = layer[name] as Animated;
  const own = isAnimated(now) ? now : now === undefined ? undefined : { value: now };
  return { [name]: { ...own, expr: isAnimated(now) && now.expr ? `(${now.expr}) + (${rule})` : `value + ${rule}` } };
}
const seconds = (ms: number) => String(round(ms / 1000, 3));
const during = (at: number, length: number) => `clamp((t - ${seconds(at)}) / 0.12) * clamp((${seconds(at + length)} - t) / ${seconds(length * 0.6)})`;

/** Turns and grows a layer around another point of its box, and moves it so that it stays where it is. */
function around(m: Making, point: { anchorX?: number; anchorY?: number }, made: P): P {
  const at = m.out ? m.at : m.at + m.length;
  const v = (name: string) => valueOf(m.layer, name, at, m.film);
  const [turn, sx, sy] = [(v('rotation') * Math.PI) / 180, v('scale') * v('scaleX'), v('scale') * v('scaleY')];
  if ((!turn && sx === 1 && sy === 1) || m.layer.anchorX !== undefined || m.layer.anchorY !== undefined) return { ...point, ...made };
  const [w, h] = [v('width'), v('height')];
  if (!(w > 0 && h > 0) || m.layer.type === 'text') throw new Error('needs a layer that is neither turned nor scaled, or one whose width and height are written down. Put it in a group and turn the group');
  // From the point it turned around, its middle, to the new one.
  const [px, py] = [((point.anchorX ?? 0.5) - 0.5) * w, ((point.anchorY ?? 0.5) - 0.5) * h];
  const [dx, dy] = [Math.cos(turn) * sx * px - Math.sin(turn) * sy * py - px, Math.sin(turn) * sx * px + Math.cos(turn) * sy * py - py];
  const moved = (name: 'x' | 'y', by: number) => {
    const now = made[name] ?? m.layer[name];
    if (Array.isArray(now)) return now.map((k: any) => (Array.isArray(k) ? [k[0], round(k[1] + by, 3), ...k.slice(2)] : k));
    if (isAnimated(now)) return { ...now, ...(now.keys ? { keys: (now.keys as Key[]).map((k) => ({ ...k, v: round(Number(k.v) + by, 3) })) } : { value: round(v(name) + by, 3) }) };
    return round(v(name) + by, 3);
  };
  return { anchorX: point.anchorX ?? 0.5, anchorY: point.anchorY ?? 0.5, ...made, x: moved('x', dx), y: moved('y', dy) };
}
const dir = (way: string): [number, number] => ({ left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] } as Record<string, [number, number]>)[way] ?? [-1, 0];
const sizeOf = (layer: Layer, film: Film) => valueOf(layer, 'size', 1e9, film);
const short = (film: Film) => Math.min(film.width, film.height);
const units = ({ layer }: Making, unit: P): P => ({ units: [...(layer.units ?? []), unit] });
/** Parts that arrive, or leave the way they would have come. */
const parts = (m: Making, by: string, step: number, delta: P, ease: Ease, more: P = {}): P => units(m, { by, at: round(m.at), step, length: round(m.length), ease: m.out ? mirror(ease) : ease, [m.out ? 'to' : 'from']: delta, ...more });
/** An ease for leaving instead of arriving. */
const mirror = (ease: Ease): Ease => (Array.isArray(ease) ? [round(1 - ease[2], 3), round(1 - ease[3], 3), round(1 - ease[0], 3), round(1 - ease[1], 3)] : ease === 'settle' ? 'power3.in' : ease.endsWith('.out') ? ease.replace('.out', '.in') : ease.startsWith('spring') ? 'back.in' : ease);
const arriving = (m: Making, ease: Ease = 'settle'): Ease => (m.out ? mirror(ease) : ease);
/** Opacity is done before the movement, so that nothing ghostly slides into place. */
const appears = (m: Making, share = 0.35) => keyed(m, 'opacity', () => 0, 'linear', m.out ? { from: 1 - share } : { to: share });

const TEXT = ['text'];
const PARTS = pick('line', ['line', 'word', 'glyph'], 'what comes one after another');

/** Finds the camera of the film, or adds one. */
function camera(m: Making, properties: (own: Making) => P): Edit[] {
  const own = m.id && m.layer.type === 'camera' ? m.layer : m.film.layers.find((l) => l.type === 'camera' && !l.hidden);
  const layer: Layer = own ?? { id: m.name('camera'), type: 'camera' };
  const made = properties({ ...m, layer, id: layer.id, at: m.at + m.start - (own?.at ?? 0), start: own?.at ?? 0 });
  return own ? [{ set: layer.id, ...made }] : [{ add: { ...layer, ...made } }];
}
const need = (m: Making) => { if (!m.next) throw new Error('needs "to": the layer that comes after the join'); return m.next; };
/** The same movement seen from the layer that comes. */
const other = (m: Making): Making => { const next = need(m); return { ...m, id: next.id, layer: next.layer, at: next.at, start: next.start, out: false }; };
/** Whichever of two neighbours is drawn last. */
const laterOf = (m: Making, a: string, b: string): string => { let found = a; const visit = (layers: Layer[]) => { for (const l of layers) { if (l.id === a || l.id === b) found = l.id; if (l.layers) visit(l.layers); } }; visit(m.film.layers); return found; };
/** The one that goes is there until the end of the join, the one that comes from its beginning. */
const overlap = (m: Making): Edit[] => { const next = need(m); const until = round(m.at + m.length); return [{ set: m.id, length: until }, ...(next.at > 0 ? [] : [{ set: next.id, at: round(next.start + next.at) }])]; };

export const MOVES: Record<string, Move> = {
  // Text
  rise: { about: 'lines come up from behind an unseen edge: the clean, classic way for a headline', kind: 'in and out', on: TEXT, length: 800, params: { by: PARTS, step: n(90, 'ms', 'from one part to the next') }, make: (m) => [{ set: m.id, ...parts(m, m.p.by, m.p.step, { y: round(sizeOf(m.layer, m.film) * Math.max(1.15, valueOf(m.layer, 'leading', 0, m.film) * 1.1) * (m.out ? -1 : 1)) }, 'expo.out', { clip: true }) }] },
  cascade: { about: 'letters float up one after another', kind: 'in and out', on: TEXT, length: 560, params: { by: { ...PARTS, rest: 'glyph' }, step: n(26, 'ms', 'from one letter to the next'), order: pick('forward', ['forward', 'backward', 'center', 'edges', 'random'], 'who goes first') }, make: (m) => [{ set: m.id, ...parts(m, m.p.by, m.p.step, { y: round(sizeOf(m.layer, m.film) * 0.45), opacity: 0 }, 'settle', { order: m.p.order }) }] },
  type: { about: 'typed letter by letter, with no easing', kind: 'in and out', on: TEXT, length: 1, params: { step: n(55, 'ms', 'for each letter') }, make: (m) => [{ set: m.id, ...parts(m, 'glyph', m.p.step, { opacity: 0 }, 'hold', m.out ? { order: 'backward' } : {}) }] },
  focus: { about: 'words come into focus, quiet and expensive', kind: 'in and out', on: TEXT, length: 900, params: { by: { ...PARTS, rest: 'word' }, step: n(110, 'ms', 'from one word to the next') }, make: (m) => [{ set: m.id, ...parts(m, m.p.by, m.p.step, { blur: round(sizeOf(m.layer, m.film) * 0.16), opacity: 0, scale: 1.06 }, 'power2.out') }] },
  flip: { about: 'letters tip up like cards on a departure board', kind: 'in and out', on: TEXT, length: 700, params: { step: n(38, 'ms', 'from one letter to the next') }, make: (m) => [{ set: m.id, ...parts(m, 'glyph', m.p.step, { rotationX: 92, opacity: 0, y: round(sizeOf(m.layer, m.film) * 0.2) }, m.out ? 'power2.out' : 'spring(0.62)') }] },
  scatter: { about: 'letters fly together from all over', kind: 'in and out', on: TEXT, length: 1000, params: { within: n(500, 'ms', 'all have started by then'), spread: n(1, '×', 'how far they come from') }, make: (m) => { const r = round(short(m.film) * 0.45 * m.p.spread); return [{ set: m.id, ...units(m, { by: 'glyph', order: 'random', at: round(m.at), within: m.p.within, length: round(m.length), ease: arriving(m, 'expo.out'), [m.out ? 'to' : 'from']: { x: `(rand(i, 1) - 0.5) * ${r * 2}`, y: `(rand(i, 2) - 0.5) * ${r * 1.4}`, rotation: '(rand(i, 3) - 0.5) * 220', scale: '0.4 + rand(i, 4) * 1.6', opacity: 0 } }) }]; } },
  swell: { about: 'a variable font grows from hairline to its weight while the letters close up', kind: 'in and out', on: TEXT, length: 1100, params: { from: n(100, '', 'the weight it starts at') }, make: (m) => [{ set: m.id, ...keyed(m, 'weight', () => m.p.from, arriving(m, 'expo.out')), ...keyed(m, 'tracking', (v) => v + 0.12, arriving(m, 'expo.out')), ...appears(m, 0.3) }] },
  slam: { about: 'drops onto the screen from close to the lens. Pair it with an impact', kind: 'in and out', length: 260, params: { size: n(2.6, '×', 'how large it starts') }, make: (m) => [{ set: m.id, ...keyed(m, 'scale', (v) => v * m.p.size, m.out ? 'power3.in' : 'fall'), ...appears(m, 0.5), ...keyed(m, 'blur', (v) => v + 14, m.out ? 'power2.in' : 'fall') }] },
  decode: { about: 'random signs turn into the words, from left to right', kind: 'in and out', on: TEXT, length: 1100, params: {}, make: (m) => { const text = String(m.layer.text ?? ''); if (/[{}]/.test(text)) throw new Error('cannot decode text that has rules in it'); const p = m.out ? `1 - (t - ${seconds(m.at)}) / ${seconds(m.length)}` : `(t - ${seconds(m.at)}) / ${seconds(m.length)}`; return [{ set: m.id, text: text.split('\n').map((line) => `{scramble(${JSON.stringify(line.replace(/"/g, '”'))}, ${p})}`).join('\n') }]; } },
  count: { about: 'a number runs up to its value', kind: 'accent', on: TEXT, length: 1600, params: { from: n(0, '', 'starts at'), to: n(NaN, '', 'ends at; without it, the number in the text') }, make: (m) => { const text = String(m.layer.text ?? ''); const found = /-?[\d][\d,.]*/.exec(text); const given = found ? Number(found[0].replace(/,/g, '')) : NaN; const to = Number.isFinite(m.p.to) ? m.p.to : given; if (!Number.isFinite(to)) throw new Error('needs "to", because there is no number in the text'); const decimals = /\.(\d+)/.exec(found?.[0] ?? String(to))?.[1]?.length ?? 0; const rule = decimals ? `{fixed(value, ${decimals})}` : '{comma(value)}'; return [{ set: m.id, text: found ? text.replace(found[0], rule) : rule, value: [[round(m.at), m.p.from], [round(m.at + m.length), to, 'expo.out']] }]; } },

  // Anything
  fade: { about: 'just appears, softly', kind: 'in and out', length: 500, params: {}, make: (m) => [{ set: m.id, ...keyed(m, 'opacity', () => 0, 'sine.inOut') }] },
  pop: { about: 'springs up to size', kind: 'in and out', length: 520, params: { from: n(0.4, '×', 'how small it starts'), damping: n(0.55, '', 'lower swings more', { min: 0.1, max: 1 }) }, make: (m) => [{ set: m.id, ...keyed(m, 'scale', (v) => v * m.p.from, m.out ? 'back.in' : `spring(${m.p.damping})`), ...appears(m, 0.25) }] },
  slide: { about: 'comes in from one side and settles', kind: 'in and out', length: 750, params: { way: side(), distance: n(0, 'px', '0 is far enough to start outside the frame') }, make: (m) => { const [dx, dy] = dir(m.p.way); const far = m.p.distance || (dx ? m.film.width : m.film.height) * 0.75; const back = m.out ? 1 : -1; return [{ set: m.id, ...(dx ? keyed(m, 'x', (v) => v + back * dx * far, arriving(m, 'expo.out')) : keyed(m, 'y', (v) => v + back * dy * far, arriving(m, 'expo.out'))) }]; } },
  lift: { about: 'comes up a little while it appears; for cards, pictures and small things', kind: 'in and out', length: 650, params: { way: { ...side(), rest: 'up' }, distance: n(60, 'px', 'how far') }, make: (m) => { const [dx, dy] = dir(m.p.way); const back = m.out ? 1 : -1; return [{ set: m.id, ...(dx ? keyed(m, 'x', (v) => v + back * dx * m.p.distance, arriving(m)) : keyed(m, 'y', (v) => v + back * dy * m.p.distance, arriving(m))), ...appears(m) }]; } },
  drop: { about: 'falls, squashes on the ground and bounces once', kind: 'in and out', length: 900, params: { height: n(0, 'px', '0 falls from above the frame') }, make: (m) => {
    if (m.out) return [{ set: m.id, ...keyed(m, 'y', (v) => v + m.film.height, 'power2.in') }];
    const far = m.p.height || m.film.height * 0.8;
    const y = valueOf(m.layer, 'y', m.at + m.length, m.film);
    const T = (share: number) => round(m.at + m.length * share);
    const [sx, sy] = [valueOf(m.layer, 'scaleX', m.at + m.length, m.film), valueOf(m.layer, 'scaleY', m.at + m.length, m.film)];
    return [{ set: m.id, ...around(m, { anchorY: 1 }, { y: [[T(0), round(y - far)], [T(0.42), y, [0.33, 0, 0.67, 0.33]], [T(0.66), round(y - far * 0.09), [0.33, 0.67, 0.67, 1]], [T(0.9), y, [0.33, 0, 0.67, 0.33]]], scaleX: [[T(0.42), sx], [T(0.48), round(sx * 1.18, 3), 'power2.out'], [T(0.66), round(sx * 0.97, 3), 'sine.inOut'], [T(0.9), sx], [T(0.94), round(sx * 1.05, 3), 'power1.out'], [T(1), sx, 'sine.inOut']], scaleY: [[T(0), round(sy * 1.06, 3)], [T(0.42), round(sy * 1.12, 3), 'power2.in'], [T(0.48), round(sy * 0.8, 3), 'power2.out'], [T(0.66), round(sy * 1.03, 3), 'sine.inOut'], [T(0.9), sy], [T(0.94), round(sy * 0.95, 3), 'power1.out'], [T(1), sy, 'sine.inOut']] }) }];
  } },
  grow: { about: 'grows out of one of its edges; for lines, bars and panels', kind: 'in and out', length: 700, params: { way: { ...side('the way it grows'), rest: 'right' } }, make: (m) => { const [dx, dy] = dir(m.p.way); const back = m.out ? -1 : 1; return [{ set: m.id, ...(dx ? around(m, { anchorX: dx * back > 0 ? 0 : 1 }, keyed(m, 'scaleX', () => 0, arriving(m, 'travel'))) : around(m, { anchorY: dy * back > 0 ? 0 : 1 }, keyed(m, 'scaleY', () => 0, arriving(m, 'travel')))) }]; } },
  swing: { about: 'turns in from the side like a door, in depth', kind: 'in and out', length: 900, params: { angle: n(-75, '°', 'how far it is turned away') }, make: (m) => [{ set: m.id, ...keyed(m, 'rotationY', (v) => v + m.p.angle, arriving(m, 'expo.out')), ...keyed(m, 'z', (v) => v - short(m.film) * 0.35, arriving(m, 'expo.out')), ...appears(m) }] },
  wipe: { about: 'uncovered behind a soft edge that travels', kind: 'in and out', length: 800, params: { angle: n(0, '°', 'the way the edge travels: 0 is to the right, 90 down'), softness: n(80, 'px', 'of the edge') }, make: (m) => [{ set: m.id, 'wipe.angle': m.p.angle, 'wipe.softness': m.p.softness, 'wipe.progress': m.out ? [[round(m.at), 1], [round(m.at + m.length), 0, 'power2.inOut']] : [[round(m.at), 0], [round(m.at + m.length), 1, 'power2.inOut']] }] },
  ink: { about: 'spreads in ragged patches like ink in paper', kind: 'in and out', length: 1200, params: { size: n(180, 'px', 'of the patches'), spread: n(0.7, '', '1 grows from the middle, 0 everywhere at once', { min: 0, max: 1 }) }, make: (m) => [{ set: m.id, 'dissolve.size': m.p.size, 'dissolve.spread': m.p.spread, 'dissolve.progress': m.out ? [[round(m.at), 1], [round(m.at + m.length), 0, 'power1.inOut']] : [[round(m.at), 0], [round(m.at + m.length), 1, 'power1.inOut']] }] },
  draw: { about: 'a line draws itself', kind: 'in and out', on: ['shape'], length: 1000, params: {}, make: (m) => [{ set: m.id, ...(m.out ? { trimStart: [[round(m.at), 0], [round(m.at + m.length), 1, 'travel']] } : { trimEnd: [[round(m.at), 0], [round(m.at + m.length), 1, 'travel']] }) }] },
  assemble: { about: 'the layers of a group arrive one after another', kind: 'in and out', on: ['group'], length: 650, params: { step: n(80, 'ms', 'from one to the next'), order: pick('forward', ['forward', 'backward', 'center', 'edges', 'random'], 'who goes first') }, make: (m) => [{ set: m.id, ...parts(m, 'child', m.p.step, { y: 60, opacity: 0, scale: 0.92 }, 'settle', { order: m.p.order }) }] },

  // Accents
  pulse: { about: 'swells once, on a beat or to point at something', kind: 'accent', length: 420, params: { amount: n(0.1, '', 'how much larger') }, make: (m) => [{ set: m.id, ...through(m, 'scale', [[0.25, (v) => v * (1 + m.p.amount), 'power2.out'], [1, (v) => v, 'power2.inOut']]) }] },
  jelly: { about: 'squashes and stretches as if it were soft', kind: 'accent', length: 700, params: { amount: n(0.18, '', 'how soft') }, make: (m) => { const a = m.p.amount; return [{ set: m.id, ...through(m, 'scaleX', [[0.18, (v) => v * (1 + a), 'power2.out'], [0.4, (v) => v * (1 - a * 0.7), 'sine.inOut'], [0.62, (v) => v * (1 + a * 0.35), 'sine.inOut'], [1, (v) => v, 'sine.inOut']]), ...through(m, 'scaleY', [[0.18, (v) => v * (1 - a), 'power2.out'], [0.4, (v) => v * (1 + a * 0.7), 'sine.inOut'], [0.62, (v) => v * (1 - a * 0.35), 'sine.inOut'], [1, (v) => v, 'sine.inOut']]) }]; } },
  shake: { about: 'rattles and calms down, as after an impact', kind: 'accent', length: 450, params: { amount: n(16, 'px', 'how far'), speed: n(16, 'Hz', 'how fast') }, make: (m) => { const calm = during(m.at, m.length); const own = m.layer.type === 'camera'; return [{ set: m.id, ...ruled(m, 'x', `wiggle(${m.p.speed}, ${m.p.amount}, 1) * ${calm}`), ...ruled(m, 'y', `wiggle(${m.p.speed}, ${round(m.p.amount * 0.7)}, 2) * ${calm}`), ...ruled(m, 'rotation', `wiggle(${m.p.speed}, ${round(m.p.amount * (own ? 0.03 : 0.08), 2)}, 3) * ${calm}`) }]; } },
  tip: { about: 'leans over and swings back', kind: 'accent', length: 900, params: { angle: n(12, '°', 'how far') }, make: (m) => [{ set: m.id, ...through(m, 'rotation', [[0.22, (v) => v + m.p.angle, 'power2.out'], [1, (v) => v, 'spring(0.3)']]) }] },
  spin: { about: 'turns around', kind: 'accent', length: 900, params: { turns: n(1, '', 'how often') }, make: (m) => { const from = valueOf(m.layer, 'rotation', m.at, m.film); return [{ set: m.id, rotation: [[round(m.at), from], [round(m.at + m.length), round(from + 360 * m.p.turns), 'travel']] }]; } },
  shine: { about: 'a bar of light runs over it', kind: 'accent', length: 900, params: { angle: n(20, '°', 'slant'), strength: n(0.8, '', 'how bright') }, make: (m) => [{ set: m.id, 'sweep.angle': m.p.angle, 'sweep.strength': m.p.strength, 'sweep.progress': [[round(m.at), 0], [round(m.at + m.length), 1, 'power1.inOut']] }] },
  glitch: { about: 'the picture breaks for a moment', kind: 'accent', length: 320, params: { amount: n(26, 'px', 'how far the colours part') }, make: (m) => { const T = (s: number) => round(m.at + m.length * s); const x = valueOf(m.layer, 'x', m.at, m.film); return [{ set: m.id, 'split.amount': [[T(0), 0], [T(0.08), m.p.amount, 'hold'], [T(0.3), round(-m.p.amount * 0.6), 'hold'], [T(0.5), round(m.p.amount * 0.8), 'hold'], [T(0.72), round(m.p.amount * 0.2), 'hold'], [T(1), 0, 'hold']], x: [[T(0), x], [T(0.08), x + m.p.amount, 'hold'], [T(0.3), x - m.p.amount * 0.7, 'hold'], [T(0.5), x + m.p.amount * 0.3, 'hold'], [T(0.72), x, 'hold']] }]; } },
  underline: { about: 'a line draws itself under the words and follows them', kind: 'accent', on: TEXT, length: 600, params: { color: color('', 'without it, the colour of the text'), width: n(0, 'px', 'thickness; 0 fits the size of the text'), gap: n(0, 'px', 'below the text; 0 fits the size') }, make: (m) => { const size = sizeOf(m.layer, m.film); const name = m.name(`${m.id}_line`); const wide = m.p.width || round(size * 0.07); return [{ add: { id: name, type: 'shape', shape: 'rect', at: round((m.layer.at ?? 0) + m.at), ...(m.layer.length === undefined ? {} : { length: round(m.layer.length - m.at) }), height: wide, radius: round(wide / 2), width: { expr: `${m.id}.w` }, x: { expr: `(${m.id}.left + ${m.id}.right) / 2` }, y: { expr: `${m.id}.bottom + ${m.p.gap || round(size * 0.18)}` }, fill: m.p.color || (typeof m.layer.fill === 'string' ? m.layer.fill : '#ffffff'), anchorX: 0, scaleX: [[0, 0], [round(m.length), 1, 'travel']] }, after: m.id }]; } },
  mark: { about: 'a felt-pen bar runs in behind the words', kind: 'accent', on: TEXT, length: 500, params: { color: color('#ffd400', 'of the bar') }, make: (m) => { const size = sizeOf(m.layer, m.film); const name = m.name(`${m.id}_mark`); return [{ add: { id: name, type: 'shape', shape: 'rect', at: round((m.layer.at ?? 0) + m.at), ...(m.layer.length === undefined ? {} : { length: round(m.layer.length - m.at) }), radius: round(size * 0.06), width: { expr: `${m.id}.w + ${round(size * 0.36)}` }, height: { expr: `${m.id}.h + ${round(size * 0.34)}` }, x: { expr: `(${m.id}.left + ${m.id}.right) / 2` }, y: { expr: `(${m.id}.top + ${m.id}.bottom) / 2` }, fill: m.p.color, anchorX: 0, scaleX: [[0, 0], [round(m.length), 1, 'travel']] }, before: m.id }]; } },

  // Loops
  float: { about: 'hovers for as long as it is there', kind: 'loop', length: 0, params: { amount: n(12, 'px', 'how far'), seconds: n(4, '', 'for one round'), seed: n(0, '', 'another number for another start') }, make: (m) => { const w = round((2 * Math.PI) / m.p.seconds, 3); return [{ set: m.id, ...ruled(m, 'y', `sin(t * ${w} + ${m.p.seed * 1.7}) * ${m.p.amount}`), ...ruled(m, 'rotation', `sin(t * ${round(w * 0.71, 3)} + ${m.p.seed * 1.7 + 1}) * ${round(m.p.amount * 0.12, 2)}`) }]; } },
  breathe: { about: 'grows and shrinks slowly', kind: 'loop', length: 0, params: { amount: n(0.03, '', 'how much'), seconds: n(4, '', 'for one breath') }, make: (m) => [{ set: m.id, ...ruled(m, 'scale', `sin(t * ${round((2 * Math.PI) / m.p.seconds, 3)}) * ${m.p.amount}`) }] },
  sway: { about: 'swings like a branch or a sign', kind: 'loop', length: 0, params: { angle: n(4, '°', 'to each side'), seconds: n(3, '', 'for one swing'), hangs: pick('below', ['below', 'above'], 'where it is held: below for a plant, above for a sign') }, make: (m) => [{ set: m.id, anchorY: m.p.hangs === 'below' ? 1 : 0, ...ruled(m, 'rotation', `sin(t * ${round((2 * Math.PI) / m.p.seconds, 3)}) * ${m.p.angle}`) }] },
  orbit: { about: 'circles around its place', kind: 'loop', length: 0, params: { radius: n(120, 'px', 'of the circle'), seconds: n(6, '', 'for one round'), flat: n(1, '', 'below 1 squeezes the circle to an ellipse') }, make: (m) => { const w = round((2 * Math.PI) / m.p.seconds, 3); return [{ set: m.id, ...ruled(m, 'x', `cos(t * ${w}) * ${m.p.radius}`), ...ruled(m, 'y', `sin(t * ${w}) * ${round(m.p.radius * m.p.flat)}`) }]; } },
  turn: { about: 'keeps turning', kind: 'loop', length: 0, params: { seconds: n(12, '', 'for one turn; below 0 turns the other way') }, make: (m) => [{ set: m.id, ...ruled(m, 'rotation', `t * ${round(360 / m.p.seconds, 3)}`) }] },
  drift: { about: 'keeps moving very slowly, so that a still never dies', kind: 'loop', length: 0, params: { grow: n(0.02, '', 'larger by this much each second'), x: n(0, 'px', 'each second'), y: n(0, 'px', 'each second') }, make: (m) => [{ set: m.id, ...(m.p.grow ? ruled(m, 'scale', `t * ${m.p.grow}`) : {}), ...(m.p.x ? ruled(m, 'x', `t * ${m.p.x}`) : {}), ...(m.p.y ? ruled(m, 'y', `t * ${m.p.y}`) : {}) }] },
  dance: { about: 'jumps in size on every beat of a sound', kind: 'loop', length: 0, params: { sound: { kind: 'text', rest: '', about: 'id of the sound layer or the media' }, amount: n(0.08, '', 'how much') }, make: (m) => { if (!m.p.sound) throw new Error('needs "sound": the id of the music'); return [{ set: m.id, ...ruled(m, 'scale', `beat('${m.p.sound}') * ${m.p.amount}`) }]; } },
  ripple: { about: 'a wave runs through the letters', kind: 'loop', on: TEXT, length: 0, params: { amount: n(10, 'px', 'how high'), seconds: n(2.4, '', 'for one wave') }, make: (m) => [{ set: m.id, ...units(m, { by: 'glyph', add: { y: `sin(t * ${round((2 * Math.PI) / m.p.seconds, 3)} - i * 0.45) * ${m.p.amount}` } }) }] },

  // The camera
  push: { about: 'the camera moves closer: this matters', kind: 'camera', length: 2500, params: { zoom: n(1.18, '×', 'how much closer'), x: n(0, 'px', 'towards this point'), y: n(0, 'px', 'towards this point'), ease: pick('sine.inOut', ['sine.inOut', 'power2.inOut', 'settle', 'linear'], 'a slow push wants a gentle one') }, make: (m) => camera(m, (c) => ({ zoom: between(c, 'zoom', (v) => v * m.p.zoom, m.p.ease), ...(m.p.x ? { x: between(c, 'x', () => m.p.x, m.p.ease) } : {}), ...(m.p.y ? { y: between(c, 'y', () => m.p.y, m.p.ease) } : {}) })) },
  pull: { about: 'the camera moves back and shows the whole', kind: 'camera', length: 2500, params: { zoom: n(1.35, '×', 'how close it starts') }, make: (m) => camera(m, (c) => { const v = valueOf(c.layer, 'zoom', c.at, c.film); return { zoom: [[round(c.at), round(v * m.p.zoom, 3)], [round(c.at + c.length), v, 'power2.inOut']] }; }) },
  pan: { about: 'the camera travels to a point', kind: 'camera', length: 1400, params: { x: n(NaN, 'px', 'to here'), y: n(NaN, 'px', 'to here') }, make: (m) => {
    const to = (['x', 'y'] as const).filter((axis) => Number.isFinite(m.p[axis]));
    if (!to.length) throw new Error('needs "x" or "y": the point the camera travels to');
    return camera(m, (c) => Object.fromEntries(to.map((axis) => [axis, between(c, axis, () => m.p[axis], 'travel')])));
  } },
  aim: { about: 'the camera goes to a point and a size of its own. {"frame": id} works both out from a layer or a part of a page', kind: 'camera', length: 900, params: { zoom: n(NaN, '×', 'how close it is then'), x: n(NaN, 'px', 'to here'), y: n(NaN, 'px', 'to here'), ease: pick('travel', ['travel', 'sine.inOut', 'power2.inOut', 'settle', 'expo.inOut', 'hold'], 'how it gets there; hold jumps, as a cut does') }, make: (m) => {
    const to = (['zoom', 'x', 'y'] as const).filter((name) => Number.isFinite(m.p[name]));
    if (!to.length) throw new Error('needs "zoom", "x" or "y": where the camera goes');
    return camera(m, (c) => Object.fromEntries(to.map((name) => [name, between(c, name, () => m.p[name], m.p.ease)])));
  } },
  follow: { about: 'the camera stays with a layer that moves, on a path too: {"move": "follow", "layer": "train"}', kind: 'camera', length: 600, params: { layer: { kind: 'text', rest: '', about: 'id of the layer that it follows' }, stiff: n(1.6, '', 'how closely: 0.6 trails far behind, 5 sticks to it', { min: 0.05 }), x: n(0, 'px', 'look this far beside its middle, such as ahead of it'), y: n(0, 'px', 'the same, down') }, make: (m) => {
    const path = [...walk(m.film.layers)], found = path.find(({ layer }) => layer.id === m.p.layer);
    if (!found) throw new Error(`needs "layer": the id of what the camera follows${m.p.layer ? `; there is no "${m.p.layer}"` : ''}`);
    // Where a layer is counts in the group it lies in.
    const outer: string[] = [];
    for (let up = found.parent; up; up = path.find(({ layer }) => layer.id === up!.id)?.parent ?? null) outer.push(up.id);
    return camera(m, (c) => Object.fromEntries((['x', 'y'] as const).map((axis) => {
      const there = `follow(${[...outer.map((id) => `${id}.${axis}`), `${m.p.layer}.c${axis}`].join(' + ')}, ${m.p.stiff}, 1)${m.p[axis] ? ` ${m.p[axis] < 0 ? '-' : '+'} ${Math.abs(m.p[axis])}` : ''}`;
      return [axis, { expr: c.at > 0 ? `mix(value, ${there}, smooth(${seconds(c.at)}, ${seconds(c.at + c.length)}, t))` : there }];
    })));
  } },
  crash: { about: 'a sudden zoom onto something', kind: 'camera', length: 320, params: { zoom: n(2, '×', 'how much closer'), x: n(0, 'px', 'onto this point'), y: n(0, 'px', 'onto this point') }, make: (m) => camera(m, (c) => ({ zoom: between(c, 'zoom', (v) => v * m.p.zoom, 'expo.inOut'), x: between(c, 'x', () => m.p.x, 'expo.inOut'), y: between(c, 'y', () => m.p.y, 'expo.inOut') })) },
  handheld: { about: 'someone holds the camera', kind: 'camera', length: 0, params: { amount: n(7, 'px', 'how unsteady') }, make: (m) => camera(m, () => ({ shake: m.p.amount })) },
  rack: { about: 'the focus moves from one depth to another; needs layers at different z', kind: 'camera', length: 900, params: { from: n(0, 'px', 'z that is sharp first'), to: n(-400, 'px', 'z that is sharp then'), aperture: n(24, 'px', 'how soft the rest gets') }, make: (m) => camera(m, (c) => ({ aperture: m.p.aperture, focus: [[round(c.at), m.p.from], [round(c.at + c.length), m.p.to, 'power2.inOut']] })) },
  circle: { about: 'the camera swings around the scene; needs layers at different z', kind: 'camera', length: 3000, params: { angle: n(24, '°', 'how far around') }, make: (m) => camera(m, (c) => { const v = valueOf(c.layer, 'rotationY', c.at, c.film); return { rotationY: [[round(c.at), round(v - m.p.angle / 2)], [round(c.at + c.length), round(v + m.p.angle / 2), 'sine.inOut']] }; }) },

  // From one scene to the next
  'push over': { about: 'the next scene pushes the last one out', kind: 'join', length: 700, params: { way: side() }, make: (m) => { const [dx, dy] = dir(m.p.way); const o = other(m); const [axis, far, sign] = dx ? ['x', m.film.width, dx] as const : ['y', m.film.height, dy] as const; return [...overlap(m), { set: m.id, ...keyed({ ...m, out: true }, axis, (v) => v + sign * far, 'travel') }, { set: o.id, ...keyed(o, axis, (v) => v - sign * far, 'travel') }]; } },
  'slide over': { about: 'the next scene slides over the last one, which gives way a little', kind: 'join', length: 750, params: { way: side() }, make: (m) => { const [dx, dy] = dir(m.p.way); const o = other(m); const [axis, far, sign] = dx ? ['x', m.film.width, dx] as const : ['y', m.film.height, dy] as const; return [...overlap(m), { order: o.id, after: m.id, stay: false }, { set: m.id, ...keyed({ ...m, out: true }, axis, (v) => v + sign * far * 0.3, 'expo.inOut') }, { set: o.id, ...keyed(o, axis, (v) => v - sign * far, 'expo.inOut') }]; } },
  whip: { about: 'a fast swing of the camera that ends in the next scene', kind: 'join', length: 420, params: { way: side() }, make: (m) => { const [dx, dy] = dir(m.p.way); const o = other(m); const [axis, far, sign] = dx ? ['x', m.film.width, dx] as const : ['y', m.film.height, dy] as const; const T = (s: number) => round(m.length * s); return [...overlap(m), { set: m.id, ...keyed({ ...m, out: true }, axis, (v) => v + sign * far, [0.7, 0, 0.2, 1]) }, { set: o.id, ...keyed(o, axis, (v) => v - sign * far, [0.7, 0, 0.2, 1]) }, // One smear over both, so that no gap opens between them.
    { add: { id: m.name('smear'), type: 'adjust', at: round((m.layer.at ?? 0) + m.at), length: round(m.length), effects: [{ type: 'streak', angle: dx ? 0 : 90, length: [[0, 0], [T(0.5), round(far * 0.16), 'power2.in'], [T(1), 0, 'power2.out']] }] }, after: laterOf(m, m.id, o.id) }]; } },
  through: { about: 'the camera flies through the last scene into the next', kind: 'join', length: 800, params: { zoom: n(5, '×', 'how far in') }, make: (m) => { const o = other(m); return [...overlap(m), { set: m.id, ...keyed({ ...m, out: true }, 'scale', (v) => v * m.p.zoom, 'expo.inOut'), ...keyed({ ...m, out: true }, 'opacity', () => 0, 'linear', { from: 0.42, to: 0.6 }) }, { order: o.id, before: m.id, stay: false }, { set: o.id, ...keyed(o, 'scale', (v) => v * 0.55, 'expo.inOut') }]; } },
  iris: { about: 'a circle opens onto the next scene', kind: 'join', length: 800, params: { x: n(0, 'px', 'where it opens'), y: n(0, 'px', 'where it opens') }, make: (m) => { const o = other(m); const name = m.name(`${o.id}_iris`); const r = round(Math.hypot(m.film.width / 2 + Math.abs(m.p.x), m.film.height / 2 + Math.abs(m.p.y)) * 2.05); return [...overlap(m), { order: o.id, after: m.id, stay: false }, { add: { id: name, type: 'shape', shape: 'ellipse', at: round(o.start + o.at), x: m.p.x, y: m.p.y, width: [[0, 0], [round(m.length), r, 'travel']], height: [[0, 0], [round(m.length), r, 'travel']] }, after: o.id }, { set: o.id, matte: name }]; } },
  bleed: { about: 'the next scene spreads through the last one like ink', kind: 'join', length: 1100, params: { size: n(220, 'px', 'of the patches') }, make: (m) => { const o = other(m); return [...overlap(m), { order: o.id, after: m.id, stay: false }, { set: o.id, 'dissolve.size': m.p.size, 'dissolve.spread': 0.6, 'dissolve.progress': [[round(o.at), 0], [round(o.at + o.length), 1, 'power1.inOut']] }]; } },
  sweep: { about: 'the next scene is uncovered behind an edge', kind: 'join', length: 700, params: { angle: n(12, '°', 'the way the edge travels'), softness: n(4, 'px', 'of the edge') }, make: (m) => { const o = other(m); return [...overlap(m), { order: o.id, after: m.id, stay: false }, { set: o.id, 'wipe.angle': m.p.angle, 'wipe.softness': m.p.softness, 'wipe.progress': [[round(o.at), 0], [round(o.at + o.length), 1, 'travel']] }]; } },
  block: { about: 'a panel of colour runs across and leaves the next scene behind', kind: 'join', length: 800, params: { way: side(), color: color('#ffffff', 'of the panel') }, make: (m) => { const [dx, dy] = dir(m.p.way); const o = other(m); const name = m.name('block'); const half = round(m.length / 2); const [axis, far, sign] = dx ? ['x', m.film.width * 1.06, dx] as const : ['y', m.film.height * 1.06, dy] as const; return [{ set: m.id, length: round(m.at + half) }, { set: o.id, at: round(o.start + o.at + half) }, { add: { id: name, type: 'shape', width: round(m.film.width * 1.06), height: round(m.film.height * 1.06), fill: m.p.color, at: round(m.start + m.at), length: round(m.length), [axis]: [[0, round(-sign * far)], [half, 0, 'power3.inOut'], [round(m.length), round(sign * far), 'power3.inOut']] } }]; } },
  flash: { about: 'white for an instant. Never more than three in a second', kind: 'join', length: 260, params: { color: color('#ffffff', 'of the flash') }, make: (m) => { const o = other(m); const name = m.name('flash'); const peak = round(m.length * 0.25); return [{ set: m.id, length: round(m.at + peak) }, { set: o.id, at: round(o.start + o.at + peak) }, { add: { id: name, type: 'shape', width: m.film.width, height: m.film.height, fill: m.p.color, at: round(m.start + m.at), length: round(m.length), opacity: [[0, 0], [peak, 1, 'power2.in'], [round(m.length), 0, 'power2.out']] } }]; } },
  defocus: { about: 'the last scene goes out of focus and the next comes into it', kind: 'join', length: 900, params: { blur: n(50, 'px', 'how soft') }, make: (m) => { const o = other(m); return [...overlap(m), { set: m.id, ...keyed({ ...m, out: true }, 'blur', () => m.p.blur, 'power2.in', { to: 0.6 }), ...keyed({ ...m, out: true }, 'opacity', () => 0, 'linear', { from: 0.4, to: 0.7 }) }, { order: o.id, before: m.id, stay: false }, { set: o.id, ...keyed(o, 'blur', () => m.p.blur, 'power2.out', { from: 0.4 }) }]; } },
};

/** From where the camera is to somewhere else. */
function between(m: Making, name: string, to: (now: number) => number, ease: Ease): Array<[number, number] | [number, number, Ease]> {
  const now = valueOf(m.layer, name, m.at, m.film);
  const old = isAnimated(m.layer[name]) ? ((m.layer[name] as { keys?: Key[] }).keys ?? []).filter((k) => k.t < m.at) : [];
  return [...old.map((k): [number, number, Ease] => [k.t, Number(k.v), k.ease ?? 'power2.inOut']), [round(m.at), round(now, 4)], [round(m.at + m.length), round(to(now), 4), ease]];
}
