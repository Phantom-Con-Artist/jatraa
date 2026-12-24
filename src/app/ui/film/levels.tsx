import { useMemo, type CSSProperties, type MouseEvent, type PointerEvent as Press } from 'react';
import type { Edit } from '../../../film/edit.ts';
import { isAnimated, isHeard, specsOf, type Film, type Key, type Layer } from '../../../film/format.ts';
import { keyedValue, readProperty } from '../../../film/track.ts';
import { drag } from '../hooks.ts';
import { inSeconds } from './bits.tsx';
import { spanNow } from './lane.ts';
import { loudAt, MOST, placeOf, SILENT, tidyDb, written } from './loud.ts';
import { player } from './player.ts';
import { draft, edit, findLayer, pickedWith, select, studio, toggle, view } from './store.ts';
import { changeKeys, keyName, keysOf } from './values.ts';

/** The loudness of a sound clip as a line on it, and its fades, to be pulled where they are heard. */

const heardNow = (): string[] => { const { film } = studio.get(); return view.get().selected.filter((id) => { const l = findLayer(film, id); return l && isHeard(l) && !l.track; }); };
const still = (layer: Layer): number => (typeof layer.gain === 'number' ? layer.gain : 0);
const names = (ids: string[]): string => (ids.length > 3 ? `${ids.length} clips` : ids.join(', '));

/** The same number of dB on all that is selected, or on this one. What has keys goes up and down with all of them. */
function louder(film: Film, id: string, by: number): Edit[] {
  const picked = heardNow();
  return (picked.includes(id) ? picked : [id]).flatMap((l): Edit[] => {
    const own = findLayer(film, l)!;
    const keep = (db: number) => Math.max(SILENT, Math.min(24, tidyDb(db + by)));
    if (!isAnimated(own.gain)) return [{ set: l, gain: keep(still(own)) }];
    return keysOf(own.gain).length ? [{ set: l, gain: { ...(own.gain as object), keys: keysOf(own.gain).map((k) => ({ ...k, v: keep(Number(k.v)) })) } }] : [];
  });
}

/** What the loudness is at a time of the clip. */
export function gainLine(layer: Layer, film: Film): (t: number) => number {
  if (!isAnimated(layer.gain)) return () => still(layer);
  const read = readProperty(specsOf(layer.type).gain!, layer.gain, film.values ?? {});
  return 'track' in read ? (t) => Number(keyedValue(read.track, t)) : () => Number(read.still);
}

interface LevelProps { layer: Layer; /** How long it is heard, and how high the line can go. */ length: number; high: number; /** Whether another clip fades into it, or it into another. */ joined: { from: boolean; to: boolean }; locked: boolean }
export function Level({ layer, length, high, joined, locked }: LevelProps) {
  const { id } = layer;
  const film = studio.get().film!;
  const keys = keysOf(layer.gain);
  const at = useMemo(() => gainLine(layer, film), [layer, film.values]);
  const path = useMemo(() => {
    if (!keys.length) return '';
    // Between two keys it bends as their ease says.
    const times = [0, ...keys.flatMap((k, i) => { const next = keys[i + 1]; return next ? Array.from({ length: 12 }, (_, n) => k.t + ((next.t - k.t) * n) / 12) : [k.t]; }), length].filter((t) => t >= 0 && t <= length).sort((a, b) => a - b);
    return times.map((t, i) => `${i ? 'L' : 'M'}${((t / length) * 100).toFixed(3)} ${((1 - placeOf(at(t))) * 100).toFixed(2)}`).join('');
  }, [layer, length]);
  const fade = (side: 'fadeIn' | 'fadeOut'): number => Math.min(length, Number(layer[side]) || 0);

  /** What lies on a clip belongs to it: whoever takes hold of it selects the clip, and a click does what it does everywhere on the clip. */
  const take = (event: Press<Element>) => { event.stopPropagation(); if (!pickedWith(event) && !view.get().selected.includes(id)) select([id]); };
  const click = (event: PointerEvent) => { if (pickedWith(event)) select([id], true); else if (view.get().selected.length > 1) select([id]); };
  const say = (text: string) => view.set({ reading: text });
  const quiet = () => view.set({ reading: null });
  /** Where on the line the pointer is, as a time of the clip. */
  const timeOf = (event: Press<Element>): number => { const box = event.currentTarget.closest('.level')!.getBoundingClientRect(); return Math.max(0, Math.min(length, ((event.clientX - box.left) / box.width) * length)); };

  const pullLine = (event: Press<Element>) => {
    if (event.button !== 0 || locked) return;
    take(event);
    const t = Number(timeOf(event).toFixed(1));
    const now = at(t);
    if (event.altKey) { void edit([{ key: `${id}.gain`, at: t, v: tidyDb(now) }], `Key for the loudness of ${id}`); return; }
    const shown = film;
    let by = 0;
    drag(event, {
      move: (_dx, dy, e) => { by = tidyDb(loudAt(Math.max(0, Math.min(1, placeOf(now) - (dy / high) * (e.shiftKey ? 0.2 : 1))))) - now; draft(louder(shown, id, by)); say(`${written(now + by)} dB`); },
      end: () => { quiet(); const edits = louder(shown, id, by); void edit(edits, `${by > 0 ? 'Louder' : 'Quieter'} by ${Math.abs(by).toFixed(1)} dB: ${names(edits.map((e) => String(e.set)))}`); },
      click,
      cancel: () => { quiet(); draft(null); },
    });
  };
  /** Back to 0 dB. At 0 dB already, a double click means the clip. */
  const level = (event: MouseEvent) => { if (locked || keys.length || !still(layer)) return; event.stopPropagation(); void edit([{ set: id, gain: null }], `${id} is as loud as its file`); };
  const pullKey = (key: Key) => (event: Press<Element>) => {
    if (event.button !== 0 || locked) return;
    take(event);
    const name = keyName(`${id}.gain`, key.t);
    if (event.altKey) { void edit([{ unkey: `${id}.gain`, at: key.t }], `No key for the loudness of ${id} there`); return; }
    const { width } = event.currentTarget.closest('.level')!.getBoundingClientRect();
    let edits: Edit[] = [];
    let moved: string[] = [name];
    drag(event, {
      move: (dx, dy, e) => {
        const [t, v] = [Math.max(0, Math.min(length, key.t + (dx / width) * length)), tidyDb(loudAt(Math.max(0, Math.min(1, placeOf(Number(key.v)) - (dy / high) * (e.shiftKey ? 0.2 : 1)))))];
        ({ edits, keys: moved } = changeKeys(film, [name], (k) => ({ ...k, t, v })));
        draft(edits);
        say(`${written(v)} dB`);
      },
      end: () => { quiet(); view.set({ keys: moved }); void edit(edits, `Loudness of ${id}`); },
      click: (e) => { view.set({ keys: pickedWith(e) ? [...toggle(new Set(view.get().keys), name)] : [name] }); player.pause(); },
      cancel: () => { quiet(); draft(null); },
    });
  };
  const pullFade = (side: 'fadeIn' | 'fadeOut') => (event: Press<Element>) => {
    if (event.button !== 0 || locked) return;
    take(event);
    const [start, most] = [fade(side), length - fade(side === 'fadeIn' ? 'fadeOut' : 'fadeIn')];
    let now = start;
    const make = (): Edit[] => [{ set: id, [side]: now || null }];
    drag(event, {
      move: (dx) => { now = Math.round(Math.max(0, Math.min(most, start + ((side === 'fadeIn' ? 1 : -1) * dx) / spanNow().px))); if (now * spanNow().px < 4) now = 0; draft(make()); say(now ? inSeconds(now) : 'no fade'); },
      end: () => { quiet(); void edit(make(), now ? `${id} fades ${side === 'fadeIn' ? 'in' : 'out'} over ${inSeconds(now)}` : `${id} does not fade ${side === 'fadeIn' ? 'in' : 'out'}`); },
      click,
      cancel: () => { quiet(); draft(null); },
    });
  };
  const share = (t: number) => `${(t / length) * 100}%`;
  const words = `${written(still(layer))} dB. Drag up or down, with Shift finely. Alt and a click sets a key`;
  return (
    <div className="level" data-moves={keys.length > 0 || undefined}>
      {(['fadeIn', 'fadeOut'] as const).map((side) => !joined[side === 'fadeIn' ? 'from' : 'to'] && fade(side) > 0 && <i key={side} className="faded" data-side={side} style={{ width: share(fade(side)) }} />)}
      {keys.length ? <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path className="hit" d={path} onPointerDown={pullLine}><title>{words}</title></path><path d={path} /></svg>
        : <i className="volume" role="slider" aria-label={`Loudness of ${id}`} aria-valuenow={still(layer)} aria-valuemin={SILENT} aria-valuemax={MOST} title={words} style={{ top: `${(1 - placeOf(still(layer))) * 100}%` }} onPointerDown={pullLine} onDoubleClick={level} />}
      {keys.filter((k) => k.t >= 0 && k.t <= length).map((k) => <i key={k.t} className="point" style={{ left: share(k.t), top: `${(1 - placeOf(Number(k.v))) * 100}%` } as CSSProperties} title={`${written(Number(k.v))} dB. Drag it, or take it away with Alt and a click`} onPointerDown={pullKey(k)} />)}
      {!locked && (['fadeIn', 'fadeOut'] as const).map((side) => !joined[side === 'fadeIn' ? 'from' : 'to'] && <i key={side} className="fade" data-side={side} data-on={fade(side) > 0 || undefined} style={{ [side === 'fadeIn' ? 'left' : 'right']: share(fade(side)) }} title={side === 'fadeIn' ? 'Drag to fade in' : 'Drag to fade out'} onPointerDown={pullFade(side)} />)}
    </div>
  );
}
