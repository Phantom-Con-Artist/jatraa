import type { Finding } from './draw/check.ts';
import { HAIR, isTrack, skipOf, type Film, type Layer } from './format.ts';
import { endOf, gapsOf, inOrder, outOfStep, startOf, type Track } from './tracks.ts';

const some = (list: string[], most = 6) => `${list.slice(0, most).join(', ')}${list.length > most ? ` and ${list.length - most} more` : ''}`;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const secs = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
/** What puts a picture into its frame. Two cuts of one shot jump when all of it is the same. */
const FRAMING = ['x', 'y', 'z', 'scale', 'scaleX', 'scaleY', 'rotation', 'rotationX', 'rotationY', 'anchorX', 'anchorY', 'width', 'height', 'fit', 'pin', 'along'];

/** Tracks with the time their own zero has in the film, and the stretch of the film in which they are seen. */
function* tracksOf(film: Film): Generator<{ tracks: Track[]; zero: number; open: [number, number] }> {
  const queue = [{ layers: film.layers, zero: 0, open: [0, film.length] as [number, number] }];
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { layers, zero, open } = next;
    const tracks = layers.filter(isTrack);
    if (tracks.length) yield { tracks, zero, open };
    for (const l of layers.flatMap((one) => (isTrack(one) ? one.layers : [one]))) if (l.type === 'group' && l.layers && !l.hidden && l.clock === undefined) {
      const start = zero + startOf(l);
      queue.push({ layers: l.layers, zero: start - skipOf(l), open: [Math.max(open[0], start), Math.min(open[1], l.length === undefined ? Infinity : start + l.length)] });
    }
  }
}

/**
 * What an editor would stumble over: holes of a few frames, pieces nobody can see, cuts that jump within a shot,
 * sound that has slipped, and clips that go on after their file has ended. `flat` are the stretches of one flat colour.
 */
export function checkClips(film: Film, { from = 0, to = film.length, flat = [] }: { from?: number; to?: number; flat?: Array<[number, number]> } = {}): Finding[] {
  const found: Finding[] = [];
  const frame = 1000 / film.fps;
  const frames = (ms: number) => count(Math.round(ms / frame), 'frame');
  const inside = (T: number, until = T) => until >= from - HAIR && T < to - HAIR;
  const [short, jumps]: [Array<{ id: string; T: number; length: number }>, Array<{ ids: [string, string]; T: number }>] = [[], []];

  for (const { tracks, zero, open } of tracksOf(film)) {
    const pictures = tracks.filter((t) => t.track === 'picture' && !t.hidden);
    const seen = (a: number, b: number) => zero + a >= open[0] - HAIR && zero + b <= open[1] + HAIR && inside(zero + a, zero + b);
    for (const [i, track] of pictures.entries()) {
      const clips = inOrder(track.layers).filter((l) => !l.hidden);
      const above = pictures.slice(i + 1).flatMap((t) => t.layers).filter((l) => !l.hidden);
      const covered = ([a, b]: [number, number], by = above) => by.some((l) => startOf(l) <= a + HAIR && endOf(l) >= b - HAIR);
      for (const [a, b] of gapsOf(track, film)) {
        // Higher tracks are mostly empty. A hole of a few frames between two clips is a slip on any of them.
        const few = b - a < 10.5 * frame && a > HAIR;
        const empty = !few && flat.some(([x, y]) => Math.min(y, zero + b) - Math.max(x, zero + a) > frame * 2) && !pictures.some((t) => t !== track && t.layers.some((l) => endOf(l) > a + HAIR && startOf(l) < b - HAIR));
        if ((!few && !empty) || !seen(a, b) || covered([a, b], pictures.filter((t) => t !== track).flatMap((t) => t.layers))) continue;
        found.push({ level: 'warning', rule: 'gap', at: zero + a, until: zero + b, layers: [track.id], say: few ? `${track.id} is empty for ${frames(b - a)}, so what lies behind flashes up` : `There is nothing to see for ${secs(b - a)}, as ${track.id} is empty`, fix: `{"close": "${track.id}", "T": ${Math.round(zero + (a + b) / 2)}} closes it. Or let a clip beside it last longer` });
      }
      for (const [n, clip] of clips.entries()) {
        const [a, b] = [startOf(clip), endOf(clip)];
        if (b - a < 3.5 * frame && seen(a, b)) short.push({ id: clip.id, T: zero + a, length: b - a });
        const next = clips[n + 1];
        if (!next || clip.type !== 'video' || next.type !== 'video' || clip.src !== next.src || clip.clock !== undefined || next.clock !== undefined || startOf(next) - b > HAIR || !seen(b, b)) continue;
        const left = skipOf(next) - skipOf(clip) - (b - a);
        if (Math.abs(left) < 1.5 * frame || Math.abs(left) > 20_000 || FRAMING.some((name) => JSON.stringify(clip[name]) !== JSON.stringify(next[name])) || covered([b - frame, b + frame])) continue;
        jumps.push({ ids: [clip.id, next.id], T: zero + b });
      }
    }
  }
  if (short.length > 4) found.push({ level: 'note', rule: 'flash frame', at: short[0]!.T, layers: short.map((c) => c.id).slice(0, 12), say: `${short.length} clips last three frames or less: ${some(short.map((c) => c.id))}`, fix: 'Fine for a burst that is meant. A single one is usually left over from a cut' });
  else for (const { id, T, length } of short) found.push({ level: 'warning', rule: 'flash frame', at: T, until: T + length, layers: [id], say: `${id} lasts only ${frames(length)}, which reads as a fault`, fix: `Usually it is left over from a cut: {"remove": "${id}", "ripple": true}` });
  if (jumps.length) found.push({ level: 'note', rule: 'jump cut', at: jumps[0]!.T, layers: [...new Set(jumps.flatMap((j) => j.ids))].slice(0, 12), say: `${count(jumps.length, 'cut')} within one shot, so the picture jumps: at ${some(jumps.map((j) => secs(j.T)))}`, fix: 'Lay another picture over the cut ("how": "top"), change the size by a fifth or more ({"set": id, "scale": 1.2}), or let it be a style' });

  for (const [id, by] of outOfStep(film)) {
    const place = placeOf(film, id);
    if (place && inside(place[0], place[1])) found.push({ level: 'warning', rule: 'out of step', at: place[0], until: place[1], layers: [id], say: `${id} is heard ${Math.round(Math.abs(by))} ms ${by > 0 ? 'after' : 'before'} the picture it belongs to`, fix: `{"slip": "${id}", "by": ${Math.round(by)}, "alone": true} puts it right` });
  }
  for (const { layer, start, end } of footage(film)) {
    const media = film.media?.find((m) => m.id === layer.src);
    const over = media?.length ? start + media.length - skipOf(layer) : Infinity;
    if (end - over > 1.5 * frame && inside(over, end)) found.push({ level: 'warning', rule: 'runs out', at: over, until: end, layers: [layer.id], say: `The file of ${layer.id} ends at ${secs(over)}, and its last picture stands still until ${secs(end)}`, fix: `End it there: {"trim": "${layer.id}", "to": ${Math.floor(over)}}` });
  }
  return found;
}

/** Clips and layers that play a file as it is, without bent time. */
function* footage(film: Film): Generator<{ layer: Layer; start: number; end: number }> {
  const visit = function* (layers: Layer[], zero: number, open: [number, number]): Generator<{ layer: Layer; start: number; end: number }> {
    for (const layer of layers) {
      if (layer.hidden || layer.clock !== undefined) continue;
      const start = zero + startOf(layer);
      const end = Math.min(open[1], layer.length === undefined ? open[1] : start + layer.length);
      if (end <= open[0]) continue;
      if (layer.type === 'video') yield { layer, start, end };
      if (layer.layers) yield* visit(layer.layers, start - skipOf(layer), [Math.max(open[0], start), end]);
    }
  };
  yield* visit(film.layers, 0, [0, film.length]);
}
function placeOf(film: Film, id: string): [number, number] | null {
  for (const { tracks, zero, open } of tracksOf(film)) for (const t of tracks) { const clip = t.layers.find((l) => l.id === id); if (clip) return [Math.max(open[0], zero + startOf(clip)), Math.min(open[1], zero + endOf(clip))]; }
  return null;
}
