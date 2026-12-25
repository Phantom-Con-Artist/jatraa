import { readCube } from '../cube.ts';
import type { Gl } from './gl.ts';

/** Something on the graphics card that took time to get there. */
export interface Loaded { texture: WebGLTexture; width: number; height: number; /** How many bytes a pixel takes, when it is not the usual four. */ depth?: number; cube?: { size: number; low: number[]; high: number[] } }
interface Entry {
  loaded: Loaded | null; bytes: number;
  /** The drawing it was last used in, and the moment. */
  used: number; seen: number;
  /** It was drawn for one of the later moments of a frame, so it may well never be wanted again. */
  passing: boolean;
  error?: string;
}

const BUDGET = 400e6;

/** Pictures, film frames and masks, kept while there is room. */
export class Assets {
  readonly gl: Gl;
  /** Where the film's media is served. */
  base = '';
  /** Called when something arrives that a drawing was missing. */
  onArrive: () => void = () => {};
  /** What could not be loaded, and why. */
  readonly problems = new Map<string, string>();
  /** Whether the present drawing has to do without something that is still on its way. */
  missed = false;
  /** How many files may be on their way at once. */
  most = Infinity;
  #running = 0;
  readonly #queue: Array<() => void> = [];
  #entries = new Map<string, Entry>();
  #waiting = new Map<string, Promise<void>>();
  #bytes = 0;
  #clock = 0;
  /** Counts the moments that frames are put together from. */
  #moment = 0;
  #later = false;

  constructor(gl: Gl) { this.gl = gl; }

  /** Starts a new drawing: anything it uses will not be thrown away meanwhile. */
  begin() { this.missed = false; this.#later = false; this.#clock++; this.#moment++; this.#trim(); }
  /** Goes on to the next moment of the same drawing. */
  next() { this.#later = true; this.#moment++; this.#trim(); }
  /** Lets go of everything. What is needed again comes again. */
  rest() { for (const [key, entry] of this.#entries) if (entry.loaded) this.#drop(key, entry); }
  /** How many bytes all of it takes. */
  get bytes(): number { return this.#bytes; }
  get pending(): boolean { return this.#waiting.size > 0; }
  async settle() { while (this.#waiting.size) await Promise.all(this.#waiting.values()); }

  /** Drawn here and now. */
  now(key: string, make: () => Loaded): Loaded {
    const known = this.#entries.get(key);
    if (known?.loaded) { this.#use(known); return known.loaded; }
    const loaded = make();
    this.#keep(key, loaded, this.#later);
    return loaded;
  }

  /** Loaded in the background: null until it has arrived. */
  later(key: string, load: () => Promise<{ source: TexImageSource; width: number; height: number } | Loaded>): Loaded | null {
    const known = this.#entries.get(key);
    if (known) { this.#use(known); return known.loaded; }
    this.missed = true;
    if (!this.#waiting.has(key)) {
      this.#waiting.set(key, load().then((got) => {
        const loaded = 'texture' in got ? got : { texture: this.gl.upload(got.source, got.width, got.height, 'picture'), width: got.width, height: got.height };
        if (!('texture' in got) && 'close' in got.source) (got.source as ImageBitmap).close();
        this.#keep(key, loaded);
        this.problems.delete(key);
      }).catch((error: Error) => {
        this.#entries.set(key, { loaded: null, bytes: 0, used: this.#clock, seen: this.#moment, passing: false, error: error.message });
        this.problems.set(key, error.message);
      }).finally(() => { this.#waiting.delete(key); this.onArrive(); }));
    }
    return null;
  }

  /** Throws away everything of one kind, such as text drawn before its font was there. */
  drop(kind: string) { for (const [key, entry] of this.#entries) if (key.startsWith(kind)) this.#drop(key, entry); }
  #drop(key: string, { loaded, bytes }: Entry) { if (loaded) this.gl.gl.deleteTexture(loaded.texture); this.#bytes -= bytes; this.#entries.delete(key); }
  #use(entry: Entry) { entry.used = this.#clock; entry.seen = this.#moment; }

  /** Tries again what failed, after the film changed. */
  forgive() { for (const [key, entry] of this.#entries) if (entry.error) { this.#entries.delete(key); this.problems.delete(key); } }

  #keep(key: string, loaded: Loaded, passing = false) {
    const bytes = loaded.width * loaded.height * (loaded.depth ?? 4) * 1.33;
    this.#entries.set(key, { loaded, bytes, used: this.#clock, seen: this.#moment, passing });
    this.#bytes += bytes;
  }

  /** What was drawn for a single moment goes first. The rest has to wait until a few drawings could do without it. */
  #trim() {
    if (this.#bytes < BUDGET) return;
    const old = [...this.#entries].sort((a, b) => a[1].seen - b[1].seen);
    for (const passing of this.#later ? [true] : [true, false]) for (const [key, entry] of old) {
      if (this.#bytes < BUDGET * 0.6) return;
      if (entry.passing === passing && (passing ? entry.seen < this.#moment - 1 : entry.used < this.#clock - 2)) this.#drop(key, entry);
    }
  }

  async #get(path: string): Promise<Response> {
    if (this.#running >= this.most) await new Promise<void>((go) => { this.#queue.push(go); });
    this.#running++;
    try {
      const answer = await fetch(this.base + path);
      if (!answer.ok) throw new Error((await answer.text()).slice(0, 300) || `the file cannot be read (${answer.status})`);
      return answer;
    } finally { this.#running--; this.#queue.pop()?.(); } // what was asked for last is what is wanted most
  }

  /** A still picture from the film's media, no larger than needed. */
  media(id: string, version = ''): Loaded | null {
    return this.later(`media:${id}:${version}`, async () => {
      const blob = await (await this.#get(`media/${encodeURIComponent(id)}`)).blob();
      if (blob.type.includes('svg')) return drawSvg(await blob.text(), 2);
      const source = await createImageBitmap(blob, { premultiplyAlpha: 'none' });
      return { source, width: source.width, height: source.height };
    });
  }

  /** Asks for something that will be needed soon. This drawing can do without it. */
  soon(ask: () => unknown) { const { missed } = this; ask(); this.missed = missed; }

  /** One frame of a clip, or of a layer that another program draws. `how` says how it is to be made. */
  frame(path: string, how = ''): Loaded | null {
    return this.later(`frame:${path}`, async () => {
      const answer = await this.#get(path + how);
      const [kind, width, height] = (answer.headers.get('x-pixels') ?? '').split(' ');
      if (kind) return { texture: this.gl.fine(await answer.arrayBuffer(), Number(width), Number(height), kind === 'rgba16'), width: Number(width), height: Number(height), depth: 8 };
      const source = await createImageBitmap(await answer.blob(), { premultiplyAlpha: 'none' });
      return { source, width: source.width, height: source.height };
    });
  }

  /** A frame that was shown a moment ago and has to stand in for the next one. */
  still(path: string): Loaded | null { const known = this.#entries.get(`frame:${path}`); if (!known?.loaded) return null; this.#use(known); return known.loaded; }

  /** Where a frame is: here, on its way, or neither. */
  whereIs(path: string): 'here' | 'coming' | null { return this.#entries.get(`frame:${path}`)?.loaded ? 'here' : this.#waiting.has(`frame:${path}`) ? 'coming' : null; }

  svg(code: string, scale: number): Loaded | null {
    return this.later(`svg:${scale}:${code}`, () => drawSvg(code, scale));
  }

  cube(id: string): Loaded | null {
    return this.later(`cube:${id}`, async () => {
      const { size, data, low, high } = readCube(await (await this.#get(`media/${encodeURIComponent(id)}`)).text());
      const { gl } = this.gl;
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_3D, texture);
      const rgba = new Float32Array(size ** 3 * 4);
      for (let i = 0; i < size ** 3; i++) { rgba.set(data.subarray(i * 3, i * 3 + 3), i * 4); rgba[i * 4 + 3] = 1; }
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA32F, size, size, size, 0, gl.RGBA, gl.FLOAT, rgba);
      for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, name, gl.NEAREST);
      return { texture, width: size, height: size * size, cube: { size, low, high } };
    });
  }
}

/** The size an SVG asks for. */
export function svgSize(code: string): [number, number] {
  const tag = /<svg\b[^>]*>/i.exec(code)?.[0] ?? '';
  const read = (name: string) => { const v = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, 'i').exec(tag)?.[1]; return v ? Number(v) : 0; };
  const view = /\sviewBox\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.trim().split(/[\s,]+/).map(Number);
  const [w, h] = [read('width'), read('height')];
  if (w && h) return [w, h];
  if (view?.length === 4 && view[2]! > 0 && view[3]! > 0) return w ? [w, (w * view[3]!) / view[2]!] : h ? [(h * view[2]!) / view[3]!, h] : [view[2]!, view[3]!];
  return [w || 300, h || 150];
}

async function drawSvg(code: string, scale: number): Promise<{ source: OffscreenCanvas; width: number; height: number }> {
  const [w, h] = svgSize(code);
  const by = Math.min(scale, 8192 / w, 8192 / h);
  const [width, height] = [Math.max(1, Math.round(w * by)), Math.max(1, Math.round(h * by))];
  // The picture is told its final size, so that it is drawn sharp instead of enlarged.
  const tag = /<svg\b[^>]*>/i.exec(code)?.[0];
  if (!tag) throw new Error('this is not an SVG picture');
  let head = tag.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/<svg/i, `<svg width="${width}" height="${height}"`);
  if (!/viewBox/i.test(head)) head = head.replace(/<svg/i, `<svg viewBox="0 0 ${w} ${h}"`);
  if (!/\sxmlns\s*=/i.test(head)) head = head.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(code.replace(tag, head))}`;
  try { await image.decode(); } catch { throw new Error('this SVG picture cannot be read. Is it complete XML?'); }
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(image, 0, 0, width, height);
  return { source: canvas, width, height };
}
