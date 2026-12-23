import { diffMoves, keyMoves } from '../../diff.ts';
import { targetOf, type BoxTrack, type Move, type Timeline } from '../../timeline.ts';
import type { Note } from '../../feed.ts';
import { ms } from './format.ts';

export interface Bar { key: string; move: Move; /** Bars that overlap within a row are stacked. */ lane: number }
export interface Row { selector: string; text: string; bars: Bar[]; lanes: number }

function memo<K extends object, V>(make: (key: K) => V): (key: K) => V {
  const known = new WeakMap<K, V>();
  return (key) => {
    if (!known.has(key)) known.set(key, make(key));
    return known.get(key)!;
  };
}

export const keyed = memo(keyMoves);

export const propsOf = (move: Move): string => move.changes.map((c) => c.prop).join(', ');

export const isJump = (move: Move): boolean => move.durationUs === 0;

export const endOf = (move: Move, timeline: Timeline): number => Math.min(move.interruptedUs ?? Infinity, move.endUs ?? timeline.toUs);

/** One row per moving element, in page order, so that editing times does not shuffle them. */
export const rowsOf = memo((timeline: Timeline): Row[] => {
  const rows = new Map<string, Row & { element: number }>();
  for (const [key, move] of keyed(timeline)) {
    const selector = targetOf(timeline, move);
    let row = rows.get(selector);
    if (!row) rows.set(selector, row = { selector, text: timeline.elements.find((e) => e.id === move.element)?.text ?? '', bars: [], lanes: 1, element: move.element });
    row.bars.push({ key, move, lane: 0 });
  }
  for (const row of rows.values()) {
    const free: number[] = [];
    for (const bar of row.bars.sort((a, b) => a.move.startUs - b.move.startUs)) {
      const open = free.findIndex((us) => us <= bar.move.startUs);
      bar.lane = open < 0 ? free.length : open;
      free[bar.lane] = Math.max(endOf(bar.move, timeline), bar.move.startUs + 1);
    }
    row.lanes = free.length;
  }
  return [...rows.values()].sort((a, b) => a.element - b.element || a.selector.localeCompare(b.selector));
});

export interface Difference { before?: Move; after?: Move; words: string[] }

/** The moves that differ between two versions, by key. */
export function differences(before: Timeline, after: Timeline): Map<string, Difference> {
  const found = new Map<string, Difference>();
  const old = keyed(before);
  const now = keyed(after);
  for (const [key, move] of now) {
    const was = old.get(key);
    const words = was ? diffMoves(was, move) : ['new'];
    if (words.length) found.set(key, { ...(was && { before: was }), after: move, words });
  }
  for (const [key, move] of old) if (!now.has(key)) found.set(key, { before: move, words: ['gone'] });
  return found;
}

export type Box = [x: number, y: number, width: number, height: number];

/** Where an element is at one moment. */
export function boxAt(track: BoxTrack, us: number): Box {
  let low = 0;
  let high = track.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (track[mid]![0] <= us) low = mid + 1;
    else high = mid;
  }
  const [, x, y, width, height] = track[Math.max(0, low - 1)]!;
  return [x, y, width, height];
}

export function trackOf(timeline: Timeline, selector: string): BoxTrack | null {
  const element = timeline.elements.find((e) => e.selector === selector.replace(/::[\w-]+$/, ''));
  return (element && timeline.boxes?.[element.id]) ?? null;
}

/** The smallest moving element at a point of the page. */
export function elementAt(timeline: Timeline, x: number, y: number, us: number): string | null {
  let best: string | null = null;
  let smallest = Infinity;
  for (const { selector } of rowsOf(timeline)) {
    const track = trackOf(timeline, selector);
    if (!track) continue;
    const [left, top, width, height] = boxAt(track, us);
    const area = width * height;
    if (area < smallest && x >= left && y >= top && x <= left + width && y <= top + height) { best = selector; smallest = area; }
  }
  return best;
}

/** Words for new timing of script-driven motion, which only an edit in the source can give it. */
export function wishText(move: Move, wish: NonNullable<Note['wish']>): string {
  const parts = [
    Math.abs(wish.startUs - move.startUs) >= 100 && `start at ${ms(wish.startUs)}ms instead of ${ms(move.startUs)}ms`,
    Math.abs(wish.durationUs - move.durationUs) >= 100 && `last ${ms(wish.durationUs)}ms instead of ${ms(move.durationUs)}ms`,
    wish.easing && `use the easing ${wish.easing} instead of ${move.easing.name}`,
  ].filter(Boolean);
  return `${wish.props} should ${parts.join(', ')}`;
}
