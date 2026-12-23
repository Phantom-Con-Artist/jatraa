import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Browser } from 'puppeteer-core';
import { BrowserCapture, cameraCount } from './browser.ts';
import type { Scene } from './capture.ts';
import type { Timeline } from './timeline.ts';

export interface PageSettings { url: string; width: number; height: number; fps: number }

/** One version of a page over one stretch of time. */
export interface Shot {
  key: string;
  page: PageSettings;
  /** Goes up each time the source is loaded again. */
  version: number;
  scene: Scene;
  fromUs: number;
  toUs: number;
}

/** A filmed shot. */
export interface Take {
  key: string;
  timesUs: number[];
  timeline: Timeline | null;
  /** JPEG images by time. */
  frames: Map<number, Buffer>;
  done: boolean;
  error?: string;
}

const PREVIEW_FPS = 30;
const MAX_PREVIEW_FRAMES = 900;
const KEEP_TAKES = 8;

export function makeShot(shot: Omit<Shot, 'key'>): Shot {
  return { ...shot, key: createHash('sha256').update(JSON.stringify(shot)).digest('hex').slice(0, 16) };
}

/**
 * Films shots ahead of time so they can be played and scrubbed without waiting.
 * Several pages film in parallel, sharing out the frames between them.
 */
export class Studio extends EventEmitter<{ timeline: [Take]; frame: [Take, number]; end: [Take] }> {
  readonly takes = new Map<string, Take>();
  #browser: () => Promise<Browser>;
  #cameras: BrowserCapture[] = [];
  /** The page and version the cameras have open. */
  #page = '';
  #version = 0;
  #wanted: Shot[] = [];
  #current: { key: string; abort: AbortController } | null = null;
  #work: Promise<void> | null = null;
  #closed = false;

  constructor(browser: () => Promise<Browser>) {
    super();
    this.#browser = browser;
  }

  /** Films these shots, first to last, and stops filming any others. */
  want(shots: Shot[]): void {
    this.#wanted = shots;
    if (this.#current && !shots.some((s) => s.key === this.#current!.key)) this.#current.abort.abort();
    for (const key of this.takes.keys()) {
      if (this.takes.size <= KEEP_TAKES) break;
      if (!shots.some((s) => s.key === key)) this.takes.delete(key);
    }
    this.#work ??= this.#run().finally(() => { this.#work = null; });
  }

  async #run() {
    for (;;) {
      const shot = this.#wanted.find((s) => !this.takes.get(s.key)?.done);
      if (!shot || this.#closed) return;
      const abort = new AbortController();
      this.#current = { key: shot.key, abort };
      await this.#film(shot, abort.signal);
      this.#current = null;
    }
  }

  async #film(shot: Shot, signal: AbortSignal) {
    const frameUs = 1e6 / shot.page.fps;
    const first = Math.round(shot.fromUs / frameUs);
    const last = Math.round(shot.toUs / frameUs);
    const step = Math.max(1, Math.round(shot.page.fps / PREVIEW_FPS), Math.ceil((last - first) / MAX_PREVIEW_FRAMES));
    const timesUs: number[] = [];
    for (let n = first; n < last; n += step) timesUs.push(Math.round(n * frameUs));
    timesUs.push(Math.round(last * frameUs));

    const take = this.takes.get(shot.key) ?? { key: shot.key, timesUs, timeline: null, frames: new Map<number, Buffer>(), done: false };
    this.takes.set(shot.key, take);
    // A take that was cut short earlier carries on where it stopped.
    const missing = timesUs.filter((t) => !take.frames.has(t));
    const film = async (camera: BrowserCapture) => {
      for (let us; !signal.aborted && (us = missing.shift()) !== undefined;) {
        await camera.seek(us);
        take.frames.set(us, await camera.screenshot(undefined, 1, 'jpeg'));
        if (!signal.aborted) this.emit('frame', take, us);
      }
    };
    try {
      await this.#prepare(shot);
      const [lead, ...others] = this.#cameras;
      await Promise.all([
        (async () => {
          await lead!.configure(shot.scene);
          if (!take.timeline && !signal.aborted) {
            take.timeline = await lead!.record(shot.fromUs, shot.toUs, { detail: true });
            this.emit('timeline', take);
          }
          await film(lead!);
        })(),
        ...others.map(async (camera) => { await camera.configure(shot.scene); await film(camera); }),
      ]);
      if (signal.aborted) return;
    } catch (error) {
      await this.#dismiss();
      if (signal.aborted || this.#closed) return;
      take.error = error instanceof Error ? error.message : String(error);
    }
    take.done = true;
    this.emit('end', take);
  }

  async #prepare({ page, version }: Shot) {
    const key = JSON.stringify(page);
    if (this.#page !== key || !this.#cameras.length) {
      await this.#dismiss();
      const browser = await this.#browser();
      const opened = await Promise.allSettled(Array.from({ length: cameraCount }, () => BrowserCapture.open(page.url, page, browser)));
      this.#cameras = opened.flatMap((o) => (o.status === 'fulfilled' ? o.value : []));
      const failed = opened.find((o) => o.status === 'rejected');
      if (failed) throw failed.reason;
      this.#page = key;
    } else if (this.#version !== version) {
      await Promise.all(this.#cameras.map((c) => c.reload()));
    }
    this.#version = version;
  }

  async #dismiss() {
    await Promise.all(this.#cameras.splice(0).map((c) => c.close()));
    this.#page = '';
  }

  async close() {
    this.#closed = true;
    this.#wanted = [];
    this.#current?.abort.abort();
    await this.#work;
    await this.#dismiss();
  }
}
