import { createHash } from 'node:crypto';
import { lookup } from 'node:dns';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { Agent, request as plain, type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import { Agent as SecureAgent, request as secure } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createBrotliDecompress, createGunzip, createInflate, createZstdDecompress } from 'node:zlib';

/** One file from elsewhere that a page asked for. */
export interface KeptFile { file: string; type: string; status: number; /** Where it really came from, when it was sent on. */ from?: string }
export interface Answer { status: number; type: string; body: Buffer; from: string }
/** What a page gets: a file, or something that is not kept. */
export type Served = { status: number; type: string; from: string } & ({ path: string } | { body: Buffer });

const MOST = 200 << 20;
/** Some servers give old formats, or nothing, to those they do not know. So it says what it can show, and who it is. */
const { version } = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as { version: string };
const BROWSER = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Jatraa/${version} Chrome/156.0.0.0 Safari/537.36`;

const inner = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) inner.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]] as const) inner.addSubnet(net, bits, 'ipv6');
/** Whether an address is this computer or one in the same house. */
export const isInner = (address: string): boolean => { const v4 = /^::ffff:([\d.]+)$/i.exec(address)?.[1] ?? address; return isIP(v4) === 4 ? inner.check(v4, 'ipv4') : isIP(address) === 6 ? inner.check(address, 'ipv6') : true; };

const ENDINGS: Record<string, string> = { 'text/css': '.css', 'text/javascript': '.js', 'application/javascript': '.js', 'application/x-javascript': '.js', 'application/json': '.json', 'text/html': '.html', 'image/svg+xml': '.svg', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/avif': '.avif', 'image/gif': '.gif', 'font/woff2': '.woff2', 'font/woff': '.woff', 'video/mp4': '.mp4', 'video/webm': '.webm' };

/** What only counts visitors, asks for cookies or offers to chat. Nobody wants that in a film, and without it a page comes up sooner. */
const NOISE = /(^|\.)(google-analytics\.com|googletagmanager\.com|googleadservices\.com|googlesyndication\.com|doubleclick\.net|connect\.facebook\.net|hotjar\.(com|io)|clarity\.ms|segment\.(com|io)|mixpanel\.com|mxpnl\.com|amplitude\.com|fullstory\.com|heapanalytics\.com|heap-api\.com|posthog\.com|plausible\.io|usefathom\.com|matomo\.cloud|intercom\.io|intercomcdn\.com|crisp\.chat|driftt?\.com|tawk\.to|livechatinc\.com|zdassets\.com|zopim\.com|hs-scripts\.com|hs-analytics\.net|hs-banner\.com|hsadspixel\.net|hscollectedforms\.net|usemessages\.com|cookielaw\.org|onetrust\.com|cookiebot\.(com|eu)|usercentrics\.eu|osano\.com|termly\.io|iubenda\.com|cookieyes\.com|cdn-cookieyes\.com|trustarc\.com|consensu\.org|privacy-mgmt\.com|optimizely\.com|visualwebsiteoptimizer\.com|snap\.licdn\.com|px\.ads\.linkedin\.com|static\.ads-twitter\.com|analytics\.tiktok\.com|bat\.bing\.com|ct\.pinterest\.com|sentry\.io|sentry-cdn\.com|bugsnag\.com|nr-data\.net|newrelic\.com|datadoghq-browser-agent\.com|browser-intake-datadoghq\.com|cloudflareinsights\.com|quantserve\.com|scorecardresearch\.com|adsrvr\.org|criteo\.(com|net)|bizible\.com|marketo\.net|6sc\.co|clearbit(js|scripts)?\.com|rb2b\.com)$/i;
/** The same things under a site's own name, known by where they lie. */
const HIDDEN = /^\/(_vercel\/(insights|speed-insights)\/|cdn-cgi\/(rum|zaraz|challenge-platform)|g\/collect|gtag\/js|array\/phc_|(flags|decide)\/\?v=|i\/v0\/e|[es]\/\?(ip|compression|ver)=)/;
export const isNoise = (url: string): boolean => { try { const { hostname, pathname, search } = new URL(url); return NOISE.test(hostname) || HIDDEN.test(`${pathname}${search}`); } catch { return false; } };

/** It was not even tried. */
class Refused extends Error { constructor(host: string) { super(`${host} is an address in your own network, which pages may not open`); } }
/** It is worth another try. */
class Broken extends Error {}

// A page asks for hundreds of files at once. With a connection for each, servers begin to cut them off.
const lines = { 'https:': new SecureAgent({ keepAlive: true, maxSockets: 10 }), 'http:': new Agent({ keepAlive: true, maxSockets: 10 }) };
/** When nothing is heard for so long, another connection is tried beside it. */
const QUIET = [1500, 4000];
/** When nothing is heard for so long, there is no hope. */
const SILENT = 20_000;

interface Question { method: string; headers: Record<string, string>; body?: Buffer; open: boolean }
interface Reply { status: number; headers: IncomingHttpHeaders; body: Buffer }
/** Asks over one connection. It tells whenever it has heard something. */
async function ask(url: URL, { method, headers, body, open }: Question, fresh: boolean, stop: AbortSignal, heard: () => void): Promise<Reply> {
  const response = await new Promise<IncomingMessage>((done, fail) => {
    const asked = (url.protocol === 'https:' ? secure : plain)(url, {
      method, signal: stop, timeout: SILENT, headers: { 'user-agent': BROWSER, accept: '*/*', 'accept-language': 'en', 'accept-encoding': 'gzip, deflate, br, zstd', ...headers },
      agent: fresh || open ? false : lines[url.protocol as 'http:'],
      // The name is looked up once, and what is found is what is connected to.
      lookup: (name, options, found) => lookup(name, { ...options, all: true }, (error, list) => {
        if (error) { found(error, '', 4); return; }
        const usable = open ? list : list.filter((a) => !isInner(a.address));
        if (!usable.length) { found(new Refused(name), '', 4); return; }
        if ((options as { all?: boolean }).all) (found as unknown as (e: null, list: typeof usable) => void)(null, usable); else found(null, usable[0]!.address, usable[0]!.family);
      }),
    }, done);
    asked.on('socket', heard);
    asked.on('timeout', () => asked.destroy(new Broken(`${url.host} did not answer within ${SILENT / 1000} seconds`)));
    asked.on('error', (error: NodeJS.ErrnoException) => {
      if (error instanceof Refused || error instanceof Broken) { fail(error); return; }
      const said: Record<string, string> = { ENOTFOUND: `there is no site called ${url.host}, or no network connection`, EAI_AGAIN: 'there is no network connection', ECONNREFUSED: `nothing answers at ${url.host}` };
      fail(said[error.code ?? ''] ? new Error(said[error.code!]) : new Broken(`${url.host}: ${error.message}`));
    });
    asked.end(body);
  });
  heard();
  response.on('data', heard);
  const unpack = { gzip: createGunzip, br: createBrotliDecompress, deflate: createInflate, zstd: createZstdDecompress }[response.headers['content-encoding'] ?? ''];
  const parts: Buffer[] = [];
  let size = 0;
  const take = async (stream: AsyncIterable<Buffer>) => { for await (const part of stream) { size += part.length; if (size > MOST) throw new Error('the file is too large'); parts.push(part); } };
  // It may break off in the middle, and then what has come of it is worth nothing.
  try { if (unpack) await pipeline(response, unpack(), take); else await take(response); } catch (error) { response.destroy(); throw size > MOST ? error : new Broken(`${url.host} broke off in the middle`); }
  return { status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(parts) };
}

/** Asks, and when a connection has gone quiet asks over another one as well. What is here first counts. */
function insist(url: URL, question: Question): Promise<Reply> {
  // Asking twice for a page does no harm. Sending something twice might.
  const most = question.method === 'GET' ? QUIET.length + 1 : 1;
  return new Promise((done, fail) => {
    const asking = new Set<AbortController>();
    let [begun, over, timer] = [0, false, undefined as NodeJS.Timeout | undefined];
    const end = (say: () => void) => { over = true; clearTimeout(timer); for (const one of asking) one.abort(); say(); };
    const heard = () => { clearTimeout(timer); if (!over && begun < most) timer = setTimeout(start, QUIET[begun - 1]); };
    const start = () => {
      const stop = new AbortController();
      asking.add(stop);
      begun++;
      ask(url, question, begun > 1, stop.signal, heard).then((reply) => { asking.delete(stop); if (!over) end(() => done(reply)); }, (error: Error) => {
        asking.delete(stop);
        if (over) return;
        if (!(error instanceof Broken) || (begun >= most && !asking.size)) end(() => fail(error)); else if (begun < most) { clearTimeout(timer); start(); }
      });
    };
    start();
  });
}

/** Fetches a file from elsewhere. A page must not be able to look around in this computer or in the network at home, so such addresses are let through only when the film itself names them. */
export async function fetchFile(address: string, { method = 'GET', headers = {}, body, inside = [] }: { method?: string; headers?: Record<string, string>; body?: Buffer; inside?: readonly string[] } = {}): Promise<Answer> {
  let url = new URL(address);
  let patient = true;
  for (let hop = 0; hop < 10; hop++) {
    if (!/^https?:$/.test(url.protocol)) throw new Error(`${url.protocol} addresses cannot be opened`);
    const open = inside.includes(url.host);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!open && isIP(host) && isInner(host)) throw new Refused(url.host);
    const { status, headers: said, body: bytes } = await insist(url, { method, headers, body, open });
    if ([301, 302, 303, 307, 308].includes(status) && said.location) { url = new URL(said.location, url); if (status === 303 || (method === 'POST' && status < 303)) [method, body] = ['GET', undefined]; continue; }
    // It has a lot to do at the moment. That is often over after a short while.
    if (patient && [429, 502, 503].includes(status)) { patient = false; await new Promise((done) => setTimeout(done, Math.min(5, Number(said['retry-after']) || 1.5) * 1000)); continue; }
    return { status, type: String(said['content-type'] ?? ''), body: bytes, from: url.href };
  }
  throw new Error('it is sent on again and again');
}

/** What the pages of a film have asked for from elsewhere. It lies in the film's folder, so the film looks the same later, elsewhere and without a network. */
export class Kept {
  readonly folder: string;
  readonly #list: Record<string, KeptFile>;
  readonly #coming = new Map<string, Promise<Served>>();
  /** What did not work lately, so that a page that asks again and again gets its answer at once. */
  readonly #failed = new Map<string, { error: Error; at: number }>();
  /** Addresses in the person's own network that the film itself names, such as a site that is being built. */
  inside: string[] = [];
  /** Those that change all the time and are asked again each time the page is opened. */
  passing: string[] = [];

  constructor(film: string) {
    this.folder = join(film, 'web');
    let list: Record<string, KeptFile> = {};
    try { list = JSON.parse(readFileSync(join(this.folder, 'kept.json'), 'utf8')) as Record<string, KeptFile>; } catch { /* nothing has been kept yet */ }
    this.#list = list;
  }

  static key(url: string, method = 'GET', body?: Buffer): string { const bare = url.replace(/#.*$/, ''); return method === 'GET' || method === 'HEAD' ? bare : `${method} ${bare} ${createHash('sha1').update(body ?? '').digest('hex').slice(0, 12)}`; }
  known(url: string, method?: string, body?: Buffer): Served | null {
    const one = this.#list[Kept.key(url, method, body)];
    const path = one && join(this.folder, one.file);
    return one && existsSync(path!) ? { status: one.status, type: one.type, from: one.from ?? url, path: path! } : null;
  }
  /** All that is kept, by the address it came from. */
  get list(): Readonly<Record<string, KeptFile>> { return this.#list; }

  /** A file from elsewhere: the copy, or a new one. */
  get(url: string, { method = 'GET', body, headers = {}, fresh = false }: { method?: string; body?: Buffer; headers?: Record<string, string>; fresh?: boolean } = {}): Promise<Served> {
    const key = Kept.key(url, method, body);
    const known = fresh ? null : this.known(url, method, body);
    if (known) return Promise.resolve(known);
    const failed = this.#failed.get(key);
    if (failed && !fresh && Date.now() - failed.at < 20_000) return Promise.reject(failed.error);
    let coming = this.#coming.get(key);
    if (!coming) {
      const passing = this.passing.includes(new URL(url).host);
      coming = fetchFile(url, { method, body, inside: this.inside, headers }).then((answer): Served => (passing || answer.status >= 400 ? answer : this.put(url, answer, method, body))).catch((error: Error) => { if (!(error instanceof Refused)) this.#failed.set(key, { error, at: Date.now() }); throw error; }).finally(() => this.#coming.delete(key));
      this.#coming.set(key, coming);
    }
    return coming;
  }

  /** Keeps an answer. */
  put(url: string, { status, type, body, from }: Answer, method?: string, sent?: Buffer): Served {
    const { hostname, pathname } = new URL(url);
    const name = decodeURIComponent(pathname.split('/').filter(Boolean).pop() ?? 'index').replace(/[^\w.-]+/g, '-').slice(-60);
    const ending = extname(name) || ENDINGS[type.split(';')[0]!.trim()] || '';
    const file = `${hostname}/${name.slice(0, name.length - extname(name).length) || 'index'}.${createHash('sha1').update(body).digest('hex').slice(0, 10)}${ending}`;
    mkdirSync(join(this.folder, hostname), { recursive: true });
    const path = join(this.folder, file);
    if (!existsSync(path)) { writeFileSync(`${path}.part`, body); renameSync(`${path}.part`, path); }
    this.#list[Kept.key(url, method, sent)] = { file, type, status, ...(from !== url && { from }) };
    if (from !== url && !sent) this.#list[Kept.key(from)] ??= { file, type, status };
    this.#save();
    return { status, type, from, path };
  }

  #timer: NodeJS.Timeout | null = null;
  #save() { this.#timer ??= setTimeout(() => this.save(), 200); }
  save() {
    if (this.#timer) clearTimeout(this.#timer); else return;
    this.#timer = null;
    const sorted = Object.fromEntries(Object.entries(this.#list).sort(([a], [b]) => (a < b ? -1 : 1)));
    const path = join(this.folder, 'kept.json');
    writeFileSync(`${path}.tmp`, `${JSON.stringify(sorted, null, 1)}\n`);
    renameSync(`${path}.tmp`, path);
  }
}
