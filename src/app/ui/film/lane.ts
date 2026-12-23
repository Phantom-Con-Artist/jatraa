import { useMemo } from 'react';
import { player } from './player.ts';
import { studio, view } from './store.ts';

/** How time lies along the timeline: `from` is the time at its left edge, `px` the pixels for a millisecond. The lanes' width is `view.lane`. */
export interface Span { from: number; px: number }
const EDGE = 10;

const whole = (length: number, width: number): Span => { const px = Math.max(1e-6, (width - EDGE * 2) / length); return { from: -EDGE / px, px }; };
export const spanNow = (): Span => view.get().span ?? whole(studio.get().film?.length ?? 1000, view.get().lane);
export function useSpan(): Span {
  const span = view.use((s) => s.span);
  const width = view.use((s) => s.lane);
  const length = studio.use((s) => s.film!.length);
  return useMemo(() => span ?? whole(length, width), [span, length, width]);
}

function show(from: number, px: number) {
  const length = studio.get().film?.length ?? 1000;
  const least = whole(length, view.get().lane);
  if (px <= least.px * 1.0001) { view.set({ span: null }); return; }
  view.set({ span: { px, from: Math.max(-EDGE / px, Math.min(length + EDGE / px - view.get().lane / px, from)) } });
}
/** At most one frame fills this many pixels. */
const CLOSEST = 160;
/** Shows more or less time. What is under `at`, in pixels from the left, stays there; left out, that is the playhead. */
export function zoomBy(factor: number, at?: number) {
  const { from, px } = spanNow();
  const head = (player.T - from) * px;
  const fixed = at ?? (head >= 0 && head <= view.get().lane ? head : view.get().lane / 2);
  const next = Math.min(CLOSEST / player.frame, px * factor);
  show(from + fixed / px - fixed / next, next);
}
export const panBy = (pixels: number) => { const { from, px } = spanNow(); if (view.get().span) show(from + pixels / px, px); };
export const zoomAll = () => view.set({ span: null });
/** The zoom as a share between everything and single frames, for the slider. */
export const zoomShare = ({ px }: Span): number => { const least = whole(studio.get().film?.length ?? 1000, view.get().lane).px; return Math.max(0, Math.min(1, Math.log(px / least) / Math.log(CLOSEST / player.frame / least))); };
export function zoomTo(share: number) { const least = whole(studio.get().film?.length ?? 1000, view.get().lane).px; zoomBy((least * (CLOSEST / player.frame / least) ** share) / spanNow().px); }

/** Turns the page when the playhead runs out of what is shown. */
export function keepInView(T: number, smooth = false) {
  if (!view.get().span) return;
  const { from, px } = spanNow();
  const x = (T - from) * px;
  if (x < 0 || x > view.get().lane - 4) show(T - (smooth ? 0.5 : 0.08) * (view.get().lane / px), px);
}
player.subscribe(() => { if (player.playing) keepInView(player.T); });
