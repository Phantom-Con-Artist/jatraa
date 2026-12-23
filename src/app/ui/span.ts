import { ui } from './client.ts';
import { player } from './player.ts';

/** The shortest stretch the timeline zooms to, in microseconds. */
const SHORTEST = 20;

/** Shows this part of the range in the timeline, or all of it when it fits. */
export function showSpan(fromUs: number, length: number) {
  const range = player.range;
  if (length >= range.toUs - range.fromUs) { ui.set({ span: null }); return; }
  const from = Math.round(Math.max(range.fromUs, Math.min(range.toUs - length, fromUs)));
  ui.set({ span: { fromUs: from, toUs: from + Math.round(length) } });
}

/** Zooms around a moment: the one given, the playhead when it is in view, or else the middle. */
export function zoomBy(factor: number, aroundUs?: number) {
  const span = ui.get().span ?? player.range;
  const now = span.toUs - span.fromUs;
  const inView = player.atUs >= span.fromUs && player.atUs <= span.toUs;
  const around = aroundUs ?? (inView ? player.atUs : span.fromUs + now / 2);
  const length = Math.max(SHORTEST, now * factor);
  showSpan(around - ((around - span.fromUs) / now) * length, length);
}
