import { parentPort } from 'node:worker_threads';
import { holding } from '../sound/dsp.ts';
import { listen, type Heard } from '../sound/listen.ts';
import { loudIn, type Loud } from '../sound/loudness.ts';
import { Mixture, type Stretch } from '../sound/mix.ts';
import { RATE, type Samples } from '../sound/samples.ts';
import type { Film } from '../format.ts';

/** Mixes parts of a film's sound beside everything else, so that the picture never waits for it. */

/** How many samples are worked out at a time. */
export const PIECE = 10 * RATE;
/** What is wanted of a piece: how loud it is, or the sound itself, turned up by so much and held below something. */
export interface PieceWish { film: string; /** The same as long as the piece sounds the same. */ key: string; n: number; only?: string[]; as: 'loudness' | 'stems' | 'whole'; gain?: number; most?: number }
/** Or what there is to hear in a file. */
export interface HeardWish { heard: string; most: number }
export type Wish = PieceWish | HeardWish;
export type ToWorker = { film: Film; name: string } | { id: number; wish: Wish } | { answer: number; source: (Samples & { from: number }) | null } | { answer: number; error: string };
/** A part of the sound as it is heard. Both sides may be the same. */
export interface Stem { id: string; left: Float32Array; right: Float32Array }
const alike = (a: Float32Array, b: Float32Array): boolean => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
export interface Told extends Loud { /** How loud each stem is by itself. */ stems: Record<string, Loud> }
export interface Result { told?: Told; stems?: Stem[]; /** How loud a finished piece is. */ loud?: Loud; /** By how much it was held back at most, from 0 to 1. */ held?: number; heard?: Heard }
export type FromWorker = { ask: number; media: string; from: number; to: number } | ({ done: number } & Result) | { failed: number; why: string };

const port = parentPort;
const send = (message: FromWorker, room: ArrayBuffer[] = []) => port!.postMessage(message, room);

/** Things that are used again, as long as there is room. */
class Shelf<T> {
  readonly #most: number;
  readonly #sizeOf: (value: T) => number;
  readonly #things = new Map<string, T>();
  #size = 0;
  constructor(most: number, sizeOf: (value: T) => number) { this.#most = most; this.#sizeOf = sizeOf; }
  get(key: string): T | undefined { const thing = this.#things.get(key); if (thing !== undefined) { this.#things.delete(key); this.#things.set(key, thing); } return thing; }
  set(key: string, value: T) {
    const old = this.#things.get(key);
    if (old !== undefined) { this.#size -= this.#sizeOf(old); this.#things.delete(key); }
    this.#things.set(key, value);
    this.#size += this.#sizeOf(value);
    for (const [name, thing] of this.#things) { if (this.#size <= this.#most || name === key) break; this.#things.delete(name); this.#size -= this.#sizeOf(thing); }
  }
}
const sizeOf = (thing: unknown): number => (thing && typeof thing === 'object' && 'left' in thing ? (thing as Samples).left.length * ((thing as Samples).left === (thing as Samples).right ? 4 : 8) : 8000);

const films = new Map<string, Film>();
const mixtures = new Map<string, Mixture>();
/** Pieces as they were mixed, with a little around them: most of them are wanted more than once. */
const mixed = new Shelf<Stretch & { from: number }>(260e6, ({ stems }) => [...stems.values()].reduce((sum, s) => sum + sizeOf(s), 0));
const kept = new Shelf<unknown>(160e6, sizeOf);
const waiting = new Map<number, { resolve(source: (Samples & { from: number }) | null): void; reject(error: Error): void }>();
let asked = 0;

/** Half a second before and a tenth after it, for what sees peaks coming and lets go of them slowly. */
const [BEFORE, AFTER] = [RATE / 2, 960];

const read = (media: string, from: number, to: number): Promise<(Samples & { from: number }) | null> => new Promise((resolve, reject) => { const ask = ++asked; waiting.set(ask, { resolve, reject }); send({ ask, media, from, to }); });

async function pieceOf({ film, key, n, only }: PieceWish): Promise<Stretch & { from: number }> {
  const known = mixed.get(key);
  if (known) return known;
  const name = `${film} ${only?.join(' ') ?? ''}`;
  let mixture = mixtures.get(name);
  if (!mixture) { mixtures.set(name, (mixture = new Mixture(films.get(film)!, only && new Set(only)))); while (mixtures.size > 4) mixtures.delete(mixtures.keys().next().value!); }
  const work = mixture.stretch(n * PIECE, PIECE, kept);
  let step = work.next();
  while (!step.done) step = work.next(await read(step.value.media, step.value.from, step.value.to));
  const { start, stems } = step.value;
  const [low, high] = [Math.max(start, n * PIECE - BEFORE), (n + 1) * PIECE + AFTER];
  const cut = (x: Float32Array) => { const out = new Float32Array(high - low); out.set(x.subarray(low - start, high - start)); return out; };
  // Silence needs no room.
  const heard = [...stems].filter(([, s]) => s.left.some((v) => v !== 0) || s.right.some((v) => v !== 0)).map(([id, s]): [string, Samples] => [id, { left: cut(s.left), right: cut(s.right) }]);
  const made = { start: low, from: n * PIECE - low, stems: new Map(heard) };
  mixed.set(key, made);
  return made;
}

async function fulfil(id: number, wish: Wish) {
  if ('heard' in wish) { const sound = await read(wish.heard, 0, wish.most); send({ done: id, heard: listen(sound ?? { left: new Float32Array(0), right: new Float32Array(0) }) }); return; }
  const { stems, from } = await pieceOf(wish);
  const long = from + PIECE + AFTER;
  const sum: Samples = { left: new Float32Array(long), right: new Float32Array(long) };
  for (const s of stems.values()) for (const side of ['left', 'right'] as const) { const [a, b] = [sum[side], s[side]]; for (let i = 0; i < long; i++) a[i]! += b[i]!; }
  if (wish.as === 'loudness') {
    const told: Told = { ...loudIn(sum, from, from + PIECE), stems: Object.fromEntries([...stems].map(([id, s]) => [id, stems.size === 1 ? loudIn(sum, from, from + PIECE) : loudIn(s, from, from + PIECE)])) };
    send({ done: id, told });
    return;
  }
  const { gain = 1, most = 1 } = wish;
  if (gain !== 1) for (const x of [sum.left, sum.right]) for (let i = 0; i < long; i++) x[i]! *= gain;
  const held = holding(sum, most);
  let deepest = 1;
  if (held) for (let i = from; i < from + PIECE; i++) if (held[i]! < deepest) deepest = held[i]!;
  // Every stem is held back as the whole is, so that together they are what a file holds.
  const parts: Array<[string, Samples]> = wish.as === 'whole' ? [['', sum]] : [...stems];
  const by = wish.as === 'whole' ? 1 : gain;
  const out = parts.map(([id, s]): Stem => {
    const [left, right] = [s.left, s.right].map((x) => { const y = x.slice(from, from + PIECE); if (by !== 1 || held) for (let i = 0; i < PIECE; i++) y[i]! *= by * (held ? held[from + i]! : 1); return y; }) as [Float32Array, Float32Array];
    return { id, left, right: alike(left, right) ? left : right };
  });
  const loud = wish.as === 'whole' ? loudIn(out[0]!) : undefined;
  send({ done: id, stems: out, loud, held: deepest }, [...new Set(out.flatMap((s) => [s.left.buffer as ArrayBuffer, s.right.buffer as ArrayBuffer]))]);
}

port?.on('message', (message: ToWorker) => {
  if ('film' in message) { films.set(message.name, message.film); while (films.size > 4) films.delete(films.keys().next().value!); return; }
  if ('wish' in message) { fulfil(message.id, message.wish).catch((error: Error) => send({ failed: message.id, why: error.message })); return; }
  const one = waiting.get(message.answer);
  waiting.delete(message.answer);
  if ('error' in message) one?.reject(new Error(message.error)); else one?.resolve(message.source);
});
