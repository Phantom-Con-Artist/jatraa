import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Desk } from '../desk.ts';
import { walk, type Film, type Media } from '../format.ts';
import { pathIn } from '../project.ts';
import { MOST_LEVEL } from '../sheets.ts';
import { listen, type Heard } from '../sound/listen.ts';
import { loudness, hold, type Loudness } from '../sound/loudness.ts';
import { mix, placeSounds } from '../sound/mix.ts';
import { RATE, type Samples } from '../sound/samples.ts';
import { wav } from './sound-files.ts';
import { Sounds, type Piece } from './sounds.ts';
import { Camera } from './camera.ts';
import { Clips } from './clips.ts';
import { Sheets } from './sheets.ts';
import { LocalServer, NotFound, sendFile } from './server.ts';

/** How many seconds of a file are listened to at a time. */
const PIECE = 10;

export interface Mixed { key: string; samples: Samples; loudness: Loudness }
interface Events { sound: [{ key: string; lufs: number; peak: number } | null]; download: [number] }

/** Everything around an open film that draws, plays and serves it: files, clips, sound and the hidden camera. */
export class Rig extends EventEmitter<Events> {
  readonly server: LocalServer;
  readonly desk: Desk;
  readonly #clips = new Clips();
  readonly #sheets = new Sheets();
  #files = new Map<string, Media>();
  readonly #sounds = new Sounds();
  #heard = new Map<string, Promise<Heard>>();
  /** The film's sound as it is now, and the one that was listened to last: that one is heard until the window has the new one. */
  #mixes = new Map<string, { mix: Promise<Mixed>; length: number }>();
  #mixedKey = '';
  #listened = '';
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
    server.on('media', (request, response, [id]) => sendFile(response, this.fileOf(id ?? ''), request));
    server.on('frame', async (_, response, [id, n], how) => {
      const media = this.#media(id ?? '');
      const [path, frame] = [this.fileOf(media.id), Math.max(0, Math.floor(Number(n)) || 0)];
      const { type, body } = how.has('single') ? await this.#clips.single(path, media, frame, Math.max(0, Math.min(4320, Math.floor(Number(how.get('high'))) || 0))) : await this.#clips.frame(path, media, frame);
      response.writeHead(200, { 'content-type': type, 'content-length': body.length, 'cache-control': 'max-age=3600' }).end(body);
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
    // The film's sound in the same way. By its key, since a film that was changed sounds different.
    server.on('sound', async (_, response, [key, n]) => {
      const found = this.#mixes.get(key ?? '');
      if (!found) { response.writeHead(204).end(); return; } // it sounds different by now, and the window is about to hear of it
      if (this.#listened !== key) { this.#listened = key!; this.#forget(); }
      const { samples: { left, right } } = await found.mix;
      const at = Math.max(0, Math.floor(Number(n)) || 0) * PIECE * RATE;
      bytes(response, wav({ left: left.subarray(at, at + PIECE * RATE), right: right.subarray(at, at + PIECE * RATE) }));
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
    if (!heard) { heard = this.#sounds.piece(this.fileOf(id), 0, 1800 * RATE).then(listen); this.#heard.set(file, heard); heard.catch(() => this.#heard.delete(file)); }
    return heard;
  }

  /** The film's sound, mixed again only when something about it changed. */
  mixed(film = this.desk.film): Promise<Mixed> {
    const key = soundKey(film);
    const known = this.#mixes.get(key);
    if (film === this.desk.film) { this.#mixedKey = key; this.#forget(); }
    if (known) return known.mix;
    const made = this.mix(film).then((samples) => {
      hold(samples, 0.97);
      return { key, samples, loudness: loudness(samples) };
    });
    if (film === this.desk.film) { this.#mixes.set(key, { mix: made, length: film.length }); made.catch(() => this.#mixes.delete(key)); }
    return made;
  }
  /** Lets go of mixes nobody needs. A long one takes too much room to be kept only for a moment more. */
  #forget() { for (const [key, { length }] of this.#mixes) if (key !== this.#mixedKey && (key !== this.#listened || length > 600_000)) this.#mixes.delete(key); }
  async mix(film: Film, only?: ReadonlySet<string>): Promise<Samples> {
    const pieces = new Map<string, Piece>();
    // Only what is heard of each file is read, with a little on both sides for where one sound takes over from another.
    await Promise.all(placeSounds(film).filter((p) => p.media && (!only || only.has(p.id))).map(async ({ id, media, zero, from, to }) => {
      try { pieces.set(id, await this.#sounds.piece(this.fileOf(media!), ((from - zero) / 1000) * RATE - 480, ((to - zero) / 1000) * RATE + 480)); } catch (error) { if (!(error instanceof NotFound)) throw new Error(`${media}: ${(error as Error).message}`); }
    }));
    return mix(film, (_, part) => pieces.get(part.id) ?? null, { only });
  }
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
    const camera = await this.#camera?.catch(() => null);
    await camera?.close().catch(() => {});
    this.server.close();
    this.removeAllListeners();
  }
}

export const hasSound = (film: Film): boolean => [...walk(film.layers)].some(({ layer }) => layer.type === 'sound' && !layer.hidden && (layer.src || layer.make));

/** Changes whenever the film would sound different. */
export function soundKey(film: Film): string {
  const sounding = new Set<string>();
  const parents = new Map<string, string | null>();
  for (const { layer, parent } of walk(film.layers)) { parents.set(layer.id, parent?.id ?? null); if (layer.type === 'sound') for (let id: string | null = layer.id; id; id = parents.get(id) ?? null) sounding.add(id); }
  const parts = [...walk(film.layers)].filter(({ layer }) => sounding.has(layer.id)).map(({ layer }) => (layer.type === 'sound' ? layer : [layer.id, layer.at, layer.length, layer.skip, layer.hidden, layer.clock]));
  const media = (film.media ?? []).filter((m) => m.kind === 'sound' || m.sound).map((m) => m.file);
  return createHash('sha1').update(JSON.stringify([film.length, film.values, media, parts])).digest('hex').slice(0, 16);
}
