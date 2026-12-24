import { parseColor, type Rgba } from './color.ts';
import { canonicalEase, easeAt, isSpring, type Ease } from './ease.ts';
import { compile, rand, wiggle, type Env, type Expression } from './expr.ts';
import { COMMON, COPIES, EFFECTS, effectSpecs, HAIR, isAnimated, isTrack, skipOf, SOUND_EFFECTS, specsOf, TRANSITION, type Delta, type Effect, type Film, type Kind, type Layer, type Spec, type Unit } from './format.ts';
import { IDENTITY, invert, multiply, place as placed, project, type Mat4 } from './matrix.ts';
import { contentEnd, filledTo, shownAt, whenAt } from './pace.ts';
import { pathBounds, pointAt, type Path } from './path.ts';
import { keyedValue, lookUp, readProperty, readTrack, type Track } from './track.ts';
import { jointAt, jointsOf, shareAt, type Joint } from './transitions.ts';

export type Props = Record<string, any>;
export interface Box { left: number; top: number; right: number; bottom: number }
/** A glyph, word or line of a text, in the layer's own pixels. */
export interface TextPart { box: Box; word: number; line: number }
export interface Geometry {
  /** In the layer's own pixels, whose 0,0 is the centre, or a path's own 0,0. */
  box: Box;
  /** The layer turns around its own 0,0 instead of a share of its box. */
  ownPivot?: boolean;
  glyphs?: TextPart[]; words?: TextPart[]; lines?: TextPart[];
}
/** Sizes that depend on fonts and pictures, which only a browser knows. */
export type Measure = (layer: Layer, props: Props, film: Film) => Geometry;
export interface Sounds { level(id: string, band: string, seconds: number): number; beat(id: string, fall: number, seconds: number): number }

export interface PartState { x: number; y: number; z: number; rotation: number; rotationX: number; rotationY: number; scaleX: number; scaleY: number; skew: number; opacity: number; blur: number; color: Rgba | null; tint: number }
export interface DrawnPart { kind: 'glyph' | 'word' | 'line'; index: number; matrix: Mat4 | null; opacity: number; blur: number; color: Rgba | null; tint: number; clip: Box | null }
export interface DrawnEffect { type: string; id: string; params: Props }

/** One layer, or one copy of it, at one moment. */
export interface Drawn {
  id: string; layer: Layer; place: Place;
  props: Props;
  /** The layer's own time, and the time of its content, in milliseconds. */
  t: number; inner: number;
  copy: number;
  geometry: Geometry;
  /** From the layer's pixels to those of the picture it is drawn into, whose 0,0 is the centre. */
  matrix: Mat4;
  /** The same for the sheet it is placed on: its parent's pixels, or the film's. */
  sheet: Mat4;
  opacity: number;
  blur: number;
  color: Rgba | null; tint: number;
  effects: DrawnEffect[];
  parts?: DrawnPart[];
  children?: Drawn[];
  /** A group with a camera of its own becomes a flat picture of this size. */
  picture?: { width: number; height: number };
  /** Of a track while one clip becomes the next. */
  passing?: Passing;
  /** Of a clip in it: 0 the one that goes, 1 the one that comes. */
  side?: 0 | 1;
}
export interface Passing {
  /** Its kind, and all that says more about it. */
  how: Props;
  /** How far one has become the other, from 0 to 1, and by how much that changes while the shutter is open. */
  share: number; rush: number;
  /** Which sides there are. The other one is nothing. */
  sides: 'both' | 'goes' | 'comes';
  /** The size of the frame it happens in. */
  frame: [width: number, height: number];
}
/** The moment being drawn, and the frame it belongs to: motion blur looks at several moments of one frame. */
export interface Moment { T: number; F: number }

interface Reader { still: Props; moving: Array<[string, Track]> }
interface EffectPlan extends Reader { type: string; id: string }
interface UnitPlan { unit: Unit; ease: Ease; from: Rule[] | null; to: Rule[] | null; add: Rule[] | null; range: Reader | null; only: Set<number> | null }
type Rule = [name: string, value: number | Rgba | Expression];
interface Plan extends Reader { clock: Track | number | null; effects: EffectPlan[]; units: UnitPlan[]; copies: Reader | null; values: Reader | null; transition: Props | null; ending: Props | null }
export interface Place { id: string; layer: Layer; parent: Place | null; children: Place[]; start: number; plan: Plan; /** Of a track: where one clip becomes the next. */ joints?: Joint[] }

const PIN: Record<string, [number, number]> = { center: [0, 0], top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0], 'top-left': [-1, -1], 'top-right': [1, -1], 'bottom-left': [-1, 1], 'bottom-right': [1, 1] };
const RANGE: Record<string, Spec> = { start: { kind: 'number', rest: 0, about: '' }, end: { kind: 'number', rest: 1, about: '' }, feather: { kind: 'number', rest: 0, about: '' } };
const EDGES = ['w', 'h', 'left', 'right', 'top', 'bottom'];
export const SILENT: Sounds = { level: () => 0, beat: () => 0 };

export const boxOf = (width: number, height: number): Box => ({ left: -width / 2, top: -height / 2, right: width / 2, bottom: height / 2 });
export const join = (a: Box | null, b: Box | null): Box | null => (!a ? b : !b ? a : { left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) });
/** The frame area a flat rectangle covers. Anything that reaches behind the camera counts as covering everything. */
export function cover(m: Mat4, b: Box, all: Box): Box {
  let sum: Box | null = null;
  for (const [x, y] of [[b.left, b.top], [b.right, b.top], [b.right, b.bottom], [b.left, b.bottom]] as const) {
    const [px, py, w] = project(m, x, y);
    if (w < 1e-3) return all;
    sum = join(sum, { left: px, top: py, right: px, bottom: py });
  }
  return sum!;
}


/** Sizes without a browser. Text is only estimated. */
export const roughly: Measure = (layer, props, film) => {
  switch (layer.type) {
    case 'text': {
      const lines = String(props.text).split('\n');
      const glyph = props.size * (0.56 + props.tracking);
      const height = lines.length * props.size * props.leading;
      const width = Math.max(...lines.map((l) => l.length)) * glyph;
      return { box: boxOf(width, height), ...partsOf(lines, (line, i) => ({ left: -width / 2 + i * glyph, right: -width / 2 + (i + 1) * glyph, top: -height / 2 + line * props.size * props.leading, bottom: -height / 2 + (line + 1) * props.size * props.leading })) };
    }
    case 'shape': return shapeGeometry(layer, props);
    case 'image': case 'video': {
      const media = film.media?.find((m) => m.id === props.src);
      return { box: boxOf(props.width || media?.width || 400, props.height || media?.height || 400) };
    }
    case 'shader': case 'web': return { box: boxOf(props.width || film.width, props.height || film.height) };
    default: return { box: boxOf(props.width || 0, props.height || 0) };
  }
};

export function shapeGeometry(layer: Layer, props: Props): Geometry {
  if (props.shape !== 'path') return { box: boxOf(props.width, props.height) };
  const [left, top, right, bottom] = pathBounds(props.path as Path);
  return { box: { left, top, right, bottom }, ownPivot: layer.anchorX === undefined && layer.anchorY === undefined };
}

/** Glyph, word and line lists for lines of plain text, given where each glyph is. */
export function partsOf(lines: string[], at: (line: number, index: number) => Box): Pick<Geometry, 'glyphs' | 'words' | 'lines'> {
  const [glyphs, words, rows]: [TextPart[], TextPart[], TextPart[]] = [[], [], []];
  const join = (a: Box, b: Box): Box => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) });
  for (const [line, text] of lines.entries()) {
    let open = false;
    for (const [i, char] of [...text].entries()) {
      const box = at(line, i);
      if (rows[line]) rows[line].box = join(rows[line].box, box); else rows[line] = { box, word: words.length, line };
      if (/\s/.test(char)) { open = false; continue; }
      if (open) words.at(-1)!.box = join(words.at(-1)!.box, box); else { words.push({ box, word: words.length, line }); open = true; }
      glyphs.push({ box, word: words.length - 1, line });
    }
    rows[line] ??= { box: at(line, 0), word: words.length, line };
  }
  return { glyphs, words, lines: rows };
}

const kindOf = (raw: unknown): Kind => {
  const sample = isAnimated(raw) ? raw.keys?.[0]?.v ?? raw.value ?? 0 : raw;
  return typeof sample === 'number' ? 'number' : typeof sample === 'boolean' ? 'flag' : typeof sample === 'string' ? (parseColor(sample) ? 'color' : 'text') : 'object';
};

function reader(specs: Record<string, Spec>, source: Record<string, unknown>, film: Film): Reader {
  const still: Props = {};
  const moving: Array<[string, Track]> = [];
  for (const [name, spec] of Object.entries(specs)) {
    const read = readProperty(spec, source[name], film.values);
    if ('still' in read) still[name] = read.still; else moving.push([name, read.track]);
  }
  // Text may count with the value, so it comes after the numbers.
  return { still, moving: moving.sort((a, b) => Number(a[1].kind === 'text') - Number(b[1].kind === 'text')) };
}

const rules = (delta: Delta | undefined, film: Film): Rule[] | null => (delta ? Object.entries(delta).map(([name, value]): Rule => (name === 'color' ? [name, parseColor(lookUp(film.values, value)) ?? [1, 1, 1, 1]] : [name, typeof value === 'string' ? compile(value) : Number(value)])) : null);

const plans = new WeakMap<Layer, { values: Film['values']; plan: Plan }>();
function planOf(layer: Layer, film: Film): Plan {
  const known = plans.get(layer);
  if (known && known.values === film.values) return known.plan;
  const base = reader(specsOf(layer.type), layer, film);
  const clock = layer.clock === undefined ? null : base.moving.find(([name]) => name === 'clock')?.[1] ?? (base.still.clock as number);
  const guess = (values: unknown) => { const list = (values ?? {}) as Record<string, unknown>; return reader(Object.fromEntries(Object.entries(list).map(([name, raw]) => [name, { kind: kindOf(typeof raw === 'string' ? lookUp(film.values, raw) : raw), rest: 0, about: '' } as Spec])), list, film); };
  const plan: Plan = {
    ...base, clock,
    effects: (layer.effects ?? []).filter((e) => !e.off && (EFFECTS[e.type] || SOUND_EFFECTS[e.type])).map((e: Effect) => ({ type: e.type, id: e.id ?? e.type, ...reader(effectSpecs(e.type), e, film) })),
    units: (layer.units ?? []).map((unit) => ({ unit, ease: canonicalEase(unit.ease) ?? (unit.to && !unit.from ? 'power2.in' : 'settle'), from: rules(unit.from, film), to: rules(unit.to, film), add: rules(unit.add, film), range: unit.range ? reader(RANGE, unit.range, film) : null, only: unit.only ? new Set(unit.only) : null })),
    copies: layer.copies ? reader(COPIES, layer.copies as Record<string, unknown>, film) : null,
    values: layer.type === 'shader' || layer.type === 'web' ? guess(layer.values) : null,
    transition: passage(layer.transition, film), ending: passage(layer.ending, film),
  };
  plans.set(layer, { values: film.values, plan });
  return plan;
}

/** All that is known about a transition. A flash is of white light when nobody says. */
const passage = (value: unknown, film: Film): Props | null => {
  if (typeof value !== 'object' || value === null) return null;
  const how = reader(TRANSITION, value as Record<string, unknown>, film).still;
  return how.type === 'flash' && (value as Props).color === undefined ? { ...how, color: [1, 1, 1, 1] } : how;
};

/** Layers that show one whole picture after another. */
const FRAMED: ReadonlySet<string> = new Set(['video', 'cels', 'web']);

const still = (): PartState => ({ x: 0, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, skew: 0, opacity: 1, blur: 0, color: null, tint: 0 });
export const DEFAULT_STEP = { glyph: 25, word: 60, line: 90, child: 70, copy: 60 } as const;
const DEFAULT_LENGTH = 600;

/** The place of each part in the order they move. */
export function rankOf(order: Unit['order'], i: number, n: number, seed = 0): number {
  switch (order) {
    case 'backward': return n - 1 - i;
    case 'center': return Math.abs(i - (n - 1) / 2);
    case 'edges': return (n - 1) / 2 - Math.abs(i - (n - 1) / 2);
    case 'random': return shuffled(n, seed)[i]!;
    default: return i;
  }
}
const shuffles = new Map<string, number[]>();
function shuffled(n: number, seed: number): number[] {
  const key = `${n}:${seed}`;
  let ranks = shuffles.get(key);
  if (!ranks) {
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => rand(a, seed, 7) - rand(b, seed, 7));
    ranks = new Array<number>(n);
    for (const [rank, i] of order.entries()) ranks[i] = rank;
    if (shuffles.size > 500) shuffles.clear();
    shuffles.set(key, ranks);
  }
  return ranks;
}

/** When the parts of a unit begin to move and when the last one is done. */
export function unitTiming(unit: Unit, n: number, layerLength: number): { at: number; step: number; length: number; end: number } {
  const most = unit.order === 'center' || unit.order === 'edges' ? (n - 1) / 2 : n - 1;
  const step = unit.within !== undefined && most > 0 ? unit.within / most : unit.step ?? DEFAULT_STEP[unit.by];
  const length = unit.length ?? DEFAULT_LENGTH;
  const whole = Math.max(0, most) * step + length;
  const at = unit.at ?? (unit.to && !unit.from ? Math.max(0, layerLength - whole) : 0);
  return { at, step, length, end: at + whole };
}

/** The frame, which rules and claims can read like a layer: film.right, film.width. */
export const frameOf = ({ width, height }: Film): Record<string, number> => ({ left: -width / 2, right: width / 2, top: -height / 2, bottom: height / 2, width, height });

/** A film at any moment. Asking never changes it, and the same moment always gives the same answer. */
export class Scene {
  readonly film: Film;
  readonly roots: Place[];
  readonly places = new Map<string, Place>();
  /** What went wrong while working out values, by property. */
  readonly problems = new Map<string, string>();
  readonly #measure: Measure;
  readonly #sounds: Sounds;
  readonly #mattes = new Set<string>();
  readonly #values: Reader;
  readonly #film: Reader;
  readonly #memory = new Map<string, unknown>();
  #depth = 0;

  constructor(film: Film, measure: Measure = roughly, sounds: Sounds = SILENT) {
    this.film = film;
    this.#measure = measure;
    this.#sounds = sounds;
    const list = film.values ?? {};
    this.#values = reader(Object.fromEntries(Object.entries(list).map(([name, raw]) => [name, { kind: kindOf(raw), rest: 0, about: '' } as Spec])), list, film);
    this.#film = reader({ background: { kind: 'color', rest: '#000000', about: '' } }, { background: film.background }, film);
    const build = (layers: Layer[], parent: Place | null): Place[] => layers.map((layer) => {
      const place: Place = { id: layer.id, layer, parent, children: [], start: layer.at ?? 0, plan: planOf(layer, film) };
      this.places.set(layer.id, place);
      if (typeof layer.matte === 'string' && layer.matte) this.#mattes.add(layer.matte);
      if (layer.layers) place.children = build(layer.layers, place);
      if (isTrack(layer)) place.joints = jointsOf(layer, film.fps);
      return place;
    });
    this.roots = build(film.layers, null);
  }

  /** The length of a layer in its parent's time. */
  lengthOf(place: Place): number {
    return place.layer.length ?? Math.max(0, (place.parent ? contentEnd(place.parent.layer, this.lengthOf(place.parent)) : this.film.length) - place.start);
  }

  /** The layer's own time at a film time, both in milliseconds. */
  localAt(place: Place, T: number): number {
    return this.#held(place, (place.parent ? this.#content(place.parent, this.localAt(place.parent, T), T, 0, 1) : T) - place.start);
  }

  /** Which moment of its content a layer shows at a film time. */
  contentAt(place: Place, T: number): number { return this.#content(place, this.localAt(place, T), T, 0, 1); }

  /** The film time at which the layer's own time is t, the first if there are several. Only exact while no parent bends time with a clock. */
  filmTime(place: Place, t: number): number {
    const { parent } = place;
    if (!parent) return place.start + t;
    const inside = place.start + t;
    return this.filmTime(parent, whenAt(parent.layer, inside, 0, this.lengthOf(parent)) ?? whenAt(parent.layer, inside) ?? inside - skipOf(parent.layer));
  }

  #held(place: Place, t: number): number {
    const frames = place.plan.still.hold as number | undefined;
    if (!frames || frames <= 1) return t;
    const step = (1000 / this.film.fps) * Math.round(frames);
    return Math.floor((t + HAIR) / step) * step;
  }

  /** The time of what is in a layer: its own, or what its clock makes of it, from where it starts in its content. */
  #content(place: Place, t: number, T: number, i: number, n: number): number {
    const { clock } = place.plan;
    if (clock === null) return shownAt(place.layer, t, 1000 / this.film.fps);
    return skipOf(place.layer) + (typeof clock === 'number' ? clock : (this.#read(place, 'clock', clock, t, T, i, n) as number));
  }

  #env(place: Place | null, name: string, track: Track, t: number, T: number, i: number, n: number, value: unknown, w = 1): Env {
    return {
      t: t / 1000, T: T / 1000, value, i, n, w,
      ref: (id, property) => (id === null ? this.filmValue(property, T) : this.#ref(place, id, property, T)),
      shift: (seconds) => {
        const later = T + seconds * 1000;
        const local = place ? t + this.localAt(place, later) - this.localAt(place, T) : later;
        return this.#env(place, name, track, local, later, i, n, track.template ? value : keyedValue(track, local), w);
      },
      sound: (id, what) => (what.startsWith('beat:') ? this.#sounds.beat(id, Number(what.slice(5)), T / 1000) : this.#sounds.level(id, what, T / 1000)),
      memory: (key, make) => { const full = `${place?.id ?? ''}.${name}.${key}`; if (!this.#memory.has(full)) this.#memory.set(full, make()); return this.#memory.get(full) as never; },
    };
  }

  #read(place: Place | null, name: string, track: Track, t: number, T: number, i: number, n: number, counter?: unknown): unknown {
    if (this.#depth > 40) throw new Error('its rule leads back to itself');
    this.#depth++;
    try { return readTrack(track, t, (value) => this.#env(place, name, track, t, T, i, n, track.template ? counter ?? value : value)); }
    catch (error) {
      if (this.#depth > 1) throw error;
      const key = `${place ? `${place.id}.` : '$'}${name}`;
      if (!this.problems.has(key)) this.problems.set(key, (error as Error).message);
      return keyedValue(track, t);
    } finally { this.#depth--; }
  }

  #all(place: Place, plan: Reader, prefix: string, t: number, T: number, i: number, n: number, without: Record<string, unknown> = {}): Props {
    if (!plan.moving.length) return plan.still;
    const props: Props = { ...plan.still };
    for (const [name, track] of plan.moving) if (!(name in without)) props[name] = this.#read(place, prefix + name, track, t, T, i, n, props.value);
    return props;
  }

  background(T: number): Rgba {
    if ('background' in this.#film.still) return this.#film.still.background as Rgba;
    return this.#read(null, 'background', this.#film.moving[0]![1], T, T, 0, 1) as Rgba;
  }

  filmValue(name: string, T: number): unknown {
    if (name in this.#values.still) return this.#values.still[name];
    const track = this.#values.moving.find(([n]) => n === name)?.[1];
    if (!track) throw new Error(`there is no film value $${name}`);
    return this.#read(null, name, track, T, T, 0, 1);
  }

  #ref(from: Place | null, id: string, name: string, T: number): unknown {
    if (id === 'film') { const value = frameOf(this.film)[name]; if (value === undefined) throw new Error(`film has no ${name}, only ${Object.keys(frameOf(this.film)).join(', ')}`); return value; }
    const place = id === 'self' ? from : id === 'parent' ? from?.parent : this.places.get(id);
    if (!place) throw new Error(`there is no layer "${id}"`);
    return this.valueAt(place, name, T);
  }

  /** One property at a film time: x, w (its width as drawn), left, or glow.radius for an effect. */
  valueAt(place: Place, name: string, T: number): unknown {
    const t = this.localAt(place, T);
    const { plan } = place;
    if (EDGES.includes(name)) {
      if (this.#depth > 40) throw new Error('its rule leads back to itself');
      this.#depth++;
      try { return this.#edge(place, name, t, T); } finally { this.#depth--; }
    }
    const dot = name.indexOf('.');
    const part: Reader | null | undefined = dot < 0 ? plan : name.startsWith('copies.') ? plan.copies : name.startsWith('values.') ? plan.values : plan.effects.find((e) => e.id === name.slice(0, dot));
    const key = name.slice(dot + 1);
    if (part && key in part.still) return part.still[key];
    const track = part?.moving.find(([n]) => n === key)?.[1];
    if (!track) throw new Error(`${place.id} has no ${name}`);
    return this.#read(place, name, track, t, T, 0, 1, track.template ? this.valueAt(place, 'value', T) : undefined);
  }

  #edge(place: Place, name: string, t: number, T: number): number {
    // How large a layer is does not depend on where it is, so its place may depend on its size.
    const props = this.#all(place, place.plan, '', t, T, 0, 1, name === 'w' || name === 'h' ? COMMON : {});
    const geometry = this.#measure(place.layer, props, this.film);
    const { box } = geometry;
    if (name === 'w') return box.right - box.left;
    if (name === 'h') return box.bottom - box.top;
    const m = this.#matrix(place, props, geometry, this.#sizeOf(place.parent, T), null, 0, 0, 0);
    const corners = [[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]].map(([x, y]) => project(m, x!, y!));
    const at = corners.map((c) => (name === 'left' || name === 'right' ? c[0] : c[1]));
    return name === 'left' || name === 'top' ? Math.min(...at) : Math.max(...at);
  }

  #sizeOf(place: Place | null, T: number): [number, number] {
    if (!place) return [this.film.width, this.film.height];
    if (this.isPicture(place) && !place.layer.width) return [this.film.width, this.film.height];
    if (isTrack(place.layer) && !place.layer.width) return this.#sizeOf(place.parent, T); // a track is as large as what it lies in
    const read = (name: string) => { const v = place.plan.still[name]; if (v !== undefined) return v as number; const track = place.plan.moving.find(([n]) => n === name)?.[1]; return track ? (this.#read(place, name, track, this.localAt(place, T), T, 0, 1) as number) : 0; };
    return [read('width'), read('height')];
  }

  /** A group with a camera inside is filmed on its own and shown as a flat picture. */
  isPicture(place: Place): boolean {
    return place.layer.type === 'group' && place.children.some((c) => c.layer.type === 'camera' && !c.layer.hidden);
  }

  #matrix(place: Place, props: Props, { box, ownPivot }: Geometry, parent: [number, number], delta: PartState | null, dx: number, dy: number, dz: number): Mat4 {
    const [px, py] = PIN[props.pin as string] ?? [0, 0];
    const [cx, cy] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
    const centred = !ownPivot && place.layer.type !== 'shape';
    const own = [px < 0 ? box.left : px > 0 ? box.right : centred ? cx : 0, py < 0 ? box.top : py > 0 ? box.bottom : centred ? cy : 0] as const;
    const pivot = ownPivot ? [0, 0] as const : [box.left + (box.right - box.left) * props.anchorX, box.top + (box.bottom - box.top) * props.anchorY] as const;
    let x = (px * parent[0]) / 2 + props.x + dx;
    let y = (py * parent[1]) / 2 + props.y + dy;
    let rotation = props.rotation as number;
    const along = props.along as Path;
    if (along?.length) {
      const point = pointAt(along, props.progress);
      x += point.x;
      y += point.y;
      if (props.orient) rotation += point.angle;
    }
    let { rotationX, rotationY, skew } = props;
    let [scaleX, scaleY, z] = [props.scale * props.scaleX, props.scale * props.scaleY, props.z + dz];
    if (delta) {
      x += delta.x; y += delta.y; z += delta.z;
      rotation += delta.rotation; rotationX += delta.rotationX; rotationY += delta.rotationY; skew += delta.skew;
      scaleX *= delta.scaleX; scaleY *= delta.scaleY;
    }
    return placed(x - own[0] + pivot[0], y - own[1] + pivot[1], z, { rotation, rotationX, rotationY, skew, scaleX, scaleY }, pivot[0], pivot[1]);
  }

  /** How far one part has been moved by all units of its kind. */
  #delta(place: Place, by: Unit['by'], i: number, n: number, t: number, T: number): PartState | null {
    let state: PartState | null = null;
    for (const [index, plan] of place.plan.units.entries()) {
      const { unit } = plan;
      if (unit.by !== by || (plan.only && !plan.only.has(i))) continue;
      state ??= still();
      let share = 1;
      if (plan.range) {
        const range = this.#all(place, plan.range, `units.${index}.range.`, t, T, i, n);
        const soft = Math.max(1e-6, range.feather as number);
        const step = (at: number) => { const p = Math.max(0, Math.min(1, ((i + 0.5) / n - at) / soft + 0.5)); return p * p * (3 - 2 * p); };
        share = step(range.start) * (1 - step(range.end));
      }
      const timing = unitTiming(unit, n, by === 'child' ? contentEnd(place.layer, this.lengthOf(place)) : this.lengthOf(place));
      const p = (t - timing.at - rankOf(unit.order, i, n, unit.seed) * timing.step) / Math.max(1e-6, timing.length);
      const eased = p <= 0 ? 0 : isSpring(plan.ease) ? easeAt(plan.ease, p, timing.length / 1000) : easeAt(plan.ease, Math.min(1, p), timing.length / 1000);
      if (plan.from) this.#apply(state, plan.from, plan.range && unit.at === undefined ? share : (1 - eased) * share, place, index, t, T, i, n, share);
      if (plan.to) this.#apply(state, plan.to, plan.range && unit.at === undefined ? share : eased * share, place, index, t, T, i, n, share);
      if (plan.add) this.#apply(state, plan.add, share, place, index, t, T, i, n, share);
    }
    return state;
  }

  #apply(state: PartState, list: Rule[], k: number, place: Place, unit: number, t: number, T: number, i: number, n: number, w: number) {
    if (Math.abs(k) < 1e-9) return;
    for (const [name, rule] of list) {
      if (name === 'color') { state.color = rule as Rgba; state.tint = Math.max(0, Math.min(1, k)); continue; }
      let value = rule as number;
      if (typeof rule === 'function') value = this.#read(place, `units.${unit}.${name}`, { kind: 'number', rest: 0, keys: null, expr: rule, template: false }, t, T, i, n) as number;
      switch (name) {
        case 'scale': state.scaleX *= 1 + (value - 1) * k; state.scaleY *= 1 + (value - 1) * k; break;
        case 'scaleX': case 'scaleY': state[name] *= 1 + (value - 1) * k; break;
        case 'opacity': state.opacity *= Math.max(0, 1 + (value - 1) * Math.max(0, Math.min(1, k))); break;
        case 'blur': state.blur += Math.max(0, value * k); break;
        case 'x': case 'y': case 'z': case 'rotation': case 'rotationX': case 'rotationY': case 'skew': state[name] += value * k;
      }
    }
  }

  #parts(place: Place, geometry: Geometry, t: number, T: number): DrawnPart[] | undefined {
    const has = (by: Unit['by']) => place.plan.units.some((u) => u.unit.by === by);
    if (!geometry.glyphs || !place.plan.units.length) return undefined;
    const kind = has('glyph') ? 'glyph' : has('word') ? 'word' : has('line') ? 'line' : null;
    if (!kind) return undefined;
    const clip = place.plan.units.some((u) => u.unit.clip);
    const level = (by: 'glyph' | 'word' | 'line', list: TextPart[]) => (has(by) ? list.map((part, i) => ({ part, delta: this.#delta(place, by, i, list.length, t, T)! })) : null);
    const [lines, words, glyphs] = [level('line', geometry.lines!), level('word', geometry.words!), level('glyph', geometry.glyphs)];
    const move = (one: { part: TextPart; delta: PartState } | undefined, matrix: Mat4 | null): Mat4 | null => {
      if (!one) return matrix;
      const { part: { box }, delta } = one;
      const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
      const own = placed(x + delta.x, y + delta.y, delta.z, delta, x, y);
      return matrix ? multiply(matrix, own) : own;
    };
    return geometry[`${kind}s`]!.map((part, index) => {
      const chain = [lines?.[part.line], words?.[part.word], kind === 'glyph' ? glyphs?.[index] : undefined];
      const row = geometry.lines![part.line]!.box;
      const room = (row.bottom - row.top) * 0.12;
      let matrix: Mat4 | null = null;
      let [opacity, blur, tint] = [1, 0, 0];
      let color: Rgba | null = null;
      for (const one of chain) {
        if (!one) continue;
        matrix = move(one, matrix);
        opacity *= one.delta.opacity;
        blur += one.delta.blur;
        if (one.delta.color) ({ color, tint } = one.delta);
      }
      return { kind, index, matrix, opacity, blur, color, tint, clip: clip ? { left: row.left - room, right: row.right + room, top: row.top, bottom: row.bottom } : null };
    });
  }

  /** What the camera of these siblings does to everything in front of it. */
  #view(places: Place[], inner: Moment, m: Moment, height: number): { view: Mat4; eye: number; focus: number; aperture: number } {
    let camera: Place | null = null;
    for (const place of places) if (place.layer.type === 'camera' && !place.layer.hidden && inner.F >= place.start - HAIR && inner.F < place.start + (place.layer.length ?? Infinity) - HAIR) camera = place;
    if (!camera) { const eye = height / 2 / Math.tan((20 * Math.PI) / 180); return { view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / eye, 0, 0, 0, 1], eye, focus: 0, aperture: 0 }; }
    const t = this.#held(camera, inner.T - camera.start);
    const props = this.#all(camera, camera.plan, '', t, m.T, 0, 1);
    const eye = height / 2 / Math.tan((Math.max(1, Math.min(160, props.fov)) * Math.PI) / 360);
    const shake = props.shake as number;
    const [sx, sy, sr] = shake ? [wiggle(t / 1000, 1.7, shake, 1), wiggle(t / 1000, 1.9, shake, 2), wiggle(t / 1000, 1.3, shake / 40, 3)] : [0, 0, 0];
    const body = placed(props.x + sx, props.y + sy, props.z, { rotation: props.rotation + sr, rotationX: props.rotationX, rotationY: props.rotationY, skew: 0, scaleX: 1, scaleY: 1 });
    const back = invert(body) ?? IDENTITY;
    const zoom = props.zoom as number;
    const focus = back[2]! * props.x + back[6]! * props.y + back[10]! * props.focus + back[14]!;
    return { view: multiply([zoom, 0, 0, 0, 0, zoom, 0, 0, 0, 0, 1, -1 / eye, 0, 0, 0, 1], back), eye, focus, aperture: props.aperture };
  }

  /** Everything to draw at a moment, back to front. */
  frame(moment: Moment): Drawn[] {
    const { width, height } = this.film;
    const lens = this.#view(this.roots, moment, moment, height);
    return this.#draw(this.roots, moment, moment, lens.view, [width, height], lens, null, 0, 1);
  }

  /** One layer even if it is hidden or used as a matte, as its siblings are drawn. */
  only(place: Place, siblings: { inner: Moment; world: Mat4; size: [number, number]; lens: Lens }, moment: Moment): Drawn[] {
    return this.#draw([place], siblings.inner, moment, siblings.world, siblings.size, siblings.lens, null, 0, 1, true);
  }

  #draw(places: Place[], inner: Moment, m: Moment, world: Mat4, size: [number, number], lens: Lens, parent: Place | null, copyI: number, copyN: number, always = false, joint: Joint | null = null): Drawn[] {
    const drawn: Drawn[] = [];
    const seen = parent ? places.filter((p) => p.layer.type !== 'camera' && p.layer.type !== 'sound') : [];
    for (const place of places) {
      const { layer, plan } = place;
      if (layer.type === 'sound' || layer.type === 'camera' || (!always && (layer.hidden === true || this.#mattes.has(layer.id)))) continue;
      const own = inner.F - place.start;
      const end = layer.length ?? Infinity;
      // In a transition both clips are seen, one after its end and the other before its beginning.
      const side = joint ? (layer === joint.a ? 0 : layer === joint.b ? 1 : undefined) : undefined;
      const outside = own < -HAIR || own >= end - HAIR;
      if (outside && side === undefined) continue;
      // A held or unblurred layer looks the same all the while the shutter is open.
      const steady = plan.still.motionBlur === false || (plan.still.hold as number) > 1;
      const t0 = this.#held(place, (steady ? inner.F : inner.T) - place.start);
      const T = steady ? m.F : m.T;
      const childDelta = parent ? this.#childDelta(parent, seen.indexOf(place), seen.length, inner, m) : null;
      const set = plan.copies ? this.#all(place, plan.copies, 'copies.', t0, T, 0, 1) : null;
      const count = set ? Math.max(0, Math.min(400, set.count as number)) : 1;
      const copies = Math.ceil(count - 1e-6);
      for (let i = 0; i < copies; i++) {
        const later = set ? i * (set.delay as number) : 0;
        const t = t0 - later;
        /** The layer's own time at the frame itself, wherever in the frame the shutter is. */
        const now = this.#held(place, own) - later;
        const [ci, cn] = set ? [i, copies] : [copyI, copyN];
        let props = this.#all(place, plan, '', t, T, ci, cn);
        const words = layer.type === 'text' && T !== m.F ? plan.moving.find(([name]) => name === 'text')?.[1] : undefined;
        if (words) {
          // Words and counters change from frame to frame, never within one.
          const counter = plan.moving.find(([name]) => name === 'value')?.[1];
          props.text = this.#read(place, 'text', words, now, m.F, ci, cn, counter ? this.#read(place, 'value', counter, now, m.F, ci, cn) : props.value);
        }
        if (plan.values) props = { ...props, values: this.#all(place, plan.values, 'values.', t, T, ci, cn) };
        const geometry = this.#measure(layer, props, this.film);
        let opacity = Math.max(0, Math.min(1, props.opacity as number));
        let [dx, dy, dz, turn, grow] = [0, 0, 0, 0, 1];
        if (set) {
          ({ dx, dy, dz, turn, grow } = arrange(set, i, count));
          opacity *= (count > 1 ? 1 + ((set.fade as number) - 1) * (i / (count - 1)) : 1) * Math.min(1, count - i);
        }
        const moves = [childDelta, set ? this.#delta(place, 'copy', i, copies, t0, T) : null].filter((d) => d !== null);
        const delta = moves.length || turn || grow !== 1 ? combine(moves, turn, grow) : null;
        if (delta) opacity *= Math.min(1, delta.opacity);
        const matrix = layer.type === 'adjust' ? world : multiply(world, this.#matrix(place, props, geometry, size, delta, dx, dy, dz));
        let blur = (props.blur ?? 0) + (delta?.blur ?? 0);
        if (lens.aperture > 0) { const [, , w] = project(matrix, 0, 0); blur += (lens.aperture * Math.abs((1 - w) * lens.eye - lens.focus)) / 1000; }
        // So do the pictures of a clip: the frame after a cut must not show what was before it.
        const content = FRAMED.has(layer.type) ? this.#content(place, now, m.F, ci, cn) : this.#content(place, t, T, ci, cn);
        const node: Drawn = { id: layer.id, layer, place, props, t, inner: content, copy: i, geometry, matrix, sheet: world, opacity, blur, color: delta?.color ?? null, tint: delta?.tint ?? 0, effects: plan.effects.filter((e) => EFFECTS[e.type]).map((e) => ({ type: e.type, id: e.id, params: this.#all(place, e, `${e.id}.`, t, T, ci, cn) })) };
        if (side !== undefined) node.side = side;
        if (layer.type === 'text') node.parts = this.#parts(place, geometry, t, T);
        if (layer.type === 'group') {
          const at: Moment = { T: content, F: steady ? content : this.#content(place, now, m.F, ci, cn) };
          // Where nothing more is in it, its first or last picture stays.
          if (outside) { const last = Math.max(0, Math.max(contentEnd(layer, this.lengthOf(place)), filledTo(layer)) - 1000 / this.film.fps); for (const name of ['T', 'F'] as const) at[name] = Math.max(0, Math.min(last, at[name])); }
          const moment = steady ? { T: m.F, F: m.F } : m;
          if (this.isPicture(place)) {
            const picture = { width: (props.width as number) || this.film.width, height: (props.height as number) || this.film.height };
            const own = this.#view(place.children, at, moment, picture.height);
            node.picture = picture;
            node.geometry = { box: boxOf(picture.width, picture.height) };
            node.matrix = multiply(world, this.#matrix(place, props, node.geometry, size, delta, dx, dy, dz));
            node.children = this.#draw(place.children, at, moment, own.view, [picture.width, picture.height], own, place, ci, cn);
          } else if (place.joints) {
            const joint = jointAt(place.joints, at.F);
            node.children = this.#draw(place.children, at, moment, matrix, props.width ? [props.width, props.height] : size, lens, place, ci, cn, false, joint);
            if (joint) node.passing = this.#passing(joint, at.T, size);
          } else node.children = this.#draw(place.children, at, moment, matrix, [props.width, props.height], lens, place, ci, cn);
          if (props.sort === 'depth') node.children.sort((a, b) => project(b.matrix, 0, 0)[2] - project(a.matrix, 0, 0)[2]);
        }
        const matte = typeof layer.matte === 'string' && layer.matte ? this.places.get(layer.matte) : null;
        if (matte && matte !== place) this.#matteOf.set(node, { place: matte, siblings: { inner, world, size, lens } });
        drawn.push(node);
      }
    }
    return drawn;
  }

  /** How far a transition has come. */
  #passing(joint: Joint, t: number, frame: [number, number]): Passing {
    const { fps, shutter } = this.film;
    const share = (at: number) => shareAt(joint, at, fps);
    const open = (Math.max(180, shutter?.angle ?? 180) / 720) * (1000 / fps);
    const how = joint.b ? this.places.get(joint.b.id)!.plan.transition! : this.places.get(joint.a!.id)!.plan.ending!;
    return { how, share: share(t), rush: share(t + open) - share(t - open), sides: joint.a && joint.b ? 'both' : joint.a ? 'goes' : 'comes', frame };
  }

  readonly #matteOf = new WeakMap<Drawn, { place: Place; siblings: { inner: Moment; world: Mat4; size: [number, number]; lens: Lens } }>();
  /** The layers that decide where this one shows, or null when nothing does. */
  matteOf(node: Drawn, moment: Moment): Drawn[] | null {
    const matte = this.#matteOf.get(node);
    return matte ? this.only(matte.place, matte.siblings, moment) : null;
  }

  #childDelta(parent: Place, i: number, n: number, inner: Moment, m: Moment): PartState | null {
    return parent.plan.units.length && i >= 0 ? this.#delta(parent, 'child', i, n, inner.T, m.T) : null;
  }
}

type Lens = { eye: number; focus: number; aperture: number };

function combine(moves: PartState[], turn: number, grow: number): PartState {
  const sum = still();
  sum.rotation = turn;
  sum.scaleX = sum.scaleY = grow;
  for (const d of moves) {
    for (const name of ['x', 'y', 'z', 'rotation', 'rotationX', 'rotationY', 'skew', 'blur'] as const) sum[name] += d[name];
    for (const name of ['scaleX', 'scaleY', 'opacity'] as const) sum[name] *= d[name];
    if (d.color) { sum.color = d.color; sum.tint = d.tint; }
  }
  return sum;
}

function arrange(set: Props, i: number, count: number): { dx: number; dy: number; dz: number; turn: number; grow: number } {
  const centred = set.from !== 'start';
  const grow = (set.scale as number) ** i;
  const turn = (set.rotation as number) * i;
  if (set.arrange === 'ring') {
    const whole = Math.abs(set.sweep) >= 360 - 1e-6;
    const angle = whole ? (i / Math.max(1, count)) * set.sweep : count > 1 ? (i / (count - 1) - (centred ? 0.5 : 0)) * set.sweep : 0;
    const rad = ((angle - 90) * Math.PI) / 180;
    return { dx: Math.cos(rad) * set.radius, dy: Math.sin(rad) * set.radius, dz: i * set.z, turn: turn + (set.turn ? angle : 0), grow };
  }
  if (set.arrange === 'grid') {
    const columns = Math.max(1, Math.round(set.columns));
    const rows = Math.ceil(Math.ceil(count) / columns);
    const [c, r] = [i % columns, Math.floor(i / columns)];
    return { dx: (c - (centred ? (Math.min(columns, Math.ceil(count)) - 1) / 2 : 0)) * set.x, dy: (r - (centred ? (rows - 1) / 2 : 0)) * set.y, dz: i * set.z, turn, grow };
  }
  const k = i - (centred ? (count - 1) / 2 : 0);
  return { dx: k * set.x, dy: k * set.y, dz: k * set.z, turn, grow };
}
