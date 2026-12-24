import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as Press } from 'react';
import type { Edit } from '../../../film/edit.ts';
import type { Film, Layer } from '../../../film/format.ts';
import type { Seen } from '../../../film/draw/measure.ts';
import type { Box } from '../../../film/scene.ts';
import { drag, useSize } from '../hooks.ts';
import { Button, Icon, Item, Menu } from './bits.tsx';
import { align, around, deeper, gripAt, grown, inside, linesOf, moved, turned, under, widened, type Grip, type Guide, type Point } from './handles.ts';
import { player, useFrame, usePlaying } from './player.ts';
import { screen } from './screen.ts';
import { Shows, Source } from './source.tsx';
import { deck } from './source.ts';
import { MaskMarks, pullMask } from './masks.tsx';
import { Scopes } from './scopes.tsx';
import { ask, attempt, draft, edit, findLayer, measure, select, showTalk, studio, toggle, useFilm, view } from './store.ts';
import { ADVICE, splitEffect, take } from './taking.ts';
import { outermost, pageAround } from './deeds.ts';
import { rawIn, setEdit } from './values.ts';

const REACH = 7;
const GRIPS: Grip[] = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]];
const ZOOMS = [0.25, 0.5, 1, 2];
const tenth = (n: number) => Number(n.toFixed(1));

/** What is shown while something is dragged on the frame. */
interface Doing { guides: Guide[]; text: string; at: Point; area?: Box; path?: string }

/** The middle of the window: the film, or a file by itself. */
export function Preview() {
  const shows = view.use((s) => s.shows);
  return <main className="preview" aria-label="Preview">{shows === 'source' ? <Source /> : <Picture />}</main>;
}

function Picture() {
  const film = useFilm();
  const [ground, size] = useSize<HTMLDivElement>();
  const frame = useRef<HTMLDivElement>(null);
  const zoom = view.use((s) => s.zoom);
  const guides = view.use((s) => s.guides);
  const tool = view.use((s) => s.tool);
  const before = view.use((s) => s.before);
  const taking = view.use((s) => s.taking);
  const measuring = view.use((s) => s.measuring);
  const [doing, setDoing] = useState<Doing | null>(null);
  const fit = Math.max(0.02, Math.min((size.width - 48) / film.width, (size.height - 56) / film.height));
  const scale = zoom ?? fit;
  useLayoutEffect(() => { frame.current!.prepend(screen.canvas); }, []);
  useLayoutEffect(() => { if (size.width) screen.fit(Math.round(film.width * scale * window.devicePixelRatio), Math.round(film.height * scale * window.devicePixelRatio)); }, [film.width, film.height, scale, size.width]);

  const spot = (e: { clientX: number; clientY: number }): Point => { const box = frame.current!.getBoundingClientRect(); return [(e.clientX - box.left) / scale - film.width / 2, (e.clientY - box.top) / scale - film.height / 2]; };
  const press = (event: Press<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as Element).closest('button')) return;
    event.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur();
    const start = spot(event);
    if (tool === 'point') { pointAt(event, start, spot, setDoing); return; }
    player.pause();
    if (taking) { take(event, taking, start, spot, (path) => setDoing(path === null ? null : { guides: [], text: '', at: start, path })); return; }
    const mask = (event.target as Element).getAttribute('data-mask');
    if (mask) { pullMask(event, mask, start, spot, setDoing); return; }
    const all = screen.seen();
    const grip = (event.target as Element).getAttribute('data-grip');
    const { selected } = view.get();
    if (grip) { useHandle(event, grip, start, all.find((s) => s.id === selected.at(-1))!, spot, setDoing); return; }
    const more = event.shiftKey;
    const hit = under(start, all, film, { selected, deep: event.ctrlKey || event.metaKey });
    if (hit && more) { select([hit], true); return; }
    if (hit && !selected.includes(hit)) select([hit]);
    if (!hit && !more) select([]);
    if (hit) moveBy(event, start, all, spot, setDoing, () => select([hit]));
    else drag(event, {
      move: (_dx, _dy, e) => { const p = spot(e); setDoing({ guides: [], text: '', at: p, area: boxOf(start, p) }); select(inside(boxOf(start, p), all, film)); },
      end: () => setDoing(null), cancel: () => setDoing(null),
    });
  };
  const twice = (event: React.MouseEvent) => {
    const { selected } = view.get();
    const one = selected.length === 1 ? selected[0]! : null;
    if (tool === 'point' || taking || !one || (event.target as Element).hasAttribute('data-mask')) return;
    const next = deeper(spot(event), screen.seen(), one);
    if (next) select([next]);
    else if (findLayer(film, one)?.type === 'text') { view.set({ tab: 'layer' }); setTimeout(() => document.querySelector<HTMLTextAreaElement>('.inspector textarea[data-name="text"]')?.select(), 0); }
  };

  return (
    <>
      <Tools scale={scale} />
      <div className="seeing">
      <div className="ground" ref={ground} data-zoomed={zoom !== null || undefined}>
        <div className="table">
          <div className="frame" ref={frame} data-tool={tool} data-taking={taking?.what} style={{ width: film.width * scale, height: film.height * scale }} onPointerDown={press} onDoubleClick={twice}>
            {screen.broken && <p className="broken">The film cannot be drawn here: {screen.broken}</p>}
            <Marks film={film} scale={scale} doing={doing} guides={guides} />
            {before && <b className="held">Before</b>}
          </div>
        </div>
      </div>
      {measuring && <Scopes />}
      </div>
    </>
  );
}

const boxOf = (a: Point, b: Point): Box => ({ left: Math.min(a[0], b[0]), top: Math.min(a[1], b[1]), right: Math.max(a[0], b[0]), bottom: Math.max(a[1], b[1]) });

function Tools({ scale }: { scale: number }) {
  const { tool, guides, zoom } = { tool: view.use((s) => s.tool), guides: view.use((s) => s.guides), zoom: view.use((s) => s.zoom) };
  const last = studio.use((s) => s.log.findLast((e) => e.kind === 'step' && !e.undone)?.id ?? null);
  const measuring = view.use((s) => s.measuring);
  const guide = (name: 'safe' | 'grid') => view.set({ guides: guides.includes(name) ? guides.filter((g) => g !== name) : [...guides, name] });
  return (
    <div className="head">
      <Shows />
      <Button icon="select" label="Select and move" hint="V" on={tool !== 'point'} className="human" onClick={() => view.set({ tool: 'select', about: {} })} />
      <Button icon="point" label="Point at something for the agent" hint="N" on={tool === 'point'} className="human" onClick={startPointing} />
      <i className="rule" />
      <Button icon="safe" label="Safe area" on={guides.includes('safe')} onClick={() => guide('safe')} />
      <Button icon="grid" label="Grid" hint="'" on={guides.includes('grid')} onClick={() => guide('grid')} />
      <Button icon="scope" label="Scopes" hint="W" on={measuring} onClick={() => measure({ measuring: !measuring })} />
      <span className="grow" />
      <Menu label="Size of the preview" text={zoom === null ? 'Fit' : `${Math.round(scale * 100)}%`} side="end">
        <Item on={zoom === null} onClick={() => view.set({ zoom: null })} note="Shift 1">Fit</Item>
        {ZOOMS.map((z) => <Item key={z} on={zoom === z} onClick={() => view.set({ zoom: z })}>{z * 100}%</Item>)}
      </Menu>
      <i className="rule" />
      <Button icon="compare" disabled={last === null} title="Hold to see the film without the latest step (C)" {...holding(() => last)}>Before</Button>
    </div>
  );
}

/** Shows the film as it was before a step, for as long as a button or key is held down. */
export function holding(step: () => number | null) {
  const stop = () => { if (view.get().before) view.set({ before: null }); };
  return {
    onPointerDown: (event: Press<HTMLElement>) => { event.currentTarget.setPointerCapture(event.pointerId); void holdBefore(step()); },
    onLostPointerCapture: stop, onBlur: stop,
    onKeyDown: (event: React.KeyboardEvent) => { if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); event.stopPropagation(); void holdBefore(step()); } },
    onKeyUp: stop,
  };
}
let held = 0;
export async function holdBefore(step: number | null) {
  if (step === null) return;
  const own = ++held;
  const film = await ask('before', { id: step }).catch(() => null);
  if (film && own === held) view.set({ before: { step, film } });
}
export const letGo = () => { held++; if (view.get().before) view.set({ before: null }); };
window.addEventListener('pointerup', letGo);

export function startPointing() {
  if (view.get().tool === 'point') { view.set({ tool: 'select', about: {} }); return; }
  player.pause();
  // In a file, what is meant is the file, or the part of it that is marked.
  const { source, shows } = view.get();
  if (shows === 'source' && source) { deck.pause(); showTalk(); view.set({ about: { files: [{ id: source.id, ...(source.from === null ? {} : { from: source.from }), ...(source.to === null ? {} : { to: source.to }) }] } }); write(); return; }
  showTalk();
  view.set({ tool: 'point', about: { T: Math.round(player.shown), ...(view.get().selected.length ? { layers: view.get().selected } : {}) } });
  write();
}
/** Puts the cursor into the field for requests, also where it comes into view only now. */
function write() { document.getElementById('composer')?.focus(); setTimeout(() => document.getElementById('composer')?.focus(), 0); }

/** What a drag on the frame means while pointing: a box, a line with Shift, or a layer when it is only a click. */
function pointAt(event: Press<HTMLDivElement>, start: Point, spot: (e: PointerEvent) => Point, setDoing: (doing: Doing | null) => void) {
  const line = event.shiftKey;
  const points: Point[] = [start];
  let area: Box | null = null;
  const path = () => `M${points.map((p) => p.map(tenth).join(' ')).join('L')}`;
  drag(event, {
    move: (_dx, _dy, e) => {
      const p = spot(e);
      if (line) { const last = points.at(-1)!; if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 6) points.push(p); setDoing({ guides: [], text: '', at: p, path: path() }); return; }
      area = boxOf(start, p);
      setDoing({ guides: [], text: '', at: p, area });
    },
    end: () => {
      setDoing(null);
      const { layers, ...rest } = view.get().about;
      const T = rest.T ?? Math.round(player.shown);
      // What was selected before only counts when it lies there.
      const box = line ? around(points.map(([x, y]) => boxOf([x, y], [x, y]))) : area;
      const met = box && layers?.filter((id) => screen.seen().some((s) => s.id === id && s.box.left < box.right && s.box.right > box.left && s.box.top < box.bottom && s.box.bottom > box.top));
      const about = { ...rest, ...(met?.length && { layers: met }) };
      if (line) view.set({ about: { ...about, T, path: path(), region: undefined } });
      else if (area) view.set({ about: { ...about, T, path: undefined, region: [area.left, area.top, area.right - area.left, area.bottom - area.top].map(Math.round) as [number, number, number, number] } });
      document.getElementById('composer')?.focus();
    },
    cancel: () => setDoing(null),
    click: () => {
      const hit = under(start, screen.seen(), studio.get().film!, { deep: event.ctrlKey || event.metaKey });
      const { about } = view.get();
      if (hit) view.set({ about: { ...about, T: about.T ?? Math.round(player.shown), layers: [...toggle(new Set(about.layers ?? []), hit)] } });
      document.getElementById('composer')?.focus();
    },
  });
}

const own = (layer: Layer, T: number): number => { const { scene } = screen; const place = scene?.places.get(layer.id); return place ? scene!.localAt(place, T) : T; };
/** What a value is at a moment, in the film as it was when a drag began: what is tried out must not add up. */
const valueOf = (layer: Layer, name: string, T: number, scene = screen.scene): number => { const raw = rawIn(layer, name); if (typeof raw === 'object' && raw && 'expr' in raw && !('keys' in raw)) return Number((raw as { value?: number }).value ?? 0); const place = scene?.places.get(layer.id); try { return Number(place ? scene!.valueAt(place, name, T) : raw ?? 0); } catch { return Number(raw ?? 0); } };
const change = (layer: Layer, name: string, value: number, T: number): Edit => setEdit(`${layer.id}.${name}`, rawIn(layer, name), value, own(layer, T));

/** Moves what is selected in the frame, whatever groups and cameras lie between. */
export function shiftBy(film: Film, all: Seen[], ids: readonly string[], by: Point, T: number, scene = screen.scene): Edit[] {
  return ids.flatMap((id) => {
    const [layer, seen] = [findLayer(film, id), all.find((s) => s.id === id)];
    if (!layer || !seen) return [];
    const z = valueOf(layer, 'z', T, scene);
    const own = moved(seen, by, z);
    if (!own) return [];
    return (['x', 'y'] as const).flatMap((name, i) => (Math.abs(own[i]!) < 0.05 ? [] : [change(layer, name, tenth(valueOf(layer, name, T, scene) + own[i]!), T)]));
  });
}

function moveBy(event: Press<HTMLDivElement>, start: Point, all: Seen[], spot: (e: PointerEvent) => Point, setDoing: (doing: Doing | null) => void, click: () => void) {
  const film = studio.get().film!;
  const { scene } = screen;
  const T = player.shown;
  const ids = outermost(film, view.get().selected);
  const own = all.filter((s) => ids.includes(s.id));
  if (!own.length) return;
  const box = around(own.map((s) => s.box));
  const lines = linesOf(film, all, ids, gridLines(film));
  let edits: Edit[] = [];
  let by: Point = [0, 0];
  drag(event, {
    move: (_dx, _dy, e) => {
      const p = spot(e);
      by = [p[0] - start[0], p[1] - start[1]];
      if (e.shiftKey) by = Math.abs(by[0]) > Math.abs(by[1]) ? [by[0], 0] : [0, by[1]];
      let guides: Guide[] = [];
      if (view.get().snapping && !e.altKey) {
        const near = align({ left: box.left + by[0], right: box.right + by[0], top: box.top + by[1], bottom: box.bottom + by[1] }, lines, REACH * (film.width / screen.canvas.clientWidth));
        by = [by[0] + (e.shiftKey && !by[0] ? 0 : near.by[0]), by[1] + (e.shiftKey && !by[1] ? 0 : near.by[1])];
        ({ guides } = near);
      }
      edits = shiftBy(film, all, ids, by, T, scene);
      draft(edits);
      setDoing({ guides, at: p, text: `${tenth(by[0]) >= 0 ? '+' : '−'}${Math.abs(tenth(by[0]))}, ${tenth(by[1]) >= 0 ? '+' : '−'}${Math.abs(tenth(by[1]))}` });
    },
    end: () => { setDoing(null); if (edits.length) void edit(edits, `Moved ${ids.join(', ')}`); else draft(null); },
    cancel: () => { setDoing(null); draft(null); },
    click,
  });
}

/** What a layer's sides change: its own width and height where it has them, else how far it is stretched. */
const sideOf = (layer: Layer, grip: Grip): { name: string; plain: boolean } => {
  const name = grip[0] ? 'width' : 'height';
  if (layer.type === 'shape' && !layer.path && layer.shape !== 'path') return { name, plain: true };
  if (layer.type === 'text' && grip[0]) return { name, plain: true };
  if ((layer.type === 'group' || layer.type === 'shader' || layer.type === 'web') && typeof layer[name] === 'number') return { name, plain: true };
  return { name: grip[0] ? 'scaleX' : 'scaleY', plain: false };
};

function useHandle(event: Press<HTMLDivElement>, what: string, start: Point, seen: Seen, spot: (e: PointerEvent) => Point, setDoing: (doing: Doing | null) => void) {
  const film = studio.get().film!;
  const { scene } = screen;
  const T = player.shown;
  const layer = findLayer(film, seen.id)!;
  let edits: Edit[] = [];
  let text = '';
  const finish = (name: string) => ({
    end: () => { setDoing(null); if (edits.length) void edit(edits, name); },
    cancel: () => { setDoing(null); draft(null); },
  });
  const tryOut = (at: Point) => { draft(edits); setDoing({ guides: [], at, text }); };
  if (what === 'turn') {
    const was = valueOf(layer, 'rotation', T);
    let last = start;
    let angle = 0;
    drag(event, { move: (_dx, _dy, e) => { const p = spot(e); angle += turned(seen, last, p); last = p; const next = e.shiftKey ? Math.round((was + angle) / 15) * 15 : tenth(was + angle); edits = [change(layer, 'rotation', next, T)]; text = `${next}°`; tryOut(p); }, ...finish(`Turned ${layer.id}`) });
    return;
  }
  const grip = what.split(',').map(Number) as unknown as Grip;
  if (grip[0] && grip[1]) {
    const was = valueOf(layer, 'scale', T);
    drag(event, { move: (_dx, _dy, e) => { const p = spot(e); const next = Number((was * grown(seen, grip, start, p)[0]).toFixed(3)); edits = [change(layer, 'scale', next, T)]; text = `${Math.round(next * 1000) / 10}%`; tryOut(p); }, ...finish(`Scaled ${layer.id}`) });
    return;
  }
  const { name, plain } = sideOf(layer, grip);
  const i = grip[0] ? 0 : 1;
  if (!plain) {
    const was = valueOf(layer, name, T);
    drag(event, { move: (_dx, _dy, e) => { const p = spot(e); const next = Number((was * grown(seen, grip, start, p)[i]).toFixed(3)); edits = [change(layer, name, next, T)]; text = `${Math.round(next * 1000) / 10}%`; tryOut(p); }, ...finish(`Stretched ${layer.id}`) });
    return;
  }
  // The other side stays where it is, unless the layer's place is keyed or Alt is held: then it grows from its middle.
  const place = grip[0] ? 'x' : 'y';
  const was = valueOf(layer, name, T) || (grip[0] ? seen.box.right - seen.box.left : seen.box.bottom - seen.box.top) / (seen.scale || 1);
  const free = typeof layer[place] === 'number' || layer[place] === undefined;
  const turn = (seen.rotation * Math.PI) / 180;
  drag(event, {
    move: (_dx, _dy, e) => {
      const p = spot(e);
      const both = e.altKey || !free;
      const grow = widened(seen, grip, start, p) * (both ? 2 : 1);
      const next = Math.max(1, tenth(was + grow));
      edits = [change(layer, name, next, T)];
      if (!both) { const half = ((next - was) / 2) * grip[i] * seen.scale; edits.push(...shiftBy(film, [seen], [layer.id], grip[0] ? [half * Math.cos(turn), half * Math.sin(turn)] : [-half * Math.sin(turn), half * Math.cos(turn)], T, scene)); }
      text = `${next} px`;
      tryOut(p);
    }, ...finish(`${grip[0] ? 'Widened' : 'Heightened'} ${layer.id}`),
  });
}

/** Alt and the arrow keys. */
export function nudge(x: number, y: number) {
  const film = studio.get().film!;
  const ids = outermost(film, view.get().selected);
  if (ids.length) void edit(shiftBy(film, screen.seen(), ids, [x, y], player.shown), `Moved ${ids.join(', ')}`, `nudge ${ids.join()}`);
}

const gridLines = (film: Film) => (view.get().guides.includes('grid') ? { x: columns(film.width), y: columns(film.height, film.height / film.width) } : { x: [], y: [] });
const columns = (size: number, share = 1): number[] => { const n = Math.max(2, Math.round(12 * share)); return Array.from({ length: n + 1 }, (_, i) => (i / n - 0.5) * size); };

/** More names than this would only hide the film. */
const MOST_TAGS = 8;

/** What lies in a page, so that somebody can click the thing they mean instead of writing down what finds it. */
function PageParts({ film, what, T }: { film: Film; what: string; T: number }) {
  const [id, name] = splitEffect(what);
  const page = pageAround(film, id)?.id;
  const [parts, setParts] = useState<Awaited<ReturnType<typeof screen.parts>>>([]);
  useEffect(() => { let on = true; if (page) void screen.parts(page, T).then((list) => { if (on) setParts(list); }); return () => { on = false; }; }, [page, T, film]);
  const size = ({ box: b }: { box: Box }) => (b.right - b.left) * (b.bottom - b.top);
  const choose = (part: (typeof parts)[number]) => {
    view.set({ taking: null });
    const found = name === 'select' ? part.select : part.known ?? part.select;
    void edit([{ set: id, [name]: found }], `${id}: ${part.name || found}`);
  };
  // Small things lie on top of large ones.
  return <g className="page-parts">{parts.filter((p) => !p.away && !p.covered && p.known !== id).sort((a, b) => size(b) - size(a)).map((p, i) => (
    <rect key={`${p.select}${i}`} x={p.box.left} y={p.box.top} width={p.box.right - p.box.left} height={p.box.bottom - p.box.top} data-part={p.select} onPointerDown={(e) => { e.stopPropagation(); choose(p); }}><title>{`${p.kind}${p.name ? ` “${p.name}”` : ''}`}</title></rect>
  ))}</g>;
}

/** Everything drawn over the film: what is selected, what an agent has just changed, guides, and what requests point at. */
function Marks({ film, scale, doing, guides }: { film: Film; scale: number; doing: Doing | null; guides: string[] }) {
  const { part, taking } = { part: view.use((s) => s.part), taking: view.use((s) => s.taking) };
  const { selected, tool, hover, about } = { selected: view.use((s) => s.selected), tool: view.use((s) => s.tool), hover: view.use((s) => s.hover), about: view.use((s) => s.about) };
  const fresh = studio.use((s) => s.fresh);
  const log = studio.use((s) => s.log);
  const playing = usePlaying();
  const T = useFrame();
  const [drawn, setDrawn] = useState(0);
  useEffect(() => screen.onDraw(() => { if (!player.playing) setDrawn((n) => n + 1); }), []);
  const { width, height } = film;
  const all = useMemo(() => (playing ? [] : screen.seen()), [drawn, playing, film, T]);
  const px = 1 / scale;
  const outline = (s: Seen) => s.corners.map((c) => c.join()).join(' ');
  const chosen = all.filter((s) => selected.includes(s.id));
  const main = tool !== 'point' && !part && !taking && selected.length === 1 ? chosen.find((s) => s.copy === 0) : undefined;
  // A group that is new stands for what is in it.
  const lit = all.filter((s) => fresh[s.id] && !selected.includes(s.id) && !s.loose && !s.path.some((id) => fresh[id]));
  const pointed = hover !== null && !selected.includes(hover) ? all.filter((s) => s.id === hover) : [];
  const pins = log.filter((e) => e.kind === 'say' && (e.task === 'open' || e.task === 'doing') && e.about?.T !== undefined && T >= e.about.T - 250 && T <= (e.about.until ?? e.about.T) + 250);
  const top = main && gripAt(main, [0, -1]);
  const away = main && top && (() => { const [cx, cy] = gripAt(main, [0, 0]); const long = Math.hypot(top[0] - cx, top[1] - cy) || 1; return [top[0] + ((top[0] - cx) / long) * 22 * px, top[1] + ((top[1] - cy) / long) * 22 * px] as Point; })();
  const region = doing?.area ?? (about.region && { left: about.region[0], top: about.region[1], right: about.region[0] + about.region[2], bottom: about.region[1] + about.region[3] });
  return (
    <>
      <svg className="marks" viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`} aria-hidden="true">
        {guides.includes('grid') && <g className="guides">{columns(width).map((x) => <line key={`x${x}`} x1={x} x2={x} y1={-height / 2} y2={height / 2} />)}{columns(height, height / width).map((y) => <line key={`y${y}`} y1={y} y2={y} x1={-width / 2} x2={width / 2} />)}</g>}
        {guides.includes('safe') && <g className="guides"><rect x={-width * 0.465} y={-height * 0.465} width={width * 0.93} height={height * 0.93} /><rect x={-width * 0.45} y={-height * 0.45} width={width * 0.9} height={height * 0.9} strokeDasharray="4 3" /><path d={`M${-width / 2} 0h${width * 0.02}M${width / 2} 0h${-width * 0.02}M0 ${-height / 2}v${height * 0.03}M0 ${height / 2}v${-height * 0.03}`} /></g>}
        {pointed.map((s, i) => <polygon key={i} className="pointed" points={outline(s)} />)}
        {lit.map((s, i) => <polygon key={i} className="fresh" points={outline(s)} />)}
        {tool !== 'point' && chosen.map((s, i) => <polygon key={i} className="chosen" points={outline(s)} />)}
        {tool === 'point' && all.filter((s) => about.layers?.includes(s.id)).map((s, i) => <polygon key={i} className="chosen dashed" points={outline(s)} />)}
        {doing?.guides.map((g) => <line key={`${g.axis}${g.at}`} className="met" {...(g.axis === 'x' ? { x1: g.at, x2: g.at, y1: -height, y2: height } : { y1: g.at, y2: g.at, x1: -width, x2: width })} />)}
        {main && top && away && !doing && (
          <g className="grips">
            <line x1={top[0]} y1={top[1]} x2={away[0]} y2={away[1]} />
            <circle cx={away[0]} cy={away[1]} r={4.5 * px} data-grip="turn" />
            {GRIPS.map((g) => { const [x, y] = gripAt(main, g); const r = (g[0] && g[1] ? 4 : 3) * px; return <rect key={g.join()} x={x - r} y={y - r} width={r * 2} height={r * 2} data-grip={g.join()} style={{ cursor: g[0] && g[1] ? (g[0] === g[1] ? 'nwse-resize' : 'nesw-resize') : g[0] ? 'ew-resize' : 'ns-resize' }} transform={`rotate(${main.rotation} ${x} ${y})`} />; })}
            <path className="pivot" d={`M${main.x - 7 * px} ${main.y}h${14 * px}M${main.x} ${main.y - 7 * px}v${14 * px}`} />
          </g>
        )}
        {part && <MaskMarks film={film} all={all} px={px} T={T} still={!!doing} />}
        {region && <rect className={tool === 'point' ? 'region' : 'lasso'} x={region.left} y={region.top} width={region.right - region.left} height={region.bottom - region.top} />}
        {(doing?.path ?? about.path) && <path className={taking ? 'taken' : 'region line'} d={doing?.path ?? about.path} />}
        {taking?.what === 'part' && <PageParts film={film} what={taking.effect} T={T} />}
        {pins.map((e) => e.kind === 'say' && e.about?.region && <rect key={e.id} className="asked" x={e.about.region[0]} y={e.about.region[1]} width={e.about.region[2]} height={e.about.region[3]} />)}
        {pins.map((e) => e.kind === 'say' && e.about?.path && <path key={e.id} className="asked" d={e.about.path} />)}
      </svg>
      {lit.length <= MOST_TAGS && lit.map((s, i) => <span key={`${s.id}${i}`} className="name-tag" style={{ left: `max(0px, ${((s.box.left + width / 2) / width) * 100}%)`, top: `clamp(0px, ${((s.box.bottom + height / 2) / height) * 100}%, 100% - 18px)` }}>{s.id}</span>)}
      {doing?.text && <span className="reading" style={{ left: (doing.at[0] + width / 2) * scale + 14, top: (doing.at[1] + height / 2) * scale + 16 }}>{doing.text}</span>}
      {pins.map((e, i) => { const spot = pinSpot(e as { about?: unknown }, all, width, height, i, px); return <button key={e.id} type="button" className="pin" data-state={e.kind === 'say' ? e.task : undefined} title={e.kind === 'say' ? e.text : ''} style={{ left: (spot[0] + width / 2) * scale, top: (spot[1] + height / 2) * scale }} onClick={() => showTalk(e.id)}>{e.id}</button>; })}
      {taking && !doing && <p className="advice"><Icon name={taking.what === 'outline' ? 'draw' : taking.what === 'part' ? 'point' : 'pipette'} />{ADVICE[taking.what]}</p>}
      {tool === 'point' && !doing && <p className="advice"><Icon name="point" />Drag a box, hold Shift to draw a line, or click a layer</p>}
    </>
  );
}

function pinSpot(e: { about?: unknown }, all: Seen[], width: number, height: number, i: number, px: number): Point {
  const about = e.about as { region?: number[]; path?: string; layers?: string[] };
  if (about.region) return [about.region[0]! + about.region[2]!, about.region[1]!];
  const start = about.path ? /^M(-?[\d.]+) (-?[\d.]+)/.exec(about.path) : null;
  if (start) return [Number(start[1]), Number(start[2])];
  const layer = all.find((s) => about.layers?.includes(s.id));
  return layer ? [Math.min(width / 2, layer.box.right), Math.max(-height / 2, layer.box.top)] : [-width / 2 + (22 + i * 26) * px, -height / 2 + 22 * px];
}

/** Takes the last step of anyone back, or brings it again. */
export const undo = () => { if (studio.get().undo) void attempt('undo'); };
export const redo = () => { if (studio.get().redo) void attempt('redo'); };
