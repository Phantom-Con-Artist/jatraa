import type { Track } from './draw/measure.ts';

/** One property on its way from one resting place to the next. */
export interface Travel {
  what: string;
  from: number; to: number;
  start: number; end: number;
  /** The highest speed per second, and when. */
  peak: number; peakAt: number;
  /** Share of the way it goes too far, and how often it turns round. */
  overshoot: number; turns: number;
  /** Share of the time by which half the way is done: below 0.5 it rushes in, above 0.5 it gathers speed. */
  half: number;
  /** It was still moving when the stretch ended. */
  open: boolean;
}

/** The least change that counts as moving, per property. */
const LEAST: Record<string, number> = { x: 0.35, y: 0.35, scale: 0.0008, rotation: 0.04, opacity: 0.004, width: 0.5, height: 0.5 };

/** Splits a curve into its movements. */
function travels(what: string, at: number[], v: number[]): Travel[] {
  const least = LEAST[what] ?? 0.35;
  const list: Travel[] = [];
  let begin = -1;
  let calm = 0;
  const close = (last: number, open: boolean, rest = v[last]!) => {
    const [from, to] = [v[begin]!, rest];
    const part = v.slice(begin, last + 1);
    const way = to - from;
    let [peak, peakAt, turns, sign] = [0, at[begin]!, 0, 0];
    for (let i = begin + 1; i <= last; i++) {
      const d = v[i]! - v[i - 1]!;
      const speed = (Math.abs(d) / Math.max(1e-6, at[i]! - at[i - 1]!)) * 1000;
      if (speed > peak) [peak, peakAt] = [speed, (at[i]! + at[i - 1]!) / 2];
      const s = Math.abs(d) > least ? Math.sign(d) : 0;
      if (s && sign && s !== sign) turns++;
      if (s) sign = s;
    }
    const beyond = way > 0 ? Math.max(...part) - to : way < 0 ? to - Math.min(...part) : 0;
    const passed = part.findIndex((x) => (way >= 0 ? x - from >= way / 2 : from - x >= -way / 2));
    if (Math.max(...part) - Math.min(...part) > least * 2) list.push({ what, from, to, start: at[begin]!, end: at[last]!, peak, peakAt, overshoot: Math.abs(way) > least * 4 ? Math.max(0, beyond) / Math.abs(way) : 0, turns, half: Math.abs(way) > least * 4 ? passed / Math.max(1, part.length - 1) : 0.5, open });
    begin = -1;
  };
  for (let i = 1; i < v.length; i++) {
    const moves = Math.abs(v[i]! - v[i - 1]!) > least;
    if (moves && begin < 0) begin = i - 1;
    calm = moves ? 0 : calm + 1;
    if (begin >= 0 && calm >= 3) { close(i - 3, false, v[Math.min(v.length - 1, i + 6)]); }
  }
  if (begin >= 0) close(v.length - 1 - calm, calm === 0);
  return list;
}

const UNIT: Record<string, string> = { x: 'px', y: 'px', width: 'px', height: 'px', rotation: '°', scale: '×', opacity: '' };
const n = (value: number, what: string) => Number(value.toFixed(what === 'scale' || what === 'opacity' ? 3 : 1));

/** The movements of a layer in words, with the numbers that matter. Times are film times. */
export function describeTrack(track: Track, fps: number): string[] {
  const frame = (T: number) => `f${Math.round((T * fps) / 1000)}`;
  // Width and height follow from scale, and are told only when they change by themselves.
  const scaled = travels('scale', track.at, track.scale).length > 0 || travels('rotation', track.at, track.rotation).length > 0;
  const all = (['x', 'y', 'scale', 'rotation', 'opacity', ...(scaled ? [] : ['width', 'height'] as const)] as const).flatMap((what) => travels(what, track.at, track[what]));
  if (!all.length) return ['does not move'];
  return all.sort((a, b) => a.start - b.start).map((m) => {
    const unit = UNIT[m.what]!;
    const pace = m.turns > 2 ? '' : m.half < 0.34 ? ', fast in and slow to rest' : m.half > 0.66 ? ', gathers speed' : '';
    return `${m.what} ${n(m.from, m.what)} → ${n(m.to, m.what)}${unit}  ${Math.round(m.start)}–${Math.round(m.end)} ms (${frame(m.start)}–${frame(m.end)}, ${Math.round(m.end - m.start)} ms)${pace}; fastest ${n(m.peak, m.what)}${unit}/s at ${Math.round(m.peakAt)}${m.overshoot > 0.004 ? `; goes ${(m.overshoot * 100).toFixed(1)}% too far` : ''}${m.turns ? `; turns round ${m.turns}×` : ''}${m.open ? '; still moving at the end' : ''}`;
  });
}

/** The highest speed of a layer on screen, in pixels a second, and when. */
export function fastest(track: Track): { speed: number; at: number } {
  let best = { speed: 0, at: track.at[0] ?? 0 };
  for (let i = 1; i < track.at.length; i++) { const speed = (Math.hypot(track.x[i]! - track.x[i - 1]!, track.y[i]! - track.y[i - 1]!) / Math.max(1e-6, track.at[i]! - track.at[i - 1]!)) * 1000; if (speed > best.speed) best = { speed, at: track.at[i]! }; }
  return best;
}
