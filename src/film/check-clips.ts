import type { Finding } from './draw/check.ts';
import { HAIR, isTrack, type Film, type Layer } from './format.ts';
import { contentAt, filmTime, innerOf, roomOf, spareOf, speedAt, type Inner } from './pace.ts';
import { endOf, gapsOf, inOrder, outOfStep, startOf, type Track } from './tracks.ts';
import { crossingsOf, heldIn, jointsOf, nameOf } from './transitions.ts';

const some = (list: string[], most = 6) => `${list.slice(0, most).join(', ')}${list.length > most ? ` and ${list.length - most} more` : ''}`;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const secs = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
/** What puts a picture into its frame. Two cuts of one shot jump when all of it is the same. */
const FRAMING = ['x', 'y', 'z', 'scale', 'scaleX', 'scaleY', 'rotation', 'rotationX', 'rotationY', 'anchorX', 'anchorY', 'width', 'height', 'fit', 'pin', 'along'];

/** Tracks, and how their time lies in the film. */
function* tracksOf(film: Film): Generator<{ tracks: Track[]; inner: Inner }> {
  const queue = [{ layers: film.layers, inner: filmTime(film.length) }];
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { layers, inner } = next;
    const tracks = layers.filter(isTrack);
    if (tracks.length) yield { tracks, inner };
    for (const l of layers.flatMap((one) => (isTrack(one) ? one.layers : [one]))) if (l.type === 'group' && l.layers && !l.hidden && l.clock === undefined) queue.push({ layers: l.layers, inner: innerOf(inner, l) });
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

  for (const { tracks, inner } of tracksOf(film)) {
    const pictures = tracks.filter((t) => t.track === 'picture' && !t.hidden);
    const { open } = inner;
    /** Whether the whole of a stretch is seen in the film. */
    const seen = (a: number, b: number) => { const [from, to] = a === b ? [inner.film(a), inner.film(a)] : inner.span(a, b); return from >= open[0] - HAIR && to <= open[1] + HAIR && (a === b || to > from) && inside(from, to); };
    for (const [i, track] of pictures.entries()) {
      const clips = inOrder(track.layers).filter((l) => !l.hidden);
      const above = pictures.slice(i + 1).flatMap((t) => t.layers).filter((l) => !l.hidden);
      const joints = jointsOf(track, film.fps);
      const covered = ([a, b]: [number, number], by = above) => by.some((l) => startOf(l) <= a + HAIR && endOf(l) >= b - HAIR);
      for (const [a, b] of gapsOf(track, film)) {
        // Higher tracks are mostly empty. A hole of a few frames between two clips is a slip on any of them.
        const [from, to] = inner.span(a, b);
        const few = to - from < 10.5 * frame && a > HAIR;
        const empty = !few && flat.some(([x, y]) => Math.min(y, to) - Math.max(x, from) > frame * 2) && !pictures.some((t) => t !== track && t.layers.some((l) => endOf(l) > a + HAIR && startOf(l) < b - HAIR));
        if ((!few && !empty) || !seen(a, b) || covered([a, b], pictures.filter((t) => t !== track).flatMap((t) => t.layers))) continue;
        found.push({ level: 'warning', rule: 'gap', at: from, until: to, layers: [track.id], say: few ? `${track.id} is empty for ${frames(to - from)}, so what lies behind flashes up` : `There is nothing to see for ${secs(to - from)}, as ${track.id} is empty`, fix: `{"close": "${track.id}", "T": ${Math.round((from + to) / 2)}} closes it. Or let a clip beside it last longer` });
      }
      for (const [n, clip] of clips.entries()) {
        const [a, b] = [startOf(clip), endOf(clip)];
        const [from, to] = inner.span(a, b);
        if (to - from < 3.5 * frame && seen(a, b)) short.push({ id: clip.id, T: from, length: to - from });
        const next = clips[n + 1];
        if (!next || clip.type !== 'video' || next.type !== 'video' || clip.src !== next.src || clip.clock !== undefined || next.clock !== undefined || startOf(next) - b > HAIR || !seen(b, b) || joints.some((j) => j.a === clip && j.b === next)) continue;
        // One that goes on where the other stopped does not jump, even if it goes on faster.
        const left = contentAt(next, 0) - contentAt(clip, b - a);
        if (Math.sign(speedAt(clip, b - a)) !== Math.sign(speedAt(next, 0))) continue; // turning around or stopping is meant
        if (Math.abs(left) < 1.5 * frame || Math.abs(left) > 20_000 || FRAMING.some((name) => JSON.stringify(clip[name]) !== JSON.stringify(next[name])) || covered([b - frame, b + frame])) continue;
        jumps.push({ ids: [clip.id, next.id], T: inner.film(b) });
      }
    }
  }
  if (short.length > 4) found.push({ level: 'note', rule: 'flash frame', at: short[0]!.T, layers: short.map((c) => c.id).slice(0, 12), say: `${short.length} clips last three frames or less: ${some(short.map((c) => c.id))}`, fix: 'Fine for a burst that is meant. A single one is usually left over from a cut' });
  else for (const { id, T, length } of short) found.push({ level: 'warning', rule: 'flash frame', at: T, until: T + length, layers: [id], say: `${id} lasts only ${frames(length)}, which reads as a fault`, fix: `Usually it is left over from a cut: {"remove": "${id}", "ripple": true}` });
  if (jumps.length) found.push({ level: 'note', rule: 'jump cut', at: jumps[0]!.T, layers: [...new Set(jumps.flatMap((j) => j.ids))].slice(0, 12), say: `${count(jumps.length, 'cut')} within one shot, so the picture jumps: at ${some(jumps.map((j) => secs(j.T)))}`, fix: 'Lay another picture over the cut ("how": "top"), change the size by a fifth or more ({"set": id, "scale": 1.2}), or let it be a style' });

  // While one clip becomes the next, both have to have something to play.
  const told = new Set<unknown>();
  for (const { joint, track, from: at, to: until } of crossingsOf(film)) {
    const { a, b } = joint;
    if (!a || !b || !inside(at, until)) continue;
    const lacking = heldIn(film, joint);
    for (const [clip, ms, before] of [[a, lacking.a, false], [b, lacking.b, true]] as const) {
      if (ms < 3.5 * frame || (clip.link && told.has(clip.link)) || (clip.type === 'sound' && clip.make)) continue;
      if (clip.link) told.add(clip.link);
      const heard = track.track === 'sound';
      const spare = spareOf(film, clip);
      const speed = Math.abs(speedAt(clip, before ? 0 : clip.length!)) || 1;
      const [long, rest] = [joint.to - joint.from, joint.to - joint.from - ms * 2];
      const ways = [
        (before ? spare.after : spare.before) > ms ? `show another part of the file: {"slip": "${clip.id}", "by": ${Math.round(before ? ms * speed : -ms * speed)}}` : '',
        (before ? spareOf(film, a).after : spareOf(film, b).before) >= long ? `let only the other one go on: {"transition": "${b.id}", "align": "${before ? 'after' : 'before'}"}` : '',
        rest > 3.5 * frame ? `make it shorter: {"transition": "${b.id}", "length": ${Math.round(rest)}}` : `make a plain cut of it: {"transition": "${b.id}", "type": "cut"}`,
      ].filter(Boolean).join(', or ');
      found.push({
        level: 'note', rule: heard ? 'short fade' : 'held picture', at, until, layers: [clip.id],
        say: heard ? `${clip.id} has nothing more to play ${before ? 'before its start' : 'after its end'}, so ${before ? 'it comes in only then' : 'it is gone by then'} and the crossfade dips` : `${clip.id} has nothing more to show ${before ? 'before its start' : 'after its end'}, so its ${before ? 'first' : 'last'} picture stands still for ${Math.round(ms)} ms of the ${nameOf(joint)}`,
        fix: `${ways[0]!.toUpperCase()}${ways.slice(1)}`,
      });
    }
  }
  for (const [id, by] of outOfStep(film)) {
    const place = placeOf(film, id);
    if (place && inside(place[0], place[1])) found.push({ level: 'warning', rule: 'out of step', at: place[0], until: place[1], layers: [id], say: `${id} is heard ${Math.round(Math.abs(by))} ms ${by > 0 ? 'after' : 'before'} the picture it belongs to`, fix: `{"slip": "${id}", "by": ${Math.round(by)}, "alone": true} puts it right` });
  }
  for (const { layer, outer, end } of footage(film)) {
    const media = film.media?.find((m) => m.id === layer.src);
    const over = media?.length ? outer.film(startOf(layer) + roomOf(layer, media.length).after) : Infinity;
    if (end - over > 1.5 * frame && inside(over, end)) found.push({ level: 'warning', rule: 'runs out', at: over, until: end, layers: [layer.id], say: `The file of ${layer.id} ends at ${secs(over)}, and its last picture stands still until ${secs(end)}`, fix: `End it there: {"trim": "${layer.id}", "to": ${Math.floor(over)}}` });
  }
  return found;
}

/** Clips and layers that play a file, and when they end in the film. Those inside a clock are left out. */
function* footage(film: Film): Generator<{ layer: Layer; outer: Inner; end: number }> {
  const visit = function* (layers: Layer[], outer: Inner): Generator<{ layer: Layer; outer: Inner; end: number }> {
    for (const layer of layers) {
      if (layer.hidden || layer.clock !== undefined) continue;
      const inner = innerOf(outer, layer);
      if (inner.open[1] <= outer.open[0]) continue;
      if (layer.type === 'video') yield { layer, outer, end: inner.open[1] };
      if (layer.layers) yield* visit(layer.layers, inner);
    }
  };
  yield* visit(film.layers, filmTime(film.length));
}
function placeOf(film: Film, id: string): [number, number] | null {
  for (const { tracks, inner } of tracksOf(film)) for (const t of tracks) { const clip = t.layers.find((l) => l.id === id); if (clip) { const [from, to] = inner.span(startOf(clip), endOf(clip)); return [Math.max(inner.open[0], from), Math.min(inner.open[1], to)]; } }
  return null;
}
