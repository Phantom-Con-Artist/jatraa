/** What a person does in a page, in numbers. The page goes by them, and so does the film that shows it. */

/** How long a button stays down. */
export const PRESS = 90;
/** How long the pointer rests on something before it presses. */
export const REST = 110;
/** From one click to the next when there are two. */
export const AGAIN = 170;
const LETTER = 58;
/** After a comma or a full stop, a hand stops for a moment. */
const PAUSE = 140;
/** From the click into a field to the first letter, and from the last letter to the end. */
const FIRST = 260;
const AFTER = 40;

export const ACTS = ['click', 'hover', 'type', 'press', 'scroll', 'drag', 'choose'] as const;
export type Do = (typeof ACTS)[number];

interface Written { do?: unknown; text?: unknown; on?: unknown; count?: unknown; length?: number }

/** When each letter is struck, counted from the beginning of the act. Nobody types evenly, but everybody types the same text the same way every time. */
export function lettersOf({ text, on, length }: Written): Array<[t: number, letter: string]> {
  const list: Array<[number, string]> = [];
  let t = on ? FIRST : 0;
  let seed = 7;
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(String(text ?? ''))) {
    list.push([Math.round(t), segment]);
    seed = (seed * 16807 + (segment.codePointAt(0) ?? 0)) % 2147483647;
    t += LETTER * (0.72 + 0.56 * (seed / 2147483647)) + (/[.,;:!?\n]/.test(segment) ? PAUSE : segment === ' ' ? 18 : 0);
  }
  // With a length of its own the last letter comes just before the end.
  const last = list.at(-1)?.[0] ?? 0;
  if (length !== undefined && last > 0) for (const entry of list) entry[0] = Math.round((entry[0] * Math.max(0, length - AFTER)) / last);
  return list;
}

/** How long an act takes when nobody says. */
export function lastsFor(act: Written): number {
  const again = (Math.max(1, Number(act.count) || 1) - 1) * AGAIN;
  switch (act.do) {
    case 'hover': return 0;
    case 'type': return (lettersOf({ ...act, length: undefined }).at(-1)?.[0] ?? 0) + AFTER;
    case 'scroll': return 750;
    case 'drag': return 800;
    default: return PRESS + again;
  }
}
