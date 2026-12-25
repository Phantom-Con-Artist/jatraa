import { EditError, type Fault } from './check-value.ts';
import { divide, Draft, shiftInside, tidy } from './draft.ts';
import { effectsFor, HAIR, isHeard, isTrack, newFilm, skipOf, walk, type Film, type Layer } from './format.ts';
import { contentAt, isBent, roomOf } from './pace.ts';
import { DEFAULT_SECONDS, landing } from './sound/make.ts';

/**
 * Tracks. A track is a group with rules: its layers are clips, which lie on whole frames, follow
 * one another and never overlap. A track has no time of its own, so its clips count from where the
 * film counts, or the group the tracks are in. Clips with the same link belong together.
 */
export type Track = Layer & { track: 'picture' | 'sound'; layers: Layer[] };
export type Span = [from: number, to: number];

/** How long a picture or a title stays when nobody says. */
export const STILL = 5000;

export const frameAt = (film: Film, t: number): number => Math.round((t * film.fps) / 1000);
export const timeOf = (film: Film, frame: number): number => tidy((frame * 1000) / film.fps);
/** The nearest moment at which a frame begins. */
export const onGrid = (film: Film, t: number): number => timeOf(film, frameAt(film, t));

/** How long a clip lasts when nobody says: as long as what it plays, in whole frames. */
export function naturalLength(film: Film, layer: Layer): number {
  if (layer.make) return Math.max(timeOf(film, 1), onGrid(film, (DEFAULT_SECONDS[String(layer.make)] ?? 1) * 1000));
  const media = ['video', 'sound'].includes(layer.type) ? film.media?.find((m) => m.id === layer.src) : undefined;
  const rest = media?.length ? roomOf(layer, media.length).after : 0;
  return rest > 0 && Number.isFinite(rest) ? timeOf(film, Math.max(1, Math.floor((rest * film.fps) / 1000 + 0.02))) : onGrid(film, STILL);
}

export const startOf = (clip: Layer): number => clip.at ?? 0;
export const endOf = (clip: Layer): number => (clip.at ?? 0) + (clip.length ?? 0);
export const inOrder = (clips: Layer[]): Layer[] => [...clips].sort((a, b) => startOf(a) - startOf(b));
/** Whether nothing lies on a track in this stretch. */
export const isFree = (track: Track, [from, to]: Span): boolean => track.layers.every((c) => endOf(c) <= from + HAIR || startOf(c) >= to - HAIR);

/** What is left of stretches of time where nothing else is. */
export const without = (spans: Span[], others: Span[]): Span[] => others.reduce((left, [a, b]) => left.flatMap(([x, y]): Span[] => (b <= x + HAIR || a >= y - HAIR ? [[x, y]] : [...(a > x + HAIR ? [[x, a] as Span] : []), ...(b < y - HAIR ? [[b, y] as Span] : [])])), spans);
/** Stretches of time in order, those that touch made into one. */
export function merged(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) { const last = out.at(-1); if (last && a <= last[1] + HAIR) last[1] = Math.max(last[1], b); else out.push([a, b]); }
  return out;
}

/** Layers a ripple may not touch: those that are locked, by themselves or by the brand. */
export const isFixed = (film: Film, layer: Layer): boolean => layer.locked === true || !!film.brand?.locked?.includes(layer.id);
export const layersIn = (draft: Draft, scope: string | null): Layer[] => (scope === null ? draft.film.layers : draft.peek(scope).layers ?? []);
/** The tracks next to each other in the film, or in one group. The first lies at the back. */
export const tracksIn = (draft: Draft, scope: string | null): Track[] => layersIn(draft, scope).filter(isTrack);
/** Times on a track at which nothing lies there, before its last clip ends. */
export function gapsOf(track: Track, film: Film): Span[] {
  const clips = inOrder(track.layers);
  return clips.map((l, i): Span => [i ? endOf(clips[i - 1]!) : 0, startOf(l)]).filter(([a, b]) => b - a > 500 / film.fps);
}
/** The track a clip is on, or null for a layer that is on none. */
export function trackOf(draft: Draft, id: string): Track | null { const parent = draft.parentOf(id); const up = parent === null ? null : draft.peek(parent); return isTrack(up) ? up : null; }

// Links

/** Every clip that belongs to this one and goes along with it. Those on locked tracks stay, unless all are asked for. */
export function partners(draft: Draft, id: string, all = false): Layer[] {
  const { link } = draft.peek(id);
  const track = trackOf(draft, id);
  if (!link || !track) return [];
  return tracksIn(draft, draft.parentOf(track.id)).filter((t) => all || t.id === track.id || !isFixed(draft.film, t)).flatMap((t) => t.layers.filter((l) => l.link === link && l.id !== id));
}
/** The clips on other tracks whose start or end belongs to that of this one. */
export function edgeMates(draft: Draft, id: string, side: 'start' | 'end'): Layer[] {
  const clip = draft.peek(id);
  const track = trackOf(draft, id)!;
  if (!clip.link) return [];
  const outer = (clips: Layer[]) => (side === 'start' ? inOrder(clips)[0] : inOrder(clips).at(-1));
  if (outer(track.layers.filter((l) => l.link === clip.link))?.id !== id) return []; // cut into several, so this edge is one of its own
  return tracksIn(draft, draft.parentOf(track.id)).filter((t) => t.id !== track.id && !isFixed(draft.film, t)).flatMap((t) => outer(t.layers.filter((l) => l.link === clip.link && endOf(l) > startOf(clip) + HAIR && startOf(l) < endOf(clip) - HAIR)) ?? []);
}
/** A link that nothing uses yet. */
export function freshLink(draft: Draft, base: string): string {
  const taken = new Set([...walk(draft.film.layers)].map(({ layer }) => layer.link));
  let name = base;
  for (let n = 2; taken.has(name) || draft.links.has(name); n++) name = `${base}_${n}`;
  draft.links.add(name);
  return name;
}
/** After clips were cut at a moment: what comes later no longer belongs to what was before, unless something still runs across. */
export function relink(draft: Draft, scope: string | null, T: number, links: Iterable<string>) {
  for (const link of new Set(links)) {
    const all = tracksIn(draft, scope).flatMap((t) => t.layers.filter((l) => l.link === link));
    const late = all.filter((l) => startOf(l) >= T - HAIR);
    const early = all.filter((l) => endOf(l) <= T + HAIR);
    if (!late.length || !early.length || late.length + early.length < all.length) continue;
    const name = late.length > 1 ? freshLink(draft, late[0]!.id) : undefined;
    for (const { id } of late) { const own = draft.layer(id, false); if (name) own.link = name; else delete own.link; }
    if (early.length === 1) delete draft.layer(early[0]!.id, false).link;
  }
}
export const linksOf = (layers: Iterable<Layer>): string[] => [...layers].flatMap((l) => (typeof l.link === 'string' && l.link ? [l.link] : []));

// Single clips

/** Puts a clip somewhere else in time. What only moves along does not count as edited. */
export function place(draft: Draft, id: string, at: number, along = false) { const clip = draft.layer(id, !along); const next = tidy(at); if (next) clip.at = next; else delete clip.at; }
export function setLength(draft: Draft, id: string, length: number) { draft.layer(id).length = tidy(length); }
export function drop(draft: Draft, id: string): Layer {
  const siblings = draft.list(draft.parentOf(id));
  const [layer] = siblings.splice(siblings.findIndex((l) => l.id === id), 1);
  draft.index();
  return layer!;
}
/** Lets a clip begin at another moment, while what it shows stays where it was. */
export function startAt(draft: Draft, id: string, at: number) {
  const clip = draft.peek(id);
  const by = tidy(at - startOf(clip));
  if (!by) return;
  draft.replace(id, { ...shiftInside(clip, -by), at: tidy(at), length: tidy((clip.length ?? 0) - by) });
  if (!tidy(at)) delete draft.layer(id).at;
}

/** What happened to other clips on the way, to be told. */
export interface Told { gone: string[]; shorter: string[]; cut: string[] }
export const newTold = (): Told => ({ gone: [], shorter: [], cut: [] });

/** Clears a stretch of one clip. What is left on both sides stays where it is. Hands back what that is. */
function clearIn(draft: Draft, id: string, [from, to]: Span, told: Told): string[] {
  const clip = draft.peek(id);
  const [s, e] = [startOf(clip), endOf(clip)];
  if (e <= from + HAIR || s >= to - HAIR) return [id];
  if (s >= from - HAIR && e <= to + HAIR) { drop(draft, id); told.gone.push(id); return []; }
  if (s < from - HAIR && e > to + HAIR && !clip.make) { const rest = divide(draft, id, tidy(to - s)); setLength(draft, id, from - s); told.cut.push(id); return [id, rest]; }
  // How it came or went belonged to the end that is cut off.
  if (s < from - HAIR) { setLength(draft, id, from - s); delete draft.layer(id).ending; } else { startAt(draft, id, to); delete draft.layer(id).transition; }
  told.shorter.push(id);
  return [id];
}
/** Clears a stretch of a track, so that something else can go there. */
export function clear(draft: Draft, track: string, span: Span, told: Told, scope = draft.parentOf(track)) {
  const { layers } = draft.peek(track) as Track;
  const links = linksOf(layers.filter((l) => endOf(l) > span[0] + HAIR && startOf(l) < span[1] - HAIR));
  for (const { id } of [...layers]) clearIn(draft, id, span, told);
  relink(draft, scope, span[1], links);
}

// Time put in and taken out

interface How {
  /** Where on a track, when it is not where it is on the others: sound may be cut a little before or after its picture. */
  at?: ReadonlyMap<string, number>;
  /** Clips that have been dealt with already and stay where they are, and by how much what they show has moved. */
  keep?: ReadonlyMap<string, number>;
  told?: Told;
}

/** What becomes of a clip when time is put in or taken out: it stays, moves along, loses its beginning and then moves, or goes. */
type Fate = 'stays' | 'moves' | 'cut' | 'gone';
/**
 * The first tracks decide by where their clips are. What is linked to them on later tracks shares their fate,
 * wherever it lies, so that sound stays in step with its picture. Several fates at once mean that it has to be cut.
 */
function fates(draft: Draft, tracks: Track[], decide: (clip: Layer, track: Track) => Fate, keep?: ReadonlyMap<string, number>): Map<string, Fate | 'torn'> {
  const [out, links] = [new Map<string, Fate | 'torn'>(), new Map<string, { track: string; fates: Set<Fate> }>()];
  for (const track of tracks) for (const { id } of track.layers) {
    const clip = draft.peek(id);
    const link = typeof clip.link === 'string' && clip.link ? clip.link : null;
    const leader = link === null ? undefined : links.get(link);
    if (leader && leader.track !== track.id) {
      const known = [...leader.fates].filter((f) => f !== 'gone');
      out.set(id, keep?.has(id) ? 'stays' : known.length > 1 ? 'torn' : known[0] ?? decide(clip, track));
      continue;
    }
    const fate = keep?.has(id) ? 'stays' : decide(clip, track);
    out.set(id, fate);
    if (link !== null) { if (leader) leader.fates.add(fate); else links.set(link, { track: track.id, fates: new Set([fate]) }); }
  }
  return out;
}
/** Pictures come before sounds, and the tracks an edit is about before all others. */
const leading = (tracks: Track[], lead: string | undefined): Track[] => [...tracks].sort((a, b) => Number(b.id === lead) - Number(a.id === lead) || Number(a.track === 'sound') - Number(b.track === 'sound'));

/** Shortens clips that reach into the one after them, which has moved there. */
function tighten(draft: Draft, track: string, told: Told) {
  let last: Layer | null = null;
  for (const { id } of inOrder((draft.peek(track) as Track).layers)) {
    if (startOf(draft.peek(id)) < -HAIR) { if (endOf(draft.peek(id)) <= HAIR) { drop(draft, id); told.gone.push(id); continue; } startAt(draft, id, 0); }
    const clip = draft.peek(id);
    if (last && endOf(last) > startOf(clip) + HAIR) {
      if (startOf(clip) - startOf(last) <= HAIR) { drop(draft, last.id); told.gone.push(last.id); } else { setLength(draft, last.id, startOf(clip) - startOf(last)); told.shorter.push(last.id); }
    }
    last = clip;
  }
}

/** After clips with the same link moved by different times: those that still fit together stay linked, the others part. */
function part(draft: Draft, tracks: Track[], moved: ReadonlyMap<string, number>) {
  const links = new Map<string, Map<number, string[]>>();
  for (const { id: name } of tracks) for (const l of (draft.peek(name) as Track).layers) if (typeof l.link === 'string' && l.link) {
    const groups = links.get(l.link) ?? new Map<number, string[]>();
    const by = moved.get(l.id) ?? 0;
    groups.set(by, [...(groups.get(by) ?? []), l.id]);
    links.set(l.link, groups);
  }
  for (const [link, groups] of links) {
    if (groups.size < 2) continue;
    const stays = groups.has(0) ? 0 : [...groups.keys()][0]!;
    for (const [by, ids] of groups) {
      const name = ids.length < 2 ? undefined : by === stays ? link : freshLink(draft, ids[0]!);
      for (const id of ids) { const own = draft.layer(id, false); if (name) own.link = name; else delete own.link; }
    }
  }
}

/** Where a track is cut: at the edge of the clip that belongs to the one the edit is about, unless something that stays lies in between. */
const pointOn = (track: Track, from: number, at: ReadonlyMap<string, number> | undefined, fate: ReadonlyMap<string, Fate | 'torn'>): number => {
  const own = at?.get(track.id);
  return own === undefined || (own < from && track.layers.some((l) => startOf(l) >= own - HAIR && startOf(l) < from - HAIR && fate.get(l.id) === 'stays' && l.link)) ? from : own;
};

/**
 * Takes a stretch of time out of tracks, and what comes later moves up. With `exact` the stretch is cut out of
 * whatever runs across it. Without, a clip that runs across is shortened at its end instead of cut in the middle.
 */
export function takeOut(draft: Draft, tracks: Track[], from: number, by: number, { at, keep, exact, lead, told = newTold() }: How & { exact?: boolean; /** The track the edit is about. */ lead?: string } = {}) {
  const decide = (l: Layer, a: number): Fate => (endOf(l) <= a + HAIR || startOf(l) < a - HAIR ? 'stays' : startOf(l) >= a + by - HAIR ? 'moves' : endOf(l) <= a + by + HAIR ? 'gone' : 'cut');
  const fate = exact ? new Map<string, Fate | 'torn'>() : fates(draft, leading(tracks, lead), (l, t) => decide(l, at?.get(t.id) ?? from), keep);
  const moved = new Map<string, number>();
  for (const track of tracks) {
    const a = pointOn(track, from, at, fate);
    const b = a + by;
    for (const { id } of [...track.layers]) {
      if (keep?.has(id)) continue;
      const clip = draft.peek(id);
      const [s, e] = [startOf(clip), endOf(clip)];
      const across = e > a + HAIR && s < b - HAIR;
      const own = exact ? 'torn' : typeof clip.link === 'string' && clip.link ? fate.get(id)! : decide(clip, a);
      if (own === 'torn') {
        if (across) for (const rest of clearIn(draft, id, [a, b], told)) { if (startOf(draft.peek(rest)) >= b - HAIR) moved.set(rest, -by); } else if (s >= b - HAIR) moved.set(id, -by);
      } else if (own === 'moves') moved.set(id, -by);
      else if (own === 'gone') { drop(draft, id); told.gone.push(id); } else if (own === 'cut') {
        if (e <= b + HAIR) { drop(draft, id); told.gone.push(id); continue; }
        told.shorter.push(id);
        // Of what is linked, the end is kept, as that is in step with what comes after. Anything else keeps its beginning.
        if (clip.link && !clip.make) { if (s < b - HAIR) startAt(draft, id, b); moved.set(id, -by); } else { place(draft, id, a); setLength(draft, id, e - Math.max(s, b)); }
      } else if (s < a - HAIR && e > a + HAIR) { setLength(draft, id, Math.max(a, e - by) - s); told.shorter.push(id); }
    }
  }
  for (const [id, time] of moved) place(draft, id, startOf(draft.peek(id)) + time, true);
  part(draft, tracks, new Map([...moved, ...keep ?? []]));
  for (const { id } of tracks) tighten(draft, id, told);
}

/**
 * Puts time into tracks, and what comes later moves on. With `split`, whatever runs across is cut there.
 * Without, it stays whole, unless it is linked both to something that stays and to something that moves.
 */
export function putIn(draft: Draft, tracks: Track[], from: number, by: number, { at, keep, split, after, lead, told = newTold() }: How & { split?: boolean; /** What begins right there stays. */ after?: boolean; lead?: string } = {}) {
  const decide = (l: Layer, point: number): Fate => ((after ? startOf(l) > point + HAIR : startOf(l) >= point - HAIR) ? 'moves' : 'stays');
  const fate = split ? new Map<string, Fate | 'torn'>() : fates(draft, leading(tracks, lead), (l, t) => decide(l, at?.get(t.id) ?? from), keep);
  const moved = new Map<string, number>();
  for (const track of tracks) {
    const point = pointOn(track, from, at, fate);
    for (const { id } of [...track.layers]) {
      if (keep?.has(id)) continue;
      const clip = draft.peek(id);
      const own = split ? 'torn' : typeof clip.link === 'string' && clip.link ? fate.get(id)! : decide(clip, point);
      if (own === 'moves' || (own === 'torn' && decide(clip, point) === 'moves')) moved.set(id, by);
      else if (own === 'torn' && !clip.make && startOf(clip) < point - HAIR && endOf(clip) > point + HAIR) moved.set(divide(draft, id, tidy(point - startOf(clip))), by);
    }
  }
  for (const [id, time] of moved) place(draft, id, startOf(draft.peek(id)) + time, true);
  part(draft, tracks, new Map([...moved, ...keep ?? []]));
  for (const { id } of tracks) tighten(draft, id, told);
}

/** Lets two stretches of a track that follow each other change places: from `a` to `b`, and from `b` to `c`. What belongs to the clips in them goes along on its own track. */
export function swap(draft: Draft, track: string, [a, b, c]: [number, number, number], told: Told) {
  const scope = draft.parentOf(track);
  const [first, second] = [tidy(c - b), tidy(a - b)];
  const by = (t: number, [x, y, z]: number[]) => (t < x! - HAIR || t >= z! - HAIR ? 0 : t < y! - HAIR ? first : second);
  const main = [...(draft.peek(track) as Track).layers];
  const moved = new Map(main.map((l) => [l.id, by(startOf(l), [a, b, c])]));
  const links = new Set(linksOf(main.filter((l) => moved.get(l.id))));
  const tracks = tracksIn(draft, scope).filter((t) => t.id !== track && !isFixed(draft.film, t) && t.layers.some((l) => typeof l.link === 'string' && links.has(l.link)));
  for (const t of tracks) {
    // Sound may be cut a little before or after its picture, and then its borders lie there.
    const borders = [a, b, c].map((T) => {
      const [next, last] = [main.find((l) => Math.abs(startOf(l) - T) <= HAIR), main.find((l) => Math.abs(endOf(l) - T) <= HAIR)];
      const [start, end] = [next && edgeMates(draft, next.id, 'start').find((l) => draft.parentOf(l.id) === t.id), last && edgeMates(draft, last.id, 'end').find((l) => draft.parentOf(l.id) === t.id)];
      return start ? startOf(start) : end ? endOf(end) : T;
    });
    for (const { id } of [...t.layers]) {
      const clip = draft.peek(id);
      const along = new Set(main.filter((l) => l.link && l.link === clip.link).map((l) => moved.get(l.id)!));
      if (along.size === 1) { moved.set(id, [...along][0]!); continue; }
      if (!along.size && partners(draft, id, true).length) continue; // it belongs to something elsewhere, which stays
      moved.set(id, by(startOf(clip), borders));
      if (along.size && !clip.make) for (const T of [...borders].reverse()) { const now = draft.peek(id); if (startOf(now) < T - HAIR && endOf(now) > T + HAIR) moved.set(divide(draft, id, tidy(T - startOf(now))), by(T, borders)); }
    }
  }
  for (const [id, time] of moved) if (time) place(draft, id, startOf(draft.peek(id)) + time, true);
  part(draft, [draft.peek(track) as Track, ...tracks], moved);
  for (const t of tracks) tighten(draft, t.id, told);
}

/** What is on no track follows: layers that begin later, markers, and the end of the film. Layers that run across stay whole. */
export function follow(draft: Draft, scope: string | null, from: number, by: number, after = false) {
  const { film } = draft;
  const map = (t: number) => tidy(by < 0 ? (t <= from + HAIR ? t : t >= from - by - HAIR ? t + by : from) : (after ? t > from + HAIR : t >= from - HAIR) ? t + by : t);
  for (const layer of [...layersIn(draft, scope)]) {
    if (isTrack(layer) || isFixed(film, layer)) continue;
    if (typeof layer.lands === 'number' && layer.lands >= 0) { if (map(layer.lands) !== layer.lands) draft.layer(layer.id, false).lands = map(layer.lands); continue; }
    if (!layer.at && layer.length === undefined) continue; // there from the beginning to the end
    if (map(layer.at ?? 0) !== (layer.at ?? 0)) place(draft, layer.id, map(layer.at ?? 0), true);
  }
  if (scope !== null) return;
  // Beats belong to the music, everything else to the picture.
  if (film.markers) film.markers = film.markers.flatMap((m) => { if (m.kind === 'beat') return [m]; const at = map(m.at); if (m.length === undefined) return [at === m.at ? m : { ...m, at }]; const length = tidy(map(m.at + m.length) - at); return length > HAIR ? [at === m.at && length === m.length ? m : { ...m, at, length }] : []; }).sort((a, b) => a.at - b.at);
  if (!film.markers?.length) delete film.markers;
  film.length = Math.max(timeOf(film, 1), tidy(film.length + by));
}

/** The tracks that take part when time is put in or taken out: all but those that are steady or locked, and in any case the ones it is about. */
export function takingPart(draft: Draft, scope: string | null, own: Iterable<string>): Track[] {
  const about = new Set(own);
  const all = tracksIn(draft, scope);
  // On a steady track alone, nothing else follows.
  if (about.size && all.every((t) => !about.has(t.id) || t.steady)) return all.filter((t) => about.has(t.id));
  return all.filter((t) => about.has(t.id) || (!t.steady && !isFixed(draft.film, t)));
}

/** Where the clips end: the pictures, or the sounds if there is nothing to see. */
export function clipsEnd(film: Film): number {
  const tracks = film.layers.filter(isTrack);
  const ends = (kind: Track['track']) => tracks.filter((t) => t.track === kind && !t.hidden).flatMap((t) => t.layers.map(endOf));
  const seen = ends('picture');
  return Math.max(0, ...(seen.length ? seen : film.layers.some((l) => !isTrack(l) && !isHeard(l)) ? [] : ends('sound')));
}
/** Keeps a film that ended with its clips ending with them, and lets it grow when they go on past its end. A new film takes the length of the first clips. */
export function fitFilm(draft: Draft) {
  const { film, before } = draft;
  const [was, now] = [clipsEnd(before), clipsEnd(film)];
  if (now <= HAIR || (film.layers === before.layers && film.length === before.length)) return;
  if (draft.sized) { if (now > film.length + HAIR && now > was + HAIR) draft.notes.push(`The clips go on until ${now} ms, but the film ends at ${film.length}`); return; }
  const fresh = !before.layers.length && before.length === newFilm('').length;
  if (fresh || (was > HAIR && Math.abs(was - before.length) <= HAIR)) film.length = now;
  else if (now > film.length + HAIR && now > was + HAIR) film.length = now;
  else return;
  if (Math.abs(film.length - before.length) > HAIR) draft.notes.push(`The film now lasts ${film.length} ms, as long as its clips`);
}

// Keeping tracks in order

/**
 * Brings the tracks that changed in order: whole frames, one clip after another. Two clips in one place are a fault.
 * With a list for faults, they are noted and put right. Between the edits of one list they may still lie over each other.
 */
export function settle(draft: Draft, faults?: Fault[], between = false) {
  const known = new Set<Layer>();
  if (draft.before.fps === draft.film.fps && draft.before.layers !== draft.film.layers) for (const { layer } of walk(draft.before.layers)) if (isTrack(layer)) known.add(layer);
  if (draft.before.fps === draft.film.fps && draft.before.layers === draft.film.layers && !faults) return;
  for (const { layer } of [...walk(draft.film.layers)]) if (isTrack(layer) && !known.has(layer) && draft.ids.has(layer.id)) settleTrack(draft, layer.id, faults, between);
  if (!between) settleEffects(draft);
}

/** A group that is left with nothing but sound has no picture to blur, and one that gets a picture is no longer a sound. */
function settleEffects(draft: Draft) {
  for (const { layer } of [...walk(draft.film.layers)]) {
    if (layer.type !== 'group' || !layer.effects?.length) continue;
    const fitting = effectsFor(layer);
    const lost = layer.effects.filter((e) => !(e.type in fitting)).map((e) => e.type);
    if (!lost.length) continue;
    const left = layer.effects.filter((e) => e.type in fitting);
    if (left.length) draft.layer(layer.id).effects = left; else delete draft.layer(layer.id).effects;
    draft.notes.push(`${layer.id} holds ${isHeard(layer) ? `only sound now, so its ${lost.join(' and ')} went` : `a picture now, so its ${lost.join(' and ')} went. Put ${lost.length > 1 ? 'them' : 'it'} on the sounds in it, or on a group with nothing but sound`}`);
  }
}

function settleTrack(draft: Draft, id: string, faults: Fault[] | undefined, between: boolean) {
  const { film } = draft;
  const wrong = (where: string, why: string) => { if (!faults) throw new EditError(why); faults.push({ where, why }); };
  const up = draft.parentOf(id);
  for (const name of ['length', 'clock', 'skip', 'speed', 'hold', 'transition', 'ending']) if (draft.peek(id)[name] !== undefined) { wrong(`${id}.${name}`, `${id} is a track, which has no ${name} of its own. Change its clips instead`); delete draft.layer(id)[name]; }
  const offset = draft.peek(id).at ?? 0;
  if (offset) { delete draft.layer(id).at; for (const { id: clip } of [...(draft.peek(id) as Track).layers]) place(draft, clip, startOf(draft.peek(clip)) + offset); }

  const track = draft.peek(id) as Track;
  for (const clip of [...track.layers]) {
    if (isTrack(clip)) { wrong(clip.id, `${clip.id} is a track and cannot go into ${id}, which is one too: a track holds clips. Put it beside ${id}`); drop(draft, clip.id); continue; }
    if (track.track === 'sound' ? isHeard(clip) : clip.type !== 'sound' && clip.type !== 'camera') continue;
    wrong(clip.id, clip.type === 'camera' ? `${clip.id} is a camera, which cannot be a clip. Put it beside the tracks` : `${clip.id} is a ${clip.type} layer, and ${id} is a track for ${track.track === 'sound' ? 'sound' : 'pictures'}. Put it on a track for ${track.track === 'sound' ? 'pictures' : 'sound'}, or beside the tracks`);
    drop(draft, clip.id);
  }
  // A made sound on a track starts where its landing says, and from then on it is a clip like others.
  for (const clip of [...(draft.peek(id) as Track).layers]) if (typeof clip.lands === 'number') { if (clip.lands >= 0 && clip.make) place(draft, clip.id, Math.max(0, clip.lands - landing(String(clip.make), clip.length === undefined ? undefined : clip.length / 1000, Number(clip.weight ?? 0.5)) * 1000)); delete draft.layer(clip.id).lands; }

  const half = 500 / film.fps;
  const clips = (draft.peek(id) as Track).layers.map((clip) => ({ id: clip.id, from: startOf(clip), to: startOf(clip) + (clip.length ?? naturalLength(film, clip)) })).sort((a, b) => a.from - b.from || a.to - b.to);
  let end = 0;
  let last: (typeof clips)[number] | null = null;
  const order: string[] = [];
  for (const clip of clips) {
    if (clip.from < -half) { wrong(clip.id, `${clip.id} would begin ${tidy(-clip.from)} ms before ${up ?? 'the film'} does`); if (clip.to < half) { drop(draft, clip.id); continue; } startAt(draft, clip.id, 0); clip.from = 0; }
    let [a, b] = [frameAt(film, clip.from), frameAt(film, clip.to)];
    if (a < end && !(between && last && last.to - clip.from > half + HAIR)) {
      if (last && last.to - clip.from > half + HAIR) {
        wrong(clip.id, `${clip.id} would lie over ${last.id} on ${id}, from ${tidy(clip.from)} to ${tidy(Math.min(last.to, clip.to))} ms, and a track holds one clip at a time. Make room with "ripple": true, cut away what is there with "how": "overwrite", or use another track`);
        if (b <= end) { drop(draft, clip.id); continue; }
        if (draft.peek(clip.id).length === undefined) setLength(draft, clip.id, clip.to - clip.from);
        startAt(draft, clip.id, timeOf(film, end));
      }
      a = end; // rounding alone, as after a change of the frame rate
    }
    b = Math.max(b, a + 1);
    const [at, length] = [timeOf(film, a), tidy(timeOf(film, b) - timeOf(film, a))];
    const now = draft.peek(clip.id);
    if (startOf(now) !== at || now.length !== length) { const own = draft.layer(clip.id, Math.abs(startOf(now) - at) > half || now.length === undefined); if (at) own.at = at; else delete own.at; own.length = length; }
    order.push(clip.id);
    end = Math.max(end, b);
    last = clip;
  }
  const kids = (draft.peek(id) as Track).layers;
  if (kids.some((l, i) => l.id !== order[i])) { const all = new Map(kids.map((l) => [l.id, l])); const own = draft.list(id); own.splice(0, own.length, ...order.map((name) => all.get(name)!)); }
}

/** A film whose tracks are in order after a change that was not made with the edit language, and what did not fit any more. */
export function settled(film: Film, before: Film): { film: Film; faults: Fault[] } {
  const [draft, faults] = [new Draft(film, before), [] as Fault[]];
  if (film.layers !== before.layers || film.fps !== before.fps) settle(draft, faults);
  return { film: draft.film, faults };
}

/** How far linked clips have slipped against each other: for each sound, by how many milliseconds it is later than the picture it is heard with, or earlier if below zero. A picture that stands still is never out of step. */
export function outOfStep(film: Film): Map<string, number> {
  const slips = new Map<string, number>();
  /** By how much one is later than the other where both are heard and seen, or where they come closest. */
  const apart = (sound: Layer, picture: Layer): number => {
    if (!isBent(sound) && !isBent(picture)) return startOf(sound) - skipOf(sound) - startOf(picture) + skipOf(picture);
    const [a, b] = [Math.max(startOf(sound), startOf(picture)), Math.min(endOf(sound), endOf(picture))];
    const off = [a, (a + b) / 2, b].map((t) => contentAt(picture, t - startOf(picture)) - contentAt(sound, t - startOf(sound)));
    return off.reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x));
  };
  const visit = (layers: Layer[]) => {
    const pictures = new Map<string, Layer[]>();
    const each = (kind: Track['track'], work: (clip: Layer, key: string) => void) => { for (const t of layers) if (isTrack(t) && t.track === kind) for (const clip of t.layers) if (clip.link && clip.src && clip.clock === undefined && clip.speed !== 0) work(clip, `${clip.link} ${String(clip.src)}`); };
    each('picture', (clip, key) => pictures.set(key, [...(pictures.get(key) ?? []), clip]));
    each('sound', (clip, key) => {
      const all = pictures.get(key) ?? [];
      const seen = all.filter((l) => endOf(l) > startOf(clip) + HAIR && startOf(l) < endOf(clip) - HAIR);
      const off = (seen.length ? seen : all).map((l) => apart(clip, l)).sort((a, b) => Math.abs(a) - Math.abs(b));
      const by = (seen.length ? off.at(-1) : off[0]) ?? 0;
      if (Math.abs(by) > 500 / film.fps) slips.set(clip.id, tidy(by));
    });
    for (const layer of layers) if (layer.layers) visit(layer.layers);
  };
  visit(film.layers);
  return slips;
}
