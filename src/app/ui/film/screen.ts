import { isTrack, walk, type Film } from '../../../film/format.ts';
import { Projector, type PageThen } from '../../../film/draw/projector.ts';
import { seenAt, type Seen } from '../../../film/draw/measure.ts';
import type { Scene } from '../../../film/scene.ts';
import { standFor, whole } from '../../../film/tell.ts';
import type { Remark } from '../../../film/web/talk.ts';
import { crossingsOf } from '../../../film/transitions.ts';
import { onFootage, roughOf } from './footage.ts';
import { player, type Player } from './player.ts';
import { studio, view } from './store.ts';

/** How long the picture before stays while the first one of a clip is on its way, and how far ahead of a cut it is asked for. */
const [HOLD, AHEAD] = [1000, 1500];

/** Draws a film in the window, with the same code that makes the files, at the moment its player is at. */
export class Screen {
  readonly canvas = document.createElement('canvas');
  readonly #player: Player;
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
  /** Since when a picture is missing of which nothing is there yet, or 0. */
  #hole = 0;
  #wait = 0;
  #rest = 0;
  /** When clips and pictures begin, in film time. */
  #cuts: number[] = [];
  #turn = 0;
  #reveal: string | null = null;
  #listeners = new Set<() => void>();

  constructor(player: Player) {
    this.#player = player;
    player.subscribe(() => this.follow());
    onFootage(() => { if (!player.playing && this.#projector?.lacks) this.redraw(); });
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
      // People go back and forth, and then a page that is already at the beginning saves the wait.
      this.#projector.live.spare = true;
      this.#projector.rough = (media, t) => roughOf(studio.get().url, media, t);
    } catch (error) { this.broken = (error as Error).message; }
    return this.#projector;
  }
  get scene(): Scene | null { return this.#projector?.scene ?? null; }
  get film(): Film | null { return this.#film; }

  /** `other` tells that it has nothing to do with what is seen now. */
  show(film: Film | null, other = false) {
    if (film === this.#film) return;
    this.#film = film;
    if (!film) return;
    const { projector } = this;
    if (!projector) return;
    if (other || projector.assets.base !== studio.get().url) this.#hole = -Infinity;
    projector.assets.base = studio.get().url;
    const scene = projector.load(film);
    // A clip that fades in is seen before its place on the track begins.
    this.#cuts = [...new Set([...[...scene.places.values()].flatMap((p) => (['video', 'image', 'web'].includes(p.layer.type) && !p.layer.hidden ? [Math.max(0, scene.filmTime(p, 0))] : [])), ...crossingsOf(film).map(({ from }) => from)])].sort((a, b) => a - b);
    this.redraw();
  }
  /** How many device pixels there are for the picture. */
  fit(width: number, height: number) { if (width !== this.#room[0] || height !== this.#room[1]) { this.#room = [width, height]; this.redraw(); } }
  redraw() { this.#stale = true; this.#ask(); }
  /** Shows where an effect works, such as sky.grade: the rest is grey. */
  set reveal(effect: string | null) { if (effect !== this.#reveal) { this.#reveal = effect; this.redraw(); } }
  /** Another film as it looks now, such as this one without an effect, in colours that no opacity has changed. */
  read(film: Film, height: number, T = this.#player.shown): ImageData | null {
    const { projector } = this;
    if (!projector?.scene || !this.#film) return null;
    projector.load(film);
    [projector.clips, projector.patient, projector.hurry] = ['single', true, false];
    const drawn = projector.render({ T, scale: Math.max(height / film.height, 16 / Math.min(film.width, film.height)), samples: 1 });
    const bytes = projector.read(drawn, { alpha: true });
    const picture = new ImageData(new Uint8ClampedArray(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength), drawn.width, drawn.height);
    projector.gl.release(drawn);
    projector.load(this.#film);
    this.redraw();
    return picture;
  }
  #ask() { this.#asked ||= requestAnimationFrame(this.#draw); }
  /** The playhead moved. */
  follow() { if (this.#film && (this.#stale || this.#player.shown !== this.#last || (!this.#player.playing && this.#pace.at))) this.#ask(); }

  #draw = () => {
    this.#asked = 0;
    const { projector } = this;
    const film = this.#film;
    const [width, height] = this.#room;
    if (!film || !projector?.scene || !width) return;
    const player = this.#player;
    const { playing } = player;
    const T = player.shown;
    if (playing) this.#watch(film);
    else if (this.#pace.at) { this.#pace = { at: 0, late: 0, count: 0 }; this.#stale = true; } // now with full care
    if (!this.#stale && T === this.#last) return;
    const full = Math.min(width / film.width, height / film.height, 2);
    const scale = Math.max(16 / Math.min(film.width, film.height), full * (playing ? this.#quality : 1));
    this.#stale = false;
    this.#last = T;
    projector.clips = playing ? 'ahead' : 'single';
    projector.patient = !playing;
    projector.hurry = playing;
    const picture = projector.render({ T, scale, most: playing ? 6 : 24, ...(this.#reveal === null ? {} : { reveal: this.#reveal }) });
    clearTimeout(this.#rest);
    if (playing) this.#comingUp(projector, T); else this.#rest = window.setTimeout(() => { if (!player.playing && this.#last === player.shown) projector.prepare(player.shown); }, 250);
    // While the first picture of a clip is on its way, what was seen before stays, but not for long.
    if (projector.hole) {
      this.#hole ||= performance.now();
      const left = this.#hole + (playing ? HOLD / 4 : HOLD) - performance.now();
      if (left > 0) { projector.gl.release(picture); clearTimeout(this.#wait); this.#wait = window.setTimeout(() => this.redraw(), left); return; }
    } else this.#hole = 0;
    if (this.canvas.width !== picture.width || this.canvas.height !== picture.height) { this.canvas.width = picture.width; this.canvas.height = picture.height; }
    projector.present(picture);
    projector.gl.release(picture);
    for (const listener of this.#listeners) listener();
  };

  /** Fetches the first pictures of clips that begin soon, so that nobody waits for them at a cut. */
  #comingUp(projector: Projector, T: number) {
    if (this.#turn++ % 8) return;
    const player = this.#player;
    const [from, to] = player.bounds;
    const until = T + AHEAD * player.speed;
    for (const cut of this.#cuts) if (cut > T && cut <= Math.min(until, to - 1)) projector.prepare(cut);
    if (player.loop && until > to) projector.prepare(from);
  }

  /** Notices when playing falls behind. */
  #watch(film: Film) {
    const now = performance.now();
    const wanted = Math.max(1000 / film.fps / this.#player.speed, 16);
    const pace = this.#pace;
    if (pace.at) { pace.count++; if (now - pace.at > wanted * 1.7) pace.late++; }
    pace.at = now;
    if (pace.count < 24) return;
    if (pace.late > 6) this.#quality = Math.max(0.3, this.#quality * 0.75);
    else if (!pace.late && this.#quality < 1) this.#quality = Math.min(1, this.#quality * 1.1);
    pace.late = pace.count = 0;
  }

  /** Where every layer is at a moment. A track is only a place for clips: it is nothing to point at, and clips on it are not inside of something. */
  seen(T = this.#player.shown): Seen[] {
    if (!this.#projector?.scene) return [];
    const tracks = new Set([...walk(this.#film?.layers ?? [])].flatMap(({ layer }) => (isTrack(layer) ? [layer.id] : [])));
    const all = seenAt(this.#projector, T);
    return tracks.size ? all.filter((s) => !tracks.has(s.id)).map((s) => (s.path.some((id) => tracks.has(id)) ? { ...s, path: s.path.filter((id) => !tracks.has(id)) } : s)) : all;
  }

  /** Where the camera has to go so that a layer is in the middle at a moment and fills most of the picture. */
  standFor(id: string, T: number): { zoom: number; x: number; y: number } | null {
    const { projector } = this;
    const film = this.#film;
    if (!projector?.scene || !film) return null;
    // Without a camera, everything is where the camera would have to go.
    projector.load({ ...film, layers: film.layers.filter((l) => l.type !== 'camera') });
    const box = whole(seenAt(projector, T)).find((s) => s.id === id)?.box;
    projector.load(film);
    this.redraw();
    return box && box.right > box.left && box.bottom > box.top ? standFor(box, film) : null;
  }

  /** What is in a page at a moment, where it lies in the frame. */
  async parts(page: string, T = this.#player.shown): Promise<PageThen['items']> { return (await this.#projector?.pageAt(T, page).catch(() => null))?.items ?? []; }

  /** What cannot be drawn, by layer and property. */
  get problems(): Map<string, string> { const p = this.#projector; return new Map([...(p?.scene?.problems ?? []), ...(p?.problems ?? []), ...(p?.live.problems ?? []), ...(p?.assets.problems ?? [])]); }
  /** What went wrong in live pages that can be shown all the same, by layer. */
  get remarks(): Map<string, Remark[]> { return this.#projector?.live.remarks ?? new Map(); }
}

/** The film in the middle of the window. */
export const screen = new Screen(player);
const show = () => { screen.reveal = view.get().reveal; screen.show(view.get().before?.film ?? studio.get().film); };
studio.subscribe(show);
view.subscribe(show);
