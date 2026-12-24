import { newFilm, type Film, type Media } from '../../../film/format.ts';
import { STILL } from '../../../film/tracks.ts';
import { clipsOf, inFront, type Piece } from './deeds.ts';
import { footageIn } from './footage.ts';
import { player, Player } from './player.ts';
import { Screen } from './screen.ts';
import { Speaker } from './speaker.ts';
import { select, studio, view, type Wanted } from './store.ts';

/** A file by itself, to look through it and to choose the part that is wanted, before any of it is in the film. */

const PLAYABLE = ['video', 'sound', 'image'];
let tape: { length: number; fps: number } | null = null;
/** Its own playhead, and what shows it. */
export const deck = new Player(() => tape, false);
export const sourceScreen = new Screen(deck);

/** Where someone was in each file, and what they had marked. */
interface Kept extends Omit<Wanted, 'id'> { T: number }
const kept = new Map<string, Kept>();
const keyOf = (id: string): string => `${studio.get().folder}\n${id}`;
const fileOf = (id: string): Media | undefined => studio.get().film?.media?.find((m) => m.id === id);

/** A film with nothing but this file in it: so it is drawn exactly as it will be later. */
const alone = new WeakMap<Media, Film>();
function filmOf(media: Media): Film {
  let film = alone.get(media);
  const [width, height] = [media.width ?? 1280, media.height ?? 720];
  if (!film) alone.set(media, (film = { ...newFilm(media.id, { width, height, fps: media.fps ?? 30, length: media.length ?? STILL, background: '#000000' }), media: [media], layers: media.kind === 'sound' ? [] : [{ id: 'it', type: media.kind as 'video' | 'image', src: media.id, width, height, fit: 'fill' }] }));
  return film;
}

/** Shows a file in the middle of the window. */
export function openSource(id: string, wanted: Partial<Kept> = {}) {
  const media = fileOf(id);
  if (!media || !PLAYABLE.includes(media.kind)) return;
  keepPlace();
  player.pause();
  (document.activeElement as HTMLElement | null)?.blur(); // the keys are for the file now
  const known = { ...(kept.get(keyOf(id)) ?? { T: 0, from: null, to: null }), ...wanted };
  const same = view.get().source?.id === id;
  if (!same) {
    tape = { length: media.kind === 'image' ? STILL : media.length ?? 0, fps: media.fps ?? studio.get().film!.fps };
    deck.reset(known.T);
    sourceScreen.show(filmOf(media), true);
    const { url } = studio.get();
    void deck.hear(media.kind === 'sound' || media.sound ? new Speaker((n) => `${url}piece.wav/${encodeURIComponent(id)}/${n}`) : null);
  } else if (wanted.T !== undefined) { deck.pause(); deck.seek(known.T); }
  view.set({ source: { id, from: known.from, to: known.to, sound: known.sound }, shows: 'source', gap: null });
}
function keepPlace() { const { source } = view.get(); if (source) { const { id, ...rest } = source; kept.set(keyOf(id), { T: deck.shown, ...rest }); } }
export function closeSource() { keepPlace(); deck.pause(); view.set({ source: null, shows: 'film' }); }
export function showFilm() { if (view.get().shows === 'film') return; deck.pause(); view.set({ shows: 'film' }); }
/** From the film to the file that is open, and back. */
export function turn() {
  const { source, shows, files } = view.get();
  if (shows === 'source') { showFilm(); return; }
  if (source) { player.pause(); view.set({ shows: 'source' }); } else if (files.length) openSource(files.at(-1)!);
}

/** Marks where the wanted part begins or ends, at the picture that is shown. */
export function mark(side: 'from' | 'until') {
  const { source } = view.get();
  if (!source || fileOf(source.id)?.kind === 'image') return;
  const { shown, frame, length } = deck;
  const [from, to] = side === 'from' ? [shown, source.to !== null && source.to > shown + frame / 2 ? source.to : null] : [source.from !== null && source.from < shown + frame / 2 ? source.from : null, Math.min(length, shown + frame)];
  setMarks(from, to);
}
export function setMarks(from: number | null, to: number | null) { const { source } = view.get(); if (source) { view.set({ source: { ...source, from, to } }); keepPlace(); } }

/** The part of a file that was marked, or all of it. */
export function pieceOf(id: string): Piece {
  const { source } = view.get();
  const { from, to, sound }: Omit<Wanted, 'id'> = source?.id === id ? source : kept.get(keyOf(id)) ?? { from: null, to: null };
  return { id, ...(from === null ? {} : { from }), ...(to === null ? {} : { to }), ...(sound === undefined ? {} : { sound }) };
}
/** What the keys put on the tracks: the file that is open, or else those picked in the list while it can be seen. */
export const meantPieces = (): Piece[] => { const { source, files, side, hidden } = view.get(); return source ? [pieceOf(source.id)] : side === 'files' && !hidden.talk ? files.map(pieceOf) : []; };

/** From a picture of the film to the same one in its file, with the part that is used marked. In the file, it goes to where the film shows that picture. */
export function matchFrame() {
  const film = studio.get().film!;
  const { shows, source, selected } = view.get();
  const media = new Map((film.media ?? []).map((m) => [m.id, m]));
  const on = [...clipsOf(film).values()].filter((c) => c.scope === null);
  if (shows === 'source' && source) {
    const T = deck.shown + deck.frame / 2;
    const own = on.find((c) => { const seen = footageIn(c.clip, 0, media); return seen?.media.id === source.id && T >= seen.t && T < seen.t + c.end - c.start; });
    if (!own) return false;
    showFilm();
    select([own.clip.id]);
    player.seek(own.start + T - footageIn(own.clip, 0, media)!.t);
    return true;
  }
  const here = (c: { start: number; end: number }) => c.start <= player.shown + 0.5 && c.end > player.shown + 0.5;
  const own = on.find((c) => selected.includes(c.clip.id) && here(c)) ?? inFront();
  const seen = own && footageIn(own.clip, player.shown - own.start, media);
  if (!seen) return false;
  openSource(seen.media.id, seen.media.kind === 'image' ? {} : { T: seen.t, from: seen.part[0], to: seen.part[1] });
  return true;
}

// A file that has been taken out, as by an undo, is no longer shown. One that was described anew is the same film.
studio.subscribe(() => { const { source } = view.get(); if (source && studio.get().film && !fileOf(source.id)) { deck.pause(); view.set({ source: null, shows: 'film' }); } });
// Whoever plays the film wants to see it.
player.subscribe(() => { if (player.playing) showFilm(); });
