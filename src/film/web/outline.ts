import { find, isBoxed, nameOf, roleOf, selectorOf, spotOf } from './find.ts';
import type { Item, Outline } from './talk.ts';

/** What is in a page, in few words: what the film can take hold of, and what a person could do there. */

const NOTHING = /^(script|style|template|noscript|link|meta|title|head|br|wbr|hr|source|track|option|optgroup|param|base)$/;
const PLACES = /^(header|footer|nav|main|section|article|aside|form|dialog|figure|table|ul|ol|menu|fieldset)$/;
const PICTURES = /^(img|svg|picture|video|canvas|iframe|object)$/;
const THINGS = /^(button|link|heading|textbox|checkbox|radio|switch|tab|menuitem|combobox|slider|progressbar|option)$/;
const CLICKED = 'a[href], button, summary, label, input, [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [role=switch], [role=checkbox], [role=radio], [onclick]';
const TYPED = 'textarea, input:not([type]), input[type=text], input[type=email], input[type=search], input[type=password], input[type=url], input[type=tel], input[type=number], [contenteditable=""], [contenteditable=true], [role=textbox]';
const MOST = 110;
/** So many of the same kind next to each other are listed one by one. */
const ALIKE = 3;

const short = (text: string, most = 60) => { const clean = text.replace(/\s+/g, ' ').trim(); return clean.length > most ? `${clean.slice(0, most - 1)}…` : clean; };
const ownWords = (el: Element) => [...el.childNodes].some((node) => node.nodeType === 3 && (node as Text).data.trim());
const insideOf = (el: Element): Element[] => (el.localName === 'slot' ? (el as HTMLSlotElement).assignedElements() : [...(el.shadowRoot ?? el).children]);
const signOf = (el: Element) => `${el.localName}.${[...el.classList].sort().join('.')}`;

function kindOf(el: Element): string | null {
  const name = el.localName;
  if (PICTURES.test(name)) return /^(img|svg|picture)$/.test(name) ? 'picture' : name === 'iframe' ? 'frame' : name;
  const role = roleOf(el);
  if (role && THINGS.test(role)) return role;
  if (PLACES.test(name)) return name === 'ul' || name === 'ol' ? 'list' : name;
  if (role && /^(dialog|navigation|form|table|banner|main|menu|tablist|listbox|alert|status)$/.test(role)) return role;
  if (ownWords(el)) return 'text';
  return isBoxed(el) ? 'box' : null;
}

/** A selector that finds all of these and nothing else. */
function commonOf(list: Element[]): string | null {
  const [first] = list as [Element];
  const classes = [...first.classList].filter((c) => !/[:[\]/!]/.test(c) && c.length < 40).map((c) => `.${CSS.escape(c)}`);
  const parent = first.parentElement;
  const own = classes.filter((c) => !/\d{2,}|__/.test(c));
  const tries = [...own, ...(parent ? [`${selectorOf(parent)} > ${own[0] ?? first.localName}`] : [])];
  return tries.find((select) => { try { const found = find(select); return found.length === list.length && found.every((el, i) => el === list[i]); } catch { return false; } }) ?? null;
}

/**
 * The page as it stands, from top to bottom. What cannot be seen without scrolling is told only by its
 * headings and its larger parts, and what is inside of `within` in full.
 */
export function outlineOf(within: string | undefined, filmNames: (el: Element) => string | undefined): Outline {
  const root = document.scrollingElement ?? document.documentElement;
  const [wide, tall] = [innerWidth, innerHeight];
  const items: Item[] = [];
  let [left, hidden] = [0, 0];
  const start = within ? find(within) : document.body ? [document.body] : [];
  if (within && !start.length) return { title: document.title, room: [root.scrollWidth, root.scrollHeight], scrolled: [root.scrollLeft, root.scrollTop], items: [], left: 0, hidden: 0, lost: within };

  const visit = (el: Element, deep: number, inThing: boolean, pointed: boolean, brief = false) => {
    if (NOTHING.test(el.localName)) return;
    const style = getComputedStyle(el);
    if (style.display === 'none') return;
    if (Number(style.opacity) === 0) { hidden++; return; }
    const box = el.getBoundingClientRect();
    const seen = style.visibility === 'visible' && box.width >= 1 && box.height >= 1;
    const pointer = style.cursor === 'pointer';
    const away = box.top >= tall || box.bottom <= 0 || box.left >= wide || box.right <= 0;
    const kind = seen ? kindOf(el) : null;
    if (style.visibility !== 'visible' && ownWords(el)) hidden++;
    const does: Item['does'] = el.matches(TYPED) ? 'type' : el.localName === 'select' ? 'choose' : el.matches(CLICKED) || (pointer && !pointed) ? 'click'
      : (/auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 4 || /auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 4) && el !== document.body ? 'scroll' : undefined;
    const known = filmNames(el);
    // Within a button only what can be used by itself counts, and what the film already has a name for.
    let wanted = !!known || (inThing ? !!does && does !== 'click' || (!!kind && /^(button|link|textbox|checkbox|combobox)$/.test(kind)) : !!kind || (seen && !!does));
    if (wanted && away && !within) wanted = !!known || kind === 'heading' || does === 'type' || (!!kind && PLACES.test(kind) && box.height > 80);
    const itself = !within && el === start[0];
    if (wanted && seen && !itself) {
      if (items.length >= MOST) left++; else {
        const block = !!kind && (PLACES.test(kind) || kind === 'list' || kind === 'box');
        const heading = block ? el.querySelector('h1, h2, h3, h4, [role=heading]') : null;
        items.push({
          select: selectorOf(el), kind: kind ?? 'box', name: short(block ? el.getAttribute('aria-label') || heading?.textContent || '' : kind === 'textbox' ? nameOf(el) || (el as HTMLInputElement).value || '' : nameOf(el)),
          x: box.x, y: box.y, width: box.width, height: box.height, deep, ...(does && { does }), ...(away && { away }), ...(known && { known }), ...(spotOf(el).opacity < 0.05 && !away && { covered: true }),
        });
      }
    }
    const inner = wanted && !itself ? deep + 1 : deep;
    // A small link is one thing. One around a whole card holds others.
    const thing = inThing || (!!kind && (/^(button|heading|text|textbox|checkbox|radio|switch|tab|menuitem|combobox|slider|option)$/.test(kind) || (kind === 'link' && (box.width * box.height < 60_000 || !el.querySelector('h1, h2, h3, h4, p, img, div')))));
    if (brief && wanted) return;
    if (kind === 'picture' || kind === 'frame' || kind === 'video' || kind === 'canvas') return;
    const children = insideOf(el);
    const alike = new Map<string, Element[]>();
    if (!thing) for (const child of children) if (!NOTHING.test(child.localName)) { const sign = signOf(child); const list = alike.get(sign); if (list) list.push(child); else alike.set(sign, [child]); }
    for (const child of children) {
      const list = alike.get(signOf(child));
      const at = list?.indexOf(child) ?? 0;
      const many = !!list && list.length > ALIKE;
      // Of many that are alike the first few say what they are. Short ones, such as the links of a menu, are listed all.
      const plain = many && list.length <= 12 && list.every((one) => (one.textContent ?? '').length < 40);
      if (many && !plain && at >= ALIKE && !within) continue;
      const before = items.length;
      visit(child, inner, thing, pointer || pointed, many && !plain && at > 0 && !within);
      if (many && at === 0 && items.length > before) {
        const select = commonOf(list);
        if (select) items[before]!.all = [select, list.length];
      }
    }
  };
  for (const el of start) visit(el, 0, false, false);
  return { title: document.title, room: [root.scrollWidth, root.scrollHeight], scrolled: [root.scrollLeft, root.scrollTop], items, left, hidden };
}
