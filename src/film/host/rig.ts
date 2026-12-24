import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Desk } from '../desk.ts';
import { LOUDNESS, walk, type Film, type Media } from '../format.ts';
import { pathIn } from '../project.ts';
import { MOST_LEVEL } from '../sheets.ts';
import type { Heard } from '../sound/listen.ts';
import { CEILING, gainFor } from '../sound/loudness.ts';
import { RATE } from '../sound/samples.ts';
import type { Stem } from './mix-worker.ts';
import { Dropped, Mixer, type Mix } from './mixer.ts';
import { wav } from './sound-files.ts';
import { Sounds } from './sounds.ts';
import { Camera } from './camera.ts';
import { Clips } from './clips.ts';
import { Sheets } from './sheets.ts';
import { Pages } from './pages.ts';
import { LocalServer, NotFound, sendFile } from './server.ts';

/** How many seconds of a file are listened to at a time. */
const PIECE = 10;

interface Events { download: [number] }

/** Everything around an open film that draws, plays and serves it: files, clips, sound and the hidden camera. */
export class Rig extends EventEmitter<Events> {
  readonly server: LocalServer;
  readonly desk: Desk;
  /** The live pages in the film. */
  readonly pages: Pages;
  readonly #clips = new Clips();
  readonly #sheets = new Sheets();
  #files = new Map<string, Media>();
  readonly #sounds = new Sounds();
  #heard = new Map<string, Promise<Heard>>();
  readonly #mixer = new Mixer(async (media, from, to) => { try { return await this.#sounds.piece(this.fileOf(media), from, to); } catch (error) { if (error instanceof NotFound) return null; throw new Error(`${media}: ${(error as Error).message}`); } });
  /** The film's sound as it is now, and as it was a moment ago: that is heard until the window has the new one. */
  readonly #mixes: Mix[] = [];
  #camera: Promise<Camera> | null = null;
  #loaded: Film | null = null;
  #pictures = new Map<string, { type: string; body: Buffer }>();
  #closed = false;

  private constructor(server: LocalServer, desk: Desk) {
    super();
    this.server = server;
    this.desk = desk;
    this.#know(desk.film);
    desk.on('film', () => this.#know(desk.film));
    this.pages = new Pages(server, desk.folder, { media: (id) => this.#files.get(id), fonts: () => (desk.film.media ?? []).filter((m) => m.kind === 'font') });
    server.on('media', (request, response, [id]) => sendFile(response, this.fileOf(id ?? ''), request));
    server.on('frame', async (_, response, [id, n], how) => {
      const media = this.#media(id ?? '');
      const [path, frame] = [this.fileOf(media.id), Math.max(0, Math.floor(Number(n)) || 0)];
      const { type, body, pixels } = how.has('single') ? await this.#clips.single(path, media, frame, Math.max(0, Math.min(4320, Math.floor(Number(how.get('high'))) || 0))) : await this.#clips.frame(path, media, frame, { step: Math.max(1, Math.floor(Number(how.get('step'))) || 1), back: how.has('back'), deep: how.has('deep') });
      response.writeHead(200, { 'content-type': type, 'content-length': body.length, 'cache-control': pixels ? 'no-store' : 'max-age=3600', ...(pixels ? { 'x-pixels': `${pixels.kind} ${pixels.width} ${pixels.height}` } : {}) }).end(body);
    });
    server.on('sheet', async (_, response, [id, level, block]) => {
      const media = this.#media(id ?? '');
      const body = await this.#sheets.sheet(this.fileOf(media.id), media, Math.max(0, Math.min(MOST_LEVEL, Math.floor(Number(level)) || 0)), Math.max(0, Math.floor(Number(block)) || 0));
      response.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': body.length, 'cache-control': 'max-age=86400' }).end(body);
    });
    const json = (value: unknown) => { const body = Buffer.from(JSON.stringify(value)); return { 'content-type': 'application/json', 'content-length': body.length, body }; };
    server.on('heard', async (_, response, [id]) => { const { body, ...head } = json(await this.heard(id ?? '')); response.writeHead(200, head).end(body); });
    const bytes = (response: ServerResponse, body: Buffer) => { response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': body.length }).end(body); };
    server.on('wave', async (_, response, [id]) => bytes(response, await this.#sounds.wave(this.fileOf(id ?? ''))));
    // Ten seconds of a file as WAV, for listening to it by itself.
    server.on('piece.wav', async (_, response, [id, n]) => { const at = Math.max(0, Math.floor(Number(n)) || 0) * PIECE * RATE; bytes(response, wav(await this.#sounds.piece(this.fileOf(id ?? ''), at, at + PIECE * RATE))); });
    // The film's sound, every track by itself. By its key, since a film that was changed sounds different.
    server.on('sound', async (_, response, [key, n], how) => {
      const place = Math.max(0, Math.floor(Number(n)) || 0);
      let stems: Stem[] | null = null;
      for (let mix = this.#mixes.find((m) => m.key === key); mix && !stems;) {
        try {
          const by = how.has('file') ? { by: 10 ** (this.gainOf(mix.film, (await mix.loudness()).lufs) / 20), most: 10 ** (CEILING / 20) } : undefined;
          stems = await mix.stems(place, by);
        } catch (error) {
          if (!(error instanceof Dropped)) throw error;
          // The film was changed meanwhile. Where it still sounds the same, the newest mix goes on with it.
          const newest: Mix | undefined = this.#mixes.at(-1);
          mix = newest !== mix && newest?.pieces[place] === mix.pieces[place] ? newest : undefined;
        }
      }
      if (!stems) { response.writeHead(204).end(); return; } // it sounds different by now, and the window is about to hear of it
      const sidesOf = ({ left, right }: Stem) => (left === right ? [left] : [left, right]);
      const names = Buffer.from(JSON.stringify(stems.map((s) => [s.id, sidesOf(s).length])));
      const head = Buffer.concat([Buffer.alloc(4), names, Buffer.alloc((4 - (names.length % 4)) % 4, ' ')]);
      head.writeUInt32LE(head.length - 4);
      bytes(response, Buffer.concat([head, ...stems.flatMap((s) => sidesOf(s).map((x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength)))]));
    });
    server.on('picture', (_, response, [key]) => { const picture = this.#pictures.get(key ?? ''); if (!picture) throw new NotFound('This picture is no longer kept'); response.writeHead(200, { 'content-type': picture.type, 'content-length': picture.body.length, 'cache-control': 'max-age=86400' }).end(picture.body); });
  }

  static async open(desk: Desk): Promise<Rig> { return new Rig(await LocalServer.start(), desk); }

  /** Media stays reachable after it was removed: an undo, or an older film, may ask for it. */
  #know(film: Film) { for (const m of film.media ?? []) this.#files.set(m.id, m); }
  #media(id: string): Media { const media = this.#files.get(id); if (!media) throw new NotFound(`the film has no media "${id}"`); return media; }
  fileOf(id: string): string { return pathIn(this.desk.folder, this.#media(id).file); }

  // Sound

  /** What is heard in a file, or in its first half hour. */
  heard(id: string): Promise<Heard> {
    const { file } = this.#media(id);
    let heard = this.#heard.get(file);
    if (!heard) { heard = this.#mixer.heard(id, 1800 * RATE); this.#heard.set(file, heard); heard.catch(() => this.#heard.delete(file)); }
    return heard;
  }

  /** The film's sound, which is mixed bit by bit when it is wanted. With `only`, what some layers do to it by themselves. What is to be `played` is kept for the window to fetch, the newest last. Everyone else gets one of their own, so that nobody's is dropped along with that of the window. */
  sound(film = this.desk.film, only?: ReadonlySet<string>, played = false): Mix {
    const mix = this.#mixer.of(film, only);
    if (!played) return mix;
    const known = this.#mixes.findIndex((m) => m.key === mix.key);
    const [own = mix] = known < 0 ? [] : this.#mixes.splice(known, 1);
    for (this.#mixes.push(own); this.#mixes.length > 4;) this.#mixes.shift();
    return own;
  }
  /** By how much a film is turned up or down in a finished file. */
  gainOf(film: Film, lufs: number, target: number | null = film.loudness === undefined ? LOUDNESS : film.loudness): number { return target === null ? 0 : gainFor(lufs, target); }
  get hasSound(): boolean { return hasSound(this.desk.film); }

  // Pictures

  camera(): Promise<Camera> {
    if (this.#closed) return Promise.reject(new Error('The film was closed'));
    this.#camera ??= Camera.open(this.server, { onDownload: (share) => this.emit('download', share) }).then((camera) => camera, (error: Error) => { this.#camera = null; throw error; });
    return this.#camera;
  }

  /** Has the hidden camera do something with a film. */
  async shoot(what: string, params: unknown, { film = this.desk.film, signal }: { film?: Film; signal?: AbortSignal } = {}): Promise<{ type: string; body: Buffer }> {
    let camera = await this.camera();
    if (camera.lost) { this.#camera = null; this.#loaded = null; camera = await this.camera(); }
    this.#know(film);
    if (this.#loaded !== film) { this.#loaded = film; camera.load(film).catch(() => { this.#loaded = null; }); }
    try { return await camera.ask(what, params, signal); } catch (error) {
      if (/graphics card stopped/.test((error as Error).message)) { this.#camera = null; this.#loaded = null; void camera.close(); }
      throw error;
    }
  }
  async ask<T>(what: string, params: unknown = {}, options: { film?: Film; signal?: AbortSignal } = {}): Promise<T> { return JSON.parse((await this.shoot(what, params, options)).body.toString()) as T; }

  /** Keeps a picture for the window to show. */
  keep(picture: { type: string; body: Buffer }): string {
    const key = createHash('sha1').update(picture.body).digest('hex').slice(0, 16);
    this.#pictures.delete(key);
    this.#pictures.set(key, picture);
    while (this.#pictures.size > 120) this.#pictures.delete(this.#pictures.keys().next().value!);
    return key;
  }

  folderFor(name: string): string { return join(this.desk.folder, name); }

  async close() {
    this.#closed = true;
    this.#clips.close();
    this.#sheets.close();
    this.#sounds.close();
    this.#mixer.close();
    const camera = await this.#camera?.catch(() => null);
    await camera?.close().catch(() => {});
    await this.pages.close();
    this.server.close();
    this.removeAllListeners();
  }
}

export const hasSound = (film: Film): boolean => [...walk(film.layers)].some(({ layer }) => layer.type === 'sound' && !layer.hidden && (layer.src || layer.make));
