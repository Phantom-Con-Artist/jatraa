import { readFileSync } from 'node:fs';
import type { About, Desk, Entry, Looking } from './desk.ts';
import type { ExportOptions } from './export.ts';
import type { Film } from './format.ts';
import type { Change } from './history.ts';
import { addAll } from './host/toolbox.ts';
import { soundKey } from './host/rig.ts';
import type { Job, Known, NewFilm, Place, Workshop } from './workshop.ts';

export interface Adding { done: number; of: number; name: string }
/** Someone else in the film, as the window shows them. */
export interface Person { id: number; name: string; doing: string | null; looking: Looking | null; waiting: boolean }
/** The film's sound is ready under this key. short is its loudness, a value for every 100 ms. */
export interface Sounding { key: string; lufs: number; peak: number; short: number[] }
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

/** What the person at the window can do with films, and what the window hears. Agents never get here: they go through agent.ts. */
export function personMethods(workshop: Workshop, post: (message: FromFilms) => void, notify: (text: string) => void = () => {}) {
  let place: Place | null = null;
  let stop: Array<() => void> = [];
  let sounding: Sounding | null = null;
  let heard = '';
  let timer: NodeJS.Timeout | undefined;

  const here = (): Place => { if (!place) throw new Error('No film is open'); return place; };
  const desk = (): Desk => here().desk;

  /** Mixes the sound again shortly after the last change that can be heard. */
  function mixSoon(own: Place) {
    const key = own.rig.hasSound ? soundKey(own.desk.film) : '';
    if (key === heard) return;
    heard = key;
    clearTimeout(timer);
    if (!key) { post({ sound: (sounding = null) }); return; }
    timer = setTimeout(() => {
      own.rig.mixed().then(({ loudness: { lufs, peak, short } }) => { if (place === own && heard === key) post({ sound: (sounding = { key, lufs, peak, short }) }); },
        (error: Error) => { if (place === own) post({ notice: `The sound could not be mixed. ${error.message}` }); });
    }, 150);
  }

  function follow(next: Place | null) {
    for (const off of stop) off();
    stop = [];
    clearTimeout(timer);
    place = next;
    sounding = null;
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

    edit: ({ edits, what, key }: { edits: unknown[]; what?: string; key?: string }) => { const { notes, touched, step } = desk().edit(null, edits, { what, key }); return { notes, touched, changed: step !== null }; },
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
    export: (options: ExportOptions) => here().export(null, options).job.id,
    stopExport: ({ id }: { id: number }) => here().stop(id),
  };
  return { methods, tell };
}
export type PersonMethods = ReturnType<typeof personMethods>['methods'];
