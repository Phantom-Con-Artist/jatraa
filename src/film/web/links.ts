import type { PageTime } from './time.ts';

/**
 * Links, forms and everything else by which a page turns into another one. That happens by the film's
 * clock: time stands still until the next page is there. A site's own full address leads to its copy
 * in the film, and nothing leads out of the film.
 */

/** The pages of one visit, so that Back finds its way. */
export type Trail = string[];

const bare = (origin: string): string => origin.replace(/^https?:\/\/(www\.)?/, '');

export function takeLinks(time: PageTime, site: string, trail: Trail): void {
  const w = window as any;
  const here = () => `${location.pathname}${location.search}${location.hash}`;
  /** Where an address leads in the film, or null when it leads out of it. */
  const inside = (address: string): string | null => {
    const to = new URL(address, document.baseURI);
    return to.origin === location.origin || (site && bare(to.origin) === bare(site)) ? `${to.pathname}${to.search}${to.hash}` : null;
  };

  w.navigation?.addEventListener('navigate', (event: any) => {
    const { destination, downloadRequest, hashChange } = event;
    if (hashChange || destination.sameDocument) return;
    if (typeof downloadRequest === 'string') { event.preventDefault(); return; }
    if (new URL(destination.url).origin === location.origin) return;
    event.preventDefault();
    const own = inside(destination.url);
    // A site that insists on its own address has got there already.
    if (own !== null) { if (own !== here()) queueMicrotask(() => { location.href = own; }); return; }
    time.remark({ kind: 'note', text: `wants to go to ${destination.url.slice(0, 200)}, which is another site. The film stays where it is` });
  });
  let returning = false;
  addEventListener('beforeunload', () => { if (!returning) trail.push(here()); time.leave(); });
  addEventListener('submit', (event) => { const form = event.target as HTMLFormElement; const own = inside(form.action); if (own !== null) form.action = own; });
  w.open = (address?: string) => { if (address) location.href = address; return null; };

  // A jump within the page goes by the film's clock too, and what would open a new window opens here.
  addEventListener('click', (event) => {
    const link = (event.composedPath() as Element[]).find((one) => one instanceof HTMLAnchorElement && one.href) as HTMLAnchorElement | undefined;
    if (!link || event.defaultPrevented) return;
    const to = new URL(link.href);
    if (link.target && link.target !== '_self') { event.preventDefault(); location.href = link.href; return; }
    const own = /^https?:$/.test(to.protocol) ? inside(link.href) : null;
    if (own === null || own.split('#')[0] !== here().split('#')[0] || !link.href.includes('#')) return;
    event.preventDefault();
    const old = location.href;
    if (own !== here()) { history.pushState(null, '', own); dispatchEvent(new HashChangeEvent('hashchange', { oldURL: old, newURL: location.href })); }
    const name = decodeURIComponent(to.hash.slice(1));
    const target = name ? document.getElementById(name) ?? document.getElementsByName(name)[0] : null;
    if (target) target.scrollIntoView(); else if (!name || name === 'top') window.scrollTo({ top: 0 });
  });

  // The browser counts the pages of all frames together, so going back would move something else.
  const real = { push: history.pushState.bind(history), replace: history.replaceState.bind(history) };
  const steps: Array<{ state: unknown; url: string }> = [{ state: null, url: location.href }];
  let at = 0;
  const local = (url: string | URL | null | undefined) => (url === null || url === undefined ? location.href : inside(String(url)) ?? String(url));
  Object.assign(history, {
    pushState(state: unknown, _: string, url?: string | URL | null) { real.replace(state, '', local(url)); steps.splice(++at, Infinity, { state, url: location.href }); },
    replaceState(state: unknown, _: string, url?: string | URL | null) { real.replace(state, '', local(url)); steps[at] = { state, url: location.href }; },
    go(by = 0) {
      if (!by) { location.reload(); return; }
      const next = steps[at + by];
      // Out of this page there is only the way back to the one before.
      if (!next) { if (by < 0 && trail.length) { returning = true; location.href = trail.pop()!; } return; }
      at += by;
      const old = location.href;
      setTimeout(() => {
        real.replace(next.state, '', next.url);
        dispatchEvent(new PopStateEvent('popstate', { state: next.state }));
        if (old.split('#')[0] === next.url.split('#')[0] && old !== next.url) dispatchEvent(new HashChangeEvent('hashchange', { oldURL: old, newURL: next.url }));
      });
    },
    back() { history.go(-1); }, forward() { history.go(1); },
  });
  Object.defineProperty(history, 'length', { configurable: true, get: () => trail.length + steps.length });

  // Pages that go on by themselves after a while do so by the film's clock.
  document.addEventListener('DOMContentLoaded', () => {
    const [, wait, to] = /^\s*([\d.]+)\s*(?:[;,]\s*(?:url\s*=)?\s*["']?(.*?)["']?)?\s*$/is.exec(document.querySelector<HTMLMetaElement>('meta[name="jatraa-refresh"]')?.content ?? '') ?? [];
    if (wait !== undefined && to) setTimeout(() => { location.href = to; }, Number(wait) * 1000);
  });
}
