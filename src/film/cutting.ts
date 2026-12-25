import { checkId, closest, EditError, inOurWords, readLayer, readTime } from './check-value.ts';
import { cloneOf, divide, list, nextName, only, reachOf, shiftInside, someOf, tidy, type Draft, type Edit } from './draft.ts';
import { effectsFor, HAIR, isHeard, isTrack, skipOf, specsOf, STRUCTURE, type Film, type Layer, type LayerType, type Media } from './format.ts';
import { coverOf, isBent } from './pace.ts';
import { clear, drop, edgeMates, endOf, follow, freshLink, gapsOf, inOrder, isFixed, isFree, layersIn, linksOf, merged, naturalLength, newTold, onGrid, partners, place, putIn, relink, setLength, settle, startAt, startOf, STILL, swap, takeOut, takingPart, timeOf, trackOf, tracksIn, without, type Span, type Told, type Track } from './tracks.ts';

/** Editing clips on tracks: what an editor does with footage. Times are given in film time unless a verb says otherwise. */

/** Does something to tracks that are in order, and tells what else happened. */
export function onTracks<T>(draft: Draft, work: (told: Told) => T): T {
  settle(draft, undefined, true);
  const told = newTold();
  const made = work(told);
  draft.index();
  const gone = [...new Set(told.gone)];
  const words = [
    gone.length ? `${someOf(gone)} ${gone.length > 1 ? 'are' : 'is'} gone, as nothing was left of ${gone.length > 1 ? 'them' : 'it'}` : '',
    ...([['shorter', 'shorter'], ['cut', 'cut in two']] as const).map(([name, word]) => { const ids = [...new Set(told[name])].filter((id) => draft.ids.has(id)); return ids.length ? `${someOf(ids)} ${ids.length > 1 ? 'were' : 'was'} ${name === 'cut' ? word : `made ${word}`}` : ''; }),
  ].filter(Boolean);
  if (words.length) draft.notes.push(`On other clips: ${words.join('; ')}`);
  return made;
}

const quote = (names: readonly string[]) => names.join(', ');
export const fail = (text: string): never => { throw new EditError(text); };
/** The one clip meant, with its track and where that counts from. */
export function clipOf(draft: Draft, name: unknown, verb: string) {
  const id = draft.find(name, 'clip');
  const track = trackOf(draft, id) ?? fail(`"${verb}" is for clips on tracks, and ${id} is ${isTrack(draft.peek(id)) ? 'a track itself' : 'on none'}`);
  const scope = draft.parentOf(track.id);
  return { id, track, scope };
}
const spanOf = (clip: Layer): Span => [startOf(clip), endOf(clip)];
/** The group whose tracks are meant, or the film's own. */
function scopeOf(draft: Draft, into: unknown): string | null {
  if (into === undefined || into === null || into === 'film') return null;
  const id = draft.find(into, 'group');
  if (draft.peek(id).type !== 'group' || isTrack(draft.peek(id))) fail(`"in" names a group that has tracks of its own, and ${id} is ${isTrack(draft.peek(id)) ? 'a track. Name tracks with "on"' : `a ${draft.peek(id).type} layer`}`);
  return id;
}

// Tracks

/** Something behind the whole film, such as a plain colour, stays behind the first track. */
const isBackdrop = (film: Film, l: Layer): boolean => {
  if (l.at || l.length !== undefined) return false;
  const media = l.type === 'image' ? film.media?.find((m) => m.id === l.src) : undefined;
  const [w, h] = [Number(l.width) || media?.width || (l.type === 'shape' ? 400 : 0), Number(l.height) || media?.height || (l.type === 'shape' ? 400 : 0)];
  return ['shader', 'web'].includes(l.type) ? !w && !h : ['shape', 'image'].includes(l.type) && w >= film.width && h >= film.height;
};
/** Where a new track goes: above the others of its kind. Pictures go behind everything that lies on no track. */
function spotFor(film: Film, layers: Layer[], kind: Track['track']): number {
  const same = layers.findLastIndex((l) => isTrack(l) && l.track === kind);
  const any = layers.findLastIndex(isTrack);
  const backdrops = layers.findIndex((l) => !isBackdrop(film, l));
  return same >= 0 ? same + 1 : kind === 'sound' ? (any >= 0 ? any + 1 : layers.length) : backdrops < 0 ? layers.length : backdrops;
}
/** Puts tracks that were written out in full where tracks belong. */
export function addTracks(draft: Draft, tracks: Track[]) { const layers = draft.list(null); for (const track of tracks) layers.splice(spotFor(draft.film, layers, track.track), 0, track); draft.index(); }
export function makeTrack(draft: Draft, scope: string | null, kind: Track['track'], name?: string): string {
  const layers = draft.list(scope);
  let id = name ?? '';
  for (let n = 1; !id; n++) if (!draft.ids.has(`${kind === 'picture' ? 'V' : 'A'}${n}`)) id = `${kind === 'picture' ? 'V' : 'A'}${n}`;
  layers.splice(spotFor(draft.film, layers, kind), 0, { id, type: 'group', track: kind, layers: [] });
  draft.index();
  draft.touched.add(id);
  return id;
}

/** The track of a name. V1, V2 … and A1, A2 … are made when they are missing. */
export function trackNamed(draft: Draft, name: unknown): unknown { return typeof name === 'string' && !draft.ids.has(name) && /^[VA]\d+$/.test(name) ? makeTrack(draft, null, name[0] === 'V' ? 'picture' : 'sound', name) : name; }

const HOW = ['append', 'insert', 'overwrite', 'top'] as const;
type How = (typeof HOW)[number];
export interface Placing { at?: number; how?: How; /** Tracks that were named. */ on: string[] }

function readPlacing(draft: Draft, { at, T, how, on }: Edit, scope: string | null): Placing {
  if (how !== undefined && !HOW.includes(how as How)) { const near = closest(String(how), HOW); fail(`"how" is ${quote(HOW)}, not "${String(how)}".${near ? ` Did you mean "${near}"?` : ''}`); }
  if (at !== undefined && T !== undefined) fail('Give either "at" or "T", not both');
  const time = T !== undefined ? draft.timeIn(scope, readTime(draft.film, T, 'T')) : at !== undefined ? readTime(draft.film, at, 'at') : undefined;
  if (time !== undefined && time < -HAIR) fail(`A clip cannot begin at ${tidy(time)} ms, before ${scope ?? 'the film'} does`);
  if (time === undefined && (how === 'insert' || how === 'overwrite' || how === 'top')) fail(`"how": "${String(how)}" needs "at", the time where the clip goes`);
  const names = on === undefined ? [] : list(on, 'on');
  for (const name of names) {
    if (draft.ids.has(name)) { const track = draft.peek(name); if (!isTrack(track)) fail(`${name} is a ${track.type} layer, not a track`); if (draft.parentOf(name) !== scope) fail(`${name} is not among the tracks of ${scope ?? 'the film'}`); } else if (!/^[VA]\d+$/.test(name)) fail(`There is no track "${name}". ${tracksIn(draft, scope).length ? `There are ${quote(tracksIn(draft, scope).map((t) => t.id))}; ` : ''}a new one is called V1, V2 … for pictures or A1, A2 … for sound`);
  }
  return { at: time === undefined ? undefined : onGrid(draft.film, time), how: how as How | undefined, on: names };
}

interface Part { clip: Layer; /** The track it comes from, when it is a copy. */ home?: string }
/** Puts clips that belong together on tracks. Their own starts say how they lie against each other. Hands back where they went. */
function putClips(draft: Draft, scope: string | null, parts: Part[], { at: wanted, how = wanted === undefined ? 'append' : undefined, on }: Placing, told: Told): { at: number; on: Map<string, string> } {
  const { film } = draft;
  const kindOf = (clip: Layer): Track['track'] => (isHeard(clip) ? 'sound' : 'picture');
  const all = (kind: Track['track']) => tracksIn(draft, scope).filter((t) => t.track === kind);
  const named = (kind: Track['track']): string | undefined => { const name = on.find((n) => (draft.ids.has(n) ? (draft.peek(n) as Track).track === kind : (n[0] === 'V') === (kind === 'picture'))); return name === undefined || draft.ids.has(name) ? name : makeTrack(draft, scope, kind, name); };
  const length = Math.max(...parts.map((p) => endOf(p.clip)));
  const lanes = new Map<string, Part[]>();
  for (const part of parts) { const key = part.home ?? kindOf(part.clip); lanes.set(key, [...(lanes.get(key) ?? []), part]); }
  const sorted = [...lanes.values()].sort((a, b) => Number(isHeard(a[0]!.clip)) - Number(isHeard(b[0]!.clip)));
  const target = new Map<string, string>();
  let at = wanted ?? 0;
  let picture: string | null = null;
  for (const [i, lane] of sorted.entries()) {
    const { clip, home } = lane[0]!;
    const kind = kindOf(clip);
    const span: Span = [at + Math.min(...lane.map((p) => startOf(p.clip))), at + Math.max(...lane.map((p) => endOf(p.clip)))];
    const open = all(kind).filter((t) => !isFixed(film, t));
    let track = named(kind);
    if (track === undefined && kind === 'picture') {
      if (how === 'top') { const over = all(kind).findLastIndex((t) => !isFree(t, span)); track = all(kind).slice(over + 1).find((t) => open.some((o) => o.id === t.id))?.id; } else track = home ?? open[0]?.id;
    } else if (track === undefined) {
      const beside = home ?? (picture === null ? undefined : all('sound')[all('picture').findIndex((t) => t.id === picture)]?.id);
      const near = [...open.filter((t) => t.id === beside), ...open.filter((t) => t.id !== beside)].filter((t) => !t.steady);
      // Sound never cuts into other sound unless it was told to.
      track = (how === 'insert' ? near[0] : how === 'overwrite' ? near.find((t) => t.id === beside) : near.find((t) => isFree(t, how === 'append' && !i ? [0, 0] : span)))?.id;
    }
    track ??= makeTrack(draft, scope, kind);
    if (!i && how === 'append') at = Math.max(0, ...(draft.peek(track) as Track).layers.map(endOf));
    if (kind === 'picture') picture ??= track;
    for (const part of lane) target.set(part.clip.id, track);
  }
  const own = new Set(target.values());
  if (how === 'insert') {
    for (const name of own) if ((draft.peek(name) as Track).steady) draft.notes.push(`${name} is steady, but makes room as the clip goes there`);
    putIn(draft, takingPart(draft, scope, own), at, length, { split: true });
    follow(draft, scope, at, length);
  } else for (const { clip } of parts) {
    const [track, span] = [target.get(clip.id)!, [at + startOf(clip), at + endOf(clip)] as Span];
    if (how === 'overwrite') { clear(draft, track, span, told, scope); continue; }
    const there = (draft.peek(track) as Track).layers.filter((l) => endOf(l) > span[0] + HAIR && startOf(l) < span[1] - HAIR);
    if (there.length) fail(`${track} is taken from ${startOf(there[0]!)} ms on by ${someOf(there.map((l) => l.id))}. Say what to do with "how": insert makes room, overwrite cuts away what is there, top puts the clip on a track above`);
  }
  for (const { clip } of parts) {
    const own = { ...clip, at: tidy(at + startOf(clip)) };
    if (!own.at) delete (own as Partial<Layer>).at;
    draft.list(target.get(clip.id)!).push(own);
    draft.touched.add(clip.id);
  }
  draft.index();
  return { at, on: target };
}

// New clips

const free = (draft: Draft, base: string): string => { if (!draft.used.has(base)) return base; for (let n = 2; ; n++) if (!draft.used.has(`${base}${n}`)) return `${base}${n}`; };
/** Footage fills the frame. A see-through picture that fits into it keeps its size: that is a logo rather than a photo. */
const framed = (film: Film, m: Media): Partial<Layer> => ((m.width === film.width && m.height === film.height) || (m.kind === 'image' && m.alpha && (m.width ?? 0) <= film.width && (m.height ?? 0) <= film.height) ? {} : { width: film.width, height: film.height, fit: 'contain' });

/** The part of a file that is wanted, in its own time. */
function partOf(film: Film, media: Media, { from, to, length }: Edit, otherwise?: number): Span {
  const whole = media.kind === 'image' ? Infinity : media.length ?? Infinity;
  if (to !== undefined && length !== undefined) fail('Give either "to" or "length", not both');
  const start = from === undefined ? 0 : readTime(film, from, 'from');
  if (start < 0 || start > whole - 1) fail(`${media.id} lasts ${whole} ms, so nothing can be taken from ${tidy(start)} on`);
  const end = to !== undefined ? readTime(film, to, 'to') : length !== undefined ? start + readTime(film, length, 'length') : otherwise !== undefined ? start + otherwise : Number.isFinite(whole) ? start + naturalLength(film, { id: '', type: 'video', src: media.id, skip: start }) : start + STILL;
  if (end - start < 500 / film.fps) fail(`Nothing would be left of ${media.id} between ${tidy(start)} and ${tidy(end)} ms`);
  if (end > whole + 500 / film.fps && otherwise === undefined) fail(`${media.id} lasts ${whole} ms, so it cannot go on until ${tidy(end)}`);
  return [start, end];
}
function mediaOf(draft: Draft, id: string): Media {
  const media = draft.film.media?.find((m) => m.id === id);
  if (media && ['image', 'video', 'sound'].includes(media.kind)) return media;
  if (media) fail(`${id} is a ${media.kind}, which is neither seen nor heard by itself`);
  if (draft.ids.has(id)) fail(`${id} is a layer already. To use it again, {"copy": "${id}"}; to put it on a track, {"order": "${id}", "in": "V1"}`);
  const files = (draft.film.media ?? []).filter((m) => ['image', 'video', 'sound'].includes(m.kind)).map((m) => m.id);
  const near = closest(id, files);
  return fail(`The film has no file "${id}".${near ? ` Did you mean "${near}"?` : ''} ${files.length ? `It has ${someOf(files, 20)}` : 'Add it with the media tool first'}`);
}

/** Which of two layers a property is meant for. */
const meant = (name: string, picture: Layer | null, sound: Layer | null): Layer => {
  const head = name.split('.')[0]!;
  const has = (l: Layer) => head in specsOf(l.type) || head in effectsFor(l) || (l.type !== 'sound' && STRUCTURE.includes(head));
  return picture && (has(picture) || !sound || !has(sound)) ? picture : sound!;
};

type Wishes = Array<[id: string, properties: Edit]>;
/** Puts pieces of files, or new layers, on the tracks, one after another. Hands back what else was asked of the new clips. */
export function addClips(draft: Draft, { clip, ...edit }: Edit, told: Told): Wishes {
  if (!Array.isArray(clip)) return edit.instead === undefined ? addClip(draft, { clip, ...edit }, told).wishes : replaceClip(draft, { clip, ...edit });
  if (!clip.length) fail('"clip" is an empty list');
  for (const name of ['as', 'instead'] as const) if (edit[name] !== undefined && clip.length > 1) fail(`"${name}" is for one clip at a time`);
  const wishes: Wishes = [];
  let next: Edit = edit;
  for (const one of clip) {
    const made = addClip(draft, { clip: one, ...next }, told);
    wishes.push(...made.wishes);
    if (edit.at !== undefined || edit.T !== undefined) { const { T, ...rest } = next; next = { ...rest, at: made.end }; }
  }
  return wishes;
}
function addClip(draft: Draft, edit: Edit, told: Told): { wishes: Wishes; end: number } {
  const { clip, skip, from = skip, to, length, at, T, how, on, in: into, as, sound, speed, instead: _, ripple, ...more } = edit;
  const { film } = draft;
  if (ripple !== undefined) fail('A new clip makes room with "how": "insert"');
  const scope = scopeOf(draft, into);
  let picture: Layer | null = null;
  let heard: Layer | null = null;
  let begins = { at, T };
  if (typeof clip === 'string') {
    const media = mediaOf(draft, clip);
    if (sound === 'only' && media.kind !== 'sound' && !media.sound) fail(`${clip} has no sound`);
    if (speed !== undefined && (typeof speed !== 'number' || !Number.isFinite(speed) || !speed || Math.abs(speed) > 100)) fail('The "speed" of a new clip is a number: 2 is twice as fast, 0.5 half as fast, -1 backwards. For a ramp or a still add the clip first and use {"speed": …} or {"freeze": …}');
    if (speed !== undefined && media.kind === 'image') fail(`${clip} is a picture, so it has no speed`);
    const pace = Number(speed ?? 1);
    // "length" says how long the clip is in the film, "from" and "to" what part of the file it plays.
    const [start, end] = partOf(film, media, { from, to, length: length === undefined ? undefined : readTime(film, length, 'length') * Math.abs(pace) });
    const begin = pace < 0 ? end : start;
    const paced = pace === 1 ? {} : { speed: pace };
    const most = media.kind !== 'image' && media.length ? naturalLength(film, { id: '', type: 'video', src: clip, skip: begin, ...paced }) : Infinity;
    const long = Math.max(timeOf(film, 1), Math.min(most, onGrid(film, (end - start) / Math.abs(pace))));
    const base = { src: clip, length: long, ...(begin ? { skip: tidy(begin) } : {}), ...paced };
    const name = as === undefined ? free(draft, clip) : checkId(as, draft.ids);
    if (media.kind === 'image') { if (from !== undefined) fail(`${clip} is a picture, so it has no "from". Say how long it stays with "length"`); picture = { id: name, type: 'image', src: clip, length: long, ...framed(film, media) }; } else {
      if (media.kind === 'video' && sound !== 'only') picture = { id: name, type: 'video', ...base, ...framed(film, media) };
      if (media.kind === 'sound' || (media.sound && sound !== false)) heard = { id: picture ? free(draft, `${name}_sound`) : name, type: 'sound', ...base, ...(picture ? { role: 'room' } : {}) }; // what a camera hears by the way pushes no music down
    }
    if (picture && heard) picture.link = heard.link = freshLink(draft, picture.id);
  } else if (typeof clip === 'object' && clip !== null && !Array.isArray(clip)) {
    if (speed !== undefined) more.speed = speed;
    if (from !== undefined || to !== undefined) fail('"from" and "to" choose a part of a file. For a new layer give its "length"');
    const { at: own, ...rest } = clip as Edit;
    const layer = readLayer({ ...inOurWords(rest.type, rest, draft.notes), ...(as === undefined ? {} : { id: as }) }, film, draft.ids);
    if (isTrack(layer) || layer.type === 'camera') fail(layer.type === 'camera' ? 'A camera cannot be a clip. Add it beside the tracks' : 'That is a track. Add it with {"add": …}');
    layer.length = Math.max(timeOf(film, 1), onGrid(film, length === undefined ? layer.length ?? naturalLength(film, layer) : readTime(film, length, 'length')));
    if (at === undefined && T === undefined && own !== undefined) begins = { at: own, T: undefined };
    if (isHeard(layer)) heard = layer; else picture = layer;
  } else fail('"clip" is a file by its media id, such as {"clip": "interview", "from": "2s", "to": "6s"}, or a new layer, such as {"clip": {"type": "text", "text": "Hello"}, "length": 2000}');

  const parts = [picture, heard].filter((l) => l !== null);
  for (const { id } of parts) draft.reserve(id);
  const placing = readPlacing(draft, { ...begins, how, on }, scope);
  // Sound by itself starts with the film, unless it was told where to go.
  if (!picture && placing.at === undefined && placing.how === undefined && !placing.on.length) placing.at = 0;
  const known = new Set(tracksIn(draft, scope).map((t) => t.id));
  const { at: where, on: tracks } = putClips(draft, scope, parts.map((l) => ({ clip: l })), placing, told);
  for (const track of new Set(tracks.values())) {
    if (known.has(track)) continue;
    // Music has a track that stays whole while the pictures are cut.
    const music = !picture && (more.role === 'music' || more.role === 'room' || (more.role === undefined && heard!.length! >= 30_000));
    if (music) draft.layer(track).steady = true;
    draft.notes.push(`${track} is a new track${music ? ' and steady: it stays as it is when time is put in or taken out elsewhere' : ''}`);
  }
  if (picture?.fit === 'contain' && typeof clip === 'string') { const { width = 1, height = 1 } = mediaOf(draft, clip); if (Math.abs(Math.log((width / height) / (film.width / film.height))) > 0.05) draft.notes.push(`${picture.id} is ${width}×${height}, so it stands between bars. {"set": "${picture.id}", "fit": "cover"} fills the frame; x, y and scale then move and enlarge that`); }
  draft.notes.push(`${parts.map((l) => `${l.id} on ${tracks.get(l.id)}`).join(', ')} from ${where} to ${tidy(where + Math.max(...parts.map(endOf)))} ms`);
  const wishes = new Map<Layer, Edit>();
  for (const [name, value] of Object.entries(more)) { const layer = meant(name, picture, heard); wishes.set(layer, { ...wishes.get(layer), [name]: value }); }
  return { wishes: [...wishes].map(([layer, properties]) => [layer.id, properties]), end: tidy(where + Math.max(...parts.map(endOf))) };
}

/** Cuts what a clip shares with other clips at its edges, so that the rest of it stays as it is when the clip changes. Hands back what belongs to the clip alone. */
function isolate(draft: Draft, id: string): Layer[] {
  const [track, { link }, [from, to]] = [trackOf(draft, id)!, draft.peek(id), spanOf(draft.peek(id))];
  if (!link || !track.layers.some((l) => l.link === link && l.id !== id)) return partners(draft, id);
  const own = partners(draft, id).filter((l) => draft.parentOf(l.id) !== track.id && !l.make && endOf(l) > from + HAIR && startOf(l) < to - HAIR).map((mate) => {
    const one = startOf(mate) < from - HAIR ? divide(draft, mate.id, tidy(from - startOf(mate))) : mate.id;
    if (endOf(draft.peek(one)) > to + HAIR) divide(draft, one, tidy(to - startOf(draft.peek(one))));
    return one;
  });
  const name = own.length ? freshLink(draft, id) : undefined;
  for (const one of [id, ...own]) { const layer = draft.layer(one); if (name) layer.link = name; else delete layer.link; }
  return own.map((one) => draft.peek(one));
}

/** Another file in the place of a clip, which keeps its place, length, effects and motion. */
function replaceClip(draft: Draft, edit: Edit): Wishes {
  const { clip, from, to, length, instead, ripple, as, sound, ...more } = edit;
  const { film } = draft;
  for (const name of ['at', 'T', 'how', 'on', 'in'] as const) if (name in more) fail(`"instead" keeps the place of the clip, so "${name}" has no use here`);
  if (typeof clip !== 'string') fail('"instead" takes a file by its media id');
  const media = mediaOf(draft, clip as string);
  const { id, track } = clipOf(draft, instead, 'instead');
  if ((media.kind === 'sound') !== (track.track === 'sound')) fail(`${id} is on a track for ${track.track === 'sound' ? 'sound' : 'pictures'}, and ${media.id} is a ${media.kind}`);
  const mates = isolate(draft, id).filter((l) => l.src === draft.peek(id).src);
  const old = draft.peek(id);
  const [start, end] = partOf(film, media, { from, to, length }, old.length);
  const whole = media.kind === 'image' ? Infinity : media.length ?? Infinity;
  const fits = to !== undefined || length !== undefined ? end - start : Math.min(end - start, timeOf(film, Math.max(1, Math.floor(((whole - start) * film.fps) / 1000 + 0.02))) || old.length!);
  if (fits < old.length! - HAIR && !ripple) fail(`${media.id} has only ${tidy(fits)} ms from there, and ${id} lasts ${old.length}. Choose another "from", or add "ripple": true to let the film get shorter`);
  const change = (layer: Layer, type: LayerType, skip: number): Layer => {
    const { clock, speed, src, skip: _, width, height, fit, layers: inside, units, ...rest } = layer;
    const copies = units?.filter((u) => u.by === 'copy');
    if (copies?.length) rest.units = copies;
    if (clock !== undefined || speed !== undefined) draft.notes.push(`${layer.id} no longer bends time: that belonged to the clip before`);
    // Footage keeps the frame it was fitted into. The width of a title or a shape means something else.
    const size = type === 'sound' ? {} : ['image', 'video'].includes(layer.type) && (width ?? height ?? fit) !== undefined ? Object.fromEntries(Object.entries({ width, height, fit }).filter(([, v]) => v !== undefined)) : framed(film, media);
    return { ...Object.fromEntries(Object.entries({ ...rest, ...size }).filter(([name]) => name in specsOf(type) || STRUCTURE.includes(name))), id: layer.id, type, src: media.id, ...(skip > 0 && type !== 'image' ? { skip: tidy(skip) } : {}) } as Layer;
  };
  draft.replace(id, change(old, media.kind as LayerType, start));
  for (const mate of mates) {
    if (mate.type === 'sound' && media.sound && sound !== false) {
      // It may begin before the picture, as far as the new file has something there.
      const at = Math.max(startOf(mate), onGrid(film, startOf(old) - start));
      const skip = Math.max(0, start + at - startOf(old));
      const next = change(mate, 'sound', skip);
      const long = Math.min(endOf(mate) - at, naturalLength(film, next));
      if (long < frameOf(film) / 2) { drop(draft, mate.id); continue; }
      draft.replace(mate.id, { ...next, length: tidy(long) });
      place(draft, mate.id, at);
    } else if (mate.type === 'sound') { drop(draft, mate.id); draft.notes.push(`${mate.id}, the sound of the clip before, is gone`); }
  }
  if (Math.abs(fits - old.length!) > HAIR) trimClip(draft, id, { to: startOf(old) + fits, ripple: !!ripple, inside: true }, newTold());
  if (as !== undefined) draft.notes.push(`${id} keeps its name. Use rename for another`);
  return Object.keys(more).length ? [[id, more]] : [];
}

// Edges

export const frameOf = (film: Film) => 1000 / film.fps;
/** Clips that something else runs under: closing up there would tear that apart. */
export function under(draft: Draft, id: string, own: ReadonlySet<string>): Layer[] {
  const track = trackOf(draft, id)!;
  if (track.steady) return []; // nothing else moves along with it anyway
  const all = tracksIn(draft, draft.parentOf(track.id));
  const below = track.track === 'picture' ? all.slice(0, all.findIndex((t) => t.id === track.id)).filter((t) => t.track === 'picture') : [...all.filter((t) => t.track === 'picture'), ...all.slice(0, all.findIndex((t) => t.id === track.id)).filter((t) => t.track === 'sound')];
  return below.filter((t) => !t.hidden).flatMap((t) => t.layers).filter((l) => !own.has(l.id));
}

interface Trimming { from?: number; to?: number; ripple?: boolean; alone?: boolean; /** The times are those of the track, not of the film. */ inside?: boolean }
/** Moves the start or the end of a clip, and of what belongs to it. With `ripple`, everything after it keeps close. */
export function trimClip(draft: Draft, name: string, { from, to, ripple, alone, inside }: Trimming, told: Told) {
  const { film } = draft;
  const { scope } = clipOf(draft, name, 'trim');
  const own = (T: number) => onGrid(film, inside ? T : draft.timeIn(scope, T));
  // What it shares with others is cut at its edges, as those will move and it will not.
  if (ripple && !alone) isolate(draft, name);
  const track = trackOf(draft, name)!;
  const clip = draft.peek(name);
  const [head, tail] = [from === undefined ? 0 : tidy(own(from) - startOf(clip)), to === undefined ? 0 : tidy(own(to) - endOf(clip))];
  if (!head && !tail) return;
  const edges = (side: 'start' | 'end', by: number) => (by ? [clip, ...(alone ? [] : edgeMates(draft, name, side))].map((l) => l.id) : []);
  const [starts, ends] = [edges('start', head), edges('end', tail)];
  for (const id of new Set([...starts, ...ends])) {
    const layer = draft.peek(id);
    const [a, b] = [starts.includes(id) ? head : 0, ends.includes(id) ? tail : 0];
    const { before, after } = reachOf(film, layer);
    if (layer.length! - a + b < frameOf(film) / 2) fail(`Nothing would be left of ${id}${id === name ? '' : `, which belongs to ${name}. Add "alone": true to leave it as it is`}`);
    if (-a > before + HAIR) fail(`${id} can start ${before ? `at most ${tidy(before)} ms earlier` : 'no earlier'}: there is nothing more of ${String(layer.src)} before that`);
    if (b > after + frameOf(film) / 2) fail(`${id} can end ${after ? `at most ${tidy(after)} ms later` : 'no later'}: there is no more of ${String(layer.src)}`);
  }
  // The picture leads. Its sound may start or end a little before or after it.
  const lead = (ids: string[]) => ids.find((id) => trackOf(draft, id)!.track === 'picture') ?? ids[0]!;
  const others = (ids: string[], where: (l: Layer) => number) => new Map(ids.map((id) => [trackOf(draft, id)!.id, where(draft.peek(id))]));
  const part = (ids: string[]) => takingPart(draft, scope, ids.map((id) => trackOf(draft, id)!.id));
  const blocked = (id: string, ids: string[], [a, b]: Span) => {
    if (!ripple) return true;
    const there = under(draft, id, new Set([...ids, ...partners(draft, id).map((l) => l.id)])).filter((l) => startOf(l) < b - HAIR && endOf(l) > a + HAIR);
    if (there.length) draft.notes.push(`Nothing else moved: ${someOf(there.map((l) => l.id))} ${there.length > 1 ? 'lie' : 'lies'} under ${name} there`);
    return there.length > 0;
  };
  const [still, turned] = [new Map(ends.map((id) => [id, 0])), new Map(starts.map((id) => [id, -head]))];
  if (ends.length) {
    const id = lead(ends);
    const end = endOf(draft.peek(id));
    const grow = () => { for (const one of ends) setLength(draft, one, draft.peek(one).length! + tail); };
    if (blocked(id, ends, tail < 0 ? [end + tail, end] : [end, end])) grow();
    else if (tail < 0) { const at = others(ends, (l) => endOf(l) + tail); grow(); takeOut(draft, part(ends), end + tail, -tail, { at, keep: still, lead: track.id, told }); if (!onlySteady(part(ends))) follow(draft, scope, end + tail, tail); } else { const at = others(ends, endOf); putIn(draft, part(ends), end, tail, { at, keep: still, lead: track.id, told }); grow(); if (!onlySteady(part(ends))) follow(draft, scope, end, tail); }
  }
  if (starts.length) {
    const id = lead(starts);
    const start = startOf(draft.peek(id));
    const at = others(starts, startOf);
    /** The head changes, and with a ripple the clip still starts where it did. */
    const change = (stay: boolean) => { for (const one of starts) { const was = startOf(draft.peek(one)); startAt(draft, one, was + head); if (stay) place(draft, one, was); } };
    if (blocked(id, starts, head > 0 ? [start, start + head] : [start, start])) change(false);
    else if (head > 0) { change(true); takeOut(draft, part(starts), start, head, { at, keep: turned, lead: track.id, told }); if (!onlySteady(part(starts))) follow(draft, scope, start, -head); } else { putIn(draft, part(starts), start, -head, { at, keep: turned, after: true, lead: track.id, told }); change(true); if (!onlySteady(part(starts))) follow(draft, scope, start, -head, true); }
  }
}
export const onlySteady = (tracks: Track[]) => tracks.length > 0 && tracks.every((t) => t.steady);

/** Moves the cut between two clips: one gets longer by what the other loses. */
export function rollCut(draft: Draft, edit: Edit) {
  only(edit, 'roll', ['by', 'to', 'edge', 'alone']);
  const { film } = draft;
  const { id, track, scope } = clipOf(draft, edit.roll, 'roll');
  const { edge = 'start' } = edit;
  if (edge !== 'start' && edge !== 'end') fail('"edge" is start, the cut before the clip, or end, the cut after it');
  const clips = inOrder(track.layers);
  const i = clips.findIndex((l) => l.id === id) + (edge === 'end' ? 1 : 0);
  const [left, right] = [clips[i - 1], clips[i]];
  if (!left || !right || startOf(right) - endOf(left) > HAIR) return fail(`There is no cut ${edge === 'start' ? 'before' : 'after'} ${id}: ${left && right ? `between ${left.id} and ${right.id} is a gap` : 'no clip touches it there'}. Use trim`);
  if (edit.by === undefined && edit.to === undefined) fail('roll needs "by", how far the cut moves, or "to", where it goes');
  const by = tidy(edit.to !== undefined ? onGrid(film, draft.timeIn(scope, readTime(film, edit.to, 'to'))) - startOf(right) : onGrid(film, readTime(film, edit.by, 'by')));
  if (!by) return;
  const pairs: Array<[Layer, Layer]> = [[left, right]];
  if (!edit.alone) {
    const [ends, starts] = [edgeMates(draft, left.id, 'end'), edgeMates(draft, right.id, 'start')];
    for (const l of ends) { const r = starts.find((other) => draft.parentOf(other.id) === draft.parentOf(l.id)); if (r && Math.abs(startOf(r) - endOf(l)) <= HAIR) pairs.push([l, r]); }
  }
  const limits = pairs.map(([l, r]) => (by > 0 ? { most: Math.min(reachOf(film, l).after + frameOf(film) / 2, r.length! - frameOf(film)), who: reachOf(film, l).after < r.length! - frameOf(film) ? `there is no more of ${String(l.src)} for ${l.id}` : `${r.id} would be gone` } : { most: Math.min(reachOf(film, r).before, l.length! - frameOf(film)), who: reachOf(film, r).before < l.length! - frameOf(film) ? `there is nothing earlier of ${String(r.src)} for ${r.id}` : `${l.id} would be gone` }));
  const tight = limits.reduce((a, b) => (a.most < b.most ? a : b));
  if (Math.abs(by) > tight.most + HAIR) fail(`The cut between ${left.id} and ${right.id} can move at most ${tidy(Math.max(0, Math.floor((tight.most * film.fps) / 1000 + 1e-6) * frameOf(film)))} ms ${by > 0 ? 'later' : 'earlier'}: ${tight.who}`);
  for (const [l, r] of pairs) { setLength(draft, l.id, l.length! + by); startAt(draft, r.id, startOf(r) + by); }
}

/** Shows another part of the source in the same place. */
export function slipClip(draft: Draft, edit: Edit) {
  only(edit, 'slip', ['by', 'alone']);
  const by = tidy(readTime(draft.film, edit.by, 'by'));
  const seen = new Set<string>();
  for (const name of list(edit.slip, 'slip')) {
    const { id } = clipOf(draft, name, 'slip');
    for (const { id: one } of [draft.peek(id), ...(edit.alone ? [] : partners(draft, id))]) {
      if (seen.has(one)) continue;
      seen.add(one);
      const clip = draft.peek(one);
      if (!('skip' in specsOf(clip.type)) || clip.make) { if (one === id) fail(`${id} is ${clip.make ? 'a sound made here' : `a ${clip.type} layer`} and has no other part to show`); continue; }
      if (clip.clock !== undefined) fail(`${one} bends time with its clock. Change that instead`);
      // What counts here is the file, however fast the clip goes through it.
      const [first, last] = coverOf(clip, 0, clip.length!);
      const whole = ['video', 'sound'].includes(clip.type) ? draft.film.media?.find((m) => m.id === clip.src)?.length ?? Infinity : Infinity;
      const after = Math.max(0, whole - last);
      if (first + by < -HAIR) fail(`${one} can show at most ${tidy(Math.max(0, first))} ms earlier: there is nothing before that`);
      if (by > after + frameOf(draft.film) / 2) fail(`${one} can show at most ${tidy(after)} ms later: there is no more of ${String(clip.src)}`);
      const own = draft.layer(one);
      const skip = tidy(Math.max(0, skipOf(clip) + by));
      if (skip) own.skip = skip; else delete own.skip;
    }
  }
}

/** Moves a clip between its neighbours, which get longer and shorter to match. */
export function slideClip(draft: Draft, edit: Edit) {
  only(edit, 'slide', ['by', 'alone']);
  const { film } = draft;
  const { id } = clipOf(draft, edit.slide, 'slide');
  const by = onGrid(film, readTime(film, edit.by, 'by'));
  if (!by) return;
  for (const { id: one } of [draft.peek(id), ...(edit.alone ? [] : isolate(draft, id))]) {
    const clips = inOrder(trackOf(draft, one)!.layers);
    const i = clips.findIndex((l) => l.id === one);
    const [left, clip, right] = [clips[i - 1], clips[i]!, clips[i + 1]];
    if (startOf(clip) + by < -HAIR) fail(`${one} would begin before the film does`);
    const [gapLeft, gapRight] = [left ? startOf(clip) - endOf(left) : Infinity, right ? startOf(right) - endOf(clip) : Infinity];
    // In a gap a clip simply moves. Where it touches a neighbour, that one gives or takes.
    const [take, give] = by > 0 ? [Math.max(0, by - gapRight), gapLeft <= HAIR ? by : 0] : [Math.max(0, -by - gapLeft), gapRight <= HAIR ? -by : 0];
    const [loser, winner] = by > 0 ? [right, left] : [left, right];
    if (loser && take > loser.length! - frameOf(film) + HAIR) fail(`${one} can slide at most ${tidy(loser.length! - frameOf(film) + (by > 0 ? gapRight : gapLeft))} ms that way: ${loser.id} would be gone`);
    if (winner && give) { const { before, after } = reachOf(film, winner); const most = by > 0 ? after + frameOf(film) / 2 : before; if (give > most + HAIR) fail(`${one} can slide at most ${tidy(by > 0 ? after : before)} ms that way: there is no more of ${String(winner.src)} for ${winner.id}`); }
    if (by > 0) { if (winner && give) setLength(draft, winner.id, winner.length! + give); if (loser && take) startAt(draft, loser.id, startOf(loser) + take); } else { if (loser && take) setLength(draft, loser.id, loser.length! - take); if (winner && give) startAt(draft, winner.id, startOf(winner) - give); }
    place(draft, one, startOf(clip) + by);
  }
}

// Whole clips

/** Splits clips at a film time, each with what belongs to it. Names of tracks stand for the clips there. */
export function splitClips(draft: Draft, names: string[], { T, at, as, alone }: Edit) {
  const { film } = draft;
  const first = clipOrTrack(draft, names[0]!);
  const time = onGrid(film, T !== undefined ? draft.timeIn(first.scope, readTime(film, T, 'T')) : at !== undefined && !isTrack(draft.peek(names[0]!)) ? startOf(draft.peek(names[0]!)) + readTime(film, at, 'at') : fail('split needs "T", the film time of the cut'));
  const across = (l: Layer) => startOf(l) < time - HAIR && endOf(l) > time + HAIR;
  const wanted = new Set<string>();
  for (const name of names) {
    const { clips, scope } = clipOrTrack(draft, name);
    if (scope !== first.scope) fail('Clips that are split together have to be on tracks next to each other');
    const here = clips.filter(across);
    if (!here.length && clips.length === 1 && !isTrack(draft.peek(name))) fail(`${name} runs from ${startOf(clips[0]!)} to ${tidy(endOf(clips[0]!))} ms, so it cannot be split at ${tidy(time)}`);
    for (const clip of here) for (const one of [clip, ...(alone ? [] : partners(draft, clip.id).filter(across))]) if (!one.make) wanted.add(one.id); else if (one === clip && names.length === 1) fail(`${clip.id} is a sound made here, which always plays from its beginning, so it cannot be split. Give it another length instead`);
  }
  if (!wanted.size) fail(`Nothing on ${quote(names)} runs across ${tidy(time)} ms`);
  const links = linksOf([...wanted].map((id) => draft.peek(id)));
  const made = [...wanted].map((id) => divide(draft, id, tidy(time - startOf(draft.peek(id))), id === names[0] ? as : undefined));
  relink(draft, first.scope, time, links);
  return made;
}
function clipOrTrack(draft: Draft, name: string): { scope: string | null; clips: Layer[] } {
  const id = draft.find(name);
  const layer = draft.peek(id);
  if (isTrack(layer)) return { scope: draft.parentOf(id), clips: layer.layers };
  const { scope } = clipOf(draft, id, 'split');
  return { scope, clips: [layer] };
}

/** Takes clips away, with what belongs to them. They leave a gap, or with `ripple` what comes after moves up. */
export function removeClips(draft: Draft, ids: string[], { ripple, alone }: { ripple?: boolean; alone?: boolean }, told: Told) {
  const going = new Set(ids);
  const pieces: Array<{ id: string; span: Span }> = [];
  const { scope } = clipOf(draft, ids[0], 'remove');
  for (const id of ids) if (clipOf(draft, id, 'remove').scope !== scope) fail('Clips that are removed together have to be on tracks next to each other');
  if (!alone) for (const id of ids) {
    const clip = draft.peek(id);
    const own = trackOf(draft, id)!;
    const mates = partners(draft, id);
    // A sound that also belongs to other pictures only loses the part under this one.
    const shared = mates.some((l) => draft.parentOf(l.id) === own.id && !going.has(l.id));
    for (const mate of mates) if (draft.parentOf(mate.id) !== own.id) { if (shared) pieces.push({ id: mate.id, span: spanOf(clip) }); else going.add(mate.id); }
  }
  // What leads is seen: a picture, or a sound without one.
  const leads = [...going].filter((id) => trackOf(draft, id)!.track === 'picture' || alone || !partners(draft, id).some((l) => going.has(l.id) && trackOf(draft, l.id)!.track === 'picture'));
  const spans = leads.flatMap((id) => without([spanOf(draft.peek(id))], under(draft, id, going).map(spanOf)));
  const removed = [...going].map((id) => ({ track: trackOf(draft, id)!.id, span: spanOf(draft.peek(id)), lead: leads.includes(id) }));
  const own = new Set([...removed.map((r) => r.track), ...pieces.map((p) => draft.parentOf(p.id)!)]);
  for (const { id, span } of pieces) if (!going.has(id)) clear(draft, draft.parentOf(id)!, [Math.max(span[0], startOf(draft.peek(id))), Math.min(span[1], endOf(draft.peek(id)))], newTold(), scope);
  for (const id of going) drop(draft, id);
  if (!ripple) return;
  const gaps = merged(spans);
  if (!gaps.length) { draft.notes.push('Nothing moved up, as other clips lie under what was removed'); return; }
  const tracks = takingPart(draft, scope, own);
  for (const [a, b] of gaps.reverse()) {
    // A sound that ended before or after its picture moves up by as much, so that what follows it stays in step.
    const at = new Map([...own].flatMap((t): Array<[string, number]> => { const here = removed.filter((r) => r.track === t && !r.lead && r.span[1] > a + HAIR && r.span[0] < b - HAIR); return here.length && !removed.some((r) => r.track === t && r.lead) ? [[t, Math.max(...here.map((r) => r.span[1])) - (b - a)]] : []; }));
    takeOut(draft, takingPart(draft, scope, own), a, b - a, { at, lead: removed.find((r) => r.lead)?.track, told });
    if (!onlySteady(tracks)) follow(draft, scope, a, a - b);
  }
}

/** Moves clips in time, and to another track if one is named. */
export function shiftClips(draft: Draft, ids: string[], edit: Edit, told: Told) {
  const { film } = draft;
  const { scope } = clipOf(draft, ids[0], 'shift');
  const by = edit.by === undefined && edit.on !== undefined ? 0 : onGrid(film, readTime(film, edit.by, 'by'));
  if (edit.how !== undefined && edit.how !== 'overwrite') fail('Clips that are moved can "how": "overwrite" what is there. To swap clips, use {"order": "b", "before": "a"}');
  if (edit.ripple && edit.how) fail('Use either "ripple" or "how", not both');
  const all = new Set(ids);
  for (const id of ids) { if (clipOf(draft, id, 'shift').scope !== scope) fail('Clips that are moved together have to be on tracks next to each other'); if (!edit.alone) for (const l of partners(draft, id)) if (!isFixed(film, trackOf(draft, l.id)!)) all.add(l.id); else draft.notes.push(`${l.id} belongs to ${id} but stays, as its track is locked`); }
  const clips = [...all].map((id) => draft.peek(id));
  const first = clips.reduce((a, b) => (startOf(b) < startOf(a) ? b : a));
  if (startOf(first) + by < -HAIR) fail(`${first.id} would begin ${tidy(-startOf(first) - by)} ms before ${scope ?? 'the film'} does`);
  const goal = (id: string): string => {
    const now = trackOf(draft, id)!;
    const wish = typeof edit.on === 'object' && edit.on !== null && !Array.isArray(edit.on) ? (edit.on as Edit)[id] : edit.on;
    if (wish === undefined) return now.id;
    const names = readPlacing(draft, { on: wish }, scope).on;
    const name = names.find((n) => (draft.ids.has(n) ? (draft.peek(n) as Track).track === now.track : (n[0] === 'V') === (now.track === 'picture')));
    return name === undefined ? now.id : draft.ids.has(name) ? name : makeTrack(draft, scope, now.track, name);
  };
  if (edit.ripple) {
    if (edit.on !== undefined) fail('"ripple" moves clips in time only. Change the track in an edit of its own');
    const lead = clips.filter((l) => trackOf(draft, l.id)!.track === 'picture').reduce<Layer | null>((a, b) => (!a || startOf(b) < startOf(a) ? b : a), null) ?? first;
    const at = new Map([lead, ...edgeMates(draft, lead.id, 'start')].map((l) => [trackOf(draft, l.id)!.id, startOf(l) + Math.min(0, by)]));
    const tracks = takingPart(draft, scope, at.keys());
    if (by < 0) for (const track of tracks.filter((t) => at.has(t.id))) if (!isFree(track, [at.get(track.id)!, at.get(track.id)! - by])) fail(`There is no room for that before ${lead.id} on ${track.id}`);
    const own = trackOf(draft, lead.id)!.id;
    if (by < 0) takeOut(draft, tracks, startOf(lead) + by, -by, { at, lead: own, told }); else putIn(draft, tracks, startOf(lead), by, { at, lead: own, told });
    if (!onlySteady(tracks)) follow(draft, scope, by < 0 ? startOf(lead) + by : startOf(lead), by);
    return;
  }
  const goals = new Map(clips.map((l) => [l.id, goal(l.id)]));
  const lifted = clips.map(({ id }) => drop(draft, id));
  if (edit.how === 'overwrite') for (const l of lifted) clear(draft, goals.get(l.id)!, [startOf(l) + by, endOf(l) + by], told, scope);
  for (const l of lifted) { const own = { ...l, at: tidy(startOf(l) + by) }; if (!own.at) delete (own as Partial<Layer>).at; draft.list(goals.get(l.id)!).push(own); draft.touched.add(l.id); }
  draft.index();
}

/** Puts clips before or after another one on the same track. What was between makes room, and the whole stays as long as it was. */
export function reorderClips(draft: Draft, ids: string[], beside: string, after: boolean, told: Told) {
  const { track } = clipOf(draft, beside, 'order');
  let next = beside;
  for (const id of after ? ids : [...ids].reverse()) {
    if (id === next) continue;
    if (draft.parentOf(id) !== track.id) fail(`${id} is not on ${track.id}, as ${beside} is. Use {"shift": "${id}", "by": 0, "on": "${track.id}"} first`);
    const [start, end] = spanOf(draft.peek(id));
    const to = after ? endOf(draft.peek(next)) : startOf(draft.peek(next));
    if (to < start - HAIR) swap(draft, track.id, [to, start, end], told); else if (to > end + HAIR) swap(draft, track.id, [start, end, to], told);
    draft.touched.add(id);
    next = id;
  }
}

/** Another one of a clip, with what belongs to it. Without a place it follows its original, and what came after makes room. */
export function copyClip(draft: Draft, edit: Edit, told: Told): Wishes {
  const { copy, as, at, T, how, on, alone, ...more } = edit;
  const { id, scope } = clipOf(draft, copy, 'copy');
  const clip = draft.peek(id);
  const all = [clip, ...(alone ? [] : partners(draft, id))];
  const placing = readPlacing(draft, { at, T, how, on }, scope);
  const next = placing.at === undefined && placing.how === undefined;
  // Right after the original, a copy is as long as the clip itself: sound that begins before it or goes on after it does so already.
  const [first, last] = next ? spanOf(clip) : [Math.min(...all.map(startOf)), Infinity];
  const seen = all.filter((l) => endOf(l) > first + HAIR && startOf(l) < last - HAIR);
  const link = seen.length > 1 ? freshLink(draft, id) : undefined;
  const parts = seen.map((l): Part => {
    let made = cloneOf(draft, l, l === clip && as !== undefined ? checkId(as, draft.ids) : nextName(l.id, draft.used));
    const [from, to] = [Math.max(first, startOf(l)), Math.min(last, endOf(l))];
    made = { ...shiftInside(made, startOf(l) - from), at: tidy(from - first), length: tidy(to - from) };
    if (link) made.link = link; else delete made.link;
    return { clip: made, home: draft.parentOf(l.id)! };
  });
  const lead = parts[0]!.clip;
  // The clip itself goes where it was asked to, whatever begins a little before it.
  const goal = next ? { ...placing, how: 'insert' as const, at: endOf(clip) } : { ...placing, ...(placing.at === undefined ? {} : { at: Math.max(0, placing.at - startOf(lead)) }) };
  const { at: where, on: tracks } = putClips(draft, scope, parts, goal, told);
  draft.notes.push(`${parts.map((p) => `${p.clip.id} on ${tracks.get(p.clip.id)}`).join(', ')} from ${tidy(where + startOf(lead))} ms`);
  return Object.keys(more).length ? [[lead.id, more]] : [];
}

// Stretches of time

/** Takes a stretch of time out of the film: out of every track, or of those that are named. */
export function cutTime(draft: Draft, edit: Edit, told: Told) {
  only(edit, 'cut', ['gap', 'on', 'in']);
  const { film } = draft;
  const scope = scopeOf(draft, edit.in);
  if (!Array.isArray(edit.cut) || edit.cut.length !== 2) fail('"cut" needs the stretch to take out, in film time: {"cut": [12300, 13100]}. To split a clip there use split');
  const [a, b] = (edit.cut as unknown[]).map((t, i) => onGrid(film, draft.timeIn(scope, readTime(film, t, i ? 'the end of the cut' : 'the start of the cut')))) as Span;
  if (b - a < frameOf(film) / 2) fail(`Between ${a} and ${b} ms there is not even one frame`);
  if (a < -HAIR) fail('A cut cannot start before the film does');
  const named = edit.on === undefined ? null : readPlacing(draft, { on: edit.on }, scope).on.filter((n) => draft.ids.has(n));
  const tracks = named ? tracksIn(draft, scope).filter((t) => named.includes(t.id)) : takingPart(draft, scope, []);
  if (!tracks.length) fail(tracksIn(draft, scope).length ? 'Every track is steady or locked. Name those to cut with "on"' : 'There are no tracks here, so there is nothing to cut. To shorten a single layer use trim');
  const stays = named ? [] : tracksIn(draft, scope).filter((t) => !tracks.includes(t) && t.layers.some((l) => endOf(l) > a + HAIR));
  if (edit.gap) { for (const { id } of tracks) clear(draft, id, [a, b], told, scope); told.gone.length = told.shorter.length = 0; return; }
  takeOut(draft, tracks, a, b - a, { exact: true, told });
  told.shorter.length = told.cut.length = 0; // that is what was asked for
  if (!named) follow(draft, scope, a, a - b);
  if (stays.length) draft.notes.push(`${someOf(stays.map((t) => t.id))} stayed as ${stays.length > 1 ? 'they were' : 'it was'}, being ${stays.every((t) => t.steady) ? 'steady' : 'locked or steady'}`);
}

/** Closes gaps on a track: times at which nothing else is there either, except for sounds that run on. */
export function closeGaps(draft: Draft, edit: Edit, told: Told) {
  only(edit, 'close', ['at', 'T', 'in']);
  const { film } = draft;
  const all = edit.close === true || edit.close === 'all';
  const scope = all ? scopeOf(draft, edit.in) : draft.parentOf(draft.find(edit.close, 'track'));
  const picked = tracksIn(draft, scope).filter((t) => (all ? t.track === 'picture' : t.id === edit.close));
  if (!picked.length) fail(all ? 'There is no track for pictures here' : `${String(edit.close)} is not a track. Name one, or write {"close": true} for all`);
  const time = edit.T !== undefined ? draft.timeIn(scope, readTime(film, edit.T, 'T')) : edit.at !== undefined ? readTime(film, edit.at, 'at') : undefined;
  let spans = picked.flatMap((t) => gapsOf(t, film));
  if (time !== undefined) spans = spans.filter(([a, b]) => time >= a - HAIR && time < b);
  const whole = merged(spans);
  const others: Span[] = [
    ...tracksIn(draft, scope).flatMap((t) => t.layers.map((l) => ({ t, span: spanOf(l) }))).filter(({ t, span: [s, e] }) => t.track === 'picture' || !whole.some(([a, b]) => s <= a + HAIR && e >= b - HAIR)).map(({ span }) => span),
    ...layersIn(draft, scope).filter((l) => !isTrack(l) && l.type !== 'camera' && (l.at || l.length !== undefined)).map((l): Span => [l.at ?? 0, l.length === undefined ? Infinity : (l.at ?? 0) + l.length]).filter(([s, e]) => !whole.some(([a, b]) => s < a - HAIR && e > b + HAIR)),
  ];
  const gaps = without(whole, others).filter(([a, b]) => b - a > frameOf(film) / 2).map(([a, b]): Span => [timeOf(film, Math.ceil((a * film.fps) / 1000 - 1e-3)), timeOf(film, Math.floor((b * film.fps) / 1000 + 1e-3))]).filter(([a, b]) => b > a + HAIR);
  if (!gaps.length) { draft.notes.push(time === undefined ? 'There was no gap to close' : 'There is no gap at that time, or something else lies in it'); return; }
  for (const [a, b] of gaps.reverse()) { takeOut(draft, takingPart(draft, scope, picked.map((t) => t.id)), a, b - a, { lead: picked[0]!.id, told }); follow(draft, scope, a, a - b); }
  draft.notes.push(`Closed ${gaps.length} ${gaps.length === 1 ? 'gap' : 'gaps'}, ${tidy(gaps.reduce((n, [a, b]) => n + b - a, 0))} ms in all`);
}

// Clips made of clips

/** Puts clips into one compound clip, which has tracks of its own inside. */
export function compound(draft: Draft, ids: string[], as: unknown): string {
  const { scope } = clipOf(draft, ids[0], 'group');
  const all = new Set(ids);
  for (const id of ids) { if (clipOf(draft, id, 'group').scope !== scope) fail('Clips that go into one have to be on tracks next to each other'); for (const l of partners(draft, id)) all.add(l.id); }
  const from = Math.min(...[...all].map((id) => startOf(draft.peek(id))));
  const to = Math.max(...[...all].map((id) => endOf(draft.peek(id))));
  const tracks = tracksIn(draft, scope).filter((t) => t.layers.some((l) => all.has(l.id)));
  const home = tracks.find((t) => t.track === 'picture') ?? tracks[0]!;
  // Sound that reaches past the pictures is kept inside, but heard only as far as there is room.
  const [own, others] = [home.layers.filter((l) => all.has(l.id)), home.layers.filter((l) => !all.has(l.id))];
  const [first, last] = [Math.min(...own.map(startOf)), Math.max(...own.map(endOf))];
  const between = others.filter((l) => endOf(l) > first + HAIR && startOf(l) < last - HAIR);
  if (between.length) fail(`${someOf(between.map((l) => l.id))} ${between.length > 1 ? 'lie' : 'lies'} between them on ${home.id}. Take ${between.length > 1 ? 'them' : 'it'} along, or move ${between.length > 1 ? 'them' : 'it'} first`);
  const start = Math.max(from, ...others.filter((l) => endOf(l) <= first + HAIR).map(endOf));
  const end = Math.min(to, ...others.filter((l) => startOf(l) >= last - HAIR).map(startOf));
  const name = draft.reserve(checkId(as ?? free(draft, 'scene'), draft.ids));
  const inside = tracks.map((t): Layer => {
    const { steady, locked, note, ...rest } = t;
    const id = draft.reserve(free(draft, `${name}_${t.id}`));
    // The track the new clip is on still does what it does to all of its clips.
    return { ...(t.id === home.id ? { type: 'group', track: t.track } : rest), id, layers: inOrder(t.layers.filter((l) => all.has(l.id))).map((l) => { const at = tidy(startOf(l) - from); const clip = { ...l, at }; if (!at) delete (clip as Partial<Layer>).at; return clip; }) } as Layer;
  });
  for (const id of all) drop(draft, id);
  draft.list(home.id).push({ id: name, type: 'group', ...(start ? { at: tidy(start) } : {}), length: tidy(end - start), ...(start > from ? { skip: tidy(start - from) } : {}), layers: inside });
  if (start > from || end < to) draft.notes.push(`${name} is ${tidy(end - start)} ms long. Sound that reached past its pictures is still in there, but no longer heard`);
  draft.index();
  draft.touched.add(name);
  return name;
}

/** Puts the clips of a compound clip back on the tracks around it. */
export function openCompound(draft: Draft, id: string): string[] {
  const { track, scope } = clipOf(draft, id, 'ungroup');
  const group = draft.peek(id);
  if (isBent(group)) fail(`${id} plays at another speed, which its clips cannot take along. Give it its own speed back first: {"speed": "${id}", "by": 1}`);
  const [from, to] = spanOf(group);
  const zero = from - skipOf(group);
  const kids = group.layers ?? [];
  const lost = Object.keys(group).filter((k) => !['id', 'type', 'layers', 'at', 'length', 'note', 'skip', 'link'].includes(k));
  if (lost.length) draft.notes.push(`${id} had ${lost.join(', ')}, which its clips no longer get`);
  const inner = kids.filter(isTrack);
  const loose = kids.filter((l) => !isTrack(l));
  drop(draft, id);
  // Links that something out here uses as well would tie strangers together.
  const taken = new Set(tracksIn(draft, scope).flatMap((t) => linksOf(t.layers)));
  const links = new Map(linksOf(kids.flatMap((l) => (isTrack(l) ? l.layers : [l]))).map((name) => [name, name]));
  for (const name of links.keys()) if (taken.has(name)) links.set(name, freshLink(draft, name));
  const lanes: Array<{ kind: Track['track']; clips: Layer[] }> = [...inner.map((t) => ({ kind: t.track, clips: t.layers })), ...(loose.length ? [{ kind: track.track, clips: loose }] : [])];
  let above = tracksIn(draft, scope).findIndex((t) => t.id === track.id) - 1;
  const made: string[] = [];
  for (const { kind, clips } of lanes) {
    const here = clips.map((l): Layer => ({ ...l, ...(l.link ? { link: links.get(String(l.link))! } : {}), at: tidy(zero + startOf(l)), length: l.length ?? naturalLength(draft.film, l) })).filter((l) => endOf(l) > from + HAIR && startOf(l) < to - HAIR);
    const all = tracksIn(draft, scope);
    const goal = kind === track.track && !made.length ? track.id : (kind === 'picture' ? all.slice(above + 1) : all).find((t) => t.track === kind && !t.steady && !isFixed(draft.film, t) && isFree(t, [from, to]))?.id ?? makeTrack(draft, scope, kind);
    for (const l of here) { draft.list(goal).push(l); made.push(l.id); }
    draft.index();
    for (const l of here) { if (endOf(l) > to + HAIR) setLength(draft, l.id, to - startOf(l)); if (startOf(l) < from - HAIR) startAt(draft, l.id, from); if (!draft.peek(l.id).at) delete draft.layer(l.id).at; draft.touched.add(l.id); }
    above = Math.max(above, tracksIn(draft, scope).findIndex((t) => t.id === goal));
  }
  return made;
}
