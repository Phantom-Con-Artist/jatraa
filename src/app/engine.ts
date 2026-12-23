import type { MessagePortMain } from 'electron';
import { pagesRoom } from '../agent.ts';
import { filmRoom } from '../film/agent.ts';
import { personMethods, type FromFilms, type PersonMethods } from '../film/person.ts';
import { Workshop } from '../film/workshop.ts';
import { humanMethods, type HumanMethods } from '../human.ts';
import { listen } from '../link.ts';
import { Session, type SessionState } from '../session.ts';
import { Store } from '../store.ts';
import type { Take } from '../studio.ts';

/**
 * Runs the session in a process of its own, so that heavy analysis never freezes the window.
 * The window talks to it over a private port, agents over the local socket.
 */

export type ToEngine = { id: number; params?: unknown } & ({ method: keyof HumanMethods | 'replay' } | { film: keyof PersonMethods });
export type FromEngine =
  | { id: number; result?: unknown; error?: string }
  /** Everything about films. */
  | { films: FromFilms }
  | { state: SessionState }
  | { take: Omit<Take, 'frames'> }
  | { frame: { key: string; us: number; data: Uint8Array } }
  | { problem: string }
  /** Something to tell the person once, such as a page that would not open. */
  | { notice: string };

const store = new Store(process.argv[2]!);
const session = new Session({ shared: true, store });
const workshop = new Workshop({ shared: true });
const methods = humanMethods(session, store) as Record<string, (params: any) => unknown>;
const person = personMethods(workshop, (films) => post({ films }), (text) => process.parentPort.postMessage({ notify: text }));
let window: MessagePortMain | null = null;
/** Takes the current window has heard of. */
let introduced = new Set<string>();
let problem: string | null = null;
/** Kept until there is a window to show it. */
let notice: string | null = null;

const post = (message: FromEngine) => window?.postMessage(message);

function tellNotice() {
  if (!window || notice === null) return;
  post({ notice });
  notice = null;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function introduce({ key, timesUs, timeline, done, error }: Take) {
  introduced.add(key);
  post({ take: { key, timesUs, timeline, done, ...(error !== undefined && { error }) } });
}

function sendFrame(take: Take, us: number) {
  if (!introduced.has(take.key)) introduce(take);
  post({ frame: { key: take.key, us, data: take.frames.get(us)! } });
}

function replay(key: string) {
  const take = session.studio!.takes.get(key);
  if (!take) return;
  introduce(take);
  for (const us of take.frames.keys()) sendFrame(take, us);
}

session.on('state', () => post({ state: session.state }));
session.studio!.on('timeline', introduce).on('frame', sendFrame).on('end', introduce);
session.on('notify', (notice) => process.parentPort.postMessage({ notify: notice }));
// Remembered outside this process, in case it has to be started again.
workshop.on('shown', () => process.parentPort.postMessage({ shown: workshop.shown?.folder ?? null }));

function connect(port: MessagePortMain) {
  window?.close();
  window = port;
  introduced = new Set();
  port.on('message', async ({ data }: { data: ToEngine }) => {
    const { id, params } = data;
    try {
      if ('film' in data) {
        if (!Object.hasOwn(person.methods, data.film)) throw new Error(`Unknown request: ${data.film}`);
        post({ id, result: await person.methods[data.film](params as never) });
        return;
      }
      const { method } = data;
      if (method === 'replay') { replay((params as { key: string }).key); post({ id }); return; }
      if (!Object.hasOwn(methods, method)) throw new Error(`Unknown request: ${method}`);
      post({ id, result: await methods[method]!(params) });
    } catch (error) {
      post({ id, error: message(error) });
    }
  });
  port.start();
  post({ state: session.state });
  person.tell();
  if (problem) post({ problem });
  tellNotice();
}

process.parentPort.on('message', async ({ data, ports }) => {
  if (data.window) connect(ports[0]!);
  if (data.open || data.film) try { await (data.film ? person.methods.open({ target: data.film }) : methods.open!(data.open)); } catch (error) { notice = message(error); tellNotice(); }
  if (data.resume) {
    const [page] = store.recent(1);
    if (page) await session.open('human', page).catch(() => {}); // the start screen is there instead
  }
  if (data.quit) { await Promise.all([session.close(), workshop.close()]); process.exit(0); }
});

listen({ film: filmRoom(workshop), pages: pagesRoom(session) }).catch((error: Error) => { problem = `Agents cannot join: ${error.message}`; post({ problem }); });
