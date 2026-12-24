import { open, readFile } from 'node:fs/promises';
import { start } from '../../programs.ts';
import { RATE, type Samples } from '../sound/samples.ts';
import { Cache } from './cache.ts';
import { probe } from './media.ts';

/** Part of a sound. `from` is the number of its first sample in the file. */
export interface Piece extends Samples { from: number }

/** At once, so that playing has the rest of the computer. */
const MOST = 2;
const HOP = RATE / 100;
/** What one side of a stereo sound gets from a sound with a single one. */
const HALF = Math.SQRT1_2;

/** A sound that is read, or has been. What is there already can be used while the rest is on its way. */
interface Reading { file: string; sides: 1 | 2; count: number; ended: boolean; error: Error | null; waiting: Array<{ to: number; go(): void }>; wave: Promise<Buffer> }

/**
 * The sound of the film's files. Each is read once and kept on the disk as plain numbers,
 * so that a few seconds from the middle of a long recording are there at once.
 */
export class Sounds {
  readonly #cache = new Cache('sound', 6e9);
  readonly #readings = new Map<string, Promise<Reading>>();
  readonly #stop = new AbortController();
  #busy = 0;
  readonly #queue: Array<() => void> = [];

  /** Samples of a file from one number up to another, as far as there are any. */
  async piece(path: string, from: number, to: number): Promise<Piece> {
    for (let tries = 0; ; tries++) {
      const name = await this.#cache.nameFor(path, 'sound');
      const kept = this.#reading(path, name);
      const reading = await kept;
      if (!reading.ended && reading.count < to) await new Promise<void>((go) => { reading.waiting.push({ to, go }); });
      if (reading.error) throw reading.error;
      try { return await readPiece(reading, Math.max(0, Math.floor(from)), Math.min(Math.ceil(to), reading.count)); } catch (error) {
        if (tries > 1) throw error;
        // The file has just got its own name, or it was thrown away to make room and has to be made again.
        if (!reading.ended) await reading.wave; else if (this.#readings.get(name) === kept) this.#readings.delete(name);
      }
    }
  }

  /** The shape of a sound to draw: the lowest and highest point of every hundredth of a second, from -127 to 127. */
  async wave(path: string): Promise<Buffer> {
    const name = await this.#cache.nameFor(path, 'sound');
    const known = this.#readings.has(name) ? null : await this.#cache.find(`${name}.wave`);
    return known ? readFile(known) : (await this.#reading(path, name)).wave;
  }

  #reading(path: string, name: string): Promise<Reading> {
    let reading = this.#readings.get(name);
    if (!reading) {
      this.#readings.set(name, (reading = this.#begin(path, name)));
      const forget = () => { this.#readings.delete(name); };
      reading.then((r) => r.wave.catch(forget), forget);
    }
    return reading;
  }

  async #begin(path: string, name: string): Promise<Reading> {
    for (const sides of [1, 2] as const) {
      const [file, wave] = [await this.#cache.find(`${name}.${sides}.f32`), await this.#cache.find(`${name}.wave`)];
      if (file && wave) { const handle = await open(file, 'r'); const { size } = await handle.stat(); await handle.close(); return { file, sides, count: Math.floor(size / 4 / sides), ended: true, error: null, waiting: [], wave: readFile(wave) }; }
    }
    const audio = (await probe(path)).streams.find((s) => s.codec_type === 'audio') as { channels?: number } | undefined;
    if (!audio) throw new Error('this file has no sound');
    const reading: Reading = { file: '', sides: audio.channels === 1 ? 1 : 2, count: 0, ended: false, error: null, waiting: [], wave: Promise.resolve(Buffer.alloc(0)) };
    const tell = () => { reading.waiting = reading.waiting.filter((w) => { if (!reading.ended && reading.count < w.to) return true; w.go(); return false; }); };
    reading.wave = this.#read(path, name, reading, tell).catch((error: Error) => { reading.error = error; throw error; }).finally(() => { reading.ended = true; tell(); });
    reading.wave.catch(() => {}); // whoever waits for it hears of it
    return reading;
  }

  async #read(path: string, name: string, reading: Reading, tell: () => void): Promise<Buffer> {
    if (this.#busy >= MOST) await new Promise<void>((go) => { this.#queue.push(go); });
    this.#busy++;
    try {
      const wave = new Wave(reading.sides);
      const { signal } = this.#stop;
      reading.file = await this.#cache.make(`${name}.${reading.sides}.f32`, async (part) => {
        const file = await open(part, 'w');
        // Where a sound begins later than its picture, or has a hole, there is silence, so that both stay in step.
        const child = start('ffmpeg', ['-v', 'error', '-nostdin', '-i', path, '-map', '0:a:0', '-vn', '-af', 'aresample=async=1:first_pts=0', '-ac', String(reading.sides), '-ar', String(RATE), '-f', 'f32le', '-']);
        const stop = () => child.kill('SIGKILL');
        signal.addEventListener('abort', stop, { once: true });
        let words = '';
        child.stderr.setEncoding('utf8').on('data', (part: string) => { words = (words + part).slice(-2000); });
        child.stdin.end();
        const closed = new Promise<number | null>((done, fail) => child.on('error', fail).on('close', done));
        closed.catch(() => {});
        try {
          let rest: Buffer = Buffer.alloc(0);
          const size = 4 * reading.sides;
          reading.file = part;
          for await (const bytes of child.stdout as AsyncIterable<Buffer>) {
            const all = rest.length ? Buffer.concat([rest, bytes]) : bytes;
            const whole = all.length - (all.length % size);
            await file.write(all, 0, whole);
            wave.add(all.subarray(0, whole));
            rest = all.subarray(whole);
            reading.count += whole / size;
            if (reading.waiting.length) tell();
          }
          const code = await closed;
          if (signal.aborted) throw new Error('Stopped');
          if (code !== 0 && !reading.count) throw new Error(words.trim().split('\n').at(-1) || 'its sound cannot be read');
        } finally { stop(); signal.removeEventListener('abort', stop); await file.close(); }
      });
      const bytes = wave.end();
      await this.#cache.keep(`${name}.wave`, bytes);
      return bytes;
    } finally { this.#busy--; this.#queue.shift()?.(); }
  }

  close() { this.#stop.abort(); }
}

async function readPiece({ file, sides }: Reading, from: number, to: number): Promise<Piece> {
  const count = Math.max(0, to - from);
  const both = new Float32Array(count * sides);
  if (count) {
    const handle = await open(file, 'r');
    try { const bytes = Buffer.from(both.buffer); for (let at = 0; at < bytes.length;) { const { bytesRead } = await handle.read(bytes, at, bytes.length - at, from * 4 * sides + at); if (!bytesRead) break; at += bytesRead; } } finally { await handle.close(); }
  }
  if (sides === 1) { for (let i = 0; i < count; i++) both[i]! *= HALF; return { left: both, right: both.slice(), from }; }
  const [left, right] = [new Float32Array(count), new Float32Array(count)];
  for (let i = 0; i < count; i++) { left[i] = both[i * 2]!; right[i] = both[i * 2 + 1]!; }
  return { left, right, from };
}

/** Draws the shape of a sound while it goes by. */
class Wave {
  readonly #sides: 1 | 2;
  #points = new Int8Array(1 << 14);
  #count = 0;
  #at = 0;
  #low = 0;
  #high = 0;
  constructor(sides: 1 | 2) { this.#sides = sides; }

  add(bytes: Buffer) {
    const sides = this.#sides;
    const view = bytes.byteOffset % 4 ? new Float32Array(new Uint8Array(bytes).buffer) : new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
    for (let i = 0; i < view.length; i += sides) {
      const v = sides === 1 ? view[i]! * HALF : (view[i]! + view[i + 1]!) / 2;
      if (v < this.#low) this.#low = v; else if (v > this.#high) this.#high = v;
      if (++this.#at === HOP) this.#next();
    }
  }
  #next() {
    if (this.#count + 2 > this.#points.length) { const more = new Int8Array(this.#points.length * 2); more.set(this.#points); this.#points = more; }
    this.#points[this.#count++] = Math.max(-127, Math.round(this.#low * 127));
    this.#points[this.#count++] = Math.min(127, Math.round(this.#high * 127));
    this.#at = this.#low = this.#high = 0;
  }
  end(): Buffer { if (this.#at) this.#next(); return Buffer.from(this.#points.buffer, 0, this.#count); }
}
