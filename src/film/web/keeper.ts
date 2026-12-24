/// <reference lib="webworker" />
import { AS_SCRIPT, OWN, SOURCES, type Traffic } from './talk.ts';

/**
 * Stands between a page and the network. Files of the film come from its own folder. Everything from
 * elsewhere is asked of Jatraa, which fetches it once and keeps it with the film, so that the page
 * looks the same tomorrow and without a network. Since it then comes from the page's own address,
 * the browser also lets the film draw it.
 */
const worker = self as unknown as { skipWaiting(): Promise<void>; clients: { claim(): Promise<void>; matchAll(options: object): Promise<Array<{ postMessage(message: unknown): void }>> }; location: Location; addEventListener(type: string, listener: (event: any) => void): void };

const traffic: Traffic = { open: 0, files: 0, early: 0, moves: 0 };
const tell = async (what: Array<'open' | 'files' | 'early'>, by: number) => { for (const one of what) traffic[one] += by; traffic.moves++; for (const client of await worker.clients.matchAll({ includeUncontrolled: true })) client.postMessage(traffic); };
const isEarly = ({ headers }: Request) => headers.has('next-router-prefetch') || /prefetch/.test(`${headers.get('purpose')} ${headers.get('sec-purpose')}`);
const counted = async (request: Request, answer: Promise<Response>): Promise<Response> => {
  const what: Array<'open' | 'files' | 'early'> = isEarly(request) ? ['early'] : request.destination ? ['open', 'files'] : ['open'];
  void tell(what, 1);
  try { return await answer; } finally { void tell(what, -1); }
};

/** A browser asks one server for six things at a time. Under several names it can be asked for more. */
const DOORS = 8;
let door = 0;
async function kept(request: Request): Promise<Response> {
  const headers: Record<string, string> = {};
  for (const name of ['range', 'accept']) { const value = request.headers.get(name); if (value) headers[name] = value; }
  const plain = request.method === 'GET' || request.method === 'HEAD';
  // All the rest is said in the address, or the browser would ask for permission first.
  const about = new URLSearchParams({ url: request.url, method: request.method, as: request.destination, ...(!plain && { type: request.headers.get('content-type') ?? 'text/plain' }) });
  const { protocol, host } = worker.location;
  const { status, statusText, headers: got, body } = await fetch(`${protocol}//k${door++ % DOORS}.${host}${OWN}kept?${about}`, { method: plain ? 'GET' : 'POST', headers, credentials: 'omit', ...(plain ? {} : { body: new Blob([await request.arrayBuffer()]) }) });
  // An answer of its own has no address, and what is written in a style sheet then counts from where the page asked for it.
  return new Response([204, 205, 304].includes(status) ? null : body, { status, statusText, headers: got });
}

worker.addEventListener('install', () => void worker.skipWaiting());
worker.addEventListener('activate', (event) => event.waitUntil(worker.clients.claim()));
worker.addEventListener('fetch', (event: { request: Request; respondWith(answer: Promise<Response>): void }) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.mode === 'navigate' || !/^https?:$/.test(url.protocol)) return;
  if (url.origin !== worker.location.origin) event.respondWith(counted(request, kept(request)));
  // On its way through here a request loses what it is for, and sources are only turned into a script when one is asked for.
  else if (request.destination === 'script' && SOURCES.test(url.pathname)) event.respondWith(counted(request, fetch(`${url.pathname}?${AS_SCRIPT}`)));
  else if (!url.pathname.startsWith(OWN)) event.respondWith(counted(request, fetch(request)));
});
