import { useSyncExternalStore } from 'react';
import { ask, studio, view } from './store.ts';

/** The film's playhead, in milliseconds. It lives outside React, so moving it only redraws what follows it. */
class Player {
  T = 0;
  playing = false;
  speed = 1;
  loop = true;
  muted = false;
  /** In and out point, when only a part is to be played. */
  range: [number, number] | null = null;
  #listeners = new Set<() => void>();
  /** The film time at which playing began, and the clock time that belongs to it. */
  #start = { T: 0, at: 0 };
  #context: AudioContext | null = null;
  #volume: GainNode | null = null;
  #sound: AudioBuffer | null = null;
  #soundKey = '';
  #source: AudioBufferSourceNode | null = null;

  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };
  #changed() { for (const listener of this.#listeners) listener(); }

  get length(): number { return studio.get().film?.length ?? 0; }
  /** How long one frame lasts. */
  get frame(): number { return 1000 / (studio.get().film?.fps ?? 30); }
  get bounds(): [number, number] { return this.range ?? [0, this.length]; }
  /** The start of the frame under the playhead: what a file shows at this moment. */
  get shown(): number { return Math.max(0, Math.min(Math.floor(this.T / this.frame + 1e-6), Math.ceil(this.length / this.frame - 1e-6) - 1)) * this.frame; }
  get frameNumber(): number { return Math.round(this.shown / this.frame); }

  seek(T: number) {
    this.T = Math.max(0, Math.min(this.length, T));
    if (this.playing) this.#begin(); else this.#changed();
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
    this.playing = true;
    this.#begin();
    requestAnimationFrame(this.#tick);
  }
  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.#silence();
    this.T = this.shown;
    this.#changed();
  }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  set(change: Partial<Pick<Player, 'speed' | 'loop' | 'muted' | 'range'>>) {
    Object.assign(this, change);
    if (this.#volume) this.#volume.gain.value = this.muted ? 0 : 1;
    if (this.playing) this.#begin(); else this.#changed();
  }
  /** Plays a part once, for example to show a move. */
  playRange(from: number, to: number) { this.pause(); this.range = [Math.max(0, from), Math.min(this.length, Math.max(to, from + 200))]; this.T = this.range[0]; this.play(); }

  /** Starts sound and clock together from where the playhead is. */
  #begin() {
    this.#silence();
    let wait = 0;
    if (this.#sound && this.#context) {
      const [from, to] = this.bounds;
      const source = this.#context.createBufferSource();
      source.buffer = this.#sound;
      source.playbackRate.value = this.speed;
      if (this.loop) { source.loop = true; source.loopStart = from / 1000; source.loopEnd = Math.min(to / 1000, this.#sound.duration); }
      source.connect(this.#volume!);
      void this.#context.resume();
      source.start(this.#context.currentTime + 0.02, this.T / 1000, this.loop ? undefined : (to - this.T) / 1000);
      this.#source = source;
      // The picture waits until the sound comes out of the speakers.
      wait = 20 + (this.#context.outputLatency || this.#context.baseLatency || 0) * 1000;
    }
    this.#start = { T: this.T, at: performance.now() + wait };
    this.#changed();
  }
  #silence() { this.#source?.stop(); this.#source?.disconnect(); this.#source = null; }

  #tick = () => {
    if (!this.playing) return;
    const [from, to] = this.bounds;
    let T = this.#start.T + Math.max(0, performance.now() - this.#start.at) * this.speed;
    if (T >= to) {
      if (!this.loop) { this.playing = false; this.#silence(); this.T = to; this.T = this.shown; this.#changed(); return; }
      T = from + ((T - from) % (to - from));
    }
    this.T = T;
    this.#changed();
    requestAnimationFrame(this.#tick);
  };

  /** Gets the film's sound whenever it has been mixed again. A film that is playing goes on. */
  async listen() {
    const { sound, url } = studio.get();
    const key = sound ? `${url}${sound.key}` : '';
    if (key === this.#soundKey) return;
    this.#soundKey = key;
    let next: AudioBuffer | null = null;
    if (sound) {
      this.#context ??= new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
      if (!this.#volume) { this.#volume = this.#context.createGain(); this.#volume.connect(this.#context.destination); }
      const answer = await fetch(`${url}sound.wav?${sound.key}`).catch(() => null);
      if (answer?.ok) next = await this.#context.decodeAudioData(await answer.arrayBuffer()).catch(() => null);
      if (this.#soundKey !== key) return; // mixed again meanwhile
    }
    this.#sound = next;
    if (this.playing) this.#begin();
  }
  /** The film changed: stay inside it. */
  fit() {
    if (this.range && this.range[1] > this.length) this.range = this.range[0] < this.length - 100 ? [this.range[0], this.length] : null;
    if (this.T > this.length) this.seek(this.length); else this.#changed();
  }
  reset() { this.pause(); this.T = 0; this.range = null; this.#changed(); }
}

export const player = new Player();

let folder: string | null = null;
let length = 0;
studio.subscribe(() => {
  const now = studio.get();
  if (now.folder !== folder) { folder = now.folder; player.reset(); }
  if (now.film && now.film.length !== length) { ({ length } = now.film); player.fit(); }
  void player.listen();
});

/** Agents can ask where the person is. */
let timer = 0;
let told = '';
const tell = () => {
  if (player.playing) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    if (!studio.get().folder) return;
    const focus = { T: Number(player.shown.toFixed(3)), layers: view.get().selected };
    const words = `${studio.get().folder}${JSON.stringify(focus)}`;
    if (words === told) return;
    told = words;
    void ask('focus', focus).catch(() => {});
  }, 200);
};
player.subscribe(tell);
view.subscribe(tell);

/** Re-renders with every move of the playhead, so keep what uses it small. */
export const usePlayhead = () => useSyncExternalStore(player.subscribe, () => player.T);
export const useFrame = () => useSyncExternalStore(player.subscribe, () => player.shown);
export const usePlaying = () => useSyncExternalStore(player.subscribe, () => player.playing);
/** Only the resting place of the playhead: components with many values follow this one, and rest while the film plays. */
let rest = 0;
export const useRest = () => useSyncExternalStore(player.subscribe, () => { if (!player.playing) rest = player.shown; return rest; });
export const usePlayer = <T,>(read: (p: Player) => T): T => useSyncExternalStore(player.subscribe, () => read(player));
