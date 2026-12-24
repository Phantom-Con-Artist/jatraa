import { easeAt, type Ease } from './ease.ts';
import { isTrack, walk, type Film, type Layer, type Passage } from './format.ts';
import { filmTime, innerOf, spareOf, type Inner } from './pace.ts';

/**
 * Where one clip of a track becomes the next. The clips themselves stay as they are: a transition is a
 * property of the one that comes, and for its length both are seen, each going on for a little longer
 * than its place on the track. Pictures, sound, checks and the timeline all ask here.
 */
export interface Joint {
  /** The clip that goes and the one that comes. One of them is missing where a clip comes out of nothing, or goes into it. */
  a: Layer | null; b: Layer | null;
  /** The cut, and from when to when it takes, in the time the track counts by. */
  cut: number; from: number; to: number;
  /** As it is written on the clip. */
  how: Record<string, unknown>;
}
export const DEFAULT_LENGTH = 500;

const startOf = (clip: Layer): number => clip.at ?? 0;
const endOf = (clip: Layer): number => startOf(clip) + (clip.length ?? 0);
const about = (value: unknown): Record<string, unknown> | null => (typeof value === 'object' && value !== null ? value as Record<string, unknown> : null);

/** All of them on a track, in order. A clip that is too short for how it comes and how it goes shares its time between the two. */
export function jointsOf(track: Layer, fps: number): Joint[] {
  const clips = track.layers ?? [];
  if (!clips.some((l) => l.transition || l.ending)) return [];
  const row = [...clips].sort((p, q) => startOf(p) - startOf(q));
  const frame = (t: number) => Math.round((t * fps) / 1000);
  const time = (n: number) => Number(((n * 1000) / fps).toFixed(3));
  interface Wish { a: Layer | null; b: Layer | null; cut: number; /** Frames before the cut and after it. */ left: number; right: number; how: Record<string, unknown> }
  const wishes: Wish[] = [];
  const [into, out] = [new Map<Layer, Wish>(), new Map<Layer, Wish>()];
  const wish = (a: Layer | null, b: Layer | null, how: Record<string, unknown>) => {
    const long = Math.max(1, frame(Number(how.length ?? DEFAULT_LENGTH)));
    const left = !a ? 0 : !b || how.align === 'before' ? long : how.align === 'after' ? 0 : Math.floor(long / 2);
    const own = { a, b, cut: frame(b ? startOf(b) : endOf(a!)), left, right: long - left, how };
    wishes.push(own);
    if (a) out.set(a, own);
    if (b) into.set(b, own);
  };
  for (const [i, clip] of row.entries()) {
    const [last, next] = [row[i - 1], row[i + 1]];
    const [comes, goes] = [about(clip.transition), about(clip.ending)];
    if (comes) wish(last && frame(endOf(last)) === frame(startOf(clip)) ? last : null, clip, comes);
    if (goes && !(next && next.transition && frame(startOf(next)) === frame(endOf(clip)))) wish(clip, null, goes);
  }
  for (const clip of row) {
    const [first, second] = [into.get(clip), out.get(clip)];
    const [need, long] = [(first?.right ?? 0) + (second?.left ?? 0), frame(endOf(clip)) - frame(startOf(clip))];
    if (need <= long) continue;
    const share = first ? Math.round((long * first.right) / need) : 0;
    if (first) first.right = share;
    if (second) second.left = long - share;
  }
  return wishes.filter((w) => w.left + w.right > 0).map(({ a, b, cut, left, right, how }) => ({ a, b, cut: time(cut), from: time(cut - left), to: time(cut + right), how }));
}
/** The one that is on its way at a moment. */
export const jointAt = (joints: readonly Joint[], t: number): Joint | null => joints.find((j) => t >= j.from - 0.01 && t < j.to - 0.01) ?? null;

/** Every one in the film, with the part of the film in which it is seen or heard. */
export function crossingsOf(film: Film): Array<{ joint: Joint; track: Layer; from: number; to: number }> {
  const inners = new Map<string, Inner>();
  return [...walk(film.layers)].flatMap(({ layer, parent }) => {
    const inner = innerOf(parent ? inners.get(parent.id)! : filmTime(film.length), layer);
    inners.set(layer.id, inner);
    if (!isTrack(layer) || layer.hidden) return [];
    return jointsOf(layer, film.fps).flatMap((joint) => { const [a, b] = inner.span(joint.from, joint.to); const [from, to] = [Math.max(inner.open[0], a), Math.min(inner.open[1], b)]; return to > from ? [{ joint, track: layer, from, to }] : []; });
  });
}
/** What people call it. */
export const nameOf = ({ a, b, how }: Joint, heard = false): string => (!heard ? String(how.type ?? 'dissolve') : a && b ? 'crossfade' : 'fade');

/** What moves needs a push and a stop; what only changes goes on evenly. */
const EASES: Partial<Record<Passage, Ease>> = { push: 'travel', slide: 'travel', reveal: 'travel', zoom: 'power2.inOut', whip: 'power3.inOut', wipe: 'power1.inOut', iris: 'power1.inOut', clock: 'power1.inOut' };
export const easeOf = (how: Record<string, unknown>): Ease => (how.ease as Ease | undefined) ?? EASES[how.type as Passage] ?? 'linear';
/** How far one has become the other at a moment: 0 not at all, 1 altogether. The middle of a frame counts, so that the first one already shows a little of it and the last one still does. */
export function shareAt({ from, to, how }: Joint, t: number, fps: number): number {
  const p = Math.max(0, Math.min(1, (t - from + 500 / fps) / (to - from)));
  return easeAt(easeOf(how), p, (to - from) / 1000);
}

/** For how long each side of a transition has nothing more to play, so that a picture stands still there. */
export function heldIn(film: Film, { a, b, cut, from, to }: Joint): { a: number; b: number } {
  const short = (need: number, there: number) => (need - there > 500 / film.fps ? need - there : 0);
  return { a: a && b ? short(to - cut, spareOf(film, a).after) : 0, b: a && b ? short(cut - from, spareOf(film, b).before) : 0 };
}
