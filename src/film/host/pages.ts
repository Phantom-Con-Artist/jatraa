import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Media } from '../format.ts';
import { isInside } from '../project.ts';
import { AS_SCRIPT, OWN, SOURCES } from '../web/talk.ts';
import { bundle, CodeError, type Bundle } from './bundle.ts';
import { isNoise, Kept, type Served } from './kept.ts';
import { NotFound, readBody, sendFile, type LocalServer } from './server.ts';

const BUILD = fileURLToPath(new URL('../../../build/', import.meta.url));
/** What a page is made from: a layer's html, its code, or something with an address. */
export interface PageSource { html?: string; code?: string; src?: string; css?: string }
/** What a page may reach. It can load what it likes over the keeper, but has no lasting connections, forms or frames of others. */
const RULES = "default-src * data: blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src http: https: data: blob:; frame-src 'self' data: blob:; object-src 'none'; form-action 'self'; worker-src 'self' blob: data:";
const STAGE_RULES = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-src 'self'; worker-src 'self'; connect-src 'self'";
const CODE = /\.(tsx|ts|jsx|js|mjs)$/i;
const MOST_OPEN = 200;

export const isAddress = (src: string): boolean => /^https?:\/\//i.test(src);
/** Interfaces ask for the fonts of other systems. In their place come some that look alike and are the same on every computer. */
const ALIKE: Record<string, string[]> = { Inter: ['-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'SF Pro Display', 'ui-sans-serif', 'Segoe UI', 'Helvetica Neue'], 'JetBrains Mono': ['ui-monospace', 'SF Mono', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas'] };
const standIns = (css: string): string => (process.platform === 'linux' ? Object.entries(ALIKE).flatMap(([font, names]) => { const faces = css.match(new RegExp(`@font-face\\s*\\{[^}]*font-family: '${font}'[^}]*\\}`, 'g')) ?? []; return names.flatMap((name) => faces.map((face) => face.replace(`'${font}'`, `'${name}'`))); }).join('\n') : '');
const changedAt = (path: string): number => { try { return statSync(path).mtimeMs; } catch { return 0; } };
/**
 * The text of a page from elsewhere. Its own rules about what it may load would keep out the film, and a
 * page that turns into another one after a while has to wait for the film's clock.
 */
function siteText(bytes: Buffer, type: string): string {
  const named = /charset=["']?([\w-]+)/i;
  const charset = named.exec(type)?.[1] ?? named.exec(bytes.subarray(0, 2048).toString('latin1'))?.[1] ?? 'utf-8';
  let text: string;
  try { text = new TextDecoder(charset).decode(bytes); } catch { text = bytes.toString(); }
  return text.replace(/<link\s[^>]*\brel\s*=\s*["']?(prefetch|prerender)\b[^>]*>/gi, '').replace(/<meta\s[^>]*http-equiv\s*=\s*["']?(content-security-policy(-report-only)?|refresh)\b[^>]*>/gi, (tag, what: string) => (/refresh/i.test(what) ? tag.replace(/http-equiv\s*=\s*["']?refresh["']?/i, 'name="jatraa-refresh"') : ''));
}
const plainText = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Whether two addresses belong to one site: www. makes no difference, nor how it is reached. */
const sameSite = (a: string, b: string): boolean => { const [one, two] = [a, b].map((origin) => origin.replace(/^https?:\/\/(www\.)?/, '')); return one === two; };
/** What is asked along with an address, as a browser would. */
const asked = ({ site }: Page, request?: IncomingMessage, type?: string): Record<string, string> => ({
  ...(request?.headers.accept && { accept: request.headers.accept }),
  ...(request?.method === 'POST' && { 'content-type': type ?? request.headers['content-type'] ?? 'text/plain', ...(site && { origin: site }) }),
  ...(site && { referer: `${site}/` }),
});
/** Writes out in full what a file names beside itself. */
const rebased = (text: string, css: boolean, from: string): string => {
  const full = (address: string) => { try { return new URL(address, from).href; } catch { return address; } };
  if (css) return text.replace(/(url\(\s*["']?|@import\s+["'])(?![a-z][a-z\d+.-]*:|#|\/\/)([^"')\s]+)/gi, (_, before: string, address: string) => `${before}${full(address)}`);
  return text.replace(/(\bfrom\s*["']|\bimport\s*\(?\s*["'])(\.{0,2}\/[^"']+)/g, (_, before: string, address: string) => `${before}${full(address)}`);
};
const escapes = (text: string) => text.replace(/<\/(style|script)/gi, '<\\/$1');

/** Puts what Jatraa needs in front of everything else in a page, but behind its doctype. It also notes down where that is, so that places in errors can be told as the author knows them. */
export function withLead(html: string, lead: string, before = 0): string {
  const place = /<head(?:\s[^>]*)?>/i.exec(html) ?? /<html(?:\s[^>]*)?>/i.exec(html) ?? /^(?:\s|<!--[\s\S]*?-->)*<!doctype[^>]*>/i.exec(html);
  const at = place ? place.index + place[0].length : 0;
  const line = html.slice(0, at).split('\n').length;
  const noted = lead.replace('<script ', () => `<script data-lead="${line} ${'0'.repeat(8)}" `);
  return `${html.slice(0, at)}${noted.replace('0'.repeat(8), String(noted.length + before).padStart(8, '0'))}${html.slice(at)}`;
}

interface Page { source: PageSource; /** Where the page itself lies. */ path: string; /** The site it is from. */ site: string | null; bundle?: Promise<Bundle>; /** Files it was made of, and when they were last changed. */ files: Map<string, number>; used: number }

/**
 * Serves live pages, each under an address that nobody can guess and that is a site of its own to the
 * browser. A page therefore runs apart from Jatraa and from other pages, in a process of its own.
 */
export class Pages {
  readonly kept: Kept;
  readonly #folder: string;
  readonly #media: (id: string) => Media | undefined;
  readonly #fonts: () => Media[];
  readonly #pages = new Map<string, Page>();
  #server: Promise<Server> | null = null;
  #turn = 0;

  /** Pages are opened through the film's own server, and then have one to themselves. */
  constructor(server: LocalServer, folder: string, { media = () => undefined, fonts = () => [] }: { media?: (id: string) => Media | undefined; fonts?: () => Media[] } = {}) {
    this.#folder = resolve(folder);
    this.#media = media;
    this.#fonts = fonts;
    this.kept = new Kept(folder);
    server.on('page', async (request, response, [what]) => {
      const body = JSON.parse((await readBody(request, 50 << 20)).toString()) as unknown;
      const answer = Buffer.from(JSON.stringify(what === 'stale' ? (body as string[]).filter((label) => this.isStale(label)) : await this.open(body as PageSource)));
      response.writeHead(200, { 'content-type': 'application/json', 'content-length': answer.length, 'cache-control': 'no-store' }).end(answer);
    });
  }

  #start(): Promise<Server> {
    return (this.#server ??= new Promise((done, fail) => {
      const server = createServer((request, response) => {
        const [, door, label] = /^(k\d\.)?([a-z0-9]{20,})\.localhost(?::\d+)?$/.exec(request.headers.host ?? '') ?? [];
        const page = label ? this.#pages.get(label) : null;
        // The keeper comes in by other doors, and gets nothing else there than what is kept.
        if (page && door) { if (request.url?.startsWith(`${OWN}kept?`) && request.headers.origin === `http://${request.headers.host!.slice(door.length)}`) response.setHeader('access-control-allow-origin', request.headers.origin); else { response.writeHead(404).end(); return; } }
        if (!page) { response.writeHead(404).end(); return; }
        this.#answer(page, request, response).catch((error: Error) => {
          if (response.headersSent) response.destroy();
          // Somebody clicked on a link that leads nowhere. The film goes on, and is told.
          else if (request.headers['sec-fetch-mode'] === 'navigate' && !request.url!.startsWith(OWN)) this.#html(page, response, `<!doctype html><html><head><meta charset="utf-8"></head><body style="font:16px/1.5 Inter;color:#777;padding:2em">${plainText(error.message)}</body></html>`, { missing: error.message });
          else response.writeHead(error instanceof NotFound ? 404 : 502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end(error.message);
        });
      });
      server.keepAliveTimeout = 60_000;
      server.once('error', fail);
      server.listen(0, '127.0.0.1', () => done(server));
      server.unref();
    }));
  }

  /** Gives a page an address of its own, and says where its stage is, or why there is nothing to show. */
  async open(source: PageSource): Promise<{ label: string; url?: string; error?: string }> {
    const page: Page = { source, path: '/', site: null, files: new Map(), used: ++this.#turn };
    const label = randomBytes(12).toString('hex');
    // It is known even when it cannot be shown, to notice when that changes.
    this.#pages.set(label, page);
    while (this.#pages.size > MOST_OPEN) this.#pages.delete([...this.#pages].sort((a, b) => a[1].used - b[1].used)[0]![0]);
    try { await this.#read(page); } catch (error) { return { label, error: (error as Error).message }; }
    const { port } = (await this.#start()).address() as AddressInfo;
    return { label, url: `http://${label}.localhost:${port}${OWN}stage.html?${new URLSearchParams({ page: page.path })}` };
  }
  async #read(page: Page) {
    const { html, code, src: place = '' } = page.source;
    const [src = '', part] = isAddress(place) ? [place] : (place.split('#') as [string, string?]);
    // An address or a file counts before what is written in the layer itself, so that one can go back to that.
    if (!src) { if (code && !html) await this.#build(page, { code }); return; }
    if (isAddress(src)) {
      const url = new URL(src);
      const place = (at: URL) => { page.site = at.origin; page.path = `${at.pathname}${at.search}`; };
      place(url);
      if (/^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|.+\.local|10\..+|192\.168\..+|172\.(1[6-9]|2\d|3[01])\..+)$/.test(url.hostname)) for (const list of ['inside', 'passing'] as const) this.kept[list] = [...new Set([...this.kept[list], url.host])]; // a site that is being built
      place(new URL((await this.#site(page, page.path)).from)); // Says at once when it cannot be reached. When it has moved, its links belong to where it is now.
      page.path += url.hash;
      return;
    }
    const path = this.#path(src);
    this.#uses(page, path);
    if (!existsSync(path) || !statSync(path).isFile()) throw new CodeError(`there is no file ${src} in the film’s folder`);
    if (CODE.test(src)) { await this.#build(page, { file: src }); if (part) page.path = `/?composition=${encodeURIComponent(part)}`; } else page.path = `/${relative(this.#folder, path).split(sep).map(encodeURIComponent).join('/')}`;
  }

  /** Whether any file that a page was made of has changed since it was opened. */
  isStale(label: string): boolean {
    const page = this.#pages.get(label);
    if (!page) return false;
    return [...page.files].some(([path, at]) => changedAt(path) !== at);
  }

  #path(file: string): string { if (!isInside(file)) throw new CodeError(`"${file}" is outside the film’s folder`); return resolve(this.#folder, file); }
  /** Remembers how a file was, or that it was not there. */
  #uses(page: Page, path: string) { if (!page.files.has(path)) page.files.set(path, changedAt(path)); }
  async #build(page: Page, what: { code?: string; file?: string }) {
    page.bundle = bundle({ ...what, folder: this.#folder, kept: this.kept, uses: (file) => this.#uses(page, file) });
    await page.bundle;
  }

  /** The styles of the film's own fonts, and of those that come with Jatraa. */
  #fontStyles(): string {
    const own = this.#fonts().map((m) => `@font-face{font-family:${JSON.stringify(m.family)};src:url("/${m.file.split('/').map(encodeURIComponent).join('/')}");font-weight:${m.weight ?? '400'};font-style:${m.style ?? 'normal'};font-display:block}`);
    let all = '';
    try { all = readFileSync(join(BUILD, 'film-fonts.css'), 'utf8'); } catch { /* it has not been built */ }
    return `${all}\n${standIns(all)}\n${own.join('\n')}`;
  }

  #lead({ source: { css }, site }: Page, bare: boolean): string {
    // A canvas is drawn in the wrong place unless something moves it, even by nothing. What is out of sight has to be drawn too.
    // The frame around what has the focus is the browser's own as long as the page has none, so it is in the lowest layer.
    const styles = `@layer jatraa{:where([data-jatraa-focus-visible]){outline:-webkit-focus-ring-color auto 1px}}:where(canvas){transform:translate(0,0)}*{content-visibility:visible!important}${bare ? ':where(body){margin:0}' : ''}`;
    return `<script src="${OWN}page.js"${site ? ` data-site="${site}"` : ''}></script><link rel="stylesheet" href="${OWN}fonts.css"><style>${styles}</style>${css ? `<script>{const own=new CSSStyleSheet();own.replaceSync(${escapes(JSON.stringify(css))});document.adoptedStyleSheets=[...document.adoptedStyleSheets,own]}</script>` : ''}`;
  }

  #send(response: ServerResponse, type: string, body: string | Buffer, more: Record<string, string> = {}) { const bytes = Buffer.from(body as string); response.writeHead(200, { 'content-type': type, 'content-length': bytes.length, 'cache-control': 'no-cache', ...more }).end(bytes); }
  #html(page: Page, response: ServerResponse, text: string, { bare = false, before = 0, missing = '' }: { bare?: boolean; before?: number; /** Why this is not what was asked for. */ missing?: string } = {}) { this.#send(response, 'text/html; charset=utf-8', withLead(text, `${this.#lead(page, bare)}${missing && `<meta name="jatraa-missing" content="${plainText(missing)}">`}`, before), { 'content-security-policy': RULES }); }

  async #answer(page: Page, request: IncomingMessage, response: ServerResponse) {
    page.used = ++this.#turn;
    const url = new URL(request.url ?? '/', 'http://page.localhost');
    const send = (type: string, body: string | Buffer, more?: Record<string, string>) => this.#send(response, type, body, more);
    const html = (text: string, how?: { bare?: boolean; before?: number; missing?: string }) => this.#html(page, response, text, how);
    if (url.pathname.startsWith(OWN)) {
      const name = url.pathname.slice(OWN.length);
      switch (name) {
        case 'stage.html': send('text/html; charset=utf-8', `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;overflow:hidden}canvas,iframe{display:block;position:absolute;left:0;top:0;border:0}</style><canvas layoutsubtree content="drawable"></canvas><script src="stage.js"></script>`, { 'content-security-policy': STAGE_RULES, 'origin-agent-cluster': '?1' }); return;
        case 'stage.js': case 'page.js': case 'keeper.js': send('text/javascript', readFileSync(join(BUILD, 'web', name)), { 'service-worker-allowed': '/' }); return;
        case 'fonts.css': send('text/css', this.#fontStyles()); return;
        case 'code.js': if (!page.bundle) throw new NotFound('there is no code'); send('text/javascript', (await page.bundle).js); return;
        case 'where': send('text/plain; charset=utf-8', (await page.bundle)?.whereIs(Number(url.searchParams.get('line')), Number(url.searchParams.get('column'))) ?? ''); return;
        case 'kept': await this.#kept(page, url.searchParams, request, response); return;
      }
      if (name.startsWith('film-fonts/')) { await sendFile(response, join(BUILD, 'film-fonts', name.slice(11).replace(/[^\w.-]/g, ''))); return; }
      throw new NotFound('there is no such file');
    }
    const path = decodeURIComponent(url.pathname);
    if (page.site) {
      if (isNoise(`${page.site}${request.url}`)) { response.writeHead(204, { 'cache-control': 'no-store' }).end(); return; }
      const got = await this.#site(page, `${url.pathname}${url.search}`, request);
      if (!/html/.test(got.type) || request.headers['sec-fetch-dest'] === 'empty') { await this.#give(got, request, response); return; }
      const [at, there] = [new URL(got.from), new URL(page.site)];
      if (request.headers['sec-fetch-mode'] === 'navigate' && sameSite(at.origin, there.origin) && at.pathname !== url.pathname) { response.writeHead(302, { location: `${at.pathname}${at.search}`, 'cache-control': 'no-store', 'content-length': 0 }).end(); return; }
      html(siteText('path' in got ? readFileSync(got.path) : got.body, got.type), { missing: got.status >= 400 ? `${page.site} answered ${got.status}` : '' });
      return;
    }
    if (path === '/') {
      const { source } = page;
      if (page.bundle) html('<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root" style="position:absolute;inset:0"></div><script src="/.jatraa/code.js"></script></body></html>', { bare: true });
      else { const text = source.html ?? ''; const whole = /<(!doctype|html|head|body)[\s>]/i.test(text); const [start, open] = ['<!doctype html><html><head>', '<meta charset="utf-8"></head><body>']; html(whole ? text : `${start}${open}${text}</body></html>`, { bare: !whole, before: whole ? 0 : start.length + open.length }); }
      return;
    }
    // Beside a page or a component lie the files of the film, but not what Jatraa keeps for itself.
    const place = this.#find(page, path.slice(1));
    if (!place) throw new NotFound(`there is no ${path} in the film`);
    this.#uses(page, place);
    if (/^\.html?$/i.test(extname(place)) && request.headers['sec-fetch-dest'] !== 'empty') { html(readFileSync(place, 'utf8')); return; }
    // The page of a project that has not been built asks for its sources.
    if (SOURCES.test(place) && (request.headers['sec-fetch-dest'] === 'script' || url.searchParams.has(AS_SCRIPT))) { send('text/javascript', (await this.#script(page, place)).js); return; }
    await sendFile(response, place, request);
  }

  /** A file that a page asks for: by its place in the film, or as a site has it, from the folder of the page or one above it. */
  #find(page: Page, file: string): string | null {
    const { src = '' } = page.source;
    const [bases, own] = [[''], src && !isAddress(src) ? src.split('#')[0]! : 'code/_'];
    for (let at = dirname(own); at !== '.' && at !== '/'; at = dirname(at)) bases.push(at);
    const under = file.replace(/^public\//, '');
    const media = this.#media(file.replace(/^media\//, ''));
    for (const place of [...bases.flatMap((base) => [join(base, file), join(base, 'public', under), join(base, `${file}.html`), join(base, file, 'index.html')]), join('media', under), ...(media ? [media.file] : [])]) {
      if (!isInside(place) || (place !== media?.file && !/^(media|code|web|public)\//.test(place.split(sep).join('/')))) continue;
      const path = resolve(this.#folder, place);
      if (statSync(path, { throwIfNoEntry: false })?.isFile()) return path;
    }
    return null;
  }
  readonly #scripts = new Map<string, Promise<Bundle>>();
  #script(page: Page, path: string): Promise<Bundle> {
    const key = `${path} ${changedAt(path)}`;
    let script = this.#scripts.get(key);
    if (!script) this.#scripts.set(key, (script = bundle({ file: relative(this.#folder, path), plain: true, folder: this.#folder, kept: this.kept, uses: (file) => this.#uses(page, file) })));
    return script;
  }

  /** Something of the site that a page is from. */
  async #site(page: Page, path: string, request?: IncomingMessage): Promise<Served> {
    const body = request?.method === 'POST' ? await readBody(request, 20 << 20) : undefined;
    const got = await this.kept.get(`${page.site}${path}`, { headers: asked(page, request), ...(body && { method: 'POST', body }) });
    if (!request && got.status >= 400) throw new CodeError(`${page.site}${path} answered ${got.status}`);
    return got;
  }

  async #kept(page: Page, about: URLSearchParams, request: IncomingMessage, response: ServerResponse) {
    const [address, as] = [about.get('url') ?? '', about.get('as')];
    if (!/^https?:\/\//.test(address)) throw new NotFound('that is no address');
    if (isNoise(address)) { const [type, body] = as === 'style' ? ['text/css', ''] : as === 'script' ? ['text/javascript', ''] : ['application/json', '{}']; response.writeHead(200, { 'content-type': type, 'content-length': body.length, 'cache-control': 'no-store' }).end(body); return; }
    const method = (about.get('method') ?? 'GET').replace('HEAD', 'GET');
    const body = request.method === 'POST' ? await readBody(request, 20 << 20) : undefined;
    const got = await this.kept.get(address, { method, body, headers: asked(page, request, about.get('type') ?? undefined) });
    // It was sent on to another folder, and what it names beside itself lies there.
    if (/css|javascript/.test(got.type) && new URL('.', got.from).href !== new URL('.', address).href) { this.#send(response, got.type, rebased('path' in got ? readFileSync(got.path, 'utf8') : got.body.toString(), /css/.test(got.type), got.from)); return; }
    await this.#give(got, request, response);
  }

  async #give(got: Served, request: IncomingMessage, response: ServerResponse) {
    if ('body' in got) { response.writeHead(got.status, { 'content-type': got.type, 'content-length': got.body.length, 'cache-control': 'no-store' }).end(got.body); return; }
    await sendFile(response, got.path, request, got.type);
  }

  async close() { this.kept.save(); const server = await this.#server?.catch(() => null); server?.closeAllConnections(); server?.close(); }
}
