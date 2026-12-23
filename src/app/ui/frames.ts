import type { Film } from './client.ts';

/** Decoded frames are large, so only those near the playhead are kept. */
const KEEP = 40;
/** Images by film and time; while one is being decoded, whom to tell when it is ready. */
const images = new Map<string, ImageBitmap | Set<() => void>>();

/** The latest filmed time at or before this one, or the first there is. */
export function nearest(film: Film, us: number): number | null {
  const { have } = film;
  let low = 0;
  let high = have.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (have[mid]! <= us) low = mid + 1;
    else high = mid;
  }
  return have[low - 1] ?? have[0] ?? null;
}

/** The decoded frame if it is ready. Otherwise starts decoding and calls back. */
export function decoded(film: Film, us: number, ready?: () => void): ImageBitmap | null {
  const key = `${film.key} ${us}`;
  const known = images.get(key);
  if (known instanceof Set) {
    if (ready) known.add(ready);
    return null;
  }
  if (known) {
    images.delete(key);
    images.set(key, known); // most recently used last
    return known;
  }
  const blob = film.frames.get(us);
  if (!blob) return null;
  const listeners = new Set(ready && [ready]);
  images.set(key, listeners);
  createImageBitmap(blob).then((image) => {
    images.set(key, image);
    for (const [old, value] of images) {
      if (images.size <= KEEP) break;
      if (value instanceof ImageBitmap) { images.delete(old); value.close(); }
    }
    for (const listener of listeners) listener();
  }, () => images.delete(key));
  return null;
}

/** Gets the next frames ready before playback needs them. */
export function prepare(film: Film, us: number, count = 8): void {
  const from = film.have.indexOf(us);
  for (let i = 1; i <= Math.min(count, film.have.length - 1); i++) decoded(film, film.have[(from + i) % film.have.length]!);
}
