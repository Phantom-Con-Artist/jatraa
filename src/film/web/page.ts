import { find, glyphsOf, isBoxed, spotOf } from './find.ts';
import { newHand, takeHands, type Hand } from './hands.ts';
import { takeLinks, type Trail } from './links.ts';
import { newMemory, takeMemory, type Memory } from './memory.ts';
import { outlineOf } from './outline.ts';
import { type Outline, POINTER, type Cell, type Inside, type Move, type Named, type Setup, type Spot, type Values } from './talk.ts';
import { takeTime, type PageTime } from './time.ts';

/** What the stage can do with the page in it. */
export interface PageSide {
  readonly time: PageTime;
  /** Waits for the page and says its name. */
  begin(setup: Setup): Promise<string>;
  /** Other values, or a different rhythm, for a page that can take them as it is. */
  change(setup: Setup): void;
  /** What the film says at the moment that is shown. That need not be what it said on the way there. */
  tell(values: Values, width: number, height: number): Promise<void>;
  /** Changes what the film changes in the page, and tells where the elements are. */
  dress(inside: Inside[], lifted: readonly string[]): { spots: Record<string, Spot[]>; lifted: Lifted[] };
  /** Takes these changes back, so that the page's own scripts never meet them. */
  undress(): void;
  /** Shows only some elements, or all but some. Of those that are shown, it can be their own box alone, or only what is in them. */
  show(only: Element[] | null, hidden: Element[], part?: Cell['part']): void;
  room(): [width: number, height: number];
  /** The elements that a name stands for at this moment. */
  named(id: string): Element[];
  /** What is in the page, in few words. */
  outline(within?: string): Outline;
}
export interface Lifted { id: string; index: number; el: Element; spot: Spot }
/** What a page can ask the stage that it is on. */
export interface Around {
  readonly setup: Setup | null;
  /** The moment at which a page begins that another one turned into. */
  startOf(page: Window): number;
  /** What the pointer has done so far, also in the page before this one. */
  handOf(page: Window): Hand | undefined;
  /** What it remembers, and which pages it has come from. */
  visitOf(page: Window): { memory: Memory; trail: Trail } | undefined;
  /** The page turns into another one, which goes on from this moment. */
  leaves(page: Window, t: number): void;
  /** Makes the page so large, and says whether that is new. */
  fit(page: Window, width: number, height: number): boolean;
}

/** What a page's own scripts can ask the film for. */
export interface Asked { t: number; seconds: number; frame: number; fps: number; width: number; height: number; length: number; values: Values }

const time = takeTime();
const animate = Element.prototype.animate;

let setup: Setup | null = null;
let names = new Map<string, Named>();
let values: Values = {};

const asked = (at: number): Asked => { const t = Math.round(at * 1e6) / 1e6; const { fps = 30, length = 0 } = setup ?? {}; const frame = (t * fps) / 1000; return { t, seconds: t / 1000, frame: Math.abs(frame - Math.round(frame)) < 1e-3 ? Math.round(frame) : frame, fps, width: innerWidth, height: innerHeight, length, values }; };

/** The film's values are there for scripts as jatraa.values and for style sheets as var(--name). */
const hand = (next: Values) => {
  const before = values;
  values = next;
  const { style } = document.documentElement;
  for (const [name, value] of Object.entries(next)) if (before[name] !== value && (typeof value === 'string' || typeof value === 'number')) style.setProperty(`--${name}`, String(value));
  for (const listener of listeners) listener(next);
};
const listeners = new Set<(values: Values) => void>();
/** The entry of a list that counts at a moment: each begins with the moment from which on it does. */
const lately = <T extends readonly [number, ...unknown[]]>(list: T[] = [], t: number): T | undefined => { let [low, high] = [0, list.length - 1]; while (low < high) { const mid = (low + high + 1) >> 1; if (list[mid]![0] <= t + 1e-4) low = mid; else high = mid - 1; } return list[low]; };
time.before = (t) => {
  const next = lately(setup?.values, t)?.[1];
  if (next && next !== values) hand(next);
  const [, width, height] = lately(setup?.sizes, t) ?? [];
  if (width && around?.fit(window, width, height!)) time.stir();
  hands.step(t);
};

const jatraa = {
  /** Draws the page at a moment. What it draws may depend only on what it is told, so the film can go anywhere at once. */
  onFrame: (draw: (now: Asked) => void) => time.onFrame((t) => draw(asked(t))),
  onValues(listener: (values: Values) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  get values() { return values; },
  get now() { return asked(time.now()); },
};
Object.defineProperty(window, 'jatraa', { value: jatraa, enumerable: false });
export type Jatraa = typeof jatraa;

// The stage knows from the start what the film has to say, and where a page goes on that another one turned into.
const around = (window.parent as Window & { __jatraaStage?: Around }).__jatraaStage;
const { memory, trail } = around?.visitOf(window) ?? { memory: newMemory(''), trail: [] };
takeMemory(memory);
takeLinks(time, document.currentScript?.dataset.site ?? '', trail);
const hands = takeHands(time, around?.handOf(window) ?? newHand());
let doing = '';
time.next = (t) => hands.next(t);
time.onGrown = () => hands.sheets();
time.onScroll = () => hands.look();
time.onLeave = (t) => around?.leaves(window, t);

const outer = around || window.parent === window ? undefined : window.parent.__jatraaPage;
const own = window.frameElement;
outer?.time.adopt(time, () => !!own?.isConnected && (own as HTMLIFrameElement).contentWindow === window);

// A page does not notice that it is inside of something. Some would hide, or leave.
for (const [name, value] of [['parent', window], ['frameElement', null]] as const) try { Object.defineProperty(window, name, { configurable: true, get: () => value, set() {} }); } catch { /* it may notice */ }

// --- Changing the page for one picture ---------------------------------------------------------
let worn: Array<() => void> = [];
let shown: Animation[] = [];
/** A change that sits above the page's own styles, starts none of its transitions and leaves no trace. */
const wear = (el: Element, style: Record<string, string>): Animation => {
  const keyframe = Object.fromEntries(Object.entries(style).map(([name, value]) => [name.startsWith('--') ? name : name === 'float' ? 'cssFloat' : name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), value]));
  const own = animate.call(el, [keyframe, keyframe], { duration: 1e9, fill: 'both' });
  time.own.add(own);
  return own;
};

function write(el: Element, text: string) {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const before = el.value;
    el.value = text;
    worn.push(() => { el.value = before; });
    return;
  }
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) if (node.data.trim()) nodes.push(node);
  if (!nodes.length) { const node = document.createTextNode(text); el.append(node); worn.push(() => node.remove()); return; }
  // An icon beside the words stays: only the words change.
  for (const [i, node] of nodes.entries()) { const before = node.data; const next = i ? '' : text; if (before === next) continue; node.data = next; worn.push(() => { if (node.data === next) node.data = before; }); }
}

const matrixOf = (style: CSSStyleDeclaration, width: number, height: number): { own: DOMMatrix; outer: DOMMatrix } => {
  const size = (text: string | undefined, whole: number) => (text?.endsWith('%') ? (parseFloat(text) / 100) * whole : parseFloat(text ?? '0') || 0);
  let outer = new DOMMatrix();
  if (style.translate && style.translate !== 'none') { const [x, y] = style.translate.split(' '); outer = outer.translate(size(x, width), size(y, height)); }
  if (style.rotate && style.rotate !== 'none') { const turn = /(-?[\d.e-]+)deg/.exec(style.rotate); if (turn && !/^[xy] /.test(style.rotate)) outer = outer.rotate(Number(turn[1])); }
  if (style.scale && style.scale !== 'none') { const [x = 1, y = x] = style.scale.split(' ').map(Number); outer = outer.scale(x, y); }
  return { own: new DOMMatrix(style.transform === 'none' ? undefined : style.transform), outer };
};

/** Moves an element from where the page has it, in the page's pixels, whatever the page has done to it and around it. */
function shift(el: Element, spot: Spot, move: Move) {
  const style = getComputedStyle(el);
  const change: Record<string, string> = {};
  const still = !move.x && !move.y && !move.rotation && !move.skew && move.scaleX === 1 && move.scaleY === 1;
  if (!still) {
    let around = new DOMMatrix();
    for (let up = el.parentElement; up; up = up.parentElement) { const s = getComputedStyle(up); if (s.transform === 'none' && s.translate === 'none' && s.rotate === 'none' && s.scale === 'none') continue; const { own, outer } = matrixOf(s, (up as HTMLElement).offsetWidth, (up as HTMLElement).offsetHeight); around = outer.multiply(own).multiply(around); }
    [around.e, around.f] = [0, 0];
    const [width, height] = el instanceof HTMLElement ? [el.offsetWidth, el.offsetHeight] : [spot.width, spot.height];
    const { own, outer } = matrixOf(style, width, height);
    const all = outer.multiply(own);
    const [ox = width / 2, oy = height / 2] = style.transformOrigin.split(' ').map(parseFloat);
    const linear = new DOMMatrix([all.a, all.b, all.c, all.d, 0, 0]);
    const mid = around.multiply(linear).transformPoint({ x: width / 2 - ox, y: height / 2 - oy });
    const shove = around.transformPoint({ x: all.e, y: all.f });
    // The point it turns around, on the page, before any of its own movement.
    const [px, py] = [spot.x + spot.width / 2 - mid.x - shove.x, spot.y + spot.height / 2 - mid.y - shove.y];
    const [ax, ay] = [spot.x + spot.width * move.anchorX, spot.y + spot.height * move.anchorY];
    const turn = new DOMMatrix().rotate(move.rotation).skewX(move.skew).scale(move.scaleX, move.scaleY);
    const to = turn.transformPoint({ x: px - ax, y: py - ay });
    const back = around.inverse();
    const by = back.transformPoint({ x: ax + move.x + to.x - px, y: ay + move.y + to.y - py });
    const inside = back.multiply(turn).multiply(around);
    [inside.e, inside.f] = [by.x, by.y];
    const result = outer.inverse().multiply(inside).multiply(outer).multiply(own);
    change.transform = `matrix(${[result.a, result.b, result.c, result.d, result.e, result.f].map((n) => n.toFixed(6)).join(', ')})`;
    if (style.display === 'inline' && !(el instanceof SVGElement)) change.display = 'inline-block';
  }
  if (move.opacity !== 1) change.opacity = String(Number(style.opacity) * move.opacity);
  if (move.blur > 0.02) change.filter = `${style.filter === 'none' ? '' : `${style.filter} `}blur(${(move.blur / 2).toFixed(3)}px)`;
  if (Object.keys(change).length) { const own = wear(el, change); worn.push(() => own.cancel()); }
}

/** Between two moments of the film as much as between what they show. Before the first and after the last it goes on at its usual speed. */
function showsAt(moments: Array<[at: number, shows: number]>, t: number): number {
  const i = moments.findIndex(([at]) => at > t);
  const [a, b] = [moments[i < 0 ? moments.length - 1 : Math.max(0, i - 1)]!, moments[i]];
  return !b || t < a[0] ? a[1] + t - a[0] : a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0] || 1);
}

const found = (id: string): Element[] => { const name = names.get(id); if (!name) return []; try { return find(name.select); } catch { return []; } };

const page: PageSide = {
  time,
  async begin(given) {
    page.change(given);
    await time.ready();
    const missing = document.querySelector<HTMLMetaElement>('meta[name="jatraa-missing"]')?.content;
    if (missing) time.remark({ kind: 'missing', text: `${location.pathname} cannot be opened: ${missing}` });
    return document.title;
  },
  change(given) {
    setup = given;
    names = new Map(given.named.map((n) => [n.id, n]));
    time.bends = given.named.flatMap(({ id, time: moments }) => (moments?.length ? [{ of: () => found(id), shows: (t: number) => showsAt(moments, t) }] : []));
    const next = JSON.stringify([given.acts, given.pointer]);
    if (next !== doing) { doing = next; hands.set(given.acts, given.pointer); }
    time.setSteps(given.steps);
    time.before(time.now());
  },
  async tell(next, width, height) {
    const other = JSON.stringify(next) !== JSON.stringify(values);
    if (other) hand(next);
    const sized = around?.fit(window, width, height);
    if (sized) time.stir();
    if (other || sized) await time.refresh();
  },
  named: found,
  dress(inside, lifted) {
    page.undress();
    const all = new Map([...names.keys()].map((id) => [id, found(id)]));
    for (const { id, text, style } of inside) for (const el of all.get(id) ?? []) {
      if (text !== undefined) write(el, text);
      if (style && Object.keys(style).length) { const own = wear(el, style); worn.push(() => own.cancel()); }
    }
    const up = new Set(lifted);
    const spots: Record<string, Spot[]> = {};
    const list: Lifted[] = [];
    // One element can have several names. What lies in it lies in the first of them.
    const known = new Map<Element, [string, number]>();
    for (const [id, els] of all) for (const [i, el] of els.entries()) if (!known.has(el)) known.set(el, [id, i]);
    for (const [id, els] of all) {
      spots[id] = els.map((el) => {
        const spot = spotOf(el, up.has(id));
        for (let one = el.assignedSlot ?? el.parentElement ?? (el.getRootNode() as ShadowRoot).host; one; one = one.assignedSlot ?? one.parentElement ?? (one.getRootNode() as ShadowRoot).host) { const name = known.get(one); if (name) { spot.in = name; break; } }
        if (names.get(id)!.split) { spot.glyphs = glyphsOf(el); spot.boxed = isBoxed(el); }
        return spot;
      });
      if (up.has(id)) for (const [index, el] of els.entries()) list.push({ id, index, el, spot: spots[id][index]! });
    }
    for (const { id, moves } of inside) if (moves) for (const [i, el] of (all.get(id) ?? []).entries()) { const move = moves[Math.min(i, moves.length - 1)]; if (move) shift(el, spots[id]![i]!, move); }
    const hand = hands.show(time.now(), known, (undo) => { worn.push(undo); });
    if (hand) spots[POINTER] = [hand];
    return { spots, lifted: list };
  },
  undress() {
    page.show(null, []);
    for (const back of worn.splice(0).reverse()) back();
  },
  show(only, hidden, part) {
    for (const own of shown.splice(0)) own.cancel();
    if (only) {
      for (const el of [document.documentElement, document.body]) if (el) shown.push(wear(el, { visibility: 'hidden', backgroundColor: 'transparent', backgroundImage: 'none' }));
      for (const el of only) {
        const painted = getComputedStyle(el).backgroundClip.includes('text');
        // Letters that are filled with a background keep it: it is their colour.
        const bare = part === 'text' ? { ...(painted ? {} : { backgroundColor: 'transparent', backgroundImage: 'none' }), borderColor: 'transparent', boxShadow: 'none', outlineColor: 'transparent', backdropFilter: 'none' } : part === 'box' ? { color: 'transparent', webkitTextFillColor: 'transparent', textShadow: 'none', textDecorationColor: 'transparent', ...(painted ? { backgroundImage: 'none' } : {}) } : {};
        shown.push(wear(el, { visibility: 'visible', ...bare }));
        if (part === 'box') for (const child of el.children) shown.push(wear(child, { visibility: 'hidden', opacity: '0' }));
      }
    }
    for (const el of hidden) shown.push(wear(el, { opacity: '0' }));
  },
  outline: (within) => outlineOf(within, (el) => [...names.keys()].find((id) => page.named(id).includes(el))),
  room: () => { const root = document.scrollingElement ?? document.documentElement; return [root.scrollWidth, root.scrollHeight]; },
};

if (around) { const start = around.startOf(window); if (start) time.startAt(start); if (around.setup) page.change(around.setup); }

Object.defineProperty(window, '__jatraaPage', { value: page, enumerable: false });
declare global { interface Window { __jatraaPage?: PageSide; jatraa: Jatraa } }
