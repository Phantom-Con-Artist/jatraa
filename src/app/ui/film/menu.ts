import { spanNow } from './lane.ts';
import { player } from './player.ts';
import { view, type Passing } from './store.ts';

/** Opens the menu that belongs to what was clicked with the other button. */
export function openMenu(event: { clientX: number; clientY: number; currentTarget: Element; preventDefault(): void; stopPropagation(): void }, about: { clip?: string; track?: string; file?: string; joint?: Passing }) {
  event.preventDefault();
  event.stopPropagation();
  const lane = event.currentTarget.closest('.lane');
  const { from, px } = spanNow();
  view.set({ line: null, reading: null, menu: { x: event.clientX, y: event.clientY, T: lane ? from + (event.clientX - lane.getBoundingClientRect().left) / px : player.shown, ...about } });
}
