import type { Scene, Sounds } from '../scene.ts';
import { listen, type Heard } from '../sound/listen.ts';
import { madeFrom, placeSounds, type Placed } from '../sound/mix.ts';

/** What rules hear with level() and beat(). Files are listened to once, elsewhere; the answer is fetched when a rule first asks. */
export class HeardSounds implements Sounds {
  base = '';
  onArrive: () => void = () => {};
  #scene: Scene | null = null;
  #placed: Map<string, Placed> | null = null;
  #heard = new Map<string, Heard | null>();
  #waiting = new Map<string, Promise<void>>();

  listenTo(scene: Scene) { this.#scene = scene; this.#placed = null; }
  get pending(): boolean { return this.#waiting.size > 0; }
  async settle() { while (this.#waiting.size) await Promise.all(this.#waiting.values()); }

  /** A sound layer, or a media id for a sound that is played by some layer. */
  #find(id: string): { heard: Heard; at: (seconds: number) => number } | null {
    this.#placed ??= new Map(placeSounds(this.#scene!.film, this.#scene!).map((p) => [p.id, p]));
    const placed = this.#placed.get(id) ?? [...this.#placed.values()].find((p) => p.media === id);
    if (!placed) throw new Error(`there is no sound "${id}"`);
    const key = placed.make ? `made:${JSON.stringify(placed.place.layer)}` : placed.media!;
    const at = (seconds: number) => placed.at(seconds * 1000) / 1000;
    const known = this.#heard.get(key);
    if (known) return { heard: known, at };
    if (known === null || this.#waiting.has(key)) return null;
    if (placed.make) { const { samples } = madeFrom(placed.place.layer); const heard = listen({ left: samples, right: samples }); this.#heard.set(key, heard); return { heard, at }; }
    this.#waiting.set(key, fetch(`${this.base}heard/${encodeURIComponent(key)}`).then(async (answer) => { this.#heard.set(key, answer.ok ? ((await answer.json()) as Heard) : null); }).catch(() => { this.#heard.set(key, null); }).finally(() => { this.#waiting.delete(key); this.onArrive(); }));
    return null;
  }

  level(id: string, band: string, seconds: number): number {
    const found = this.#find(id);
    if (!found) return 0;
    const list = found.heard[band as 'all'];
    if (!Array.isArray(list)) throw new Error(`"${band}" is not a range of pitch; use low, mid, high or all`);
    const at = found.at(seconds) * 100;
    if (Number.isNaN(at)) return 0; // silent in between
    const k = Math.floor(at);
    const [a, b] = [list[k] ?? 0, list[k + 1] ?? 0];
    return a + (b - a) * (at - k);
  }

  beat(id: string, fall: number, seconds: number): number {
    const found = this.#find(id);
    if (!found) return 0;
    const at = found.at(seconds) + 0.002;
    if (Number.isNaN(at)) return 0;
    const { heard } = found;
    const list = heard.sure > 0.25 ? heard.beats : heard.onsets.filter(([, strength]) => strength > 0.35).map(([t]) => t);
    let [low, high] = [0, list.length];
    while (low < high) { const middle = (low + high) >> 1; if (list[middle]! <= at) low = middle + 1; else high = middle; }
    if (!low) return 0;
    return Math.max(0, 1 - (at - list[low - 1]!) / Math.max(0.01, fall)) ** 2;
  }
}
