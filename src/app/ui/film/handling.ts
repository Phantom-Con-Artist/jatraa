import { formatColor, type Rgba } from '../../../film/color.ts';
import type { Edit } from '../../../film/edit.ts';
import { isAnimated, specsOf, type Film, type Layer } from '../../../film/format.ts';
import { formatPath, type Path } from '../../../film/path.ts';
import { lookUp } from '../../../film/track.ts';
import { screen } from './screen.ts';
import { draft, edit } from './store.ts';
import { effectItems, effectName, keyEdits, keysOf, neighbours, rawIn, setEdit, stateOf, type Property } from './values.ts';

/** What a property is right now, written as the film writes it. */
export function presentOf(film: Film, layer: Layer, item: Property, T: number): unknown {
  const { raw, spec, name } = item;
  if (!isAnimated(raw)) return raw === undefined ? spec.rest : spec.kind === 'number' ? lookUp(film.values, raw) : raw;
  const { scene } = screen;
  const place = scene?.places.get(layer.id);
  const address = item.address.slice(layer.id.length + 1);
  let value: unknown;
  try { value = place ? scene!.valueAt(place, address, T) : undefined; } catch { value = undefined; }
  if (value === undefined || value === null) return keysOf(raw)[0]?.v ?? spec.rest;
  if (spec.kind === 'color') return formatColor(value as Rgba);
  if (spec.kind === 'paint') return Array.isArray(value) ? formatColor(value as Rgba) : { ...(value as object), stops: (value as { stops: Array<[number, Rgba]> }).stops.map(([at, c]) => [at, formatColor(c)]) };
  if (spec.kind === 'path') return formatPath(value as Path);
  return name === 'text' && !keysOf(raw).length ? raw.value ?? value : value;
}

/** All of an effect's values as they are at a moment. */
export const paramsNow = (film: Film, layer: Layer, effect: string, T: number): Record<string, unknown> => { const own = (layer.effects ?? []).find((e) => effectName(e) === effect); return own ? Object.fromEntries(effectItems(layer, own).filter((i) => i.raw !== undefined).map((i) => [i.name, presentOf(film, layer, i, T)])) : {}; };

export interface Around { film: Film; /** What is selected; the last one is shown. */ layers: Layer[]; T: number }
/** Whether a layer has what the name of a property begins with, such as the grade of grade.exposure. */
const has = (layer: Layer, inner: string, name: string): boolean => {
  const dot = inner.indexOf('.');
  if (dot < 0) return name in specsOf(layer.type);
  const head = inner.slice(0, dot);
  return (layer.effects ?? []).some((e) => effectName(e) === head) || rawIn(layer, inner) !== undefined || (head === 'copies' && !!layer.copies);
};

/** Everything a field needs for one property: its value now, and what to do with another one. It changes on all layers that are selected. `how` makes the edits for a value that does more than change one number. */
export function handle(item: Property, { film, layers, T }: Around, how?: (value: unknown) => Edit[]) {
  const layer = layers.at(-1)!;
  const { name, label, raw } = item;
  const inner = item.address.slice(layer.id.length + 1);
  const { scene } = screen;
  const localOf = (l: Layer): number => { const place = scene?.places.get(l.id); return place ? scene!.localAt(place, T) : T; };
  const t = localOf(layer);
  const now = presentOf(film, layer, item, T);
  const state = stateOf(raw, t);
  const targets = layers.filter((l) => l === layer || has(l, inner, name));
  const make = (value: unknown): Edit[] => how ? how(value) : targets.map((l) => setEdit(`${l.id}.${inner}`, rawIn(l, inner), value, localOf(l)));
  const words = `${label} of ${targets.map((l) => l.id).join(', ')}`;
  return {
    layer, inner, t, now, state, targets, words, make, rule: isAnimated(raw) ? raw.expr ?? null : null,
    mixed: targets.some((l) => l !== layer && JSON.stringify(rawIn(l, inner)) !== JSON.stringify(raw)),
    onTry: (value: unknown) => draft(make(value)),
    onSet: (value: unknown, nudged?: boolean) => void edit(make(value), words, nudged ? `nudge ${inner} ${targets.map((l) => l.id).join()}` : undefined),
    onRule: (text: string | null) => void edit(targets.map((l) => ({ set: l.id, [inner]: text ? { expr: text } : now })), text ? `Rule for ${words}` : `No rule for ${words}`),
    /** Back to what it is where nobody has said anything. */
    reset: () => { if (raw !== undefined) void edit(how ? how(null) : targets.map((l) => ({ set: l.id, [inner]: null })), `Reset ${words}`); },
    keys: (value: unknown): Edit[] => targets.flatMap((l) => keyEdits(`${l.id}.${inner}`, rawIn(l, inner), value, localOf(l))),
    ...neighbours(raw, t),
  };
}
export type Handled = ReturnType<typeof handle>;
