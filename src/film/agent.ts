import { join } from 'node:path';
import { z } from 'zod';
import type { Content, Does, Room, ToolResult } from '../link.ts';
import { EditError, readTime } from './check-value.ts';
import { partInWords, type About, type Desk, type Focus, type Guest, type Looking, type Part, type Say, type Step } from './desk.ts';
import { NEVER_MEANT, type Finding, type Meant } from './draw/check.ts';
import type { Claimed, Outcome } from './draw/expect.ts';
import type { LookParams, Region } from './draw/look.ts';
import type { Seen, Track } from './draw/measure.ts';
import type { PageThen } from './draw/projector.ts';
import type { Colors } from './draw/pixels.ts';
import { applyEdits, type Edit } from './edit.ts';
import { happenings } from './events.ts';
import { FORMATS } from './export.ts';
import { CEILING } from './sound/loudness.ts';
import { placeSounds } from './sound/mix.ts';
import { isTrack, LOUDNESS, newFilm, usersOf, walk, type Film, type Layer, type Media, isWebsite } from './format.ts';
import { matchTo, RECORDED, saveCube, setRecorded, setView } from './host/colour.ts';
import { addMedia, runTool, TOOLBOX } from './host/toolbox.ts';
import type { Rig } from './host/rig.ts';
import { combination, combinationsNear, contents, deal, kinds, lookUp, nameOf, search } from './library/shelf.ts';
import { describeTrack } from './motion.ts';
import { around, clipsAround, moments, outline, summary, writeLayer } from './outline.ts';
import { filmTime, innerOf, type Inner } from './pace.ts';
import { parsePath, rulerOf, stopsOf } from './path.ts';
import { assignRoles, buildPalette, HARMONIES, type Harmony, type Palette, type Shade } from './palette.ts';
import { spark, standFor, tellBox, tellChange, tellColors, tellGaps, tellHeard, tellPage, tellRemarks, underneath, when, whole } from './tell.ts';
import { lettersOf } from './web/acts.ts';
import type { Remark } from './web/talk.ts';
import { lookUp as valueFor } from './track.ts';
import { crossingsOf } from './transitions.ts';
import type { Job, Member, Place, Workshop } from './workshop.ts';

export const INSTRUCTIONS = `Jatraa is a motion design studio that you work with tools. A film is data: layers, keys, effects, sounds. Whatever you edit appears at once in the timeline and the preview of the person, if they have the app open.

You cannot watch the film, so ask for evidence: look gives pictures, measure gives numbers, check finds faults and tries what you claim.

Order of work: film (what is there), library "start" (the edit language; read it before your first edit), library "procedure" (from an idea to a finished film). Then plan, values and markers; stills; motion; sound; look and measure after each step; check; export. Footage is cut on tracks: library "cutting". Websites and interfaces: library "web-pages".

Times are milliseconds, "1.5s", "36f" or a marker such as "drop+200". Positions are film pixels from the middle of the frame, x to the right, y down.

Put changes that belong together into one edit call, with "what" in words a person understands: each call is one step that can be taken back. Edit answers where the layers are now: read it, it saves a picture.

The person can change the film while you work. What they do, say and ask for comes with your next result under SINCE YOUR LAST CALL. Their word comes first, and what they moved stays moved. A REQUEST points at a moment or a place: do it with "for": its number, look at the result, then talk {"done": number, "say": "…"}. Layers they have locked are theirs.

Work on your own until the film is good. Ask only about taste, facts and brand, and never call a film finished before check has run over all of it.`;

const MOST_TEXT = 24_000;
const text = (value: string): Content[] => [{ type: 'text', text: value.length > MOST_TEXT ? `${value.slice(0, MOST_TEXT)}\n… cut here. Ask for less at a time: fewer layers, or a shorter stretch` : value }];
/** Claude Code lets tools run for many minutes; other clients often stop them after one. */
const patience = (guest: Guest) => (/claude code/i.test(guest.name) ? 600 : 50);
const s = (ms: number) => `${Number((ms / 1000).toFixed(2))} s`;

/** One call of a tool, by one agent, on one film. */
class Call {
  readonly workshop: Workshop;
  readonly member: Member;
  readonly signal: AbortSignal;
  constructor(workshop: Workshop, member: Member, signal: AbortSignal) { this.workshop = workshop; this.member = member; this.signal = signal; }

  get place(): Place { return this.workshop.placeOf(this.member); }
  get desk(): Desk { return this.place.desk; }
  get rig(): Rig { return this.place.rig; }
  get film(): Film { return this.desk.film; }
  get guest(): Guest { void this.place; return this.member.guest!; }

  time(value: unknown, what: string, film = this.film): number { return Math.max(0, Math.min(film.length, readTime(film, value, what))); }
  /** A stretch of the film; the whole of it when nothing is given. */
  span(from: unknown, to: unknown, film = this.film): [number, number] {
    const [a, b] = [from === undefined ? 0 : this.time(from, 'from', film), to === undefined ? film.length : this.time(to, 'to', film)];
    if (b <= a) throw new EditError(`from (${a} ms) has to lie before to (${b} ms)`);
    return [a, b];
  }
  /** Every frame of a stretch, or fewer when there are too many. */
  frames(from: number, to: number, most: number): number[] {
    const frame = 1000 / this.film.fps;
    const step = Math.max(1, Math.ceil((to - from) / frame / most)) * frame;
    const times: number[] = [];
    for (let n = Math.round(from / step); n * step <= Math.min(to, this.film.length - frame) + 0.01; n++) times.push(Number((n * step).toFixed(3)));
    return times.length ? times : [from];
  }
  layers(ids: string[] | undefined, film = this.film): Layer[] {
    const all = new Map([...walk(film.layers)].map(({ layer }) => [layer.id, layer]));
    return (ids ?? []).map((id) => { const layer = all.get(id); if (!layer) throw new EditError(`There is no layer "${id}". There are ${[...all.keys()].slice(0, 40).join(', ') || 'none yet'}`); return layer; });
  }
  /** Shows the person what is being looked at. */
  during<T>(doing: string, looking: Looking | null, work: () => Promise<T>): Promise<T> { return this.desk.during(this.guest, doing, looking, work); }

  async picture(what: string, params: LookParams, film = this.film): Promise<Content> {
    const shot = await this.rig.shoot('look', params, { film, signal: this.signal });
    this.desk.looked(this.guest, what, this.rig.keep(shot));
    return { type: 'image', data: shot.body.toString('base64'), mimeType: shot.type };
  }
  /** The same moment with and without a change. */
  async compare(before: Film, T: number, film = this.film): Promise<Content[]> {
    const { share, picture } = await this.rig.ask<{ share: number; picture: string }>('compare', { before, T }, { film, signal: this.signal });
    this.desk.looked(this.guest, `Compared ${s(T)} before and after`, this.rig.keep({ type: 'image/webp', body: Buffer.from(picture, 'base64') }));
    return [{ type: 'image', data: picture, mimeType: 'image/webp' }, ...text(share ? `${(share * 100).toFixed(share < 0.01 ? 2 : 0)}% of the picture differs at ${when(T, film.fps)}` : `The picture at ${when(T, film.fps)} is the same as before`)];
  }
  /** What could not be drawn since the film was loaded, and what went wrong in pages that could. */
  async faults(film = this.film): Promise<string[]> {
    const { problems, remarks } = await this.rig.ask<{ problems: Record<string, string>; remarks: Record<string, Remark[]> }>('problems', {}, { film, signal: this.signal });
    const broken = Object.entries(problems).map(([key, why]) => `  ${key}: ${why}`);
    const said = Object.entries(remarks).flatMap(([id, list]) => tellRemarks(list, isWebsite([...walk(film.layers)].find(({ layer }) => layer.id === id)?.layer)).map((line) => `  ${id}, ${line}`));
    return [...(broken.length ? ['CANNOT BE DRAWN', ...broken.slice(0, 6)] : []), ...(said.length ? ['WENT WRONG IN A PAGE', ...said.slice(0, 8)] : [])];
  }
}

// Times and pictures around what was changed

/** Start and end of every layer in film time, cut to those around it, and how the time inside it lies in the film. */
interface Life { start: number; end: number; inside: string[]; inner: Inner }
function lives(film: Film): Map<string, Life> {
  const all = new Map<string, Life>();
  for (const { layer, parent } of walk(film.layers)) {
    const up = parent && all.get(parent.id)!;
    const inner = innerOf(up ? up.inner : filmTime(film.length), layer);
    all.set(layer.id, { start: inner.open[0], end: inner.open[1], inside: up ? [...up.inside, parent.id] : [], inner });
  }
  return all;
}

/** A moment when a layer has arrived and is still there. */
function atRest(film: Film, id: string, all = lives(film)): number {
  const { start, end, inside } = all.get(id)!;
  const own = new Set([id, ...inside]);
  const landed = happenings(film).filter((h) => own.has(h.layer) && (h.kind === 'lands' || h.kind === 'parts done') && h.T >= start - 1 && h.T < start + (end - start) * 0.6).map((h) => h.T);
  const frame = 1000 / film.fps;
  const T = Math.max(start, ...landed) + frame / 2;
  return Number((Math.floor(Math.min(T, Math.max(start, end - frame)) / frame + 1e-6) * frame).toFixed(3));
}

/** Where changed layers are now, measured at as few moments as possible. */
async function whereNow(call: Call, ids: string[]): Promise<string[]> {
  const { film } = call;
  const all = lives(film);
  // Footage on a track that was not moved in the frame fills it: when it is seen says more than where.
  const fills = (layer: Layer) => isTrack(layer) || (['video', 'image'].includes(layer.type) && all.get(layer.id)!.inside.length && !['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotation', 'pin', 'along'].some((name) => layer[name] !== undefined));
  // What is done in a page has no place of its own. The page is played past it, so that it can say what did not work.
  const done = ids.filter((id) => call.layers([id])[0]!.type === 'act').map((id) => all.get(id)!.end);
  if (done.length) await call.rig.ask('seen', { T: Math.min(film.length - 1000 / film.fps, Math.max(...done) + 1000 / film.fps) }, { film, signal: call.signal });
  const keys = ids.flatMap((id) => { const [layer] = call.layers([id]) as [Layer]; return layer.type === 'act' && layer.do === 'type' ? [`  ${id} strikes its keys at ${lettersOf(layer).slice(0, 60).map(([t]) => Math.round(all.get(id)!.inner.film(t))).join(' ')} ms`] : []; });
  const seen = ids.filter((id) => { const layer = call.layers([id])[0]!; const life = all.get(id)!; return !['sound', 'camera', 'adjust', 'act', 'pointer'].includes(layer.type) && !fills(layer) && !layer.hidden && life.end > life.start; });
  const [shown, more] = [seen.slice(0, 16), seen.slice(16)];
  if (!shown.length) return keys;
  const left = new Map(shown.map((id) => [id, atRest(film, id, all)]));
  const lines: string[] = [];
  for (let round = 0; round < 3 && left.size; round++) {
    const T = Math.max(...left.values());
    const seen = whole(await call.rig.ask<Seen[]>('seen', { T, covers: true }, { film, signal: call.signal }));
    const here = seen.filter((w) => left.has(w.id));
    if (here.length) lines.push(`At ${when(T, film.fps)}`, ...here.map((w) => `  ${tellBox(w, film)}`));
    for (const w of here) left.delete(w.id);
    for (const [id, own] of left) if (own === T) {
      left.delete(id); // not there, although it should be: check tells why
      const layer = call.layers([id])[0]!;
      if (layer.type === 'element') lines.push(`  ${id} is not in its page at ${when(T, film.fps)}: nothing there fits ${String(layer.select ?? '')}. measure "page" lists what does`);
    }
  }
  if (more.length) lines.push(`  and ${more.length} more, not measured here: ${more.slice(0, 40).join(', ')}${more.length > 40 ? ', …' : ''}. measure "layers" tells where they are`);
  return [...lines, ...keys];
}

/** What is in the web pages of a moment. */
async function pagesAt(call: Call, T: number, ids?: string[], within?: string): Promise<PageThen[]> {
  const { film } = call;
  const all = [...walk(film.layers)].map(({ layer }) => layer).filter((layer) => layer.type === 'web');
  if (!all.length) throw new EditError('There is no web page in this film. library "web-pages" tells how to make one');
  const other = ids?.find((id) => !all.some((layer) => layer.id === id));
  if (other) throw new EditError(`${other} is no web page. There ${all.length === 1 ? 'is' : 'are'} ${all.map((layer) => layer.id).join(', ')}`);
  const pages = await call.rig.ask<PageThen[]>('page', { T, layers: ids ?? all.filter((layer) => !layer.hidden).map((layer) => layer.id), within }, { film, signal: call.signal });
  if (!pages.length) { const alive = lives(film); throw new EditError(`No web page is in the film at ${T} ms. ${all.map(({ id }) => `${id} is there from ${Math.round(alive.get(id)!.start)} to ${Math.round(alive.get(id)!.end)}`).join(', ')}`); }
  return pages;
}

/** Turns {"frame": what, "at": …} into a movement of the film's camera that ends with it in the middle, so large that it fills its share of the picture. */
async function framed(call: Call, film: Film, edit: Edit): Promise<Edit> {
  const { frame, in: inside, at = 0, length = 900, fill = 0.7, ease, ...other } = edit as { frame: unknown; in?: string; at?: unknown; length?: unknown; fill?: unknown; ease?: string };
  if (typeof frame !== 'string' || Object.keys(other).length || !(Number(fill) > 0 && Number(fill) <= 2)) throw new EditError('frame takes the id of a layer, a part of a page such as "#invoice", or "film" for the whole picture: {"frame": "title", "at": 2400, "length": 900, "fill": 0.7}. fill is the share of the picture it fills');
  const [begin, long] = [call.time(at, 'at', film), readTime(film, length, 'length')];
  let to = { zoom: 1, x: 0, y: 0 };
  if (frame !== 'film') {
    const T = Math.min(film.length - 1000 / film.fps, begin + long);
    // Without the camera, everything is where the camera would have to go.
    let bare: Film = { ...film, layers: film.layers.filter((l) => l.type !== 'camera') };
    let id = frame;
    if (![...walk(film.layers)].some(({ layer }) => layer.id === frame)) {
      const pages = [...walk(film.layers)].map(({ layer }) => layer).filter((l) => l.type === 'web' && (inside === undefined || l.id === inside));
      if (pages.length !== 1) throw new EditError(`There is no layer "${frame}"${pages.length ? `. If it is a part of a page, say in which with "in": ${pages.map((p) => p.id).join(', ')}` : ''}`);
      id = 'framed-part';
      bare = applyEdits(bare, [{ add: { id, type: 'element', select: frame }, in: pages[0]!.id }]).film;
    }
    const seen = whole(await call.rig.ask<Seen[]>('seen', { T }, { film: bare, signal: call.signal })).find((w) => w.id === id);
    if (!seen || !(seen.box.right > seen.box.left && seen.box.bottom > seen.box.top)) throw new EditError(`"${frame}" is not in the picture at ${Math.round(T)} ms, when the camera would arrive`);
    to = standFor(seen.box, film, Number(fill));
  }
  const camera = film.layers.find((l) => l.type === 'camera' && !l.hidden);
  const frameLong = 1000 / film.fps;
  if (long > 0) return { move: 'aim', ...to, at: begin, length: long, ...(ease ? { ease } : {}) };
  // Without a length it is a cut, or how the film begins.
  if (begin >= frameLong) return { move: 'aim', ...to, at: begin - frameLong, length: frameLong, ease: 'hold' };
  return camera ? { set: camera.id, ...to } : { add: { type: 'camera', ...to } };
}

/** Turns {"fit": id, "width": n} into a size or a scale, and {"frame": …} into a movement of the camera, which only the camera can find out. */
async function fitted(call: Call, edits: Edit[]): Promise<{ edits: Edit[]; notes: string[] }> {
  const notes: string[] = [];
  const done: Edit[] = [];
  for (const edit of edits) {
    if (typeof edit === 'object' && edit !== null && 'frame' in edit) {
      const made = await framed(call, done.length ? applyEdits(call.film, done).film : call.film, edit);
      done.push(made);
      notes.push(`The camera frames ${String((edit as { frame: unknown }).frame)} with ${['zoom', 'x', 'y'].map((name) => `${name} ${String((made.add as object | undefined ?? made)[name as never])}`).join(', ')}`);
      continue;
    }
    if (typeof edit !== 'object' || edit === null || !('fit' in edit)) { done.push(edit); continue; }
    const { fit, width, height, ...other } = edit as { fit: string; width?: number; height?: number };
    if (Object.keys(other).length || (!(Number(width) > 0) && !(Number(height) > 0))) throw new EditError('fit takes width, height or both, in film pixels: {"fit": "title", "width": 1400}');
    let film = done.length ? applyEdits(call.film, done).film : call.film;
    const [layer] = call.layers([fit], film) as [Layer];
    const name = layer.type === 'text' ? 'size' : 'scale';
    const now = layer[name] ?? (name === 'size' ? 120 : 1);
    if (typeof now !== 'number') throw new EditError(`${fit}.${name} moves, so it cannot be fitted. Set its keys yourself`);
    const T = atRest(film, fit);
    let value = now;
    for (let round = 0; round < 6; round++) {
      const seen = whole(await call.rig.ask<Seen[]>('seen', { T }, { film, signal: call.signal })).find((w) => w.id === fit);
      if (!seen) throw new EditError(`${fit} cannot be seen at ${T} ms, so it cannot be measured`);
      const [w, h] = [seen.box.right - seen.box.left, seen.box.bottom - seen.box.top];
      const k = Math.min(width ? width / w : Infinity, height ? height / h : Infinity);
      if (k >= 1 && k < 1.004) break;
      value = Number((value * k * (round > 2 ? 0.995 : 1)).toFixed(name === 'size' ? 2 : 5));
      ({ film } = applyEdits(film, [{ set: fit, [name]: value }]));
    }
    done.push({ set: fit, [name]: value });
    notes.push(`${fit}.${name} went from ${now} to ${value} so that it fits`);
  }
  return { edits: done, notes };
}

function listOf(edits: unknown): Edit[] {
  let list = edits;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch (error) { throw new EditError(`edits is not proper JSON: ${(error as Error).message}`); } }
  return (Array.isArray(list) ? list : [list]) as Edit[];
}

// Words for people and agents

const claim = (o: Outcome) => `  ${o.ok ? 'holds ' : 'FAILS '} ${o.that}: ${o.say}`;
function finding(f: Finding, fps: number): string {
  const at = f.at === undefined ? '' : ` ${when(f.at, fps)}${f.until !== undefined && f.until - f.at > 40 ? ` to ${s(f.until)}` : ''}`;
  return `${f.level.toUpperCase()} ${f.rule}${at}: ${f.say}${f.fix ? `. ${f.fix}` : ''}`;
}
function jobLine(job: Job, folder: string): string {
  if (job.state === 'done') { const r = job.report!; return `Export ${job.id} is ready: ${join(folder, r.file)}\n${r.width}×${r.height}, ${Number(r.fps.toFixed(3))} frames a second, ${s(r.seconds * 1000)}, ${(r.bytes / 1e6).toFixed(1)} MB${r.sound ? `, ${r.sound.lufs} LUFS, peak ${r.sound.peak} dB` : ', without sound'}. It took ${s(r.took * 1000)}${r.notes.length ? `\n${r.notes.join('\n')}` : ''}`; }
  if (job.state === 'failed') return `Export ${job.id} failed: ${job.error}`;
  if (job.state === 'stopped') return `Export ${job.id} was stopped`;
  return `Export ${job.id} is ${job.state === 'waiting' ? 'waiting for its turn' : `at ${job.done} of ${job.total}: ${job.text}`}. You can go on working; ask again with {"job": ${job.id}}`;
}
const stepLine = (e: Step) => `  ${e.id}  ${e.agent ? e.who : e.who === 'You' ? 'the person' : e.who}${e.undone ? '  (taken back)' : ''}  ${e.what}${e.lines.length ? `: ${e.lines.slice(0, 4).join('; ')}${e.lines.length > 4 ? '; …' : ''}` : ''}`;
const paletteText = ({ roles, notes }: Palette) => `${Object.entries(roles).map(([role, color]) => `  ${role.padEnd(9)}${color}  ${nameOf(color)}`).join('\n')}${notes.length ? `\nMind: ${notes.join('; ')}` : ''}\nTo use it: {"film": {"values": ${JSON.stringify(roles)}}}, then "$accent" and so on as colours.`;

/** A film with nothing in it but one file, for looking at it. */
function aloneOf(media: Media): Film {
  const { width = 1000, height = 1000 } = media;
  const k = Math.min(1, 1920 / Math.max(width, height));
  return { ...newFilm('media', { width: Math.max(16, Math.round(width * k)), height: Math.max(16, Math.round(height * k)), length: media.length ?? 1000, fps: media.fps ?? 30, background: '#808080' }), media: [media], layers: [{ id: 'it', type: media.kind as 'image' | 'video', src: media.id, width: Math.round(width * k), height: Math.round(height * k), fit: 'fill' }] };
}

/** The picture of what a person points at, and what lies there. */
async function pointed(call: Call, { id, about }: Say): Promise<Content[]> {
  if (!about) return [];
  const { film } = call;
  if (about.files?.length) {
    const [part] = about.files as [Part];
    const media = film.media?.find((m) => m.id === part.id);
    if (media?.kind !== 'video' && media?.kind !== 'image') return [];
    const [from, to] = [part.from ?? 0, part.to ?? media.length ?? 0];
    try {
      const shot = await call.rig.shoot('look', { mode: 'frames', times: media.kind === 'image' ? [0] : [from, (from + to) / 2, Math.max(from, to - 1000 / (media.fps ?? 30))], width: media.kind === 'image' ? 768 : undefined } satisfies LookParams, { film: aloneOf(media), signal: call.signal });
      return [...text(`Request ${id}, ${partInWords(part)}${media.kind === 'video' ? ': its first picture, the middle and the last' : ''}`), { type: 'image', data: shot.body.toString('base64'), mimeType: shot.type }];
    } catch { return []; }
  }
  if (about.T === undefined && !about.region && !about.path && !about.layers) return [];
  const T = Math.min(about.T ?? (about.layers ? atRest(film, about.layers.find((l) => lives(film).has(l)) ?? film.layers[0]?.id ?? '') : call.desk.focus.T), film.length - 1000 / film.fps);
  try {
    const shot = await call.rig.shoot('look', { mode: 'frames', times: [T], width: 768, mark: { region: about.region, path: about.path } } satisfies LookParams, { film, signal: call.signal });
    const lines = [`Request ${id}, at ${when(T, film.fps)}`];
    if (about.region) { const there = underneath(await call.rig.ask<Seen[]>('seen', { T }, { film, signal: call.signal }), about.region, film); lines.push(there.length ? `In the marked area, the topmost first:\n${there.slice(0, 8).map((w) => `  ${tellBox(w, film)}`).join('\n')}` : 'There is no layer in the marked area'); }
    return [...text(lines.join('\n')), { type: 'image', data: shot.body.toString('base64'), mimeType: shot.type }];
  } catch { return []; } // the words are enough to work with
}

/** The files a person looks through or has picked. */
function filesInWords({ files = [] }: Focus): string {
  if (!files.length) return '';
  const [one] = files as [Part];
  if (one.T === undefined) return `. Picked among the files: ${files.map(partInWords).join('; ')}`;
  return `. They look through the file ${one.id}, at ${s(one.T)} of it${one.from === undefined && one.to === undefined ? '' : `, and have marked ${partInWords(one).slice(one.id.length + 2)}`}`;
}

async function filmReport(call: Call, { from, to, depth }: { from?: unknown; to?: unknown; depth?: number } = {}): Promise<string> {
  const { film, desk, guest } = call;
  const range = { ...(from === undefined ? {} : { from: call.time(from, 'from') }), ...(to === undefined ? {} : { to: call.time(to, 'to') }), ...(depth === undefined ? {} : { depth }) };
  const others = desk.guests.filter((g) => g !== guest).map((g) => `${g.name}${g.doing ? `, ${g.doing}` : ''}`);
  const plan = film.plan && Object.keys(film.plan).length ? JSON.stringify(film.plan, null, 1) : '';
  const lines = outline(film, range);
  const recent = desk.log.filter((e): e is Step => e.kind === 'step').slice(-3);
  return [
    ...summary(film, call.place.folder), '',
    ...(lines.length ? ['Layers, back to front, with their times in the film', ...lines.map((l) => `  ${l}`)] : [film.layers.length ? 'No layer in this stretch' : 'There are no layers yet. library {"about": "start"} is the edit language, library {"about": "procedure"} the way from an idea to a finished film.']),
    ...(plan ? ['', `Plan: ${plan.length > 5000 ? `${plan.slice(0, 5000)}…` : plan}`] : []),
    ...(desk.requests.length ? ['', 'Open requests of the person', ...desk.requests.map((r) => `  ${r.id}${r.about ? ` ${desk.whereabouts(r.about)}` : ''}: ${r.text}${r.task === 'doing' ? ` (${r.taken} is on it)` : ''}`)] : []),
    ...(recent.length ? ['', 'Latest steps', ...recent.map(stepLine)] : []),
    ...(others.length ? ['', `Also in this film: ${others.join('; ')}`] : []),
    ...(call.workshop.shared && call.workshop.shown === call.place ? ['', `The person has it open, at ${when(desk.focus.T, film.fps)}${desk.focus.layers.length ? ` with ${desk.focus.layers.join(', ')} selected` : ''}${filesInWords(desk.focus)}`] : []),
  ].join('\n');
}

// The tools

interface Tool<S extends z.ZodRawShape> { description: string; does: Does; input: S; run(call: Call, input: z.infer<z.ZodObject<S>>): Promise<Content[]> }
const tool = <S extends z.ZodRawShape>(definition: Tool<S>) => definition;
const time = z.union([z.number(), z.string()]);
const ids = z.array(z.string()).min(1);
const region = z.array(z.number()).length(4);
const span = { from: time.optional(), to: time.optional() };

export const TOOLS = {
  film: tool({
    does: 'changes',
    description: 'What is there: size, length, values, markers, media, all layers with their times, the plan, open requests, who else is here. With layers: these in full, as JSON that edit takes back. open, create and list change or show which film you work on.',
    input: {
      open: z.string().optional().describe('Folder or name of a film'),
      create: z.object({ name: z.string(), width: z.number().int().optional(), height: z.number().int().optional(), fps: z.number().optional(), length: time.optional(), background: z.string().optional(), folder: z.string().optional().describe('Where to put it. Usually left out: it goes to the person’s films') }).optional(),
      list: z.boolean().optional().describe('All known films'),
      layers: ids.optional(), ...span, depth: z.number().int().min(1).optional().describe('How deep to show groups'),
    },
    async run(call, { open, create, list, layers, from, to, depth }) {
      const { workshop, member } = call;
      if (list) { const films = workshop.films(); return text(films.length ? `Films, the latest first\n${films.slice(0, 40).map((f) => `  “${f.name}”  ${f.missing ? 'its folder is gone' : `${f.width}×${f.height}, ${s(f.length)}`}  ${f.folder}`).join('\n')}` : 'There is no film yet. Make one with {"create": {"name": "…"}}'); }
      if (open !== undefined || create) {
        const place = create ? await workshop.create({ ...create, length: create.length === undefined ? undefined : readTime(newFilm('', { fps: create.fps ?? 30 }), create.length, 'length') }, member.cwd) : await workshop.open(workshop.find(open!, member.cwd));
        workshop.enter(member, place);
        workshop.present(member, place);
      }
      if (layers) return text(call.layers(layers).map((layer) => writeLayer(layer, true)).join('\n'));
      return text(await filmReport(call, { from, to, depth }));
    },
  }),

  edit: tool({
    does: 'fetches',
    description: `Changes the film: a list of edits that all work or change nothing, kept as one step. The person sees it at once. library "start" explains the language; in short:
{"add": {"id": "title", "type": "text", "text": "Hello", "size": 160, "y": -40}}  {"set": "title", "fill": "$accent", "opacity": [[0, 0], [300, 1]]}
{"key": "title.x", "at": 500, "v": 40, "ease": "settle"}  {"move": "rise", "on": "title"}  {"look": "warm print"}  {"pixel": "waterfall"}  {"land": "title", "on": "drop"}
{"film": {"length": 8000, "values": {"accent": "#e2472b"}}}  {"mark": "drop", "at": 3500}  {"remove": "title"}  {"fit": "title", "width": 1400}
{"frame": "title", "at": 2000, "length": 900}  the camera goes there, also to a part of a page (".cta") or back to the whole ("film")  {"set": "page", "html": {"replace": "old words", "with": "new"}}  changes a part of a long text
Footage on tracks: {"clip": "interview", "from": "12s", "to": "16s"}  {"trim": "interview", "to": 3600, "ripple": true}  {"cut": [2000, 2400]}  {"transition": "street", "type": "dissolve", "length": 500}  and roll, slip, slide, close, speed, freeze: library "tracks".
Also unkey, order, shift, trim, stagger, retime, copy, rename, group, ungroup, split, draw, undraw, unmark.
Answers with what changed, where the layers are now, and what cannot be drawn.`,
    input: {
      edits: z.union([z.array(z.record(z.string(), z.unknown())), z.string()]).describe('The list of edits'),
      what: z.string().max(120).optional().describe('What this step does, in words for a person: "Title lands on the drop"'),
      see: z.union([z.boolean(), time, z.array(time).min(1).max(12)]).optional().describe('true: pictures of the changed part. A time: that moment before and after. A list of times: these moments'),
      for: z.number().int().optional().describe('Number of the request this belongs to'),
      dry: z.boolean().optional().describe('Only try it'),
    },
    async run(call, { edits, what, see, for: task, dry }) {
      const { desk, guest } = call;
      const before = call.film;
      const wanted = await fitted(call, listOf(edits));
      const { step, notes, touched, film, lines } = desk.edit(guest, wanted.edits, { what, task, dry });
      const said = [...wanted.notes, ...notes].map((note) => `Note: ${note}`);
      if (dry) return text([lines.length ? 'It would work and change:' : 'It would work, but change nothing', ...lines.map((l) => `  ${l}`), ...said].join('\n'));
      if (!step) return text(['Nothing changed: the film was like that already', ...said].join('\n'));
      return call.during(`${step.what}`, null, async () => {
        const [places, faults, clips] = [await whereNow(call, touched), await call.faults(), clipsAround(film, touched, before)];
        const out = text([`Step ${step.id}: ${step.what}`, ...lines.map((l) => `  ${l}`), ...said, ...faults, ...(clips.length ? [`The clips around it now, the film lasting ${film.length} ms`, ...clips.map((l) => `  ${l}`)] : []), ...places].join('\n'));
        if (see === undefined || see === false) return out;
        if (see !== true && (!Array.isArray(see) || see.length < 2)) return [...out, ...(await call.compare(before, call.time([see].flat()[0]!, 'see', film), film))];
        const all = lives(film);
        const own = touched.flatMap((id) => all.get(id) ?? []);
        const [from, to] = own.length ? [Math.min(...own.map((l) => l.start)), Math.max(...own.map((l) => l.end))] : [0, film.length];
        const last = film.length - 1000 / film.fps;
        // Of a transition the way from one clip to the other says most.
        const passing = step.changes.length && step.changes.every((c) => c.kind === 'set' && (c.name === 'transition' || c.name === 'ending')) ? crossingsOf(film).find(({ joint: { a, b }, track }) => track.track === 'picture' && (touched.includes(b?.id ?? '') || (!b && touched.includes(a!.id)))) : undefined;
        const times = see === true ? passing ? [0.02, 0.3, 0.5, 0.7, 0.98].map((p) => Math.min(last, passing.from + (passing.to - passing.from) * p)) : moments(film, from, Math.max(to, from + 1), 4) : [...new Set(see.map((t) => Math.min(last, call.time(t, 'see', film))))].sort((a, b) => a - b);
        return [...out, await call.during(`${step.what}`, { from: times[0]!, to: times.at(-1)! }, () => call.picture(`Looked at ${times.length} moments after step ${step.id}`, { mode: 'frames', times }, film)), ...text(times.map((T) => `${when(T, film.fps)}  ${around(film, T, 80, times)}`).join('\n'))];
      });
    },
  }),

  look: tool({
    does: 'reads',
    description: `Pictures of the film. Without a time: a sheet of the moments that matter. at: one moment large, or a list. from and to: that stretch.
as "onion": several moments in one frame; "trail": the way layers travel, a dot for each frame; "slice": one line of the picture over time, where a moving edge draws its easing curve; "before": a moment without and with a step; "scopes": waveform, parade, vectorscope and histogram of a moment, or of up to four next to each other, to match shots.
around follows a layer closely, region shows a part, only draws just these layers, show adds boxes, the safe area or a grid with coordinates; "elements" numbers what is in the web pages of one moment and lists what finds each. reveal shows on which part of the picture an effect with a mask or a picked colour works.`,
    input: {
      at: z.union([time, z.array(time).min(1).max(30)]).optional(), ...span, count: z.number().int().min(1).max(30).optional().describe('How many moments'),
      as: z.enum(['frames', 'onion', 'trail', 'slice', 'before', 'scopes']).optional(),
      layers: ids.optional().describe('For trail and onion: which layers'), only: ids.optional(), around: z.string().optional(),
      region: region.optional().describe('x, y, width, height; x and y are its top left corner, from the middle of the frame as the camera shows it'),
      show: z.array(z.enum(['boxes', 'safe', 'grid', 'elements'])).optional(), reveal: z.string().optional().describe('An effect, such as "sky.grade": what it leaves alone turns grey'),
      blur: z.boolean().optional().describe('With motion blur, as the finished file has it. Without it stills are sharp'),
      line: z.array(z.number()).length(4).optional().describe('For slice: x1, y1, x2, y2. Usually across the middle'),
      step: z.number().int().optional().describe('For before: which step. Usually your last one'),
      width: z.number().int().min(200).max(2400).optional().describe('In pixels, of the whole picture. When that leaves less than 200 for each moment, of each'),
    },
    async run(call, { at, from, to, count, as = 'frames', layers, only, around: follow, region: part, show, reveal, blur, line, step, width }) {
      const { film, desk, guest } = call;
      call.layers([...(layers ?? []), ...(only ?? []), ...(follow ? [follow] : [])]);
      const given = at === undefined ? null : (Array.isArray(at) ? at : [at]).map((t) => call.time(t, 'at')).sort((a, b) => a - b);
      const last = film.length - 1000 / film.fps;
      if (as === 'before') {
        const own = step ?? desk.log.findLast((e) => e.kind === 'step' && e.who === guest.name && !e.undone)?.id;
        if (own === undefined) throw new EditError('You have made no step yet. Say which one with "step"');
        const { layers: touched } = desk.log.find((e): e is Step => e.id === own && e.kind === 'step') ?? { layers: [] };
        const alive = lives(film);
        const T = given?.[0] ?? (touched.find((id) => alive.has(id)) ? atRest(film, touched.find((id) => alive.has(id))!) : film.length / 2);
        return call.during(`comparing with the film before step ${own}`, { from: T, to: T }, () => call.compare(desk.before(own), Math.min(T, last)));
      }
      if (reveal !== undefined) {
        const [layer] = call.layers([reveal.split('.')[0]!]) as [Layer];
        if (!layer.effects?.some((e) => (e.id ?? e.type) === reveal.slice(layer.id.length + 1))) throw new EditError(`${layer.id} has no effect "${reveal.slice(layer.id.length + 1)}".${layer.effects?.length ? ` It has ${layer.effects.map((e) => `${layer.id}.${e.id ?? e.type}`).join(', ')}` : ''}`);
      }
      const [a, b] = given ? [given[0]!, given.at(-1)!] : call.span(from, to);
      let times: number[];
      if (as === 'frames') times = given ?? moments(film, a, b, count ?? 9);
      else if (as === 'scopes') {
        times = given ?? (from === undefined && to === undefined ? [call.workshop.shown === call.place ? desk.focus.T : reveal ? atRest(film, reveal.split('.')[0]!) : film.length / 2] : moments(film, a, b, count ?? 3));
        if (times.length > 4) throw new EditError('Scopes of at most four moments fit next to each other');
      }
      else if (as === 'onion') { const frame = 1000 / film.fps; const n = count ?? 5; times = given && given.length > 1 ? given : given ? Array.from({ length: n }, (_, i) => Math.max(0, a + (i - (n - 1) / 2) * 2 * frame)) : Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1)); } else {
        if (given && given.length < 2) throw new EditError(`${as} shows a stretch of time: give from and to`);
        times = call.frames(a, b, as === 'trail' ? 240 : 400);
      }
      times = [...new Set(times.map((T) => Math.min(T, last)))];
      if (as === 'trail' && !layers) {
        const moving = new Set(happenings(film).filter((h) => h.T >= a && h.T <= b && ['lands', 'departs'].includes(h.kind) && /^(x|y|z|along|progress|scale|rotation)$/.test(h.what)).map((h) => h.layer));
        layers = [...moving].slice(0, 8);
        if (!layers.length) throw new EditError('Nothing travels in this stretch. Name the layers to follow with "layers"');
      }
      const of = follow ? ` of ${follow}` : layers ? ` of ${layers.join(', ')}` : '';
      const said = as === 'scopes' ? `Looked at the scopes${of} at ${times.map(s).join(', ')}` : as === 'frames' ? `Looked at ${times.length === 1 ? s(times[0]!) : `${times.length} moments from ${s(a)} to ${s(b)}`}${of}` : `Looked at the ${as === 'slice' ? 'line over time' : as}${of} from ${s(a)} to ${s(b)}`;
      return call.during(said.replace('Looked', 'looking'), { from: a, to: b, ...(layers ?? (follow ? [follow] : null) ? { layers: layers ?? [follow!] } : {}) }, async () => {
        const pages = show?.includes('elements') ? await pagesAt(call, times[0]!) : [];
        const tags = pages.flatMap(({ width: w, height: h, items }) => items.filter((item) => !item.away).map((item) => ({ box: item.box, wide: item.width * item.height > w * h * 0.6 }))).map(({ box, wide }, i) => ({ n: i + 1, box, wide }));
        const image = await call.picture(said, { mode: as, times, ...(tags.length && { tags: tags.filter((tag) => !tag.wide).map(({ n, box }) => ({ n, box })) }), width: width ?? (times.length === 1 ? 1024 : undefined), layers, only, around: follow, region: part as Region | undefined, line: line as LookParams['line'], boxes: show?.includes('boxes'), safe: show?.includes('safe'), grid: show?.includes('grid'), reveal, blur });
        const words = as === 'frames' || as === 'scopes' ? times.map((T) => { const near = around(film, T, 80, times); return `${when(T, film.fps)}${near ? `  ${near}` : ''}`; }).join('\n') : said;
        let next = 1;
        const inPages = pages.flatMap((page) => { const lines = tellPage(page, next); next += page.items.filter((item) => !item.away).length; return lines; });
        return [image, ...text([words, ...(pages.length ? ['In the pages, by the numbers in the picture; x and y are film pixels from the middle', ...inPages] : []), ...(await call.faults())].join('\n'))];
      });
    },
  }),

  measure: tool({
    does: 'reads',
    description: `Exact numbers, cheaper and more certain than pictures.
layers: where each is in the frame at a moment. page: what is in a web page then, with a selector for each part, its words, its place, and what can be clicked or typed into. motion: how layers move over a stretch, in words and numbers. values: every property at a moment, rules and values worked out. gaps: distances, paddings, what lines up. color: main colours, light, the levels on the scopes, casts, clipping, skin, colours at points. change: how much moves from frame to frame, still stretches, jumps. sound: loudness and mix of the film, or tempo, beats and hits of a sound.`,
    input: {
      what: z.enum(['layers', 'page', 'motion', 'values', 'gaps', 'color', 'change', 'sound']),
      at: time.optional(), ...span, layers: ids.optional().describe('Which ones. For sound: sound layers, or ids of media'),
      points: z.array(z.array(z.number()).length(2)).max(20).optional().describe('For color: [x, y] from the middle'), region: region.optional().describe('For color'),
      within: z.string().optional().describe('For page: a selector. Everything in that part of it'),
    },
    async run(call, { what, at, from, to, layers, points, region: part, within }) {
      const { film, rig, signal, desk, guest } = call;
      if (what !== 'sound') call.layers(layers);
      const last = film.length - 1000 / film.fps;
      const moment = () => Math.min(last, at !== undefined ? call.time(at, 'at') : layers ? atRest(film, layers[0]!) : call.workshop.shown === call.place ? desk.focus.T : film.length / 2);
      const [a, b] = ['motion', 'change', 'sound'].includes(what) ? call.span(from, to) : [moment(), moment()];
      const looked = (words: string, lines: string[]) => { desk.looked(guest, words); return text([words, ...lines].join('\n')); };
      return call.during(`measuring ${what === 'color' ? 'colours' : what}`, { from: a, to: b, ...(layers && what !== 'sound' ? { layers } : {}) }, async () => {
        switch (what) {
          case 'layers': {
            const seen = whole(await rig.ask<Seen[]>('seen', { T: a, covers: true }, { film, signal })).filter((w) => !layers || layers.includes(w.id));
            const missing = (layers ?? []).filter((id) => !seen.some((w) => w.id === id));
            return looked(`Layers at ${when(a, film.fps)}, back to front`, [...seen.slice(0, 80).map((w) => `  ${'  '.repeat(w.path.length)}${tellBox(w, film)}`), ...(missing.length ? [`Not in the picture then: ${missing.join(', ')}`] : [])]);
          }
          case 'page': {
            const pages = await pagesAt(call, a, layers, within);
            return looked(`In the ${pages.length > 1 ? 'pages' : 'page'} at ${when(a, film.fps)}. x and y are film pixels from the middle`, pages.flatMap((page) => tellPage(page)));
          }
          case 'gaps': {
            const seen = (await rig.ask<Seen[]>('seen', { T: a }, { film, signal })).filter((w) => (layers ? layers.includes(w.id) : w.type !== 'group' && w.type !== 'adjust' && w.opacity > 0.05 && (w.box.right - w.box.left) * (w.box.bottom - w.box.top) < film.width * film.height * 0.9)).slice(0, 14);
            if (!seen.length) throw new EditError(`Nothing to measure at ${a} ms`);
            return looked(`Distances at ${when(a, film.fps)}, in film pixels`, tellGaps(seen, film));
          }
          case 'motion': {
            const moving = layers ?? [...new Set(happenings(film).filter((h) => h.T >= a - 1 && h.T <= b + 1 && !['enters', 'leaves'].includes(h.kind)).map((h) => h.layer))].slice(0, 12);
            if (!moving.length) return looked(`From ${s(a)} to ${s(b)}`, ['Nothing moves by keys or units. measure change tells whether the picture moves at all']);
            const tracks = await rig.ask<Track[]>('tracks', { layers: moving, times: call.frames(a, b, 900) }, { film, signal });
            const units = call.layers(moving).filter((l) => l.units?.length).map((l) => l.id);
            return looked(`Motion from ${s(a)} to ${s(b)}. Times are film times`, [
              ...tracks.filter((t) => t.copy === 0).flatMap((t) => [`${t.id}${tracks.some((o) => o.id === t.id && o.copy) ? ' (the first copy)' : ''}`, ...describeTrack(t, film.fps).map((l) => `  ${l}`)]),
              ...moving.filter((id) => !tracks.some((t) => t.id === id)).map((id) => `${id} is not in the picture`),
              ...(units.length ? [`The letters, words or children of ${units.join(', ')} move by units; measure layers says how many have arrived, look around shows them`] : []),
            ]);
          }
          case 'values': {
            const values = await rig.ask<Record<string, Record<string, unknown>>>('values', { T: a, layers: layers ?? film.layers.map((l) => l.id).slice(0, 30) }, { film, signal });
            const lines = new Map([...walk(film.layers)].map(({ layer }) => [layer.id, layer]));
            // What travels on a line, or draws one, has to know where along it the corners lie.
            const corners = (id: string) => (['along', 'path'] as const).flatMap((name) => { const text = valueFor(film.values, lines.get(id)?.[name]); const path = typeof text === 'string' ? parsePath(text) : null; const stops = path?.length ? stopsOf(path) : []; return stops.length > 2 ? [`  ${id}.${name} is ${Math.round(rulerOf(path!).length)} px long; its points and the progress there: ${stops.slice(0, 60).map(({ x, y, share }) => `${Math.round(x)},${Math.round(y)} at ${Number(share.toFixed(4))}`).join('; ')}`] : []; });
            return looked(`Values at ${when(a, film.fps)}`, Object.entries(values).flatMap(([id, own]) => [`  ${id}  ${JSON.stringify(own)}`, ...corners(id)]));
          }
          case 'color': return looked(`Colours at ${when(a, film.fps)}`, tellColors(await rig.ask<Colors>('colors', { T: a, points, region: part }, { film, signal }), nameOf));
          case 'change': return looked(`Change from ${s(a)} to ${s(b)}, in each frame`, tellChange(await rig.ask('energy', { from: a, to: b }, { film, signal }), film.fps, [...new Set(film.layers.filter((l) => l.track === 'picture' && !l.hidden).flatMap((l) => (l.layers ?? []).map((c) => c.at ?? 0)))].filter((T) => T > a + 1 && T < b).sort((x, y) => x - y)));
          case 'sound': {
            const all = lives(film);
            const sounds = [...walk(film.layers)].map(({ layer }) => layer).filter((l) => l.type === 'sound');
            const lines: string[] = [];
            for (const id of layers ?? []) {
              const layer = sounds.find((l) => l.id === id);
              const media = film.media?.find((m) => m.id === (layer ? layer.src : id));
              if (!media || (media.kind !== 'sound' && !media.sound)) throw new EditError(`${id} is no sound layer with a file and no sound among the media. There are ${[...sounds.map((l) => l.id), ...(film.media ?? []).filter((m) => m.kind === 'sound' || m.sound).map((m) => m.id)].join(', ') || 'none'}`);
              const life = layer && all.get(id)!;
              /** When a moment of the file is heard in the film. */
              const heardAt = life && ((ms: number) => { const [T, until] = life.inner.span(ms, ms + 1); return until > T && T >= life.start - 1 && T <= life.end ? T : null; });
              lines.push(...tellHeard(id, await rig.heard(media.id), heardAt, life?.start));
            }
            if (layers) return looked('Sound', lines);
            if (!rig.hasSound) return looked('Sound', ['The film has none. library "sound" says how to add some']);
            const mix = rig.sound(film);
            const [loudness, apart] = [await mix.loudness(), await mix.apart()];
            const gain = rig.gainOf(film, loudness.lufs);
            const goal = film.loudness ?? LOUDNESS;
            // Short loud hits are held back in a file, and then it stays below what was asked for.
            const ready = film.loudness !== null && Number.isFinite(loudness.lufs) && loudness.peak + gain > CEILING && film.length < 300_000 ? (await mix.finished(10 ** (gain / 20), 10 ** (CEILING / 20))).lufs : null;
            const part = from !== undefined || to !== undefined ? await mix.stretch(a, b) : null;
            const level = (T: number) => loudness.short[Math.max(0, Math.min(loudness.short.length - 1, Math.round(T / 100)))] ?? -120;
            /** How far a hit stands out from what is heard before it. */
            const standsOut = (T: number) => { const now = Math.max(level(T), level(T + 100), level(T + 200)); const before = Math.min(level(T - 300), level(T - 400), level(T - 500)); return now < -70 ? '' : T < 500 || before < -70 ? `, ${now.toFixed(1)} LUFS there, out of silence` : `, ${now.toFixed(1)} LUFS there, ${Math.abs(now - before).toFixed(1)} dB ${now >= before ? 'over' : 'under'} what is before it`; };
            const tracks = film.layers.filter((l) => l.track === 'sound' && !l.hidden);
            const heardFrom = new Map(placeSounds(film).map((p) => [p.id, p]));
            return looked('Sound of the film, as it is mixed now', [
              `  ${loudness.lufs.toFixed(1)} LUFS, peak ${loudness.peak.toFixed(1)} dB. ${film.loudness === null ? 'A file keeps it like this' : `In a file it is ${ready !== null && ready < goal - 0.7 ? `${ready.toFixed(1)} LUFS and not ${goal}, as its loudest hits leave no more room` : `${goal} LUFS`}: ${gain > 0 ? '+' : ''}${gain.toFixed(1)} dB${Math.abs(gain) > 9 ? '. If it is meant to be this quiet, say so: {"film": {"loudness": -20}}, or null to leave it as mixed' : ''}`}`,
              ...(tracks.length ? tracks.map((t) => { const own = apart.get(t.id); return `  ${t.id}  ${own && Number.isFinite(own.lufs) ? `${own.lufs.toFixed(1)} LUFS, peak ${own.peak.toFixed(1)} dB` : 'nothing is heard'}${typeof t.gain === 'number' ? `, turned by ${t.gain} dB` : ''}${t.effects?.length ? `  ${t.effects.map((e) => e.type).join(', ')}` : ''}`; }) : []),
              ...(part ? [`  From ${Math.round(a)} to ${Math.round(b)} ms it is ${Number.isFinite(part.lufs) ? `${part.lufs.toFixed(1)} LUFS` : 'silent, or too short to say'}`, `  ${Math.round(a)} ms ${spark(part.short.map((v) => Math.max(-60, v)), 72, Math.max(-59, ...part.short), -60)} ${Math.round(b)} ms, a step for each ${part.short.length > 72 ? `${Math.round((b - a) / 72)} ms` : '100 ms'}`] : [`  0 ms ${spark(loudness.short.map((v) => Math.max(-60, v)), 72, Math.max(-59, ...loudness.short), -60)} ${film.length} ms`]),
              ...sounds.map((l) => { const { from: start, to: end } = heardFrom.get(l.id) ?? { from: all.get(l.id)!.start, to: all.get(l.id)!.end }; return `  ${l.id}  ${l.src ? String(l.src) : String(l.make)}  ${typeof l.lands === 'number' && l.lands >= 0 ? `lands at ${l.lands}${standsOut(all.get(all.get(l.id)!.inside.at(-1) ?? '')?.inner.film(l.lands) ?? l.lands)}` : `${Math.round(start)} to ${Math.round(end)}`}  ${typeof l.gain === 'number' ? `${l.gain} dB` : 'its own level'}${l.role ? `  ${String(l.role)}` : ''}`; }),
              ...((film.media ?? []).some((m) => m.kind === 'sound') ? ['With "layers": [id] it tells tempo, beats and hits of one sound'] : []),
            ]);
          }
        }
      });
    },
  }),

  check: tool({
    does: 'changes',
    description: 'Plays every frame and finds faults: words cut off, hidden, too small, too pale or gone too soon; layers never seen; flashing; dead air; missing fonts and files; stiff or uniform motion; breaks of the brand. Also tries what you expect, such as "title.bottom < line.top - 20", on every frame of its stretch. What it finds but is as it should be, say with "meant". library "checking" tells more.',
    input: {
      ...span,
      expect: z.array(z.union([z.string(), z.object({ that: z.string(), at: time.optional(), ...span, within: z.number().optional().describe('How far off still counts') })])).max(60).optional(),
      keep: z.boolean().optional().describe('true keeps these expectations with the film and tries them every time, false forgets them'),
      meant: z.array(z.object({ rule: z.string().describe('As the finding calls it, such as "texts collide"'), layers: ids.optional(), why: z.string().max(200) })).max(40).optional().describe('Findings that are no faults here. Kept with the film, and left out from now on'),
    },
    async run(call, { from, to, expect = [], keep, meant }) {
      const { rig, signal, desk, guest } = call;
      if (meant?.length) {
        const no = meant.find((m) => NEVER_MEANT.includes(m.rule));
        if (no) throw new EditError(`"${no.rule}" is always a fault: ${no.rule === 'flashing' ? 'it can cause seizures' : 'something is missing or does not work'}`);
        for (const m of meant) call.layers(m.layers);
        const known = (Array.isArray(call.film.plan?.meant) ? call.film.plan.meant : []) as Meant[];
        const same = (a: Meant, b: Meant) => a.rule === b.rule && [...(a.layers ?? [])].sort().join() === [...(b.layers ?? [])].sort().join();
        desk.edit(guest, [{ film: { plan: { meant: [...known.filter((k) => !meant.some((m) => same(k, m))), ...meant] } } }], { what: `Says what is meant: ${meant.map((m) => `${m.rule}${m.layers ? ` of ${m.layers.join(' and ')}` : ''}`).join(', ')}`.slice(0, 120) });
      }
      const given = expect.map((e) => (typeof e === 'string' ? { that: e } : e));
      const kept = (Array.isArray(call.film.plan?.expect) ? call.film.plan.expect : []) as Array<{ that: string }>;
      const others = kept.filter((k) => !given.some((g) => g.that === k.that));
      if (keep === false && others.length < kept.length) desk.edit(guest, [{ film: { plan: { expect: others } } }], { what: `Forgets ${kept.length - others.length} expectation${kept.length - others.length === 1 ? '' : 's'}` });
      const list = keep === false ? others : [...others, ...given];
      const { film } = call;
      const [a, b] = call.span(from, to);
      const claims: Claimed[] = list.map((c: { that: string; at?: unknown; from?: unknown; to?: unknown; within?: number }) => ({ that: c.that, within: c.within, ...(c.at === undefined ? {} : { at: call.time(c.at, 'at') }), ...(c.from === undefined ? {} : { from: call.time(c.from, 'from') }), ...(c.to === undefined ? {} : { to: call.time(c.to, 'to') }) }));
      return call.during('checking the film', { from: a, to: b }, async () => {
        const { findings, meant: known, looked } = await rig.ask<{ findings: Finding[]; meant: string[]; looked: { frames: number } }>('check', { ...(from === undefined ? {} : { from: a }), ...(to === undefined ? {} : { to: b }) }, { film, signal });
        const outcomes = claims.length ? await rig.ask<Outcome[]>('expect', { list: claims }, { film, signal }) : [];
        const sound = rig.hasSound ? await rig.sound(film).loudness() : null;
        // One that cannot be tried would be in the way every time.
        const able = given.filter((g) => !outcomes.some((o) => o.that === g.that && o.say.startsWith('cannot be tried')));
        if (keep && able.length) desk.edit(guest, [{ film: { plan: { expect: [...others, ...able] } } }], { what: `Keeps ${able.length} expectation${able.length === 1 ? '' : 's'} with the film` });
        const failing = outcomes.filter((o) => !o.ok);
        const count = (level: Finding['level']) => findings.filter((f) => f.level === level).length;
        const verdict = `${count('error')} errors, ${count('warning')} warnings, ${count('note')} notes${outcomes.length ? `; ${outcomes.length - failing.length} of ${outcomes.length} expectations hold` : ''}`;
        desk.looked(guest, `Checked ${s(a)} to ${s(b)}: ${verdict}`);
        return text([
          `Checked ${looked.frames} frames from ${s(a)} to ${s(b)}: ${verdict}`,
          ...findings.slice(0, 20).map((f) => finding(f, film.fps)), ...(findings.length > 20 ? [`and ${findings.length - 20} more, less urgent`] : []),
          ...(known.length ? ['Left out, as it is meant', ...known.slice(0, 12).map((line) => `  ${line}`)] : []),
          ...(outcomes.length ? ['What you expect', ...[...failing, ...outcomes.filter((o) => o.ok)].map(claim)] : []),
          ...(sound && Number.isFinite(sound.lufs) ? [`Sound: ${sound.lufs.toFixed(1)} LUFS, peak ${sound.peak.toFixed(1)} dB as it is mixed${film.loudness === null ? ', and a file keeps it so' : `; a file is made ${film.loudness ?? LOUDNESS} LUFS loud`}${film.loudness === null && sound.peak > -0.3 ? '. That is close to clipping: lower the loudest layer' : ''}`] : []),
        ].join('\n'));
      });
    },
  }),

  library: tool({
    does: 'reads',
    description: `What Jatraa knows. Without anything: the table of contents. about: a page, guide, layer type, effect, move, look or idea by its name ("start", "procedure", "text", "glow", "rise", "eases", "drawing"). search: words. deal: researched directions for a film, so that you do not take the first idea that comes to mind.
palette: a whole set of colours, checked for contrast and colour blindness: {"base": "#e2472b", "harmony": "triad", "ground": "dark"}, {"from": "photo"}, {"colors": [...]}, {"wada": 214} or {"near": "#e2472b"}.`,
    input: {
      about: z.string().optional(), search: z.string().optional(),
      deal: z.object({ fits: z.string().optional().describe(`Kind of film: ${kinds().join(', ')}`), tones: z.array(z.string()).optional(), count: z.number().int().min(1).max(6).optional(), seed: z.number().int().optional(), not: z.array(z.string()).optional() }).optional(),
      palette: z.object({ base: z.string().optional(), harmony: z.enum(Object.keys(HARMONIES) as [Harmony, ...Harmony[]]).optional(), ground: z.enum(['dark', 'light', 'colour']).optional(), strength: z.number().min(0).max(2).optional(), turn: z.number().optional().describe('Degrees to the second hue, instead of a harmony'), from: z.string().optional().describe('Id of a picture or clip among the media'), colors: z.array(z.string()).min(2).max(12).optional(), wada: z.number().int().optional(), near: z.string().optional() }).optional(),
    },
    async run(call, { about, search: words, deal: wish, palette }) {
      if (words) { const hits = search(words); return text([...(about ? [lookUp(about), '', `Found for “${words}”`] : []), hits.length ? hits.join('\n') : `Nothing speaks of “${words}”. Without anything, library lists what there is`].join('\n')); }
      if (wish) return text(deal(wish));
      if (palette) {
        const { base, from, colors, wada, near, ground = 'dark', harmony, strength, turn } = palette;
        const flat = ground === 'colour' ? 'dark' : ground;
        if (near) return text(`Combinations of Sanzo Wada with a colour like ${near} (${nameOf(near)})\n${combinationsNear(near).map(({ number, colors: list }) => `  ${number}  ${list.map((c) => `${c.hex} ${c.name}`).join(', ')}`).join('\n')}\nTake one with {"palette": {"wada": number}}`);
        if (wada !== undefined) { const list = combination(wada); return text(`Combination ${wada}: ${list.map((c) => `${c.hex} ${c.name}`).join(', ')}\n${paletteText(assignRoles(list.map((c) => c.hex), flat))}`); }
        if (from) {
          const media = call.film.media?.find((m) => m.id === from);
          if (!media || !['image', 'video'].includes(media.kind)) throw new EditError(`"${from}" is no picture among the media. Add it first with media {"add": "photo.jpg"}`);
          const shades = await call.rig.ask<Shade[]>('palette', { url: media.kind === 'video' ? `frame/${from}/${Math.round((((media.length ?? 0) / 1000) * (media.fps ?? 30)) / 3)}` : `media/${from}` }, { signal: call.signal });
          return text(`In ${from}: ${shades.map((c) => `${c.color} ${Math.round(c.share * 100)}% ${nameOf(c.color)}`).join(', ')}\n${paletteText(assignRoles(shades.map((c) => c.color), flat))}`);
        }
        if (colors) return text(paletteText(assignRoles(colors, flat)));
        if (!base) throw new EditError('palette needs base, from, colors, wada or near');
        return text(paletteText(buildPalette(base, { harmony, ground, strength, turn })));
      }
      return text(about ? lookUp(about) : contents());
    },
  }),

  media: tool({
    does: 'overwrites',
    description: `Files of the film: pictures, clips, sounds, fonts, LUTs. add copies one in and gives it an id to use as src (for fonts: the family to use). see shows one. Without anything: a list, with what is known about each. Say what you saw or heard in one with edit {"file": "interview", "about": "12-16 s how it began"}.
run starts a program in the film's folder, on files in it: {"program": "magick", "args": ["media/photo.jpg", "-resize", "1600x", "media/photo-small.png"]}. There are ${Object.entries(TOOLBOX).map(([name, about]) => `${name} (${about})`).join(', ')}. With add in the same call, what it made is added.`,
    input: {
      add: z.string().optional().describe('Path of the file: whole, from where you were started, or within the film’s folder'), id: z.string().optional(), note: z.string().optional().describe('Where it comes from, its licence'),
      see: z.string().optional().describe('Id of a picture or clip'),
      run: z.object({ program: z.enum(Object.keys(TOOLBOX) as [string, ...string[]]), args: z.array(z.string()).max(200) }).optional(),
    },
    async run(call, { add, id, note, see, run }) {
      const { guest, desk, signal } = call;
      const out: string[] = [];
      if (run) out.push(await call.during(`running ${run.program}`, null, () => runTool(desk, run.program as keyof typeof TOOLBOX, run.args, signal)));
      if (add) {
        const { media, known } = await call.during(`adding ${add.split(/[\\/]/).at(-1)}`, null, () => addMedia(desk, guest, add, { id, note, cwd: call.member.cwd }));
        out.push(`${known ? 'It is here already' : 'Added'}: ${media.id} (${media.kind}${media.width ? `, ${media.width}×${media.height}` : ''}${media.length ? `, ${s(media.length)}` : ''}${media.family ? `, family “${media.family}”` : ''}${media.alpha ? ', with transparency' : ''}${media.sound ? ', with sound' : ''}). ${media.kind === 'font' ? `Use it with "font": "${media.family}"` : media.kind === 'lut' ? `Use it with {"type": "lut", "src": "${media.id}"}` : `Use it with "src": "${media.id}", or put it on a track with {"clip": "${media.id}"}`}`);
      }
      if (see) {
        const media = call.film.media?.find((m) => m.id === see);
        if (!media || !['image', 'video'].includes(media.kind)) throw new EditError(`There is no picture or clip "${see}" among the media`);
        const alone = aloneOf(media);
        const times = media.kind === 'video' ? Array.from({ length: 9 }, (_, i) => (alone.length * (i + 0.5)) / 9) : [0];
        return [...(out.length ? text(out.join('\n')) : []), await call.picture(`Looked at ${see}`, { mode: 'frames', times, width: times.length > 1 ? undefined : Math.min(1024, alone.width) }, alone)];
      }
      if (out.length) return text(out.join('\n'));
      const { media = [] } = call.film;
      return text(media.length ? media.map((m) => `  ${m.id}${m.name ? `, called “${m.name}”` : ''}  ${m.kind}  ${m.file}${m.width ? `  ${m.width}×${m.height}` : ''}${m.length ? `  ${s(m.length)}` : ''}${m.family ? `  “${m.family}”` : ''}${m.source ? `  (${m.source})` : ''}  ${usersOf(call.film, m).length ? `used by ${usersOf(call.film, m).join(', ')}` : 'not used'}${m.about ? `\n      ${m.about.replace(/\s+/g, ' ')}` : ''}`).join('\n') : 'The film has no files yet. Add one with {"add": "path/to/photo.jpg"}');
    },
  }),

  color: tool({
    does: 'changes',
    description: `Colour that comes from outside the film, worked out with OpenColorIO. One of these at a time; each is one step and answers with before and after.
recorded: how clips or pictures were recorded, so that grey log footage looks right: {"recorded": "S-Log3", "on": ["shot"]}. There are ${Object.keys(RECORDED).join(', ')}; "ordinary" takes it off.
like: gives the film, or one clip or picture, the colours of a picture among the media or of a moment of the film: {"like": "photo", "on": ["shot"], "amount": 0.7}.
view: "film" lets light above white roll off as on film (ACES 2.0) instead of clipping; "plain" takes it off.
save: writes the look of a layer as a .cube file for other programs: {"save": "look"}.
Grading by hand is the effect "grade", ready looks are {"look": …}, both in edit. media adds LUTs (.cube, .3dl, .clf, .cdl) and EXR pictures.`,
    input: {
      recorded: z.string().optional(), like: time.optional().describe('Id of a picture or clip among the media, or a time'), view: z.enum(['film', 'plain']).optional(), save: z.string().optional().describe('Id of a layer'),
      on: ids.optional().describe('For recorded and like: which clips or pictures'), amount: z.number().min(0).max(1).optional().describe('For like, 0.85 unless you say otherwise'), ...span,
      file: z.string().optional().describe('For save: where to, within the film’s folder'),
    },
    async run(call, { recorded, like, view, save, on, amount, from, to, file }) {
      const { desk, rig, guest, signal } = call;
      if ([recorded ?? view, like, save].filter((v) => v !== undefined).length !== 1) throw new EditError('Say one of recorded, like, view or save');
      if (save !== undefined) {
        const made = await call.during(`saving the colours of ${save}`, null, () => saveCube(rig, save, file, 33, signal));
        return text(`Saved: ${join(desk.folder, made.file)}${made.left.length ? `. A LUT cannot hold ${made.left.join(', ')}, so that is not in it` : ''}`);
      }
      for (const layer of call.layers(on)) if (layer.locked) throw new EditError(`${layer.id} is locked by the person. Ask them first`);
      const before = call.film;
      const { step, lines } = await call.during('working on the colours', null, async () => {
        if (recorded !== undefined) { if (!on?.length) throw new EditError('Say which clips or pictures with "on"'); return setRecorded(desk, guest, on, recorded === 'ordinary' ? null : recorded, view); }
        if (like === undefined) return setView(desk, guest, view === 'film' ? 'film' : null);
        const source = typeof like === 'string' && before.media?.some((m) => m.id === like) ? like : call.time(like, 'like');
        const [a, b] = call.span(from, to);
        const all: Awaited<ReturnType<typeof matchTo>> = { step: null, lines: [] };
        for (const layer of on?.length ? on : [undefined]) { const { step, lines } = await matchTo(rig, guest, { like: source, layer, from: a, to: b, amount }, signal); all.step = step ?? all.step; all.lines.push(...lines); }
        return all;
      });
      if (!step) return text(['Nothing changed', ...lines].join('\n'));
      const life = on?.length ? lives(call.film).get(on[0]!) : undefined;
      const [a, b] = life ? [life.start, life.end] : call.span(from, to);
      return [...text([`Step ${step.id}: ${step.what}`, ...lines.map((l) => `  ${l}`)].join('\n')), ...(await call.compare(before, Math.min((a + b) / 2, call.film.length - 1)))];
    },
  }),

  history: tool({
    does: 'changes',
    description: 'The steps of the film by everyone, and named versions. undo takes back your latest step, or one by its number, whatever came later. keep saves the film as it is under a name, restore goes back to one.',
    input: { do: z.enum(['list', 'undo', 'redo', 'keep', 'restore']).optional(), step: z.number().int().optional(), name: z.string().optional(), count: z.number().int().min(1).max(200).optional() },
    async run(call, { do: action = 'list', step, name, count = 25 }) {
      const { desk, guest } = call;
      const need = () => { if (!name) throw new EditError(`${action} needs the name of the version`); return name; };
      switch (action) {
        case 'undo': case 'redo': {
          const { step: own, clashes } = desk[action](guest, step);
          return text(`${action === 'undo' ? 'Took back' : 'Did again'} step ${own.id}: ${own.what}${clashes.length ? `\nLeft as they are, because they changed since: ${clashes.join(', ')}` : ''}`);
        }
        case 'keep': desk.point(guest, need()); return text(`Kept as “${name}”`);
        case 'restore': return text(desk.restore(guest, need()) ? `The film is as it was in “${name}”. This was one step, so it can be taken back` : `The film is the same as “${name}” already`);
        case 'list': {
          const steps = desk.log.filter((e): e is Step => e.kind === 'step');
          return text([steps.length ? `Steps${steps.length > count ? `, the latest ${count} of ${steps.length}` : ''}` : 'There are no steps yet', ...steps.slice(-count).map(stepLine), ...(desk.points.length ? ['Versions', ...desk.points.map((p) => `  “${p.name}”, after step ${steps.findLast((e) => e.id < p.id)?.id ?? 0}`)] : [])].join('\n'));
        }
      }
    },
  }),

  export: tool({
    does: 'changes',
    description: `Makes a file from the film as it is now; the film can change meanwhile. Formats: ${Object.entries(FORMATS).map(([name, { about }]) => `${name} (${about})`).join(', ')}. Usually mp4 in the film’s own size. It goes into renders/ in the film’s folder. A long export goes on by itself; ask again with its job number.`,
    input: {
      format: z.enum(Object.keys(FORMATS) as [string, ...string[]]).optional(), file: z.string().optional().describe('Within the film’s folder'), width: z.number().int().optional(), ...span,
      quality: z.enum(['draft', 'high', 'best']).optional().describe('high unless you say otherwise. The eye sees no difference to best, which is for files that will be edited again: slower, and larger by half. draft is quick, to try something'), loudness: z.number().nullable().optional().describe('In LUFS. Left out, what the film says, usually -14. null leaves the mix as it is'), transparent: z.boolean().optional(), fps: z.number().optional().describe('For gif and webp'),
      job: z.number().int().optional(), stop: z.boolean().optional().describe('Stops that job'),
    },
    async run(call, { job: number, stop, from, to, ...options }) {
      const { place, guest, signal } = call;
      let job: Job | undefined;
      if (number !== undefined) {
        job = place.jobs.find((j) => j.id === number);
        if (!job) throw new EditError(`There is no export ${number}${place.jobs.length ? `. There are ${place.jobs.map((j) => j.id).join(', ')}` : ''}`);
        if (stop) place.stop(number);
      } else ({ job } = place.export(guest, { ...options, ...(from === undefined ? {} : { from: call.time(from, 'from') }), ...(to === undefined ? {} : { to: call.time(to, 'to') }) }));
      const own = job;
      const over = () => ['done', 'failed', 'stopped'].includes(own.state);
      await call.during(`exporting ${own.title}`, null, () => new Promise<void>((done) => {
        const end = () => { clearTimeout(timer); place.off('jobs', look); signal.removeEventListener('abort', end); done(); };
        const look = () => { if (over()) end(); };
        const timer = setTimeout(end, Math.min(300, patience(guest) - 5) * 1000);
        place.on('jobs', look);
        signal.addEventListener('abort', end, { once: true });
        look();
      }));
      if (own.state === 'failed') throw new EditError(jobLine(own, place.folder));
      return text(jobLine(own, place.folder));
    },
  }),

  talk: tool({
    does: 'changes',
    description: `Talk with the person who has the film open. say: a short remark, about a time, layers or an area. ask: a question with options; waits for the answer. take: you take on their request with this number. done: it is dealt with; say what you did in a sentence or two. wait: until they say or do something, when you have nothing left to do.`,
    input: {
      say: z.string().optional(), about: z.object({ at: time.optional(), until: time.optional(), layers: ids.optional(), region: region.optional() }).optional(),
      ask: z.string().optional(), options: z.array(z.string()).max(6).optional(), take: z.number().int().optional(), done: z.number().int().optional(),
      wait: z.union([z.boolean(), z.number().min(0).max(1500)]).optional().describe('true, or how many seconds at most'),
    },
    async run(call, { say, about, ask, options = [], take, done, wait }) {
      const { workshop, desk, guest, signal } = call;
      if (!workshop.shared) throw new EditError('Nobody is there: the Jatraa app is not open. Talk to the person in your own chat instead');
      if (!say && !ask && take === undefined && done === undefined && wait === undefined) throw new EditError('talk needs say, ask, take, done or wait');
      if (done !== undefined && !say) throw new EditError('Tell them with "say" what you did, in a sentence or two');
      const place: About | undefined = about && { ...(about.at === undefined ? {} : { T: call.time(about.at, 'at') }), ...(about.until === undefined ? {} : { until: call.time(about.until, 'until') }), ...(about.layers ? { layers: call.layers(about.layers).map((l) => l.id) } : {}), ...(about.region ? { region: about.region as Region } : {}) };
      const out: string[] = [];
      if (take !== undefined) { desk.take(guest, take); out.push(`Request ${take} is yours`); }
      if (done !== undefined) { desk.finish(guest, done, say); out.push(`Request ${done} is dealt with`); } else if (say) { desk.say(guest, say, place); out.push('Said'); }
      const limit = (typeof wait === 'number' ? wait : patience(guest)) * 1000;
      if (ask) {
        const asked = desk.ask(guest, ask, options);
        const until = Date.now() + (wait === false ? 0 : limit);
        while (asked.answer === undefined && Date.now() < until && !signal.aborted) {
          await desk.wait(guest, until - Date.now(), signal);
          if (desk.news(guest, { peek: true }).length) break; // they did something else first, which may matter more
        }
        out.push(asked.answer === undefined ? 'No answer yet. Go on with something else, or wait' : `They answered: ${asked.answer}`);
      } else if (wait) {
        await desk.wait(guest, limit, signal);
        if (!desk.news(guest, { peek: true }).length) out.push('Nothing happened. Wait again if you have nothing left to do');
      }
      return text(out.join('\n') || 'Something happened');
    },
  }),
};
export type ToolName = keyof typeof TOOLS;

/** Runs a tool, and adds what others did in the meantime. */
export async function callTool(workshop: Workshop, member: Member, name: string, input: unknown, signal: AbortSignal): Promise<ToolResult> {
  const call = new Call(workshop, member, signal);
  let result: ToolResult;
  try {
    const definition = TOOLS[name as ToolName] as Tool<z.ZodRawShape> | undefined;
    if (!definition) throw new EditError(`There is no tool called ${name}`);
    result = { content: await definition.run(call, z.strictObject(definition.input).parse(input ?? {})) };
  } catch (error) {
    result = { content: text(error instanceof z.ZodError ? z.prettifyError(error) : error instanceof Error ? error.message : String(error)), isError: true };
  }
  const news = member.notices.splice(0);
  let requests: Say[] = [];
  if (member.place) { const fresh = member.place.desk.fresh(member.guest!); news.push(...fresh.texts); ({ requests } = fresh); }
  if (news.length) result.content.push(...text(`SINCE YOUR LAST CALL\n${news.map((line) => `  ${line}`).join('\n')}`));
  for (const request of requests.slice(-3)) result.content.push(...(await pointed(call, request)));
  return result;
}

/** Lets agents make films. */
export const filmRoom = (workshop: Workshop): Room => ({
  async enter({ name, cwd, folder }) {
    const member = workshop.join(name, cwd);
    // An agent that worked alone brings its film along.
    if (folder && member.place?.folder !== folder) {
      try { const place = await workshop.open(folder); workshop.enter(member, place); workshop.present(member, place); } catch (error) { member.notices.push(`The film in ${folder} could not be opened again: ${(error as Error).message}`); }
    }
    return { call: (tool, input, signal) => callTool(workshop, member, tool, input, signal), leave: () => workshop.leave(member), get folder() { return member.place?.folder ?? null; } };
  },
});
