import { parseColor } from './color.ts';
import { canonicalEase, CURVES, SPECIAL, type Ease } from './ease.ts';
import { compile } from './expr.ts';
import { COPIES, EFFECTS, effectsFor, effectSpecs, holds, isAnimated, isHeard, SOUND_EFFECTS, specsOf, STRUCTURE, TRANSITION, TYPES, walk, type Effect, type Film, type Key, type Layer, type LayerType, type Spec } from './format.ts';
import { parsePath } from './path.ts';
import { lookUp, parsePaint, plainOutline } from './track.ts';

/** Something in an edit that cannot be done, said so that the one who wrote it can put it right. */
export class EditError extends Error {}

/** The word someone probably meant. */
export function closest(word: string, words: Iterable<string>): string | null {
  const cost = (a: string, b: string): number => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let corner = row[0]!;
      row[0] = i;
      for (let j = 1; j <= b.length; j++) { const above = row[j]!; row[j] = Math.min(above + 1, row[j - 1]! + 1, corner + Number(a[i - 1] !== b[j - 1])); corner = above; }
    }
    return row[b.length]!;
  };
  const w = word.toLowerCase();
  let best: [string | null, number] = [null, Infinity];
  for (const other of words) {
    const o = other.toLowerCase();
    const c = o.startsWith(w) || w.startsWith(o) ? 1 : cost(w, o);
    if (c < best[1]) best = [other, c];
  }
  return best[1] <= Math.ceil(word.length / 3) ? best[0] : null;
}
const meant = (word: string, words: Iterable<string>) => { const near = closest(word, words); return near ? ` Did you mean "${near}"?` : ''; };

const COMMON_NAMES: Record<string, string> = { color: 'fill', colour: 'fill', background: 'fill', fontSize: 'size', fontFamily: 'font', fontWeight: 'weight', letterSpacing: 'tracking', lineHeight: 'leading', textAlign: 'align', borderRadius: 'radius', cornerRadius: 'radius', alpha: 'opacity', rotate: 'rotation', rotateX: 'rotationX', rotateY: 'rotationY', translateX: 'x', translateY: 'y', start: 'at', duration: 'length', startTime: 'at', d: 'path', content: 'text', visible: 'hidden', parent: 'in', children: 'layers', volume: 'gain', mask: 'matte', strokeColor: 'stroke', lineWidth: 'strokeWidth', delay: 'at' };

/** Those of them that mean exactly the same, so that they are understood. */
const SAME = ['color', 'colour', 'fontSize', 'fontFamily', 'fontWeight', 'lineHeight', 'textAlign', 'borderRadius', 'cornerRadius', 'alpha', 'rotate', 'rotateX', 'rotateY', 'translateX', 'translateY', 'd', 'content', 'strokeColor', 'lineWidth'];
/** The properties of a layer, and of the layers in it, by the names they have here. `notes` hears what was understood as what. */
export function inOurWords<T extends Record<string, unknown>>(type: unknown, properties: T, notes: string[]): T {
  if (typeof type !== 'string' || !(type in TYPES)) return properties;
  const specs = specsOf(type as LayerType);
  let changed = false;
  const own = Object.fromEntries(Object.entries(properties).map(([name, value]) => {
    if (name === 'layers' && Array.isArray(value)) { const layers = value.map((l) => (typeof l === 'object' && l !== null ? inOurWords((l as Layer).type, l as Record<string, unknown>, notes) : l)); changed ||= layers.some((l, i) => l !== value[i]); return [name, layers]; }
    const here = SAME.includes(name) && !(name in specs) ? COMMON_NAMES[name]! : name;
    // A line height in pixels is another number, so it is asked for again.
    if (here === name || !(here in specs) || here in properties || (name === 'lineHeight' && Number(value) > 4)) return [name, value];
    changed = true;
    const note = `${name} is called ${here} here, and was understood as that`;
    if (!notes.includes(note)) notes.push(note);
    return [here, value];
  }));
  return changed ? (own as T) : properties;
}

const short = (value: unknown) => { const text = JSON.stringify(value) ?? String(value); return text.length > 60 ? `${text.slice(0, 57)}…` : text; };

/** A moment or a length: milliseconds, or text such as "1.5s", "36f", a marker's name, or "drop+200". */
export function readTime(film: Film, value: unknown, what: string): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const text = value.trim();
    const plain = /^(-?[\d.]+)\s*(ms|s|f)?$/.exec(text);
    if (plain && Number.isFinite(Number(plain[1]))) return Number((Number(plain[1]) * (plain[2] === 's' ? 1000 : plain[2] === 'f' ? 1000 / film.fps : 1)).toFixed(3));
    const named = /^(.+?)\s*(?:([+-])\s*([\d.]+)\s*(ms|s|f)?)?$/.exec(text);
    const marker = film.markers?.find((m) => m.name === named?.[1]) ?? film.markers?.find((m) => m.name === text);
    if (marker) return marker.at + (named?.[3] && marker.name !== text ? (named[2] === '-' ? -1 : 1) * readTime(film, `${named[3]}${named[4] ?? 'ms'}`, what) : 0);
    const names = (film.markers ?? []).map((m) => m.name);
    throw new EditError(`${what}: "${value}" is not a time. Write milliseconds, "1.5s", "36f"${names.length ? `, or a marker (${names.slice(0, 12).join(', ')})` : ''}.${meant(text, names)}`);
  }
  throw new EditError(`${what} must be a time in milliseconds, not ${short(value)}`);
}

export function readEase(value: unknown, what: string): Ease {
  const ease = canonicalEase(value);
  if (ease !== null) return ease;
  throw new EditError(`${what}: there is no ease ${short(value)}.${typeof value === 'string' ? meant(value, [...Object.keys(CURVES), ...SPECIAL]) : ''} Use settle, travel, drive, fall, linear, hold, smooth, spring(0.6), a GSAP name such as power3.out, or a bezier [x1, y1, x2, y2] with x from 0 to 1`);
}

/** One plain value, checked against what the property can hold. */
function readPlain(spec: Spec, value: unknown, film: Film, what: string): unknown {
  if (typeof value === 'string' && /^\$[A-Za-z_]\w*$/.test(value) && spec.kind !== 'code') {
    if (spec.keyed) throw new EditError(`${what} takes a number${spec.still ? '' : ' or keys'}, not a value of the film`);
    if (!(value.slice(1) in (film.values ?? {}))) throw new EditError(`${what}: the film has no value ${value}.${meant(value.slice(1), Object.keys(film.values ?? {}))} Define it first: {"film": {"values": {"${value.slice(1)}": …}}}`);
    if (['number', 'color', 'paint'].includes(spec.kind)) { const found = lookUp(film.values, value); if (spec.kind === 'number' ? typeof found !== 'number' : !parsePaint(found)) throw new EditError(`${what} needs a ${spec.kind === 'number' ? 'number' : 'colour'}, but ${value} is ${short(found)}`); }
    if (spec.kind === 'path') { const line = lookUp(film.values, value); if (typeof line !== 'string' || parsePath(line) === null) throw new EditError(`${what} needs an SVG path, but ${value} is ${short(line)}`); }
    return value;
  }
  if (spec.unit === 'ms' && typeof value === 'string') value = readTime(film, value, what);
  switch (spec.kind) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new EditError(`${what} must be a number${spec.unit ? ` (${spec.unit})` : ''}, not ${short(value)}${typeof value === 'string' && /[a-z(]/i.test(value) ? `. For a rule write {"expr": ${short(value)}}` : ''}`);
      if ((spec.min !== undefined && value < spec.min) || (spec.max !== undefined && value > spec.max)) throw new EditError(`${what} must be ${spec.min !== undefined && spec.max !== undefined ? `from ${spec.min} to ${spec.max}` : spec.min !== undefined ? `at least ${spec.min}` : `at most ${spec.max}`}, not ${value}`);
      return value;
    }
    case 'color': if (parseColor(value) === null) throw new EditError(`${what}: ${short(value)} is not a colour. Write #rrggbb, #rrggbbaa, oklch(0.7 0.15 30) or a film value such as $accent`); return value;
    case 'paint': if (parsePaint(value, film.values) === null) throw new EditError(`${what}: ${short(value)} is neither a colour nor a gradient. A gradient is {"gradient": "linear", "angle": 90, "stops": [[0, "#fff"], [1, "#888"]]}, with 2 to 8 stops`); return value;
    case 'path':
      if (typeof value === 'string' && value.includes('{') && !spec.still) {
        for (const [, source] of value.matchAll(/\{([^{}]+)\}/g)) checkRule(source!, what, film);
        if (plainOutline(value)) return value;
      }
      if (typeof value !== 'string' || parsePath(value) === null) throw new EditError(`${what}: ${short(value)} is not an SVG path. It is text such as "M0 0 C 50 0 100 50 100 100"`); return value;
    case 'flag': if (typeof value !== 'boolean') throw new EditError(`${what} must be true or false, not ${short(value)}`); return value;
    case 'choice': if (!spec.options!.includes(value as string)) throw new EditError(`${what} must be one of ${spec.options!.filter(Boolean).join(', ')}, not ${short(value)}.${meant(String(value), spec.options!)}`); return value;
    case 'text': {
      if (typeof value !== 'string' && typeof value !== 'number') throw new EditError(`${what} must be text, not ${short(value)}`);
      if (!spec.still) for (const [, source] of String(value).matchAll(/\{([^{}]+)\}/g)) checkRule(source!, what, film);
      return String(value);
    }
    case 'media': if (typeof value !== 'string' || (value && !film.media?.some((m) => m.id === value))) throw new EditError(`${what}: the film has no media "${String(value)}".${meant(String(value), (film.media ?? []).map((m) => m.id))} ${film.media?.length ? `It has ${film.media.map((m) => m.id).join(', ')}` : 'Add the file with the media tool first'}`); return value;
    case 'code': if (typeof value !== 'string') throw new EditError(`${what} must be text`); return value;
    default: return value;
  }
}

function checkRule(source: string, what: string, film: Film) {
  let refs: string[];
  try { ({ refs } = compile(source)); } catch (error) { throw new EditError(`${what}: ${(error as Error).message}`); }
  const names = Object.keys(film.values ?? {});
  const unknown = refs.find((r) => r.startsWith('$') && !names.includes(r.slice(1)))?.slice(1);
  if (unknown) throw new EditError(`${what}: "${unknown}" is not known.${meant(unknown, [...names, 't', 'T', 'value', 'i', 'n'])} A rule can use t, T, value, i, n, a layer’s property such as title.x, and ${names.length ? `the film values ${names.join(', ')}` : 'film values, but the film has none yet'}`);
}

const looksLikeKeys = (value: unknown): value is unknown[][] => Array.isArray(value) && value.length > 0 && value.every((k) => (Array.isArray(k) && k.length >= 2 && k.length <= 3 && (typeof k[0] === 'number' || typeof k[0] === 'string')) || (typeof k === 'object' && k !== null && 't' in k && 'v' in k));

/** Keys in any accepted spelling, sorted, one for each moment. */
export function readKeys(spec: Spec, list: unknown, film: Film, what: string): Key[] {
  if (!looksLikeKeys(list)) throw new EditError(`${what}: keys are [[time, value, ease], …], for example [[0, 80], [500, 0, "settle"]], not ${short(list)}`);
  if (spec.still) throw new EditError(`${what} cannot change over time`);
  const keys = new Map<number, Key>();
  for (const raw of list as unknown[]) {
    const [t, v, ease] = Array.isArray(raw) ? raw : [(raw as Key).t, (raw as Key).v, (raw as Key).ease];
    const at = Number(readTime(film, t, `${what}, a key’s time`).toFixed(3));
    const key: Key = { t: at, v: readPlain(spec, v, film, `${what} at ${at} ms`) };
    if (spec.kind === 'path' && String(key.v).includes('{')) throw new EditError(`${what}: a path with rules in it has no keys. Its movement comes from the rules, such as {map(t, 0, 1.5, 0, 300, 'settle')}`);
    if (ease !== undefined && ease !== null) key.ease = readEase(ease, `${what} at ${at} ms`);
    if (spec.keyed && typeof key.ease === 'string' && /^(spring|elastic|bounce)/.test(key.ease)) throw new EditError(`${what} cannot swing. Use smooth, linear, hold, power2.inOut or a bezier`);
    keys.set(at, key);
  }
  return [...keys.values()].sort((a, b) => a.t - b.t);
}

/** The points of a curve, from left to right. */
function readCurve({ over, min = 0, max = 1 }: Spec, value: unknown, what: string): Array<[number, number]> {
  const [end, least, usual] = [over === 'hue' ? 360 : 1, over === 'level' ? 2 : 1, over === 'hue' ? '[[29, 1], [55, 1.3], [105, 1]], with hues from 0 to 360' : over === 'level' ? '[[0, 0], [0.25, 0.18], [0.75, 0.83], [1, 1]]' : '[[0, 0.6], [0.4, 1], [1, 1]]'];
  if (!Array.isArray(value) || value.length < least || value.length > 16 || value.some((p) => !Array.isArray(p) || p.length !== 2 || p.some((n) => typeof n !== 'number' || !Number.isFinite(n)))) throw new EditError(`${what} is a curve: ${least} to 16 points such as ${usual}, not ${short(value)}`);
  const points = (value as Array<[number, number]>).map(([x, y]): [number, number] => [x, y]).sort((a, b) => a[0] - b[0]);
  for (const [i, [x, y]] of points.entries()) {
    if (x < 0 || x > end) throw new EditError(`${what}: the first number of a point is from 0 to ${end}, not ${x}`);
    if (y < min || y > max) throw new EditError(`${what}: the second number of a point is from ${min} to ${max}, not ${y}`);
    if (i && x - points[i - 1]![0] < 1e-6) throw new EditError(`${what}: two points lie at ${x}`);
  }
  return points;
}

/** A property as it is stored, from any accepted spelling. */
export function readValue(spec: Spec, value: unknown, film: Film, what: string): unknown {
  if (spec.kind === 'object') return value;
  if (spec.kind === 'curve') return readCurve(spec, value, what);
  if (looksLikeKeys(value)) return { keys: readKeys(spec, value, film, what) };
  if (typeof value === 'object' && value !== null && !Array.isArray(value) && ('keys' in value || 'expr' in value)) {
    const { keys, expr, value: base, ...rest } = value as { keys?: unknown; expr?: unknown; value?: unknown };
    const odd = Object.keys(rest)[0];
    if (odd) throw new EditError(`${what}: a moving value has keys, expr and value, not "${odd}"`);
    if (spec.still) throw new EditError(`${what} cannot change over time`);
    if (spec.keyed && expr) throw new EditError(`${what} cannot follow a rule, as its length and its sound depend on it. Give it a number or keys`);
    if (expr !== undefined && typeof expr !== 'string') throw new EditError(`${what}: expr must be text`);
    if (expr) checkRule(expr as string, what, film);
    return { ...(keys === undefined ? {} : { keys: readKeys(spec, keys, film, what) }), ...(expr ? { expr } : {}), ...(base === undefined ? {} : { value: readPlain(spec, base, film, what) }) };
  }
  return readPlain(spec, value, film, what);
}

const DELTA = ['x', 'y', 'z', 'rotation', 'rotationX', 'rotationY', 'scale', 'scaleX', 'scaleY', 'skew', 'opacity', 'blur', 'color'];
const UNIT = ['by', 'order', 'seed', 'at', 'step', 'length', 'within', 'ease', 'from', 'to', 'add', 'range', 'only', 'clip'];

export function readUnits(list: unknown, layer: { id: string; type: string }, film: Film): unknown[] {
  if (!Array.isArray(list)) throw new EditError(`${layer.id}.units must be a list`);
  return list.map((raw, i) => {
    const what = `${layer.id}.units.${i}`;
    if (typeof raw !== 'object' || raw === null) throw new EditError(`${what} must be an object such as {"by": "glyph", "step": 30, "from": {"y": 40, "opacity": 0}}`);
    const unit = { ...(raw as Record<string, unknown>) };
    for (const name of Object.keys(unit)) if (!UNIT.includes(name)) throw new EditError(`${what} has no "${name}".${meant(name, UNIT)} It has ${UNIT.join(', ')}`);
    const allowed = layer.type === 'text' ? ['glyph', 'word', 'line', 'copy'] : layer.type === 'element' ? ['match', 'glyph', 'word', 'line', 'copy'] : layer.type === 'group' || layer.type === 'web' ? ['child', 'copy'] : ['copy'];
    const by = { letter: 'glyph', letters: 'glyph', char: 'glyph', character: 'glyph', characters: 'glyph', glyphs: 'glyph', words: 'word', lines: 'line', copies: 'copy', children: 'child', layer: 'child' }[String(unit.by)];
    if (by && allowed.includes(by)) unit.by = by;
    if (!allowed.includes(unit.by as string)) throw new EditError(`${what}.by must be ${allowed.join(', ')} on a ${layer.type} layer, not ${short(unit.by)}`);
    if (unit.order !== undefined && !['forward', 'backward', 'center', 'edges', 'random'].includes(unit.order as string)) throw new EditError(`${what}.order must be forward, backward, center, edges or random`);
    for (const name of ['at', 'step', 'length', 'within']) if (unit[name] !== undefined) unit[name] = readTime(film, unit[name], `${what}.${name}`);
    if (unit.ease !== undefined) unit.ease = readEase(unit.ease, `${what}.ease`);
    if (!unit.from && !unit.to && !unit.add) throw new EditError(`${what} needs from (parts arrive from there), to (parts leave towards it) or add (parts differ by it)`);
    for (const side of ['from', 'to', 'add']) {
      if (unit[side] === undefined) continue;
      if (typeof unit[side] !== 'object' || unit[side] === null) throw new EditError(`${what}.${side} must be an object such as {"y": 40, "opacity": 0}`);
      for (const [name, value] of Object.entries(unit[side])) {
        if (!DELTA.includes(name)) throw new EditError(`${what}.${side} has no "${name}".${meant(name, DELTA)} It has ${DELTA.join(', ')}`);
        // A rule is written the way it is elsewhere, or as the bare text it is kept as.
        if (typeof value === 'object' && value !== null && Object.keys(value).join() === 'expr' && typeof (value as { expr: unknown }).expr === 'string') { (unit[side] as Record<string, unknown>)[name] = (value as { expr: string }).expr; checkRule((value as { expr: string }).expr, `${what}.${side}.${name}`, film); continue; }
        if (name === 'color') { if (!parseColor(lookUp(film.values, value))) throw new EditError(`${what}.${side}.color: ${short(value)} is not a colour`); }
        else if (typeof value === 'string') checkRule(value, `${what}.${side}.${name}`, film);
        else if (typeof value !== 'number' || !Number.isFinite(value)) throw new EditError(`${what}.${side}.${name} must be a number or an expression, not ${short(value)}`);
      }
    }
    if (unit.range !== undefined) {
      const range = unit.range as Record<string, unknown>;
      unit.range = Object.fromEntries(Object.entries(range).map(([name, value]) => { if (!['start', 'end', 'feather'].includes(name)) throw new EditError(`${what}.range has start, end and feather, not "${name}"`); return [name, readValue({ kind: 'number', rest: 0, about: '' }, value, film, `${what}.range.${name}`)]; }));
    }
    return unit;
  });
}

/** The effects of sounds are not those of pictures. */
type Bearer = Pick<Layer, 'id' | 'type'> & Partial<Pick<Layer, 'track' | 'layers'>>;
/** Says why a layer cannot have an effect, if it cannot. */
export function checkEffect(layer: Bearer, type: string, what: string): void {
  const list = effectsFor(layer as Layer);
  if (type in list) return;
  const names = Object.keys(list);
  if (type in SOUND_EFFECTS) throw new EditError(`${what}: "${type}" is an effect for sounds, and ${layer.id} is no sound and no sound track. For pictures there are ${names.join(', ')}`);
  if (type in EFFECTS) throw new EditError(`${what}: "${type}" is an effect for pictures, and ${layer.id} is heard, not seen. For sounds there are ${names.join(', ')}`);
  throw new EditError(`${what}: there is no effect ${short(type)}.${meant(type, names)} There are ${names.join(', ')}`);
}

export function readEffect(raw: unknown, film: Film, what: string, layer: Bearer): Record<string, unknown> {
  if (typeof raw === 'string') raw = { type: raw };
  if (typeof raw !== 'object' || raw === null) throw new EditError(`${what} must be an object such as ${isHeard(layer as Layer) ? '{"type": "eq", "cutLow": 80}' : '{"type": "glow", "radius": 40}'}`);
  const { type, id, off, ...params } = raw as Record<string, unknown>;
  checkEffect(layer, String(type), what);
  return { type, ...(id === undefined ? {} : { id }), ...(off ? { off: true } : {}), ...readParams(effectSpecs(type as string), params, film, what, String(type)) };
}

/** An effect by its own name, as in {"glow": {"radius": 60}}: does this name mean one on this type of layer? */
export const isEffectName = (type: LayerType, name: string) => (name in EFFECTS || name in SOUND_EFFECTS) && !(name in specsOf(type)) && !STRUCTURE.includes(name);
/** What stands next to that name, put on top of what the effect was. */
export function readNamedEffect(name: string, value: unknown, now: Effect | undefined, film: Film, what: string, layer: Bearer): Effect {
  if (value !== true && (typeof value !== 'object' || value === null || Array.isArray(value))) throw new EditError(`${what}: ${name} is an effect here and takes an object, such as ${JSON.stringify({ [name]: Object.fromEntries(Object.entries((EFFECTS[name] ?? SOUND_EFFECTS[name])!.params).slice(0, 2).map(([key, spec]) => [key, spec.rest])) })}`);
  return readEffect({ ...now, ...(value === true ? {} : value), type: name }, film, what, layer) as Effect;
}

export function readParams(specs: Record<string, Spec>, params: Record<string, unknown>, film: Film, what: string, owner: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(params)) {
    const spec = specs[name];
    if (!spec) throw new EditError(`${what}: ${owner} has no "${name}".${meant(name, Object.keys(specs))} It has ${Object.keys(specs).slice(0, 40).join(', ')}`);
    if (value !== null && value !== undefined) out[name] = readValue(spec, value, film, `${what}.${name}`);
  }
  return out;
}

/** How a clip comes or goes: true, a word such as "wipe", or an object with more. */
export function readTransition(value: unknown, layer: { id: string; type: string }, film: Film, what: string): Record<string, unknown> {
  if (value === true) value = {};
  if (typeof value === 'string') value = { type: value };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new EditError(`${what} must be an object such as {"type": "dissolve", "length": 500}`);
  const { ease, ...params } = value as Record<string, unknown>;
  const heard = layer.type === 'sound';
  if (heard && params.type !== undefined && params.type !== null) throw new EditError(`${what}: ${layer.id} is a sound, and sounds always fade from one to the other. Give only its length and align`);
  const out = readParams(heard ? { length: TRANSITION.length!, align: TRANSITION.align! } : TRANSITION, params, film, what, 'a transition');
  if (ease !== undefined && ease !== null) out.ease = readEase(ease, `${what}.ease`);
  return out;
}

function readCels(value: unknown, what: string, film: Film): unknown {
  if (!Array.isArray(value)) throw new EditError(`${what} must be a list such as [{"at": 0, "svg": "<svg …>"}, {"at": 200, "use": 0}]`);
  const cels = value.map((raw, i) => {
    const cel = raw as Record<string, unknown>;
    const at = readTime(film, cel?.at, `${what}.${i}.at`);
    if (typeof cel.svg === 'string' && /<svg\b/i.test(cel.svg)) return { at, svg: cel.svg };
    if (typeof cel.use === 'number' && cel.use >= 0 && cel.use < value.length && typeof (value[cel.use] as Record<string, unknown>)?.svg === 'string') return { at, use: cel.use };
    throw new EditError(`${what}.${i} needs svg with a whole <svg> picture, or use with the number of a drawing in this list that has one. They are counted from 0, so here ${value.length > 1 ? `from 0 to ${value.length - 1}` : 'there is only 0'}; it is not a time${cel.use === undefined ? '' : `. ${JSON.stringify(cel.use)} ${typeof cel.use === 'number' && value[cel.use] ? 'has no svg of its own' : 'is not among them'}`}`);
  });
  // Numbers of drawings go along when the list is put in order of time.
  const sorted = [...cels].sort((a, b) => a.at - b.at);
  return sorted.map((cel) => ('use' in cel ? { ...cel, use: sorted.indexOf(cels[cel.use!]!) } : cel));
}

/** Where a page comes from: a file of the film, or a website. */
function readPlace(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new EditError(`${what} must be a file such as code/card.tsx, or an address such as https://example.com, not ${short(value)}`);
  const text = value.trim();
  if (/^https?:\/\//i.test(text)) { try { return new URL(text).href; } catch { throw new EditError(`${what}: ${short(text)} is not an address`); } }
  if (/^[a-z][\w+.-]*:/i.test(text)) throw new EditError(`${what}: a page comes from a file in the film’s folder or from an address that starts with https://, not from ${short(text)}`);
  const file = text.replace(/^\.\//, '').replace(/\\/g, '/');
  if (file.startsWith('/') || file.split('/').includes('..')) throw new EditError(`${what}: "${text}" is outside the film’s folder. Put the file into its code/ folder and write code/…`);
  return /^[^/]+\.(tsx?|jsx?|mjs|html?)(#.*)?$/i.test(file) ? `code/${file}` : file;
}

const ID = /^[A-Za-z][\w-]*$/;
export function checkId(id: unknown, taken: { has(id: string): boolean }): string {
  if (typeof id !== 'string' || !ID.test(id)) throw new EditError(`${short(id)} cannot be a layer’s id. Start with a letter, then letters, digits, _ or -`);
  if (['self', 'parent', 'film'].includes(id)) throw new EditError(`"${id}" has a meaning of its own; choose another id`);
  if (taken.has(id)) throw new EditError(`There is already a layer "${id}". Give the new one another id, or change the old one with set`);
  return id;
}

/** Reads one named property of a layer, wherever it lives. */
export function readProperty(layer: Bearer, name: string, value: unknown, film: Film): unknown {
  const what = `${layer.id}.${name}`;
  if (name === 'at') return readTime(film, value, what);
  if (name === 'length') { const n = readTime(film, value, what); if (n <= 0) throw new EditError(`${what} must be more than 0`); return n; }
  if (name === 'units') return readUnits(value, layer, film);
  if (name === 'effects') { if (!Array.isArray(value)) throw new EditError(`${what} must be a list`); return value.map((e, i) => readEffect(e, film, `${what}.${i}`, layer)); }
  if (name === 'copies') { if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new EditError(`${what} must be an object such as {"count": 5, "x": 120}`); return readParams(COPIES, value as Record<string, unknown>, film, what, 'copies'); }
  if (name === 'cels') return readCels(value, what, film);
  if ((name === 'transition' || name === 'ending') && name in specsOf(layer.type)) return readTransition(value, layer, film, what);
  const specs = specsOf(layer.type);
  const spec = specs[name];
  if (!spec) {
    const near = COMMON_NAMES[name] && (COMMON_NAMES[name] in specs || STRUCTURE.includes(COMMON_NAMES[name])) ? ` Here it is called "${COMMON_NAMES[name]}".` : meant(name, [...Object.keys(specs), ...STRUCTURE]);
    throw new EditError(`${/^[aeiou]/.test(layer.type) ? 'An' : 'A'} ${layer.type} layer has no "${name}".${near} It has at, length, effects, ${Object.keys(specs).join(', ')}`);
  }
  if (name === 'values') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new EditError(`${what} must be an object of ${layer.type === 'web' ? 'named values, such as {"title": "Hello", "progress": {"keys": [[0, 0], [800, 1]]}}' : 'numbers and colours'}`);
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, readTold(layer, v, film, `${what}.${key}`)]));
  }
  if (name === 'style' && layer.type === 'element') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new EditError(`${what} must be an object of CSS, such as {"borderRadius": 24, "--accent": "$accent", "width": {"keys": [[0, 240], [400, 64]]}}`);
    return Object.fromEntries(Object.entries(value).map(([key, v]) => {
      if (!/^(--[\w-]+|-?[a-zA-Z][\w-]*)$/.test(key)) throw new EditError(`${what}: ${short(key)} is not the name of a CSS property`);
      if (/^(animation|transition)/.test(key)) throw new EditError(`${what}.${key}: the film moves its values itself. Give them keys, or change the page's own css`);
      return [key, readTold({ type: 'shader' }, v, film, `${what}.${key}`)];
    }));
  }
  if (name === 'select') { if (typeof value !== 'string' || !value.trim()) throw new EditError(`${what} must say which part of the page: ".card", "text=Get started" or "role=button[name=Save]"`); return value.trim(); }
  if (layer.type === 'web' && name === 'src') return readPlace(value, what);
  if (name === 'matte' && value === layer.id) throw new EditError(`${what}: a layer cannot be its own matte`);
  return readValue(spec, value, film, what);
}

/** One of the values that a shader or a page is told. A page can take lists, such as the points of a chart: there a movement is {"keys": …}, or a list of keys with an ease. */
export function readTold(layer: Pick<Layer, 'type'>, value: unknown, film: Film, what: string): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const moves = Array.isArray(value) ? looksLikeKeys(value) && (layer.type !== 'web' || (value as unknown[]).some((k) => (Array.isArray(k) ? k.length === 3 && canonicalEase(k[2]) !== null : (k as Key).ease !== undefined))) : 'keys' in value ? looksLikeKeys(value.keys) : typeof (value as { expr?: unknown }).expr === 'string';
  return moves ? readValue({ kind: 'object', rest: 0, about: '' }, looseKeys(value, film, what), film, what) : value;
}

/** Keys for values whose kind only shows from what they hold. */
export function looseKeys(value: unknown, film: Film, what: string): unknown {
  const list = looksLikeKeys(value) ? value : (value as { keys?: unknown }).keys;
  if (list === undefined) { const { expr } = value as { expr?: string }; if (expr) checkRule(expr, what, film); return value; }
  const sample = (list as unknown[][])[0]!;
  const first = Array.isArray(sample) ? sample[1] : (sample as unknown as Key).v;
  const kind = typeof first === 'number' ? 'number' : parseColor(first) ? 'color' : 'text';
  return { ...(looksLikeKeys(value) ? {} : (value as object)), keys: readKeys({ kind, rest: 0, about: '' }, list, film, what) };
}

/** Something in a film that cannot be used, and why. */
export interface Fault { where: string; why: string }
/** Does something. With a list for faults, it notes down why something could not be done and goes on. */
export function attempt<T>(where: string, faults: Fault[] | undefined, work: () => T): T | undefined {
  try { return work(); } catch (error) {
    if (!faults || !(error instanceof EditError)) throw error;
    faults.push({ where, why: error.message });
    return undefined;
  }
}

/** What in a film cannot be used, such as a colour by a name that is gone. */
export function faultsIn(film: Film): Fault[] {
  const faults: Fault[] = [];
  attempt('the background', faults, () => readValue({ kind: 'color', rest: '#000000', about: '' }, film.background, film, 'film.background'));
  for (const [name, value] of Object.entries(film.values ?? {})) if (isAnimated(value)) attempt(`$${name}`, faults, () => looseKeys(value, film, `$${name}`));
  for (const { layer } of walk(film.layers)) for (const [name, value] of Object.entries(layer)) if (!['id', 'type', 'layers'].includes(name)) attempt(`${layer.id}.${name}`, faults, () => readProperty(layer, name, value, film));
  return [...faults, ...misplaced(film)];
}

/** What only works in a page and lies somewhere else. */
function misplaced(film: Film): Fault[] {
  const faults: Fault[] = [];
  const pages = new Map<string, string | null>();
  const visit = (layers: Layer[], page: Layer | null, inside: Layer | null) => {
    for (const layer of layers) {
      const { id } = layer;
      pages.set(id, page && !inside && layer.type === 'element' ? page.id : null);
      if (layer.type === 'element') {
        if (!page || inside) faults.push({ where: id, why: `${id} is a part of a page, so it has to lie in a web layer${inside ? `, beside ${inside.id} and not in it: elements follow those that they lie in by themselves` : `. Add it with "in" and the id of one`}` });
        if (!layer.select) faults.push({ where: `${id}.select`, why: `${id} needs select, which says what part of the page it is: ".card" or "text=Get started"` });
        const depth = ['z', 'rotationX', 'rotationY', 'matte'].filter((name) => layer[name]);
        if (layer.lift === false && (depth.length || layer.effects?.length)) faults.push({ where: `${id}.lift`, why: `${id} stays in the page with lift: false, so it cannot have ${[...depth, ...(layer.effects?.length ? ['effects'] : [])].join(', ')}` });
      }
      if ((layer.type === 'act' || layer.type === 'pointer') && (!page || inside || !page.layers?.includes(layer))) faults.push({ where: id, why: `${id} belongs to a page, so it has to lie directly in a web layer. Its times count in the page` });
      if (layer.type === 'pointer' && page?.layers?.some((other) => other !== layer && other.type === 'pointer' && page.layers!.indexOf(other) < page.layers!.indexOf(layer))) faults.push({ where: id, why: `${page.id} has a pointer already, and all its acts are done by that` });
      if (layer.type === 'act') {
        const what = String(layer.do ?? 'click');
        for (const [name, those, say] of [['on', ['drag', 'choose'], 'on, which says where'], ['text', ['type'], 'text, which says what is typed'], ['key', ['press'], 'key, such as "Enter" or "Meta+K"'], ['to', ['scroll', 'drag', 'choose'], what === 'choose' ? 'to, the entry of the list' : 'to, which says where it goes: an element, or "+400"']] as const) if ((those as readonly string[]).includes(what) && (layer[name] === undefined || layer[name] === '')) faults.push({ where: `${id}.${name}`, why: `${id}: ${what} needs ${say}` });
      }
      if (layer.layers) visit(layer.layers, layer.type === 'web' ? layer : page, layer.type === 'web' ? null : layer.type === 'element' ? layer : inside);
    }
  };
  visit(film.layers, null, null);
  const mattes = (layers: Layer[], page: string | null) => {
    for (const layer of layers) {
      const of = typeof layer.matte === 'string' ? pages.get(layer.matte) : null;
      if (of && of !== page) faults.push({ where: `${layer.id}.matte`, why: `${layer.matte} is a part of the page ${of}, so it can only cut layers that lie in ${of} too` });
      if (layer.layers) mattes(layer.layers, layer.type === 'web' ? layer.id : page);
    }
  };
  mattes(film.layers, null);
  return faults;
}

const added = (find: (film: Film) => Fault[]) => (before: Film, after: Film): Fault[] => {
  const faults = find(after);
  if (!faults.length) return faults;
  const known = new Set(find(before).map((f) => f.where));
  return faults.filter((f) => !known.has(f.where));
};
/** What a change would leave behind that cannot be used any more. */
export const brokenBy = added(faultsIn);
/** The same for parts of pages that would lie outside of one. */
export const strayBy = added(misplaced);

/** Checks a whole layer with everything inside it and writes it the way films store it. With a list for faults, what cannot be used is left out. */
export function readLayer(raw: unknown, film: Film, taken: Set<string>, faults?: Fault[]): Layer {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new EditError(`A layer is an object such as {"id": "title", "type": "text", "text": "Hello"}, not ${short(raw)}`);
  const { id: given, type, layers, ...properties } = raw as Record<string, unknown>;
  if (typeof type !== 'string' || !(type in TYPES)) throw new EditError(`${short(given ?? 'A layer')}: there is no layer type ${short(type)}.${meant(String(type), Object.keys(TYPES))} There are ${Object.keys(TYPES).join(', ')}`);
  const id = checkId(given ?? nameFor(type, properties, taken), taken);
  taken.add(id);
  const layer: Layer = { id, type: type as LayerType };
  const isEffect = (name: string) => name === 'effects' || isEffectName(layer.type, name);
  for (const [name, value] of Object.entries(properties)) if (value !== null && value !== undefined && !isEffect(name)) attempt(`${id}.${name}`, faults, () => { layer[name] = readProperty(layer, name, value, film); });
  if (type === 'shape' && layer.path !== undefined) layer.shape ??= 'path'; // whoever gives a path wants to see it
  if (layers !== undefined) {
    if (!holds(layer)) throw new EditError(`${id}: only a group, a web page or an element of one can hold layers`);
    if (!Array.isArray(layers)) throw new EditError(`${id}.layers must be a list`);
    layer.layers = layers.flatMap((child) => attempt(String((child as Layer | null)?.id ?? `a layer in ${id}`), faults, () => readLayer(child, film, taken, faults)) ?? []);
  } else if (type === 'group') layer.layers = [];
  // Which effects it can have depends on whether it is seen or heard, and that on what is in it.
  const named: Effect[] = [];
  for (const [name, value] of Object.entries(properties)) if (value !== null && value !== undefined && isEffect(name)) attempt(`${id}.${name}`, faults, () => { if (name === 'effects') layer.effects = readProperty(layer, name, value, film) as Effect[]; else named.push(readNamedEffect(name, value, undefined, film, `${id}.${name}`, layer)); });
  if (named.length) layer.effects = [...(layer.effects ?? []), ...named];
  return layer;
}

/** A readable id for a layer that came without one. */
export function nameFor(type: string, properties: Record<string, unknown>, taken: { has(id: string): boolean }): string {
  const what = type === 'act' ? `${properties.do ?? 'click'} ${properties.on ?? properties.key ?? properties.to ?? ''}` : type === 'element' ? properties.select : properties.text;
  const words = typeof what === 'string' ? what.toLowerCase().replace(/\b(text|role|name)=/g, ' ').replace(/[^a-z0-9]+/g, '_').replace(/^[_\d]+|_+$/g, '').slice(0, 20).replace(/_+$/, '') : '';
  const base = words || (type === 'shape' && typeof properties.shape === 'string' ? properties.shape : type);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}${n}`;
  return id;
}
