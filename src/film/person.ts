import { readFileSync } from 'node:fs';
import type { About, Desk, Entry, Looking } from './desk.ts';
import { applyEdits } from './edit.ts';
import type { ExportOptions } from './export.ts';
import type { Film } from './format.ts';
import type { Change } from './history.ts';
import { matchTo, RECORDED, saveCube, setRecorded, setView, type Matching, type View } from './host/colour.ts';
import { addAll } from './host/toolbox.ts';
import type { Mix } from './host/mixer.ts';
import type { Job, Known, NewFilm, Place, Workshop } from './workshop.ts';

export interface Adding { done: number; of: number; name: string }
/** Someone else in the film, as the window shows them. */
export interface Person { id: number; name: string; doing: string | null; looking: Looking | null; waiting: boolean }
/** The film's sound can be heard under this key. */
export interface Sounding {
  key: string;
  /** The same for each ten seconds of it, empty where nothing is heard. */
  pieces: string[];
  /** The gain and the pan with which each sound track of the film was mixed. Null where one changes by itself. */
  mixed: Record<string, [gain: number | null, pan: number | null]>;
  /** How loud it is and how high its loudest moment goes, once all of it was listened to. Null while that is not known, or when nothing is heard. */
  lufs: number | null; peak: number | null;
  /** By how much it is turned up or down in a finished file, in dB. */
  gain: number;
  /** The loudness of each of the film's sound tracks, and under '' of all else. */
  tracks: Record<string, { lufs: number | null; peak: number }>;
}
/** What the next undo and redo would do. */
interface Turns { undo: string | null; redo: string | null }
/** An open film. The window gets it whole once, and from then on only what changes. */
export interface Opened extends Turns { folder: string; /** Where its files are served. */ url: string; revision: number; film: Film; log: Entry[]; people: Person[]; jobs: Job[]; sound: Sounding | null }

export type FromFilms =
  | { opened: Opened | null }
  | { changed: Turns & { revision: number; changes: Change[]; who: string; agent: boolean; touched: string[]; step: number } }
  | { entry: Entry }
  | { people: Person[] }
  | { jobs: Job[] }
  | { sound: Sounding | null }
  | { films: true }
  /** Another film the person may want to see. */
  | { offer: { text: string; folder: string } }
  | { notice: string }
  /** How much of the hidden browser has been fetched, the first time it is needed. */
  | { fetching: number }
  /** Files on their way into the film. */
  | { adding: Adding | null };

export interface Shelf extends Omit<Known, 'poster'> { poster: Uint8Array | null }

/** Steps go to the window without their changes, which can be long. */
const light = (entry: Entry): Entry => (entry.kind === 'step' ? { ...entry, changes: [] } : entry);
const turns = (desk: Desk): Turns => ({ undo: desk.canUndo?.what ?? null, redo: desk.canRedo?.what ?? null });
const people = (desk: Desk): Person[] => desk.guests.map(({ id, name, doing, looking, waiting }) => ({ id, name, doing, looking, waiting }));

/** A number that stays the same, or null. */
const steady = (value: unknown): number | null => (value === undefined || value === null ? 0 : typeof value === 'number' ? value : null);

/** What the person at the window can do with films, and what the window hears. Agents never get here: they go through agent.ts. */
export function personMethods(workshop: Workshop, post: (message: FromFilms) => void, notify: (text: string) => void = () => {}) {
  let place: Place | null = null;
  let stop: Array<() => void> = [];
  let sounding: Sounding | null = null;
  let heard = '';
  let timer: NodeJS.Timeout | undefined;

  const here = (): Place => { if (!place) throw new Error('No film is open'); return place; };
  const desk = (): Desk => here().desk;

  let mix: Mix | null = null;
  /** Edits that are only tried: what is heard while someone drags something. They are no part of the film. */
  let tried: unknown[] | null = null;
  let scanning: NodeJS.Timeout | undefined;
  /** Says how the film sounds now, shortly after the last change. How loud it is follows when all of it was listened to. */
  function mixSoon(own: Place) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const { rig, desk: { film: base } } = own;
      let film = base;
      if (tried) try { ({ film } = applyEdits(base, tried)); } catch { /* what it changes is gone by now */ }
      const trial = film !== base;
      const next = rig.hasSound ? rig.sound(film, undefined, true) : null;
      const key = next && next.pieces.some(Boolean) ? next.key : '';
      if (key === heard) { if (sounding && sounding.lufs !== null) tellGain(own, film, sounding.lufs); return; }
      heard = key;
      clearTimeout(scanning);
      if (mix && mix !== next) mix.drop();
      mix = next;
      if (!key || !next) { post({ sound: (sounding = null) }); return; }
      // It can be heard at once. As long as nobody knows how loud the new one is, what was known of the one before is the best guess.
      const mixed = Object.fromEntries(film.layers.filter((l) => l.track === 'sound').map((l) => [l.id, [steady(l.gain), steady(l.pan)] as [number | null, number | null]]));
      post({ sound: (sounding = { key, pieces: next.pieces, mixed, lufs: trial ? sounding?.lufs ?? null : null, peak: trial ? sounding?.peak ?? null : null, gain: sounding?.gain ?? 0, tracks: sounding?.tracks ?? {} }) });
      if (trial) return;
      // Whoever wants to hear it comes first.
      scanning = setTimeout(() => Promise.all([next.loudness(), next.apart()]).then(([{ lufs, peak }, apart]) => {
        if (place !== own || heard !== key) return;
        const level = (n: number) => (Number.isFinite(n) ? n : null);
        post({ sound: (sounding = { ...sounding!, lufs: level(lufs), peak, gain: rig.gainOf(own.desk.film, lufs), tracks: Object.fromEntries([...apart].map(([id, one]) => [id, { lufs: level(one.lufs), peak: one.peak }])) }) });
      }, (error: Error) => { if (place === own && heard === key) post({ notice: `The sound could not be mixed. ${error.message}` }); }), 500);
    }, 120);
  }
  function tellGain(own: Place, film: Film, lufs: number) { const gain = own.rig.gainOf(film, lufs); if (sounding && gain !== sounding.gain) post({ sound: (sounding = { ...sounding, gain }) }); }

  function follow(next: Place | null) {
    for (const off of stop) off();
    stop = [];
    clearTimeout(timer);
    place = next;
    tried = null;
    sounding = null;
    mix = null;
    heard = '';
    if (next) {
      const { desk: own, rig } = next;
      const on = <T extends { on: Function; off: Function }>(source: T, name: string, listener: (...args: any[]) => void) => { source.on(name, listener); stop.push(() => source.off(name, listener)); };
      on(own, 'film', ({ changes, revision, who, by, touched, step }) => { post({ changed: { changes, revision, who, agent: by !== null, touched, step, ...turns(own) } }); mixSoon(next); });
      on(own, 'entry', (entry: Entry) => post({ entry: light(entry) }));
      on(own, 'guests', () => post({ people: people(own) }));
      on(own, 'notice', (text: string) => { post({ notice: text }); notify(text); });
      on(next, 'jobs', () => post({ jobs: next.jobs }));
      on(rig, 'download', (share: number) => post({ fetching: share }));
    }
    tell();
    if (next) mixSoon(next);
  }
  /** The film as it is now, for a window that has just opened or shows another film. */
  function tell() {
    if (!place) { post({ opened: null }); return; }
    const { desk: own, rig, jobs, folder } = place;
    const kept = own.log.slice(-400);
    const older = own.log.slice(0, -400).filter((e) => (e.kind === 'say' && e.task && e.task !== 'done') || e.kind === 'point');
    post({ opened: { folder, url: rig.server.url, revision: own.revision, film: own.film, log: [...older, ...kept].map(light), people: people(own), jobs, sound: sounding, ...turns(own) } });
  }

  workshop.on('shown', () => follow(workshop.shown));
  workshop.on('films', () => post({ films: true }));
  workshop.on('notice', (text, folder) => { if (folder) post({ offer: { text, folder } }); else post({ notice: text }); });

  const methods = {
    films: (): Shelf[] => workshop.films().slice(0, 48).map(({ poster, ...film }) => { let picture: Uint8Array | null = null; try { if (poster) picture = readFileSync(poster); } catch { /* shown without one */ } return { ...film, poster: picture }; }),
    make: async (film: NewFilm) => { workshop.show(await workshop.create(film)); },
    sample: async ({ id }: { id: string }) => { workshop.show(await workshop.sample(id)); },
    open: async ({ target }: { target: string }) => { workshop.show(await workshop.open(workshop.find(target))); },
    close: () => { workshop.show(null); },
    forget: ({ folder }: { folder: string }) => workshop.forget(folder),

    edit: ({ edits, what, key }: { edits: unknown[]; what?: string; key?: string }) => { const { notes, touched, step } = desk().edit(null, edits, { what, key }); tried = null; return { notes, touched, changed: step !== null }; },
    /** Lets the film be heard with edits that are only tried. Null lets it be heard as it is. */
    tryOut: ({ edits }: { edits: unknown[] | null }) => { tried = edits; mixSoon(here()); },
    undo: () => { const { clashes } = desk().undo(null); return clashes; },
    redo: () => { const { clashes } = desk().redo(null); return clashes; },
    undoStep: ({ id }: { id: number }) => { const { clashes } = desk().undo(null, id); return clashes; },
    redoStep: ({ id }: { id: number }) => { const { clashes } = desk().redo(null, id); return clashes; },
    /** The film without a step and all that came after it, to compare with. */
    before: ({ id }: { id: number }): Film => desk().before(id),
    keep: ({ name }: { name: string }) => { desk().point(null, name); },
    restore: ({ id }: { id: number }) => { desk().restore(null, id); },

    say: ({ text, about }: { text: string; about?: About }) => { desk().say(null, text, about); },
    request: ({ text, about }: { text: string; about?: About }) => desk().request(text, about).id,
    finish: ({ id }: { id: number }) => { desk().finish(null, id); },
    reopen: ({ id, text }: { id: number; text?: string }) => desk().reopen(id, text),
    withdraw: ({ id }: { id: number }) => desk().withdraw(id),
    answer: ({ id, text }: { id: number; text: string }) => desk().answer(id, text),
    focus: (focus: Desk['focus']) => { desk().focus = focus; },

    /** Takes files into the film, as one step. What could not be read is told by the window. */
    add: async ({ paths }: { paths: string[] }) => {
      // Small files are there at once. What takes longer says how far it is.
      let shown = 0;
      try { return await addAll(desk(), null, paths, (done, of, name) => { if (Date.now() - shown > 200) { shown = Date.now(); post({ adding: { done, of, name } }); } }); } finally { if (shown) post({ adding: null }); }
    },
    /** Ways in which cameras record, by name. */
    recordings: (): Record<string, { name: string; about: string }> => RECORDED,
    recorded: ({ ids, as, view }: { ids: string[]; as: string | null; view?: View }) => setRecorded(desk(), null, ids, as, view).then(({ lines }) => lines),
    view: ({ view }: { view: 'film' | null }) => setView(desk(), null, view).then(({ lines }) => lines),
    match: (matching: Matching) => matchTo(here().rig, null, matching).then(({ lines }) => lines),
    saveLut: ({ id }: { id: string }) => saveCube(here().rig, id),
    export: (options: ExportOptions) => here().export(null, options).job.id,
    stopExport: ({ id }: { id: number }) => here().stop(id),
  };
  return { methods, tell };
}
export type PersonMethods = ReturnType<typeof personMethods>['methods'];
