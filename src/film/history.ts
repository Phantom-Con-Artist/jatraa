import { holds, type Film, type Layer, type LayerType } from './format.ts';

/** One difference between two films. Together they can be put back, or shown to people. */
export type Change =
  | { kind: 'film'; name: string; from: unknown; to: unknown }
  /** A layer without what is inside it. */
  | { kind: 'add' | 'remove'; id: string; layer: Layer; parent: string | null }
  | { kind: 'set'; id: string; name: string; from: unknown; to: unknown }
  /** What a group, or the film itself, holds from back to front. */
  | { kind: 'inside'; parent: string | null; from: string[]; to: string[] };

export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined), Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined)];
  return x.length === y.length && x.every((k) => equal((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** The film taken apart: every layer by itself, and who holds whom. */
interface Flat { layers: Map<string, Layer>; inside: Map<string | null, string[]>; parents: Map<string, string | null> }
function flatten(film: Film): Flat {
  const flat: Flat = { layers: new Map(), inside: new Map(), parents: new Map() };
  const visit = (list: Layer[], parent: string | null) => {
    flat.inside.set(parent, list.map((l) => l.id));
    for (const layer of list) { flat.layers.set(layer.id, layer); flat.parents.set(layer.id, parent); if (layer.layers) visit(layer.layers, layer.id); }
  };
  visit(film.layers, null);
  return flat;
}
const alone = ({ layers, ...layer }: Layer): Layer => (layers ? { ...layer, layers: [] } : layer) as Layer;

export function differences(a: Film, b: Film): Change[] {
  if (a === b) return [];
  const changes: Change[] = [];
  for (const name of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Film>) {
    if (name === 'layers' || a[name] === b[name]) continue;
    if (name === 'values') { for (const key of new Set([...Object.keys(a.values ?? {}), ...Object.keys(b.values ?? {})])) if (!equal(a.values?.[key], b.values?.[key])) changes.push({ kind: 'film', name: `$${key}`, from: a.values?.[key], to: b.values?.[key] }); continue; }
    if (!equal(a[name], b[name])) changes.push({ kind: 'film', name, from: a[name], to: b[name] });
  }
  if (a.layers === b.layers) return changes;
  const [old, now] = [flatten(a), flatten(b)];
  for (const [id, layer] of old.layers) if (!now.layers.has(id)) changes.push({ kind: 'remove', id, layer: alone(layer), parent: old.parents.get(id)! });
  for (const [id, layer] of now.layers) if (!old.layers.has(id)) changes.push({ kind: 'add', id, layer: alone(layer), parent: now.parents.get(id)! });
  for (const parent of new Set([...old.inside.keys(), ...now.inside.keys()])) {
    const [from, to] = [old.inside.get(parent) ?? [], now.inside.get(parent) ?? []];
    if (!equal(from, to)) changes.push({ kind: 'inside', parent, from, to });
  }
  for (const [id, layer] of now.layers) {
    const before = old.layers.get(id);
    if (!before || before === layer) continue;
    for (const name of new Set([...Object.keys(before), ...Object.keys(layer)])) if (name !== 'layers' && name !== 'id' && !equal(before[name], layer[name])) changes.push({ kind: 'set', id, name, from: before[name], to: layer[name] });
  }
  return changes;
}

type Turned = Exclude<Change, { kind: 'add' | 'remove' }>;
export const reversed = (changes: Change[]): Change[] => changes.map((c): Change => {
  if (c.kind === 'add' || c.kind === 'remove') return { ...c, kind: c.kind === 'add' ? 'remove' : 'add' };
  const { from, to } = c as Turned;
  return { ...c, from: to, to: from } as Change;
}).reverse();

/**
 * Works out who holds whom after changes, in a film whose layers may have been moved since.
 * A layer goes only if it is still where the change found it, and nothing that came later gets lost.
 */
function rearrange({ inside, parents }: Flat, layers: Map<string, unknown>, gone: Set<string>, changes: Change[], clashes: string[]) {
  const lists = new Map(changes.filter((c) => c.kind === 'inside').map((c) => [c.parent, c]));
  const [leaves, arrives] = [new Map<string, string | null>(), new Map<string, string | null>()];
  for (const { parent, from, to } of lists.values()) {
    for (const id of from) if (!to.includes(id)) leaves.set(id, parent);
    for (const id of to) if (!from.includes(id)) arrives.set(id, parent);
  }
  const place = new Map(parents);
  const isAround = (id: string, group: string | null) => { for (let up: string | null | undefined = group; typeof up === 'string'; up = place.get(up)) if (up === id) return true; return false; };
  // One after another, as soon as the group a layer goes to is in place itself.
  for (let left = -1; arrives.size !== left;) {
    left = arrives.size;
    for (const [id, to] of arrives) {
      const at = place.get(id);
      if (at !== to && (!layers.has(id) || at !== leaves.get(id) || (to !== null && !(place.has(to) && inside.has(to))) || isAround(id, to))) continue;
      place.set(id, to);
      arrives.delete(id);
    }
  }
  for (const [id, to] of arrives) {
    if (place.has(id)) clashes.push(`the place of ${id}`);
    else if (layers.has(id)) { layers.delete(id); clashes.push(`${id}, because ${to} is ${to !== null && place.has(to) ? 'no group any more' : 'gone'}`); } else clashes.push(`${id}, which is gone`);
  }

  // Never throw away what was put into a group later.
  for (let sure = false; !sure;) {
    sure = true;
    for (const id of gone) {
      const later = [...place].filter(([kid, parent]) => parent === id && !gone.has(kid)).map(([kid]) => kid);
      if (!later.length) continue;
      clashes.push(`${id}, because ${later.join(', ')} ${later.length === 1 ? 'was' : 'were'} put into it later`);
      gone.delete(id);
      sure = false;
    }
  }

  for (const [parent, now] of inside) {
    const stays = (id: string) => place.get(id) === parent && !gone.has(id);
    const change = lists.get(parent);
    if (!change) { if (!now.every(stays)) inside.set(parent, now.filter(stays)); continue; }
    const { from, to } = change;
    const both = (id: string) => from.includes(id) && to.includes(id);
    let list = now.filter(stays);
    // What others have put in between keeps its place. Only if they have changed the order too, theirs stands.
    if (equal(now.filter((id) => from.includes(id)), from.filter((id) => now.includes(id)))) {
      const ordered = to.filter((id) => both(id) && list.includes(id));
      list = list.map((id) => (both(id) ? ordered.shift()! : id));
    } else if (!equal(from.filter(both), to.filter(both))) clashes.push(`the order in ${parent ?? 'the film'}`);
    for (const [i, id] of to.entries()) {
      if (!stays(id) || list.includes(id)) continue;
      const [below, above] = [to.slice(0, i).findLast((other) => list.includes(other)), to.slice(i + 1).find((other) => list.includes(other))];
      list.splice(below !== undefined ? list.indexOf(below) + 1 : above !== undefined ? list.indexOf(above) : list.length, 0, id);
    }
    inside.set(parent, list);
  }
}

/** Makes changes to a film that may have moved on since. Says which could not be made because someone changed the same thing. */
export function applyChanges(film: Film, changes: Change[]): { film: Film; clashes: string[] } {
  const clashes: string[] = [];
  const next: Film = { ...film };
  const flat = flatten(film);
  const { inside } = flat;
  const layers = new Map([...flat.layers].map(([id, layer]) => [id, { layer, own: layer }]));
  const gone = new Set<string>();

  for (const change of changes) {
    if (change.kind !== 'film') continue;
    if (change.name.startsWith('$')) {
      const key = change.name.slice(1);
      if (!equal(next.values?.[key], change.from)) { clashes.push(change.name); continue; }
      const values = { ...next.values };
      if (change.to === undefined) delete values[key]; else values[key] = change.to as never;
      if (Object.keys(values).length || film.values) next.values = values; else delete next.values;
      continue;
    }
    const name = change.name as keyof Film;
    if (!equal(next[name], change.from)) { clashes.push(`the film’s ${name}`); continue; }
    if (change.to === undefined) delete next[name]; else (next as unknown as Record<string, unknown>)[name] = change.to;
  }

  /** Whether a layer can hold others once the changes are made: what was a group may be a clip by now, and the other way round. */
  const willHold = (id: string) => { const { type } = layers.get(id)!.own; return holds({ type: (changes.find((c) => c.kind === 'set' && c.id === id && c.name === 'type' && c.from === type) as Change & { kind: 'set' } | undefined)?.to as LayerType ?? type }); };
  for (const change of changes) {
    if (change.kind === 'add') {
      if (layers.has(change.id)) { clashes.push(`${change.id}, which exists again`); continue; }
      layers.set(change.id, { layer: change.layer, own: change.layer });
      if (holds(change.layer)) inside.set(change.id, []);
    } else if (change.kind === 'remove') gone.add(change.id);
    else if (change.kind === 'inside' && change.parent !== null && layers.has(change.parent) && !inside.has(change.parent) && willHold(change.parent)) inside.set(change.parent, []); // it becomes a group again
  }
  rearrange(flat, layers, gone, changes, clashes);

  // Another type comes with its own properties, so they change together or not at all. And only an empty group can become a clip.
  const stays = new Set<string>();
  for (const change of changes) {
    if (change.kind !== 'set' || change.name !== 'type' || !layers.has(change.id) || gone.has(change.id)) continue;
    const later = holds({ type: change.to as LayerType }) ? [] : inside.get(change.id) ?? [];
    if (later.length) clashes.push(`${change.id}, because ${later.join(', ')} ${later.length === 1 ? 'lies' : 'lie'} in it`);
    else if (layers.get(change.id)!.own.type !== change.from) clashes.push(`${change.id}.type`);
    else continue;
    stays.add(change.id);
  }
  for (const change of changes) {
    if (change.kind !== 'set' || stays.has(change.id)) continue;
    const entry = layers.get(change.id);
    if (!entry || gone.has(change.id) || !equal(entry.own[change.name], change.from)) { clashes.push(`${change.id}.${change.name}`); continue; }
    entry.own = { ...entry.own, [change.name]: change.to };
    if (change.to === undefined) delete entry.own[change.name];
  }

  // Put together again. Whatever did not change stays the very same object.
  const build = (parent: string | null, before: Layer[] | undefined): Layer[] => {
    const list = (inside.get(parent) ?? []).map((id) => {
      const { layer, own } = layers.get(id)!;
      const kids = build(id, layer.layers);
      if (own === layer && kids === layer.layers) return layer;
      // A group always has a list, though it may be empty. A page or a part of one has it only when something lies in it.
      if (own.type !== 'group' && !kids.length) { if (!own.layers) return own; const { layers: _, ...rest } = own; return rest as Layer; }
      return { ...own, layers: kids };
    });
    return before && before.length === list.length && before.every((l, i) => l === list[i]) ? before : list;
  };
  next.layers = build(null, film.layers);
  return { film: next, clashes };
}

const value = (v: unknown): string => {
  if (v === undefined) return 'default';
  if (typeof v === 'object' && v !== null && Array.isArray((v as { keys?: unknown }).keys)) { const { keys } = v as { keys: Array<{ t: number; v: unknown }> }; const [first, last] = [keys[0]?.v, keys.at(-1)?.v]; const far = equal(first, last) ? keys.map((k) => k.v).reduce((a, b) => (typeof b === 'number' && Math.abs(b - Number(first)) > Math.abs(Number(a) - Number(first)) ? b : a), first) : first; return `${keys.length} ${keys.length === 1 ? 'key' : 'keys'}, ${value(first)}${equal(far, first) ? '' : ` by way of ${value(far)}`} to ${value(last)}`; }
  if (typeof v === 'object' && v !== null && 'expr' in v) return `rule ${(v as { expr: string }).expr}`;
  const text = typeof v === 'string' ? v : JSON.stringify(v);
  return text.length > 40 ? `${text.slice(0, 38)}…` : text;
};

/** A property in words. How clips come and go is told as people say it. */
function ofLayer({ name, to }: Change & { kind: 'set' }): string {
  if (name !== 'transition' && name !== 'ending') return `${name} ${value(to)}`;
  const [does, how] = [name === 'ending' ? 'goes' : 'comes', to as { type?: string; length?: number } | undefined];
  const type = how?.type ?? 'dissolve';
  return how ? `${does} with ${['ink', 'pixels'].includes(type) ? type : `a${type === 'iris' ? 'n' : ''} ${type}`}, ${how.length ?? 500} ms` : `${does} with a plain cut`;
}

/** Lists are told by what is new in them. */
function ofFilm({ name, from, to }: Change & { kind: 'film' }): string[] {
  if (name.startsWith('$')) return [`${name}: ${value(to)}`];
  if (name === 'plan' || name === 'brand') {
    const [a, b] = [from ?? {}, to ?? {}] as [Record<string, unknown>, Record<string, unknown>];
    return [`${name}: ${[...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !equal(a[k], b[k])).join(', ')}`];
  }
  if (name !== 'markers' && name !== 'media') return [`film ${name}: ${value(to)}`];
  const key = name === 'markers' ? 'name' : 'id';
  const [a, b] = [from, to].map((list) => new Map(((list ?? []) as Array<Record<string, unknown>>).map((m) => [String(m[key]), m]))) as [Map<string, Record<string, unknown>>, Map<string, Record<string, unknown>>];
  const word = name === 'markers' ? 'marker' : 'file';
  const told = (id: string, m: Record<string, unknown>): string => {
    const old = a.get(id);
    if (word === 'marker') return `marker ${id} at ${String(m.at)}`;
    if (!old) return `added the ${String(m.kind)} ${id}`;
    const words = { name: `the file ${id} is called ${value(m.name ?? id)}`, about: `about the file ${id}: ${value(m.about ?? '')}`, source: `the file ${id} comes from: ${value(m.source ?? '')}` };
    return (['name', 'about', 'source'] as const).filter((name) => !equal(old[name], m[name])).map((name) => words[name]).join(', ') || `changed the ${String(m.kind)} ${id}`;
  };
  return [...[...b].filter(([id, m]) => !equal(a.get(id), m)).map(([id, m]) => told(id, m)), ...[...a.keys()].filter((id) => !b.has(id)).map((id) => `removed the ${word} ${id}`)];
}

/** What changed, in one line each. */
export function describe(changes: Change[], most = 12): string[] {
  const lines: string[] = [];
  const come = changes.filter((c): c is Change & { kind: 'add' | 'remove' } => c.kind === 'add' || c.kind === 'remove');
  const [added, removed] = (['add', 'remove'] as const).map((kind) => new Set(come.filter((c) => c.kind === kind).map((c) => c.id))) as [Set<string>, Set<string>];
  const within = (id: string, kind: string): number => come.filter((c) => c.kind === kind && c.parent === id).reduce((n, c) => n + 1 + within(c.id, kind), 0);
  const sets = new Map<string, Array<Change & { kind: 'set' }>>();
  for (const c of changes) {
    if (c.kind === 'film') lines.push(...ofFilm(c));
    else if (c.kind === 'set') sets.set(c.id, [...(sets.get(c.id) ?? []), c]);
    else if (c.kind === 'inside') {
      const moved = c.to.filter((id) => !c.from.includes(id) && !added.has(id));
      if (moved.length) lines.push(`moved ${moved.join(', ')} into ${c.parent ?? 'the film'}`);
      const stay = c.to.filter((id) => c.from.includes(id));
      if (!equal(stay, c.from.filter((id) => c.to.includes(id)))) lines.push(`new order in ${c.parent ?? 'the film'}`);
    } else if (!(c.kind === 'add' ? added : removed).has(c.parent ?? '')) {
      const inner = within(c.id, c.kind);
      lines.push(`${c.kind === 'add' ? 'added' : 'removed'} ${c.id}${inner ? ` with ${inner} ${inner === 1 ? 'layer' : 'layers'}` : c.kind === 'add' ? ` (${c.layer.type})` : ''}`);
    }
  }
  // Many layers that move by the same time are told as one.
  const along = new Map<number, string[]>();
  for (const [id, list] of sets) { const [{ name, from, to }] = list as [Change & { kind: 'set' }]; if (list.length === 1 && name === 'at') { const by = Number((Number(to ?? 0) - Number(from ?? 0)).toFixed(3)); along.set(by, [...(along.get(by) ?? []), id]); } }
  for (const [by, ids] of along) if (ids.length > 2) { for (const id of ids) sets.delete(id); lines.push(`${ids.slice(0, 3).join(', ')}${ids.length > 3 ? ` and ${ids.length - 3} more` : ''} moved by ${by > 0 ? '+' : '−'}${Math.abs(by)} ms`); }
  for (const [id, list] of sets) lines.push(`${id}: ${list.slice(0, 5).map(ofLayer).join('; ')}${list.length > 5 ? `; and ${list.length - 5} more` : ''}`);
  return lines.length > most ? [...lines.slice(0, most), `and ${lines.length - most} more changes`] : lines;
}
