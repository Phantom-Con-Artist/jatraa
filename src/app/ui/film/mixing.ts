import { walk, type Film, type Layer } from '../../../film/format.ts';
import type { Sounding } from '../../../film/person.ts';
import { createStore } from '../store.ts';
import { readPiece, type Tape } from './speaker.ts';
import { studio } from './store.ts';

/** What only this window does to the sound. Nothing of it is part of the film. */

const kept = (): { open?: boolean; scrub?: boolean } => { try { return JSON.parse(localStorage.getItem('mixing') ?? '{}'); } catch { return {}; } };
export const mixing = createStore({
  /** Sound tracks that are heard alone. The empty name stands for all that is on no sound track. */
  solo: [] as string[],
  /** As loud as it will be in a file, with its peaks held back in the same way. */
  asFile: false,
  /** The faders are shown next to the timeline. */
  open: kept().open ?? false,
  /** Moments are heard while the playhead is moved by hand. */
  scrub: kept().scrub ?? true,
});
export function keepMixing(change: { open?: boolean; scrub?: boolean }) { mixing.set(change); const { open, scrub } = mixing.get(); localStorage.setItem('mixing', JSON.stringify({ open, scrub })); }
/** Lets a track be heard alone, or together with the others again. With `more` it joins those that are heard already. */
export function hearAlone(id: string, more = false) { const { solo } = mixing.get(); mixing.set({ solo: solo.includes(id) ? solo.filter((s) => s !== id) : more ? [...solo, id] : [id] }); }

export const loudnessOf = (db: number): number => (db <= -79 ? 0 : 10 ** (db / 20));
/** What a track does to its loudness and side. Null where that changes by itself. */
const still = (value: unknown): number | null => (value === undefined || value === null ? 0 : typeof value === 'number' ? value : null);

/** How much louder a track has to be than it was mixed, for what the window shows of it now. So a fader is heard before the sound has been mixed again. */
export function turnOf(id: string, { mixed }: Sounding, film: Film | null = studio.get().film): [number, number] {
  const { solo } = mixing.get();
  if (solo.length && !solo.includes(id)) return [0, 0];
  const track = id ? film?.layers.find((l) => l.id === id) : undefined;
  if (!track) return [1, 1];
  if (track.hidden) return [0, 0];
  const [gain, pan, was] = [still(track.gain), still(track.pan), mixed[id]];
  const loud = gain === null || !was || was[0] === null ? 1 : Math.min(32, loudnessOf(gain) / Math.max(1e-5, loudnessOf(was[0])));
  const side = (way: number) => (pan === null || !was || was[1] === null ? 1 : Math.min(32, Math.min(1, 1 + way * pan) / Math.max(1e-3, Math.min(1, 1 + way * was[1]))));
  return [loud * side(-1), loud * side(1)];
}

/** Whether a film sounds different from another in a way that no fader of the window can make up for. */
export function soundsOther(a: Film, b: Film): boolean {
  if (a.layers === b.layers) return false;
  const all = (film: Film) => new Map([...walk(film.layers)].filter(({ layer }) => layer.type === 'sound' || layer.type === 'group').map(({ layer, parent }): [string, { layer: Layer; fader: boolean }] => [layer.id, { layer, fader: !parent && layer.track === 'sound' }]));
  const [one, other] = [all(a), all(b)];
  if (one.size !== other.size) return true;
  for (const [id, { layer, fader }] of one) {
    const now = other.get(id)?.layer;
    if (!now) return true;
    if (now !== layer && Object.keys({ ...layer, ...now }).some((name) => name !== 'layers' && !(fader && ['gain', 'pan', 'hidden'].includes(name)) && layer[name] !== now[name])) return true;
  }
  return false;
}

/** The film's sound as the engine mixes it. */
export function tapeOf(sound: Sounding, url: string, asFile: boolean): Tape {
  return {
    keyOf: (n) => (sound.pieces[n] ? `${sound.pieces[n]}${asFile ? ` ${sound.gain.toFixed(2)}` : ''}` : ''),
    load: async (n) => { const answer = await fetch(`${url}sound/${sound.key}/${n}${asFile ? '?file' : ''}`); return answer.status === 200 ? readPiece(await answer.arrayBuffer()) : null; },
    turn: (id) => turnOf(id, sound),
  };
}
