import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'puppeteer-core';
import { launchBrowser } from '../../browser.ts';
import type { Film } from '../format.ts';
import type { Work } from './camera-page.ts';
import { LocalServer, readBody, sendFile } from './server.ts';

const BUILD = fileURLToPath(new URL('../../../build/', import.meta.url));
interface Job { work: Work; resolve(answer: { type: string; body: Buffer }): void; reject(error: Error): void; signal?: AbortSignal }

/** A hidden browser page that draws films with the same code as the preview. */
export class Camera {
  readonly server: LocalServer;
  readonly browser: Browser;
  readonly #key = randomBytes(6).toString('hex');
  readonly #owner: boolean;
  #page: Page | null = null;
  #next = 1;
  #queue: Job[] = [];
  #running = new Map<number, Job>();
  #idle: Array<(work: Work) => void> = [];
  #lost: Error | null = null;

  private constructor(server: LocalServer, browser: Browser, owner: boolean) {
    this.server = server;
    this.browser = browser;
    this.#owner = owner;
    server.on('camera.html', (_, response) => sendFile(response, join(BUILD, 'camera.html')));
    server.on('camera.js', (_, response) => sendFile(response, join(BUILD, 'camera.js')));
    server.on('film-fonts.css', (_, response) => sendFile(response, join(BUILD, 'film-fonts.css')));
    server.on('film-fonts', (_, response, [file]) => sendFile(response, join(BUILD, 'film-fonts', (file ?? '').replace(/[^\w.-]/g, ''))));
    server.on(`next-${this.#key}`, (request, response) => {
      const give = (work: Work) => { response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(work)); };
      this.#idle.push(give);
      response.on('close', () => { this.#idle = this.#idle.filter((g) => g !== give); });
      this.#hand();
    });
    server.on(`done-${this.#key}`, async (request, response, [id]) => {
      const body = await readBody(request);
      response.writeHead(204).end();
      this.#take(Number(id))?.resolve({ type: request.headers['content-type'] ?? '', body });
    });
    server.on(`failed-${this.#key}`, async (request, response, [id]) => {
      const body = await readBody(request);
      response.writeHead(204).end();
      this.#take(Number(id))?.reject(new Error(body.toString()));
    });
    browser.on('disconnected', () => this.#fail(new Error('The hidden browser that draws the film has stopped')));
  }

  /** `graphics` picks the graphics card, or the processor when that does not work. */
  static async open(server: LocalServer, { onDownload, graphics = process.env.JATRAA_GRAPHICS === 'processor' ? 'processor' : 'card' }: { onDownload?: (share: number) => void; graphics?: 'card' | 'processor' } = {}): Promise<Camera> {
    const args = [...(graphics === 'card' ? ['--use-angle=gl-egl', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), '--enable-features=CanvasDrawElement', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'];
    const browser = await launchBrowser(onDownload, args);
    try {
      return await new Camera(server, browser, true).#start();
    } catch (error) {
      await browser.close();
      if (graphics === 'card') return Camera.open(server, { onDownload, graphics: 'processor' });
      throw error;
    }
  }

  /** One more page in the same browser, for work that can be shared out. */
  another(): Promise<Camera> { return new Camera(this.server, this.browser, false).#start(); }

  async #start(): Promise<this> {
    const page = (this.#page = await this.browser.newPage());
    let problem = '';
    page.on('pageerror', (error) => { problem ||= (error as Error).message; });
    page.on('console', (message) => { if (process.env.JATRAA_DEBUG) console.error('camera:', message.text()); });
    page.on('close', () => this.#fail(new Error('The page that draws the film was closed')));
    await page.goto(`${this.server.url}camera.html?${this.#key}`);
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.ask('about'), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(problem || 'The hidden browser does not answer')), 15_000); page.on('pageerror', (error) => reject(error)); })]).finally(() => clearTimeout(timer));
    return this;
  }

  #hand() {
    while (this.#idle.length && this.#queue.length) {
      const job = this.#queue.shift()!;
      if (job.signal?.aborted) { job.reject(new Error('Stopped')); continue; }
      this.#running.set(job.work.id, job);
      this.#idle.shift()!(job.work);
    }
  }
  #take(id: number): Job | undefined { const job = this.#running.get(id); this.#running.delete(id); return job; }
  #fail(error: Error) { this.#lost = error; for (const job of [...this.#running.values(), ...this.#queue]) job.reject(error); this.#running.clear(); this.#queue = []; }

  async ask(what: string, params: unknown = {}, signal?: AbortSignal): Promise<{ type: string; body: Buffer }> {
    if (this.#lost) throw this.#lost;
    return new Promise((resolve, reject) => { this.#queue.push({ work: { id: this.#next++, what, params }, resolve, reject, signal }); this.#hand(); });
  }
  async json<T>(what: string, params: unknown = {}, signal?: AbortSignal): Promise<T> { return JSON.parse((await this.ask(what, params, signal)).body.toString()) as T; }
  async load(film: Film) { await this.ask('load', { film }); }

  get lost(): boolean { return this.#lost !== null; }
  async close() {
    this.#fail(new Error('The camera was closed'));
    for (const name of ['next', 'done', 'failed']) this.server.off(`${name}-${this.#key}`);
    if (this.#owner) await this.browser.close(); else await this.#page?.close().catch(() => {});
  }
}
