import type { FromEngine } from '../engine.ts';
import type { HumanMethods } from '../../human.ts';
import type { SessionState, View } from '../../session.ts';
import type { Timeline } from '../../timeline.ts';
import { createStore } from './store.ts';

declare global {
  interface Window {
    desktop: {
      chooseFile(): Promise<string | null>;
      copy(text: string): Promise<void>;
      agentSetup(): Promise<{ command: string; args: string[]; env: Record<string, string> }>;
      samplePage(): Promise<string>;
      pathOf(file: File): string;
      onCommand(handler: (name: string) => void): void;
    };
  }
}

/** One version of the page, filmed. Frames arrive one by one, in no strict order. */
export interface Film {
  key: string;
  timesUs: number[];
  timeline: Timeline | null;
  done: boolean;
  error?: string;
  frames: Map<number, Blob>;
  /** Times that have a frame, in order. */
  have: number[];
}

export interface Selection {
  selector: string;
  /** One of the element's moves; see keyMoves. */
  key?: string;
  /** Where it was when picked, for elements that do not move. */
  box?: [x: number, y: number, width: number, height: number];
}

/** What the engine says. */
export const remote = createStore({
  state: null as SessionState | null,
  films: {} as Record<string, Film>,
  /** Per view, the latest film whose motion is known. It stands in while a newer one is being made. */
  shown: { current: null, proposed: null, previous: null } as Record<View, string | null>,
  problem: null as string | null,
});

/** What only this window cares about. */
export const ui = createStore({
  view: 'current' as View,
  mode: 'stage' as 'stage' | 'sheet',
  tool: 'select' as 'select' | 'click' | 'hover',
  /** How the sheet looks: number of frames, zoomed in on the selection, both versions. */
  cells: 12,
  crop: true,
  both: false,
  selected: null as Selection | null,
  /** An element pointed at, in the page or in the timeline. */
  hovered: null as string | null,
  /** The visible part of the timeline, or null for all of it. */
  span: null as { fromUs: number; toUs: number } | null,
  /** A bar just dragged, shown in its new place until another film replaces this one. */
  held: null as { key: string; startUs: number; durationUs: number; film: string } | null,
  dialog: null as 'connect' | 'shortcuts' | 'action' | null,
  /** A contact sheet to look at, by item number. */
  sheet: null as number | null,
  replyTo: null as number | null,
  /** An item in the conversation to bring into view. */
  focusItem: null as number | null,
  toast: null as string | null,
});

const KEEP_FILMS = 8;
const calls = new Map<number, { resolve(value: any): void; reject(error: Error): void }>();
const frameListeners = new Set<(key: string) => void>();
const queued: unknown[] = [];
let port: MessagePort | null = null;
let nextCall = 1;

export function onFrame(listener: (key: string) => void) {
  frameListeners.add(listener);
  return () => { frameListeners.delete(listener); };
}

function film(key: string): Film {
  const { films } = remote.get();
  const known = films[key];
  if (known) return known;
  const added: Film = { key, timesUs: [], timeline: null, done: false, frames: new Map(), have: [] };
  const needed = [...Object.values(remote.get().state?.shots ?? {}), ...Object.values(remote.get().shown)];
  const spare = Object.keys(films).filter((k) => !needed.includes(k)).slice(0, Math.max(0, Object.keys(films).length - KEEP_FILMS + 1));
  remote.set({ films: { ...Object.fromEntries(Object.entries(films).filter(([k]) => !spare.includes(k))), [key]: added } });
  return added;
}

function updateShown(samePage = true) {
  const { state, films, shown } = remote.get();
  if (!state) return;
  const next = (view: View) => {
    const key = state.shots[view];
    if (key && films[key]?.timeline) return key;
    return key && samePage ? shown[view] : null;
  };
  const after = { current: next('current'), proposed: next('proposed'), previous: next('previous') };
  if (VIEWS.some((v) => after[v] !== shown[v])) remote.set({ shown: after });
  const { held, view } = ui.get();
  if (held && held.film !== after.current && held.film !== after.proposed) ui.set({ held: null });
  if (!state.shots[view]) ui.set({ view: 'current' });
}

function handle(message: FromEngine) {
  if ('state' in message) {
    const samePage = JSON.stringify(message.state.page) === JSON.stringify(remote.get().state?.page);
    if (!samePage) ui.set({ selected: null, hovered: null, span: null, held: null, view: 'current', tool: 'select' });
    remote.set({ state: message.state });
    for (const key of Object.values(message.state.shots)) if (key && !remote.get().films[key]) { film(key); void send('replay', { key }); }
    updateShown(samePage);
  } else if ('take' in message) {
    const { take } = message;
    remote.set({ films: { ...remote.get().films, [take.key]: { ...film(take.key), ...take } } });
    updateShown();
  } else if ('frame' in message) {
    const { key, us, data } = message.frame;
    const { frames, have } = film(key);
    if (!frames.has(us)) {
      let i = have.length;
      while (i > 0 && have[i - 1]! > us) i--;
      have.splice(i, 0, us);
    }
    frames.set(us, new Blob([data as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }));
    for (const listener of frameListeners) listener(key);
  } else if ('problem' in message) {
    remote.set({ problem: message.problem });
  } else if ('notice' in message) {
    toast(message.notice);
  } else {
    const call = calls.get(message.id);
    calls.delete(message.id);
    if (message.error !== undefined) call?.reject(new Error(message.error));
    else call?.resolve(message.result);
  }
}

window.addEventListener('message', (event) => {
  if (event.data !== 'jatraa-port' || event.source !== window) return;
  // The engine starts afresh after a crash, and its films with it.
  for (const { reject } of calls.values()) reject(new Error('The engine restarted. Try that again.'));
  calls.clear();
  if (port) remote.set({ films: {}, shown: { current: null, proposed: null, previous: null } });
  port?.close();
  port = event.ports[0]!;
  port.onmessage = ({ data }) => handle(data as FromEngine);
  for (const message of queued.splice(0)) port.postMessage(message);
});

function send(method: string, params?: unknown): Promise<any> {
  const id = nextCall++;
  return new Promise((resolve, reject) => {
    calls.set(id, { resolve, reject });
    if (port) port.postMessage({ id, method, params });
    else queued.push({ id, method, params });
  });
}

/** Asks the engine for something. */
export function call<M extends keyof HumanMethods>(method: M, ...[params]: Parameters<HumanMethods[M]>): Promise<Awaited<ReturnType<HumanMethods[M]>>> {
  return send(method, params);
}

let toastTimer = 0;
export function toast(text: string) {
  ui.set({ toast: text });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ui.set({ toast: null }), 7000);
}

/** Like call, for buttons: a failure is shown to the person. Resolves to whether it worked. */
export function perform<M extends keyof HumanMethods>(method: M, ...params: Parameters<HumanMethods[M]>): Promise<boolean> {
  return call(method, ...params).then(() => true, (error: Error) => { toast(error.message); return false; });
}


const VIEWS: View[] = ['current', 'proposed', 'previous'];
type Remote = ReturnType<typeof remote.get>;
const shownFilm = (s: Remote, view: View): Film | null => s.films[s.shown[view] ?? ''] ?? null;
/** The view a comparison is made with: the proposal while there is one, otherwise what came before. */
export const otherView = (state: SessionState, view: View): View | null => {
  if (view !== 'current') return 'current';
  return state.shots.proposed ? 'proposed' : state.shots.previous ? 'previous' : null;
};

export const useView = (): View => ui.use((s) => s.view);

/** The film on screen. Its motion is known, though not all of its frames may be there yet. */
export function useFilm(): Film | null {
  const view = useView();
  return remote.use((s) => shownFilm(s, view));
}

/** The film to compare with, if any. */
export function useOther(): Film | null {
  const view = useView();
  return remote.use((s) => { const other = s.state && otherView(s.state, view); return other && shownFilm(s, other); });
}

/** A newer film is on its way. */
export function useUpdating(): boolean {
  const view = useView();
  return remote.use((s) => !!s.state && s.state.shots[view] !== s.shown[view]);
}
