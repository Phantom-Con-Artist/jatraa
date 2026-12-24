import { Projector } from '../../../film/draw/projector.ts';
import type { Film } from '../../../film/format.ts';
import { player } from './player.ts';
import { drafting, studio } from './store.ts';

/** A small picture someone in the window would like to have. */
export interface Order {
  film: Film;
  T: number;
  /** In device pixels. */
  height: number;
  /** Lower ones are made first. */
  rank: number;
  done(picture: ImageData): void;
}

/** Makes small pictures of films, one after another while the window has nothing else to do. The preview never waits for it. */
class Darkroom {
  #projector: Projector | null = null;
  #broken = false;
  #film: Film | null = null;
  #orders = new Set<Order>();
  /** Made without a font or file that was still on its way. They are made again once it is there. */
  #unfinished = new Set<Order>();
  #asked = false;

  /** Orders a picture. Calling what it returns takes the order back. */
  order(order: Order): () => void {
    this.#orders.add(order);
    this.#ask();
    return () => { this.#orders.delete(order); this.#unfinished.delete(order); };
  }

  #ask() {
    if (this.#asked || this.#broken || !this.#orders.size) return;
    this.#asked = true;
    requestIdleCallback(this.#work, { timeout: player.playing ? 1000 : 120 });
  }

  #work = (deadline: IdleDeadline) => {
    this.#asked = false;
    // While someone drags or watches, only what fits into the pauses is made.
    if (drafting()) { setTimeout(() => this.#ask(), 120); return; }
    const until = performance.now() + (player.playing ? 0 : 9);
    do {
      const next = this.#next();
      if (!next) return;
      this.#orders.delete(next);
      this.#make(next);
    } while (deadline.timeRemaining() > 6 || performance.now() < until);
    this.#ask();
  };

  #next(): Order | null {
    let best: Order | null = null;
    for (const o of this.#orders) if (!best || o.rank < best.rank || (o.rank === best.rank && o.film === this.#film && best.film !== this.#film)) best = o;
    return best;
  }

  #open(): Projector | null {
    if (this.#projector || this.#broken) return this.#projector;
    try {
      this.#projector = new Projector(document.createElement('canvas'));
      this.#projector.clips = 'small';
      this.#projector.assets.most = 2; // the preview needs the rest of what can be fetched at once
      this.#projector.assets.onArrive = () => { for (const o of this.#unfinished) this.#orders.add(o); this.#unfinished.clear(); this.#ask(); };
    } catch { this.#broken = true; } // the preview says why
    return this.#projector;
  }

  #make(order: Order) {
    const projector = this.#open();
    if (!projector) return;
    const { film, T, height } = order;
    if (film !== this.#film) { projector.assets.base = studio.get().url; projector.load(film); this.#film = film; }
    const drawn = projector.render({ T, scale: Math.max(height / film.height, 16 / Math.min(film.width, film.height)), samples: 1 });
    if (projector.lacks) this.#unfinished.add(order);
    // A clip that is not there yet would look like a hole in the film.
    if (projector.hole) { projector.gl.release(drawn); return; }
    const bytes = projector.read(drawn);
    const picture = new ImageData(new Uint8ClampedArray(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength), drawn.width, drawn.height);
    projector.gl.release(drawn);
    order.done(picture);
  }
}

export const darkroom = new Darkroom();
