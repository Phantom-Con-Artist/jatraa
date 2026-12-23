import type { FromEngine } from '../engine.ts';

/** The window's line to the engine. */
type Answer = Extract<FromEngine, { id: number }>;
export type News = Exclude<FromEngine, { id: number }>;

const calls = new Map<number, { resolve(value: any): void; reject(error: Error): void }>();
const queued: unknown[] = [];
const listeners = new Set<(news: News) => void>();
const restarts = new Set<() => void>();
let port: MessagePort | null = null;
let next = 1;

/** Hears everything the engine says without being asked. */
export const onNews = (listener: (news: News) => void) => { listeners.add(listener); };
/** The engine starts afresh after a crash, and what it had made is gone. */
export const onRestart = (listener: () => void) => { restarts.add(listener); };

export function send(what: { method: string } | { film: string }, params?: unknown): Promise<any> {
  const id = next++;
  return new Promise((resolve, reject) => {
    calls.set(id, { resolve, reject });
    const message = { id, ...what, params };
    if (port) port.postMessage(message); else queued.push(message);
  });
}

window.addEventListener('message', (event) => {
  if (event.data !== 'jatraa-port' || event.source !== window) return;
  for (const { reject } of calls.values()) reject(new Error('The engine restarted. Try that again.'));
  calls.clear();
  if (port) for (const listener of restarts) listener();
  port?.close();
  port = event.ports[0]!;
  port.onmessage = ({ data }: { data: FromEngine }) => {
    if (!('id' in data)) { for (const listener of listeners) listener(data); return; }
    const { id, result, error } = data as Answer;
    const call = calls.get(id);
    calls.delete(id);
    if (error !== undefined) call?.reject(new Error(error)); else call?.resolve(result);
  };
  for (const message of queued.splice(0)) port.postMessage(message);
});
