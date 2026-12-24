import { checkId, readKeys, readTime } from './check-value.ts';
import { clipOf, fail, frameOf, onlySteady, under } from './cutting.ts';
import { cloneOf, divide, everyAnimated, list, nextName, only, shiftInside, someOf, tidy, type Draft, type Edit } from './draft.ts';
import { HAIR, isTrack, specsOf, type Key, type Layer } from './format.ts';
import { contentAt, coverOf, roomOf, speedAt, whenAt } from './pace.ts';
import { endOf, follow, inOrder, onGrid, partners, putIn, relink, startOf, takeOut, takingPart, timeOf, trackOf, type Told } from './tracks.ts';

/** How fast clips and layers play what is in them: faster, slower, backwards, in a ramp, or standing still. */

const bentBy = (layer: Layer, keys: Key[] | number): Layer => { const { speed: _, ...rest } = layer; return keys === 1 ? rest as Layer : { ...rest, speed: typeof keys === 'number' ? keys : { keys } } as Layer; };
const withSkip = (layer: Layer, skip: number): Layer => { const { skip: _, ...rest } = layer; return tidy(skip) > 0 ? { ...rest, skip: tidy(skip) } as Layer : rest as Layer; };
/** The end of the file or the content that a layer plays, if it has one. */
const wholeOf = (draft: Draft, layer: Layer): number => (['video', 'sound'].includes(layer.type) ? draft.film.media?.find((m) => m.id === layer.src)?.length ?? Infinity : Infinity);

interface Wish { by?: number; length?: number; reverse?: boolean; keys?: Key[] }
/** The layer with its new speed, playing the same part of its content as before as far as that can be. */
function paced(draft: Draft, layer: Layer, now: number, { by, length, reverse, keys }: Wish): { layer: Layer; length: number } {
  const [first, last] = coverOf(layer, 0, now);
  const part = last - first;
  const was = speedAt(layer, 0);
  const back = reverse ?? (by !== undefined ? by < 0 : keys ? false : was < 0);
  if (keys) {
    const next = withSkip(bentBy(layer, keys), keys[0]!.v as number < 0 && keys.every((k) => (k.v as number) <= 0) ? last : first);
    if (length !== undefined) return { layer: next, length };
    // As long as it takes to get through what it played before.
    const goal = keys.every((k) => (k.v as number) <= 0) ? first : last;
    return { layer: next, length: whenAt(next, goal, 1) ?? now };
  }
  if (typeof layer.speed === 'object' && by === undefined && length === undefined) {
    // A ramp that is turned around runs through the same speeds from its end to its start.
    const { keys: old = [] } = layer.speed as { keys?: Key[] };
    const turned = [...old].reverse().map((k, i): Key => { const before = old[old.length - i]; return { t: tidy(now - k.t), v: -(k.v as number), ...(i && before?.ease !== undefined ? { ease: Array.isArray(before.ease) ? before.ease.map((n, at, e) => 1 - e[(at + 2) % 4]!) as Key['ease'] : before.ease } : {}) }; });
    return { layer: withSkip(bentBy(layer, turned), contentAt(layer, now)), length: now };
  }
  if (by === 0) return { layer: withSkip(bentBy(layer, 0), contentAt(layer, 0)), length: now };
  const size = length !== undefined && by === undefined ? part / length : by !== undefined ? Math.abs(by) : typeof layer.speed === 'number' ? Math.abs(layer.speed) : 1;
  if (!(part > HAIR)) fail(`${layer.id} stands still, so there is nothing to play faster or slower. Say what it should play with "keys", or set its speed and skip`);
  if (size > 100 || size < 0.01) fail(`${layer.id} would play at ${tidy(size)} times its speed. It can be from 0.01 to 100`);
  const speed = Number((back ? -size : size).toFixed(6));
  return { layer: withSkip(bentBy(layer, speed), back ? last : first), length: length ?? part / size };
}

/** Changes how fast clips play. They keep what they show, and get longer or shorter by it. */
export function changeSpeed(draft: Draft, edit: Edit, told: Told) {
  only(edit, 'speed', ['by', 'length', 'reverse', 'keys', 'ripple', 'alone']);
  const { film } = draft;
  const by = edit.by === null ? 1 : edit.by;
  if (by !== undefined && (typeof by !== 'number' || !Number.isFinite(by) || Math.abs(by) > 100)) fail('"by" is how fast it plays: 2 twice as fast, 0.5 half as fast, -1 backwards, 1 as it was made');
  if (edit.keys !== undefined && (by !== undefined || edit.reverse !== undefined)) fail('Give either "keys", for a speed that changes, or "by" and "reverse"');
  if (by === undefined && edit.length === undefined && edit.reverse === undefined && edit.keys === undefined) fail('speed needs "by", such as 2 for twice as fast, "length", "reverse": true, or "keys", such as [[0, 1], [1000, 3, "smooth"]]');
  const done = new Set<string>();
  for (const name of list(edit.speed, 'speed')) {
    const id = draft.find(name);
    if (done.has(id)) continue; // it went along with another one
    const layer = draft.peek(id);
    if (isTrack(layer)) fail(`${id} is a track, which has no speed of its own. Name its clips`);
    if (!('speed' in specsOf(layer.type)) || layer.make) fail(`${id} is ${layer.make ? 'a sound made here' : `${layer.type === 'image' || layer.type === 'adjust' ? 'an' : 'a'} ${layer.type} layer`} and plays nothing that could run faster or slower. To change how long its motion takes use retime`);
    if (layer.clock !== undefined) fail(`${id} bends time with its clock. Set that to null first`);
    const wish: Wish = {
      ...(by === undefined ? {} : { by: by as number }), ...(edit.length === undefined ? {} : { length: readTime(film, edit.length, 'length') }),
      ...(edit.reverse === undefined ? {} : { reverse: !!edit.reverse }), ...(edit.keys === undefined ? {} : { keys: readKeys(specsOf(layer.type).speed!, edit.keys, film, `${id}.speed`) }),
    };
    if (wish.length !== undefined && !(wish.length >= frameOf(film) / 2)) fail('"length" must be at least one frame');
    if (wish.by !== undefined && wish.reverse !== undefined) wish.by = Math.abs(wish.by);
    done.add(id);
    if (!trackOf(draft, id)) {
      if (edit.ripple !== undefined || edit.alone !== undefined) fail(`"ripple" and "alone" are for clips on tracks, and ${id} is on none`);
      const next = paced(draft, layer, draft.lengthOf(id), wish);
      // What was there until the end stays until the end, unless its file is over before.
      const length = layer.length === undefined && wish.length === undefined && !(next.length < draft.lengthOf(id)) ? undefined : tidy(next.length);
      const { length: _, ...rest } = next.layer;
      draft.replace(id, { ...rest, ...(length === undefined ? {} : { length }) } as Layer);
      continue;
    }
    for (const one of onTrack(draft, id, wish, { ripple: !!edit.ripple, alone: !!edit.alone }, told)) done.add(one);
  }
}

/** One clip with what belongs to it: the sound follows its picture through every change of speed. */
function onTrack(draft: Draft, id: string, wish: Wish, { ripple, alone }: { ripple: boolean; alone: boolean }, told: Told): string[] {
  const { film } = draft;
  const { track, scope } = clipOf(draft, id, 'speed');
  const old = draft.peek(id);
  const [start, end] = [startOf(old), endOf(old)];
  const made = paced(draft, old, old.length!, wish);
  const whole = roomOf(made.layer, wholeOf(draft, old)).after;
  let length = Math.max(timeOf(film, 1), Math.min(onGrid(film, made.length), Math.max(timeOf(film, 1), timeOf(film, Math.floor((whole * film.fps) / 1000 + 0.02)))));
  if (!Number.isFinite(length)) length = onGrid(film, made.length);

  const mates = alone ? [] : partners(draft, id).filter((l) => l.src === old.src && !l.make && l.clock === undefined && draft.parentOf(l.id) !== track.id && startOf(l) < end - HAIR && endOf(l) > start + HAIR);
  if (mates.length && track.layers.some((l) => l.id !== id && l.link === old.link)) fail(`${id} shares ${someOf(mates.map((l) => l.id))} with other clips. Split it at the edges of ${id} first, or add "alone": true`);
  /** Each clip as it will be, with its own place against the first one. */
  const parts = new Map<string, { layer: Layer; at: number; length: number }>([[id, { layer: made.layer, at: start, length }]]);
  for (const mate of mates) {
    // How far it was out of step stays the same, and edges that were cut a little apart stay so in what they show.
    const middle = (Math.max(start, startOf(mate)) + Math.min(end, endOf(mate))) / 2;
    const off = contentAt(mate, middle - startOf(mate)) - contentAt(old, middle - start);
    const moved = (T: number, same: number, next: number) => { if (Math.abs(T - same) <= HAIR) return next; const c = contentAt(old, T - start); return onGrid(film, start + (whenAt(made.layer, c) ?? next - start)); };
    let [a, b] = [moved(startOf(mate), start, start), moved(endOf(mate), end, start + length)];
    if (a > b) [a, b] = [b, a]; // backwards, what came early comes late
    a = Math.max(0, a);
    const skip = contentAt(made.layer, a - start) + off;
    const shifted = shiftInside({ ...made.layer, layers: undefined, units: undefined } as Layer, start - a).speed;
    const next = withSkip({ ...bentBy(mate, 1), ...(shifted === undefined ? {} : { speed: shifted }) } as Layer, Math.max(0, skip));
    const most = roomOf(next, wholeOf(draft, mate)).after;
    parts.set(mate.id, { layer: next, at: a, length: Math.max(timeOf(film, 1), Math.min(b - a, Number.isFinite(most) ? timeOf(film, Math.floor((most * film.fps) / 1000 + 0.02)) : Infinity)) });
  }

  const ids = [...parts.keys()];
  const tail = length - (end - start);
  const put = () => { for (const [one, { layer, at, length: long }] of parts) { draft.replace(one, { ...layer, at: tidy(at), length: tidy(long) }); if (!tidy(at)) delete draft.layer(one).at; } };
  const tracks = () => takingPart(draft, scope, ids.map((one) => trackOf(draft, one)!.id));
  const at = new Map(ids.map((one) => [trackOf(draft, one)!.id, Math.min(endOf(draft.peek(one)), endOf(draft.peek(one)) + tail)]));
  const keep = new Map(ids.map((one) => [one, 0]));
  const own = new Set([...ids, ...partners(draft, id).map((l) => l.id)]);
  const below = ripple && Math.abs(tail) > HAIR ? under(draft, id, own).filter((l) => startOf(l) < end - HAIR && endOf(l) > end + Math.min(0, tail) - HAIR) : [];
  if (below.length) draft.notes.push(`Nothing else moved: ${someOf(below.map((l) => l.id))} ${below.length > 1 ? 'lie' : 'lies'} under ${id} there`);
  if (ripple && !below.length && tail < -HAIR) { put(); takeOut(draft, tracks(), end + tail, -tail, { at, keep, lead: track.id, told }); if (!onlySteady(tracks())) follow(draft, scope, end + tail, tail); return ids; }
  if (ripple && !below.length && tail > HAIR) { putIn(draft, tracks(), end, tail, { at: new Map(ids.map((one) => [trackOf(draft, one)!.id, endOf(draft.peek(one))])), keep, lead: track.id, told }); put(); if (!onlySteady(tracks())) follow(draft, scope, end, tail); return ids; }

  // Without a ripple a clip gets no longer than there is room before the next one.
  let room = Infinity;
  for (const [one, part] of parts) { const next = inOrder(trackOf(draft, one)!.layers).find((l) => !parts.has(l.id) && startOf(l) >= endOf(draft.peek(one)) - HAIR); if (next) room = Math.min(room, startOf(next) - part.at - part.length); const last = inOrder(trackOf(draft, one)!.layers).findLast((l) => !parts.has(l.id) && endOf(l) <= startOf(draft.peek(one)) + HAIR); if (last && part.at < endOf(last) - HAIR) { const cut = endOf(last) - part.at; part.layer = shiftInside(part.layer, -cut); part.at += cut; part.length -= cut; } }
  if (room < -HAIR) {
    for (const part of parts.values()) part.length = Math.max(timeOf(film, 1), part.length + room);
    draft.notes.push(`${id} would last ${tidy(length)} ms at that speed, but there is only room for ${tidy(parts.get(id)!.length)}, so its end is cut off. With "ripple": true what comes after makes room`);
  } else if (tail < -HAIR && inOrder(trackOf(draft, id)!.layers).some((l) => startOf(l) >= end - HAIR)) draft.notes.push(`${id} is ${tidy(-tail)} ms shorter now and leaves a gap after it. With "ripple": true what comes after moves up`);
  put();
  return ids;
}

/** Lets the picture stand still: for a while, and then it goes on, or until the end of the clip. */
export function freeze(draft: Draft, edit: Edit, told: Told) {
  only(edit, 'freeze', ['T', 'at', 'length', 'as']);
  const { film } = draft;
  const { id, track, scope } = clipOf(draft, edit.freeze, 'freeze');
  const clip = draft.peek(id);
  if (!('speed' in specsOf(clip.type)) || clip.type === 'sound') fail(`${id} is ${clip.type === 'sound' ? 'a sound, which cannot stand still' : `a ${clip.type} layer, which plays nothing that could stand still`}`);
  if (clip.clock !== undefined) fail(`${id} bends time with its clock. Set that to null first`);
  if (edit.T === undefined && edit.at === undefined) fail('freeze needs "T", the film time of the picture that stands still');
  const T = onGrid(film, edit.T !== undefined ? draft.timeIn(scope, readTime(film, edit.T, 'T')) : startOf(clip) + readTime(film, edit.at, 'at'));
  const [start, end] = [startOf(clip), endOf(clip)];
  if (T < start - HAIR || T > end + HAIR) fail(`${id} runs from ${start} to ${tidy(end)} ms, so it cannot stand still at ${tidy(T)}`);
  const frame = frameOf(film);
  const seen = Math.min(T, end - frame) - start;
  // The middle of the frame, so that rounding never shows the one beside it.
  const moment = contentAt(clip, seen + frame / 2);
  const name = edit.as === undefined ? (draft.used.has(`${id}_still`) ? nextName(`${id}_still`, draft.used) : `${id}_still`) : checkId(edit.as, draft.ids);

  if (edit.length === undefined) {
    if (T > end - frame / 2) fail(`Nothing of ${id} is left to stand still after ${tidy(T)} ms. Say how long with "length"`);
    const still = T > start + HAIR ? divide(draft, id, tidy(T - start), name) : id;
    if (still !== id) relink(draft, scope, T, clip.link ? [String(clip.link)] : []);
    draft.replace(still, withSkip(bentBy(draft.peek(still), 0), moment));
    draft.notes.push(`${still} stands still from ${tidy(T)} ms on. Its sound, if it has any, goes on`);
    return;
  }
  const long = onGrid(film, readTime(film, edit.length, 'length'));
  if (long < frame / 2) fail('"length" must be at least one frame');
  const tracks = takingPart(draft, scope, [track.id]);
  putIn(draft, tracks, T, long, { split: true, lead: track.id, told });
  if (!onlySteady(tracks)) follow(draft, scope, T, long);
  const after = (draft.peek(track.id).layers ?? []).find((l) => Math.abs(startOf(l) - T - long) <= HAIR && l.src === clip.src);
  const from = after && T < end - HAIR ? after : draft.peek(id);
  const still = withSkip(bentBy(cloneOf(draft, from, name), 0), moment);
  // Whatever moves waits with the picture: its keys begin where they go on afterwards.
  const waits = everyAnimated(Object.fromEntries(Object.entries(still).filter(([key]) => key !== 'layers')), (a) => ({ ...a, ...(a.keys ? { keys: a.keys.map((k) => ({ ...k, t: tidy(k.t + (from === after ? long : -seen)) })) } : {}) })) as Layer;
  for (const name of ['link', 'transition', 'ending']) delete (waits as Partial<Layer>)[name];
  draft.list(track.id).push({ ...waits, ...(still.layers ? { layers: still.layers } : {}), at: tidy(T), length: long });
  draft.index();
  draft.touched.add(name);
  if (!T) delete draft.layer(name).at;
  draft.notes.push(`${name} stands still from ${tidy(T)} to ${tidy(T + long)} ms, and what comes after has moved on`);
}
