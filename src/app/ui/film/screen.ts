import type { Film } from '../../../film/format.ts';
import { Projector } from '../../../film/draw/projector.ts';
import { seenAt, type Seen } from '../../../film/draw/measure.ts';
import type { Scene } from '../../../film/scene.ts';
import { player } from './player.ts';
import { studio, view } from './store.ts';

/** Draws the film in the window, with the same code that makes the files. */
class Screen {
  readonly canvas = document.createElement('canvas');
  /** Why nothing can be drawn at all. */
  broken: string | null = null;
  #projector: Projector | null = null;
  #film: Film | null = null;
  #room: [number, number] = [0, 0];
  #asked = 0;
  #stale = true;
  #last = -1;
  /** Drawn smaller while playing when the graphics card cannot keep up. */
  #quality = 1;
  #pace = { at: 0, late: 0, count: 0 };
  #listeners = new Set<() => void>();

  constructor() {
    this.canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
    this.canvas.addEventListener('webglcontextrestored', () => { this.#projector = null; const film = this.#film; this.#film = null; if (film) this.show(film); });
  }

  /** Called after each drawing. */
  onDraw = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };

  get projector(): Projector | null {
    if (this.#projector || this.broken) return this.#projector;
    try {
      this.#projector = new Projector(this.canvas);
      this.#projector.assets.onArrive = () => this.redraw();
    } catch (error) { this.broken = (error as Error).message; }
    return this.#projector;
  }
  get scene(): Scene | null { return this.#projector?.scene ?? null; }
  get film(): Film | null { return this.#film; }

  show(film: Film | null) {
    if (film === this.#film) return;
    this.#film = film;
    const { projector } = this;
    if (!projector || !film) return;
    projector.assets.base = studio.get().url;
    projector.load(film);
    this.redraw();
  }
  /** How many device pixels there are for the picture. */
  fit(width: number, height: number) { if (width !== this.#room[0] || height !== this.#room[1]) { this.#room = [width, height]; this.redraw(); } }
  redraw() { this.#stale = true; this.#ask(); }
  #ask() { this.#asked ||= requestAnimationFrame(this.#draw); }
  /** The playhead moved. */
  follow() { if (this.#stale || player.shown !== this.#last || (!player.playing && this.#pace.at)) this.#ask(); }

  #draw = () => {
    this.#asked = 0;
    const { projector } = this;
    const film = this.#film;
    const [width, height] = this.#room;
    if (!film || !projector?.scene || !width) return;
    const { playing } = player;
    const T = player.shown;
    if (playing) this.#watch(film);
    else if (this.#pace.at) { this.#pace = { at: 0, late: 0, count: 0 }; this.#stale = true; } // now with full care
    if (!this.#stale && T === this.#last) return;
    const full = Math.min(width / film.width, height / film.height, 2);
    const scale = Math.max(16 / Math.min(film.width, film.height), full * (playing ? this.#quality : 1));
    this.#stale = false;
    this.#last = T;
    const picture = projector.render({ T, scale, most: playing ? 6 : 24 });
    if (this.canvas.width !== picture.width || this.canvas.height !== picture.height) { this.canvas.width = picture.width; this.canvas.height = picture.height; }
    projector.present(picture);
    projector.gl.release(picture);
    for (const listener of this.#listeners) listener();
  };

  /** Notices when playing falls behind. */
  #watch(film: Film) {
    const now = performance.now();
    const wanted = Math.max(1000 / film.fps / player.speed, 16);
    const pace = this.#pace;
    if (pace.at) { pace.count++; if (now - pace.at > wanted * 1.7) pace.late++; }
    pace.at = now;
    if (pace.count < 24) return;
    if (pace.late > 6) this.#quality = Math.max(0.3, this.#quality * 0.75);
    else if (!pace.late && this.#quality < 1) this.#quality = Math.min(1, this.#quality * 1.1);
    pace.late = pace.count = 0;
  }

  /** Where every layer is at a moment. */
  seen(T = player.shown): Seen[] { return this.#projector?.scene ? seenAt(this.#projector, T) : []; }

  /** A small picture of a moment. Complete is false while a file is still on its way. */
  small(T: number, height: number): { picture: ImageData; complete: boolean } | null {
    const film = this.#film;
    if (!film || !this.#projector?.scene) return null;
    const drawn = this.#projector.render({ T, scale: height / film.height, samples: 1 });
    const complete = !this.#projector.pending;
    const picture = new ImageData(new Uint8ClampedArray(this.#projector.read(drawn).buffer as ArrayBuffer), drawn.width, drawn.height);
    this.#projector.gl.release(drawn);
    return { picture, complete };
  }

  /** What cannot be drawn, by layer and property. */
  get problems(): Map<string, string> { const p = this.#projector; return new Map([...(p?.scene?.problems ?? []), ...(p?.problems ?? []), ...(p?.assets.problems ?? [])]); }
}

export const screen = new Screen();
const show = () => screen.show(view.get().before?.film ?? studio.get().film);
studio.subscribe(show);
view.subscribe(show);
player.subscribe(() => screen.follow());
