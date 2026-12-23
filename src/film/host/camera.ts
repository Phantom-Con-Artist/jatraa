import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser } from 'puppeteer-core';
import { launchBrowser } from '../../browser.ts';
import type { Film } from '../format.ts';
import type { Work } from './camera-page.ts';
import { LocalServer, readBody, sendFile } from './server.ts';

const BUILD = fileURLToPath(new URL('../../../build/', import.meta.url));
interface Job { work: Work; resolve(answer: { type: string; body: Buffer }): void; reject(error: Error): void; signal?: AbortSignal }

/** A hidden browser page that draws films with the same code as the preview. */
export class Camera {
  readonly server: LocalServer;
  readonly #browser: Browser;
  #next = 1;
  #queue: Job[] = [];
  #running = new Map<number, Job>();
  #idle: Array<(work: Work) => void> = [];
  #lost: Error | null = null;

  private constructor(server: LocalServer, browser: Browser) {
    this.server = server;
    this.#browser = browser;
    server.on('camera.html', (_, response) => sendFile(response, join(BUILD, 'camera.html')));
    server.on('camera.js', (_, response) => sendFile(response, join(BUILD, 'camera.js')));
    server.on('film-fonts.css', (_, response) => sendFile(response, join(BUILD, 'film-fonts.css')));
    server.on('film-fonts', (_, response, [file]) => sendFile(response, join(BUILD, 'film-fonts', (file ?? '').replace(/[^\w.-]/g, ''))));
    server.on('next', (request, response) => {
      const give = (work: Work) => { response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(work)); };
      this.#idle.push(give);
      request.on('close', () => { this.#idle = this.#idle.filter((g) => g !== give); });
      this.#hand();
    });
    server.on('done', async (request, response, [id]) => {
      const body = await readBody(request);
      response.writeHead(204).end();
      const job = this.#take(Number(id));
      job?.resolve({ type: request.headers['content-type'] ?? '', body });
    });
    server.on('failed', async (request, response, [id]) => {
      const body = await readBody(request);
      response.writeHead(204).end();
      this.#take(Number(id))?.reject(new Error(body.toString()));
    });
    browser.on('disconnected', () => this.#fail(new Error('The hidden browser that draws the film has stopped')));
  }

  /** `graphics` picks the graphics card, or the processor when that does not work. */
  static async open(server: LocalServer, { onDownload, graphics = 'card' }: { onDownload?: (share: number) => void; graphics?: 'card' | 'processor' } = {}): Promise<Camera> {
    const args = graphics === 'card' ? ['--use-angle=gl-egl', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
    const browser = await launchBrowser(onDownload, args);
    const camera = new Camera(server, browser);
    try {
      const page = await browser.newPage();
      let problem = '';
      page.on('pageerror', (error) => { problem ||= (error as Error).message; });
      page.on('console', (message) => { if (process.env.JATRAA_DEBUG) console.error('camera:', message.text()); });
      await page.goto(`${server.url}camera.html`);
      await Promise.race([camera.ask('about'), new Promise((_, reject) => { setTimeout(() => reject(new Error(problem || 'The hidden browser does not answer')), 15_000).unref(); page.on('pageerror', (error) => reject(error)); })]);
      return camera;
    } catch (error) {
      await browser.close();
      if (graphics === 'card') return Camera.open(server, { onDownload, graphics: 'processor' });
      throw error;
    }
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
  async close() { this.#fail(new Error('The camera was closed')); await this.#browser.close(); }
}
