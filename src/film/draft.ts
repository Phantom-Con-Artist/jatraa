import { checkId, closest, EditError } from './check-value.ts';
import { bezierOf } from './ease.ts';
import { partCount } from './events.ts';
import { laterRule, laterText } from './expr.ts';
import { COPIES, effectSpecs, HAIR, holds, isAnimated, skipOf, specsOf, walk, type Effect, type Film, type Key, type Layer, type Spec, type Unit } from './format.ts';
import { contentAt, contentEnd, roomOf, whenAt } from './pace.ts';
import { unitTiming } from './scene.ts';
import { keyedValue, readProperty as readTrackOf } from './track.ts';

export type Edit = Record<string, unknown>;

/** A copy of the film in which only what is touched is new, so that everything else stays recognisably the same. */
export class Draft {
  film: Film;
  /** What it was to begin with. */
  readonly before: Film;
  readonly notes: string[] = [];
  readonly touched = new Set<string>();
  /** Someone said how long the film is, so it does not follow its clips. */
  sized = false;
  #own = new Set<object>();
  #parents = new Map<string, string | null>();
  /** Where in its list each layer was last seen. */
  #spots = new Map<string, number>();
  readonly ids = new Set<string>();
  /** Names that are in use, or were a moment ago. What gets its name by itself never takes one of these: it would look like the layer that had it. */
  readonly used = new Set<string>();
  /** Links that were given out, though no clip may have them yet. */
  readonly links = new Set<string>();

  constructor(film: Film, before = film) { this.film = { ...film }; this.before = before; this.index(); }

  index() {
    this.ids.clear();
    this.#parents.clear();
    for (const { layer, parent, index } of walk(this.film.layers)) { this.ids.add(layer.id); this.used.add(layer.id); if (layer.matte) this.used.add(String(layer.matte)); this.#parents.set(layer.id, parent?.id ?? null); this.#spots.set(layer.id, index); }
  }
  /** Keeps a name for a layer that is about to come. */
  reserve(id: string): string { this.ids.add(id); this.used.add(id); return id; }
  #spot(list: Layer[], id: string): number {
    const known = this.#spots.get(id);
    if (known !== undefined && list[known]?.id === id) return known;
    const found = list.findIndex((l) => l.id === id);
    if (found >= 0) this.#spots.set(id, found);
    return found;
  }

  parentOf(id: string): string | null { return this.#parents.get(id) ?? null; }

  find(id: unknown, what = 'layer'): string {
    if (typeof id === 'string' && this.ids.has(id)) return id;
    if (this.film.media?.some((m) => m.id === id)) throw new EditError(`${String(id)} is a file, not a layer. {"clip": "${String(id)}"} puts it on a track, and {"file": "${String(id)}", …} says something about it`);
    const near = closest(String(id), this.ids);
    throw new EditError(`There is no ${what} "${String(id)}".${near ? ` Did you mean "${near}"?` : ''}${this.ids.size ? ` There are ${[...this.ids].slice(0, 40).join(', ')}` : ' The film is empty'}`);
  }

  /** The list a layer is in, ready to be changed. */
  list(parent: string | null): Layer[] {
    if (parent === null) { if (!this.#own.has(this.film.layers)) { this.film.layers = [...this.film.layers]; this.#own.add(this.film.layers); } return this.film.layers; }
    const group = this.layer(parent, false);
    if (!holds(group)) throw new EditError(`${parent} is ${/^[aeiou]/.test(group.type) ? 'an' : 'a'} ${group.type} layer; only a group, a web page or an element of one can hold layers`);
    if (!group.layers || !this.#own.has(group.layers)) { group.layers = [...(group.layers ?? [])]; this.#own.add(group.layers); }
    return group.layers;
  }

  /** A layer, ready to be changed. */
  layer(id: string, touch = true): Layer {
    const list = this.list(this.parentOf(id));
    const i = this.#spot(list, id);
    if (!this.#own.has(list[i]!)) { list[i] = { ...list[i]! }; this.#own.add(list[i]!); }
    if (touch) this.touched.add(id);
    return list[i]!;
  }

  peek(id: string): Layer {
    const parent = this.#parents.get(id);
    const list = parent === undefined ? [] : parent === null ? this.film.layers : this.peek(parent).layers ?? [];
    const layer = list[this.#spot(list, id)];
    if (!layer) throw new EditError(`There is no layer "${id}"`);
    return layer;
  }

  lengthOf(id: string): number {
    const layer = this.peek(id);
    const parent = this.parentOf(id);
    return layer.length ?? Math.max(0, (parent ? contentEnd(this.peek(parent), this.lengthOf(parent)) : this.film.length) - (layer.at ?? 0));
  }

  /** When a layer starts in the film. */
  startOf(id: string): number { return this.filmTime(this.parentOf(id), this.peek(id).at ?? 0); }
  /** The film time at which it is some time inside a group, the first if there are several. */
  filmTime(group: string | null, t: number): number {
    if (group === null) return t;
    const layer = this.peek(group);
    return this.filmTime(this.parentOf(group), (layer.at ?? 0) + (whenAt(layer, t, 0, this.lengthOf(group)) ?? whenAt(layer, t) ?? t - skipOf(layer)));
  }
  /** What time it is inside a group at a film time. That is what its layers count by. */
  timeIn(group: string | null, T: number): number {
    if (group === null) return T;
    const layer = this.peek(group);
    return contentAt(layer, this.timeIn(this.parentOf(group), T) - (layer.at ?? 0));
  }

  /** Puts a layer in the place of another. */
  replace(id: string, layer: Layer) {
    const siblings = this.list(this.parentOf(id));
    siblings[this.#spot(siblings, id)] = layer;
    this.#own.add(layer);
    this.touched.add(layer.id);
    if (layer.id !== id || layer.layers) this.index();
  }
}

export const list = (value: unknown, what: string): string[] => {
  const ids = Array.isArray(value) ? value : [value];
  if (!ids.length || ids.some((id) => typeof id !== 'string')) throw new EditError(`${what} needs a layer’s id, or a list of them`);
  return ids as string[];
};
export const only = (edit: Edit, verb: string, names: string[]) => {
  for (const name of Object.keys(edit)) if (name !== verb && !names.includes(name)) { const near = closest(name, names); throw new EditError(`"${verb}" does not take "${name}".${near ? ` Did you mean "${near}"?` : ''} It takes ${names.join(', ') || 'nothing else'}`); }
};

export const tidy = (n: number) => Number(n.toFixed(3));

/** Where a new or moved layer goes: into a group, before or after another, or on top. */
export function insert(draft: Draft, layers: Layer[], edit: Edit) {
  const beside = edit.before ?? edit.after;
  if (beside !== undefined) {
    const id = draft.find(beside);
    const siblings = draft.list(draft.parentOf(id));
    siblings.splice(siblings.findIndex((l) => l.id === id) + (edit.after !== undefined ? 1 : 0), 0, ...layers);
  } else {
    const parent = edit.in === undefined || edit.in === null || edit.in === 'film' ? null : draft.find(edit.in, 'group');
    const siblings = draft.list(parent);
    let at = typeof edit.index === 'number' ? Math.max(0, Math.min(siblings.length, edit.index)) : siblings.length;
    // What finishes the whole picture stays on top of whatever comes later.
    if (edit.index === undefined && layers.some((l) => l.type !== 'adjust')) while (at > 0 && siblings[at - 1]!.type === 'adjust' && !siblings[at - 1]!.at && siblings[at - 1]!.length === undefined) at--;
    siblings.splice(at, 0, ...layers);
  }
  draft.index();
}

export const everyAnimated = (value: unknown, change: (animated: { keys?: Key[] }) => unknown): unknown => {
  if (isAnimated(value)) return change(value as { keys?: Key[] });
  if (Array.isArray(value)) return value.map((v) => everyAnimated(v, change));
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, everyAnimated(v, change)]));
  return value;
};

export function nextName(id: string, taken: { has(id: string): boolean }): string {
  const base = id.replace(/_?\d+$/, '') || id;
  for (let n = 2; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`;
}

/** What can have {rules} in the middle of what is written: words and outlines. */
const WRITTEN = ['text', 'path', 'along', 'maskPath'];

/** Replaces names in rules and mattes when a layer gets another id. */
export function renameIn(film: Film, from: string, to: string): Film {
  const word = new RegExp(`(?<![\\w$.'"])${from.replace(/-/g, '\\-')}(?=\\.[A-Za-z_])`, 'g');
  const change = (value: unknown, key?: string): unknown => {
    if (typeof value === 'string') return key === 'matte' && value === from ? to : key === 'expr' ? value.replace(word, to).replace(new RegExp(`(['"])${from}\\1`, 'g'), `$1${to}$1`) : WRITTEN.includes(key!) ? value.replace(/\{[^{}]+\}/g, (m) => m.replace(word, to)) : value;
    if (Array.isArray(value)) { const next = value.map((v) => change(v, key)); return next.some((v, i) => v !== value[i]) ? next : value; }
    if (typeof value === 'object' && value !== null) { const next = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, change(v, ['from', 'to', 'add'].includes(key ?? '') ? 'expr' : k)])); return Object.entries(next).some(([k, v]) => v !== (value as Record<string, unknown>)[k]) ? next : value; }
    return value;
  };
  return change(film) as Film;
}

export interface Cel { at: number; svg?: string; use?: number }
/** Drawings that each hold their own picture, instead of pointing at an earlier one. */
export const openCels = (cels: unknown): Array<{ at: number; svg: string }> => ((cels ?? []) as Cel[]).map((c, _, all) => ({ at: c.at, svg: (c.svg ?? all[c.use!]?.svg)! }));
/** The same picture is kept once. */
export const closeCels = (cels: Cel[]): Cel[] => { const first = new Map<string, number>(); return cels.map(({ at, svg }, i) => { const known = first.get(svg!); if (known !== undefined) return { at, use: known }; first.set(svg!, i); return { at, svg }; }); };

/** Moves keys along the time, and rules that count it. */
const later = (value: unknown, by: number): unknown => everyAnimated(value, (a: { keys?: Key[]; expr?: string }) => ({ ...a, ...(a.keys ? { keys: a.keys.map((k) => ({ ...k, t: tidy(k.t + by) })) } : {}), ...(a.expr ? { expr: laterRule(a.expr, -by / 1000) } : {}) }));
/** The same for words and outlines, which may have rules in them. */
const wordsLater = (text: unknown, by: number): unknown => (typeof text === 'string' ? laterText(text, -by / 1000) : isAnimated(text) && text.keys ? { ...text, keys: text.keys.map((k) => ({ ...k, v: typeof k.v === 'string' ? laterText(k.v, -by / 1000) : k.v })) } : text);
/** Drawings that come earlier or later, from the one that is seen at the start. */
const celsLater = (cels: unknown, by: number): Cel[] => {
  const moved = openCels(cels).map((c) => ({ ...c, at: tidy(c.at + by) }));
  const first = Math.max(0, moved.findLastIndex((c) => c.at <= 0));
  return closeCels(moved.slice(first).map((c, i) => (i ? c : { ...c, at: 0 })));
};
/** Whether what a layer plays can start further in. A sound made here always plays from its beginning. */
const plays = (layer: Layer) => 'skip' in specsOf(layer.type) && !(layer.type === 'sound' && layer.make);
/** Parts that leave count from the end, unless they were given a time. */
const leaves = (unit: Unit) => unit.at === undefined && !!unit.to && !unit.from;
/** Where only a range decides, parts have no time at all. */
const timed = (unit: Unit) => !!(unit.from || unit.to) && !(unit.range && unit.at === undefined);
const unitLater = (unit: Unit, by: number): Unit => ({ ...unit, ...Object.fromEntries((['from', 'to', 'add'] as const).flatMap((side) => (unit[side] ? [[side, Object.fromEntries(Object.entries(unit[side]).map(([name, v]) => [name, typeof v === 'string' && name !== 'color' ? laterRule(v, -by / 1000) : later(v, by)]))]] : []))), ...(unit.range ? { range: later(unit.range, by) as Unit['range'] } : {}), ...(timed(unit) && !leaves(unit) ? { at: tidy((unit.at ?? 0) + by) } : {}) });

/** How much earlier a layer could start, and how much later it could end, before what it plays runs out. */
export function reachOf(film: Film, layer: Layer): { before: number; after: number } {
  if (layer.clock !== undefined || !['video', 'sound'].includes(layer.type) || layer.make) return { before: Infinity, after: Infinity };
  const media = film.media?.find((m) => m.id === layer.src);
  const { before, after } = roomOf(layer, media?.length || Infinity, layer.length ?? 0);
  return { before, after: layer.length === undefined ? Infinity : after };
}

/** Moves what happens inside a layer against its start, so that its start can move and the rest stay where it was. */
export function shiftInside(layer: Layer, by: number): Layer {
  const { layers, cels, units, ...rest } = layer;
  const next = later(rest, by) as Layer;
  for (const name of WRITTEN) if (rest[name] !== undefined) next[name] = wordsLater(next[name], by);
  if (next.effects) next.effects = next.effects.map((e) => (e.maskPath === undefined ? e : { ...e, maskPath: wordsLater(e.maskPath, by) as never }));
  let own = by; // how far its content has to move by itself
  if (plays(layer) && layer.clock === undefined) {
    const from = tidy(contentAt(layer, -by));
    if (from > 0) next.skip = from; else delete next.skip;
    own = Math.max(0, -from);
  }
  if (units) next.units = units.map((u) => unitLater(u, u.by === 'child' ? own : by));
  if (layers) next.layers = own ? layers.map((l) => ({ ...l, at: tidy((l.at ?? 0) + own) })) : layers;
  if (Array.isArray(cels)) next.cels = layer.clock === undefined ? celsLater(cels, by) : cels;
  return next;
}

/** A copy of a layer under a new name. Layers inside it get new names too, and what speaks of them follows. */
export function cloneOf(draft: Draft, source: Layer, name: string): Layer {
  const { id } = source;
  draft.reserve(name);
  const names = new Map([[id, name]]);
  for (const { layer } of walk(source.layers ?? [])) names.set(layer.id, draft.reserve(nextName(layer.id, draft.used)));
  let made: Layer = { ...structuredClone(source), id: name };
  for (const [from, to] of names) if (from !== id) made = renameIn({ layers: [made] } as unknown as Film, from, to).layers[0]!;
  const rename = (layer: Layer): Layer => ({ ...layer, id: names.get(layer.id) ?? layer.id, ...(layer.layers ? { layers: layer.layers.map(rename) } : {}) });
  return renameIn({ layers: [{ ...rename({ ...made, id }), id: name }] } as unknown as Film, id, name).layers[0]!;
}

/** Cuts a layer in two at a moment of its own time, so that both halves play on as if nothing had happened. Hands back the name of the later half. */
export function divide(draft: Draft, id: string, at: number, as?: unknown): string {
  const layer = draft.peek(id);
  const { film } = draft;
  const whole = draft.lengthOf(id);
  if (!(at > HAIR && at < whole - HAIR)) throw new EditError(`${id} runs for ${tidy(whole)} ms, so it cannot be split at ${tidy(at)}`);
  if (layer.type === 'sound' && layer.make) throw new EditError(`${id} is a sound made here, which always plays from its beginning, so it cannot be split. Give it another length instead`);
  const name = checkId(as ?? nextName(id, draft.used), draft.ids);
  const specs = specsOf(layer.type);
  const unitHalf = (unit: Unit, side: 'before' | 'after'): Unit => {
    // What leaves at the end does so at the end of the whole, not at that of the first half.
    const inside = unit.by === 'child';
    const told = leaves(unit) && timed(unit) ? { ...unit, at: tidy(unitTiming(unit, partCount(layer, unit), inside ? contentEnd(layer, whole) : whole).at) } : unit;
    return side === 'before' || inside ? told : unitLater(told, -at);
  };
  // Copies that lag behind still have to do what the first one did before the cut.
  const lags = !!(layer.copies as { delay?: unknown } | undefined)?.delay;
  const half = (side: 'before' | 'after'): Layer => {
    const cut = (value: unknown, spec: Spec | undefined) => (lags && side === 'after' ? later(value, -at) : halve(value, at, spec, film, side));
    const each = (values: object, spec: (name: string) => Spec | undefined) => Object.fromEntries(Object.entries(values).map(([n, v]) => [n, cut(v, spec(n))]));
    return Object.fromEntries(Object.entries(layer).map(([k, v]): [string, unknown] => [k,
      k === 'layers' ? v : k === 'units' ? (v as Unit[]).map((u) => unitHalf(u, side)) : k === 'effects' ? (v as Effect[]).map((e) => each(side === 'after' && e.maskPath !== undefined ? { ...e, maskPath: wordsLater(e.maskPath, -at) } : e, (n) => effectSpecs(e.type)[n]))
        : WRITTEN.includes(k) && side === 'after' ? cut(wordsLater(v, -at), specs[k]) : k === 'copies' ? each(v as object, (n) => COPIES[n]) : k === 'values' ? each(v as object, () => undefined) : cut(v, specs[k])])) as Layer;
  };
  const [first, second] = [half('before'), half('after')];
  second.at = tidy((layer.at ?? 0) + at);
  if (layer.length !== undefined) second.length = tidy(layer.length - at);
  if (layer.clock === undefined) { if (plays(layer)) second.skip = tidy(Math.max(0, contentAt(layer, at))); else if (Array.isArray(layer.cels)) second.cels = celsLater(layer.cels, -at); }
  // A fade belongs to the end it was made for.
  if (layer.type === 'sound') { delete first.fadeOut; delete second.fadeIn; }
  delete first.ending;
  delete second.transition;
  insert(draft, [cloneOf(draft, second, name)], { after: id });
  draft.replace(id, { ...first, length: tidy(at) });
  draft.touched.add(name);
  return name;
}

/** Cuts the keys of a property at a moment, so that both halves play as before. */
function halve(value: unknown, at: number, spec: Spec | undefined, film: Film, side: 'before' | 'after'): unknown {
  if (isAnimated(value) && value.expr && side === 'after') value = { ...value, expr: laterRule(value.expr, at / 1000) };
  if (!isAnimated(value) || !value.keys?.length) return value;
  const keys = value.keys;
  const inside = side === 'before' ? keys.filter((k) => k.t < at) : keys.filter((k) => k.t > at).map((k) => ({ ...k, t: tidy(k.t - at) }));
  const next = keys.findIndex((k) => k.t > at);
  if (next <= 0) return side === 'before' ? value : { ...value, keys: keys.map((k) => ({ ...k, t: tidy(k.t - at) })) }; // nothing happens at the cut
  const [a, b] = [keys[next - 1]!, keys[next]!];
  if (!spec || spec.kind !== 'number') return { ...value, keys: side === 'before' ? [...inside, b] : [{ ...a, t: tidy(a.t - at) }, ...inside] };
  const read = readTrackOf(spec, value, film.values);
  const middle = 'track' in read ? Number((keyedValue(read.track, at) as number).toFixed(spec.keyed ? 6 : 3)) : (read.still as number);
  // A bezier can be cut exactly; anything else keeps its key outside the layer.
  const curve = bezierOf(b.ease);
  const p = (at - a.t) / (b.t - a.t);
  const halves = curve && splitEase(curve, p);
  if (!halves) return { ...value, keys: side === 'before' ? [...inside, b] : [{ ...a, t: tidy(a.t - at) }, ...inside] };
  const [first, second] = halves;
  return { ...value, keys: side === 'before' ? [...inside, { t: tidy(at), v: middle, ease: first }] : [{ t: 0, v: middle }, { ...b, t: tidy(b.t - at), ease: second }, ...inside.slice(1)] };
}

/** The two parts of a curve, or null where one of them cannot be written as an ease, whose handles stay within its time. */
function splitEase([x1, y1, x2, y2]: [number, number, number, number], p: number): [Key['ease'], Key['ease']] | null {
  // Find the curve's own parameter for this share of the time, then split it there.
  let [low, high] = [0, 1];
  const at = (a: number, b: number, u: number) => 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u * u * b + u ** 3;
  for (let i = 0; i < 50; i++) { const u = (low + high) / 2; if (at(x1, x2, u) < p) low = u; else high = u; }
  const u = (low + high) / 2;
  const mix = (a: [number, number], b: [number, number]): [number, number] => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  const [p0, p1, p2, p3]: Array<[number, number]> = [[0, 0], [x1, y1], [x2, y2], [1, 1]];
  const [a, b, c] = [mix(p0!, p1!), mix(p1!, p2!), mix(p2!, p3!)];
  const [d, e] = [mix(a, b), mix(b, c)];
  const m = mix(d, e);
  const share = ([x, y]: [number, number], [ox, oy]: [number, number], [ex, ey]: [number, number]): [number, number] => [(x - ox) / (ex - ox || 1), ey - oy ? (y - oy) / (ey - oy) : 0];
  const make = (o: [number, number], q: [number, number], r: [number, number], s: [number, number]): Key['ease'] => [...share(q, o, s), ...share(r, o, s)].map((n) => Number(n.toFixed(4))) as [number, number, number, number];
  const parts = [make([0, 0], a, d, m), make(m, e, c, [1, 1])] as [Key['ease'], Key['ease']];
  return parts.every((ease) => [(ease as number[])[0]!, (ease as number[])[2]!].every((x) => x >= 0 && x <= 1)) ? parts : null;
}

/** A list in words that does not get out of hand. */
export const someOf = (names: string[], most = 6) => (names.length > most ? `${names.slice(0, most).join(', ')} and ${names.length - most} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? 'nothing');
