import { existsSync } from 'node:fs';
import { availableParallelism, homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser as BrowserName, computeExecutablePath, install } from '@puppeteer/browsers';
import puppeteer, { type Browser, type BrowserContext, type CDPSession, type Page } from 'puppeteer-core';
import { PUPPETEER_REVISIONS } from 'puppeteer-core/internal/revisions.js';
import { analyze } from './analyze.ts';
import { describeAction, type Action, type Box, type Capture, type Inspection, type Patch, type Scene, type TimedAction } from './capture.ts';
import { installClock, type PageClock, type PatchReport, type Picked, type RawRecording } from './clock.ts';
import { formatMs, type Timeline } from './timeline.ts';

export interface OpenOptions { width?: number; height?: number; fps?: number }

declare const __jatraa: PageClock;

/** Raised when the page reloaded itself, as dev servers make it do when the source changes. */
class PageRestarted extends Error {}

const withoutHash = (url: string) => url.replace(/#.*$/, '');

/** How many pages can usefully film at once on this machine. */
export const cameraCount = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));

/** Starts headless Chrome, downloading it the first time. Captures can share it. */
export async function launchBrowser(onDownload?: (fraction: number) => void, more: string[] = []): Promise<Browser> {
  const chrome = {
    browser: BrowserName.CHROMEHEADLESSSHELL,
    buildId: PUPPETEER_REVISIONS['chrome-headless-shell'],
    cacheDir: process.env.PUPPETEER_CACHE_DIR ?? join(homedir(), '.cache', 'puppeteer'),
  };
  const executablePath = computeExecutablePath(chrome);
  if (!existsSync(executablePath)) {
    await install({ ...chrome, downloadProgressCallback: (done, total) => onDownload?.(total ? done / total : 0) });
  }
  return puppeteer.launch({
    executablePath,
    headless: 'shell',
    pipe: true, // Chrome exits when this process does, and opens no network port
    args: ['--disable-frame-rate-limit', '--disable-gpu-vsync', '--force-color-profile=srgb', '--font-render-hinting=none', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--mute-audio', ...more],
  });
}

/** Says in plain words why a page did not open. */
function explain(error: Error, url: string): Error {
  const { host } = new URL(url);
  const reasons: Array<[RegExp, string]> = [
    [/ERR_CONNECTION_REFUSED/, `Nothing answers at ${host}. Is its server running?`],
    [/ERR_NAME_NOT_RESOLVED/, `There is no site called ${host}`],
    [/ERR_(INTERNET_DISCONNECTED|ADDRESS_UNREACHABLE|NETWORK_CHANGED)/, `${host} cannot be reached. Is there a network connection?`],
    [/ERR_FILE_NOT_FOUND/, `There is no file at ${decodeURI(url.slice(7))}`],
    [/timeout/i, `${host} did not answer within 30 seconds`],
  ];
  const reason = reasons.find(([pattern]) => pattern.test(error.message));
  return reason ? new Error(reason[1], { cause: error }) : error;
}

export class BrowserCapture implements Capture {
  readonly url: string;
  readonly fps: number;
  readonly viewport: { width: number; height: number };
  readonly browser: Browser;
  /** Local files the page has loaded so far. */
  readonly files = new Set<string>();
  #ownsBrowser: boolean;
  #context: BrowserContext;
  #page: Page;
  #cdp: CDPSession;
  #now = 0;
  #script: string | undefined;
  #patches: Patch[] = [];
  #actions: TimedAction[] = [];
  #performed = 0;
  /** Set after stopping between frames; the next frame would then depend on where we stopped. */
  #offGrid = false;
  #loading = false;
  #requests = 0;
  /** Set when the page asks for nothing more once loaded, so replays need not wait to see. */
  #quietAfterLoad = false;
  /** Where the page went by itself, if it did. */
  #strayed: string | undefined;
  /** This page changes in ways that only reading every element on every frame notices in time. */
  #thorough = false;
  #landed = '';

  private constructor(url: string, browser: Browser, ownsBrowser: boolean, context: BrowserContext, page: Page, cdp: CDPSession, options: Required<OpenOptions>) {
    this.url = url;
    this.browser = browser;
    this.#ownsBrowser = ownsBrowser;
    this.#context = context;
    this.#page = page;
    this.#cdp = cdp;
    this.fps = options.fps;
    this.viewport = { width: options.width, height: options.height };
    page.on('dialog', (dialog) => void dialog.dismiss().catch(() => {})); // alert() would stop everything
    page.on('popup', (popup) => void popup?.close().catch(() => {}));
    page.on('request', (request) => {
      this.#requests++;
      if (request.url().startsWith('file://')) this.files.add(fileURLToPath(withoutHash(request.url()).replace(/\?.*$/, '')));
    });
    cdp.on('Page.frameNavigated', ({ frame }) => { if (!frame.parentId && !this.#loading) this.#strayed = frame.url; });
  }

  /** Opens a page in the given browser, or in one of its own. */
  static async open(url: string, { width = 1280, height = 720, fps = 60 }: OpenOptions = {}, shared?: Browser): Promise<BrowserCapture> {
    if (!(fps >= 1 && fps <= 1000)) throw new Error('fps must be between 1 and 1000');
    const browser = shared ?? (await launchBrowser());
    let context: BrowserContext | undefined;
    try {
      context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.setViewport({ width, height });
      const cdp = await page.createCDPSession();
      await cdp.send('Animation.enable');
      await cdp.send('Page.enable');
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      const capture = new BrowserCapture(url, browser, !shared, context, page, cdp, { width, height, fps });
      await capture.#load();
      return capture;
    } catch (error) {
      await (shared ? context?.close() : browser.close())?.catch(() => {});
      throw error;
    }
  }

  get nowUs() { return this.#now; }

  async #load() {
    this.#loading = true;
    try {
      if (this.#script) await this.#page.removeScriptToEvaluateOnNewDocument(this.#script);
      const { identifier } = await this.#page.evaluateOnNewDocument(installClock, { fps: this.fps, patches: this.#patches });
      this.#script = identifier;
      // Freezes CSS and Web Animations; the page clock moves them instead.
      await this.#cdp.send('Animation.setPlaybackRate', { playbackRate: 0 });
      const { protocol, origin } = new URL(this.url);
      await this.#cdp.send('Storage.clearDataForOrigin', { origin: protocol === 'file:' ? 'file://' : origin, storageTypes: 'cookies,local_storage,indexeddb,cache_storage,service_workers' });
      await this.#page.goto(this.url, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch((error: Error) => { throw explain(error, this.url); });
      // One stuck image or tracker should not block the page, so these waits give up quietly.
      const upTo = (ms: number, wait: Promise<unknown>) => {
        let timer: NodeJS.Timeout;
        return Promise.race([wait.catch(() => {}), new Promise((done) => { timer = setTimeout(done, ms); })]).finally(() => clearTimeout(timer));
      };
      await upTo(10_000, this.#page.evaluate(() => new Promise<void>((done) => {
        if (document.readyState === 'complete') done();
        else addEventListener('load', () => done(), { once: true });
      })));
      if (!this.#quietAfterLoad) {
        const asked = this.#requests;
        await this.#page.waitForNetworkIdle({ idleTime: 200, timeout: 3000 }).catch(() => {});
        this.#quietAfterLoad = this.#requests === asked;
      }
      await upTo(3000, this.#page.evaluate(() => document.fonts.ready.then(() => {})));
      this.#landed = this.#page.url();
    } finally {
      this.#loading = false;
    }
    this.#strayed = undefined;
    this.#now = 0;
    this.#performed = 0;
    this.#offGrid = false;
    await this.#advance(0);
  }

  async #advance(us: number) {
    let failure: unknown;
    await this.#page.evaluate((t) => __jatraa.advance(t), us).catch((error) => { failure = error; });
    if (this.#strayed !== undefined) {
      if ([this.url, this.#landed].some((url) => withoutHash(url) === withoutHash(this.#strayed!))) throw new PageRestarted();
      throw new Error(`The page went to ${this.#strayed} by ${formatMs(us)}. Open that address to see what happens there.`);
    }
    if (failure) throw new Error(`The page stopped responding by ${formatMs(us)}: ${failure instanceof Error ? failure.message : failure}`);
    this.#now = us;
  }

  /** The nearest frame. Scripts and recordings only exist on frames. */
  snap(us: number) {
    const frame = Math.round((us * this.fps) / 1e6);
    return Math.round((frame * 1e6) / this.fps);
  }

  async seek(us: number) {
    if (!Number.isInteger(us) || us < 0) throw new Error('Time must be zero or more');
    for (let restarts = 0; ; restarts++) {
      try {
        if (this.#strayed !== undefined) await this.#load();
        return await this.#seek(us);
      } catch (error) {
        if (!(error instanceof PageRestarted)) throw error;
        if (restarts) throw new Error(`The page keeps reloading itself before ${formatMs(us)}`);
      }
    }
  }

  async #seek(time: number) {
    // A time typed as 66.666ms means the frame at 66.667ms. Leaving the frame grid costs a reload later on.
    const grid = this.snap(time);
    const us = Math.abs(grid - time) <= 1 ? grid : time;
    const nextFrame = Math.round(((Math.floor((this.#now * this.fps) / 1e6 + 1e-6) + 1) * 1e6) / this.fps);
    if (us < this.#now || (this.#offGrid && us >= nextFrame)) await this.#load();
    while (this.#performed < this.#actions.length && this.#actions[this.#performed]!.atUs <= us) {
      const { atUs, action } = this.#actions[this.#performed]!;
      if (atUs > this.#now) await this.#advance(atUs);
      await this.#perform(action).catch((error: Error) => {
        throw new Error(`Could not ${describeAction(action)} at ${formatMs(atUs)}: ${error.message.split('\n')[0]}`);
      });
      this.#performed++;
    }
    if (us > this.#now) await this.#advance(us);
    this.#offGrid = this.snap(us) !== us;
  }

  async #perform(action: Action) {
    switch (action.type) {
      case 'click': return this.#page.click(action.selector);
      case 'hover': return this.#page.hover(action.selector);
      case 'type': return this.#page.type(action.selector, action.text);
      case 'press': return this.#page.keyboard.press(action.key as any);
      case 'scroll': return this.#page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), action.y);
    }
  }

  async act(action: Action, atUs: number) {
    const at = this.snap(atUs);
    const index = this.#actions.findLastIndex((a) => a.atUs <= at) + 1;
    const entry = { atUs: at, action };
    this.#actions.splice(index, 0, entry);
    try {
      if (at < this.#now || index < this.#performed) await this.#load();
      await this.seek(at);
    } catch (error) {
      this.#actions.splice(this.#actions.indexOf(entry), 1);
      await this.#load();
      throw error;
    }
  }

  async record(fromUs: number, toUs: number, { detail = false } = {}): Promise<Timeline> {
    const from = this.snap(fromUs);
    const to = this.snap(toUs);
    if (to <= from) throw new Error('The end must be after the start');
    // Begin just before any action at the starting frame, so its effect is recorded.
    const begin = this.#actions.some((a) => a.atUs === from) ? Math.max(0, this.snap(from - 1e6 / this.fps)) : from;
    const latest = this.#actions[this.#performed - 1];
    if (this.#now > begin || this.#offGrid || (latest && latest.atUs >= from)) await this.#load();
    if (begin > this.#now) await this.seek(begin);
    await this.#page.evaluate((d, t) => __jatraa.startRecording(d, t), detail, this.#thorough);
    await this.seek(to);
    const raw: RawRecording = await this.#page.evaluate(() => __jatraa.stopRecording());
    if (raw.missed && !this.#thorough) {
      this.#thorough = true;
      return this.record(fromUs, toUs, { detail });
    }
    return analyze(raw, {
      source: this.url, viewport: this.viewport, fps: this.fps, fromUs: from, toUs: to, detail,
      actions: this.#actions.map(({ atUs, action }) => ({ atUs, detail: describeAction(action) })),
    });
  }

  async inspect(selector: string): Promise<Inspection[]> {
    const found = await this.#page.evaluate((query) => [...document.querySelectorAll(query)].slice(0, 20).map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return {
        selector: el.id ? `#${el.id}` : query,
        box: { x, y, width, height },
        props: __jatraa.props(el),
        animations: el.getAnimations().map((a: any) => ({
          kind: a.constructor.name, name: a.animationName ?? a.transitionProperty ?? a.id,
          state: a.playState, progress: a.effect?.getComputedTiming().progress ?? null,
        })),
      };
    }), selector);
    if (!found.length) throw new Error(`Nothing matches ${selector} at ${formatMs(this.#now)}`);
    return found.map((f) => ({ atUs: this.#now, ...f }));
  }

  /** The topmost element at a point of the viewport, now. */
  async pick(x: number, y: number): Promise<Picked | null> {
    return this.#page.evaluate((px, py) => __jatraa.pick(px, py), x, y);
  }

  async screenshot(clip?: Box, scale = 1, format: 'png' | 'jpeg' = 'png'): Promise<Buffer> {
    const { data } = await this.#cdp.send('Page.captureScreenshot', {
      format,
      ...(format === 'jpeg' && { quality: 88 }),
      optimizeForSpeed: true,
      clip: { ...(clip ?? { x: 0, y: 0, ...this.viewport }), scale },
      captureBeyondViewport: false,
    });
    return Buffer.from(data, 'base64');
  }

  async patch(patch: Patch) {
    if (!patch.selector && !patch.css) throw new Error('A patch needs a selector or css');
    const now = this.#now;
    await this.configure({ patches: [...this.#patches, patch], actions: this.#actions });
    await this.seek(now);
  }

  async clearPatches() {
    const now = this.#now;
    await this.configure({ patches: [], actions: this.#actions });
    await this.seek(now);
  }

  /** Starts over at 0 unless this is already the scene. A scene that cannot be loaded is not kept. */
  async configure({ patches, actions }: Scene) {
    const ordered = this.#order(actions);
    if (JSON.stringify([patches, ordered]) === JSON.stringify([this.#patches, this.#actions])) return;
    const before = { patches: this.#patches, actions: this.#actions };
    this.#patches = [...patches];
    this.#actions = ordered;
    try {
      await this.#load();
    } catch (error) {
      this.#patches = before.patches;
      this.#actions = before.actions;
      await this.#load().catch(() => {});
      throw error;
    }
  }

  /** Loads the page again from its source, ignoring anything cached, and optionally with another scene. */
  async reload(scene?: Scene) {
    await this.#cdp.send('Network.clearBrowserCache');
    this.files.clear();
    this.#quietAfterLoad = false;
    if (scene) {
      this.#patches = [...scene.patches];
      this.#actions = this.#order(scene.actions);
    }
    await this.#load();
  }

  #order(actions: TimedAction[]): TimedAction[] {
    return actions.map(({ atUs, action }) => ({ atUs: this.snap(atUs), action })).sort((a, b) => a.atUs - b.atUs);
  }

  /** What each patch has done up to the current time. */
  async patchReport(): Promise<PatchReport[]> {
    return this.#page.evaluate(() => __jatraa.patchReport());
  }

  async close() {
    await (this.#ownsBrowser ? this.browser.close() : this.#context.close()).catch(() => {}); // it may be gone already
  }
}
