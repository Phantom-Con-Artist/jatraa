/**
 * What a page keeps for its next visit: storage, cookies, databases. What it remembers would make it
 * begin differently, so every visit is the first. While it is there, it remembers as usual, also when
 * it turns into another page of the same site.
 */
export interface Memory { name: string; local: Map<string, string>; session: Map<string, string>; cookies: Map<string, string> }
export const newMemory = (name: string): Memory => ({ name, local: new Map(), session: new Map(), cookies: new Map() });

function storage(kept: Map<string, string>): object {
  const store: Record<string, unknown> = {
    getItem: (k: string) => kept.get(String(k)) ?? null, setItem: (k: string, v: string) => { kept.set(String(k), String(v)); }, removeItem: (k: string) => { kept.delete(String(k)); },
    clear: () => { kept.clear(); }, key: (i: number) => [...kept.keys()][i] ?? null,
  };
  return new Proxy(store, {
    get: (_, k) => (k === 'length' ? kept.size : typeof k === 'string' && k in store ? store[k] : kept.get(String(k))),
    set: (_, k, v) => { kept.set(String(k), String(v)); return true; },
    deleteProperty: (_, k) => { kept.delete(String(k)); return true; },
    has: (_, k) => kept.has(String(k)) || k in store,
    ownKeys: () => [...kept.keys()],
    getOwnPropertyDescriptor: (_, k) => (kept.has(String(k)) ? { value: kept.get(String(k)), enumerable: true, configurable: true, writable: true } : undefined),
  });
}

export function takeMemory({ name, local, session, cookies }: Memory): void {
  const w = window as any;
  const define = (owner: any, key: string, how: PropertyDescriptor) => { try { Object.defineProperty(owner, key, { configurable: true, enumerable: true, ...how }); } catch { /* it stays as it is */ } };
  for (const [key, kept] of [['localStorage', local], ['sessionStorage', session]] as const) { const store = storage(kept); define(w, key, { get: () => store }); }
  define(Document.prototype, 'cookie', {
    get: () => [...cookies].map(([key, value]) => (key ? `${key}=${value}` : value)).join('; '),
    set(text: string) {
      const [pair = '', ...rest] = String(text).split(';').map((part) => part.trim());
      const at = pair.indexOf('=');
      const [key, value] = at < 0 ? ['', pair] : [pair.slice(0, at).trim(), pair.slice(at + 1).trim()];
      const about = new Map(rest.map((part) => { const i = part.indexOf('='); return i < 0 ? [part.toLowerCase(), ''] : [part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim()]; }));
      const over = about.has('max-age') ? Number(about.get('max-age')) <= 0 : about.has('expires') && Date.parse(about.get('expires')!) <= Date.now();
      if (over) cookies.delete(key!); else cookies.set(key!, value!);
    },
  });
  define(w, 'cookieStore', { value: undefined });
  // Several visits to a page have the same address, so the names say to which of them something belongs.
  const own = `${name}:`;
  const named = (owner: any, keys: string[]) => { for (const key of keys) { const real = owner?.[key]; if (typeof real === 'function') define(owner, key, { writable: true, value(this: unknown, what: string, ...rest: unknown[]) { return real.call(this, own + what, ...rest); } }); } };
  named(w.IDBFactory?.prototype, ['open', 'deleteDatabase']);
  named(w.CacheStorage?.prototype, ['open', 'has', 'delete']);
  if (w.BroadcastChannel) w.BroadcastChannel = class extends w.BroadcastChannel { constructor(what: string) { super(own + what); } };
}
