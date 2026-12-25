import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { Film } from '../format.ts';
import type { Heard } from '../sound/listen.ts';
import { loudnessOf, type Loud, type Loudness } from '../sound/loudness.ts';
import { Mixture } from '../sound/mix.ts';
import { RATE, type Samples } from '../sound/samples.ts';
import type { FromWorker, PieceWish, Result, Stem, Told, ToWorker, Wish } from './mix-worker.ts';

/** How long a piece of the film's sound is, in seconds and in samples. */
export const SECONDS = 10;
export const PIECE = SECONDS * RATE;
/** The loudest that is played in the window. */
const MOST = 0.97;
const hash = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16);
/** Two at once are enough, so that drawing has the rest of the computer. */
const WORKERS = Math.max(1, Math.min(3, Math.floor(availableParallelism() / 3)));

type Read = (media: string, from: number, to: number) => Promise<(Samples & { from: number }) | null>;
interface Job { wish: Wish; /** Which worker does it. The same one always does the same piece, as it still has it. */ place: number; soon: boolean; owner: object; film: Film | null; resolve(done: Result): void; reject(error: Error): void }
interface Hand { worker: Worker; job: (Job & { id: number }) | null; films: Set<string> }

/** Nobody waits for this sound any more, as the film sounds different by now. */
export class Dropped extends Error {}

/** Has the sound of films mixed, piece by piece. What was mixed is kept as long as it sounds the same, whatever else changes. */
export class Mixer {
  readonly #read: Read;
  readonly #hands: Array<Hand | null> = Array.from({ length: WORKERS }, () => null);
  #queue: Job[] = [];
  #next = 0;
  /** How loud each piece is, by its key. Little enough to be kept for as long as the film is open. */
  readonly told = new Map<string, Told>();
  #closed = false;

  constructor(read: Read) { this.#read = read; }

  /** The sound of a film, or only of some of its layers. */
  of(film: Film, only?: ReadonlySet<string>): Mix { return new Mix(this, film, only); }
  /** What there is to hear in the beginning of a file, up to so many samples. */
  async heard(media: string, most: number): Promise<Heard> { return (await this.do({ wish: { heard: media, most }, place: WORKERS - 1, soon: false, owner: this, film: null })).heard!; }

  do(job: Omit<Job, 'resolve' | 'reject'>): Promise<Result> {
    if (this.#closed) return Promise.reject(new Error('The film was closed'));
    return new Promise((resolve, reject) => { this.#queue.push({ ...job, resolve, reject }); this.#hand(); });
  }
  /** Leaves out what is still waiting for a sound that nobody wants any more. */
  forget(owner: object) { this.#queue = this.#queue.filter((job) => { if (job.owner !== owner) return true; job.reject(new Dropped('Stopped')); return false; }); }

  #hand() {
    for (let place = 0; place < WORKERS; place++) {
      if (this.#hands[place]?.job) continue;
      const mine = (soon: boolean) => this.#queue.findIndex((j) => j.place % WORKERS === place && j.soon === soon);
      const at = mine(true) >= 0 ? mine(true) : mine(false);
      if (at < 0) continue;
      const hand = (this.#hands[place] ??= this.#hire(place));
      const job = { ...this.#queue.splice(at, 1)[0]!, id: ++this.#next };
      hand.job = job;
      hand.worker.ref();
      const send = (message: ToWorker) => hand.worker.postMessage(message);
      const { wish, film } = job;
      if (film && 'film' in wish && !hand.films.has(wish.film)) { hand.films.add(wish.film); send({ film, name: wish.film }); while (hand.films.size > 4) hand.films.delete(hand.films.values().next().value!); }
      send({ id: job.id, wish });
    }
  }
  #hire(place: number): Hand {
    const worker = new Worker(new URL('./mix-worker.ts', import.meta.url));
    const hand: Hand = { worker, job: null, films: new Set() };
    const end = (): Job | null => { const { job } = hand; hand.job = null; worker.unref(); return job; };
    worker.on('message', (message: FromWorker) => {
      if ('ask' in message) {
        const { ask, media, from, to } = message;
        this.#read(media, from, to).then((source) => { worker.postMessage({ answer: ask, source } satisfies ToWorker, source ? ([...new Set([source.left.buffer, source.right.buffer])] as ArrayBuffer[]) : []); }, (error: Error) => { worker.postMessage({ answer: ask, error: error.message } satisfies ToWorker); });
        return;
      }
      const job = end();
      if ('failed' in message) job?.reject(new Error(message.why)); else job?.resolve(message);
      this.#hand();
    });
    const lost = (error: Error) => { if (this.#hands[place] !== hand) return; this.#hands[place] = null; end()?.reject(error); if (!this.#closed) this.#hand(); };
    worker.on('error', lost);
    worker.on('exit', () => lost(new Error('Mixing the sound was stopped')));
    return hand;
  }
  close() { this.#closed = true; for (const job of this.#queue) job.reject(new Error('Stopped')); this.#queue = []; for (const hand of this.#hands) void hand?.worker.terminate(); }
}

/** The sound of one film as it is at the moment. */
export class Mix {
  readonly film: Film;
  /** Changes when any of it sounds different. */
  readonly key: string;
  /** The key of each piece. Empty where nothing is heard. */
  readonly pieces: string[];
  readonly #mixer: Mixer;
  readonly #only: string[] | undefined;
  #loudness: Promise<Loudness> | null = null;

  constructor(mixer: Mixer, film: Film, only?: ReadonlySet<string>) {
    this.#mixer = mixer;
    this.film = film;
    this.#only = only && [...only];
    const mixture = new Mixture(film, only);
    this.pieces = Array.from({ length: Math.ceil(mixture.count / PIECE) }, (_, n) => { const all = mixture.describe(n * PIECE, PIECE); return all && hash(all); });
    this.key = hash(`${mixture.count} ${this.pieces.join(' ')}`);
  }

  #wish(n: number, more: Pick<PieceWish, 'as' | 'gain' | 'most'>, soon: boolean) { return this.#mixer.do({ wish: { film: this.key, key: this.pieces[n]!, n, ...(this.#only ? { only: this.#only } : {}), ...more }, place: n, soon, owner: this, film: this.film }); }

  /** How loud a piece is. */
  async tell(n: number, soon = false): Promise<Told> {
    const key = this.pieces[n];
    if (!key) return { energy: new Float64Array(SECONDS * 10), peak: 0, stems: {} };
    const known = this.#mixer.told.get(key);
    if (known) return known;
    const { told } = await this.#wish(n, { as: 'loudness' }, soon);
    this.#mixer.told.set(key, told!);
    return told!;
  }
  /** What is known of its loudness already, piece by piece. */
  get known(): Array<Told | null> { return this.pieces.map((key) => (key ? this.#mixer.told.get(key) ?? null : { energy: new Float64Array(SECONDS * 10), peak: 0, stems: {} })); }
  /** How loud the whole is. `onMore` hears how far it is. */
  loudness(onMore: (share: number) => void = () => {}): Promise<Loudness> {
    let done = 0;
    this.#loudness ??= Promise.all(this.pieces.map((_, n) => this.tell(n).then((told) => { onMore(++done / this.pieces.length); return told; }))).then((all) => loudnessOf(this.#cut(all)));
    this.#loudness.catch(() => { this.#loudness = null; });
    return this.#loudness;
  }
  /** How loud it is in a file: turned up or down, and with its peaks held back. */
  async finished(by: number, most: number): Promise<Loudness> {
    const all = await Promise.all(this.pieces.map((_, n) => this.whole(n, by, most)));
    return loudnessOf(this.#cut(all.map(({ loud }) => ({ ...loud, stems: {} }))));
  }
  /** How loud a stretch of it is, and the curve of its loudness in steps of 100 ms. */
  async stretch(from: number, to: number): Promise<Pick<Loudness, 'lufs' | 'short'>> {
    const parts = await Promise.all(this.pieces.map((_, n) => this.tell(n)));
    const energy = parts.flatMap((p) => [...p.energy]).slice(Math.floor(from / 100), Math.ceil(to / 100));
    return loudnessOf([{ energy: Float64Array.from(energy), peak: 0 }]);
  }
  /** How loud each of its stems is by itself. */
  async apart(): Promise<Map<string, Loudness>> {
    const all = this.#cut(await Promise.all(this.pieces.map((_, n) => this.tell(n))));
    const none = { energy: new Float64Array(SECONDS * 10), peak: 0 };
    return new Map([...new Set(all.flatMap((t) => Object.keys(t.stems)))].map((id) => [id, loudnessOf(all.map((t) => t.stems[id] ?? { ...none, energy: none.energy.slice(0, t.energy.length) }))]));
  }
  /** Without what lies beyond the end of the film. */
  #cut(all: Told[]): Told[] {
    const last = Math.floor((this.film.length / 100) % (SECONDS * 10)) || (this.film.length % 10_000 ? 0 : SECONDS * 10);
    return all.map((t, n) => (n < all.length - 1 ? t : { ...t, energy: t.energy.slice(0, last), stems: Object.fromEntries(Object.entries(t.stems).map(([id, s]) => [id, { ...s, energy: s.energy.slice(0, last) }])) }));
  }

  /** A piece as the window plays it: every track by itself. With a gain, as loud as in the file. */
  async stems(n: number, gain?: { by: number; most: number }): Promise<Stem[]> {
    if (!this.pieces[n]) return [];
    return (await this.#wish(n, { as: 'stems', gain: gain?.by ?? 1, most: gain?.most ?? MOST }, true)).stems!;
  }
  /** A piece as it goes into a file. */
  async whole(n: number, gain: number, most: number): Promise<Samples & { held: number; loud: Loud }> {
    if (!this.pieces[n]) { const none = new Float32Array(PIECE); return { left: none, right: none, held: 1, loud: { energy: new Float64Array(SECONDS * 10), peak: 0 } }; }
    const { stems, held, loud } = await this.#wish(n, { as: 'whole', gain, most }, false);
    return { left: stems![0]!.left, right: stems![0]!.right, held: held!, loud: loud! };
  }
  /** Nobody waits for it any more. */
  drop() { this.#mixer.forget(this); }
}
