import { useSyncExternalStore } from 'react';
import { call, remote, ui } from './client.ts';

/** The playhead. It lives outside React, so moving it only redraws what follows it. */
class Player {
  atUs = 0;
  playing = false;
  speed = 1;
  loop = false;
  #listeners = new Set<() => void>();
  #last = 0;

  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };

  #changed() {
    for (const listener of this.#listeners) listener();
  }

  get range() { return remote.get().state?.range ?? { fromUs: 0, toUs: 3_000_000 }; }

  seek(us: number) {
    this.atUs = Math.round(Math.max(this.range.fromUs, Math.min(this.range.toUs, us)));
    this.#changed();
  }

  /** Moves by whole frames, landing on the frame grid. */
  step(frames: number) {
    this.pause();
    const frameUs = 1e6 / (remote.get().state?.page?.fps ?? 60);
    const here = this.atUs / frameUs;
    const from = frames > 0 ? Math.floor(here + 1e-3) : Math.ceil(here - 1e-3);
    this.seek((from + frames) * frameUs);
  }

  play() {
    if (this.playing) return;
    if (this.atUs >= this.range.toUs) this.atUs = this.range.fromUs;
    this.playing = true;
    this.#last = performance.now();
    requestAnimationFrame(this.#tick);
    this.#changed();
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.#changed();
  }

  toggle() { if (this.playing) this.pause(); else this.play(); }

  set(change: { speed?: number; loop?: boolean }) { Object.assign(this, change); this.#changed(); }

  #tick = (now: number) => {
    if (!this.playing) return;
    const { fromUs, toUs } = this.range;
    let next = this.atUs + (now - this.#last) * 1000 * this.speed;
    this.#last = now;
    if (next >= toUs) {
      if (this.loop) next = fromUs + ((next - fromUs) % (toUs - fromUs));
      else { this.playing = false; next = toUs; }
    }
    this.atUs = Math.round(next);
    this.#changed();
    requestAnimationFrame(this.#tick);
  };
}

export const player = new Player();

// The playhead stays inside the range when that changes.
remote.subscribe(() => {
  const { fromUs, toUs } = player.range;
  if (player.atUs < fromUs || player.atUs > toUs) player.seek(player.atUs);
});

/** Agents can ask what the person is looking at. */
let timer = 0;
let told = '';
const tell = () => {
  clearTimeout(timer);
  if (player.playing) return;
  timer = window.setTimeout(() => {
    const { selected, view } = ui.get();
    const focus = { atUs: player.atUs, view, ...(selected && { selector: selected.selector }) };
    if (!remote.get().state?.page || JSON.stringify(focus) === told) return;
    told = JSON.stringify(focus);
    void call('focus', focus).catch(() => {});
  }, 200);
};
player.subscribe(tell);
ui.subscribe(tell);

/** Re-renders with every move of the playhead, so keep what uses it small. */
export const usePlayhead = () => useSyncExternalStore(player.subscribe, () => player.atUs);
export const usePlaying = () => useSyncExternalStore(player.subscribe, () => player.playing);
export const useSpeed = () => useSyncExternalStore(player.subscribe, () => player.speed);
export const useLoop = () => useSyncExternalStore(player.subscribe, () => player.loop);
