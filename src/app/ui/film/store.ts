import type { About, Entry } from '../../../film/desk.ts';
import { applyEdits, type Edit } from '../../../film/edit.ts';
import type { ScopeKind } from '../../../film/draw/scopes.ts';
import type { Film, Layer } from '../../../film/format.ts';
import { walk } from '../../../film/format.ts';
import { applyChanges } from '../../../film/history.ts';
import type { Adding, FromFilms, Person, PersonMethods, Sounding } from '../../../film/person.ts';
import type { Job } from '../../../film/workshop.ts';
import { toast } from '../client.ts';
import { onNews, onRestart, send } from '../port.ts';
import { createStore } from '../store.ts';

/** The open film, as the engine tells it. */
export const studio = createStore({
  /** Whether the engine has said yet what is open. */
  known: false,
  folder: null as string | null,
  /** Where the film's files are served. */
  url: '',
  /** As the engine has it. */
  base: null as Film | null,
  /** As it is shown: with what the person is dragging right now. */
  film: null as Film | null,
  undo: null as string | null,
  redo: null as string | null,
  log: [] as Entry[],
  people: [] as Person[],
  jobs: [] as Job[],
  sound: null as Sounding | null,
  /** Layers someone else has just changed, with who it was. They light up for a moment. */
  fresh: {} as Record<string, { who: string; until: number }>,
  /** Whose change came last. */
  hand: 'person' as 'person' | 'agent',
  /** Another film an agent is working on. */
  offer: null as { text: string; folder: string } | null,
  /** How much of the hidden browser has arrived, while it is being fetched. */
  fetching: null as number | null,
  /** Files that are being taken into the film. */
  adding: null as Adding | null,
});

/** A part of a file, and whether its sound is left out or all that is wanted. */
export interface Wanted { id: string; from: number | null; to: number | null; sound?: false | 'only' }

export interface Passing { id: string; side: 'transition' | 'ending' }

/** A colour or a line is being taken from the frame: for the colours an effect works on, for what should be grey, for a curve, or as an outline drawn by hand. */
export interface Taking { /** What it is for, such as sky.grade or cta.select. */ effect: string; what: 'pick' | 'grey' | 'outline' | 'curve' | 'part'; /** The curve it is for. */ curve?: string }
const kept = (): { measuring?: boolean; scopes?: ScopeKind[] } => { try { return JSON.parse(localStorage.getItem('scopes') ?? '{}'); } catch { return {}; } };

/** What only this window cares about. */
export const view = createStore({
  /** Layers, the one picked last at the end. */
  selected: [] as string[],
  /** Keys, as layer.property@time. */
  keys: [] as string[],
  /** The property whose curve is open, as layer.property. */
  curve: null as string | null,
  /** Layers whose properties or children are unfolded in the timeline. */
  open: new Set<string>(),
  /** Blade cuts clips, trim shows another part of them or moves them between their neighbours. */
  tool: 'select' as 'select' | 'point' | 'blade' | 'trim',
  /** What comes after a clip keeps close to it when it is trimmed. */
  ripple: false,
  /** Picture and sound of one file are edited together. */
  linked: true,
  /** How high tracks are, where someone has pulled them. */
  heights: {} as Record<string, number>,
  /** A hole between two clips that was clicked. */
  gap: null as { track: string; from: number; to: number } | null,
  /** The transition that was clicked: the clip it is written on, and whether that comes or goes there. */
  joint: null as Passing | null,
  /** The menu that belongs to what was clicked with the other button. */
  menu: null as { x: number; y: number; T: number; clip?: string; track?: string; file?: string; joint?: Passing } | null,
  /** What the next request is about, besides what is selected. */
  about: {} as About,
  /** The part of the time that is shown: where it starts, and pixels for a millisecond. Null shows all. */
  span: null as { from: number; px: number } | null,
  /** How wide the lanes of the timeline are, in pixels. */
  lane: 800,
  /** The playhead goes where an agent works. */
  follow: true,
  snapping: true,
  guides: [] as Array<'safe' | 'grid'>,
  /** Scopes next to the preview, and which ones. */
  measuring: kept().measuring ?? false,
  scopes: kept().scopes ?? ['parade', 'vectors', 'histogram'] as ScopeKind[],
  /** An effect whose shape can be pulled on the frame, as layer.effect. */
  part: null as string | null,
  /** An effect of which only what it changes is shown in colour. */
  reveal: null as string | null,
  taking: null as Taking | null,
  /** Screen pixels for a film pixel in the preview. Null fits it in. */
  zoom: null as number | null,
  /** The lower part shows curves instead of layers. */
  graph: false,
  /** Where something that is being dragged has met something else, in film time. */
  line: null as number | null,
  /** What is written there, such as how far something has been moved. */
  reading: null as string | null,
  /** A layer pointed at anywhere in the window. */
  hover: null as string | null,
  tab: 'layer' as 'layer' | 'moves' | 'looks' | 'film',
  /** What the left side shows. */
  side: 'talk' as 'talk' | 'files',
  /** Files that are picked there, the last one at the end. */
  files: [] as string[],
  /** A file that is open by itself, with the part of it that is wanted. */
  source: null as Wanted | null,
  /** What is in the middle of the window, and what the keys play. */
  shows: 'film' as 'film' | 'source',
  dialog: null as 'export' | 'connect' | 'film' | 'shortcuts' | null,
  /** The film as it was, held up to compare. */
  before: null as { step: number; film: Film } | null,
  /** An entry of the conversation to bring into view. */
  focus: null as number | null,
  /** Finished requests the person is happy with. */
  good: new Set<number>(),
  /** Sides of the window that are put away. */
  hidden: { talk: false, inspector: false },
});

/** Asks the engine for something about the open film. */
export function ask<M extends keyof PersonMethods>(method: M, ...[params]: Parameters<PersonMethods[M]>): Promise<Awaited<ReturnType<PersonMethods[M]>>> { return send({ film: method }, params); }
/** What went wrong, without the advice that is written for agents: sentences that quote the edit language. */
export const forPeople = (message: string): string => message.split(/(?<=[.?!]) (?=[A-Z"{])/).filter((sentence, i) => !i || !/"\w+":|\{"/.test(sentence)).join(' ');
/** The same for buttons: a failure is told to the person. Null when it failed. */
export const attempt = <M extends keyof PersonMethods>(method: M, ...params: Parameters<PersonMethods[M]>): Promise<Awaited<ReturnType<PersonMethods[M]>> | null> => ask(method, ...params).catch((error: Error) => { toast(forPeople(error.message)); return null; });

// The person's own edits show at once, before the engine has heard of them.

interface Draft { edits: Edit[]; sent: boolean }
let drafts: Draft[] = [];

function shown(base: Film | null): Film | null {
  let film = base;
  if (film) for (const { edits } of drafts) try { ({ film } = applyEdits(film, edits)); } catch { /* what it changes is gone; the engine will say so */ }
  return film;
}
/** Tries edits on the film that is shown, as while dragging. Null takes them back. Whoever has the result already hands it over. */
export function draft(edits: Edit[] | null, film?: Film) {
  drafts = drafts.filter((d) => d.sent);
  if (edits?.length) drafts.push({ edits, sent: false });
  studio.set({ film: film ?? shown(studio.get().base) });
}
export const drafting = (): boolean => drafts.some((d) => !d.sent);
/** What is only tried at the moment. */
export const triedNow = (): Edit[] | null => drafts.find((d) => !d.sent)?.edits ?? null;

/** Makes a change for good. Steps with the same key in quick succession count as one. */
export async function edit(edits: Edit[], what?: string, key?: string): Promise<string[] | null> {
  const own: Draft = { edits, sent: true };
  drafts = [...drafts.filter((d) => d.sent), own];
  studio.set({ film: shown(studio.get().base) });
  const done = await attempt('edit', { edits, what, key });
  if (drafts.includes(own)) { drafts = drafts.filter((d) => d !== own); studio.set({ film: shown(studio.get().base) }); }
  // Asked for something that turned out to change nothing: say why.
  if (done && !done.changed && done.notes.length) toast(done.notes[0]!);
  return done?.touched ?? null;
}

const FRESH_MS = 2200;
let fading = 0;
function light(touched: string[], who: string) {
  const until = performance.now() + FRESH_MS;
  studio.set({ fresh: { ...studio.get().fresh, ...Object.fromEntries(touched.map((id) => [id, { who, until }])) } });
  clearTimeout(fading);
  fading = window.setTimeout(() => studio.set({ fresh: {} }), FRESH_MS);
}

function hear(news: FromFilms) {
  if ('opened' in news) {
    const { opened } = news;
    drafts = [];
    const same = opened?.folder === studio.get().folder;
    if (!opened) studio.set({ known: true, folder: null, base: null, film: null, log: [], people: [], jobs: [], sound: null, undo: null, redo: null, fresh: {} });
    else studio.set({ known: true, folder: opened.folder, url: opened.url, base: opened.film, film: opened.film, log: opened.log, people: opened.people, jobs: opened.jobs, sound: opened.sound, undo: opened.undo, redo: opened.redo, fresh: {}, ...(studio.get().offer?.folder === opened.folder ? { offer: null } : {}) });
    if (!same) view.set({ selected: [], keys: [], curve: null, open: new Set(), tool: 'select', about: {}, span: null, before: null, focus: null, gap: null, joint: null, menu: null, heights: {}, files: [], source: null, shows: 'film', part: null, reveal: null, taking: null });
  } else if ('changed' in news) {
    const { changes, agent, who, touched, undo, redo } = news.changed;
    const base = applyChanges(studio.get().base!, changes).film;
    if (!agent) { const i = drafts.findIndex((d) => d.sent); if (i >= 0) drafts = drafts.filter((_, n) => n !== i); }
    studio.set({ base, film: shown(base), undo, redo, hand: agent ? 'agent' : 'person' });
    if (agent) { light(touched, who); for (const listener of steps) listener(touched); }
    const ids = new Set([...walk(base.layers)].map(({ layer }) => layer.id));
    const { selected } = view.get();
    if (selected.some((id) => !ids.has(id))) view.set({ selected: selected.filter((id) => ids.has(id)) });
  } else if ('entry' in news) {
    const { log } = studio.get();
    const i = log.findLastIndex((e) => e.id === news.entry.id);
    studio.set({ log: i < 0 ? [...log, news.entry] : log.map((e, n) => (n === i ? news.entry : e)) });
  } else if ('people' in news) studio.set({ people: news.people });
  else if ('jobs' in news) studio.set({ jobs: news.jobs });
  else if ('sound' in news) studio.set({ sound: news.sound });
  else if ('offer' in news) studio.set({ offer: news.offer });
  else if ('notice' in news) toast(news.notice);
  else if ('adding' in news) studio.set({ adding: news.adding });
  else if ('fetching' in news) studio.set({ fetching: news.fetching >= 1 ? null : news.fetching });
  else if ('films' in news) for (const listener of shelves) listener();
}
onNews((news) => { if ('films' in news) hear(news.films); });
onRestart(() => { drafts = []; });

const steps = new Set<(touched: string[]) => void>();
/** An agent has changed these layers. */
export const onAgentStep = (listener: (touched: string[]) => void) => { steps.add(listener); return () => { steps.delete(listener); }; };
const shelves = new Set<() => void>();
/** The list of films has changed. */
export const onShelf = (listener: () => void) => { shelves.add(listener); return () => { shelves.delete(listener); }; };

/** Which scopes are open stays the same from one day to the next. */
export function measure(change: { measuring?: boolean; scopes?: ScopeKind[] }) { view.set(change); const { measuring, scopes } = view.get(); localStorage.setItem('scopes', JSON.stringify({ measuring, scopes })); }

/** Brings the conversation into view, and an entry of it. */
export function showTalk(entry: number | null = null) { const { hidden } = view.get(); view.set({ side: 'talk', ...(hidden.talk ? { hidden: { ...hidden, talk: false } } : {}), ...(entry === null ? {} : { focus: entry }) }); }

// Often needed

export const useFilm = (): Film => studio.use((s) => s.film!);
export function findLayer(film: Film | null, id: string | undefined): Layer | null {
  if (film && id !== undefined) for (const { layer } of walk(film.layers)) if (layer.id === id) return layer;
  return null;
}
export const select = (ids: string[], more = false) => {
  const { selected } = view.get();
  view.set({ selected: more ? [...selected.filter((id) => !ids.includes(id)), ...ids.filter((id) => !selected.includes(id))] : ids, keys: [], gap: null, joint: null, taking: null });
};
/** Whether a click adds to what is selected, or takes away from it. */
export const pickedWith = (event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): boolean => event.shiftKey || event.ctrlKey || event.metaKey;
export const toggle = <T,>(set: ReadonlySet<T>, item: T): Set<T> => { const next = new Set(set); if (!next.delete(item)) next.add(item); return next; };
