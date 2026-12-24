import { readFile } from 'node:fs/promises';
import { run } from '../../programs.ts';
import type { Media } from '../format.ts';
import { Cache } from './cache.ts';
import { readingOf } from './clips.ts';
import { probe } from './media.ts';
import { PER_SHEET, SHEET_COLUMNS, SHEET_HEIGHT, stepOf } from '../sheets.ts';

/** At once, so that playing has the rest of the computer. */
const MOST = 2;
interface Order { media: Media; path: string; level: number; block: number; done(sheet: Buffer): void; fail(error: Error): void }

/** Sheets of small pictures from a clip, for the timeline. What was asked for last is made first, and everything is kept on the disk. */
export class Sheets {
  readonly #cache = new Cache('sheets', 800e6);
  readonly #orders: Order[] = [];
  readonly #known = new Map<string, Promise<Buffer>>();
  #busy = 0;
  readonly #stop = new AbortController();
  /** What has to be done to a small picture for its colours. */
  readonly #colours = new Map<string, Promise<{ square: string; after: string }>>();

  async sheet(path: string, media: Media, level: number, block: number): Promise<Buffer> {
    const name = `${await this.#cache.nameFor(path, 'colours', SHEET_HEIGHT, level, block)}.jpg`;
    let sheet = this.#known.get(name);
    if (!sheet) {
      sheet = this.#cache.find(name).then((found) => (found ? readFile(found) : new Promise<Buffer>((done, fail) => { this.#orders.push({ media, path, level, block, done, fail }); this.#next(); }).then((bytes) => { void this.#cache.keep(name, bytes).catch(() => {}); return bytes; })));
      this.#known.set(name, sheet);
      // The disk remembers it. Here it only has to be known until it is there.
      sheet.finally(() => this.#known.delete(name)).catch(() => {});
    }
    return sheet;
  }

  #next() {
    while (this.#busy < MOST && this.#orders.length) {
      // Coarse sheets take a moment and cover much, so they come first.
      const i = this.#orders.reduce((best, o, n) => (o.level >= this.#orders[best]!.level ? n : best), 0);
      const [order] = this.#orders.splice(i, 1) as [Order];
      this.#busy++;
      this.#make(order).then(order.done, order.fail).finally(() => { this.#busy--; this.#next(); });
    }
  }

  #colour(path: string): Promise<{ square: string; after: string }> {
    let known = this.#colours.get(path);
    if (!known) { this.#colours.set(path, (known = probe(path).then(({ streams }) => { const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic); const { square, tame, into } = video ? readingOf(video) : { square: '', tame: '', into: 'out_range=full' }; return { square, after: `${tame}scale=${into},format=yuvj420p` }; }))); known.catch(() => this.#colours.delete(path)); }
    return known;
  }

  async #make({ path, level, block }: Order): Promise<Buffer> {
    const { square, after } = await this.#colour(path);
    const step = stepOf(level) / 1000;
    const from = block * PER_SHEET * step;
    // Far apart, the nearest whole picture will do; finding the exact ones would mean reading everything in between.
    const read = (quick: boolean) => run('ffmpeg', ['-v', 'error', '-nostdin', '-threads', '2', ...(quick ? ['-skip_frame', 'nokey'] : []), ...(from ? ['-ss', String(from)] : []), '-t', String(PER_SHEET * step), '-i', path, '-map', '0:v:0', '-an', '-sn',
      '-vf', `fps=1/${step}:round=${quick ? 'near:eof_action=pass' : 'up'}:start_time=0,${square}scale=-2:${SHEET_HEIGHT}:flags=bilinear,${after},tile=${SHEET_COLUMNS}x${PER_SHEET / SHEET_COLUMNS}`, '-frames:v', '1', '-q:v', '4', '-f', 'mjpeg', '-'], { signal: this.#stop.signal, seconds: 120 });
    // Where there is no whole picture, ffmpeg fails as it has nothing to write.
    const quick = step >= 2 ? await read(true).catch(() => null) : null;
    const { stdout } = quick?.stdout.length ? quick : await read(false);
    if (!stdout.length) throw new Error('there is no picture there');
    return stdout;
  }

  close() { this.#stop.abort(); for (const order of this.#orders.splice(0)) order.fail(new Error('Stopped')); }
}
