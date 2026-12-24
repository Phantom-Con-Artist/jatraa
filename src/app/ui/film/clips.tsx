import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as Press } from 'react';
import { Draft, nextName, someOf } from '../../../film/draft.ts';
import type { Edit } from '../../../film/edit.ts';
import { HAIR, isHeard, isTrack, skipOf, type Film, type Layer, type Media } from '../../../film/format.ts';
import { contentAt, coverOf, isBent } from '../../../film/pace.ts';
import { inOrder, startOf } from '../../../film/tracks.ts';
import { heldIn, jointsOf } from '../../../film/transitions.ts';
import { toast } from '../client.ts';
import { drag, useCanvas } from '../hooks.ts';
import { Button, Icon, inSeconds, Item, kindIcon } from './bits.tsx';
import { alone, clipsOf, deeds, jointNow, leads, plays, rippling, slipsOf, tracksOf, type On } from './deeds.ts';
import { footageIn, onFootage, peakOf, smallAt, stillOf, waveOf, type Small, type Wave } from './footage.ts';
import { spanNow, useSpan } from './lane.ts';
import { openMenu } from './menu.ts';
import { player } from './player.ts';
import { frames, pull } from './pull.ts';
import { JointView, pickJoint } from './joints.tsx';
import { gainLine, Level } from './levels.tsx';
import { Meter } from './meters.tsx';
import { Alone } from './mixer.tsx';
import { clock, magnets, marksOf, matesOf, movingOf, ROW, rowsOf, snap, type Clip, type Row } from './rows.ts';
import { edit, pickedWith, select, studio, toggle, view } from './store.ts';

/** Tracks: footage and sound as an editor sees them. */

/** Puts something at its time; the style sheet knows how time lies. */
export const at = (T: number, length?: number): CSSProperties => ({ '--t': T, ...(length === undefined ? {} : { '--d': length }) }) as CSSProperties;
/** What lies where at the moment, for whoever drags something up or down. */
export const board = { rows: [] as Row[], element: null as HTMLElement | null };
/** A height in the list of rows, however far it is scrolled. */
export const heightAt = (clientY: number): number => { const { element } = board; return element ? clientY - element.getBoundingClientRect().top + element.scrollTop : 0; };

const NAME = 15; // the strip with the name of a clip
const TOP = 2;
const GRAY = { ground: '#d2d2d2', sound: '#e2e2e2', wave: '#6d6d6d', middle: '#0000001f', warm: '#b93f00', warmGround: '#ffe9da' };

// What is drawn in the clips

const plainColor = (layer: Layer): string | null => (layer.type === 'shape' && typeof layer.fill === 'string' && /^#[\da-f]{3,8}$/i.test(layer.fill) ? layer.fill : null);

/** Small pictures of the footage and the shape of the sounds. One canvas for a whole track keeps long films quick. */
function Contents({ clips, sound, media, height, chosen }: { clips: Clip[]; sound: boolean; media: ReadonlyMap<string, Media>; height: number; chosen: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const span = useSpan();
  const width = view.use((s) => s.lane);
  const url = studio.use((s) => s.url);
  const [arrived, setArrived] = useState(0);
  useEffect(() => { let on = true; const off = onFootage(() => { if (on) setArrived((n) => n + 1); }); return () => { on = false; off(); }; }, []);

  useCanvas(canvas, width, height, (context) => {
    const { from, px } = span;
    const named = height >= ROW + 8;
    const top = TOP + (named ? NAME : 0);
    const high = height - top - 3;
    for (const { layer, start, end } of clips) {
      const [x0, x1] = [(start - from) * px, (end - from) * px];
      if (x1 < 0 || x0 > width) continue;
      const [left, right] = [Math.max(0, x0), Math.min(width, x1)];
      const warm = chosen.includes(`,${layer.id},`);
      context.save();
      context.beginPath();
      context.rect(left, top, Math.max(1, right - left), high);
      context.clip();
      context.fillStyle = sound ? (warm ? GRAY.warmGround : GRAY.sound) : plainColor(layer) ?? GRAY.ground;
      context.fillRect(left, top, right - left, high);
      if (layer.type === 'sound') shapeOf(context, layer, waveOf(url, layer), { x0, left, right, top, high, px, color: warm ? GRAY.warm : GRAY.wave, length: end - start });
      else if (!sound) pictures(context, layer, { x0, left, right, top, high, px, media, url });
      context.restore();
    }
  }, [clips, media, span, url, chosen, arrived, sound]);
  return <canvas ref={canvas} className="contents" style={{ width, height }} aria-hidden="true" />;
}

function pictures(context: CanvasRenderingContext2D, layer: Layer, { x0, left, right, top, high, px, media, url }: { x0: number; left: number; right: number; top: number; high: number; px: number; media: ReadonlyMap<string, Media>; url: string }) {
  const first = footageIn(layer, 0, media) ?? footageIn(layer, (layer.length ?? 0) / 2, media);
  if (!first) return;
  const wide = Math.max(8, (high * (first.media.width ?? 16)) / (first.media.height ?? 9));
  for (let i = Math.max(0, Math.floor((left - x0) / wide)); x0 + i * wide < right; i++) {
    const seen = footageIn(layer, (i * wide) / px, media);
    if (!seen) continue;
    const small: Small | null = seen.media.kind === 'image' ? stillOf(url, seen.media) : smallAt(url, seen.media, seen.t, wide / px, seen.part);
    if (!small) continue;
    const scale = Math.max(wide / small.width, high / small.height);
    const [w, h] = [Math.min(small.width, wide / scale), Math.min(small.height, high / scale)];
    context.drawImage(small.picture, small.x + (small.width - w) / 2, small.y + (small.height - h) / 2, w, h, x0 + i * wide, top, wide + 0.5, high);
  }
}

/** The shape of a sound as it is heard: with its gain and its fades. */
function shapeOf(context: CanvasRenderingContext2D, layer: Layer, wave: Wave | null, { x0, left, right, top, high, px, color, length }: { x0: number; left: number; right: number; top: number; high: number; px: number; color: string; length: number }) {
  const middle = top + high / 2;
  context.fillStyle = GRAY.middle;
  context.fillRect(left, Math.round(middle), right - left, 1);
  if (!wave) return;
  const heard = (t: number) => (layer.make ? t : contentAt(layer, t)) / 10;
  const line = gainLine(layer, studio.get().film!);
  const gainAt = (t: number) => Math.min(2, 10 ** (line(t) / 20));
  const same = typeof layer.gain === 'object' ? null : gainAt(0);
  const [fadeIn, fadeOut] = [Number(layer.fadeIn) || 0, Number(layer.fadeOut) || 0];
  context.fillStyle = color;
  for (let x = Math.floor(left); x < right; x++) {
    const t = (x - x0) / px;
    const [a, b] = [heard(t), heard(t + 1 / px)];
    const [low, up] = Math.abs(b - a) * px < 0.002 ? [0, 0] : peakOf(wave, Math.min(a, b), Math.max(a, b));
    const loud = (same ?? gainAt(t)) * Math.min(1, fadeIn ? Math.max(0, t / fadeIn) : 1, fadeOut ? Math.max(0, (length - t) / fadeOut) : 1);
    // Quiet sounds are heard well, so they are drawn larger than they are.
    const [y0, y1] = [Math.min(1, up * loud) ** 0.7, Math.min(1, -low * loud) ** 0.7];
    context.fillRect(x, middle - y0 * (high / 2 - 1), 1, Math.max(1, (y0 + y1) * (high / 2 - 1)));
  }
}

// One track

interface TrackProps {
  row: Row; files: Media[] | undefined;
  /** Clips as ,one,two, so that a track is only drawn again when something about its own has changed. */
  chosen: string; mates: string; fresh: string;
  /** How far sounds are out of step, as ,one 120,two -40, */
  slips: string;
  /** The clip whose transition is picked, with the side it is on. */
  joint: string;
  selected: boolean; hover: boolean; gap: { from: number; to: number } | null; tool: string; onTree(event: Press<HTMLElement>): void;
}
export const TrackView = memo(function TrackView({ row, files, chosen, mates, slips, joint: picked, selected, hover, fresh, gap, tool, onTree }: TrackProps) {
  const { layer: track, top, height } = row;
  const clips = row.clips!;
  const sound = track.track === 'sound';
  const span = useSpan();
  const width = view.use((s) => s.lane);
  const media = useMemo(() => new Map((files ?? []).map((m) => [m.id, m])), [files]);
  const slipped = useMemo(() => new Map(slips.split(',').filter(Boolean).map((one): [string, number] => { const i = one.lastIndexOf(' '); return [one.slice(0, i), Number(one.slice(i + 1))]; })), [slips]);
  const seen = clips.filter((c) => (c.end - span.from) * span.px > -40 && (c.start - span.from) * span.px < width + 40);
  const joints = useMemo(() => {
    const film = studio.get().film!;
    const when = clips[0]?.outer.film ?? ((t: number) => t);
    return jointsOf(track, film.fps).map((joint) => { const held = heldIn(film, joint); return { joint, from: when(joint.from), to: when(joint.to), held: held.a + held.b }; });
  }, [track, files, row.start]);
  const cuts = seen.flatMap((c, i) => { const next = seen[i + 1]; return next && next.start - c.end <= HAIR && (c.end - c.start) * span.px > 14 && (next.end - next.start) * span.px > 14 ? [{ T: next.start, id: next.layer.id }] : []; });
  return (
    <div className="track clips" data-kind={sound ? 'sound' : 'picture'} data-track={track.id} data-selected={selected || undefined} data-hover={hover || undefined} data-hidden={track.hidden || undefined} data-locked={track.locked || undefined} data-fresh={fresh.includes(`,${track.id},`) || undefined} data-flat={height < ROW + 8 || undefined} style={{ top, height }}>
      <Head row={row} onTree={onTree} />
      <div className="lane" onPointerDown={(event) => pressLane(event, row)} onPointerMove={(event) => hoverLane(event)} onPointerLeave={() => { if (view.get().tool === 'blade') view.set({ line: null, reading: null }); }} onContextMenu={(event) => openMenu(event, { track: track.id })}>
        <Contents clips={seen} sound={sound} media={media} height={height - 1} chosen={chosen} />
        {seen.map((c) => <ClipView key={c.layer.id} clip={c} selected={chosen.includes(`,${c.layer.id},`)} mate={mates.includes(`,${c.layer.id},`)} fresh={fresh.includes(`,${c.layer.id},`)} slip={slipped.get(c.layer.id) ?? 0} media={media} wide={(c.end - c.start) * span.px} before={(span.from - c.start) * span.px} high={height < ROW + 8 ? 0 : height - 21} locked={track.locked === true} joined={sound ? { from: joints.some((j) => j.joint.b === c.layer), to: joints.some((j) => j.joint.a === c.layer) } : NEVER} />)}
        {joints.filter((j) => (j.to - span.from) * span.px > -20 && (j.from - span.from) * span.px < width + 20).map(({ joint, from, to, held }) => <JointView key={`${joint.b?.id ?? ''} ${joint.a?.id ?? ''}`} joint={joint} from={from} to={to} held={held} sound={sound} picked={picked === (joint.b ? `transition ${joint.b.id}` : `ending ${joint.a!.id}`)} wide={(to - from) * span.px} onRoll={joint.a && joint.b && !track.locked ? (event, click) => rollCut(event, joint.b!.id, click) : null} />)}
        {tool !== 'blade' && !track.locked && cuts.map(({ T, id }) => <i key={id} className="cut at" style={at(T)} title="Drag to move the cut" onPointerDown={(event) => rollCut(event, id)} onContextMenu={(event) => openMenu(event, { joint: { id, side: 'transition' } })} />)}
        {gap && <i className="gap at long" style={at(gap.from, gap.to - gap.from)} />}
      </div>
    </div>
  );
}, (a, b) => a.files === b.files && a.row.top === b.row.top && a.row.height === b.row.height && a.row.open === b.row.open && a.row.depth === b.row.depth && a.row.layer === b.row.layer && a.row.start === b.row.start && a.row.end === b.row.end && a.row.clips!.length === b.row.clips!.length && a.chosen === b.chosen && a.mates === b.mates && a.slips === b.slips && a.selected === b.selected && a.hover === b.hover && a.fresh === b.fresh && a.joint === b.joint && a.gap?.from === b.gap?.from && a.gap?.to === b.gap?.to && a.tool === b.tool);

function Head({ row: { layer: track, foldable, open, depth, height }, onTree }: { row: Row; onTree(event: Press<HTMLElement>): void }) {
  const { id } = track;
  const [renaming, setRenaming] = useState(false);
  const sound = track.track === 'sound';
  const off = track.hidden === true;
  const taller = (event: Press<HTMLElement>) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    drag(event, { move: (_dx, dy) => view.set({ heights: { ...view.get().heights, [id]: Math.max(ROW, Math.min(180, Math.round(height + dy))) } }) });
  };
  return (
    <div className="tree" style={{ paddingLeft: 6 + depth * 18 }} onPointerDown={onTree} onDoubleClick={(event) => { if (!(event.target as HTMLElement).closest('button, i')) setRenaming(true); }} onContextMenu={(event) => openMenu(event, { track: id })}>
      {foldable ? <button type="button" className="fold" aria-expanded={open} aria-label={open ? `Fold ${id}` : `Unfold ${id}`} onClick={() => view.set({ open: toggle(view.get().open, id) })}><Icon name="right" /></button> : <span className="fold" />}
      <Icon name={sound ? 'sound' : 'video'} />
      <Name id={id} note={track.note} renaming={renaming} onDone={() => setRenaming(false)} />
      <Button icon="pin" label={track.steady ? 'Let it follow the other tracks' : 'Keep it steady when other tracks get longer or shorter'} data-off={track.steady || undefined} onClick={() => void edit([{ set: id, steady: track.steady ? null : true }], `${id} ${track.steady ? 'follows the other tracks' : 'stays as it is'}`)} />
      <Button icon={sound ? (off ? 'mute' : 'speaker') : off ? 'shut' : 'eye'} label={sound ? (off ? 'Let it be heard' : 'Mute') : off ? 'Show' : 'Hide'} data-off={off || undefined} onClick={() => void edit([{ set: id, hidden: !off }], `${off ? (sound ? 'Unmuted' : 'Showed') : sound ? 'Muted' : 'Hid'} ${id}`)} />
      {sound && !depth && <Alone id={id} name={id} />}
      <Button icon={track.locked ? 'lock' : 'unlock'} label={track.locked ? 'Unlock' : 'Lock'} data-off={track.locked || undefined} onClick={() => void edit([{ set: id, locked: !track.locked }], `${track.locked ? 'Unlocked' : 'Locked'} ${id}`)} />
      {sound && !depth && <Meter id={id} label={`Level of ${id}`} />}
      <i className="taller" title="Drag for a taller or flatter track" onPointerDown={taller} />
    </div>
  );
}

/** A name that turns into a field to change it. */
export function Name({ id, note, renaming, onDone }: { id: string; note: unknown; renaming: boolean; onDone(): void }) {
  if (!renaming) return <span className="name" title={typeof note === 'string' && note ? note : id}>{id}</span>;
  return <input className="name" autoFocus defaultValue={id} aria-label="Name" onFocus={(event) => event.target.select()} onPointerDown={(event) => event.stopPropagation()}
    onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { event.currentTarget.value = id; event.currentTarget.blur(); } }}
    onBlur={(event) => { onDone(); const to = event.target.value.trim().replace(/[^\w-]+/g, '_'); if (to && to !== id) void edit([{ rename: id, to }], `Named ${id} ${to}`).then((done) => { if (done) select([to]); }); }} />;
}

/** How fast a clip plays, as short as can be: 2×, −1×, a pause for one that stands still, or a wave for a ramp. */
const paceMark = ({ speed }: Layer): string => (typeof speed !== 'number' ? '∿' : speed === 0 ? 'II' : `${speed < 0 ? '◂ ' : ''}${Number(Math.abs(speed).toFixed(2))}×`);
export const paceWords = ({ speed }: Layer): string => (typeof speed !== 'number' ? 'its speed changes' : speed === 0 ? 'stands still' : `${speed < 0 ? 'backwards' : 'plays'}${Math.abs(speed) === 1 ? '' : ` at ${Number(Math.abs(speed).toFixed(2))}× its speed`}`);

const NEVER = { from: false, to: false };
interface ClipProps { clip: Clip; selected: boolean; mate: boolean; fresh: boolean; slip: number; /** How much room there is below its name. */ high: number; locked: boolean; joined: { from: boolean; to: boolean }; media: ReadonlyMap<string, Media>; /** Pixels it is wide, and how many of them lie before what is shown. */ wide: number; before: number }
function ClipView({ clip, selected, mate, fresh, slip, media, wide, before, high, locked, joined }: ClipProps) {
  const { layer, start, end } = clip;
  const { id } = layer;
  const file = media.get(String(layer.src));
  const marks = useMemo(() => (layer.type === 'group' ? marksOf(clip) : movingOf(layer).filter((m) => layer.type !== 'sound' || m.name !== 'gain').flatMap((m) => m.keys.map((k) => clip.outer.film((layer.at ?? 0) + k.t))).filter((T) => T >= start && T <= end)), [clip, layer, start, end]);
  const words = layer.type === 'text' && typeof layer.text === 'string' ? layer.text.replace(/\s+/g, ' ') : null;
  const about = [id, `${inSeconds(end - start)} long`, ...(file && (layer.type === 'video' || layer.type === 'sound') ? [`${coverOf(layer, 0, layer.length ?? end - start).map((t) => clock(t)).join(' to ')} of ${file.name ?? file.id}`] : []), ...(isBent(layer) ? [paceWords(layer)] : []), ...(slip ? [`heard ${Math.round(Math.abs(slip))} ms ${slip > 0 ? 'after' : 'before'} its picture`] : []), ...(typeof layer.note === 'string' && layer.note ? [layer.note] : [])].join('\n');
  return (
    <div className="clip at long" data-clip={id} data-type={layer.type} data-selected={selected || undefined} data-mate={mate || undefined} data-fresh={fresh || undefined} data-hidden={layer.hidden || undefined} style={at(start, end - start)} title={about}
      onPointerDown={(event) => pressClip(event, id)} onDoubleClick={() => view.set({ open: toggle(view.get().open, id) })} onContextMenu={(event) => { event.stopPropagation(); if (!view.get().selected.includes(id)) select([id]); openMenu(event, { clip: id }); }}>
      <span className="label" style={before > 0 ? { paddingLeft: Math.min(before + 5, Math.max(5, wide - 40)) } : undefined}>
        {wide > 40 && layer.type !== 'video' && layer.type !== 'sound' && <Icon name={kindIcon(layer)} />}<b>{id}</b>{!!layer.effects?.length && wide > 70 && <em title={layer.effects.map((e) => e.type).join(', ')}>fx</em>}{isBent(layer) && wide > 44 && <em className="pace" title={paceWords(layer)}>{paceMark(layer)}</em>}{slip !== 0 && <em className="slipped">{frames(slip)}</em>}
      </span>
      {words && <span className="words">{words}</span>}
      {layer.type === 'sound' && high > 0 && wide > 24 && <Level layer={layer} length={end - start} high={high} joined={joined} locked={locked} />}
      {wide > 24 && marks.map((T) => <i key={T} className="mark" style={{ '--t0': T - start } as CSSProperties} />)}
      <i className="edge" data-side="from" onPointerDown={(event) => trimEdge(event, id, 'from')} />
      <i className="edge" data-side="to" onPointerDown={(event) => trimEdge(event, id, 'to')} />
    </div>
  );
}

// What can be done with the pointer

const here = (id: string): On | undefined => clipsOf(studio.get().film!).get(id);
const withMates = (film: Film, ids: string[]): Set<string> => new Set([...ids, ...(view.get().linked ? matesOf(film, ids) : [])]);
const lengthNow = (film: Film, id: string): string => { const own = clipsOf(film).get(id); return own ? inSeconds(own.end - own.start) : ''; };

/** The time under the pointer, on a whole frame or at something worth meeting. */
function timeUnder(event: { clientX: number; altKey: boolean; currentTarget: Element }): number {
  const film = studio.get().film!;
  const { from, px } = spanNow();
  const T = from + (event.clientX - event.currentTarget.closest('.lane')!.getBoundingClientRect().left) / px;
  return Math.max(0, snap(T, view.get().snapping && !event.altKey ? magnetsOf(film) : [], 7 / px, 1000 / film.fps).T);
}
let around = { film: null as Film | null, open: null as ReadonlySet<string> | null, playhead: -1, times: [] as number[] };
/** The same as long as nothing changes, since it is asked for with every movement of the pointer. */
function magnetsOf(film: Film): number[] {
  const { open } = view.get();
  if (around.film !== film || around.open !== open || around.playhead !== player.shown) around = { film, open, playhead: player.shown, times: magnets(film, rowsOf(film, open), new Set(), player.shown) };
  return around.times;
}

function hoverLane(event: Press<HTMLElement>) { if (view.get().tool === 'blade' && !event.buttons) { const T = timeUnder(event); view.set({ line: T, reading: 'cut' }); } }
function cutHere(event: Press<HTMLElement>, id: string | null) {
  const T = timeUnder(event);
  const film = studio.get().film!;
  const own = id === null ? undefined : here(id);
  if (event.shiftKey) { const tracks = tracksOf(film, own?.scope ?? null).filter((t) => !t.locked).map((t) => t.id); void edit([{ split: tracks, T }], `Cut every track at ${clock(T)}`); return; }
  if (own?.track.locked) { toast(`${own.track.id} is locked`); return; }
  if (own && T > own.start + 0.5 && T < own.end - 0.5) void edit([{ split: id, T, ...(event.altKey ? { alone: true } : alone()) }], `Cut ${id} at ${clock(T)}`);
}

/** An empty place on a track: a click takes the gap there, a drag selects what lies in a box. */
function pressLane(event: Press<HTMLElement>, row: Row) {
  if (event.button !== 0 || event.target !== event.currentTarget && !(event.target as HTMLElement).matches('.contents, .gap')) return;
  if (view.get().tool === 'blade') { event.stopPropagation(); cutHere(event, null); return; }
  const { from, px } = spanNow();
  const T = from + (event.clientX - event.currentTarget.getBoundingClientRect().left) / px;
  const clips = row.clips!;
  const next = clips.find((c) => c.start > T);
  const last = clips.findLast((c) => c.end <= T);
  // The list of rows starts the box; what a click means is told to it here.
  pressed = next ? { track: row.layer.id, from: last?.end ?? row.start, to: next.start } : null;
}
let pressed: { track: string; from: number; to: number } | null = null;
/** The gap that was clicked just now, if it was one. */
export const takePressed = () => { const gap = pressed; pressed = null; return gap; };

function pressClip(event: Press<HTMLElement>, id: string) {
  if (event.button !== 0) return;
  event.stopPropagation();
  const { tool } = view.get();
  if (tool === 'blade') { cutHere(event, id); return; }
  if (tool === 'trim' && !here(id)!.track.locked) { const name = (event.target as HTMLElement).closest('.label'); if (name) slide(event, id); else slip(event, id); return; }
  moveClip(event, id);
}

/** Moves clips along the time and up or down. What they land on makes room for them, with Ctrl clips change places, and with Alt a copy goes. */
export function moveClip(event: Press<HTMLElement>, id: string) {
  const film = studio.get().film!;
  const own = here(id)!;
  const picked = pickedWith(event);
  const copying = event.altKey;
  const before = view.get().selected;
  if (!picked && !before.includes(id)) select([id]);
  if (own.track.locked) { if (picked) select([id], true); return; }
  const on = clipsOf(film);
  const chosen = (before.includes(id) ? before : picked ? [...before, id] : [id]).filter((l) => on.get(l)?.scope === own.scope && !on.get(l)!.track.locked);
  const others = before.includes(id) ? before.filter((l) => !on.has(l)) : [];
  const ids = leads(film, chosen);
  const { kind, index, lanes } = lanesOf(film, own);
  const all = withMates(film, ids);
  /** How many tracks up or down, as far as there are any, and one more. */
  const across = (e: PointerEvent): number => {
    const rows = board.rows.filter((r) => r.clips && lanes.some((t) => t.id === r.layer.id));
    const y = heightAt(e.clientY);
    const over = rows.findLast((r) => y >= r.top) ?? rows[0];
    if (!over) return 0;
    const [first, last] = [rows[0]!, rows.at(-1)!];
    let to = lanes.findIndex((t) => t.id === over.layer.id);
    if (kind === 'picture' ? y < first.top - 6 : y > last.top + last.height + 6) to = lanes.length;
    const spots = ids.flatMap((l) => { const c = on.get(l)!; const i = lanes.findIndex((t) => t.id === c.track.id); return i >= 0 ? [i] : []; });
    return Math.max(-Math.min(...spots), Math.min(lanes.length - Math.max(...spots), to - index));
  };
  const { ids: taken, used } = new Draft(film);
  const nameOf = (i: number): string => { if (lanes[i]) return lanes[i].id; let n = 1; while (taken.has(`${kind === 'picture' ? 'V' : 'A'}${n}`)) n++; return `${kind === 'picture' ? 'V' : 'A'}${n}`; };
  /** With Ctrl: the clip next to which these go, on the same track. */
  const beside = (e: PointerEvent): { side: 'before' | 'after'; clip: string } | null => {
    if (!(e.ctrlKey || e.metaKey)) return null;
    const { from, px } = spanNow();
    const T = from + (e.clientX - lane.left) / px;
    const zero = own.start - startOf(own.clip);
    const row = inOrder(own.track.layers).filter((c) => !ids.includes(c.id));
    const met = row.find((c) => zero + startOf(c) <= T && zero + startOf(c) + (c.length ?? 0) > T) ?? (T < own.start ? row[0] : row.at(-1));
    return met ? { clip: met.id, side: T < zero + startOf(met) + (met.length ?? 0) / 2 ? 'before' : 'after' } : null;
  };
  const lane = event.currentTarget.closest('.lane')!.getBoundingClientRect();
  const same = inOrder(own.track.layers).filter((c) => ids.includes(c.id)).map((c) => c.id);
  const names = new Map<string, string>();
  /** Where the clip under the pointer, or its copy, is then. */
  const goneTo = (after: Film): number => clipsOf(after).get(names.get(id) ?? id)?.start ?? own.start;
  if (copying) for (const l of ids) { const name = nextName(l, used); used.add(name); names.set(l, name); }
  const span: [number, number] = [Math.min(...[...all].map((l) => on.get(l)!.start)), Math.max(...[...all].map((l) => on.get(l)!.end))];
  pull(event, {
    edges: [own.start, own.end, ...span], without: copying ? new Set() : all, alt: copying,
    also: (e) => { const goal = beside(e); return goal && !copying ? `${goal.side} ${goal.clip}` : `${across(e)}`; },
    make: (by, e): Edit[] => {
      const goal = copying ? null : beside(e);
      if (goal) return [{ order: same, [goal.side]: goal.clip }];
      const up = across(e);
      const home = (l: string): string | undefined => { const i = lanes.findIndex((t) => t.id === on.get(l)!.track.id); return i >= 0 && up ? nameOf(i + up) : undefined; };
      if (copying) return by || up ? ids.map((l) => ({ copy: l, as: names.get(l), T: on.get(l)!.start + by, how: 'overwrite', on: home(l) ?? on.get(l)!.track.id, ...alone() })) : [];
      const goals = Object.fromEntries(ids.flatMap((l) => { const to = home(l); return to ? [[l, to]] : []; }));
      return by || up ? [{ shift: ids, by, how: 'overwrite', ...(up ? { on: goals } : {}), ...alone() }, ...(others.length && by ? [{ shift: others, by }] : [])] : [];
    },
    line: (_by, after) => goneTo(after),
    say: (_by, after) => { const c = clipsOf(after).get(names.get(id) ?? id); return `${frames(goneTo(after) - own.start)}${c && c.track.id !== own.track.id ? `, ${c.track.id}` : ''}`; },
    what: (_by, after) => { const c = clipsOf(after).get(names.get(id) ?? id); return `${copying ? 'Copied' : 'Moved'} ${someOf(ids, 3)} by ${frames(goneTo(after) - own.start)}${c && c.track.id !== own.track.id ? ` to ${c.track.id}` : ''}`; },
    click: (e) => { if (pickedWith(e)) select([id], true); else if (view.get().selected.length > 1) select([id]); },
    done: () => { if (copying) select([...names.values()]); },
  });
}
/** The tracks of the same kind next to that of a clip, from the back to the front, or from the first sound on. */
function lanesOf(film: Film, own: On): { kind: 'picture' | 'sound'; index: number; lanes: Layer[] } {
  const kind = own.track.track;
  const lanes = tracksOf(film, own.scope).filter((t) => t.track === kind && (!t.locked || t.id === own.track.id));
  return { kind, index: lanes.findIndex((t) => t.id === own.track.id), lanes };
}

/** Moves the start or the end of a clip. With ripple, everything after it keeps close. */
export function trimEdge(event: Press<HTMLElement>, id: string, side: 'from' | 'to') {
  if (event.button !== 0) return;
  if (view.get().tool === 'blade') return; // the clip below cuts
  event.stopPropagation();
  const film = studio.get().film!;
  const own = here(id)!;
  if (own.track.locked) { select([id]); return; }
  const ripple = rippling(event);
  if (!view.get().selected.includes(id)) select([id]);
  const T = side === 'from' ? own.start : own.end;
  // With Shift the end takes the speed along: the clip shows the same in more or less time.
  if (event.shiftKey && side === 'to' && plays(own.clip)) {
    const long = (after: Film) => { const c = clipsOf(after).get(id); return c ? c.end - c.start : 0; };
    const speed = (after: Film) => { const now = clipsOf(after).get(id)?.clip.speed ?? 1; return typeof now === 'number' ? `${Number((now * 100).toFixed(1))} %` : ''; };
    pull(event, {
      edges: [T], without: withMates(film, [id]),
      make: (by) => [{ speed: id, length: own.end - own.start + by, ...(ripple ? { ripple: true } : {}), ...alone() }],
      line: (_by, after) => own.start + long(after), say: (_by, after) => `${speed(after)}, ${lengthNow(after, id)}`,
      what: (_by, after) => `${id} plays at ${speed(after)}, ${lengthNow(after, id)}`,
    });
    return;
  }
  pull(event, {
    edges: [T], without: withMates(film, [id]),
    make: (by) => [{ trim: id, [side]: T + by, ...(ripple ? { ripple: true } : {}), ...alone() }],
    line: (_by, after) => { const c = clipsOf(after).get(id); return c ? (side === 'from' ? c.start : c.end) : T; },
    say: (by, after) => `${frames(by)}, ${lengthNow(after, id)}`,
    show: (after) => { const c = clipsOf(after).get(id); return c ? (side === 'from' ? c.start : Math.max(c.start, c.end - player.frame)) : null; },
    what: (by, after) => `${id} ${side === 'from' ? 'starts' : 'ends'} ${frames(by)}${ripple ? ', and what comes after follows' : ''}, ${lengthNow(after, id)}`,
    click: () => { if (view.get().selected.length > 1) select([id]); },
  });
}

/** Moves the cut between two clips that touch. A click picks the transition there, or both clips. */
function rollCut(event: Press<HTMLElement>, id: string, click?: () => void) {
  if (event.button !== 0) return;
  event.stopPropagation();
  const film = studio.get().film!;
  const own = here(id)!;
  const left = inOrder(own.track.layers)[inOrder(own.track.layers).findIndex((c) => c.id === id) - 1]!;
  pull(event, {
    edges: [own.start], without: withMates(film, [id, left.id]),
    make: (by) => [{ roll: id, by, ...alone() }],
    say: (by) => frames(by), show: (after) => clipsOf(after).get(id)?.start ?? null,
    what: (by) => `Moved the cut between ${left.id} and ${id} ${frames(by)}`,
    click: click ?? (() => { if (jointNow(film, { id, side: 'transition' })) { pickJoint({ id, side: 'transition' }); return; } player.pause(); player.seek(own.start); select([left.id, id]); }),
  });
}

/** Shows another part of the file in the same place: the footage goes along with the pointer. */
function slip(event: Press<HTMLElement>, id: string) {
  const film = studio.get().film!;
  if (!view.get().selected.includes(id)) select([id]);
  const ids = leads(film, view.get().selected.filter((l) => clipsOf(film).has(l)));
  const own = here(id)!;
  const seen = player.shown >= own.start - 0.5 && player.shown < own.end - 0.5 ? player.shown : own.start;
  pull(event, {
    edges: [], without: new Set(),
    make: (by) => [{ slip: ids, by: -by, ...alone() }],
    line: () => seen, say: (by, after) => { const c = clipsOf(after).get(id)!; return `${frames(-by)}, from ${clock(skipOf(c.clip))}`; }, show: () => seen,
    what: (by) => `Slipped ${someOf(ids, 3)} ${frames(-by)}`,
    click: () => { if (view.get().selected.length > 1) select([id]); },
  });
}
/** Moves a clip between its neighbours, which get longer and shorter to match. */
function slide(event: Press<HTMLElement>, id: string) {
  const film = studio.get().film!;
  if (!view.get().selected.includes(id)) select([id]);
  const own = here(id)!;
  pull(event, {
    edges: [own.start, own.end], without: withMates(film, [id]),
    make: (by) => [{ slide: id, by, ...alone() }],
    say: (by) => frames(by), show: (after, by) => { const c = clipsOf(after).get(id); return c ? (by < 0 ? c.start : Math.max(c.start, c.end - player.frame)) : null; },
    what: (by) => `Slid ${id} ${frames(by)}`,
    click: () => { if (view.get().selected.length > 1) select([id]); },
  });
}

// What the menu at the pointer offers

export function ClipItems({ id }: { id: string }) {
  const film = studio.use((s) => s.film!);
  const selected = view.use((s) => s.selected);
  const ids = selected.includes(id) ? selected : [id];
  const own = clipsOf(film).get(id);
  if (!own) return null;
  const { clip } = own;
  const several = ids.length > 1;
  const linked = ids.some((l) => clipsOf(film).get(l)?.clip.link);
  const off = slipsOf(film).get(id) ?? 0;
  return (
    <>
      <Item note="Ctrl K" onClick={() => deeds.split(ids)}>Split at the playhead</Item>
      <Item icon="from" note="[" onClick={() => deeds.trim(ids, 'from')}>Start at the playhead</Item>
      <Item icon="until" note="]" onClick={() => deeds.trim(ids, 'to')}>End at the playhead</Item>
      <hr />
      <Item icon="copy" note="Ctrl C" onClick={() => deeds.keep(ids)}>Copy</Item>
      <Item note="Ctrl X" onClick={() => deeds.cut(ids)}>Cut out</Item>
      <Item note="Ctrl D" onClick={() => deeds.copy(ids)}>Another one after it</Item>
      <hr />
      <Item icon="joint" note="Ctrl T" onClick={() => deeds.fade(ids)}>{several ? 'Let them fade into each other' : 'Fade at the nearest end'}</Item>
      <hr />
      {plays(clip) && <>
        <div className="speeds"><span>Speed</span>{[0.25, 0.5, 1, 2, 4].map((by) => <button key={by} type="button" aria-pressed={(clip.speed ?? 1) === by} onClick={() => deeds.pace(ids, by)}>{by * 100}</button>)}<small>%</small></div>
        <Item icon="undo" on={typeof clip.speed === 'number' && clip.speed < 0} onClick={() => deeds.turn(ids)}>{typeof clip.speed === 'number' && clip.speed < 0 ? 'Play it forwards again' : 'Play it backwards'}</Item>
        {own.track.track === 'picture' && <><Item icon="pause" note="Shift R" onClick={() => deeds.still(ids, 1000)}>Hold this picture for a second</Item><Item onClick={() => deeds.still(ids)}>Stand still from here on</Item></>}
        <hr />
      </>}
      {off !== 0 && <Item icon="link" onClick={() => deeds.step(id, off)}>Bring back in step with its picture</Item>}
      {(linked || several) && <Item icon="link" note="Ctrl L" onClick={() => deeds.link(ids)}>{linked ? 'Unlink picture and sound' : 'Link'}</Item>}
      {(several || clip.type !== 'group') && <Item icon="folder" note="Ctrl G" onClick={() => deeds.group(ids)}>{several ? 'Make one clip of them' : 'Make a compound clip'}</Item>}
      {clip.type === 'group' && <Item note="Ctrl Shift G" onClick={() => deeds.ungroup(id)}>Take the compound clip apart</Item>}
      <Item icon="curve" onClick={() => view.set({ open: toggle(view.get().open, id) })}>{view.get().open.has(id) ? 'Hide what moves' : 'Show what moves in it'}</Item>
      <Item icon={clip.hidden ? 'eye' : 'shut'} onClick={() => void edit(ids.map((l) => ({ set: l, hidden: !clip.hidden })), `${clip.hidden ? 'Switched on' : 'Switched off'} ${ids.join(', ')}`)}>{clip.hidden ? 'Switch on' : 'Switch off'}</Item>
      <hr />
      <Item icon="trash" note="Delete" onClick={() => deeds.remove(ids, true)}>Take away and close the gap</Item>
      <Item note="Backspace" onClick={() => deeds.remove(ids)}>Take away, leave a gap</Item>
    </>
  );
}

export function TrackItems({ id, T }: { id: string; T: number }) {
  const film = studio.use((s) => s.film!);
  const row = rowsOf(film, view.get().open).find((r) => r.key === id);
  if (!row?.clips) return null;
  const { layer: track, clips } = row;
  const kind = track.track as 'picture' | 'sound';
  const next = clips.find((c) => c.start > T);
  const inGap = next !== undefined && !clips.some((c) => c.start <= T && c.end > T);
  const height = (px: number) => view.set({ heights: { ...view.get().heights, [id]: px } });
  return (
    <>
      {inGap && <Item note="Delete" onClick={() => deeds.closeGap({ track: id, from: T })}>Close this gap</Item>}
      {clips.some((c, i) => c.start - (clips[i - 1]?.end ?? row.start) > 1) && <Item onClick={() => deeds.closeGap(null)}>Close all gaps</Item>}
      <Item note="Ctrl V" onClick={() => deeds.paste()}>Paste at the playhead</Item>
      <Item note="Y" onClick={() => { const later = clips.filter((c) => c.end > T); select(later.map((c) => c.layer.id)); }}>Select everything from here on</Item>
      <hr />
      <Item icon="plus" onClick={() => deeds.addTrack(kind, { id, side: kind === 'picture' ? 'after' : 'before' })}>Add a track above</Item>
      <Item icon="plus" onClick={() => deeds.addTrack(kind, { id, side: kind === 'picture' ? 'before' : 'after' })}>Add a track below</Item>
      <Item onClick={() => deeds.removeEmptyTracks()}>Take away empty tracks</Item>
      <Item icon="trash" onClick={() => deeds.remove([id])}>Take away {id}</Item>
      <hr />
      <Item onClick={() => height(ROW)}>Flat</Item>
      <Item onClick={() => { const { [id]: _, ...rest } = view.get().heights; view.set({ heights: rest }); }}>Usual height</Item>
      <Item onClick={() => height(104)}>Tall</Item>
    </>
  );
}
