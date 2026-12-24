import { cloneOf, Draft, nextName, someOf, tidy, type Edit } from '../../../film/draft.ts';
import { applyEdits } from '../../../film/edit.ts';
import { isHeard, isTrack, skipOf, usersOf, type Film, type Layer, type Media } from '../../../film/format.ts';
import { endOf, freshLink, inOrder, outOfStep, startOf, type Track } from '../../../film/tracks.ts';
import { toast } from '../client.ts';
import { player } from './player.ts';
import { matesOf } from './rows.ts';
import { attempt, edit, findLayer, forPeople, select, studio, view } from './store.ts';

/** What can be done with whole layers and clips. Keys, menus and buttons all come here. */

/** A clip with the track it is on, in film time. */
export interface On { clip: Layer; track: Track; /** The group the tracks are in, null for the film's own. */ scope: string | null; start: number; end: number }
const known = new WeakMap<Film, Map<string, On>>();
/** Every clip of a film by its name. */
export function clipsOf(film: Film): Map<string, On> {
  const found = known.get(film);
  if (found) return found;
  const map = new Map<string, On>();
  const visit = (layers: Layer[], scope: string | null, zero: number) => {
    for (const l of layers) {
      if (!isTrack(l)) { if (l.layers) visit(l.layers, l.id, zero + (l.at ?? 0) - skipOf(l)); continue; }
      for (const c of l.layers) { map.set(c.id, { clip: c, track: l, scope, start: zero + startOf(c), end: zero + endOf(c) }); if (c.layers) visit(c.layers, c.id, zero + startOf(c) - skipOf(c)); }
    }
  };
  visit(film.layers, null, 0);
  known.set(film, map);
  return map;
}
const slips = new WeakMap<Film, Map<string, number>>();
/** How far sounds are heard after their pictures, or before them. */
export function slipsOf(film: Film): Map<string, number> { let found = slips.get(film); if (!found) slips.set(film, (found = outOfStep(film))); return found; }
const now = (): Film => studio.get().film!;
export const tracksOf = (film: Film, scope: string | null = null): Track[] => (scope === null ? film.layers : findLayer(film, scope)?.layers ?? []).filter(isTrack);

/** Leaves out layers that move anyway because their group does. */
export function outermost(film: Film, ids: readonly string[]): string[] {
  const list: string[] = [];
  const visit = (layers: Layer[]) => { for (const l of layers) if (ids.includes(l.id)) list.push(l.id); else if (l.layers) visit(l.layers); };
  visit(film.layers);
  return list;
}
/** Clips and other layers go by different rules. */
function sorted(ids: readonly string[]): { clips: string[]; others: string[] } {
  const film = now();
  const on = clipsOf(film);
  const all = outermost(film, ids);
  return { clips: all.filter((id) => on.has(id)), others: all.filter((id) => !on.has(id)) };
}
/** Of clips that belong together only one, the picture where there is one: the others follow it. */
export function leads(film: Film, ids: readonly string[]): string[] {
  if (!view.get().linked) return [...ids];
  const on = clipsOf(film);
  const homes = new Map<string, string>();
  for (const heard of [false, true]) for (const id of ids) { const own = on.get(id); if (own?.clip.link && (own.track.track === 'sound') === heard) homes.set(own.clip.link as string, homes.get(own.clip.link as string) ?? own.track.id); }
  return ids.filter((id) => { const own = on.get(id); return !own?.clip.link || homes.get(own.clip.link as string) === own.track.id; });
}
/** Added to an edit when picture and sound are edited apart. */
export const alone = (): { alone?: true } => (view.get().linked ? {} : { alone: true });
/** Whether edges push and pull what comes later. The trim tool always does, Ctrl turns it around. */
export const rippling = (event?: { ctrlKey: boolean; metaKey: boolean }): boolean => (view.get().ripple || view.get().tool === 'trim') !== !!(event && (event.ctrlKey || event.metaKey));

const under = (id: string, T: number): boolean => { const own = clipsOf(now()).get(id); return !own || (own.start < T - 0.5 && own.end > T + 0.5); };
const names = (ids: readonly string[]) => someOf([...ids], 3);

/** The clip under the playhead that lies in front, or the first sound where there is no picture. */
export const inFront = (): On | undefined => { const all = [...clipsOf(now()).values()].filter((c) => c.scope === null && !c.track.locked && !c.track.hidden && c.start <= player.shown + 0.5 && c.end > player.shown + 0.5); return all.findLast((c) => c.track.track === 'picture') ?? all[0]; };

let kept: Array<{ layer: Layer; at: number; track: string | null }> = [];

export const deeds = {
  /** What is chosen, or else the clip under the playhead. */
  meant(): string[] { const { selected } = view.get(); const own = selected.length ? undefined : inFront(); return own ? [own.clip.id] : selected; },
  copy(ids: string[]) { const { clips, others } = sorted(ids); void edit([...leads(now(), clips), ...others].map((id) => ({ copy: id, ...(clips.includes(id) ? alone() : {}) })), `Copied ${names(ids)}`).then((made) => { if (made) select(made.filter((id) => !ids.includes(id))); }); },
  /** Takes layers away. With `close`, clips leave no gap. */
  remove(ids: string[], close = false) {
    const { clips, others } = sorted(ids);
    if (!clips.length && !others.length) return;
    select([]);
    void edit([...(clips.length ? [{ remove: clips, ...(close ? { ripple: true } : {}), ...alone() }] : []), ...others.map((id) => ({ remove: id }))], `Took away ${names(ids)}${close && clips.length ? ' and closed the gap' : ''}`);
  },
  group: (ids: string[]) => void edit([{ group: ids }], `Grouped ${names(ids)}`).then((made) => { const group = made?.find((id) => !ids.includes(id) && findLayer(now(), id)?.type === 'group'); if (group) select([group]); }),
  ungroup(id: string) { const inside = (findLayer(now(), id)?.layers ?? []).flatMap((l) => (isTrack(l) ? l.layers : [l])).map((l) => l.id); void edit([{ ungroup: id }], `Took ${id} apart`).then((done) => { if (done) select(inside.filter((l) => findLayer(now(), l))); }); },
  /** Cuts layers in two. With nothing chosen, every track is cut. */
  split(ids: string[], T = player.shown) {
    const film = now();
    const { clips, others } = sorted(ids.length ? ids : tracksOf(film).filter((t) => !t.locked).map((t) => t.id));
    const here = clips.length > 1 ? clips.filter((id) => under(id, T)) : clips;
    const tracks = others.filter((id) => isTrack(findLayer(film, id)));
    if (!here.length && !others.length) { toast(clips.length ? 'None of these clips is under the playhead' : 'Select a layer to split it at the playhead'); return; }
    const all = [...here, ...tracks];
    void edit([...(all.length ? [{ split: all, T, ...alone() }] : []), ...others.filter((id) => !tracks.includes(id)).map((id) => ({ split: id, T }))], `Split ${names(ids.length ? [...here, ...others] : tracks)}`);
  },
  /** Lets layers start or end at the playhead. */
  trim(ids: string[], side: 'from' | 'to', ripple = rippling()) {
    const film = now();
    const T = player.shown;
    const { clips, others } = sorted(ids);
    const here = leads(film, clips.length > 1 ? clips.filter((id) => under(id, T)) : clips);
    if (!here.length && !others.length) { toast(clips.length ? 'None of these clips is under the playhead' : 'Select a layer or a clip first'); return; }
    void edit([...(here.length ? [{ trim: here, [side]: T, ...(ripple ? { ripple: true } : {}), ...alone() }] : []), ...(others.length ? [{ trim: others, [side]: T }] : [])], `${names([...here, ...others])} ${side === 'from' ? 'starts' : 'ends'} ${ripple && here.length ? 'where the playhead was' : 'here'}`).then((done) => {
      // What was under the playhead is now where the clip begins.
      if (done && ripple && side === 'from' && here.length) { const own = clipsOf(now()).get(here[0]!); if (own) player.seek(own.start); }
    });
  },
  /** Moves layers by whole frames. */
  nudge(ids: string[], frames: number) {
    const { clips, others } = sorted(ids);
    const by = tidy(frames * player.frame);
    if (clips.length || others.length) void edit([...(clips.length ? [{ shift: clips, by, how: 'overwrite', ...alone() }] : []), ...(others.length ? [{ shift: others, by }] : [])], `Moved ${names(ids)} by ${Math.abs(frames)} ${Math.abs(frames) === 1 ? 'frame' : 'frames'}`, `nudge time ${ids.join()}`);
  },
  /** Ties clips together, or parts them. */
  link(ids: string[]) {
    const film = now();
    const on = clipsOf(film);
    const clips = ids.filter((id) => on.has(id));
    const tied = clips.filter((id) => on.get(id)!.clip.link);
    if (tied.length) { const all = [...new Set([...tied, ...matesOf(film, tied)])]; void edit([{ set: all, link: null }], `Unlinked ${names(all)}`); return; }
    if (clips.length < 2) { toast('Select the clips that belong together first, such as a picture and its sound'); return; }
    void edit([{ set: clips, link: freshLink(new Draft(film), clips[0]!) }], `Linked ${names(clips)}`);
  },
  /** Selects a clip and everything after it on its track, or everything after the playhead on all of them. */
  later() {
    const film = now();
    const on = clipsOf(film);
    const own = on.get(view.get().selected.at(-1) ?? '');
    const list = own ? inOrder(own.track.layers).filter((c) => startOf(c) >= startOf(own.clip)) : tracksOf(film).filter((t) => !t.locked && !t.steady).flatMap((t) => t.layers.filter((c) => endOf(c) > player.shown + 1));
    if (list.length) select(list.map((c) => c.id));
  },
  /** Plays the part of the film where the chosen clips are, or the one under the playhead. */
  mark() {
    const on = clipsOf(now());
    const { selected } = view.get();
    const own = selected.flatMap((id) => on.get(id) ?? []);
    const front = inFront();
    const here = own.length ? own : front ? [front] : [];
    if (here.length) player.set({ range: [Math.min(...here.map((c) => c.start)), Math.max(...here.map((c) => c.end))] });
  },
  closeGap(gap: { track: string; from: number } | null) { view.set({ gap: null }); void edit([gap ? { close: gap.track, T: gap.from } : { close: true }], gap ? 'Closed a gap' : 'Closed all gaps'); },
  /** Brings a sound back to where its picture has it. */
  step(id: string, off: number) { void edit([{ slip: id, by: off, alone: true }], `Brought ${id} back in step`); },

  keep(ids: string[]) {
    const film = now();
    const on = clipsOf(film);
    const { clips, others } = sorted(ids);
    const all = view.get().linked ? [...new Set([...clips, ...matesOf(film, clips)])] : clips;
    const parts = [...all.map((id) => { const own = on.get(id)!; return { layer: own.clip, at: own.start, track: own.track.id as string | null }; }), ...others.flatMap((id) => { const layer = findLayer(film, id); return layer && !isTrack(layer) ? [{ layer, at: layer.at ?? 0, track: null }] : []; })];
    if (!parts.length) return;
    const first = Math.min(...parts.map((p) => p.at));
    kept = parts.map((p) => ({ ...p, at: p.at - first }));
  },
  cut(ids: string[]) { deeds.keep(ids); deeds.remove(ids); },
  /** Puts what was kept at the playhead, over what is there or, with `insert`, in between. */
  paste(insert = false) {
    if (!kept.length) return;
    const film = now();
    const draft = new Draft(film);
    const [T, links, edits, made] = [player.shown, new Map<string, string>(), [] as Edit[], [] as string[]];
    const clips = kept.filter((p) => p.track !== null);
    if (insert && clips.length) {
      // Something as long as all of it makes room on every track, and goes again.
      const first = clips.find((p) => !isHeard(p.layer)) ?? clips[0]!;
      const room = draft.reserve(nextName('room', draft.used));
      edits.push({ clip: isHeard(first.layer) ? { id: room, type: 'sound', make: 'tick' } : { id: room, type: 'shape' }, length: Math.max(...clips.map((p) => p.at + (p.layer.length ?? 0))), at: T, how: 'insert', ...(draft.ids.has(first.track!) ? { on: first.track } : {}) }, { remove: room });
    }
    for (const { layer, at, track } of kept) {
      const name = draft.ids.has(layer.id) ? nextName(layer.id, draft.used) : layer.id;
      const { at: _, link, ...own } = cloneOf(draft, layer, name);
      made.push(name);
      if (link && kept.filter((p) => p.layer.link === link).length > 1) { if (!links.has(String(link))) links.set(String(link), freshLink(draft, name)); (own as Partial<Layer>).link = links.get(String(link)); }
      edits.push(track === null ? { add: { ...own, at: tidy(T + at) } } : { clip: own, at: tidy(T + at), how: 'overwrite', ...(draft.ids.has(track) ? { on: track } : {}) });
    }
    void edit(edits, `Pasted ${names(made)}`).then((done) => { if (done) select(made); });
  },

  /** A track of its own: above another one, or above the last of its kind. */
  addTrack(kind: 'picture' | 'sound', beside?: { id: string; side: 'before' | 'after' }) {
    const { ids } = new Draft(now());
    let n = 1;
    while (ids.has(`${kind === 'picture' ? 'V' : 'A'}${n}`)) n++;
    const id = `${kind === 'picture' ? 'V' : 'A'}${n}`;
    void edit([{ add: { id, type: 'group', track: kind, layers: [] }, ...(beside ? { [beside.side]: beside.id } : {}) }], `Added the track ${id}`).then((done) => { if (done) select([id]); });
  },
  removeEmptyTracks() { const empty = tracksOf(now()).filter((t) => !t.layers.length); if (empty.length) void edit(empty.map((t) => ({ remove: t.id })), `Took away ${names(empty.map((t) => t.id))}`); else toast('Every track has something on it'); },
};

/** How a file gets onto the tracks. */
export type Way = 'append' | 'insert' | 'overwrite' | 'top' | 'replace';
export interface Piece { id: string; from?: number; to?: number; sound?: false | 'only' }
export interface Spot { at?: number; on?: string[] }
const mediaOf = (film: Film, id: string): Media | undefined => film.media?.find((m) => m.id === id);
/** What a layer made from a file is called: like the file, as far as that can be a name, and with a number where it is taken. */
function nameFor(film: Film, media: Media): string {
  const word = (media.name ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '_').replace(/^[^A-Za-z]+|_+$/g, '').slice(0, 40) || media.id;
  const { used } = new Draft(film);
  let name = word;
  for (let n = 2; used.has(name); n++) name = `${word}${n}`;
  return name;
}

/** The edits that put files, or pieces of them, one after another. */
export function editsFor(film: Film, pieces: Piece[], way: Exclude<Way, 'replace'>, { at, on }: Spot = {}): { edits: Edit[]; film: Film; made: On[] } {
  const edits: Edit[] = [];
  const before = new Set(clipsOf(film).keys());
  let [now, T] = [film, at ?? 0];
  for (const { id, from, to, sound } of pieces) {
    const media = mediaOf(film, id);
    if (!media) continue;
    const name = nameFor(now, media);
    const part = media.kind === 'image' ? (to === undefined ? {} : { length: tidy(to - (from ?? 0)) }) : { ...(from ? { from: tidy(from) } : {}), ...(to === undefined ? {} : { to: tidy(to) }) };
    const edit = { clip: id, ...part, ...(sound === undefined || media.kind !== 'video' ? {} : { sound }), ...(name === id ? {} : { as: name }), ...(way === 'append' ? {} : { how: way, at: tidy(T) }), ...(on?.length ? { on } : {}) };
    const known = clipsOf(now);
    ({ film: now } = applyEdits(now, [edit]));
    edits.push(edit);
    T = Math.max(T, ...[...clipsOf(now).values()].filter((c) => !known.has(c.clip.id) && c.clip.src === id).map((c) => c.end));
  }
  return { edits, film: now, made: [...clipsOf(now).values()].filter((c) => !before.has(c.clip.id) && pieces.some((p) => p.id === c.clip.src)) };
}

/** Puts files on the tracks. Where a part of the film is chosen to be played, that is the place, and says how long the piece is; else it is the playhead. They go to the tracks that are selected, if any are. */
export async function put(pieces: Piece[], way: Way, spot: Spot = {}): Promise<boolean> {
  const film = now();
  const usable = pieces.filter(({ id }) => ['video', 'image', 'sound'].includes(mediaOf(film, id)?.kind ?? ''));
  const one = usable[0];
  if (!one) { toast('Choose a clip, a picture or a sound first'); return false; }
  if (way === 'replace') return replace(film, one);
  const { range } = player;
  const chosen = spot.at === undefined && range && way !== 'append' ? range : null;
  const wanted = chosen && usable.length === 1 ? [fitted(film, one, chosen[1] - chosen[0])] : usable;
  const goals = spot.on || way === 'top' ? [] : view.get().selected.filter((id) => isTrack(findLayer(film, id)));
  let plan;
  try { plan = editsFor(film, wanted, way, { at: spot.at ?? chosen?.[0] ?? player.shown, on: spot.on ?? goals }); } catch (error) { toast(forPeople((error as Error).message)); return false; }
  const ids = plan.made.map((c) => c.clip.id);
  const done = await edit(plan.edits, `${{ append: 'Added', insert: 'Inserted', overwrite: 'Put', top: 'Put' }[way]} ${names(ids.filter((id) => !ids.some((other) => id === `${other}_sound`)))}${way === 'overwrite' ? ' over what was there' : way === 'top' ? ' on top' : ''}`);
  if (!done) return false;
  select(goals.length ? goals : ids);
  if (chosen) player.set({ range: null });
  if (way !== 'append' && plan.made.length) player.seek(Math.max(...plan.made.map((c) => c.end)));
  return true;
}
/** As much of a piece as fits into a stretch: from its start, or up to its end where only that was marked. */
function fitted(film: Film, { from, to, ...piece }: Piece, long: number): Piece {
  const media = mediaOf(film, piece.id)!;
  if (media.kind === 'image') return { ...piece, from: 0, to: long };
  const start = from ?? (to === undefined ? 0 : Math.max(0, to - long));
  return { ...piece, from: start, to: Math.min(media.length ?? Infinity, start + long) };
}
/** Puts a file in the place of the selected clip, or of the one under the playhead. */
async function replace(film: Film, { id, from }: Piece): Promise<boolean> {
  const heard = mediaOf(film, id)!.kind === 'sound';
  const on = clipsOf(film);
  const { selected } = view.get();
  const goal = selected.findLast((l) => on.has(l) && (on.get(l)!.track.track === 'sound') === heard) ?? [...on.values()].findLast((c) => c.scope === null && !c.track.locked && (c.track.track === 'sound') === heard && c.start <= player.shown + 0.5 && c.end > player.shown + 0.5)?.clip.id;
  if (!goal) { toast('Select the clip that this should take the place of'); return false; }
  const done = await edit([{ clip: id, ...(from && mediaOf(film, id)!.kind !== 'image' ? { from: tidy(from) } : {}), instead: goal }], `${id} in the place of ${goal}`);
  if (done) select([goal]);
  return !!done;
}

/** Takes files into the film. Without a place, footage goes to the end of the tracks and sound to the playhead, and pictures lie on top there. Null as the place only takes them in. */
export async function addFiles(paths?: string[], place?: Spot | null): Promise<void> {
  const chosen = paths ?? await window.desktop.chooseMedia();
  if (!chosen.length) return;
  const added = await attempt('add', { paths: chosen });
  if (!added) return;
  const { media, failed } = added;
  if (failed.length) toast(failed.length > 2 ? `${failed.length} files could not be added. ${forPeople(failed[0]!)}` : failed.map(forPeople).join(' '));
  view.set({ files: media.map((m) => m.id) });
  const usable = media.filter((m) => m.kind === 'video' || m.kind === 'sound' || m.kind === 'image');
  if (place === null || !usable.length) return;
  const film = now();
  if (place) {
    // Pictures one after another from where they were dropped, and sounds from there as well.
    for (const heard of [false, true]) { const own = usable.filter((m) => (m.kind === 'sound') === heard); if (own.length) await put(own.map((m) => ({ id: m.id })), 'overwrite', place); }
    return;
  }
  const edits: Edit[] = usable.map((m) => (m.kind === 'image' ? { add: freely(film, m) } : { clip: m.id, ...(m.kind === 'sound' ? { at: tidy(player.shown) } : {}) }));
  const before = new Set([...clipsOf(film).keys()]);
  const touched = await edit(edits, `Added ${someOf(media.map((m) => m.name ?? m.id), 3)}`);
  if (touched) { const fresh = touched.filter((id) => !before.has(id) && !isTrack(findLayer(now(), id))); select(fresh.length ? fresh : touched); }
}
/** A picture as a layer beside the tracks, at the playhead and no larger than the film. */
export function freely(film: Film, m: Media): Edit {
  const scale = m.width && m.height ? Math.min(1, film.width / m.width, film.height / m.height) : 1;
  return { id: nameFor(film, m), type: m.kind, src: m.id, at: Math.round(player.shown), ...(scale < 1 ? { scale: Number(scale.toFixed(3)) } : {}) };
}

/** Takes files out of the film. They stay in its folder, so this can be undone. */
export function takeOut(ids: string[]) {
  const film = now();
  const free = ids.filter((id) => { const media = mediaOf(film, id); return media && !usersOf(film, media).length; });
  if (!free.length) { toast(ids.length > 1 ? 'The film uses all of these files' : `The film uses ${ids[0]}. Take away its clips first`); return; }
  void edit([{ file: free, remove: true }], `Took out ${names(free)}`).then((done) => { if (done && free.length < ids.length) toast(`${names(ids.filter((id) => !free.includes(id)))} stayed: the film uses ${ids.length - free.length > 1 ? 'them' : 'it'}`); });
}
