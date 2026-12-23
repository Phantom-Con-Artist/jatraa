import puppeteer, { type Browser, type CDPSession, type Page } from 'puppeteer';
import { analyze } from './analyze.ts';
import type { Action, Box, Capture, Inspection, Patch } from './capture.ts';
import { installClock, type PageClock, type RawRecording } from './clock.ts';
import { formatMs, type Timeline } from './timeline.ts';

export interface OpenOptions { width?: number; height?: number; fps?: number }

declare const __jatraa: PageClock;

export class BrowserCapture implements Capture {
  readonly url: string;
  readonly fps: number;
  readonly viewport: { width: number; height: number };
  readonly browser: Browser;
  #page: Page;
  #cdp: CDPSession;
  #now = 0;
  #script: string | undefined;
  #patches: Patch[] = [];
  #actions: Array<{ atUs: number; action: Action }> = [];
  #performed = 0;
  /** Set after stopping between frames; the next frame would then depend on where we stopped. */
  #offGrid = false;

  private constructor(url: string, browser: Browser, page: Page, cdp: CDPSession, options: Required<OpenOptions>) {
    this.url = url;
    this.browser = browser;
    this.#page = page;
    this.#cdp = cdp;
    this.fps = options.fps;
    this.viewport = { width: options.width, height: options.height };
  }

  static async open(url: string, { width = 1280, height = 720, fps = 60 }: OpenOptions = {}): Promise<BrowserCapture> {
    if (!(fps >= 1 && fps <= 1000)) throw new Error('fps must be between 1 and 1000');
    const browser = await puppeteer.launch({
      headless: 'shell',
      defaultViewport: { width, height },
      args: ['--disable-frame-rate-limit', '--disable-gpu-vsync', '--force-color-profile=srgb', '--font-render-hinting=none', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
    });
    try {
      const page = (await browser.pages())[0] ?? (await browser.newPage());
      const cdp = await page.createCDPSession();
      await cdp.send('Animation.enable');
      await cdp.send('Page.enable');
      const capture = new BrowserCapture(url, browser, page, cdp, { width, height, fps });
      await capture.#load();
      return capture;
    } catch (error) {
      await browser.close();
      throw error;
    }
  }

  get nowUs() { return this.#now; }

  async #load() {
    if (this.#script) await this.#page.removeScriptToEvaluateOnNewDocument(this.#script);
    const { identifier } = await this.#page.evaluateOnNewDocument(installClock, { fps: this.fps, patches: this.#patches });
    this.#script = identifier;
    // Freezes CSS and Web Animations; the page clock moves them instead.
    await this.#cdp.send('Animation.setPlaybackRate', { playbackRate: 0 });
    await this.#page.goto(this.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    // One stuck image or tracker should not block the page, so these waits give up quietly.
    await this.#page.waitForFunction(() => document.readyState === 'complete', { polling: 50, timeout: 10_000 }).catch(() => {});
    await this.#page.waitForNetworkIdle({ idleTime: 200, timeout: 3000 }).catch(() => {});
    const fonts = this.#page.evaluate(() => document.fonts.ready.then(() => {})).catch(() => {});
    await Promise.race([fonts, new Promise((done) => setTimeout(done, 3000))]);
    this.#now = 0;
    this.#performed = 0;
    this.#offGrid = false;
    await this.#advance(0);
  }

  async #advance(us: number) {
    const reached = await this.#page
      .evaluate(async (t) => { await __jatraa.advance(t); return __jatraa.now(); }, us)
      .catch((error: Error) => { throw new Error(`The page navigated or crashed near ${formatMs(us)}: ${error.message}`); });
    if (reached !== us) throw new Error(`The page navigated to ${this.#page.url()}, which restarted its clock. Open that address instead.`);
    this.#now = us;
  }

  #snap(us: number) {
    const frame = Math.round((us * this.fps) / 1e6);
    return Math.round((frame * 1e6) / this.fps);
  }

  async seek(us: number) {
    if (!Number.isInteger(us) || us < 0) throw new Error('Time must be zero or more');
    const nextFrame = Math.round(((Math.floor((this.#now * this.fps) / 1e6 + 1e-6) + 1) * 1e6) / this.fps);
    if (us < this.#now || (this.#offGrid && us >= nextFrame)) await this.#load();
    while (this.#performed < this.#actions.length && this.#actions[this.#performed]!.atUs <= us) {
      const { atUs, action } = this.#actions[this.#performed]!;
      if (atUs > this.#now) await this.#advance(atUs);
      await this.#perform(action);
      this.#performed++;
    }
    if (us > this.#now) await this.#advance(us);
    this.#offGrid = this.#snap(us) !== us;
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
    const at = this.#snap(atUs);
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

  async record(fromUs: number, toUs: number): Promise<Timeline> {
    const from = this.#snap(fromUs);
    const to = this.#snap(toUs);
    if (to <= from) throw new Error('The end must be after the start');
    if (this.#now > from) await this.#load();
    // Stop just before actions at the starting frame, so their effect is recorded.
    if (from > this.#now) {
      if (this.#actions.some((a) => a.atUs === from)) await this.seek(this.#snap(from - 1e6 / this.fps));
      else await this.seek(from);
    }
    await this.#page.evaluate(() => __jatraa.startRecording());
    await this.seek(to);
    const raw: RawRecording = await this.#page.evaluate(() => __jatraa.stopRecording());
    return analyze(raw, {
      source: this.url, viewport: this.viewport, fps: this.fps, fromUs: from, toUs: to,
      actions: this.#actions.map(({ atUs, action: { type, ...rest } }) => ({ atUs, detail: `${type} ${Object.values(rest).join(' ')}` })),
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

  async screenshot(clip?: Box, scale = 1): Promise<Buffer> {
    const { data } = await this.#cdp.send('Page.captureScreenshot', {
      format: 'png',
      clip: { ...(clip ?? { x: 0, y: 0, ...this.viewport }), scale },
      captureBeyondViewport: false,
    });
    return Buffer.from(data, 'base64');
  }

  async patch(patch: Patch) {
    if (!patch.selector && !patch.css) throw new Error('A patch needs a selector or css');
    const now = this.#now;
    this.#patches.push(patch);
    try {
      await this.#load();
      await this.seek(now);
    } catch (error) {
      this.#patches.pop();
      await this.#load();
      throw error;
    }
  }

  async clearPatches() {
    const now = this.#now;
    this.#patches = [];
    await this.#load();
    await this.seek(now);
  }

  /** How many animations each patch has changed up to the current time. */
  async patchHits(): Promise<number[]> {
    return this.#page.evaluate(() => __jatraa.patchHits());
  }

  async close() { await this.browser.close(); }
}
