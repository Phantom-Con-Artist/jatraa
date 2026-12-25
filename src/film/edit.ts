import { brokenBy, strayBy, checkEffect, checkId, closest, EditError, inOurWords, isEffectName, looseKeys, nameFor, readKeys, readLayer, readNamedEffect, readParams, readProperty, readTime, readTold, readUnits, readValue } from './check-value.ts';
import { cloneOf, closeCels, divide, Draft, everyAnimated, insert, list, nextName, only, openCels, reachOf, renameIn, shiftInside, someOf, tidy, type Cel, type Edit } from './draft.ts';
import { addClips, addTracks, closeGaps, compound, copyClip, cutTime, onTracks, openCompound, removeClips, reorderClips, rollCut, shiftClips, slideClip, slipClip, splitClips, trackNamed, trimClip } from './cutting.ts';
import { setTransition } from './joining.ts';
import { changeSpeed, freeze } from './speeding.ts';
import { arrivalOf } from './events.ts';
import { rand } from './expr.ts';
import { COPIES, effectSpecs, exactRate, HAIR, isAnimated, isHeard, isTrack, skipOf, specsOf, usersOf, walk, type Animated, type Effect, type Film, type Key, type Layer, type Marker, type Spec } from './format.ts';
import { LOOKS } from './library/looks.ts';
import { cycleOf, layerOf, PIXELS } from './library/pixels.ts';
import { treated, TREATMENTS } from './library/treatments.ts';
import { MOVES, type Making } from './library/moves.ts';
import { invert, multiply, place, project } from './matrix.ts';
import { isBent } from './pace.ts';
import { Scene } from './scene.ts';
import { layersFromSvg } from './svg.ts';
import { fitFilm, naturalLength, outOfStep, settle, trackOf } from './tracks.ts';

export { EditError } from './check-value.ts';
export { nextName, someOf, type Edit } from './draft.ts';
export interface Outcome { film: Film; /** What to know besides that it worked. */ notes: string[]; /** Layers touched, for whoever is watching. */ touched: string[] }

const VERBS = ['add', 'set', 'key', 'unkey', 'move', 'remove', 'order', 'shift', 'trim', 'stagger', 'land', 'retime', 'copy', 'rename', 'group', 'ungroup', 'split', 'clip', 'cut', 'close', 'roll', 'slip', 'slide', 'speed', 'freeze', 'transition', 'draw', 'undraw', 'film', 'file', 'mark', 'unmark', 'look', 'pixel', 'treatment'] as const;
type Verb = (typeof VERBS)[number];
/** The first known verb in the order it was written decides; "in", "at" and others are helpers. A group also has a property called clip, which is true or false. */
const verbOf = (edit: Edit): Verb | undefined => Object.keys(edit).find((name): name is Verb => (VERBS as readonly string[]).includes(name) && !(name === 'clip' && typeof edit.clip === 'boolean'));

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
  checkEffect(draft.peek(id), type, address);
  const spec: Spec | undefined = name === 'off' ? { kind: 'flag', rest: false, about: 'switched off', still: true } : effectSpecs(type)[name];
  if (!spec) readParams(effectSpecs(type), { [name]: 0 }, film, address, type);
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

/** Part of a longer text that is to change, such as a page: {"replace": "old words", "with": "new ones"}, or a list of them. Anything else is given back as it is. */
function replaced(layer: Layer, name: string, value: unknown): unknown {
  const list = (Array.isArray(value) ? value : [value]) as Array<Record<string, unknown>>;
  if (!list.length || !list.every((v) => typeof v === 'object' && v !== null && !Array.isArray(v) && 'replace' in v)) return value;
  const what = `${layer.id}.${name}`;
  const before = layer[name];
  if (typeof before !== 'string') throw new EditError(`${what} ${before === undefined ? 'is empty' : 'is not one text'}, so nothing in it can be replaced`);
  let now: string = before;
  for (const { replace, with: by = '', all, ...other } of list) {
    if (typeof replace !== 'string' || !replace || typeof by !== 'string' || Object.keys(other).length) throw new EditError(`${what}: write {"replace": "old words", "with": "new ones"}, with "all": true for every place. Several at once are a list of these: [{"replace": …, "with": …}, …]`);
    const parts: string[] = now.split(replace);
    const quoted = JSON.stringify(replace.length > 60 ? `${replace.slice(0, 60)}…` : replace);
    if (parts.length === 1) throw new EditError(`${what} has no ${quoted}. It has to be the same to the letter, spaces and line breaks too`);
    if (parts.length > 2 && !all) throw new EditError(`${what} has ${quoted} ${parts.length - 1} times. Quote more of what is around the right one, or say "all": true`);
    now = parts.join(by);
  }
  return now;
}

function setProperties(draft: Draft, id: string, given: Record<string, unknown>) {
  const properties = inOurWords(draft.peek(id).type, given, draft.notes);
  for (const [name, given] of Object.entries(properties)) {
    const layer = draft.peek(id);
    const value = replaced(layer, name, given);
    if (name === 'id' || name === 'type' || name === 'layers') throw new EditError(name === 'id' ? 'Use rename to change an id' : name === 'type' ? 'A layer keeps its type; add a new layer instead' : 'Add, remove or order layers instead of setting them');
    if (name.includes('.')) {
      const slot = slotOf(draft, `${id}.${name}`);
      if (value === null) slot.put(undefined);
      else slot.put(name.startsWith('values.') ? readTold(layer, value, draft.film, slot.what) : readValue(slot.spec, value, draft.film, slot.what));
      continue;
    }
    if (isEffectName(layer.type, name) && value !== undefined) {
      // An effect by its own name: null takes it off, an object changes it.
      const l = draft.layer(id);
      const effects = l.effects ?? [];
      const i = effects.findIndex((e) => (e.id ?? e.type) === name);
      if (value === null) l.effects = effects.filter((_, k) => k !== i);
      else { const next = readNamedEffect(name, value, effects[i], draft.film, `${id}.${name}`, l); l.effects = i >= 0 ? effects.map((e, k) => (k === i ? next : e)) : [...effects, next]; }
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

/** Makes everything in a layer happen `by` times as slowly. */
function stretch(layer: Layer, by: number, inside: boolean): Layer {
  const next = everyAnimated(Object.fromEntries(Object.entries(layer).filter(([name]) => name !== 'layers')), (a) => ({ ...a, ...(a.keys ? { keys: a.keys.map((k) => ({ ...k, t: tidy(k.t * by) })) } : {}) })) as Layer;
  if (layer.length !== undefined) next.length = tidy(layer.length * by);
  if (inside && layer.at) next.at = tidy(layer.at * by);
  if (layer.units) next.units = layer.units.map((u) => ({ ...u, ...Object.fromEntries((['at', 'step', 'length', 'within'] as const).filter((n) => u[n] !== undefined).map((n) => [n, tidy(u[n]! * by)])) }));
  if (Array.isArray(layer.cels)) next.cels = (layer.cels as Array<{ at: number }>).map((c) => ({ ...c, at: tidy(c.at * by) }));
  if (layer.layers) next.layers = layer.layers.map((l) => stretch(l, by, true));
  if (layer.type === 'group' && layer.skip) next.skip = tidy(skipOf(layer) * by);
  return next;
}

const onTrack = (draft: Draft, id: string) => trackOf(draft, id) !== null;
/** Clips and other layers are dealt with differently. */
const sorted = (draft: Draft, ids: string[]): [clips: string[], others: string[]] => [ids.filter((id) => onTrack(draft, id)), ids.filter((id) => !onTrack(draft, id))];
const clipsOnly = (edit: Edit, verb: string, others: string[], names: string[]) => { const name = names.find((n) => edit[n] !== undefined); if (name && others.length) throw new EditError(`"${name}" is for clips on tracks, and ${someOf(others)} ${others.length > 1 ? 'are' : 'is'} on none. Use ${verb} without it`); };
/** Sets the properties that were written next to new clips. How one comes goes for its sound as well. */
const setAll = (draft: Draft, wishes: Array<[id: string, properties: Edit]>) => {
  for (const [id, { transition, ...properties }] of wishes) {
    setProperties(draft, id, properties);
    if (transition === undefined) continue;
    if (transition === null || !onTrack(draft, id)) setProperties(draft, id, { transition });
    else ACTIONS.transition(draft, { transition: id, ...(typeof transition === 'object' ? transition : typeof transition === 'string' ? { type: transition } : {}) });
  }
};

const ACTIONS: Record<Verb, (draft: Draft, edit: Edit) => void> = {
  add(draft, edit) {
    only(edit, 'add', ['in', 'before', 'after', 'index']);
    const raw = Array.isArray(edit.add) ? edit.add : [edit.add];
    edit = { ...edit, ...(edit.in === undefined ? {} : { in: trackNamed(draft, edit.in) }) };
    // On a track, what comes without a time of its own follows what is there.
    if (typeof edit.in === 'string' && draft.ids.has(edit.in) && isTrack(draft.peek(edit.in)) && edit.index === undefined && raw.every((one) => typeof one === 'object' && one !== null && !('at' in one) && !('lands' in one) && !('track' in one && one.track))) { const up = draft.parentOf(edit.in); setAll(draft, onTracks(draft, (told) => addClips(draft, { clip: raw, on: edit.in, ...(up === null ? {} : { in: up }) }, told))); return; }
    const layers = raw.flatMap((one) => {
      const { split, ...rest } = (one ?? {}) as Record<string, unknown>;
      if (rest.type === 'image' && split && typeof rest.svg === 'string') return [readLayer(layersFromSvg(rest.svg, rest, (type, p) => nameFor(type, p, draft.ids), draft.ids), draft.film, draft.ids)];
      return [readLayer(inOurWords(rest.type, rest, draft.notes), draft.film, draft.ids)];
    });
    // Tracks have a place of their own among the layers, unless they were given one.
    const loose = [edit.in, edit.before, edit.after, edit.index].every((where) => where === undefined);
    if (loose) addTracks(draft, layers.filter(isTrack));
    const rest = loose ? layers.filter((l) => !isTrack(l)) : layers;
    if (rest.length) insert(draft, rest, edit);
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
      const own = (T: number) => (slot.layer ? draft.timeIn(draft.parentOf(slot.layer), T) - (draft.peek(slot.layer).at ?? 0) : T);
      if (edit.keys !== undefined) { mergeKeys(slot, readKeys(slot.spec, edit.keys, draft.film, slot.what)); continue; }
      if (edit.v === undefined && edit.ease === undefined) throw new EditError(`key needs v, the value, or an ease: {"key": "${slot.what}", "at": 500, "v": 0, "ease": "settle"}`);
      const at = edit.T !== undefined ? tidy(own(readTime(draft.film, edit.T, 'T'))) : tidy(readTime(draft.film, edit.at ?? 0, 'at'));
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
      draft.layer(id).at = tidy(draft.timeIn(draft.parentOf(id), first + rank * by));
    }
  },

  /** Moves layers in time so that they arrive at a moment. */
  land(draft, edit) {
    only(edit, 'land', ['on', 'early']);
    const T = readTime(draft.film, edit.on, 'on') - (edit.early === undefined ? 0 : readTime(draft.film, edit.early, 'early'));
    for (const id of list(edit.land, 'land').map((name) => draft.find(name))) {
      const layer = draft.peek(id);
      const arrives = layer.type === 'sound' ? (typeof layer.lands === 'number' && layer.lands >= 0 ? layer.lands : draft.startOf(id)) : arrivalOf(draft.film, id) ?? (onTrack(draft, id) ? draft.startOf(id) : null); // a clip that stands still arrives with its cut
      const by = (to: number, from: number) => draft.timeIn(draft.parentOf(id), to) - draft.timeIn(draft.parentOf(id), from);
      if (arrives === null) throw new EditError(`Nothing in ${id} arrives anywhere, so it cannot land. Give it keys first, or use shift`);
      if (layer.type === 'sound' && typeof layer.lands === 'number' && layer.lands >= 0) { draft.layer(id).lands = tidy(draft.timeIn(draft.parentOf(id), T)); continue; }
      if (onTrack(draft, id)) { onTracks(draft, (told) => shiftClips(draft, [id], { by: by(T, arrives) }, told)); continue; }
      const at = tidy((layer.at ?? 0) + by(T, arrives));
      if (at) draft.layer(id).at = at; else delete (draft.layer(id) as Partial<Layer>).at;
    }
  },

  remove(draft, edit) {
    only(edit, 'remove', ['ripple', 'alone']);
    const [ids, known] = [[] as string[], new Set(draft.ids)];
    for (const name of list(edit.remove, 'remove')) {
      const dot = name.indexOf('.');
      if (dot < 0) { ids.push(draft.find(name)); continue; }
      const layer = draft.layer(draft.find(name.slice(0, dot)));
      const effects = (layer.effects ?? []).filter((e) => (e.id ?? e.type) !== name.slice(dot + 1));
      if (effects.length === (layer.effects ?? []).length) throw new EditError(`${layer.id} has no effect "${name.slice(dot + 1)}"${layer.effects?.length ? `. It has ${layer.effects.map((e) => e.id ?? e.type).join(', ')}` : ''}. To put a property back to its default, set it to null`);
      layer.effects = effects;
    }
    const [clips, others] = sorted(draft, ids);
    clipsOnly(edit, 'remove', others, ['ripple', 'alone']);
    if (clips.length) onTracks(draft, (told) => removeClips(draft, clips, { ripple: !!edit.ripple, alone: !!edit.alone }, told));
    for (const id of others) {
      if (!draft.ids.has(id)) continue; // it went with the group it was in
      const siblings = draft.list(draft.parentOf(id));
      siblings.splice(siblings.findIndex((l) => l.id === id), 1);
      draft.index();
    }
    for (const id of [...known].filter((name) => !draft.ids.has(name))) {
      const users = [...walk(draft.film.layers)].filter(({ layer }) => layer.matte === id || new RegExp(`\\b${id}\\.[A-Za-z]`).test(JSON.stringify({ ...layer, layers: undefined }))).map(({ layer }) => layer.id);
      if (users.length) draft.notes.push(`${users.join(', ')} still refer${users.length === 1 ? 's' : ''} to ${id}, which is gone`);
    }
  },

  order(draft, edit) {
    only(edit, 'order', ['in', 'before', 'after', 'index', 'stay']);
    const ids = list(edit.order, 'order').map((id) => draft.find(id));
    if (edit.in === undefined && edit.before === undefined && edit.after === undefined && edit.index === undefined) throw new EditError('order needs before, after, in or index');
    edit = { ...edit, ...(edit.in === undefined ? {} : { in: trackNamed(draft, edit.in) }) };
    const beside = edit.before ?? edit.after;
    if (beside !== undefined && onTrack(draft, draft.find(beside)) && ids.every((id) => onTrack(draft, id))) { onTracks(draft, (told) => reorderClips(draft, ids, draft.find(beside), edit.after !== undefined, told)); return; }
    const target = edit.in === undefined ? undefined : edit.in === null || edit.in === 'film' ? null : draft.find(edit.in, 'group');
    for (const id of ids) for (let up = target ?? (edit.before ?? edit.after ? draft.parentOf(draft.find(edit.before ?? edit.after)) : null); up; up = draft.parentOf(up)) if (up === id) throw new EditError(`${id} cannot go inside itself`);
    const stay = edit.stay !== false && ids.some((id) => (target !== undefined ? target : draft.parentOf((edit.before ?? edit.after ?? id) as string)) !== draft.parentOf(id));
    const scene = stay ? new Scene(draft.film) : null;
    const long = ids.map((id) => draft.lengthOf(id));
    const moving = ids.map((id, i) => {
      const siblings = draft.list(draft.parentOf(id));
      const start = draft.startOf(id);
      const [layer] = siblings.splice(siblings.findIndex((l) => l.id === id), 1);
      // On a track every clip ends somewhere: this one where it ended until now.
      return { layer: { ...layer!, ...(target && layer!.length === undefined && isTrack(draft.peek(target)) ? { length: ['video', 'sound'].includes(layer!.type) ? Math.min(long[i]!, naturalLength(draft.film, layer!)) : long[i]! } : {}) }, start };
    });
    // Found again after the layers were taken out, so that positions count without them.
    insert(draft, moving.map((m) => m.layer), edit);
    if (!scene) return;
    const after = new Scene(draft.film);
    for (const { layer, start } of moving) {
      const at = tidy(draft.timeIn(draft.parentOf(layer.id), start));
      if (at) layer.at = at; else delete layer.at;
      keepPose(draft, layer, scene, after, start);
    }
  },

  shift(draft, edit) {
    only(edit, 'shift', ['by', 'ripple', 'alone', 'how', 'on']);
    const [clips, others] = sorted(draft, list(edit.shift, 'shift').map((id) => draft.find(id)));
    clipsOnly(edit, 'shift', others, ['ripple', 'alone', 'how', 'on']);
    if (clips.length) onTracks(draft, (told) => shiftClips(draft, clips, edit, told));
    if (!others.length) return;
    const by = readTime(draft.film, edit.by, 'by');
    for (const id of others) {
      const layer = draft.layer(id);
      if (typeof layer.lands === 'number' && layer.lands >= 0) { layer.lands = Math.max(0, tidy(layer.lands + by)); continue; } // its start follows from that
      layer.at = tidy((layer.at ?? 0) + by);
      if (!layer.at) delete layer.at;
    }
  },

  trim(draft, edit) {
    only(edit, 'trim', ['from', 'to', 'ripple', 'alone']);
    if (edit.from === undefined && edit.to === undefined) throw new EditError('trim needs from, to or both, in film time: {"trim": "title", "from": 500, "to": "drop"}');
    const [clips, others] = sorted(draft, list(edit.trim, 'trim').map((id) => draft.find(id)));
    clipsOnly(edit, 'trim', others, ['ripple', 'alone']);
    const time = (name: 'from' | 'to') => (edit[name] === undefined ? {} : { [name]: readTime(draft.film, edit[name], name) });
    if (clips.length) onTracks(draft, (told) => { for (const id of clips) trimClip(draft, id, { ...time('from'), ...time('to'), ripple: !!edit.ripple, alone: !!edit.alone }, told); });
    for (const id of others) {
      const layer = draft.peek(id);
      const [start, whole] = [layer.at ?? 0, draft.lengthOf(id)];
      const own = (name: 'from' | 'to') => draft.timeIn(draft.parentOf(id), readTime(draft.film, edit[name], name));
      const from = edit.from === undefined ? start : own('from');
      const to = edit.to === undefined ? start + whole : own('to');
      if (typeof layer.lands === 'number' && layer.lands >= 0) throw new EditError(`${id} starts by where it lands, so it cannot be trimmed. Change its length`);
      if (to - from < 1) throw new EditError(`${id} would have no length: from ${tidy(from)} to ${tidy(to)}`);
      const by = tidy(from - start);
      const { before } = reachOf(draft.film, layer);
      if (-by > before + HAIR) throw new EditError(`${id} can start ${before ? `at most ${before} ms earlier` : 'no earlier'}: there is nothing more of ${String(layer.src)} before that`);
      const next = by ? shiftInside(layer, -by) : { ...layer };
      next.at = tidy((layer.at ?? 0) + by);
      if (!next.at) delete next.at;
      if (edit.to !== undefined || layer.length !== undefined) next.length = tidy(to - from);
      draft.replace(id, next);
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
    if (onTrack(draft, id) && into === undefined && before === undefined && after === undefined && index === undefined) { setAll(draft, onTracks(draft, (told) => copyClip(draft, edit, told))); return; }
    const name = checkId(as ?? nextName(id, draft.used), draft.ids);
    const made = cloneOf(draft, draft.peek(id), name);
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
    if (ids.some((id) => onTrack(draft, id))) { const name = onTracks(draft, () => compound(draft, ids, as)); if (Object.keys(properties).length) setProperties(draft, name, properties); return; }
    const parent = draft.parentOf(ids[0]!);
    if (ids.some((id) => draft.parentOf(id) !== parent)) throw new EditError('Only layers with the same parent can be grouped');
    const name = checkId(as ?? nextName('group', draft.used), draft.ids);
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
    if (start) draft.notes.push(`${name} begins at ${tidy(start)} ms, with the first of its layers. Times inside it, and its own keys, count from there`);
    if (Object.keys(properties).length) setProperties(draft, name, properties);
  },

  ungroup(draft, edit) {
    only(edit, 'ungroup', []);
    const id = draft.find(edit.ungroup);
    const group = draft.peek(id);
    if (group.type !== 'group') throw new EditError(`${id} is not a group`);
    if (onTrack(draft, id)) { onTracks(draft, () => openCompound(draft, id)); return; }
    const plain = Object.keys(group).filter((k) => !['id', 'type', 'layers', 'at', 'length', 'note', 'skip', 'track', 'steady'].includes(k));
    if (plain.length) draft.notes.push(`${id} had ${plain.join(', ')}, which the layers no longer get`);
    if (isBent(group)) throw new EditError(`${id} plays at another speed, which its layers cannot take along. Give it its own speed back first: {"speed": "${id}", "by": 1}`);
    const [start, skip] = [group.at ?? 0, skipOf(group)];
    const siblings = draft.list(draft.parentOf(id));
    siblings.splice(siblings.findIndex((l) => l.id === id), 1, ...(group.layers ?? []).flatMap((l) => {
      const early = isTrack(l) ? 0 : tidy(skip - (l.at ?? 0)); // what the group had skipped of it
      const cut = skip > 0 && early > 0;
      if (cut && l.length !== undefined && l.length <= early) return [];
      const at = cut ? start : tidy((l.at ?? 0) + start - skip);
      const own: Layer = { ...(cut ? shiftInside(l, -early) : l), at };
      if (cut && l.length !== undefined) own.length = tidy(l.length - early);
      if (!at) delete own.at;
      return [own];
    }));
    draft.index();
  },

  split(draft, edit) {
    only(edit, 'split', ['at', 'T', 'as', 'alone']);
    const ids = list(edit.split, 'split').map((id) => draft.find(id));
    if (ids.length > 1 && edit.as !== undefined) throw new EditError('"as" names the later half of one layer, not of several');
    if (ids.some((id) => onTrack(draft, id) || isTrack(draft.peek(id)))) { onTracks(draft, () => splitClips(draft, ids, edit)); return; }
    clipsOnly(edit, 'split', ids, ['alone']);
    for (const id of ids) divide(draft, id, edit.T !== undefined ? tidy(draft.timeIn(draft.parentOf(id), readTime(draft.film, edit.T, 'T')) - (draft.peek(id).at ?? 0)) : readTime(draft.film, edit.at, 'at'), edit.as);
  },

  /** A piece of a file, or a new layer, put on the tracks. */
  clip(draft, edit) { setAll(draft, onTracks(draft, (told) => addClips(draft, edit, told))); },
  cut(draft, edit) { onTracks(draft, (told) => cutTime(draft, edit, told)); },
  close(draft, edit) { onTracks(draft, (told) => closeGaps(draft, edit, told)); },
  roll(draft, edit) { onTracks(draft, () => rollCut(draft, edit)); },
  slip(draft, edit) { onTracks(draft, () => slipClip(draft, edit)); },
  slide(draft, edit) { onTracks(draft, () => slideClip(draft, edit)); },

  /** How fast a clip or a layer plays what is in it. */
  speed(draft, edit) { onTracks(draft, (told) => changeSpeed(draft, edit, told)); },
  freeze(draft, edit) { onTracks(draft, (told) => freeze(draft, edit, told)); },
  /** How a clip takes over from the one before it. */
  transition(draft, edit) { onTracks(draft, () => setTransition(draft, edit)); },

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
    const at = tidy(edit.T !== undefined ? draft.timeIn(draft.parentOf(id), readTime(draft.film, edit.T, 'T')) - (layer.at ?? 0) : readTime(draft.film, edit.at ?? 0, 'at'));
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
    const names = ['name', 'width', 'height', 'fps', 'length', 'background', 'values', 'shutter', 'loudness', 'brand', 'plan'];
    // The rest may speak of frames and of values, whichever was written first.
    const early = (name: string) => ['fps', 'values'].indexOf(name) >>> 0;
    for (const [name, value] of Object.entries(changes).sort(([a], [b]) => early(a) - early(b))) {
      const { film } = draft;
      switch (name) {
        case 'name': film.name = String(value); break;
        case 'width': case 'height': { const n = Number(value); if (!Number.isInteger(n) || n < 16 || n > 8192) throw new EditError(`film.${name} must be a whole number of pixels from 16 to 8192`); film[name] = n; break; }
        case 'fps': { const n = Number(value); if (!(n >= 1 && n <= 240)) throw new EditError('film.fps must be from 1 to 240'); film.fps = exactRate(n); break; }
        case 'length': { const n = readTime(film, value, 'film.length'); if (n <= 0) throw new EditError('film.length must be more than 0'); film.length = n; draft.sized = true; break; }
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
        case 'loudness': { if (value !== null && !(Number(value) >= -40 && Number(value) <= -5)) throw new EditError('film.loudness is how loud a finished file is, from -40 to -5 LUFS: -14 for the web, -16 for podcasts, -23 for television. null leaves the sound as it was mixed'); film.loudness = value === null ? null : Number(value); break; }
        case 'shutter': { const { angle = 180, phase } = (value ?? {}) as { angle?: number; phase?: number }; if (!(angle >= 0 && angle <= 720)) throw new EditError('film.shutter.angle must be from 0 (no motion blur) to 720'); film.shutter = { angle, ...(phase === undefined ? {} : { phase }) }; break; }
        case 'brand': film.brand = value === null ? undefined : { ...film.brand, ...(value as object) }; break;
        case 'plan': film.plan = value === null ? undefined : { ...film.plan, ...(value as object) }; break;
        default: throw new EditError(`A film has no "${name}".${closest(name, names) ? ` Did you mean "${closest(name, names)}"?` : ''} It has ${names.join(', ')}`);
      }
    }
  },

  /** What is known about a file: its name, what is in it, where it comes from. */
  file(draft, edit) {
    only(edit, 'file', ['name', 'about', 'note', 'remove']);
    const { film } = draft;
    for (const id of list(edit.file, 'file')) {
      const media = film.media?.find((m) => m.id === id);
      if (!media) { const files = (film.media ?? []).map((m) => m.id); const near = closest(id, files); throw new EditError(`The film has no file "${id}".${near ? ` Did you mean "${near}"?` : ''} ${files.length ? `It has ${someOf(files, 20)}` : 'Add it with the media tool first'}`); }
      if (edit.remove) {
        const users = usersOf(film, media);
        if (users.length) throw new EditError(`${id} is used by ${someOf(users)}. Take ${users.length > 1 ? 'these layers' : 'this layer'} away first`);
        film.media = film.media!.filter((m) => m !== media);
        if (!film.media.length) delete film.media;
        continue;
      }
      const next = { ...media };
      for (const [name, key] of [['name', 'name'], ['about', 'about'], ['note', 'source']] as const) {
        const words = edit[name];
        if (words === undefined) continue;
        if (words !== null && typeof words !== 'string') throw new EditError(`"${name}" of a file is text, or null to take it away`);
        if (words?.trim()) next[key] = words.trim().slice(0, 2000); else delete next[key];
      }
      film.media = film.media!.map((m) => (m === media ? next : m));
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

  /** Pictures that move by their colours alone: a scene of its own, or a cycle on layers that are there. */
  pixel(draft, edit) {
    only(edit, 'pixel', ['on', 'as', 'in', 'at', 'length', 'size', 'speed', 'colors', 'mark']);
    const name = edit.pixel as string | null;
    const on = edit.on === undefined ? null : list(edit.on, 'pixel: on').map((one) => draft.find(one));
    if (name === null) {
      if (!on) throw new EditError('Say from which layers it is taken off, such as {"pixel": null, "on": "title"}. A scene is a layer: {"remove": "waterfall"}');
      for (const id of on) {
        if (!draft.peek(id).effects?.some((e) => e.type === 'cycle')) throw new EditError(`${id} has no cycle`);
        const effects = draft.peek(id).effects!.filter((e) => e.type !== 'cycle');
        setProperties(draft, id, { effects: effects.length ? effects : null });
      }
      return;
    }
    const pixel = Object.hasOwn(PIXELS, String(name)) ? PIXELS[name] : undefined;
    if (!pixel) { const near = closest(String(name), Object.keys(PIXELS)); throw new EditError(`There is no pixel motion "${String(name)}".${near ? ` Did you mean "${near}"?` : ''} There are ${Object.keys(PIXELS).join(', ')}`); }
    const spec = effectSpecs('cycle');
    const own = Object.fromEntries((['size', 'speed', 'colors', 'mark'] as const).filter((n) => edit[n] !== undefined).map((n) => [n, readValue(spec[n]!, edit[n], draft.film, `pixel: ${n}`)]));
    for (const n of ['size', 'speed']) if (own[n] !== undefined && typeof own[n] !== 'number') throw new EditError(`pixel: ${n} is one number here. Set keys on the cycle afterwards`);
    if (Number(own.size ?? 1) < 1) throw new EditError('pixel: size is at least 1');
    const short = Math.min(draft.film.width, draft.film.height);
    if (on) {
      if (pixel.code) throw new EditError(`"${name}" is a scene of its own and goes on no layer: leave "on" out. For layers there are ${Object.keys(PIXELS).filter((n) => !PIXELS[n]!.code).join(', ')}`);
      for (const n of ['as', 'in', 'at', 'length']) if (edit[n] !== undefined) throw new EditError(`"${n}" is for a new layer, but "on" puts it on one that is there`);
      for (const id of on) {
        const layer = draft.peek(id);
        checkEffect(layer, 'cycle', id);
        if (['camera', 'act', 'pointer'].includes(layer.type)) throw new EditError(`${id} is ${layer.type === 'act' ? 'an' : 'a'} ${layer.type}, which has no surface. Name a layer that can be seen, such as a text, a shape or a picture`);
        const effect = cycleOf(name, short, own);
        const before = layer.effects ?? [];
        const place = before.findIndex((e) => e.type === 'cycle');
        // It comes after what corrects the picture and before what is laid around it: a glow belongs around the finished pixels.
        const late = before.findIndex((e) => !['lut', 'grade', 'duotone', 'fill', 'blur', 'sharpen'].includes(e.type));
        const effects = [...before];
        if (place >= 0) effects[place] = { ...effect, ...(before[place]!.id ? { id: before[place]!.id } : {}) }; else effects.splice(late < 0 ? before.length : late, 0, effect);
        setProperties(draft, id, { effects });
        draft.notes.push(`${id} has a cycle now: ${id}.cycle.speed, .colors, .size and .shift change it`);
      }
      return;
    }
    const plain = name.replace(/\s+/g, '-');
    const id = edit.as !== undefined ? String(edit.as) : draft.used.has(plain) ? nextName(plain, draft.used) : plain;
    if (draft.ids.has(id)) throw new EditError(`There is a layer ${id} already. Give this one another name with "as"`);
    const time = Object.fromEntries(['at', 'length'].filter((n) => edit[n] !== undefined).map((n) => [n, edit[n]]));
    insert(draft, [readLayer({ id, ...layerOf(name, draft.film, own), ...time }, draft.film, draft.ids)], { in: edit.in });
    draft.notes.push(`${id} is a ${pixel.code ? 'drawing that stands still' : 'full frame'} with a cycle that moves its colours${pixel.open ? '. It leaves parts open, so it lies over what is behind it' : ''}`);
  },

  /** Ready-made effects for sounds. What takes noise out of a recording stays. */
  treatment(draft, edit) {
    only(edit, 'treatment', ['on', 'amount']);
    const name = edit.treatment as string | null;
    if (name !== null && !TREATMENTS[name]) { const near = closest(String(name), Object.keys(TREATMENTS)); throw new EditError(`There is no treatment "${String(name)}".${near ? ` Did you mean "${near}"?` : ''} There are ${Object.keys(TREATMENTS).join(', ')}`); }
    if (edit.on === undefined) throw new EditError('Say which sounds or sound tracks it is for, such as {"treatment": "clear voice", "on": "A1"}');
    if (edit.amount !== undefined && !(Number(edit.amount) > 0 && Number(edit.amount) <= 1)) throw new EditError('amount is from 0 to 1');
    for (const id of list(edit.on, 'treatment: on').map((one) => draft.find(one))) {
      const layer = draft.peek(id);
      if (!isHeard(layer)) {
        const sounds = typeof layer.link === 'string' ? [...walk(draft.film.layers)].filter((w) => w.layer.link === layer.link && w.layer.type === 'sound').map((w) => w.layer.id) : [];
        throw new EditError(`${id} is seen, not heard. ${sounds.length ? `Its sound is ${sounds.join(' and ')}` : 'A treatment is for a sound, a sound track or a group of sounds'}`);
      }
      const effects = treated(layer.effects ?? [], name, Number(edit.amount ?? 1));
      setProperties(draft, id, { effects: effects.length ? effects : null });
      if (name !== null) draft.notes.push(`${id} has ${effects.map((e) => e.type).join(', ')} now, in this order`);
    }
  },

  unmark(draft, edit) {
    only(edit, 'unmark', []);
    const names = Array.isArray(edit.unmark) ? edit.unmark : [edit.unmark];
    for (const name of names) if (!draft.film.markers?.some((m) => m.name === name)) throw new EditError(`There is no marker "${String(name)}"`);
    draft.film.markers = draft.film.markers!.filter((m) => !names.includes(m.name));
    if (!draft.film.markers.length) delete draft.film.markers;
  },
};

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
  if (['x', 'y', 'rotation', 'scale'].some((n) => typeof own[n] === 'string')) { draft.notes.push(`${layer.id} takes its place from a value of the film, so it was not lined up again in its new place`); return; }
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
  const attempt = (where: string, work: () => void) => {
    try { work(); } catch (error) {
      if (error instanceof EditError) throw new EditError(`${where}${error.message}${/[.?!]$/.test(error.message) ? '' : '.'} Nothing was changed`);
      throw error;
    }
  };
  for (const [i, raw] of edits.entries()) {
    const edit = raw as Edit;
    const verb = typeof edit === 'object' && edit !== null ? verbOf(edit) : undefined;
    const where = edits.length > 1 ? `Edit ${i + 1} of ${edits.length}: ` : '';
    if (!verb) throw new EditError(`${where}${JSON.stringify(raw)?.slice(0, 80)} has no known verb. An edit begins with one of ${VERBS.join(', ')}. Nothing was changed`);
    attempt(where, () => ACTIONS[verb](draft, edit));
  }
  attempt('', () => settle(draft));
  attempt('', () => { for (const id of draft.touched) if (draft.ids.has(id)) { const { clock, speed } = draft.peek(id); if (clock !== undefined && speed !== undefined) throw new EditError(`${id} has a clock and a speed, and both say how its time runs. Set one of them to null`); } });
  fitFilm(draft);
  if (draft.film.layers !== film.layers) { const before = outOfStep(film); for (const [id, by] of outOfStep(draft.film)) if (before.get(id) !== by) draft.notes.push(`${id} is now out of step: it is heard ${Math.abs(by)} ms ${by > 0 ? 'after' : 'before'} its picture`); }
  // What something uses can neither go nor become something else.
  const broken = film.values && draft.film.values !== film.values ? brokenBy(film, draft.film) : [];
  if (broken.length) {
    const gone = Object.keys(film.values!).filter((name) => !(name in (draft.film.values ?? {}))).map((name) => `$${name}`);
    throw new EditError(gone.length ? `${gone.join(' and ')} ${gone.length > 1 ? 'are' : 'is'} still used by ${someOf(broken.map((f) => f.where))}. Give ${broken.length > 1 ? 'these' : 'it'} something else first. Nothing was changed` : `${broken[0]!.why}. Nothing was changed`);
  }
  const [stray] = draft.film.layers === film.layers ? [] : strayBy(film, draft.film);
  if (stray) throw new EditError(`${stray.why}. Nothing was changed`);
  return { film: draft.film, notes: draft.notes, touched: [...draft.touched].filter((id) => draft.ids.has(id)) };
}
