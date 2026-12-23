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
  #count: number;
  #cameras: Array<Promise<BrowserCapture>> = [];
  /** The page and version the cameras have open. */
  #page = '';
  #version = 0;
  #wanted: Shot[] = [];
  #current: { key: string; abort: AbortController } | null = null;
  #work: Promise<void> | null = null;
  /** Shots whose timeline is being recorded elsewhere, until it is there or has failed. */
  #elsewhere = new Map<string, Promise<void>>();
  #closed = false;

  constructor(browser: () => Promise<Browser>, cameras = cameraCount) {
    super();
    this.#browser = browser;
    this.#count = cameras;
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

  /** A shot's take. One that was cut short earlier carries on where it stopped. */
  #take(shot: Shot): Take {
    const known = this.takes.get(shot.key);
    if (known) return known;
    const frameUs = 1e6 / shot.page.fps;
    const first = Math.round(shot.fromUs / frameUs);
    const last = Math.round(shot.toUs / frameUs);
    const step = Math.max(1, Math.round(shot.page.fps / PREVIEW_FPS), Math.ceil((last - first) / MAX_PREVIEW_FRAMES));
    const timesUs: number[] = [];
    for (let n = first; n < last; n += step) timesUs.push(Math.round(n * frameUs));
    timesUs.push(Math.round(last * frameUs));
    const take: Take = { key: shot.key, timesUs, timeline: null, frames: new Map(), done: false };
    this.takes.set(shot.key, take);
    return take;
  }

  /** Uses a timeline recorded elsewhere, which may be ready before any camera is. */
  offer(shot: Shot, timeline: Timeline): void {
    const take = this.#take(shot);
    if (take.timeline) return;
    take.timeline = timeline;
    this.emit('timeline', take);
  }

  /** Leaves recording to someone else, so that every camera can film. If that fails, a camera records after all. */
  expect(shot: Shot, timeline: Promise<Timeline>): void {
    const settled = timeline.then((t) => this.offer(shot, t), () => {}).finally(() => this.#elsewhere.delete(shot.key));
    this.#elsewhere.set(shot.key, settled);
  }

  async #film(shot: Shot, signal: AbortSignal) {
    const take = this.#take(shot);
    const missing = take.timesUs.filter((t) => !take.frames.has(t));
    let recording = false;
    const record = async (camera: BrowserCapture) => {
      await this.#elsewhere.get(shot.key);
      if (!take.timeline && !signal.aborted) this.offer(shot, await camera.record(shot.fromUs, shot.toUs, { detail: true }));
    };
    try {
      const failures: unknown[] = [];
      const cameras = this.#prepare(shot);
      await Promise.all(cameras.map(async (ready) => {
        const camera = await ready.catch((error) => { failures.push(error); });
        if (failures.length === cameras.length) throw failures[0];
        if (!camera || signal.aborted) return; // one page that did not open only makes filming slower
        await camera.configure(shot.scene);
        const records = !recording && !take.timeline;
        recording ||= records;
        const later = this.#elsewhere.has(shot.key);
        if (records && !later) await record(camera);
        for (let us; !signal.aborted && (us = missing.shift()) !== undefined;) {
          await camera.seek(us);
          take.frames.set(us, await camera.screenshot(undefined, 1, 'jpeg'));
          if (!signal.aborted) this.emit('frame', take, us);
        }
        if (records && later) await record(camera);
      }));
      if (signal.aborted) return;
    } catch (error) {
      await this.#dismiss();
      if (signal.aborted || this.#closed) return;
      take.error = error instanceof Error ? error.message : String(error);
    }
    take.done = true;
    this.emit('end', take);
  }

  /** The cameras, each as soon as it has the right version of the page open. */
  #prepare({ page, version }: Shot): Array<Promise<BrowserCapture>> {
    const key = JSON.stringify(page);
    if (this.#page !== key || !this.#cameras.length) {
      const before = this.#dismiss();
      const open = async () => { await before; return BrowserCapture.open(page.url, page, await this.#browser()); };
      this.#cameras = Array.from({ length: this.#count }, open);
      this.#page = key;
    } else if (this.#version !== version) {
      this.#cameras = this.#cameras.map(async (ready) => { const camera = await ready; await camera.reload(); return camera; });
    }
    this.#version = version;
    for (const camera of this.#cameras) camera.catch(() => {}); // whoever films next hears about it
    return this.#cameras;
  }

  async #dismiss() {
    const cameras = this.#cameras;
    this.#cameras = [];
    this.#page = '';
    await Promise.all(cameras.map((ready) => ready.then((camera) => camera.close(), () => {})));
  }

  async close() {
    this.#closed = true;
    this.#wanted = [];
    this.#current?.abort.abort();
    await this.#work;
    await this.#dismiss();
  }
}
