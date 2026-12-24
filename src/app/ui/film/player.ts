import { useSyncExternalStore } from 'react';
import { Speaker } from './speaker.ts';
import { studio } from './store.ts';

/** Only one is heard at a time. */
let heard: Player | null = null;

/** A playhead, in milliseconds. It lives outside React, so moving it only redraws what follows it. */
export class Player {
  T = 0;
  playing = false;
  speed = 1;
  loop: boolean;
  muted = false;
  /** In and out point, when only a part is to be played. */
  range: [number, number] | null = null;
  /** What it plays. */
  readonly #tape: () => { length: number; fps: number } | null;
  #listeners = new Set<() => void>();
  /** The time at which playing began, and the clock time that belongs to it. */
  #start = { T: 0, at: 0 };
  #speaker: Speaker | null = null;
  #coming: Speaker | null = null;
  #rest = 0;

  constructor(tape: () => { length: number; fps: number } | null, loop = true) { this.#tape = tape; this.loop = loop; }

  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };
  #changed() { for (const listener of this.#listeners) listener(); }

  get length(): number { return this.#tape()?.length ?? 0; }
  /** How long one frame lasts. */
  get frame(): number { return 1000 / (this.#tape()?.fps ?? 30); }
  get bounds(): [number, number] { return this.range ?? [0, this.length]; }
  /** The start of the frame under the playhead: what a file shows at this moment. */
  get shown(): number { return Math.max(0, Math.min(Math.floor(this.T / this.frame + 1e-6), Math.ceil(this.length / this.frame - 1e-6) - 1)) * this.frame; }
  get frameNumber(): number { return Math.round(this.shown / this.frame); }

  seek(T: number) {
    this.T = Math.max(0, Math.min(this.length, T));
    if (this.playing) { this.#begin(); return; }
    this.#changed();
    // What is heard here is fetched once the playhead rests, so that playing begins with it.
    clearTimeout(this.#rest);
    if (this.#speaker) this.#rest = window.setTimeout(() => void this.#speaker?.ready(this.T), 120);
  }
  /** Goes to the first frame that shows what has happened by this time. */
  reach(T: number) { this.seek(Math.ceil(T / this.frame - 0.05) * this.frame); }
  /** Moves by whole frames, landing on the frame grid. */
  step(frames: number) {
    this.pause();
    const last = Math.ceil(this.length / this.frame - 1e-6) - 1;
    this.seek(Math.max(0, Math.min(last, this.frameNumber + frames)) * this.frame);
  }

  play() {
    if (this.playing || !this.length) return;
    const [from, to] = this.bounds;
    if (this.T < from || this.T >= to - this.frame * 1.01) this.T = from;
    if (heard !== this) heard?.pause();
    heard = this;
    this.playing = true;
    this.#begin();
    requestAnimationFrame(this.#tick);
  }
  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.#speaker?.stop();
    this.T = this.shown;
    this.#changed();
  }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  set(change: Partial<Pick<Player, 'speed' | 'loop' | 'muted' | 'range'>>) {
    Object.assign(this, change);
    if (this.#speaker) this.#speaker.muted = this.muted;
    if (this.playing) this.#begin(); else this.#changed();
  }
  /** Plays a part once, for example to show a move. */
  playRange(from: number, to: number) { this.pause(); this.range = [Math.max(0, from), Math.min(this.length, Math.max(to, from + 200))]; this.T = this.range[0]; this.play(); }

  /** Starts sound and clock together from where the playhead is. The picture waits until the sound comes out of the speakers. */
  #begin() {
    const wait = this.#speaker?.start(this.T, this.bounds, this.loop, this.speed) ?? 0;
    this.#start = { T: this.T, at: performance.now() + wait };
    this.#changed();
  }

  #tick = () => {
    if (!this.playing) return;
    const [from, to] = this.bounds;
    let T = this.#start.T + Math.max(0, performance.now() - this.#start.at) * this.speed;
    if (T >= to) {
      if (!this.loop) { this.playing = false; this.#speaker?.stop(); this.T = to; this.T = this.shown; this.#changed(); return; }
      T = from + ((T - from) % (to - from));
    }
    this.T = T;
    this.#changed();
    requestAnimationFrame(this.#tick);
  };

  /** Takes up another sound, or none. The one before is heard until the new one is there. */
  async hear(speaker: Speaker | null) {
    this.#coming = speaker;
    if (speaker) { speaker.muted = this.muted; await speaker.ready(this.T); if (this.#coming !== speaker) return; }
    this.#speaker?.stop();
    this.#speaker = speaker;
    if (this.playing) this.#begin();
  }
  /** What it plays has got shorter or longer: stay inside it. */
  fit() {
    if (this.range && this.range[1] > this.length) this.range = this.range[0] < this.length - 100 ? [this.range[0], this.length] : null;
    if (this.T > this.length) this.seek(this.length); else this.#changed();
  }
  reset(T = 0) { this.pause(); this.T = T; this.range = null; this.#changed(); }
}

/** The film's own. */
export const player = new Player(() => studio.get().film);

let folder: string | null = null;
let length = 0;
let sounding = '';
studio.subscribe(() => {
  const { folder: own, base, sound, url } = studio.get();
  if (own !== folder) { folder = own; player.reset(); }
  // While something is dragged the film may be shorter for a moment. Only what stays counts.
  if (base && base.length !== length) { ({ length } = base); player.fit(); }
  // The film's sound, whenever it has been mixed again. A film that is playing goes on.
  const key = sound ? `${url}sound/${sound.key}/` : '';
  if (key !== sounding) { sounding = key; void player.hear(key ? new Speaker((n) => `${key}${n}`) : null); }
});

/** Follows any player. */
export const useOf = <T,>(of: Player, read: (p: Player) => T): T => useSyncExternalStore(of.subscribe, () => read(of));
/** Re-renders with every move of the playhead, so keep what uses it small. */
export const usePlayhead = () => useSyncExternalStore(player.subscribe, () => player.T);
export const useFrame = () => useSyncExternalStore(player.subscribe, () => player.shown);
export const usePlaying = () => useSyncExternalStore(player.subscribe, () => player.playing);
/** Only the resting place of the playhead: components with many values follow this one, and rest while the film plays. */
let rest = 0;
export const useRest = () => useSyncExternalStore(player.subscribe, () => { if (!player.playing) rest = player.shown; return rest; });
export const usePlayer = <T,>(read: (p: Player) => T): T => useOf(player, read);
