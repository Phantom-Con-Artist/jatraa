import type { Part } from '../../../film/desk.ts';
import { player } from './player.ts';
import { deck } from './source.ts';
import { ask, studio, view } from './store.ts';

/** Agents can ask where the person is, and what they look at. */

/** The files that are meant: the one that is open, with its marked part, or those picked in the list while it can be seen. */
export function filesNow(): Part[] {
  const { source, shows, side, files, hidden } = view.get();
  if (source && shows === 'source') return [{ id: source.id, ...(source.from === null ? {} : { from: source.from }), ...(source.to === null ? {} : { to: source.to }), T: Number(deck.shown.toFixed(3)) }];
  return side === 'files' && !hidden.talk ? files.map((id) => ({ id })) : [];
}

let timer = 0;
let told = '';
const tell = () => {
  if (player.playing || deck.playing) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    if (!studio.get().folder) return;
    const files = filesNow();
    const focus = { T: Number(player.shown.toFixed(3)), layers: view.get().selected, ...(files.length ? { files } : {}) };
    const words = `${studio.get().folder}${JSON.stringify(focus)}`;
    if (words === told) return;
    told = words;
    void ask('focus', focus).catch(() => {});
  }, 200);
};
player.subscribe(tell);
deck.subscribe(tell);
view.subscribe(tell);
