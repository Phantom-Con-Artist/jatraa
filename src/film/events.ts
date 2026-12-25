import { easeAt, isSpring, type Ease } from './ease.ts';
import { isAnimated, walk, type Film, type Layer, type Unit } from './format.ts';
import { filmTime, innerOf, lastsIn, lifeIn, type Inner } from './pace.ts';
import { unitTiming } from './scene.ts';

/** Something that begins or arrives, in film time. */
export interface Happening { T: number; layer: string; kind: 'enters' | 'leaves' | 'departs' | 'lands' | 'parts begin' | 'parts done'; what: string }

/** About how many parts a layer has, without measuring it. */
export function partCount(layer: Layer, { by }: Unit): number {
  const words = String(layer.text ?? '');
  const count = by === 'child' ? layer.layers?.length ?? 1 : by === 'copy' ? Number((layer.copies as { count?: unknown } | undefined)?.count) || 5 : by === 'line' ? words.split('\n').length : by === 'word' ? words.trim().split(/\s+/).length : [...words.replace(/\s/g, '')].length;
  return Math.max(1, count);
}

/** The share of its time after which a movement looks done. A long soft landing is over for the eye well before its last key. */
function lookedDone(ease: Ease | undefined, seconds: number): number {
  if (ease === 'hold' || ease === 'smooth') return 1;
  for (let i = 1; i <= 200; i++) if (easeAt(ease, i / 200, seconds) >= 0.96) return i / 200;
  return 1;
}
const RANKS = [/^(x|y|z|progress)$/, /^(scale|rotation|skew)/, /^(trim|width|height|radius|path)|\.progress$/];

/** When the eye sees a layer arrive, in film time: its first movement across the frame, else its growing or turning, else its appearing. */
export function arrivalOf(film: Film, id: string): number | null {
  const inners = new Map<string, Inner>();
  let own: Layer | null = null;
  const found: Array<{ mine: boolean; rank: number; from: number; T: number }> = [];
  for (const { layer, parent } of walk(film.layers)) {
    const outer = parent ? inners.get(parent.id)! : filmTime(film.length);
    const inner = innerOf(outer, layer);
    /** A moment of the layer's own time in the film. */
    const when = (t: number) => outer.film((layer.at ?? 0) + t);
    inners.set(layer.id, inner);
    if (layer.id === id) own = layer;
    if (!own || (layer !== own && ![...walk(own.layers ?? [])].some(({ layer: l }) => l === layer))) continue;
    const rankOf = (name: string) => { const i = RANKS.findIndex((r) => r.test(name)); return i < 0 ? RANKS.length : i; };
    const properties: Array<[string, unknown]> = [...Object.entries(layer), ...(layer.effects ?? []).flatMap((e) => Object.entries(e).map(([k, v]): [string, unknown] => [`${e.id ?? e.type}.${k}`, v]))];
    for (const [name, value] of properties) {
      const keys = isAnimated(value) ? value.keys ?? [] : [];
      const i = keys.findIndex((k, n) => n > 0 && JSON.stringify(k.v) !== JSON.stringify(keys[n - 1]!.v));
      if (i < 1) continue;
      const [a, b] = [keys[i - 1]!, keys[i]!];
      found.push({ mine: layer === own, rank: rankOf(name), from: when(a.t), T: when(a.t + (b.t - a.t) * lookedDone(b.ease, (b.t - a.t) / 1000)) });
    }
    for (const unit of layer.units ?? []) {
      if (!unit.from) continue;
      const [film, long] = unit.by === 'child' ? [inner.film, inner.end] : [when, lastsIn(outer, layer)];
      const timing = unitTiming(unit, partCount(layer, unit), long);
      found.push({ mine: layer === own, rank: Math.min(...Object.keys(unit.from).map(rankOf)), from: film(timing.at), T: film(timing.end - timing.length * (1 - lookedDone(unit.ease ?? 'settle', timing.length / 1000))) });
    }
  }
  const mine = found.some((f) => f.mine) ? found.filter((f) => f.mine) : found;
  if (!mine.length) return null;
  const rank = Math.min(...mine.map((f) => f.rank));
  const first = mine.filter((f) => f.rank === rank).sort((a, b) => a.from - b.from);
  // What sets off together arrives together.
  return Number(Math.max(...first.filter((f) => f.from <= first[0]!.from + 120).map((f) => f.T)).toFixed(1));
}

/** Everything that happens in a film, in order. A clock that bends the time inside a group is ignored. */
export function happenings(film: Film): Happening[] {
  const list: Happening[] = [];
  const inners = new Map<string | null, Inner>([[null, filmTime(film.length)]]);
  for (const { layer, parent } of walk(film.layers)) {
    const outer = inners.get(parent?.id ?? null)!;
    const inner = innerOf(outer, layer);
    inners.set(layer.id, inner);
    const [at, over] = lifeIn(outer, layer);
    const end = Math.min(outer.open[1], over);
    const when = (t: number) => outer.film((layer.at ?? 0) + t);
    if (layer.type === 'sound' || layer.hidden) continue;
    const add = (T: number, kind: Happening['kind'], what = '') => { if (T >= -1 && T <= film.length + 1) list.push({ T: Number(T.toFixed(1)), layer: layer.id, kind, what }); };
    if (layer.type !== 'camera' && layer.type !== 'adjust') {
      if (layer.at) add(at, 'enters');
      if (layer.length !== undefined && end < film.length - 1) add(end, 'leaves');
    }
    const properties: Array<[string, unknown]> = [...Object.entries(layer), ...(layer.effects ?? []).flatMap((e) => Object.entries(e).map(([k, v]): [string, unknown] => [`${e.id ?? e.type}.${k}`, v]))];
    for (const [name, value] of properties) {
      if (!isAnimated(value) || !value.keys || value.keys.length < 2) continue;
      for (const [i, key] of value.keys.entries()) {
        const before = value.keys[i - 1];
        const changed = before && JSON.stringify(before.v) !== JSON.stringify(key.v);
        if (changed) add(when(key.t), 'lands', name);
        const after = value.keys[i + 1];
        if (after && JSON.stringify(after.v) !== JSON.stringify(key.v) && !changed) add(when(key.t), 'departs', name);
      }
    }
    for (const unit of layer.units ?? []) {
      const [film, long] = unit.by === 'child' ? [inner.film, inner.end] : [when, lastsIn(outer, layer)];
      const timing = unitTiming(unit, partCount(layer, unit), long);
      add(film(timing.at), 'parts begin', unit.by);
      add(film(timing.end), 'parts done', unit.by);
    }
  }
  return list.sort((a, b) => a.T - b.T);
}

/** What the eye follows: a change of colour or of an effect does not pull it away. */
export const TRAVELS = /^(x|y|z|along|progress|scale[XY]?|rotation[XY]?|skew|opacity|width|height|path|zoom|trim(Start|End|Offset))$/;

/** Which eases a film uses for its movements, and how often: sameness shows here. */
export function easesOf(film: Film): Map<string, number> {
  const count = new Map<string, number>();
  const visit = (value: unknown) => {
    if (isAnimated(value)) { for (const key of (value.keys ?? []).slice(1)) { const name = isSpring(key.ease) ? 'spring' : typeof key.ease === 'string' ? key.ease : key.ease ? 'own curve' : 'power2.inOut'; count.set(name, (count.get(name) ?? 0) + 1); } return; }
    if (Array.isArray(value)) value.forEach(visit); else if (typeof value === 'object' && value !== null) Object.values(value).forEach(visit);
  };
  const own = (layer: Layer) => { if (layer.type === 'sound') return; visit(Object.entries(layer).filter(([name]) => TRAVELS.test(name)).map(([, value]) => value)); for (const u of layer.units ?? []) { const name = typeof u.ease === 'string' ? u.ease : u.ease ? 'own curve' : 'settle'; count.set(name, (count.get(name) ?? 0) + 1); } };
  for (const { layer } of walk(film.layers)) own(layer);
  return count;
}
