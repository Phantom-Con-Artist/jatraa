import { easeAt, type Ease } from '../ease.ts';
import { AGAIN, lettersOf, PRESS, REST } from './acts.ts';
import { find, nameOf } from './find.ts';
import type { Act, Pointer, Pointing, Spot } from './talk.ts';
import type { PageTime } from './time.ts';

/**
 * Does in the page what a person would do: goes somewhere with the pointer, clicks, types, scrolls and
 * drags. The page gets the same events as from a mouse and a keyboard, at the moments the film says.
 * Nobody sees this page, so the browser gives it neither a pointer nor the focus: both are kept here.
 */

const MARKED = /:(hover|active|focus-visible|focus-within|focus)(?![\w-])/g;
const mark = (name: string) => `data-jatraa-${name}`;
const swap = (text: string): string => text.replace(MARKED, (_, name: string) => `[${mark(name)}]`);
/** What depends on the computer that draws: everywhere there is a mouse, and nobody asked for less movement. */
const evenly = (media: string): string => media
  .replace(/\((any-)?hover(:\s*hover)?\)|\((any-)?pointer(:\s*fine)?\)|\(prefers-reduced-motion:\s*no-preference\)/g, '(min-width: 0px)')
  .replace(/\((any-)?hover:\s*none\)|\((any-)?pointer:\s*(coarse|none)\)|\(prefers-reduced-motion(:\s*reduce)?\)/g, '(max-width: 0px)');

/** The longest and shortest time the pointer takes from one place to another, unless the film says how long. */
const [SLOWEST, FASTEST] = [1100, 260];
/** For so long after a click something goes on because of it. */
const AFTER = 900;
/** Mouse and hand: off quickly, then slowly up to it. */
const reach = (p: number): number => { const q = p ** 0.82; return q * q * q * (10 - 15 * q + 6 * q * q); };
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** What the pointer has done so far. It goes on when the page turns into another one. */
export interface Hand {
  x: number; y: number;
  /** When the button went down and came up the last time. */
  down: number; up: number;
  shape: string;
  clicks: Array<{ x: number; y: number; at: number; on: Element | null }>;
  /** The element it was on. */
  on: Element | null;
  /** When it last did something. */
  did: number;
  /** It has been somewhere. Before that, nothing knows of it unless it is seen. */
  placed: boolean;
  /** What it has done. That is not done again on the next page. */
  done: Set<string>;
}
export const newHand = (): Hand => ({ x: 0, y: 0, down: -Infinity, up: -Infinity, shape: 'arrow', clicks: [], on: null, placed: false, did: -Infinity, done: new Set() });

export interface Hands {
  set(acts: Act[], pointer: Pointer | null): void;
  /** At the beginning of every step. */
  step(t: number): void;
  /** Something moved under the pointer. */
  look(): void;
  /** From when on something moves by what is done here. */
  next(t: number): number;
  /** For one picture: where the pointer is, with the elements it belongs to, and the caret in a field that has the focus. */
  show(t: number, known: Map<Element, [id: string, index: number]>, worn: (undo: () => void) => void): Spot | null;
  /** Style sheets that came later. */
  sheets(): void;
}

interface Way { act: Act; from: [number, number]; left: Element | null; begin: number; arrive: number; start: number | null; bend: number }
interface Dragging { until: number; move(t: number): void; end(t: number): void }

export function takeHands(time: PageTime, hand: Hand): Hands {
  const w = window as any;
  let acts: Act[] = [];
  let pointer: Pointer | null = null;
  let timers: number[] = [];
  let ways: Way[] = [];
  /** Acts of typing that go on where the last one has clicked. */
  const staying = new Set<string>();
  let swipe: { from: [number, number]; to: [number, number]; at: number; length: number } | null = null;
  let wheel: { at: number; length: number; far: number; gone: number; ease?: Ease } | null = null;
  const lost = new Set<string>();
  // It was on something in the page before this one, and may have left that with the button down.
  hand.on = null;
  for (const one of hand.clicks) one.on = null;
  if (hand.down > hand.up) hand.up = hand.down + PRESS;

  // --- Style sheets: what is under the pointer and what has the focus is known by marks ---------------
  const known = new WeakMap<CSSStyleSheet, number>();
  const even = (rules: CSSRuleList) => {
    for (const rule of rules as unknown as CSSRule[]) {
      const { selectorText, media, cssRules, styleSheet } = rule as CSSRule & { selectorText?: string; media?: MediaList; cssRules?: CSSRuleList; styleSheet?: CSSStyleSheet };
      if (selectorText?.includes(':')) { const next = swap(selectorText); if (next !== selectorText) (rule as CSSStyleRule).selectorText = next; }
      if (media?.mediaText) { const next = evenly(media.mediaText); if (next !== media.mediaText) media.mediaText = next; }
      if (cssRules?.length) even(cssRules);
      if (styleSheet) sheet(styleSheet);
    }
  };
  const sheet = (one: CSSStyleSheet) => {
    try {
      const { cssRules } = one;
      if (known.get(one) === cssRules.length) return;
      if (one.media.mediaText) { const next = evenly(one.media.mediaText); if (next !== one.media.mediaText) one.media.mediaText = next; }
      even(cssRules);
      known.set(one, cssRules.length);
    } catch { /* a sheet that nobody may read stays as it is */ }
  };
  const sheets = () => { for (const root of [document, ...shadowsIn(document)]) for (const one of [...root.styleSheets, ...root.adoptedStyleSheets]) sheet(one as CSSStyleSheet); };
  const wrap = (owner: any, name: string, how: (real: any) => (this: any, ...args: any[]) => any) => { const real = owner?.[name]; if (typeof real === 'function') Object.defineProperty(owner, name, { configurable: true, writable: true, value: how(real) }); };
  wrap(CSSStyleSheet.prototype, 'insertRule', (real) => function (rule: string, ...rest) { return real.call(this, evenly(swap(rule)), ...rest); });
  for (const name of ['replace', 'replaceSync']) wrap(CSSStyleSheet.prototype, name, (real) => function (text: string) { return real.call(this, evenly(swap(text))); });
  wrap(w.CSSGroupingRule?.prototype, 'insertRule', (real) => function (rule: string, ...rest) { return real.call(this, evenly(swap(rule)), ...rest); });
  wrap(w, 'matchMedia', (real) => function (text: string) { return real.call(w, evenly(String(text))); });
  // Scripts ask for them too.
  for (const owner of [Element, Document, DocumentFragment]) for (const name of ['matches', 'closest', 'querySelector', 'querySelectorAll']) wrap(owner.prototype, name, (real) => function (select: string) { return real.call(this, String(select).includes(':') ? swap(String(select)) : select); });

  // --- The focus ------------------------------------------------------------------------------------------
  let focused: HTMLElement | null = null;
  let before = '';
  /** It was reached with the keyboard, or is something to write in. */
  const isField = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement => (el instanceof HTMLInputElement && !/^(button|submit|reset|checkbox|radio|file|image|range|color|hidden)$/.test(el.type)) || el instanceof HTMLTextAreaElement;
  const FOCUS = 'a[href], button, input:not([type=hidden]), select, textarea, summary, iframe, [tabindex], [contenteditable=""], [contenteditable=true]';
  const canFocus = (el: Element | null | undefined): el is HTMLElement => el instanceof HTMLElement && el.matches(FOCUS) && !(el as HTMLButtonElement).disabled && !el.closest('[inert]');
  const upwards = function* (el: Element | null): Generator<Element> { for (let one = el; one; one = one.assignedSlot ?? one.parentElement ?? (one.getRootNode() as ShadowRoot).host ?? null) yield one; };
  const setFocus = (el: HTMLElement | null, visible = false) => {
    const old = focused;
    if (old === el) return;
    if (old) { for (const name of ['focus', 'focus-visible']) old.removeAttribute(mark(name)); for (const one of upwards(old)) one.removeAttribute(mark('focus-within')); }
    if (el) { el.setAttribute(mark('focus'), ''); if (visible || isField(el) || el.isContentEditable) el.setAttribute(mark('focus-visible'), ''); for (const one of upwards(el)) one.setAttribute(mark('focus-within'), ''); }
    const send = (to: HTMLElement, type: string, bubbles: boolean, relatedTarget: HTMLElement | null) => to.dispatchEvent(new FocusEvent(type, { bubbles, composed: true, view: window, relatedTarget }));
    if (old && isField(old) && old.value !== before) old.dispatchEvent(new Event('change', { bubbles: true }));
    focused = el;
    before = el && isField(el) ? el.value : '';
    if (old?.isConnected) { send(old, 'blur', false, el); send(old, 'focusout', true, el); }
    if (el && focused === el) { send(el, 'focus', false, old); send(el, 'focusin', true, old); }
    time.deed();
  };
  /** The caret goes behind the last letter. */
  const caretTo = (el: HTMLElement) => { const place = getSelection(); place?.selectAllChildren(el); place?.collapseToEnd(); };
  /** From outside a shadow root, its host is what has the focus. */
  const activeIn = (root: Document | ShadowRoot): Element | null => { for (const one of upwards(focused?.isConnected ? focused : null)) if (one.getRootNode() === root) return one; return root instanceof Document ? root.body : null; };
  for (const owner of [Document.prototype, ShadowRoot.prototype]) Object.defineProperty(owner, 'activeElement', { configurable: true, get(this: Document | ShadowRoot) { return activeIn(this); } });
  for (const owner of [HTMLElement.prototype, SVGElement.prototype]) {
    Object.defineProperty(owner, 'focus', { configurable: true, writable: true, value(this: HTMLElement) { if (canFocus(this)) setFocus(this); } });
    Object.defineProperty(owner, 'blur', { configurable: true, writable: true, value(this: HTMLElement) { if (focused === this) setFocus(null); } });
  }
  // What a dialog has for that gets the focus when it opens.
  wrap(HTMLDialogElement.prototype, 'showModal', (real) => function (this: HTMLDialogElement) { real.call(this); const first = this.querySelector('[autofocus]') ?? this.querySelector(FOCUS); if (canFocus(first)) setFocus(first); });

  // --- The pointer ------------------------------------------------------------------------------------------
  let over: Element | null = null;
  let held: Element | null = null;
  let caught: Element | null = null;
  // Nobody may hold on to a pointer that the browser does not know.
  Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, writable: true, value(this: Element) { caught = this; } });
  Object.defineProperty(Element.prototype, 'releasePointerCapture', { configurable: true, writable: true, value(this: Element) { if (caught === this) caught = null; } });
  Object.defineProperty(Element.prototype, 'hasPointerCapture', { configurable: true, writable: true, value(this: Element) { return caught === this; } });
  const at = (x: number, y: number): Element | null => { let el = document.elementFromPoint(x, y); while (el?.shadowRoot) { const inner = el.shadowRoot.elementFromPoint(x, y); if (!inner || inner === el) break; el = inner; } return el; };
  const touch = () => pointer?.touch === true;
  const send = (to: Element, type: string, more: PointerEventInit = {}): boolean => {
    const quiet = /(enter|leave)$/.test(type);
    const init: PointerEventInit = { bubbles: !quiet, cancelable: !quiet, composed: true, view: window, clientX: hand.x, clientY: hand.y, screenX: hand.x, screenY: hand.y, button: 0, buttons: held ? 1 : 0, ...more };
    if (!type.startsWith('pointer')) return to.dispatchEvent(new MouseEvent(type, init));
    return to.dispatchEvent(new PointerEvent(type, { ...init, pointerId: 1, isPrimary: true, pointerType: touch() ? 'touch' : 'mouse', width: touch() ? 24 : 1, height: touch() ? 24 : 1, pressure: held ? 0.5 : 0 }));
  };
  const both = (to: Element, what: string, more?: PointerEventInit) => { const a = send(to, `pointer${what}`, more); return send(to, `mouse${what}`, more) && a; };
  const hover = (el: Element | null) => {
    if (el === over) return;
    const [old, now] = [new Set(upwards(over)), new Set(upwards(el))];
    const last = over;
    over = el;
    if (last?.isConnected) both(last, 'out', { relatedTarget: el });
    for (const one of old) if (!now.has(one)) { one.removeAttribute(mark('hover')); both(one, 'leave', { relatedTarget: el }); }
    if (!el) return;
    both(el, 'over', { relatedTarget: last });
    for (const one of [...now].reverse()) if (!old.has(one)) { if (!touch()) one.setAttribute(mark('hover'), ''); both(one, 'enter', { relatedTarget: last }); }
  };
  const moveTo = (x: number, y: number, target: Element | null = null) => {
    if (Math.abs(x - hand.x) < 0.01 && Math.abs(y - hand.y) < 0.01 && over) return;
    const [movementX, movementY] = [x - hand.x, y - hand.y];
    [hand.x, hand.y, hand.placed] = [x, y, true];
    const el = caught?.isConnected ? caught : target ?? at(x, y);
    if (!touch() || held) { hover(el); if (el) both(el, 'move', { movementX, movementY }); }
    hand.shape = el ? getComputedStyle(el).cursor : 'default';
    time.deed();
  };
  /** What is under it now may be something else than before, although it did not move. */
  const look = () => {
    if (!(hand.placed || (pointer && hand.done.size)) || touch() || caught) return;
    const el = at(hand.x, hand.y);
    if (el === over) return;
    hover(el);
    hand.shape = el ? getComputedStyle(el).cursor : 'default';
    if (hand.on && !(el && hand.on.contains(el))) hand.on = null;
  };
  const shapeOf = (cursor: string, el: Element | null): string => (cursor === 'auto' ? (isField(el) || (el as HTMLElement | null)?.isContentEditable ? 'text' : 'arrow') : /pointer/.test(cursor) ? 'hand' : /text/.test(cursor) ? 'text' : /grabbing/.test(cursor) ? 'grabbing' : /grab/.test(cursor) ? 'grab' : cursor === 'none' ? 'none' : /resize|col-|row-/.test(cursor) ? cursor.replace(/^.* /, '') : 'arrow');

  /** Something has to be done where nothing is. That is the film's mistake, and it is told with what there would be. */
  const missing = (act: Act, select: string) => {
    if (lost.has(act.id)) return;
    lost.add(act.id);
    const there = [...new Set(find('role=button').concat(find('role=link'), find('role=textbox')).filter(seen).map((el) => nameOf(el).slice(0, 40)).filter(Boolean))].slice(0, 8);
    time.remark({ kind: 'act', where: act.id, text: `nothing in the page fits ${JSON.stringify(select)} at ${Math.round(act.at)} ms${there.length ? `. There are: ${there.map((name) => `“${name}”`).join(', ')}` : ''}` });
  };
  const seen = (el: Element): boolean => { const { width, height } = el.getBoundingClientRect(); return width > 0 && height > 0 && getComputedStyle(el).visibility === 'visible' && !el.closest('[inert]'); };
  const lookFor = (select: string): Element | null => { let all: Element[] = []; try { all = find(select); } catch { /* it is told as missing */ } return all.find(seen) ?? null; };
  /** The point where something is done: on an element, from its middle, or on the page, from the middle of that. */
  const placeOf = (act: Act, select = act.on, x = act.x ?? 0, y = act.y ?? 0): { el: Element | null; x: number; y: number } | null => {
    if (!select) return act.x === undefined && act.y === undefined ? { el: null, x: hand.x, y: hand.y } : { el: null, x: innerWidth / 2 + x, y: innerHeight / 2 + y };
    const el = lookFor(select);
    if (!el) return null;
    const box = el.getBoundingClientRect();
    // Nobody clicks into the middle of a wide field.
    const middle = isField(el) ? Math.min(box.width / 2, 110) : box.width / 2;
    return { el, x: box.left + middle + x, y: box.top + box.height / 2 + y };
  };

  // --- On the way ----------------------------------------------------------------------------------------------
  const lengthOf = (way: Way, to: { x: number; y: number }): number => { const far = Math.hypot(to.x - way.from[0], to.y - way.from[1]); return far < 1 ? 0 : way.act.go !== undefined ? way.act.go : Math.min(SLOWEST, FASTEST + far * 0.34) / (pointer?.pace ?? 1); };
  const follow = (way: Way, t: number) => {
    const to = placeOf(way.act);
    if (!to) return;
    if (way.start === null) {
      const start = Math.max(way.begin, way.arrive - lengthOf(way, to));
      if (t < start - 1e-3) return;
      way.start = start;
    }
    if (touch() && !held) return; // a finger comes down where it is needed
    moveTo(...pointOf(way, to, t));
  };
  /** Where it is on its way at a moment. */
  const pointOf = ({ from, start, arrive, bend: side }: Way, to: { x: number; y: number }, t: number): [number, number] => {
    const share = reach(arrive > start! ? clamp((t - start!) / (arrive - start!)) : 1);
    const [dx, dy] = [to.x - from[0], to.y - from[1]];
    const bend = Math.sin(Math.PI * share) * side;
    return [from[0] + dx * share - dy * bend, from[1] + dy * share + dx * bend];
  };
  /** How fast it goes at a moment, in pixels a millisecond. What holds something is as sharp as that. */
  const paceAt = (t: number): [number, number] => {
    const way = dragging || swipe ? null : wayNow(t);
    const to = way && way.start !== null && t > way.start && t < way.arrive ? placeOf(way.act) : null;
    if (!to) return [0, 0];
    const [[ax, ay], [bx, by]] = [pointOf(way!, to, t - 1), pointOf(way!, to, t + 1)];
    return [(bx - ax) / 2, (by - ay) / 2];
  };
  const swipeAt = ({ from, to, at, length }: NonNullable<typeof swipe>, t: number): [number, number] => { const p = clamp((t - at) / Math.max(1, length)); return [from[0] + (to[0] - from[0]) * p, from[1] + (to[1] - from[1]) * p]; };
  const wayNow = (t: number): Way | null => ways.find((way) => t >= way.begin - 1e-3 && t < way.arrive + 1e-3) ?? null;
  /** Straight to where it has to be now. */
  const settle = (act: Act): { el: Element | null; x: number; y: number } | null => {
    const to = placeOf(act);
    if (!to) { missing(act, act.on!); return null; }
    if (to.el && (to.x < 0 || to.y < 0 || to.x > innerWidth || to.y > innerHeight)) {
      time.remark({ kind: 'act', where: act.id, text: `${JSON.stringify(act.on)} is outside of what can be seen of the page at ${Math.round(act.at)} ms. Scroll to it before: {"type": "act", "do": "scroll", "to": ${JSON.stringify(act.on)}, "at": ${Math.max(0, Math.round(act.at - 1300))}}` });
    }
    const top = at(to.x, to.y);
    if (to.el && top && !to.el.contains(top) && !top.contains(to.el) && !(to.el as HTMLInputElement).labels?.length && !lost.has(`${act.id} covered`)) {
      lost.add(`${act.id} covered`);
      time.remark({ kind: 'note', where: act.id, text: `${JSON.stringify(act.on)} is covered by ${top.localName}${top.id ? `#${top.id}` : top.classList[0] ? `.${top.classList[0]}` : ''} at ${Math.round(act.at)} ms` });
    }
    const el = to.el && top && to.el.contains(top) ? top : to.el ?? top;
    moveTo(to.x, to.y, el);
    hand.on = to.el;
    return { ...to, el };
  };

  // --- The button --------------------------------------------------------------------------------------------------
  const press = (el: Element, count: number, t: number) => {
    held = el;
    hand.down = t;
    hand.clicks = [...hand.clicks.filter((one) => t - one.at < 2000), { x: hand.x, y: hand.y, at: t, on: el }];
    if (touch()) hover(el);
    const go = both(el, 'down', { detail: count, buttons: 1 });
    for (const one of upwards(el)) one.setAttribute(mark('active'), '');
    if (!go) return;
    const target = [...upwards(el)].find(canFocus) ?? null;
    const labelled = target ? null : el.closest('label')?.control;
    if (!labelled) setFocus(target); else if (isField(labelled)) setFocus(labelled);
    if (isField(target)) try { target.setSelectionRange(target.value.length, target.value.length); } catch { /* an address or a number has no place for a caret */ }
    if (target?.isContentEditable) { const spot = document.caretPositionFromPoint?.(hand.x, hand.y); if (spot && target.contains(spot.offsetNode)) getSelection()?.collapse(spot.offsetNode, spot.offset); else caretTo(target); }
  };
  const release = (count: number, t: number, click = true) => {
    const el = held;
    held = null;
    hand.up = t;
    for (const one of document.querySelectorAll(`[${mark('active')}]`)) one.removeAttribute(mark('active'));
    if (!el) return;
    const to = caught?.isConnected ? caught : at(hand.x, hand.y) ?? el;
    both(to, 'up', { detail: count });
    caught = null;
    if (click && el.isConnected) {
      // A click belongs to what was under it both times.
      const common = to === el || el.contains(to) ? el : [...upwards(el)].find((one) => one.contains(to)) ?? el;
      send(common, 'click', { detail: count });
      if (count === 2) send(common, 'dblclick', { detail: 2 });
    }
    if (touch()) hover(null);
    time.deed();
  };

  // --- The keyboard ---------------------------------------------------------------------------------------------------
  const NAMES: Record<string, [key: string, code: string, number: number]> = { enter: ['Enter', 'Enter', 13], return: ['Enter', 'Enter', 13], escape: ['Escape', 'Escape', 27], esc: ['Escape', 'Escape', 27], tab: ['Tab', 'Tab', 9], space: [' ', 'Space', 32], backspace: ['Backspace', 'Backspace', 8], delete: ['Delete', 'Delete', 46], up: ['ArrowUp', 'ArrowUp', 38], down: ['ArrowDown', 'ArrowDown', 40], left: ['ArrowLeft', 'ArrowLeft', 37], right: ['ArrowRight', 'ArrowRight', 39], home: ['Home', 'Home', 36], end: ['End', 'End', 35], pageup: ['PageUp', 'PageUp', 33], pagedown: ['PageDown', 'PageDown', 34] };
  const keyOf = (name: string): [string, string, number] => { const low = name.toLowerCase().replace(/^arrow/, ''); return NAMES[low] ?? (/^f\d+$/.test(low) ? [name.toUpperCase(), name.toUpperCase(), 111 + Number(low.slice(1))] : [name, /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : /^\d$/.test(name) ? `Digit${name}` : '', name.toUpperCase().charCodeAt(0)]); };
  const NATIVE = { input: Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!, area: Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')! };
  /** As if somebody had typed it. Frameworks look at the element's own value, so it is set below them. */
  const write = (el: HTMLInputElement | HTMLTextAreaElement, put: string, inputType: string) => {
    const [value, whole] = [el.value, el.value.length];
    let [from, to] = [whole, whole];
    try { if (el.selectionStart !== null) [from, to] = [el.selectionStart, el.selectionEnd!]; } catch { /* no caret in it */ }
    if (inputType === 'deleteContentBackward' && from === to) from = Math.max(0, from - 1);
    if (!el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, composed: true, data: put || null, inputType }))) return;
    (el instanceof HTMLTextAreaElement ? NATIVE.area : NATIVE.input).set!.call(el, value.slice(0, from) + put + value.slice(to));
    try { el.setSelectionRange(from + put.length, from + put.length); } catch { /* no caret in it */ }
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: put || null, inputType }));
  };
  const strike = (name: string, mods: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {}) => {
    // Meta+K is the key k. Only Shift makes it a capital letter.
    const [key, code, number] = keyOf(name.length === 1 && (mods.ctrlKey || mods.metaKey || mods.altKey) ? (mods.shiftKey ? name.toUpperCase() : name.toLowerCase()) : name);
    const el = (focused?.isConnected ? focused : null) ?? document.body;
    const say = (type: string) => el.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode: number, which: number, bubbles: true, cancelable: true, composed: true, view: window, ...mods } as KeyboardEventInit));
    const plain = !mods.ctrlKey && !mods.metaKey && !mods.altKey;
    const go = say('keydown');
    if (go && plain && (key.length === 1 || key === 'Enter')) say('keypress');
    if (go) {
      if (isField(el)) {
        if (key.length === 1 && plain) write(el, key, 'insertText'); else if (key === 'Backspace') write(el, '', 'deleteContentBackward'); else if (key.toLowerCase() === 'a' && !plain) try { el.select(); } catch { /* nothing to choose */ }
        if (key === 'Enter') { if (el instanceof HTMLTextAreaElement) write(el, '\n', 'insertLineBreak'); else { if (el.value !== before) { before = el.value; el.dispatchEvent(new Event('change', { bubbles: true })); } if (el.form) { const button = el.form.querySelector<HTMLElement>('button:not([type]), [type=submit]'); if (button) send(button, 'click'); else el.form.requestSubmit(); } } }
      } else if (el.isContentEditable) {
        if (!el.contains(getSelection()?.focusNode ?? null)) caretTo(el);
        if (key.length === 1 && plain) document.execCommand('insertText', false, key); else if (key === 'Enter') document.execCommand('insertParagraph'); else if (key === 'Backspace') document.execCommand('delete'); else if (key.toLowerCase() === 'a' && !plain) getSelection()?.selectAllChildren(el);
      } else if ((key === 'Enter' && el.matches('a[href], button, summary, [type=button], [type=submit]')) || (key === ' ' && el.matches('button, summary, input'))) send(el, 'click');
      if (key === 'Tab') { const all = [...document.querySelectorAll<HTMLElement>(FOCUS)].filter((one) => canFocus(one) && one.tabIndex >= 0 && seen(one)); const i = focused ? all.indexOf(focused) : -1; setFocus(all[(i + (mods.shiftKey ? -1 : 1) + all.length) % all.length] ?? null, true); }
      if (key === 'Escape') { const open = [...document.querySelectorAll<HTMLElement>('dialog[open], [popover]:popover-open')].at(-1); if (open instanceof HTMLDialogElement) { if (open.dispatchEvent(new Event('cancel', { cancelable: true }))) open.close(); } else open?.hidePopover(); }
    }
    ((focused?.isConnected ? focused : null) ?? document.body).dispatchEvent(new KeyboardEvent('keyup', { key, code, keyCode: number, which: number, bubbles: true, cancelable: true, composed: true, view: window, ...mods } as KeyboardEventInit));
    typed = time.now();
    time.deed();
  };
  let typed = -Infinity;

  // --- What is done -----------------------------------------------------------------------------------------------------
  // What has begun is brought to its end, whatever the film says about later on.
  const plan = (t: number, what: () => void) => { time.at(t, () => { what(); time.stir(); }); };
  const scrollerOf = (el: Element | null): Element => { for (const one of upwards(el)) if (one !== document.body && one !== document.documentElement && (one.scrollHeight > one.clientHeight + 1 || one.scrollWidth > one.clientWidth + 1) && /auto|scroll|overlay/.test(`${getComputedStyle(one).overflowX} ${getComputedStyle(one).overflowY}`)) return one; return document.scrollingElement ?? document.documentElement; };
  const scroll = (act: Act) => {
    const to = String(act.to ?? 'end').trim();
    const first = act.on ? lookFor(act.on) : null;
    if (act.on && !first) { missing(act, act.on); return; }
    const number = /^([+-]?)(\d+(?:\.\d+)?)(px|%)?$/.exec(to);
    const goal = !number && !/^(start|end|top|bottom)$/.test(to) ? lookFor(to) : null;
    if (!number && !goal && !/^(start|end|top|bottom)$/.test(to)) { missing(act, to); return; }
    const box = scrollerOf(first ?? goal?.parentElement ?? null);
    const root = box === (document.scrollingElement ?? document.documentElement);
    const view = root ? { left: 0, top: 0, width: innerWidth, height: innerHeight } : box.getBoundingClientRect();
    const across = !root && box.scrollHeight <= box.clientHeight + 1;
    const [now, most, size] = across ? [box.scrollLeft, box.scrollWidth - box.clientWidth, view.width] : [box.scrollTop, box.scrollHeight - (root ? innerHeight : box.clientHeight), view.height];
    let want = 0;
    if (number) { const far = number[3] === '%' ? (Number(number[2]) / 100) * (number[1] ? size : most) : Number(number[2]); want = number[1] ? now + (number[1] === '-' ? -far : far) : far; } else if (goal) {
      const it = goal.getBoundingClientRect();
      const [begin, long] = across ? [it.left - view.left, it.width] : [it.top - view.top, it.height];
      // It comes to the middle of the view. What is too large for that begins near the top, and what fills all of it, at the top. The page may have its own idea of that.
      const own = parseFloat(getComputedStyle(goal)[across ? 'scrollMarginLeft' : 'scrollMarginTop']) || 0;
      want = now + begin - (own || (long < size * 0.8 ? (size - long) / 2 : long < size * 0.95 || long > size * 1.05 ? Math.min(size * 0.08, 64) : 0));
    } else want = /start|top/.test(to) ? 0 : most;
    const length = act.length;
    // Some pages do not let the browser scroll. They listen to the wheel and move everything themselves.
    if (most < 1 && !across) { wheel = { at: act.at, length, far: goal || number ? want - now : 3 * size, gone: 0, ease: act.ease as Ease | undefined }; return; }
    want = Math.max(0, Math.min(most, want));
    if (touch()) { const far = Math.max(-size * 0.5, Math.min(size * 0.5, want - now)); const [cx, cy] = [view.left + view.width / 2 + (act.x ?? 0), view.top + view.height / 2 + (act.y ?? 0)]; swipe = { at: act.at, length, from: across ? [cx + far / 2, cy] : [cx, cy + far / 2], to: across ? [cx - far / 2, cy] : [cx, cy - far / 2] }; [hand.x, hand.y] = swipe.from; hand.down = act.at; hand.up = act.at + length; }
    time.scroll(box, across ? { left: want } : { top: want }, length, (p) => easeAt((act.ease as Ease | undefined) ?? 'travel', p, length / 1000));
  };
  const choose = (act: Act, el: Element) => {
    const list = el instanceof HTMLSelectElement ? el : el.querySelector('select');
    const wanted = String(act.to ?? '').trim().toLowerCase();
    const option = [...(list?.options ?? [])].find((one) => one.value.toLowerCase() === wanted || one.label.trim().toLowerCase() === wanted) ?? [...(list?.options ?? [])].find((one) => one.label.toLowerCase().includes(wanted));
    if (!list || !option) { time.remark({ kind: 'act', where: act.id, text: list ? `there is no ${JSON.stringify(act.to)} in this list. There are: ${[...list.options].slice(0, 10).map((o) => `“${o.label.trim()}”`).join(', ')}` : `${JSON.stringify(act.on)} is not a list to choose from. For a menu made of other elements, click it and then click the entry` }); return; }
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(list, option.value);
    for (const type of ['input', 'change']) list.dispatchEvent(new Event(type, { bubbles: true }));
    time.deed();
  };
  /** From one place to another with the button down. */
  const drag = (act: Act) => {
    const from = settle(act);
    if (!from?.el) return;
    const start: [number, number] = [hand.x, hand.y];
    const carried = from.el.closest<HTMLElement>('[draggable=true]');
    const range = from.el instanceof HTMLInputElement && from.el.type === 'range' ? from.el : null;
    press(from.el, 1, act.at);
    const data = carried ? new DataTransfer() : null;
    let under: Element | null = null;
    const tell = (to: Element, type: string) => to.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: data, clientX: hand.x, clientY: hand.y, view: window }));
    let begun = false;
    const goal = (): [number, number] | null => {
      const by = /^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)$/.exec(String(act.to ?? ''));
      if (by) return [start[0] + Number(by[1]), start[1] + Number(by[2])];
      const to = placeOf(act, String(act.to ?? ''), 0, 0);
      return to?.el ? [to.x, to.y] : null;
    };
    if (!goal()) { missing(act, String(act.to ?? '')); release(1, act.at, false); return; }
    dragging = {
      until: act.at + act.length,
      move(t) {
        const to = goal();
        if (!to) return;
        const share = easeAt((act.ease as Ease | undefined) ?? 'travel', clamp((t - act.at) / Math.max(1, act.length)), act.length / 1000);
        moveTo(start[0] + (to[0] - start[0]) * share, start[1] + (to[1] - start[1]) * share);
        if (range) { const box = range.getBoundingClientRect(); const [min, max, step] = [Number(range.min || 0), Number(range.max || 100), Number(range.step) || 1]; const value = Math.round((clamp((hand.x - box.left - 8) / Math.max(1, box.width - 16)) * (max - min)) / step) * step + min; if (String(value) !== range.value) { NATIVE.input.set!.call(range, String(value)); range.dispatchEvent(new Event('input', { bubbles: true })); } }
        if (!carried || !data) return;
        if (!begun) { begun = true; tell(carried, 'dragstart'); }
        tell(carried, 'drag');
        const now = at(hand.x, hand.y);
        if (now !== under) { if (now) tell(now, 'dragenter'); if (under?.isConnected) tell(under, 'dragleave'); under = now; }
        if (now) tell(now, 'dragover');
      },
      end(t) {
        if (carried && begun) { if (under) tell(under, 'drop'); tell(carried, 'dragend'); }
        if (range) range.dispatchEvent(new Event('change', { bubbles: true }));
        release(1, t, false);
      },
    };
  };
  let dragging: Dragging | null = null;

  const DO: Record<string, (act: Act) => void> = {
    hover: (act) => { settle(act); },
    click: (act) => {
      for (let n = 1; n <= (act.count ?? 1); n++) {
        const t = act.at + (n - 1) * AGAIN;
        const go = () => { const to = settle(act); if (to?.el) { press(to.el, n, t); plan(t + PRESS, () => release(n, t + PRESS)); } };
        if (n === 1) go(); else plan(t, go);
      }
    },
    choose: (act) => { const to = settle(act); if (!to?.el) return; press(to.el, 1, act.at); plan(act.at + PRESS, () => { release(1, act.at + PRESS); choose(act, to.el!); }); },
    type: (act) => {
      // Whoever has clicked into a field goes on there, wherever in it the pointer lies.
      if (act.on && !(staying.has(act.id) && focused && lookFor(act.on)?.contains(focused))) { const to = settle(act); if (!to?.el) return; if (!focused || !to.el.contains(focused)) { press(to.el, 1, act.at); plan(act.at + PRESS, () => release(1, act.at + PRESS)); } }
      for (const [t, letter] of lettersOf(act)) plan(act.at + t, () => {
        if (!focused?.isConnected) { if (!lost.has(act.id)) { lost.add(act.id); time.remark({ kind: 'act', where: act.id, text: `nothing has the focus at ${Math.round(act.at)} ms, so the words go nowhere. Say into which field with "on"` }); } return; }
        strike(letter === '\n' ? 'Enter' : letter === '\t' ? 'Tab' : letter === '\b' ? 'Backspace' : letter, { shiftKey: letter !== letter.toLowerCase() });
      });
    },
    press: (act) => {
      if (act.on) { const el = lookFor(act.on); if (!el) { missing(act, act.on); return; } const target = canFocus(el) ? el : el.querySelector<HTMLElement>(FOCUS); if (target) setFocus(target, true); }
      const parts = String(act.key ?? '').split(/\+(?=.)/);
      const mods = parts.slice(0, -1).map((m) => m.toLowerCase());
      const all = { ctrlKey: mods.includes('ctrl') || mods.includes('control'), metaKey: mods.includes('meta') || mods.includes('cmd') || mods.includes('command'), altKey: mods.includes('alt') || mods.includes('option'), shiftKey: mods.includes('shift') };
      for (let n = 0; n < (act.count ?? 1); n++) { const go = () => strike(parts.at(-1)!, all); if (n) plan(act.at + n * 120, go); else go(); }
    },
    scroll, drag,
  };

  // --- The caret --------------------------------------------------------------------------------------------------------
  let caret: HTMLElement | null = null;
  const writer = () => document.createElement('canvas').getContext('2d')!;
  let pen: CanvasRenderingContext2D | null = null;
  const caretAt = (el: HTMLElement): { x: number; y: number; height: number } | null => {
    const style = getComputedStyle(el);
    if (el.isContentEditable) {
      const range = getSelection()?.rangeCount ? getSelection()!.getRangeAt(0).cloneRange() : null;
      if (!range || !el.contains(range.endContainer)) return null;
      const box = range.getClientRects()[0] ?? null;
      if (box) return { x: box.right, y: box.top, height: box.height };
      const own = el.getBoundingClientRect();
      return { x: own.left + parseFloat(style.paddingLeft), y: own.top + parseFloat(style.paddingTop), height: parseFloat(style.fontSize) * 1.25 };
    }
    if (!isField(el)) return null;
    const box = el.getBoundingClientRect();
    const scale = el.offsetWidth ? box.width / el.offsetWidth : 1;
    const px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
    pen ??= writer();
    pen.font = style.font;
    pen.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    const written = el.value.slice(0, (() => { try { return el.selectionEnd ?? undefined; } catch { return undefined; } })());
    const lines = el instanceof HTMLTextAreaElement ? written.split('\n') : [el.type === 'password' ? '•'.repeat(written.length) : written];
    const size = px('font-size');
    const [left, right, top] = [px('border-left-width') + px('padding-left'), px('border-right-width') + px('padding-right'), px('border-top-width') + px('padding-top')];
    const line = px('line-height') || size * 1.2;
    const width = pen.measureText(lines.at(-1)!).width;
    const room = el.offsetWidth - left - right;
    const start = /center/.test(style.textAlign) ? Math.max(0, (room - width) / 2) : /right|end/.test(style.textAlign) ? Math.max(0, room - width) : 0;
    const high = size * 1.2;
    const y = el instanceof HTMLTextAreaElement ? top + (lines.length - 1) * line + (line - high) / 2 - el.scrollTop : (el.offsetHeight - high) / 2;
    return { x: box.left + Math.min(left + start + width - el.scrollLeft, left + room) * scale, y: box.top + y * scale, height: high * scale };
  };
  /** It blinks, but not while somebody is typing. */
  const BLINK = 530;
  const lit = (t: number) => { const since = t - Math.max(typed, hand.down); return !(since >= 0) || Math.floor(since / BLINK) % 2 === 0; };
  const wants = () => !!focused?.isConnected && (isField(focused) || focused.isContentEditable) && acts.some((act) => act.at <= time.now() + 1e-3);
  const showCaret = (t: number, worn: (undo: () => void) => void) => {
    if (!wants() || !lit(t)) return;
    const place = caretAt(focused!);
    if (!place) return;
    const line = (caret ??= document.createElement('i'));
    const { caretColor, color } = getComputedStyle(focused!);
    line.style.cssText = `all:initial;visibility:inherit;position:fixed;pointer-events:none;z-index:2147483647;left:0;top:0;width:${Math.max(1, place.height / 18).toFixed(2)}px;height:${place.height.toFixed(2)}px;background:${caretColor === 'auto' ? color : caretColor}`;
    // Beside the field, so that it goes along when the film moves what the field is in.
    (focused!.parentElement ?? document.documentElement).append(line);
    const now = line.getBoundingClientRect();
    const scale = now.height ? now.height / place.height : 1;
    line.style.left = `${((place.x - now.left) / scale).toFixed(2)}px`;
    line.style.top = `${((place.y - now.top) / scale).toFixed(2)}px`;
    if (Math.abs(scale - 1) > 1e-3) { line.style.width = `${Math.max(1, place.height / 18) / scale}px`; line.style.height = `${place.height / scale}px`; }
    worn(() => line.remove());
  };

  const hands: Hands = {
    set(next, given) {
      for (const id of timers) time.drop(id);
      timers = [];
      const begun = new Map(ways.map((way) => [JSON.stringify([way.act, way.begin, way.arrive]), way]));
      const waits = !hand.done.size && !ways.some((way) => way.start !== null);
      ways = [];
      [acts, pointer] = [[...next].sort((a, b) => a.at - b.at), given];
      if (waits) { const { startX = 0.7, startY = 0.8 } = given ?? {}; [hand.x, hand.y] = [innerWidth * startX, innerHeight * startY]; }
      const now = time.now();
      let free = -Infinity;
      staying.clear();
      let last: Act | null = null;
      for (const act of acts) {
        const name = JSON.stringify(act);
        const ahead = act.at >= now - 1e-3 && !hand.done.has(name);
        const rests = act.do === 'hover' ? 0 : REST;
        const goes = act.do !== 'press' && act.do !== 'scroll' && (!!act.on || act.x !== undefined || act.y !== undefined);
        if (act.do === 'type' && act.on && act.x === undefined && act.y === undefined && last?.on === act.on && ['click', 'type'].includes(last.do)) staying.add(act.id);
        if (goes) last = act;
        if (goes && ahead && !staying.has(act.id)) {
          const arrive = Math.max(free, act.at - rests);
          const begin = Math.max(free, arrive - (act.go ?? SLOWEST / (given?.pace ?? 1)));
          ways.push(begun.get(JSON.stringify([act, begin, arrive])) ?? { act, from: [NaN, NaN], left: null, begin, arrive, start: null, bend: given?.bend ?? 0.06 });
        }
        if (ahead) timers.push(time.at(act.at, () => { hand.done.add(name); hand.did = act.at; DO[act.do]?.(act); time.stir(); }));
        free = act.at + (act.do === 'click' || act.do === 'choose' ? PRESS + ((act.count ?? 1) - 1) * AGAIN : act.do === 'type' || act.do === 'drag' ? act.length : 0);
      }
    },
    step(t) {
      if (dragging) { const now = dragging; now.move(t); if (t >= now.until - 1e-3) { dragging = null; now.end(t); time.stir(); } }
      const way = wayNow(t);
      if (way) { if (Number.isNaN(way.from[0])) { way.from = [hand.x, hand.y]; way.left = hand.on; } follow(way, t); }
      if (wheel) {
        const { at: from, length, far, ease } = wheel;
        const deltaY = far * easeAt(ease ?? 'travel', clamp((t - from) / Math.max(1, length)), length / 1000) - wheel.gone;
        wheel.gone += deltaY;
        if (Math.abs(deltaY) > 1e-3) (at(hand.x, hand.y) ?? document.body).dispatchEvent(new WheelEvent('wheel', { deltaY, clientX: hand.x, clientY: hand.y, bubbles: true, cancelable: true, composed: true, view: window }));
        if (t >= from + length) wheel = null;
        time.deed();
      }
      if (swipe) { [hand.x, hand.y] = swipeAt(swipe, t); if (t >= swipe.at + swipe.length) swipe = null; }
      if (hand.on && !hand.on.isConnected) hand.on = null;
      // For a while after a click every step counts, and what it opened may lie under the pointer.
      if ((way?.start ?? null) === null && t - hand.down < AFTER) look();
    },
    look,
    next(t) {
      if (dragging || swipe || wheel) return t;
      let soon = Infinity;
      const way = ways.find((one) => one.arrive > t + 1e-3);
      if (way) { const to = way.start === null && t >= way.begin - 1e-3 && !Number.isNaN(way.from[0]) ? placeOf(way.act) : null; soon = way.start !== null ? t : t < way.begin - 1e-3 ? way.begin : to ? Math.max(t, way.arrive - lengthOf(way, to)) : t; }
      // Its button comes up again, and a ring spreads.
      if (t - hand.down < AFTER || t - hand.up < 200) soon = t;
      if (wants()) soon = Math.min(soon, t + BLINK - ((t - Math.max(typed, hand.down)) % BLINK));
      return soon;
    },
    show(t, names, worn) {
      showCaret(t, worn);
      if (!pointer) return null;
      const way = wayNow(t);
      const share = way && way.start !== null && way.arrive > way.start ? reach(clamp((t - way.start) / (way.arrive - way.start))) : way ? 0 : 1;
      const own = (el: Element | null, much: number): Array<[string, number, number]> => { if (much < 1e-3) return []; for (const one of upwards(el)) { const name = names.get(one); if (name) return [[...name, much]]; } return []; };
      const target = way && share > 0 ? placeOf(way.act)?.el ?? null : null;
      const pressing = hand.down > hand.up ? clamp((t - hand.down) / 70) : hand.up === -Infinity ? 0 : 1 - clamp((t - hand.up) / 150);
      const pointing: Pointing = {
        press: Number((touch() && swipe ? 1 : pressing).toFixed(4)),
        shape: touch() ? 'touch' : shapeOf(hand.shape, over),
        // A finger is only there when it touches.
        near: touch() ? Math.max(swipe || hand.down > hand.up ? 1 : 1 - clamp((t - hand.up) / 220), ...acts.filter((act) => ['click', 'type', 'drag', 'choose', 'scroll'].includes(act.do)).map((act) => (t <= act.at ? 1 - clamp((act.at - t) / 160) : 0))) : 1,
        speed: paceAt(t),
        clicks: hand.clicks.filter((one) => t >= one.at && t - one.at < AFTER).map((one) => ({ x: one.x, y: one.y, ago: t - one.at, on: own(one.on, 1) })),
        on: way ? [...own(target, share), ...own(way.left, 1 - share)] : own(hand.on, 1),
      };
      // Where a finger comes down next is where it is, long before it does.
      const soon = touch() && !swipe && !(hand.down > hand.up) && t - hand.up > 220 ? acts.find((act) => act.at > t && ['click', 'type', 'drag', 'choose'].includes(act.do)) : null;
      const { x, y } = (soon && placeOf(soon)) ?? hand;
      return { x, y, width: 0, height: 0, ink: [x, y, x, y], opacity: pointing.shape === 'none' ? 0 : 1, pointing };
    },
    sheets,
  };
  return hands;
}

/** Every shadow root in the page. */
const shadowsIn = (root: Document | ShadowRoot): ShadowRoot[] => [...root.querySelectorAll('*')].flatMap((el) => (el.shadowRoot ? [el.shadowRoot, ...shadowsIn(el.shadowRoot)] : []));
