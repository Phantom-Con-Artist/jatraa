import { brokenBy, checkId, closest, EditError, isEffectName, looseKeys, nameFor, readEffect, readKeys, readLayer, readNamedEffect, readParams, readProperty, readTime, readUnits, readValue } from './check-value.ts';
import { bezierOf } from './ease.ts';
import { arrivalOf } from './events.ts';
import { rand } from './expr.ts';
import { COPIES, EFFECTS, isAnimated, specsOf, walk, type Animated, type Effect, type Film, type Key, type Layer, type Marker, type Spec } from './format.ts';
import { LOOKS } from './library/looks.ts';
import { MOVES, type Making } from './library/moves.ts';
import { invert, multiply, place, project } from './matrix.ts';
import { Scene } from './scene.ts';
import { layersFromSvg } from './svg.ts';
import { keyedValue, readProperty as readTrackOf } from './track.ts';

export { EditError } from './check-value.ts';
export type Edit = Record<string, unknown>;
export interface Outcome { film: Film; /** What to know besides that it worked. */ notes: string[]; /** Layers touched, for whoever is watching. */ touched: string[] }

const VERBS = ['add', 'set', 'key', 'unkey', 'move', 'remove', 'order', 'shift', 'trim', 'stagger', 'land', 'retime', 'copy', 'rename', 'group', 'ungroup', 'split', 'draw', 'undraw', 'film', 'mark', 'unmark', 'look'] as const;

/** A copy of the film in which only what is touched is new, so that everything else stays recognisably the same. */
class Draft {
  film: Film;
  readonly notes: string[] = [];
  readonly touched = new Set<string>();
  #own = new Set<object>();
  #parents = new Map<string, string | null>();
  readonly ids = new Set<string>();

  constructor(film: Film) { this.film = { ...film }; this.index(); }

  index() {
    this.ids.clear();
    this.#parents.clear();
    for (const { layer, parent } of walk(this.film.layers)) { this.ids.add(layer.id); this.#parents.set(layer.id, parent?.id ?? null); }
  }

  parentOf(id: string): string | null { return this.#parents.get(id) ?? null; }

  find(id: unknown, what = 'layer'): string {
    if (typeof id === 'string' && this.ids.has(id)) return id;
    const near = closest(String(id), this.ids);
    throw new EditError(`There is no ${what} "${String(id)}".${near ? ` Did you mean "${near}"?` : ''}${this.ids.size ? ` There are ${[...this.ids].slice(0, 40).join(', ')}` : ' The film is empty'}`);
  }

  /** The list a layer is in, ready to be changed. */
  list(parent: string | null): Layer[] {
    if (parent === null) { if (!this.#own.has(this.film.layers)) { this.film.layers = [...this.film.layers]; this.#own.add(this.film.layers); } return this.film.layers; }
    const group = this.layer(parent, false);
    if (group.type !== 'group') throw new EditError(`${parent} is a ${group.type} layer; only a group can hold layers`);
    if (!group.layers || !this.#own.has(group.layers)) { group.layers = [...(group.layers ?? [])]; this.#own.add(group.layers); }
    return group.layers;
  }

  /** A layer, ready to be changed. */
  layer(id: string, touch = true): Layer {
    const list = this.list(this.parentOf(id));
    const i = list.findIndex((l) => l.id === id);
    if (!this.#own.has(list[i]!)) { list[i] = { ...list[i]! }; this.#own.add(list[i]!); }
    if (touch) this.touched.add(id);
    return list[i]!;
  }

  peek(id: string): Layer {
    for (const { layer } of walk(this.film.layers)) if (layer.id === id) return layer;
    throw new EditError(`There is no layer "${id}"`);
  }

  lengthOf(id: string): number {
    const layer = this.peek(id);
    const parent = this.parentOf(id);
    return layer.length ?? Math.max(0, (parent ? this.lengthOf(parent) : this.film.length) - (layer.at ?? 0));
  }

  /** When a layer starts in the film. */
  startOf(id: string): number {
    const parent = this.parentOf(id);
    return (this.peek(id).at ?? 0) + (parent ? this.startOf(parent) : 0);
  }
}

const list = (value: unknown, what: string): string[] => {
  const ids = Array.isArray(value) ? value : [value];
  if (!ids.length || ids.some((id) => typeof id !== 'string')) throw new EditError(`${what} needs a layer’s id, or a list of them`);
  return ids as string[];
};
const only = (edit: Edit, verb: string, names: string[]) => {
  for (const name of Object.keys(edit)) if (name !== verb && !names.includes(name)) { const near = closest(name, names); throw new EditError(`"${verb}" does not take "${name}".${near ? ` Did you mean "${near}"?` : ''} It takes ${names.join(', ') || 'nothing else'}`); }
};

/** Something that moves: where it is stored and what it can hold. */
interface Slot { get(): unknown; put(value: unknown): void; spec: Spec; what: string; layer: string | null }

/** Finds title.y, title.glow.radius, title.copies.count, title.values.speed, title.units.0.range.start or $accent. */
function slotOf(draft: Draft, address: unknown): Slot {
  if (typeof address !== 'string') throw new EditError('Name what to change as "layer.property", for example "title.y"');
  const { film } = draft;
  if (address.startsWith('$')) {
    const name = address.slice(1);
    const now = film.values?.[name];
    if (now === undefined) throw new EditError(`The film has no value ${address}`);
    const sample = isAnimated(now) ? now.keys?.[0]?.v ?? now.value : now;
    return { get: () => draft.film.values?.[name], put: (value) => { draft.film.values = { ...draft.film.values, [name]: value as Animated }; }, spec: { kind: typeof sample === 'number' ? 'number' : 'color', rest: sample, about: '' }, what: address, layer: null };
  }
  const dot = address.indexOf('.');
  if (dot < 0) throw new EditError(`"${address}" names no property. Write "${address}.x" or another property of the layer`);
  const id = draft.find(address.slice(0, dot));
  const path = address.slice(dot + 1);
  const layer = () => draft.layer(id);
  const at = path.indexOf('.');
  if (at < 0) {
    const spec = specsOf(draft.peek(id).type)[path];
    if (!spec) readProperty(draft.peek(id), path, null, film); // explains what there is
    return { get: () => draft.peek(id)[path], put: (value) => { const l = layer(); if (value === undefined) delete l[path]; else l[path] = value; }, spec: spec!, what: address, layer: id };
  }
  const [head, name] = [path.slice(0, at), path.slice(at + 1)];
  if (head === 'copies' || head === 'values') {
    const spec = head === 'copies' ? COPIES[name] : { kind: 'object', rest: 0, about: '' } as Spec;
    if (!spec) throw new EditError(`copies have no "${name}". They have ${Object.keys(COPIES).join(', ')}`);
    return { get: () => (draft.peek(id)[head] as Record<string, unknown> | undefined)?.[name], put: (value) => { const l = layer(); const next = { ...(l[head] as object | undefined) } as Record<string, unknown>; if (value === undefined) delete next[name]; else next[name] = value; l[head] = next; }, spec, what: address, layer: id };
  }
  if (head === 'units') {
    const [index, ...rest] = name.split('.');
    const units = draft.peek(id).units ?? [];
    const unit = units[Number(index)];
    if (!unit) throw new EditError(`${id} has ${units.length} units, so there is no ${address}`);
    const change = (f: (u: Record<string, unknown>) => void) => { const l = layer(); const copy = structuredClone(l.units!) as unknown as Array<Record<string, unknown>>; f(copy[Number(index)]!); l.units = copy as unknown as Layer['units']; };
    if (rest[0] === 'range' && rest[1]) return { get: () => (unit.range as Record<string, unknown> | undefined)?.[rest[1]!], put: (value) => change((u) => { u.range = { ...(u.range as object | undefined), [rest[1]!]: value }; }), spec: { kind: 'number', rest: 0, about: '' }, what: address, layer: id };
    return { get: () => (rest.length > 1 ? (unit as unknown as Record<string, Record<string, unknown>>)[rest[0]!]?.[rest[1]!] : (unit as unknown as Record<string, unknown>)[rest[0]!]), put: (value) => { change((u) => { if (rest.length > 1) u[rest[0]!] = { ...(u[rest[0]!] as object | undefined), [rest[1]!]: value }; else u[rest[0]!] = value; }); draft.layer(id).units = readUnits(draft.peek(id).units, draft.peek(id), film) as Layer['units']; }, spec: { kind: 'object', rest: null, about: '', still: true }, what: address, layer: id };
  }
  const effects = () => draft.peek(id).effects ?? [];
  const index = () => { const i = effects().findIndex((e) => (e.id ?? e.type) === head); return i >= 0 ? i : effects().findIndex((e) => e.type === head); };
  const type = effects()[index()]?.type ?? head;
  if (!EFFECTS[type]) throw new EditError(`${id} has no effect "${head}", and there is no effect of that name. There are ${Object.keys(EFFECTS).join(', ')}`);
  const spec: Spec | undefined = name === 'off' ? { kind: 'flag', rest: false, about: 'switched off', still: true } : EFFECTS[type]!.params[name];
  if (!spec) readParams(EFFECTS[type]!.params, { [name]: 0 }, film, address, type);
  return {
    get: () => effects()[index()]?.[name],
    put: (value) => {
      const l = layer();
      const next = [...(l.effects ?? [])];
      let i = index();
      if (i < 0) { next.push({ type }); i = next.length - 1; } // naming an effect is enough to add it
      const effect: Effect = { ...next[i]! };
      if (value === undefined) delete effect[name]; else effect[name] = value;
      next[i] = effect;
      l.effects = next;
    },
    spec: spec!, what: address, layer: id,
  };
}

/** Puts keys into a property without losing the others. */
function mergeKeys(slot: Slot, keys: Key[]) {
  const now = slot.get();
  const old = isAnimated(now) ? now : undefined;
  const merged = new Map((old?.keys ?? []).map((k) => [k.t, k]));
  for (const key of keys) merged.set(key.t, { ...(merged.get(key.t)?.ease !== undefined && key.ease === undefined ? { ease: merged.get(key.t)!.ease } : {}), ...key });
  slot.put({ ...(old?.expr ? { expr: old.expr } : {}), keys: [...merged.values()].sort((a, b) => a.t - b.t) });
}

function setProperties(draft: Draft, id: string, properties: Record<string, unknown>) {
  for (const [name, value] of Object.entries(properties)) {
    const layer = draft.peek(id);
    if (name === 'id' || name === 'type' || name === 'layers') throw new EditError(name === 'id' ? 'Use rename to change an id' : name === 'type' ? 'A layer keeps its type; add a new layer instead' : 'Add, remove or order layers instead of setting them');
    if (name.includes('.')) {
      const slot = slotOf(draft, `${id}.${name}`);
      if (value === null) slot.put(undefined);
      else slot.put(name.startsWith('values.') ? (typeof value === 'object' ? looseKeys(value, draft.film, slot.what) : value) : readValue(slot.spec, value, draft.film, slot.what));
      continue;
    }
    if (isEffectName(layer.type, name) && value !== undefined) {
      // An effect by its own name: null takes it off, an object changes it.
      const l = draft.layer(id);
      const effects = l.effects ?? [];
      const i = effects.findIndex((e) => (e.id ?? e.type) === name);
      if (value === null) l.effects = effects.filter((_, k) => k !== i);
      else { const next = readNamedEffect(name, value, effects[i], draft.film, `${id}.${name}`); l.effects = i >= 0 ? effects.map((e, k) => (k === i ? next : e)) : [...effects, next]; }
      continue;
    }
    const before = layer[name];
    let next = value === null ? undefined : readProperty(layer, name, value, draft.film);
    // A rule that speaks of "value" stands on top of what was there.
    if (before !== undefined && isAnimated(next) && next.expr && !next.keys && next.value === undefined && /\bvalue\b/.test(next.expr)) next = { ...(isAnimated(before) ? { ...(before.keys ? { keys: before.keys } : {}), ...(before.value === undefined ? {} : { value: before.value }) } : { value: before }), expr: next.expr };
    if (isAnimated(before) && before.keys && before.keys.length > 1 && !(isAnimated(next) && next.keys)) draft.notes.push(`${id}.${name} had ${before.keys.length} keys and now ${isAnimated(next) ? 'follows a rule' : 'stays the same all the time'}`);
    const l = draft.layer(id);
    if (next === undefined) delete l[name]; else l[name] = next;
    if (name === 'path') showPath(draft, id);
  }
}
/** A shape that gets a path becomes one, unless it was told what to be. */
function showPath(draft: Draft, id: string) {
  const { type, path, shape } = draft.peek(id);
  if (type === 'shape' && path !== undefined && shape === undefined) draft.layer(id).shape = 'path';
}

/** Where a new or moved layer goes: into a group, before or after another, or on top. */
function insert(draft: Draft, layers: Layer[], edit: Edit) {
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

const everyAnimated = (value: unknown, change: (animated: { keys?: Key[] }) => unknown): unknown => {
  if (isAnimated(value)) return change(value as { keys?: Key[] });
  if (Array.isArray(value)) return value.map((v) => everyAnimated(v, change));
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, everyAnimated(v, change)]));
  return value;
};
const tidy = (n: number) => Number(n.toFixed(3));

/** Makes everything in a layer happen `by` times as slowly. */
function stretch(layer: Layer, by: number, inside: boolean): Layer {
  const next = everyAnimated(Object.fromEntries(Object.entries(layer).filter(([name]) => name !== 'layers')), (a) => ({ ...a, ...(a.keys ? { keys: a.keys.map((k) => ({ ...k, t: tidy(k.t * by) })) } : {}) })) as Layer;
  if (layer.length !== undefined) next.length = tidy(layer.length * by);
  if (inside && layer.at) next.at = tidy(layer.at * by);
  if (layer.units) next.units = layer.units.map((u) => ({ ...u, ...Object.fromEntries((['at', 'step', 'length', 'within'] as const).filter((n) => u[n] !== undefined).map((n) => [n, tidy(u[n]! * by)])) }));
  if (Array.isArray(layer.cels)) next.cels = (layer.cels as Array<{ at: number }>).map((c) => ({ ...c, at: tidy(c.at * by) }));
  if (layer.layers) next.layers = layer.layers.map((l) => stretch(l, by, true));
  return next;
}

/** Moves what happens inside a layer against its start, so that its start can move and the rest stay where it was. */
function slide(layer: Layer, by: number): Layer {
  const { layers, cels, units, skip, ...rest } = layer;
  const next = everyAnimated(rest, (a) => ({ ...a, ...(a.keys ? { keys: a.keys.map((k) => ({ ...k, t: tidy(k.t + by) })) } : {}) })) as Layer;
  // Parts that leave count from the end, unless they were given a time.
  if (units) next.units = units.map((u) => (u.at === undefined && u.to ? u : { ...u, at: tidy((u.at ?? 0) + by) }));
  if (layers) next.layers = layers.map((l) => ({ ...l, at: tidy((l.at ?? 0) + by) }));
  if (Array.isArray(cels)) {
    const moved = openCels(cels).map((c) => ({ ...c, at: tidy(c.at + by) }));
    const first = Math.max(0, moved.findLastIndex((c) => c.at <= 0));
    next.cels = closeCels(moved.slice(first).map((c, i) => (i ? c : { ...c, at: 0 })));
  }
  if (layer.type === 'video' || (layer.type === 'sound' && !layer.make)) { const from = tidy(Number(skip ?? 0) - by); if (from > 0) next.skip = from; } else if (skip !== undefined) next.skip = skip;
  return next;
}

/** Replaces names in rules and mattes when a layer gets another id. */
function renameIn(film: Film, from: string, to: string): Film {
  const word = new RegExp(`(?<![\\w$.'"])${from.replace(/-/g, '\\-')}(?=\\.[A-Za-z_])`, 'g');
  const change = (value: unknown, key?: string): unknown => {
    if (typeof value === 'string') return key === 'matte' && value === from ? to : key === 'expr' ? value.replace(word, to).replace(new RegExp(`(['"])${from}\\1`, 'g'), `$1${to}$1`) : key === 'text' ? value.replace(/\{[^{}]+\}/g, (m) => m.replace(word, to)) : value;
    if (Array.isArray(value)) { const next = value.map((v) => change(v, key)); return next.some((v, i) => v !== value[i]) ? next : value; }
    if (typeof value === 'object' && value !== null) { const next = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, change(v, ['from', 'to', 'add'].includes(key ?? '') ? 'expr' : k)])); return Object.entries(next).some(([k, v]) => v !== (value as Record<string, unknown>)[k]) ? next : value; }
    return value;
  };
  return change(film) as Film;
}

/** Cuts the keys of a property at a moment, so that both halves play as before. */
function cut(value: unknown, at: number, spec: Spec | undefined, film: Film, side: 'before' | 'after'): unknown {
  if (!isAnimated(value) || !value.keys?.length) return value;
  const keys = value.keys;
  const inside = side === 'before' ? keys.filter((k) => k.t < at) : keys.filter((k) => k.t > at).map((k) => ({ ...k, t: tidy(k.t - at) }));
  const next = keys.findIndex((k) => k.t > at);
  if (next <= 0) return side === 'before' ? value : { ...value, keys: keys.map((k) => ({ ...k, t: tidy(k.t - at) })) }; // nothing happens at the cut
  const [a, b] = [keys[next - 1]!, keys[next]!];
  if (!spec || spec.kind !== 'number') return { ...value, keys: side === 'before' ? [...inside, b] : [{ ...a, t: tidy(a.t - at) }, ...inside] };
  const read = readTrackOf(spec, value, film.values);
  const middle = 'track' in read ? tidy(keyedValue(read.track, at) as number) : (read.still as number);
  // A bezier can be cut exactly; anything else keeps its key outside the layer.
  const curve = bezierOf(b.ease);
  const p = (at - a.t) / (b.t - a.t);
  if (!curve) return { ...value, keys: side === 'before' ? [...inside, b] : [{ ...a, t: tidy(a.t - at) }, ...inside] };
  const [first, second] = splitEase(curve, p);
  return { ...value, keys: side === 'before' ? [...inside, { t: tidy(at), v: middle, ease: first }] : [{ t: 0, v: middle }, { ...b, t: tidy(b.t - at), ease: second }, ...inside.slice(1)] };
}

function splitEase([x1, y1, x2, y2]: [number, number, number, number], p: number): [Key['ease'], Key['ease']] {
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
  const share = ([x, y]: [number, number], [ox, oy]: [number, number], [ex, ey]: [number, number]): [number, number] => [Math.max(0, Math.min(1, (x - ox) / (ex - ox || 1))), ey - oy ? (y - oy) / (ey - oy) : 0];
  const make = (o: [number, number], q: [number, number], r: [number, number], s: [number, number]): Key['ease'] => [...share(q, o, s), ...share(r, o, s)].map((n) => Number(n.toFixed(4))) as [number, number, number, number];
  return [make([0, 0], a, d, m), make(m, e, c, [1, 1])];
}

interface Cel { at: number; svg?: string; use?: number }
/** Drawings that each hold their own picture, instead of pointing at an earlier one. */
const openCels = (cels: unknown): Array<{ at: number; svg: string }> => ((cels ?? []) as Cel[]).map((c, _, all) => ({ at: c.at, svg: (c.svg ?? all[c.use!]?.svg)! }));
/** The same picture is kept once. */
const closeCels = (cels: Cel[]): Cel[] => { const first = new Map<string, number>(); return cels.map(({ at, svg }, i) => { const known = first.get(svg!); if (known !== undefined) return { at, use: known }; first.set(svg!, i); return { at, svg }; }); };

const ACTIONS: Record<(typeof VERBS)[number], (draft: Draft, edit: Edit) => void> = {
  add(draft, edit) {
    only(edit, 'add', ['in', 'before', 'after', 'index']);
    const raw = Array.isArray(edit.add) ? edit.add : [edit.add];
    const layers = raw.flatMap((one) => {
      const { split, ...rest } = (one ?? {}) as Record<string, unknown>;
      if (rest.type === 'image' && split && typeof rest.svg === 'string') return [readLayer(layersFromSvg(rest.svg, rest, (type, p) => nameFor(type, p, draft.ids), draft.ids), draft.film, draft.ids)];
      return [readLayer(rest, draft.film, draft.ids)];
    });
    insert(draft, layers, edit);
    for (const layer of layers) for (const { layer: l } of walk([layer])) draft.touched.add(l.id);
  },

  set(draft, edit) {
    const { set, ...properties } = edit;
    if (!Object.keys(properties).length) throw new EditError('"set" names a layer; write the properties next to it, for example {"set": "title", "x": 40}');
    for (const id of list(set, 'set')) setProperties(draft, draft.find(id), properties);
  },

  key(draft, edit) {
    only(edit, 'key', ['at', 'T', 'v', 'ease', 'keys']);
    for (const address of Array.isArray(edit.key) ? edit.key : [edit.key]) {
      const slot = slotOf(draft, address);
      const start = slot.layer ? draft.startOf(slot.layer) : 0;
      if (edit.keys !== undefined) { mergeKeys(slot, readKeys(slot.spec, edit.keys, draft.film, slot.what)); continue; }
      if (edit.v === undefined && edit.ease === undefined) throw new EditError(`key needs v, the value, or an ease: {"key": "${slot.what}", "at": 500, "v": 0, "ease": "settle"}`);
      const at = edit.T !== undefined ? tidy(readTime(draft.film, edit.T, 'T') - start) : tidy(readTime(draft.film, edit.at ?? 0, 'at'));
      const now = slot.get();
      let v = edit.v;
      if (v === undefined) {
        const found = isAnimated(now) ? now.keys?.find((k) => k.t === at) : undefined;
        if (!found) throw new EditError(`${slot.what} has no key at ${at} ms to change the ease of${isAnimated(now) && now.keys?.length ? `. It has keys at ${now.keys.map((k) => k.t).join(', ')}` : ''}`);
        v = found.v;
      }
      const first = !isAnimated(now) || !now.keys?.length;
      mergeKeys(slot, readKeys(slot.spec, [[at, v, edit.ease]], draft.film, slot.what));
      if (slot.layer && slot.what === `${slot.layer}.path`) showPath(draft, slot.layer);
      if (first && at > 0 && !isAnimated(now)) {
        // The value it had so far is where the motion starts.
        const base = now === undefined ? slot.spec.rest : now;
        if (JSON.stringify((slot.get() as { keys: Key[] }).keys[0]!.v) === JSON.stringify(base)) continue;
        mergeKeys(slot, readKeys(slot.spec, [[0, base]], draft.film, slot.what));
        draft.notes.push(`${slot.what} now also has a key at 0 with the value it had, ${JSON.stringify(base)}`);
      }
    }
  },

  unkey(draft, edit) {
    only(edit, 'unkey', ['at', 'from', 'to']);
    for (const address of Array.isArray(edit.unkey) ? edit.unkey : [edit.unkey]) {
      const slot = slotOf(draft, address);
      const now = slot.get();
      if (!isAnimated(now) || !now.keys?.length) throw new EditError(`${slot.what} has no keys`);
      const [from, to] = edit.at !== undefined ? [readTime(draft.film, edit.at, 'at'), readTime(draft.film, edit.at, 'at')] : [edit.from === undefined ? -Infinity : readTime(draft.film, edit.from, 'from'), edit.to === undefined ? Infinity : readTime(draft.film, edit.to, 'to')];
      const keys = now.keys.filter((k) => k.t < from - 0.5 || k.t > to + 0.5);
      if (keys.length === now.keys.length) throw new EditError(`${slot.what} has no key there. It has keys at ${now.keys.map((k) => k.t).join(', ')}`);
      if (keys.length > 1 || (keys.length && now.expr)) slot.put({ ...now, keys });
      else slot.put(now.expr ? { expr: now.expr } : (keys[0] ?? now.keys.at(-1)!).v);
    }
  },

  /** A ready-made movement from the library, turned into ordinary edits. */
  move(draft, edit) {
    const { move: name, on, to, at, T, length, out, step, ...given } = edit;
    const move = MOVES[name as string];
    if (!move) { const near = closest(String(name), Object.keys(MOVES)); throw new EditError(`There is no move "${String(name)}".${near ? ` Did you mean "${near}"?` : ''} There are ${Object.keys(MOVES).join(', ')}`); }
    const isCamera = move.kind === 'camera';
    const ids = on === undefined && isCamera ? [null] : list(on, `move "${String(name)}": on`).map((id) => draft.find(id));
    const specs = move.params;
    // A move may use the same word for something of its own.
    const all: Record<string, unknown> = { ...given, ...(step !== undefined && 'step' in specs ? { step } : {}), ...(to !== undefined && 'to' in specs ? { to } : {}) };
    const p = { ...Object.fromEntries(Object.entries(specs).map(([key, spec]) => [key, spec.rest])), ...readParams(Object.fromEntries(Object.entries(specs).map(([key, spec]) => [key, { ...spec, still: true }])), all, draft.film, `move "${String(name)}"`, `"${String(name)}"`) };
    for (const [k, id] of ids.entries()) {
      const layer = id === null ? { id: '', type: 'camera' as const } : draft.peek(id);
      if (id !== null && !isCamera && (layer.type === 'sound' || layer.type === 'camera' && name !== 'shake')) throw new EditError(`"${String(name)}" needs something that can be seen, and ${id} is a ${layer.type} layer`);
      if (move.on && id !== null && !move.on.includes(layer.type)) throw new EditError(`"${String(name)}" works on ${move.on.join(' and ')} layers, and ${id} is a ${layer.type} layer`);
      if (out && move.kind !== 'in and out') throw new EditError(`"${String(name)}" has no way out`);
      const start = id === null ? 0 : draft.startOf(id);
      const whole = id === null ? draft.film.length : draft.lengthOf(id);
      const long = length === undefined ? move.length : readTime(draft.film, length, 'length');
      const later = ids.length > 1 ? k * (step === undefined ? 80 : readTime(draft.film, step, 'step')) : 0;
      // On the way in a move begins with the layer, on the way out it ends with it.
      const begin = (T !== undefined ? readTime(draft.film, T, 'T') - start : at !== undefined ? readTime(draft.film, at, 'at') : out || move.kind === 'join' ? whole - long : 0) + later;
      const making: Making = { film: draft.film, id: id ?? '', layer, at: tidy(begin), length: tidy(long), out: !!out, p, start, name: (base) => { let own = base; for (let n = 2; draft.ids.has(own); n++) own = `${base}${n}`; return own; } };
      if (move.kind === 'join') {
        if (to === undefined) throw new EditError(`"${String(name)}" joins two layers: name the one that comes with "to"`);
        const other = draft.find(to);
        if (draft.parentOf(other) !== draft.parentOf(id!)) throw new EditError(`${id} and ${other} have to be next to each other, in the same group or both at the top`);
        // The one that comes starts with the join, whatever its time was.
        const next = draft.layer(other);
        const from = tidy((layer.at ?? 0) + begin);
        if ((next.at ?? 0) > from || !next.at) { if (from) next.at = from; else delete next.at; }
        making.next = { id: other, layer: draft.peek(other), at: tidy(from - (next.at ?? 0)), start: draft.startOf(other) };
      }
      let made: Edit[];
      try { made = move.make(making); } catch (error) { throw new EditError(`"${String(name)}" ${id ? `on ${id} ` : ''}${(error as Error).message}`); }
      for (const one of made) { const verb = Object.keys(one).find((key): key is 'add' | 'set' | 'order' => key === 'add' || key === 'set' || key === 'order')!; ACTIONS[verb](draft, one); }
    }
  },

  /** Lets layers start one after another. */
  stagger(draft, edit) {
    only(edit, 'stagger', ['by', 'order', 'T', 'seed']);
    const ids = list(edit.stagger, 'stagger').map((id) => draft.find(id));
    const by = readTime(draft.film, edit.by ?? 80, 'by');
    const order = edit.order ?? 'forward';
    if (!['forward', 'backward', 'center', 'edges', 'random'].includes(order as string)) throw new EditError('order is forward, backward, center, edges or random');
    const first = edit.T === undefined ? Math.min(...ids.map((id) => draft.startOf(id))) : readTime(draft.film, edit.T, 'T');
    const middle = (ids.length - 1) / 2;
    const mixed = ids.map((_, i) => i).sort((a, b) => rand(a, Number(edit.seed ?? 1)) - rand(b, Number(edit.seed ?? 1)));
    for (const [i, id] of ids.entries()) {
      const rank = order === 'backward' ? ids.length - 1 - i : order === 'center' ? Math.abs(i - middle) - (ids.length % 2 ? 0 : 0.5) : order === 'edges' ? middle - Math.abs(i - middle) : order === 'random' ? mixed.indexOf(i) : i;
      const parent = draft.parentOf(id);
      draft.layer(id).at = tidy(first + rank * by - (parent ? draft.startOf(parent) : 0));
    }
  },

  /** Moves layers in time so that they arrive at a moment. */
  land(draft, edit) {
    only(edit, 'land', ['on', 'early']);
    const T = readTime(draft.film, edit.on, 'on') - (edit.early === undefined ? 0 : readTime(draft.film, edit.early, 'early'));
    for (const id of list(edit.land, 'land').map((name) => draft.find(name))) {
      const layer = draft.peek(id);
      const arrives = layer.type === 'sound' ? (typeof layer.lands === 'number' && layer.lands >= 0 ? layer.lands : draft.startOf(id)) : arrivalOf(draft.film, id);
      if (arrives === null) throw new EditError(`Nothing in ${id} arrives anywhere, so it cannot land. Give it keys first, or use shift`);
      if (layer.type === 'sound' && typeof layer.lands === 'number' && layer.lands >= 0) { const parent = draft.parentOf(id); draft.layer(id).lands = tidy(T - (parent ? draft.startOf(parent) : 0)); continue; }
      const at = tidy((layer.at ?? 0) + T - arrives);
      if (at) draft.layer(id).at = at; else delete (draft.layer(id) as Partial<Layer>).at;
    }
  },

  remove(draft, edit) {
    only(edit, 'remove', []);
    for (const name of list(edit.remove, 'remove')) {
      const dot = name.indexOf('.');
      if (dot > 0) { // an effect
        const layer = draft.layer(draft.find(name.slice(0, dot)));
        const effects = (layer.effects ?? []).filter((e) => (e.id ?? e.type) !== name.slice(dot + 1));
        if (effects.length === (layer.effects ?? []).length) throw new EditError(`${layer.id} has no effect "${name.slice(dot + 1)}"${layer.effects?.length ? `. It has ${layer.effects.map((e) => e.id ?? e.type).join(', ')}` : ''}. To put a property back to its default, set it to null`);
        layer.effects = effects;
        continue;
      }
      const id = draft.find(name);
      const siblings = draft.list(draft.parentOf(id));
      siblings.splice(siblings.findIndex((l) => l.id === id), 1);
      draft.index();
      const users = [...walk(draft.film.layers)].filter(({ layer }) => layer.matte === id || new RegExp(`\\b${id}\\.[A-Za-z]`).test(JSON.stringify({ ...layer, layers: undefined }))).map(({ layer }) => layer.id);
      if (users.length) draft.notes.push(`${users.join(', ')} still refer${users.length === 1 ? 's' : ''} to ${id}, which is gone`);
    }
  },

  order(draft, edit) {
    only(edit, 'order', ['in', 'before', 'after', 'index', 'stay']);
    const ids = list(edit.order, 'order').map((id) => draft.find(id));
    if (edit.in === undefined && edit.before === undefined && edit.after === undefined && edit.index === undefined) throw new EditError('order needs before, after, in or index');
    const target = edit.in === undefined ? undefined : edit.in === null || edit.in === 'film' ? null : draft.find(edit.in, 'group');
    for (const id of ids) for (let up = target ?? (edit.before ?? edit.after ? draft.parentOf(draft.find(edit.before ?? edit.after)) : null); up; up = draft.parentOf(up)) if (up === id) throw new EditError(`${id} cannot go inside itself`);
    const stay = edit.stay !== false && ids.some((id) => (target !== undefined ? target : draft.parentOf((edit.before ?? edit.after ?? id) as string)) !== draft.parentOf(id));
    const scene = stay ? new Scene(draft.film) : null;
    const moving = ids.map((id) => {
      const siblings = draft.list(draft.parentOf(id));
      const start = draft.startOf(id);
      const [layer] = siblings.splice(siblings.findIndex((l) => l.id === id), 1);
      return { layer: { ...layer! }, start };
    });
    // Found again after the layers were taken out, so that positions count without them.
    insert(draft, moving.map((m) => m.layer), edit);
    if (!scene) return;
    const after = new Scene(draft.film);
    for (const { layer, start } of moving) {
      const parent = draft.parentOf(layer.id);
      const at = tidy(start - (parent ? draft.startOf(parent) : 0));
      if (at) layer.at = at; else delete layer.at;
      keepPose(draft, layer, scene, after, start);
    }
  },

  shift(draft, edit) {
    only(edit, 'shift', ['by']);
    const by = readTime(draft.film, edit.by, 'by');
    for (const id of list(edit.shift, 'shift')) {
      const layer = draft.layer(draft.find(id));
      if (typeof layer.lands === 'number' && layer.lands >= 0) { layer.lands = Math.max(0, tidy(layer.lands + by)); continue; } // its start follows from that
      layer.at = tidy((layer.at ?? 0) + by);
      if (!layer.at) delete layer.at;
    }
  },

  trim(draft, edit) {
    only(edit, 'trim', ['from', 'to']);
    if (edit.from === undefined && edit.to === undefined) throw new EditError('trim needs from, to or both, in film time: {"trim": "title", "from": 500, "to": "drop"}');
    for (const name of list(edit.trim, 'trim')) {
      const id = draft.find(name);
      const [start, whole] = [draft.startOf(id), draft.lengthOf(id)];
      const from = edit.from === undefined ? start : readTime(draft.film, edit.from, 'from');
      const to = edit.to === undefined ? start + whole : readTime(draft.film, edit.to, 'to');
      const layer = draft.peek(id);
      if (typeof layer.lands === 'number' && layer.lands >= 0) throw new EditError(`${id} starts by where it lands, so it cannot be trimmed. Change its length`);
      if (to - from < 1) throw new EditError(`${id} would have no length: from ${tidy(from)} to ${tidy(to)}`);
      const by = tidy(from - start);
      const siblings = draft.list(draft.parentOf(id));
      const next = by ? slide(layer, -by) : { ...layer };
      next.at = tidy((layer.at ?? 0) + by);
      if (!next.at) delete next.at;
      if (edit.to !== undefined || layer.length !== undefined) next.length = tidy(to - from);
      siblings[siblings.findIndex((l) => l.id === id)] = next;
      draft.touched.add(id);
    }
  },

  retime(draft, edit) {
    only(edit, 'retime', ['by', 'length']);
    for (const name of list(edit.retime, 'retime')) {
      const id = draft.find(name);
      const now = draft.lengthOf(id);
      const by = edit.length !== undefined ? readTime(draft.film, edit.length, 'length') / now : Number(edit.by);
      if (!(by > 0) || !Number.isFinite(by)) throw new EditError('retime needs by, for example 1.5 for one and a half times as long, or the new length');
      const siblings = draft.list(draft.parentOf(id));
      const i = siblings.findIndex((l) => l.id === id);
      siblings[i] = stretch(siblings[i]!, by, false);
      if (edit.length !== undefined) siblings[i].length = readTime(draft.film, edit.length, 'length');
      draft.touched.add(id);
    }
  },

  copy(draft, edit) {
    const { copy, as, in: into, before, after, index, ...properties } = edit;
    const id = draft.find(copy);
    const source = structuredClone(draft.peek(id));
    const name = checkId(as ?? nextName(id, draft.ids), draft.ids);
    draft.ids.add(name);
    let made = { ...source, id: name };
    const names = new Map([[id, name]]);
    for (const { layer } of walk(source.layers ?? [])) { const other = nextName(layer.id, draft.ids); names.set(layer.id, other); draft.ids.add(other); }
    // Inside the copy, rules follow the copied layers.
    for (const [from, to] of names) if (from !== id) made = renameIn({ layers: [made] } as unknown as Film, from, to).layers[0]!;
    const rename = (layer: Layer): Layer => ({ ...layer, id: names.get(layer.id) ?? layer.id, ...(layer.layers ? { layers: layer.layers.map(rename) } : {}) });
    made = renameIn({ layers: [{ ...rename({ ...made, id }), id: name }] } as unknown as Film, id, name).layers[0]!;
    insert(draft, [made], into !== undefined || before !== undefined || after !== undefined || index !== undefined ? { in: into, before, after, index } : { after: id });
    if (Object.keys(properties).length) setProperties(draft, name, properties);
    draft.touched.add(name);
  },

  rename(draft, edit) {
    only(edit, 'rename', ['to']);
    const id = draft.find(edit.rename);
    const to = checkId(edit.to, draft.ids);
    draft.layer(id).id = to;
    draft.film = renameIn(draft.film, id, to);
    draft.index();
    draft.touched.delete(id);
    draft.touched.add(to);
  },

  group(draft, edit) {
    const { group, as, ...properties } = edit;
    const ids = list(group, 'group').map((id) => draft.find(id));
    const parent = draft.parentOf(ids[0]!);
    if (ids.some((id) => draft.parentOf(id) !== parent)) throw new EditError('Only layers with the same parent can be grouped');
    const name = checkId(as ?? nextName('group', draft.ids), draft.ids);
    const siblings = draft.list(parent);
    const inside = siblings.filter((l) => ids.includes(l.id));
    const at = siblings.findIndex((l) => l.id === inside.at(-1)!.id) - inside.length + 1;
    const rest = siblings.filter((l) => !ids.includes(l.id));
    // The group starts with its first layer, so that moving it later is simple.
    const start = Math.min(...inside.map((l) => l.at ?? 0));
    rest.splice(at, 0, { id: name, type: 'group', ...(start ? { at: start } : {}), layers: inside.map((l) => { const own = { ...l, at: tidy((l.at ?? 0) - start) }; if (!own.at) delete (own as Partial<Layer>).at; return own; }) });
    siblings.splice(0, siblings.length, ...rest);
    draft.index();
    draft.touched.add(name);
    if (Object.keys(properties).length) setProperties(draft, name, properties);
  },

  ungroup(draft, edit) {
    only(edit, 'ungroup', []);
    const id = draft.find(edit.ungroup);
    const group = draft.peek(id);
    if (group.type !== 'group') throw new EditError(`${id} is not a group`);
    const plain = Object.keys(group).filter((k) => !['id', 'type', 'layers', 'at', 'length', 'note'].includes(k));
    if (plain.length) draft.notes.push(`${id} had ${plain.join(', ')}, which the layers no longer get`);
    const siblings = draft.list(draft.parentOf(id));
    siblings.splice(siblings.findIndex((l) => l.id === id), 1, ...(group.layers ?? []).map((l) => { const at = tidy((l.at ?? 0) + (group.at ?? 0)); const own = { ...l, at }; if (!at) delete (own as Partial<Layer>).at; return own; }));
    draft.index();
  },

  split(draft, edit) {
    only(edit, 'split', ['at', 'T', 'as']);
    const id = draft.find(edit.split);
    const at = edit.T !== undefined ? tidy(readTime(draft.film, edit.T, 'T') - draft.startOf(id)) : readTime(draft.film, edit.at, 'at');
    const whole = draft.lengthOf(id);
    if (!(at > 0 && at < whole)) throw new EditError(`${id} runs for ${tidy(whole)} ms, so it cannot be split at ${tidy(at)}`);
    const name = checkId(edit.as ?? nextName(id, draft.ids), draft.ids);
    const layer = draft.peek(id);
    if (layer.type === 'group' || layer.units?.length) {
      // Its parts have times of their own: both halves play the whole and show their share of it.
      const second: Layer = structuredClone({ ...layer, id: name, at: tidy((layer.at ?? 0) + at), length: tidy(whole - at) });
      if (layer.type !== 'group') throw new EditError(`${id} moves its parts by units; group it first, then split the group`);
      if (layer.clock !== undefined) throw new EditError(`${id} bends time with its clock, so it cannot be split`);
      second.clock = { keys: [{ t: 0, v: at }, { t: tidy(whole - at), v: whole, ease: 'linear' }] };
      draft.ids.add(name);
      const rename = (l: Layer): Layer => { const n = nextName(l.id, draft.ids); draft.ids.add(n); return { ...l, id: n, ...(l.layers ? { layers: l.layers.map(rename) } : {}) }; };
      second.layers = second.layers!.map(rename);
      insert(draft, [second], { after: id });
      draft.layer(id).length = tidy(at);
      draft.touched.add(name);
      return;
    }
    const specs = specsOf(layer.type);
    const halves = (['before', 'after'] as const).map((side) => {
      const half = Object.fromEntries(Object.entries(layer).map(([k, v]) => [k, k === 'effects' ? (v as Effect[]).map((e) => Object.fromEntries(Object.entries(e).map(([n, p]) => [n, cut(p, at, EFFECTS[e.type]?.params[n], draft.film, side)]))) : cut(v, at, specs[k], draft.film, side)])) as Layer;
      return half;
    });
    const second: Layer = { ...halves[1]!, id: name, at: tidy((layer.at ?? 0) + at) };
    if (layer.length !== undefined) second.length = tidy(layer.length - at);
    if (layer.type === 'video' || layer.type === 'sound') second.skip = tidy(((layer.skip as number) ?? 0) + at);
    insert(draft, [second], { after: id });
    const first = draft.layer(id);
    for (const [k, v] of Object.entries(halves[0]!)) first[k] = v;
    first.length = tidy(at);
    draft.touched.add(name);
  },

  draw(draft, edit) {
    only(edit, 'draw', ['at', 'T', 'svg', 'use']);
    const name = edit.draw;
    if (typeof name === 'string' && !draft.ids.has(name) && typeof edit.svg === 'string') {
      insert(draft, [readLayer({ id: name, type: 'cels', cels: [] }, draft.film, draft.ids)], {});
      draft.notes.push(`${name} is a new cels layer, 1000 by 1000 px in the middle of the frame. Set its width, height, x and y as you like`);
    }
    const id = draft.find(name);
    const layer = draft.layer(id);
    if (layer.type !== 'cels') throw new EditError(`${id} is a ${layer.type} layer; only a cels layer holds drawings`);
    const at = tidy(edit.T !== undefined ? readTime(draft.film, edit.T, 'T') - draft.startOf(id) : readTime(draft.film, edit.at ?? 0, 'at'));
    const cels = openCels(layer.cels);
    let svg = edit.svg;
    if (edit.use !== undefined) {
      const from = readTime(draft.film, edit.use, 'use');
      const same = cels.find((c) => Math.abs(c.at - from) < 0.5);
      if (!same) throw new EditError(`${id} has no drawing at ${from} ms to show again${cels.length ? `. It has drawings at ${cels.map((c) => c.at).join(', ')}` : ''}`);
      svg = same.svg;
    }
    layer.cels = closeCels(readProperty(layer, 'cels', [...cels.filter((c) => Math.abs(c.at - at) >= 0.5), { at, svg }], draft.film) as Cel[]);
  },

  undraw(draft, edit) {
    only(edit, 'undraw', ['at', 'from', 'to']);
    const layer = draft.layer(draft.find(edit.undraw));
    const cels = openCels(layer.cels);
    const [from, to] = edit.at !== undefined ? [readTime(draft.film, edit.at, 'at'), readTime(draft.film, edit.at, 'at')] : [edit.from === undefined ? -Infinity : readTime(draft.film, edit.from, 'from'), edit.to === undefined ? Infinity : readTime(draft.film, edit.to, 'to')];
    const left = cels.filter((c) => c.at < from - 0.5 || c.at > to + 0.5);
    if (left.length === cels.length) throw new EditError(`${layer.id} has no drawing there. It has drawings at ${cels.map((c) => c.at).join(', ') || 'no time at all'}`);
    layer.cels = closeCels(left);
  },

  film(draft, edit) {
    only(edit, 'film', []);
    const changes = edit.film as Record<string, unknown>;
    if (typeof changes !== 'object' || changes === null) throw new EditError('film needs an object such as {"length": 8000, "background": "#101014"}');
    const names = ['name', 'width', 'height', 'fps', 'length', 'background', 'values', 'shutter', 'brand', 'plan'];
    // The rest may speak of frames and of values, whichever was written first.
    const early = (name: string) => ['fps', 'values'].indexOf(name) >>> 0;
    for (const [name, value] of Object.entries(changes).sort(([a], [b]) => early(a) - early(b))) {
      const { film } = draft;
      switch (name) {
        case 'name': film.name = String(value); break;
        case 'width': case 'height': { const n = Number(value); if (!Number.isInteger(n) || n < 16 || n > 8192) throw new EditError(`film.${name} must be a whole number of pixels from 16 to 8192`); film[name] = n; break; }
        case 'fps': { const n = Number(value); if (!(n >= 1 && n <= 240)) throw new EditError('film.fps must be from 1 to 240'); film.fps = n; break; }
        case 'length': { const n = readTime(film, value, 'film.length'); if (n <= 0) throw new EditError('film.length must be more than 0'); film.length = n; break; }
        case 'background': film.background = readValue({ kind: 'color', rest: '#000000', about: '' }, value, film, 'film.background') as Animated<string>; break;
        case 'values': {
          if (typeof value !== 'object' || value === null) throw new EditError('film.values must be an object such as {"accent": "#e2472b"}');
          const next = { ...film.values };
          for (const [key, v] of Object.entries(value)) {
            if (!/^[A-Za-z_]\w*$/.test(key)) throw new EditError(`"${key}" cannot be the name of a value: use letters, digits and _`);
            if (v === null) delete next[key]; else next[key] = (typeof v === 'object' ? looseKeys(v, film, `$${key}`) : v) as Animated;
          }
          film.values = next;
          break;
        }
        case 'shutter': { const { angle = 180, phase } = (value ?? {}) as { angle?: number; phase?: number }; if (!(angle >= 0 && angle <= 720)) throw new EditError('film.shutter.angle must be from 0 (no motion blur) to 720'); film.shutter = { angle, ...(phase === undefined ? {} : { phase }) }; break; }
        case 'brand': film.brand = value === null ? undefined : { ...film.brand, ...(value as object) }; break;
        case 'plan': film.plan = value === null ? undefined : { ...film.plan, ...(value as object) }; break;
        default: throw new EditError(`A film has no "${name}".${closest(name, names) ? ` Did you mean "${closest(name, names)}"?` : ''} It has ${names.join(', ')}`);
      }
    }
  },

  mark(draft, edit) {
    only(edit, 'mark', ['at', 'kind', 'length']);
    const name = String(edit.mark);
    const known = draft.film.markers?.find((m) => m.name === name);
    const marker: Marker = { ...known, name, at: known && edit.at === undefined ? known.at : readTime(draft.film, edit.at, 'at') }; // what is not mentioned stays
    if (edit.kind !== undefined) { if (!['scene', 'beat', 'cue', 'hold'].includes(edit.kind as string)) throw new EditError('A marker’s kind is scene, beat, cue or hold'); marker.kind = edit.kind as Marker['kind']; }
    if (edit.length !== undefined) marker.length = readTime(draft.film, edit.length, 'length');
    draft.film.markers = [...(draft.film.markers ?? []).filter((m) => m.name !== marker.name), marker].sort((a, b) => a.at - b.at);
  },

  /** A colour grading from the library, on an adjust layer over everything. */
  look(draft, edit) {
    only(edit, 'look', ['amount', 'as', 'in']);
    const id = String(edit.as ?? 'look');
    if (edit.look === null) { ACTIONS.remove(draft, { remove: id }); return; }
    const look = LOOKS[edit.look as string];
    if (!look) { const near = closest(String(edit.look), Object.keys(LOOKS)); throw new EditError(`There is no look "${String(edit.look)}".${near ? ` Did you mean "${near}"?` : ''} There are ${Object.keys(LOOKS).join(', ')}`); }
    if (edit.amount !== undefined && !(Number(edit.amount) >= 0 && Number(edit.amount) <= 1)) throw new EditError('amount is from 0 to 1');
    if (draft.ids.has(id) && draft.peek(id).type !== 'adjust') throw new EditError(`${id} is a ${draft.peek(id).type} layer. Give the look another name with "as"`);
    if (!draft.ids.has(id)) {
      // The view turns the finished picture into what a screen shows, so it stays above the look.
      const under = edit.in === undefined && draft.ids.has('view') && draft.peek('view').type === 'adjust' && !draft.parentOf('view');
      insert(draft, [readLayer({ id, type: 'adjust' }, draft.film, draft.ids)], under ? { before: 'view' } : { in: edit.in });
    }
    const amount = Number(edit.amount ?? look.amount ?? 1);
    setProperties(draft, id, { effects: structuredClone(look.effects), opacity: amount === 1 ? null : amount, note: String(edit.look) });
    draft.notes.push(`${id} is an adjust layer over everything with ${look.effects.map((e) => e.type).join(', ')}. Its opacity, ${amount}, is how much of the look shows`);
  },

  unmark(draft, edit) {
    only(edit, 'unmark', []);
    const names = Array.isArray(edit.unmark) ? edit.unmark : [edit.unmark];
    for (const name of names) if (!draft.film.markers?.some((m) => m.name === name)) throw new EditError(`There is no marker "${String(name)}"`);
    draft.film.markers = draft.film.markers!.filter((m) => !names.includes(m.name));
  },
};

export function nextName(id: string, taken: { has(id: string): boolean }): string {
  const base = id.replace(/_?\d+$/, '') || id;
  for (let n = 2; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`;
}

/** After a layer changed parents, makes it look the way it did at a moment. Works in the plane. */
function keepPose(draft: Draft, layer: Layer, before: Scene, after: Scene, T: number) {
  if (!('x' in specsOf(layer.type))) return; // sounds and gradings are nowhere
  const matrixAt = (scene: Scene) => { const p = scene.places.get(layer.id)!; const chain = []; for (let up = p.parent; up; up = up.parent) chain.unshift(up); return chain.reduce((m, up) => { const read = (n: string) => scene.valueAt(up, n, T) as number; const [sx, sy] = [read('scale') * read('scaleX'), read('scale') * read('scaleY')]; return multiply(m, place(read('x'), read('y'), 0, { rotation: read('rotation'), rotationX: 0, rotationY: 0, skew: read('skew'), scaleX: sx, scaleY: sy })); }, place(0, 0, 0, { rotation: 0, rotationX: 0, rotationY: 0, skew: 0, scaleX: 1, scaleY: 1 })); };
  const [was, now] = [matrixAt(before), invert(matrixAt(after))];
  if (!now) return;
  const change = multiply(now, was);
  if (change.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-6)) return;
  const own = draft.layer(layer.id);
  if (['x', 'y', 'rotation', 'scale', 'along'].some((n) => isAnimated(own[n]))) { draft.notes.push(`${layer.id} moves with keys, so it was not lined up again in its new place`); return; }
  const [x, y] = project(change, (own.x as number) ?? 0, (own.y as number) ?? 0);
  own.x = tidy(x);
  own.y = tidy(y);
  const turn = (Math.atan2(change[1]!, change[0]!) * 180) / Math.PI;
  const size = Math.hypot(change[0]!, change[1]!);
  if (Math.abs(turn) > 1e-6) own.rotation = tidy(((own.rotation as number) ?? 0) + turn);
  if (Math.abs(size - 1) > 1e-6) own.scale = Number((((own.scale as number) ?? 1) * size).toFixed(5));
}

/** Performs edits one after another on a copy. Either all of them work or none does. */
export function applyEdits(film: Film, edits: unknown): Outcome {
  if (!Array.isArray(edits) || !edits.length) throw new EditError('edits must be a list with at least one edit, for example [{"set": "title", "x": 40}]');
  const draft = new Draft(film);
  for (const [i, raw] of edits.entries()) {
    const edit = raw as Edit;
    const verbs = typeof edit === 'object' && edit !== null ? VERBS.filter((v) => v in edit) : [];
    // "in", "at" and others are helpers; the first known verb in the order it was written decides.
    const verb = verbs.length > 1 ? (Object.keys(edit).find((k) => (VERBS as readonly string[]).includes(k)) as (typeof VERBS)[number]) : verbs[0];
    const where = edits.length > 1 ? `Edit ${i + 1} of ${edits.length}: ` : '';
    if (!verb) throw new EditError(`${where}${JSON.stringify(raw)?.slice(0, 80)} has no known verb. An edit begins with one of ${VERBS.join(', ')}. Nothing was changed`);
    try {
      ACTIONS[verb](draft, edit);
    } catch (error) {
      if (error instanceof EditError) throw new EditError(`${where}${error.message}${error.message.endsWith('.') ? '' : '.'} Nothing was changed`);
      throw error;
    }
  }
  // What something uses can neither go nor become something else.
  const broken = film.values && draft.film.values !== film.values ? brokenBy(film, draft.film) : [];
  if (broken.length) {
    const gone = Object.keys(film.values!).filter((name) => !(name in (draft.film.values ?? {}))).map((name) => `$${name}`);
    throw new EditError(gone.length ? `${gone.join(' and ')} ${gone.length > 1 ? 'are' : 'is'} still used by ${someOf(broken.map((f) => f.where))}. Give ${broken.length > 1 ? 'these' : 'it'} something else first. Nothing was changed` : `${broken[0]!.why}. Nothing was changed`);
  }
  return { film: draft.film, notes: draft.notes, touched: [...draft.touched].filter((id) => draft.ids.has(id)) };
}

/** A list in words that does not get out of hand. */
export const someOf = (names: string[], most = 6) => (names.length > most ? `${names.slice(0, most).join(', ')} and ${names.length - most} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? 'nothing');
