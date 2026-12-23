import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import type { Desk } from '../desk.ts';
import { walk, type Film, type Media } from '../format.ts';
import { pathIn } from '../project.ts';
import { listen, outline, type Heard } from '../sound/listen.ts';
import { loudness, hold, type Loudness } from '../sound/loudness.ts';
import { mix } from '../sound/mix.ts';
import type { Samples } from '../sound/samples.ts';
import { decode, wav } from './sound-files.ts';
import { Camera } from './camera.ts';
import { Clips } from './clips.ts';
import { LocalServer, NotFound, sendFile } from './server.ts';

export interface Mixed { key: string; samples: Samples; loudness: Loudness }
interface Events { sound: [{ key: string; lufs: number; peak: number } | null]; download: [number] }

/** Everything around an open film that draws, plays and serves it: files, clips, sound and the hidden camera. */
export class Rig extends EventEmitter<Events> {
  readonly server: LocalServer;
  readonly desk: Desk;
  readonly #clips = new Clips();
  #files = new Map<string, Media>();
  #samples = new Map<string, Promise<Samples>>();
  #heard = new Map<string, Promise<Heard>>();
  #mixed: Promise<Mixed> | null = null;
  #mixedKey = '';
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
    server.on('frame', async (_, response, [id, n]) => {
      const media = this.#media(id ?? '');
      const { type, body } = await this.#clips.frame(this.fileOf(media.id), media, Number(n));
      response.writeHead(200, { 'content-type': type, 'content-length': body.length, 'cache-control': 'max-age=3600' }).end(body);
    });
    const json = (value: unknown) => { const body = Buffer.from(JSON.stringify(value)); return { 'content-type': 'application/json', 'content-length': body.length, body }; };
    server.on('heard', async (_, response, [id]) => { const { body, ...head } = json(await this.heard(id ?? '')); response.writeHead(200, head).end(body); });
    server.on('wave', async (_, response, [id]) => { const { body, ...head } = json(outline(await this.samplesOf(id ?? ''))); response.writeHead(200, head).end(body); });
    server.on('sound.wav', async (_, response) => { const { samples } = await this.mixed(); const body = wav(samples); response.writeHead(200, { 'content-type': 'audio/wav', 'content-length': body.length }).end(body); });
    server.on('picture', (_, response, [key]) => { const picture = this.#pictures.get(key ?? ''); if (!picture) throw new NotFound('This picture is no longer kept'); response.writeHead(200, { 'content-type': picture.type, 'content-length': picture.body.length, 'cache-control': 'max-age=86400' }).end(picture.body); });
  }

  static async open(desk: Desk): Promise<Rig> { return new Rig(await LocalServer.start(), desk); }

  /** Media stays reachable after it was removed: an undo, or an older film, may ask for it. */
  #know(film: Film) { for (const m of film.media ?? []) this.#files.set(m.id, m); }
  #media(id: string): Media { const media = this.#files.get(id); if (!media) throw new NotFound(`the film has no media "${id}"`); return media; }
  fileOf(id: string): string { return pathIn(this.desk.folder, this.#media(id).file); }

  // Sound

  samplesOf(id: string): Promise<Samples> {
    const { file } = this.#media(id);
    let samples = this.#samples.get(file);
    if (!samples) {
      samples = decode(this.fileOf(id));
      this.#samples.set(file, samples);
      samples.catch(() => this.#samples.delete(file));
      while (this.#samples.size > 24) this.#samples.delete(this.#samples.keys().next().value!);
    }
    return samples;
  }
  heard(id: string): Promise<Heard> {
    const { file } = this.#media(id);
    let heard = this.#heard.get(file);
    if (!heard) { heard = this.samplesOf(id).then(listen); this.#heard.set(file, heard); heard.catch(() => this.#heard.delete(file)); }
    return heard;
  }

  /** The film's sound, mixed again only when something about it changed. */
  mixed(film = this.desk.film): Promise<Mixed> {
    const key = soundKey(film);
    if (this.#mixed && this.#mixedKey === key) return this.#mixed;
    const made = this.mix(film).then((samples) => {
      hold(samples, 0.97);
      return { key, samples, loudness: loudness(samples) };
    });
    if (film === this.desk.film) { this.#mixed = made; this.#mixedKey = key; made.catch(() => { this.#mixed = null; }); }
    return made;
  }
  async mix(film: Film, only?: ReadonlySet<string>): Promise<Samples> {
    const ids = new Set([...walk(film.layers)].filter(({ layer }) => layer.type === 'sound' && !layer.make && layer.src && !layer.hidden).map(({ layer }) => layer.src as string));
    const found = new Map<string, Samples>();
    await Promise.all([...ids].map(async (id) => { try { found.set(id, await this.samplesOf(id)); } catch (error) { if (!(error instanceof NotFound)) throw new Error(`${id}: ${(error as Error).message}`); } }));
    return mix(film, (id) => found.get(id) ?? null, { only });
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
  const parts = [...walk(film.layers)].filter(({ layer }) => sounding.has(layer.id)).map(({ layer }) => (layer.type === 'sound' ? layer : [layer.id, layer.at, layer.length, layer.hidden, layer.clock]));
  const media = (film.media ?? []).filter((m) => m.kind === 'sound' || m.sound).map((m) => m.file);
  return createHash('sha1').update(JSON.stringify([film.length, film.values, media, parts])).digest('hex').slice(0, 16);
}
