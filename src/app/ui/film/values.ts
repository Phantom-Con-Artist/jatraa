import type { Edit } from '../../../film/edit.ts';
import { COPIES, EFFECTS, effectSpecs, isAnimated, PART, SOUND_EFFECTS, specsOf, walk, type Effect, type Film, type Key, type Layer, type Spec } from '../../../film/format.ts';

/** One value of a layer as the inspector shows it. */
export interface Property { address: string; name: string; label: string; spec: Spec; raw: unknown }
/** still: the same all the time. moves: has keys, but none here. here: has a key at this moment. rule: follows an expression. */
export type State = 'still' | 'moves' | 'here' | 'rule';
/** Keys this close to the playhead count as being under it. */
const NEAR = 0.6;

const WORDS: Record<string, string> = { html: 'HTML', css: 'CSS', code: 'React code', do: 'what', on: 'where', go: 'way there', select: 'which part', between: 'slow motion', mix: 'how much', mask: 'shape', maskX: 'x', maskY: 'y', maskWidth: 'width', maskHeight: 'height', maskScale: 'size', maskRotation: 'rotation', maskPath: 'outline', maskSoftness: 'soft edge', maskInvert: 'outside', pick: 'colour', pickHue: 'hue ±', pickSat: 'strength ±', pickLight: 'light ±', pickSoftness: 'soft', pickBlur: 'blur', pickInvert: 'all others', by: 'begins by', back: 'there and back', near: 'tolerance', into: 'drawn with', own: 'own colours', ink: 'dark on light', scaleX: 'scale x', scaleY: 'scale y', rotationX: 'tip', rotationY: 'turn', anchorX: 'anchor x', anchorY: 'anchor y', strokeWidth: 'line width', stroke: 'line', trimStart: 'from', trimEnd: 'to', trimOffset: 'offset', dashOffset: 'dash offset', motionBlur: 'motion blur', matteBy: 'matte by', fadeIn: 'fade in', fadeOut: 'fade out', tracking: 'spacing', leading: 'line height', orient: 'points along', along: 'path to follow', progress: 'along the path', svg: 'drawing', src: 'file' };
/** shadowsHue becomes shadows hue. */
export const wordsFor = (name: string): string => WORDS[name] ?? name.replace(/([A-Z])/g, (c) => ` ${c.toLowerCase()}`);

/** What each thing that is done in a page needs. */
const DEEDS: Record<string, string[]> = { click: ['on', 'x', 'y', 'count', 'go'], hover: ['on', 'x', 'y', 'go'], type: ['on', 'text', 'go'], press: ['key', 'on', 'count'], scroll: ['to', 'on', 'ease'], drag: ['on', 'to', 'x', 'y', 'go', 'ease'], choose: ['on', 'to', 'go'] };
const fits = (layer: Layer, name: string): boolean => layer.type !== 'act' || name === 'do' || DEEDS[String(layer.do ?? 'click')]!.includes(name);
const labelOf = (layer: Layer, name: string): string => (name !== 'src' || layer.type !== 'web' ? wordsFor(name) : 'address');

export const GROUPS: Array<[id: string, title: string]> = [['act', 'Action'], ['text', 'Text'], ['shape', 'Shape'], ['camera', 'Camera'], ['sound', 'Sound'], ['place', 'Place'], ['look', 'Look'], ['draw', 'Drawing'], ['time', 'Time']];

/** The properties of a layer in the groups of the inspector. */
export function groupsOf(layer: Layer): Array<{ id: string; title: string; items: Property[] }> {
  const specs = specsOf(layer.type);
  return GROUPS.map(([id, title]) => ({ id, title, items: Object.entries(specs).filter(([name, spec]) => spec.group === id && fits(layer, name)).map(([name, spec]) => ({ address: `${layer.id}.${name}`, name, label: labelOf(layer, name), spec, raw: layer[name] })) })).filter((g) => g.items.length);
}
export const effectName = (effect: Effect): string => effect.id ?? effect.type;
const itemsOf = (layer: Layer, effect: Effect, specs: Record<string, Spec>): Property[] => Object.entries(specs).map(([name, spec]) => ({ address: `${layer.id}.${effectName(effect)}.${name}`, name, label: wordsFor(name), spec, raw: effect[name] }));
/** What an effect of this kind has. One on a sound also has how much of it counts, which for pictures is among what every effect has. */
export const effectItems = (layer: Layer, effect: Effect): Property[] => itemsOf(layer, effect, effect.type in SOUND_EFFECTS ? effectSpecs(effect.type) : EFFECTS[effect.type]?.params ?? {});
/** What every effect has: on which part of the picture it works, and how much. */
export const partItems = (layer: Layer, effect: Effect): Property[] => itemsOf(layer, effect, PART);
export const copyItems = (layer: Layer): Property[] => Object.entries(COPIES).map(([name, spec]) => ({ address: `${layer.id}.copies.${name}`, name, label: wordsFor(name), spec, raw: (layer.copies as Record<string, unknown> | undefined)?.[name] }));

export const keysOf = (raw: unknown): Key[] => (isAnimated(raw) ? (raw.keys as Key[] | undefined) ?? [] : []);
export const keyAt = (raw: unknown, t: number): Key | null => keysOf(raw).find((k) => Math.abs(k.t - t) <= NEAR) ?? null;
export function stateOf(raw: unknown, t: number): State {
  if (!isAnimated(raw)) return 'still';
  if (!keysOf(raw).length) return raw.expr ? 'rule' : 'still';
  return keyAt(raw, t) ? 'here' : 'moves';
}

const tidy = (t: number) => Number(t.toFixed(3));
const split = (address: string): [layer: string, name: string] => { const dot = address.indexOf('.'); return [address.slice(0, dot), address.slice(dot + 1)]; };

/** Gives a property a value at the layer's own time t: what has keys gets one there, everything else changes for good. */
export function setEdit(address: string, raw: unknown, value: unknown, t: number): Edit {
  if (keysOf(raw).length) return { key: address, at: keyAt(raw, t)?.t ?? tidy(t), v: value };
  const [id, name] = split(address);
  // A plain number under a rule that builds on it stays under that rule.
  if (isAnimated(raw) && raw.expr) return { set: id, [name]: { expr: raw.expr, value } };
  return { set: id, [name]: value };
}

/** The key button: makes a key of the present value, or takes the one here away. */
export function keyEdits(address: string, raw: unknown, now: unknown, t: number): Edit[] {
  const here = keyAt(raw, t);
  if (here) return [{ unkey: address, at: here.t }];
  return [{ key: address, at: tidy(t), v: now }];
}

/** The key before and after a moment. */
export function neighbours(raw: unknown, t: number): { before: Key | null; after: Key | null } {
  const keys = keysOf(raw);
  return { before: keys.findLast((k) => k.t < t - NEAR) ?? null, after: keys.find((k) => k.t > t + NEAR) ?? null };
}

/** A key as the window remembers it: layer.property@time. */
export const keyName = (address: string, t: number): string => `${address}@${t}`;
const splitKey = (key: string): [address: string, t: number] => { const at = key.lastIndexOf('@'); return [key.slice(0, at), Number(key.slice(at + 1))]; };
export function rawOf(film: Film, address: string): unknown {
  const [id, name] = split(address);
  for (const { layer } of walk(film.layers)) if (layer.id === id) return rawIn(layer, name);
  return undefined;
}
/** A property of a layer by its name within it, such as x, glow.radius or copies.count. */
export function rawIn(layer: Layer, name: string): unknown {
  const [head, ...rest] = name.split('.');
  if (!rest.length) return layer[name];
  if (head === 'copies' || head === 'values') return (layer[head] as Record<string, unknown> | undefined)?.[rest.join('.')];
  if (head === 'units') return (layer.units?.[Number(rest[0])]?.range as Record<string, unknown> | undefined)?.[rest[2]!];
  return (layer.effects ?? []).find((e) => effectName(e) === head)?.[rest.join('.')];
}

/** Changes keys all at once: each gets a new time or value, or goes when `change` gives null. What they land on makes room. */
export function changeKeys(film: Film, keys: readonly string[], change: (key: Key) => Key | null): { edits: Edit[]; keys: string[] } {
  const chosen = new Map<string, number[]>();
  for (const key of keys) { const [address, t] = splitKey(key); chosen.set(address, [...(chosen.get(address) ?? []), t]); }
  const edits: Edit[] = [];
  const after: string[] = [];
  for (const [address, times] of chosen) {
    const raw = rawOf(film, address);
    const old = keysOf(raw);
    const [own, others] = [old.filter((k) => times.some((t) => Math.abs(t - k.t) < 0.01)), old.filter((k) => !times.some((t) => Math.abs(t - k.t) < 0.01))];
    if (!own.length) continue;
    const changed = own.map(change).filter((k) => k !== null).map((k) => ({ ...k, t: tidy(k.t) }));
    const [id, name] = split(address);
    const all = [...others.filter((k) => !changed.some((c) => Math.abs(c.t - k.t) <= NEAR)), ...changed].sort((a, b) => a.t - b.t);
    after.push(...changed.map((k) => keyName(address, k.t)));
    const { expr } = raw as { expr?: string };
    // Without keys it stays as it was at the last one.
    edits.push({ set: id, [name]: all.length ? { keys: all, ...(expr ? { expr } : {}) } : expr ? { expr, value: own.at(-1)!.v } : own.at(-1)!.v });
  }
  return { edits, keys: after };
}

/** How many figures a number needs, from the size of its steps. */
export function digitsOf({ step, unit }: Spec): number { return step === undefined ? (unit === 'px' || unit === '°' || unit === 'ms' ? 1 : 2) : Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)); }
export const show = (value: number, digits: number): string => String(Number(value.toFixed(digits)));

/** Reads what someone types: 12, 12.5, 1/3, 100+20, 40*2. Null when it is no number. */
export function readNumber(text: string): number | null {
  const plain = text.trim().replace(/,/g, '.').replace(/(px|°|×|ms|em|dB|Hz|%)$/i, '').trim();
  if (!/^[-+*/().\d\s]+$/.test(plain) || !/\d/.test(plain)) return null;
  let at = 0;
  const peek = () => { while (plain[at] === ' ') at++; return plain[at]; };
  const atom = (): number => {
    const c = peek();
    if (c === '-') { at++; return -atom(); }
    if (c === '+') { at++; return atom(); }
    if (c === '(') { at++; const v = sum(); if (peek() !== ')') return NaN; at++; return v; }
    const [number] = /^[\d.]+/.exec(plain.slice(at)) ?? [''];
    at += number.length;
    return number ? Number(number) : NaN;
  };
  const product = (): number => { let v = atom(); for (;;) { const c = peek(); if (c !== '*' && c !== '/') return v; at++; const w = atom(); v = c === '*' ? v * w : v / w; } };
  const sum = (): number => { let v = product(); for (;;) { const c = peek(); if (c !== '+' && c !== '-') return v; at++; const w = product(); v = c === '+' ? v + w : v - w; } };
  const value = sum();
  return peek() === undefined && Number.isFinite(value) ? value : null;
}
