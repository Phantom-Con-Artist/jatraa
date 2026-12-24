import type { Spot } from './talk.ts';

/** Finding and measuring elements, in the page itself. */

const ROLES: Record<string, string> = {
  button: 'button, [role=button], input[type=button], input[type=submit], input[type=reset], summary', link: 'a[href], [role=link]', heading: 'h1, h2, h3, h4, h5, h6, [role=heading]', textbox: 'input:not([type]), input[type=text], input[type=email], input[type=search], input[type=url], input[type=tel], input[type=password], input[type=number], textarea, [role=textbox], [role=searchbox], [contenteditable=""], [contenteditable=true]',
  checkbox: 'input[type=checkbox], [role=checkbox]', radio: 'input[type=radio], [role=radio]', switch: '[role=switch]', tab: '[role=tab]', menuitem: '[role=menuitem]', option: 'option, [role=option]', combobox: 'select, [role=combobox]', slider: 'input[type=range], [role=slider]',
  img: 'img, svg, [role=img]', image: 'img, svg, [role=img]', list: 'ul, ol, [role=list]', listitem: 'li, [role=listitem]', table: 'table, [role=table]', row: 'tr, [role=row]', cell: 'td, [role=cell]', dialog: 'dialog, [role=dialog]', navigation: 'nav, [role=navigation]', main: 'main, [role=main]', banner: 'header, [role=banner]', contentinfo: 'footer, [role=contentinfo]', region: 'section[aria-label], section[aria-labelledby], [role=region]', form: 'form, [role=form]', article: 'article, [role=article]',
};
const words = (text: string | null | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim();
/** What a person, or a screen reader, would call an element. */
export function nameOf(el: Element): string {
  const by = el.getAttribute('aria-labelledby');
  const labelled = by && words(by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' '));
  const label = (el as HTMLInputElement).labels?.[0]?.textContent;
  return words(el.getAttribute('aria-label')) || labelled || words(label) || words(el.getAttribute('alt')) || words((el as HTMLElement).innerText ?? el.textContent) || words(el.getAttribute('placeholder')) || words(el.getAttribute('title')) || words((el as HTMLInputElement).value);
}
export const roleOf = (el: Element): string | null => el.getAttribute('role') ?? Object.keys(ROLES).find((role) => el.matches(ROLES[role]!)) ?? null;

const roots = (): Array<Document | ShadowRoot> => {
  const all: Array<Document | ShadowRoot> = [document];
  for (const root of all) for (const el of root.querySelectorAll('*')) if (el.shadowRoot) all.push(el.shadowRoot);
  return all;
};
const quoted = (text: string) => { const t = text.trim(); return /^(["']).*\1$/s.test(t) ? { text: t.slice(1, -1), whole: true } : { text: t, whole: false }; };

/**
 * What a selector finds, in the page's order. Besides CSS it can be text=Get started, which finds the
 * smallest element with these words ("…" in quotes: exactly these), or role=button[name=Get started].
 */
export function find(select: string): Element[] {
  const text = /^text=(.+)$/s.exec(select);
  if (text) {
    const { text: wanted, whole } = quoted(text[1]!);
    const low = words(wanted).toLowerCase();
    const fits = (el: Element) => { const own = words(el.textContent); return whole ? own === words(wanted) : own.toLowerCase().includes(low); };
    return roots().flatMap((root) => [...root.querySelectorAll('body *, :host *')].filter((el) => !/^(script|style|template|noscript|title)$/.test(el.localName) && fits(el) && ![...el.children].some(fits)));
  }
  const role = /^role=([\w-]+)(?:\[name=(.+)\])?$/s.exec(select);
  if (role) {
    const list = roots().flatMap((root) => [...root.querySelectorAll(ROLES[role[1]!] ?? `[role="${CSS.escape(role[1]!)}"]`)]);
    if (!role[2]) return list;
    const { text: wanted, whole } = quoted(role[2]);
    return list.filter((el) => (whole ? nameOf(el) === words(wanted) : nameOf(el).toLowerCase().includes(words(wanted).toLowerCase())));
  }
  const own = [...document.querySelectorAll(select)];
  return own.length ? own : roots().slice(1).flatMap((root) => [...root.querySelectorAll(select)]);
}

type Edges = [left: number, top: number, right: number, bottom: number];
const px = (text: string) => parseFloat(text) || 0;

/** How far shadows, outlines and blur reach beyond an element. */
function reach(style: CSSStyleDeclaration): number {
  let most = 0;
  for (const list of [style.boxShadow, style.textShadow]) if (list && list !== 'none') for (const one of list.split(/,(?![^(]*\))/)) {
    if (one.includes('inset')) continue;
    const [x = 0, y = 0, blur = 0, spread = 0] = (one.replace(/rgba?\([^)]*\)|color\([^)]*\)|oklch\([^)]*\)|oklab\([^)]*\)|lab\([^)]*\)|lch\([^)]*\)/g, '').match(/-?[\d.]+px/g) ?? []).map(px);
    most = Math.max(most, Math.max(Math.abs(x), Math.abs(y)) + blur + Math.max(0, spread));
  }
  if (style.filter !== 'none') for (const [, name, args] of style.filter.matchAll(/(blur|drop-shadow)\(((?:[^()]|\([^)]*\))*)\)/g)) { const lengths = (args!.match(/-?[\d.]+px/g) ?? []).map(px); most = Math.max(most, name === 'blur' ? (lengths[0] ?? 0) * 3 : Math.max(Math.abs(lengths[0] ?? 0), Math.abs(lengths[1] ?? 0)) + (lengths[2] ?? 0) * 3); }
  if (style.outlineStyle !== 'none') most = Math.max(most, px(style.outlineWidth) + Math.max(0, px(style.outlineOffset)));
  return most;
}

const join = (a: Edges | null, b: Edges): Edges => (a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b);

/** Everything that an element and what is in it can put colour on. */
function inkOf(el: Element, whole: boolean): Edges {
  let ink: Edges | null = null;
  const look = (one: Element, clip: Edges | null) => {
    const style = getComputedStyle(one);
    if (style.display === 'none') return;
    const box = one.getBoundingClientRect();
    const more = reach(style);
    let own: Edges = [box.left - more, box.top - more, box.right + more, box.bottom + more];
    if (clip) own = [Math.max(own[0], clip[0]), Math.max(own[1], clip[1]), Math.min(own[2], clip[2]), Math.min(own[3], clip[3])];
    if (style.display !== 'contents' && own[2] > own[0] && own[3] > own[1]) ink = join(ink, own);
    if (!whole || one.localName === 'svg') return;
    const inner = style.overflowX !== 'visible' || style.overflowY !== 'visible' ? ([Math.max(box.left, clip?.[0] ?? -Infinity), Math.max(box.top, clip?.[1] ?? -Infinity), Math.min(box.right, clip?.[2] ?? Infinity), Math.min(box.bottom, clip?.[3] ?? Infinity)] as Edges) : clip;
    for (const child of (one.shadowRoot ?? one).children) look(child, inner);
  };
  look(el, null);
  // Text can reach over the edge of its box: italics, and letters below the line.
  const size = px(getComputedStyle(el).fontSize) * (el.childNodes.length ? 0.35 : 0);
  const got: Edges = ink ?? [0, 0, 0, 0];
  return [got[0] - size, got[1] - size, got[2] + size, got[3] + size];
}

const upOf = (el: Element): Element | null => el.assignedSlot ?? el.parentElement ?? ((el.getRootNode() as ShadowRoot).host ?? null);

/** Where an element is, and how much of it can be seen. */
export function spotOf(el: Element, whole = false): Spot {
  const { x, y, width, height } = el.getBoundingClientRect();
  let opacity = 1;
  let clip: Edges = [-1e6, -1e6, 1e6, 1e6];
  const own = getComputedStyle(el);
  if (own.display === 'none' || own.visibility !== 'visible' || !el.isConnected) opacity = 0;
  let fixed = own.position === 'fixed';
  for (let one: Element | null = el; one && opacity; one = upOf(one)) {
    const style = one === el ? own : getComputedStyle(one);
    if (style.display === 'none') { opacity = 0; break; }
    opacity *= Number(style.opacity);
    if (one !== el && !fixed && (style.overflowX !== 'visible' || style.overflowY !== 'visible') && one !== document.body && one !== document.documentElement) { const box = one.getBoundingClientRect(); clip = [Math.max(clip[0], box.left), Math.max(clip[1], box.top), Math.min(clip[2], box.right), Math.min(clip[3], box.bottom)]; }
    if (one !== el && style.position === 'fixed') fixed = true;
  }
  const all = opacity ? inkOf(el, whole) : ([x, y, x + width, y + height] as Edges);
  const ink: Edges = [Math.max(all[0], clip[0]), Math.max(all[1], clip[1]), Math.min(all[2], clip[2]), Math.min(all[3], clip[3])];
  if (ink[2] <= ink[0] || ink[3] <= ink[1]) opacity = 0;
  const text = words((el as HTMLElement).innerText ?? el.textContent).slice(0, 160);
  return { x, y, width, height, ink, opacity, ...(text && { text }) };
}

/** Whether an element paints anything itself besides its text. */
export function isBoxed(el: Element): boolean {
  const s = getComputedStyle(el);
  const seen = (color: string) => color !== 'transparent' && !/^rgba\(.*, 0\)$|\/ 0\)$/.test(color);
  return seen(s.backgroundColor) || (s.backgroundImage !== 'none' && !s.backgroundClip.includes('text')) || s.boxShadow !== 'none' || s.backdropFilter !== 'none' || (['Top', 'Right', 'Bottom', 'Left'] as const).some((side) => px(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none' && seen(s[`border${side}Color`])) || (s.outlineStyle !== 'none' && px(s.outlineWidth) > 0);
}

/** Every letter of an element's text that takes up room: its edges, its word and its line, one after the other. */
export function glyphsOf(el: Element): number[] {
  const list: number[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let [word, line, open] = [-1, -1, false];
  let [top, bottom, right] = [0, 0, 0];
  for (let node = walker.nextNode() as Text | null; node && list.length < 6 * 4000; node = walker.nextNode() as Text | null) {
    const holder = node.parentElement;
    if (!holder || /^(script|style)$/.test(holder.localName)) continue;
    if (!node.data.trim()) { open = false; continue; }
    if (getComputedStyle(holder).visibility !== 'visible') continue;
    const plain = /^[\x20-\x7e\s]*$/.test(node.data);
    const letters = plain ? null : [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(node.data)];
    for (let i = 0, n = letters?.length ?? node.data.length; i < n; i++) {
      const at = letters ? letters[i]!.index : i;
      const text = letters ? letters[i]!.segment : node.data[i]!;
      if (/^\s/.test(text)) { open = false; continue; }
      range.setStart(node, at);
      range.setEnd(node, at + text.length);
      const box = range.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) continue;
      const middle = (box.top + box.bottom) / 2;
      // Another line: it lies higher or lower, or begins again at the left, as in the next column.
      if (line < 0 || middle > bottom || middle < top || box.left < right - box.width * 3 - 20) { line++; open = false; [top, bottom] = [box.top, box.bottom]; }
      if (!open) { word++; open = true; }
      right = box.right;
      list.push(box.left, box.top, box.right, box.bottom, word, line);
    }
  }
  return list;
}

/** A short CSS selector that finds just this element, and goes on finding it when other things change. */
export function selectorOf(el: Element): string {
  const root = el.getRootNode() as Document | ShadowRoot;
  const alone = (select: string) => { try { const found = root.querySelectorAll(select); return found.length === 1 && found[0] === el; } catch { return false; } };
  // Names that a build made up are other ones next time.
  const lasting = (name: string) => !/^[a-z]{0,4}[-_]?[A-Za-z0-9]*\d[A-Za-z0-9]*$|__|^css-|^sc-|^jsx-|[:[\]/]/.test(name) && name.length < 40;
  if (el.id && lasting(el.id) && alone(`#${CSS.escape(el.id)}`)) return `#${CSS.escape(el.id)}`;
  for (const name of ['data-testid', 'data-test', 'data-id', 'name', 'aria-label', 'href', 'alt']) { const value = el.getAttribute(name); if (value && value.length < 60) { const select = `${el.localName}[${name}="${CSS.escape(value).replace(/\\([^0-9a-f])/gi, '$1').replace(/"/g, '\\"')}"]`; if (alone(select)) return select; } }
  const classes = [...el.classList].filter(lasting).map((c) => `.${CSS.escape(c)}`);
  for (const c of classes) if (alone(c)) return c;
  if (classes.length > 1 && alone(classes.slice(0, 3).join(''))) return classes.slice(0, 3).join('');
  if (alone(el.localName)) return el.localName;
  const parent = el.parentElement;
  if (!parent) return el.localName;
  const twins = [...parent.children].filter((c) => c.localName === el.localName);
  const own = `${el.localName}${classes[0] ?? ''}${twins.length > 1 ? `:nth-of-type(${twins.indexOf(el) + 1})` : ''}`;
  // The nearest ancestor with a name of its own is enough to find it by.
  for (let up: Element | null = parent; up && up !== document.documentElement; up = up.parentElement) {
    const short = up.id && lasting(up.id) ? `#${CSS.escape(up.id)}` : [...up.classList].filter(lasting).map((c) => `.${CSS.escape(c)}`)[0];
    if (short && alone(`${short} ${own}`)) return `${short} ${own}`;
  }
  return `${selectorOf(parent)} > ${own}`;
}
