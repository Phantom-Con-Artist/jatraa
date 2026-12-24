import { readTransition } from './check-value.ts';
import { clipOf, fail } from './cutting.ts';
import { list, only, someOf, type Draft, type Edit } from './draft.ts';
import { HAIR, isHeard, isTrack, TRANSITION, type Layer } from './format.ts';
import { DEFAULT_LENGTH, heldIn, jointsOf, type Joint } from './transitions.ts';
import { edgeMates, endOf, inOrder, startOf, trackOf, type Track } from './tracks.ts';

/** How clips come and go. The clips stay where they are, and for the length of a transition both are seen. */

type Side = 'transition' | 'ending';
interface Goal { id: string; side: Side }
const words: Record<string, string> = { transition: 'comes', ending: 'goes' };

/** The clip that begins right where another one ends, or ends where it begins. */
const beside = (track: Track, clip: Layer, way: 1 | -1): Layer | undefined => track.layers.find((l) => l.id !== clip.id && Math.abs(way > 0 ? startOf(l) - endOf(clip) : endOf(l) - startOf(clip)) <= HAIR);

/** Puts a transition on cuts, changes it, or makes a plain cut of it again with the type "cut". */
export function setTransition(draft: Draft, edit: Edit) {
  only(edit, 'transition', ['edge', 'alone', 'ease', ...Object.keys(TRANSITION)]);
  const { transition, edge = 'start', alone, ...wish } = edit;
  if (edge !== 'start' && edge !== 'end') fail('"edge" is "start", where the clip comes, or "end", where it goes');
  const goals: Goal[] = [];
  for (const name of list(transition, 'transition')) {
    const id = draft.find(name);
    const layer = draft.peek(id);
    if (isTrack(layer)) {
      // A track stands for all of its cuts.
      const cuts = inOrder(layer.layers).filter((l) => beside(layer, l, -1));
      if (!cuts.length) fail(`No two clips meet on ${id}, so there is no cut for a transition`);
      goals.push(...cuts.map((l): Goal => ({ id: l.id, side: 'transition' })));
      continue;
    }
    const { track } = clipOf(draft, id, 'transition');
    // One that goes by itself already is meant, even where another one follows with a plain cut.
    const next = edge === 'end' && !layer.ending ? beside(track, layer, 1) : undefined;
    goals.push(next ? { id: next.id, side: 'transition' } : { id, side: edge === 'end' ? 'ending' : 'transition' });
  }
  const done = new Set<string>();
  for (const { id, side } of goals) {
    // Sound that is cut together with its picture fades along with it.
    const mates = alone || isHeard(draft.peek(id)) ? [] : edgeMates(draft, id, side === 'ending' ? 'end' : 'start').filter((l) => isHeard(l) && Math.abs(side === 'ending' ? endOf(l) - endOf(draft.peek(id)) : startOf(l) - startOf(draft.peek(id))) <= HAIR);
    for (const one of [{ id, side }, ...mates.map((l): Goal => ({ id: l.id, side }))]) if (!done.has(`${one.id} ${side}`)) { done.add(`${one.id} ${side}`); put(draft, one, wish, one.id !== id); }
  }
  tell(draft, goals, wish);
}

function put(draft: Draft, { id, side }: Goal, wish: Edit, along: boolean) {
  const clip = draft.peek(id);
  const now = clip[side] as Record<string, unknown> | undefined;
  if (wish.type === 'cut' || wish.type === null) { if (now) delete draft.layer(id)[side]; else if (!along) draft.notes.push(`${id} ${words[side]} with a plain cut already`); return; }
  const heard = isHeard(clip);
  // Another kind starts afresh, but as long as the one before and in the same place.
  const kept = now && wish.type !== undefined && wish.type !== (now.type ?? 'dissolve') ? Object.fromEntries(['length', 'align'].filter((name) => now[name] !== undefined).map((name) => [name, now[name]])) : now;
  const given = Object.fromEntries(Object.entries(wish).filter(([name]) => !heard || name === 'length' || name === 'align' || !along));
  const next = readTransition({ ...kept, ...given }, clip.type === 'group' && heard ? { id, type: 'sound' } : clip, draft.film, `${id}.${side}`);
  draft.layer(id)[side] = Object.keys(next).length ? next : { length: DEFAULT_LENGTH };
  if (side === 'transition') {
    const last = beside(trackOf(draft, id)!, clip, -1);
    if (last?.ending) { delete draft.layer(last.id).ending; draft.notes.push(`${last.id} no longer goes by itself at its end, as ${id} takes over from it there`); }
  }
}

/** Says where a transition is shorter than asked for, and where a picture has to stand still for it. */
function tell(draft: Draft, goals: Goal[], wish: Edit) {
  if (wish.type === 'cut' || wish.type === null) return;
  const { film } = draft;
  const [shorter, held] = [new Map<string, number>(), [] as string[]];
  const seen = new Map<string, Joint[]>();
  for (const { id, side } of goals) {
    const track = trackOf(draft, id)!;
    if (!seen.has(track.id)) seen.set(track.id, jointsOf(track, film.fps));
    const joint = seen.get(track.id)!.find((j) => (side === 'ending' ? j.a?.id === id && !j.b : j.b?.id === id));
    const asked = Number((draft.peek(id)[side] as { length?: number } | undefined)?.length ?? DEFAULT_LENGTH);
    const long = joint ? joint.to - joint.from : 0;
    if (asked - long > 750 / film.fps) shorter.set(id, long);
    if (!joint) continue;
    const { a, b } = heldIn(film, joint);
    const heard = track.track === 'sound';
    for (const [clip, ms, which] of [[joint.a, a, 'last'], [joint.b, b, 'first']] as const) if (ms) held.push(heard ? `${clip!.id} is ${which === 'last' ? 'gone' : 'silent'} for ${Math.round(ms)} ms of it` : `the ${which} picture of ${clip!.id} stands still for ${Math.round(ms)} ms`);
  }
  if (shorter.size) draft.notes.push(`Too short a clip for that: the transition of ${someOf([...shorter].map(([id, long]) => `${id} takes ${Math.round(long)} ms`))}`);
  if (held.length) draft.notes.push(`There is no more to play beyond the cut: ${someOf(held)}. Slip or trim by as much to have both going on`);
}
