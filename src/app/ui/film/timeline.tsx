import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as Press } from 'react';
import type { Edit } from '../../../film/edit.ts';
import { Draft, nextName } from '../../../film/draft.ts';
import { isHeard, isTrack, walk, type Film, type Layer, type Marker } from '../../../film/format.ts';
import { contentAt } from '../../../film/pace.ts';
import { drag, useCanvas, useSize, useWheel } from '../hooks.ts';
import { Button, Icon, Item, kindIcon, Menu, timecode, type IconName } from './bits.tsx';
import { at, board, heightAt, moveClip, Name, takePressed, TrackView, trimEdge } from './clips.tsx';
import { Curves } from './curves.tsx';
import { addFiles, clipsOf, deeds, outermost, pageAround, slipsOf } from './deeds.ts';
import { startTaking } from './taking.ts';
import { onFootage, peakOf, waveOf } from './footage.ts';
import { openMenu } from './menu.ts';
import { keepInView, panBy, spanNow, useSpan, zoomAll, zoomBy, zoomShare, zoomTo, type Span } from './lane.ts';
import { player, useFrame, usePlayer, usePlaying } from './player.ts';
import { clock, magnets, matesOf, ROW, rowsOf, rulerSteps, snap, type Row } from './rows.ts';
import { noLine, Strip } from './strip.tsx';
import { showFilm } from './source.ts';
import { Mixer, MixerButton } from './mixer.tsx';
import { mixing } from './mixing.ts';
import { attempt, draft, edit, select, showTalk, studio, toggle, useFilm, view } from './store.ts';
import { changeKeys, keyName, wordsFor } from './values.ts';

const STRIP = 40;

export function Timeline() {
  const film = useFilm();
  const [ref, { width }] = useSize<HTMLDivElement>();
  const graph = view.use((s) => s.graph);
  const tool = view.use((s) => s.tool);
  const mixer = mixing.use((s) => s.open);
  useLayoutEffect(() => { if (width) view.set({ lane: width }); }, [width]);
  const span = useSpan();
  const tracks = useRef<HTMLDivElement>(null);
  useWheel(tracks, (event) => {
    const x = event.clientX - ref.current!.getBoundingClientRect().left;
    if (event.ctrlKey || event.metaKey) { event.preventDefault(); if (x >= 0) zoomBy(Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.0022)), x); return; }
    const across = event.shiftKey ? event.deltaY || event.deltaX : Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : 0;
    if (across) { event.preventDefault(); panBy(across * (event.deltaMode ? 24 : 1)); }
  });
  return (
    <footer className="timeline" aria-label="Timeline">
      <Transport />
      <div className="low">
      <div className="tracks" ref={tracks} data-graph={graph || undefined} data-tool={tool} style={{ '--from': span.from, '--px': span.px } as CSSProperties}
        onPointerDownCapture={(event) => { if (event.button === 0 && (event.target as Element).closest('.lane')) showFilm(); }}>
        <div className="tree corner"><b>{graph ? 'Curves' : 'Layers'}</b><AddLayer /></div>
        <div className="lane" ref={ref}><Ruler film={film} span={span} width={width} /></div>
        <div className="tree corner"><span>Markers</span><Button icon="flag" label="Mark this moment" hint="M" onClick={() => addMarker()} /></div>
        <Markers film={film} />
        <div className="tree corner"><span>Frames</span></div>
        <div className="lane"><Strip film={film} span={span} width={width} height={STRIP} /></div>
        {graph ? <Curves film={film} span={span} width={width} /> : <Rows film={film} />}
        <Over film={film} />
      </div>
      {mixer && <Mixer />}
      </div>
    </footer>
  );
}

// The control row

function Timecode() {
  const fps = studio.use((s) => s.film!.fps);
  const T = useFrame();
  return <><output aria-label="Playhead">{timecode(T, fps)}</output><small className="frame-number">{Math.round((T * fps) / 1000)} f</small></>;
}

const SPEEDS = [0.1, 0.25, 0.5, 1, 1.5, 2];
function Transport() {
  const playing = usePlaying();
  const { speed, loop, muted, range } = { speed: usePlayer((p) => p.speed), loop: usePlayer((p) => p.loop), muted: usePlayer((p) => p.muted), range: usePlayer((p) => p.range) };
  const graph = view.use((s) => s.graph);
  const { snapping, ripple, linked, tool } = { snapping: view.use((s) => s.snapping), ripple: view.use((s) => s.ripple), linked: view.use((s) => s.linked), tool: view.use((s) => s.tool) };
  const sound = studio.use((s) => s.sound !== null);
  const cutting = studio.use((s) => s.film!.layers.some(isTrack));
  const span = useSpan();
  return (
    <div className="transport">
      <Timecode />
      <i className="rule" />
      <Button icon="back" label="One frame back" hint="←" onClick={() => { showFilm(); player.step(-1); }} />
      <Button icon={playing ? 'pause' : 'play'} solid label={playing ? 'Pause' : 'Play'} hint="Space" onClick={() => player.toggle()} />
      <Button icon="next" label="One frame on" hint="→" onClick={() => { showFilm(); player.step(1); }} />
      <Button icon="loop" label="Play again and again" on={loop} onClick={() => player.set({ loop: !loop })} />
      <Menu label="Speed" text={`${speed}×`}>{SPEEDS.map((s) => <Item key={s} on={s === speed} onClick={() => player.set({ speed: s })}>{s === 1 ? 'Full speed' : `${s} ×`}</Item>)}</Menu>
      {sound && <Button icon={muted ? 'mute' : 'speaker'} label={muted ? 'Sound on' : 'Sound off'} onClick={() => player.set({ muted: !muted })} />}
      <i className="rule" />
      <Button icon="from" label="Play from here" hint="I" on={!!range && range[0] > 0} onClick={() => setRange('from')} />
      <Button icon="until" label="Play until here" hint="O" on={!!range && range[1] < player.length} onClick={() => setRange('until')} />
      {range && <Button className="quiet" onClick={() => player.set({ range: null })}>Whole film</Button>}
      <span className="grow" />
      {cutting && !graph && <>
        <Button icon="select" label="Select and move clips" hint="V" on={tool === 'select'} className="human" onClick={() => view.set({ tool: 'select' })} />
        <Button icon="trim" label="Trim: edges take along what comes after, the picture shows another part, the name slides the clip" hint="T" on={tool === 'trim'} className="human" onClick={() => view.set({ tool: 'trim' })} />
        <Button icon="blade" label="Cut clips where you click, with Shift all tracks" hint="B" on={tool === 'blade'} className="human" onClick={() => view.set({ tool: 'blade' })} />
        <i className="rule" />
        <Button icon="ripple" label="What comes after a clip keeps close to it" hint="R" on={ripple} onClick={() => view.set({ ripple: !ripple })} />
        <Button icon="link" label="Picture and sound go together" hint="Shift L" on={linked} onClick={() => view.set({ linked: !linked })} />
      </>}
      <Button icon="snap" label="Dragged things meet others nearby" hint="Shift S" on={snapping} onClick={() => view.set({ snapping: !snapping })} />
      <i className="rule" />
      <Button icon="layers" on={!graph} onClick={() => view.set({ graph: false })} title="Layers (Shift G)">Layers</Button>
      <Button icon="curve" on={graph} onClick={() => view.set({ graph: true })} title="Curves (Shift G)">Curves</Button>
      <MixerButton />
      <i className="rule" />
      <Button icon="zoom" label="Show the whole film" hint="0" onClick={zoomAll} />
      <input type="range" className="zoom" aria-label="Zoom of the timeline" min={0} max={1} step={0.001} value={zoomShare(span)} onChange={(event) => zoomTo(Number(event.target.value))} />
    </div>
  );
}

/** Sets where playing starts or stops, at the playhead. */
export function setRange(side: 'from' | 'until') {
  const { T, length, frame } = player;
  const [from, to] = player.bounds;
  const next: [number, number] = side === 'from' ? [T, to > T + frame ? to : length] : [from < T ? from : 0, Math.min(length, T + frame)];
  player.set({ range: next[0] <= 0 && next[1] >= length ? null : next });
}

const STARTER = `<main style="font: 28px/1.5 Inter; padding: 80px">
  <h1 style="font-size: 72px; line-height: 1; margin: 0 0 24px">Your page</h1>
  <p>Give it an address on the right, such as https://example.com, or write its HTML there.</p>
</main>`;
const KINDS: Array<[IconName, string, () => Record<string, unknown>]> = [
  ['text', 'Text', () => ({ type: 'text', text: 'Words' })],
  ['shape', 'Rectangle', () => ({ id: 'rectangle', type: 'shape', width: 480, height: 270, fill: '#ed5909' })],
  ['adjust', 'Ellipse', () => ({ id: 'ellipse', type: 'shape', shape: 'ellipse', width: 320, height: 320, fill: '#ed5909' })],
  ['folder', 'Empty group', () => ({ type: 'group', layers: [] })],
  ['web', 'Web page', () => ({ id: 'page', type: 'web', width: 1280, height: 720, fill: '#ffffff', html: STARTER })],
  ['camera', 'Camera', () => ({ type: 'camera' })],
  ['adjust', 'Colour over everything', () => ({ id: 'finish', type: 'adjust', effects: [{ type: 'grade' }] })],
];
/** What a live page can hold besides ordinary layers. Its times count in the page. */
const INSIDE: Array<[IconName, string, (at: number) => Record<string, unknown>]> = [
  ['select', 'Pointer', () => ({ type: 'pointer' })],
  ['click', 'Click', (at) => ({ id: 'click', type: 'act', do: 'click', at })],
  ['text', 'Typing', (at) => ({ id: 'typing', type: 'act', do: 'type', text: 'Hello', at })],
  ['click', 'Scrolling', (at) => ({ id: 'scroll', type: 'act', do: 'scroll', to: 600, at })],
  ['target', 'Part of the page', () => ({ id: 'part', type: 'element', select: 'h1' })],
];
function AddLayer() {
  const film = studio.use((s) => s.film);
  const page = pageAround(film, view.use((s) => s.selected).at(-1));
  const into = (make: (at: number) => Record<string, unknown>, name: string) => addLayer(make(Math.max(0, Math.round(new Draft(film!).timeIn(page!.id, player.shown)))), name, page!.id).then((id) => {
    // Most of them are about something in the page, which is easiest to point at.
    const field = { 'Part of the page': 'select', Click: 'on', Typing: 'on' }[name];
    if (id && field) startTaking({ effect: `${id}.${field}`, what: 'part' });
  });
  return (
    <Menu icon="plus" label="Add a layer" side="end">
      {page && <>
        {INSIDE.filter(([, name]) => name !== 'Pointer' || !page.layers?.some((l) => l.type === 'pointer')).map(([icon, name, make]) => <Item key={name} icon={icon} note={`in ${page.id}`} onClick={() => void into(make, name)}>{name}</Item>)}
        <hr />
      </>}
      {KINDS.map(([icon, name, make]) => <Item key={name} icon={icon} onClick={() => void addLayer({ ...make(), ...(name === 'Text' || name === 'Rectangle' || name === 'Ellipse' ? { at: Math.round(player.shown) } : {}) }, name)}>{name}</Item>)}
      <hr />
      <Item icon="tracks" onClick={() => deeds.addTrack('picture')}>Track for pictures</Item>
      <Item icon="sound" onClick={() => deeds.addTrack('sound')}>Track for sound</Item>
      <hr />
      <Item icon="image" onClick={() => void addFiles()}>Picture, video or sound…</Item>
    </Menu>
  );
}
async function addLayer(layer: Record<string, unknown>, name: string, into?: string) { const { ids } = new Draft(studio.get().film!); const id = typeof layer.id === 'string' && ids.has(layer.id) ? nextName(layer.id, ids) : layer.id; const touched = await edit([{ add: { ...layer, ...(id ? { id } : {}) }, ...(into ? { in: into } : {}) }], `Added ${name.toLowerCase()}`); if (touched) select(touched.slice(-1)); return touched?.at(-1) ?? null; }

export function addMarker() {
  const taken = new Set((studio.get().film!.markers ?? []).map((m) => m.name));
  let n = taken.size + 1;
  while (taken.has(`mark ${n}`)) n++;
  void edit([{ mark: `mark ${n}`, at: Math.round(player.shown), kind: 'cue' }], `Marked ${clock(player.shown)}`);
}

// Ruler and markers

function Ruler({ film, span, width }: { film: Film; span: Span; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const range = usePlayer((p) => p.range);
  const pointing = view.use((s) => s.tool === 'point');
  const frame = 1000 / film.fps;
  const [ready, setReady] = useState(false);
  useEffect(() => { void document.fonts.load("11px 'Geist Mono Variable'").then(() => setReady(true)); }, []);
  useCanvas(canvas, width, 25, (context) => {
    const { label, line, frames } = rulerSteps(span.px, frame);
    const end = Math.min(film.length, span.from + width / span.px);
    context.fillStyle = '#9a9a9a';
    for (let i = Math.max(0, Math.floor(span.from / line)); i * line <= end + 1e-6; i++) {
      const x = Math.round((i * line - span.from) * span.px);
      const tall = Math.abs(i * line / label - Math.round((i * line) / label)) < 1e-6;
      context.fillRect(x, tall ? 0 : 19, 1, tall ? 25 : 6);
    }
    context.fillStyle = '#555';
    context.font = "11px 'Geist Mono Variable', monospace";
    context.textBaseline = 'alphabetic';
    for (let i = Math.max(0, Math.floor(span.from / label)); i * label <= end + 1e-6; i++) {
      const T = i * label;
      const x = (T - span.from) * span.px;
      if (x > width - 14) continue;
      const seconds = Math.abs(T / 1000 - Math.round(T / 1000)) < 1e-6;
      const text = seconds ? (T >= 60_000 ? clock(T, 0) : `${Math.round(T / 1000)}s`) : frames ? `${Math.round((T % 1000) / frame)}f` : label >= 100 ? `.${Math.round((T % 1000) / 100)}` : `.${String(Math.round(T % 1000)).padStart(3, '0')}`;
      context.fillStyle = seconds ? '#444' : '#7a7a7a';
      context.fillText(text, Math.round(x) + 5, 12);
    }
    const stop = (film.length - span.from) * span.px;
    if (stop < width) { context.fillStyle = 'rgb(0 0 0 / 5%)'; context.fillRect(stop, 0, width - stop, 25); }
  }, [span, film.fps, film.length, ready]);

  const press = (event: Press<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const { left } = event.currentTarget.getBoundingClientRect();
    const time = (x: number, fine: boolean) => { const { from, px } = spanNow(); const T = Math.max(0, Math.min(film.length, from + (x - left) / px)); return fine ? T : Math.min(Math.round(T / frame) * frame, film.length); };
    const start = time(event.clientX, false);
    if (pointing) {
      const { about } = view.get();
      drag(event, {
        move: (_dx, _dy, e) => { const T = time(e.clientX, false); view.set({ about: { ...about, T: Math.min(start, T), until: Math.max(start, T) } }); },
        click: () => { player.pause(); player.seek(start); view.set({ about: { ...about, T: start, until: undefined } }); },
        cancel: () => view.set({ about }),
      });
      return;
    }
    const was = player.playing;
    player.pause();
    player.scrub(start);
    drag(event, { move: (_dx, _dy, e) => { player.scrub(time(e.clientX, e.altKey)); keepInView(player.T); }, end: () => { if (was) player.play(); }, click: () => { if (was) player.play(); } });
  };
  return (
    <div className="ruler" onPointerDown={press} title={pointing ? 'Click a moment or drag over a stretch' : undefined} data-pointing={pointing || undefined}>
      <canvas ref={canvas} aria-hidden="true" />
      {range && <Range range={range} length={film.length} />}
    </div>
  );
}

function Range({ range: [from, to], length }: { range: [number, number]; length: number }) {
  const pull = (side: 0 | 1) => (event: Press) => {
    event.stopPropagation();
    const start = side ? to : from;
    drag(event, { move: (dx) => { const { px } = spanNow(); const T = snap(start + dx / px, magnets(studio.get().film!, rowsOf(studio.get().film!, view.get().open), new Set(), player.T), 6 / px, player.frame).T; player.set({ range: side ? [from, Math.max(from + player.frame, Math.min(length, T))] : [Math.max(0, Math.min(to - player.frame, T)), to] }); } });
  };
  return <div className="played at long" style={at(from, to - from)}><i onPointerDown={pull(0)} /><i onPointerDown={pull(1)} /></div>;
}

const FLAGS: Record<NonNullable<Marker['kind']>, IconName> = { scene: 'flag', beat: 'beat', cue: 'flag', hold: 'eye' };
function Markers({ film }: { film: Film }) {
  const log = studio.use((s) => s.log);
  const tasks = log.filter((e) => e.kind === 'say' && e.task && e.task !== 'done' && e.about?.T !== undefined);
  const move = (marker: Marker) => (event: Press) => {
    if (event.button !== 0) return;
    const targets = magnets(film, rowsOf(film, view.get().open), new Set(), player.T).filter((T) => T !== marker.at);
    let edits: Edit[] | null = null;
    drag(event, {
      move: (dx) => { const { px } = spanNow(); const { T, met } = snap(Math.max(0, Math.min(film.length, marker.at + dx / px)), view.get().snapping ? targets : [], 6 / px, player.frame); edits = [{ mark: marker.name, at: T }]; draft(edits); view.set({ line: met ?? T }); },
      end: () => { noLine(); void edit(edits!, `Moved ${marker.name} to ${clock(studio.get().film!.markers!.find((m) => m.name === marker.name)!.at)}`); },
      click: () => { player.pause(); player.seek(marker.at); },
      cancel: () => { noLine(); draft(null); },
    });
  };
  return (
    <div className="lane markers">
      {(film.markers ?? []).map((m) => (
        <button key={m.name} type="button" className={m.length ? 'marker at long hold' : 'marker at'} style={at(m.at, m.length)} data-kind={m.kind ?? 'cue'} title={`${m.name}, ${clock(m.at)}. Drag to move, Delete to take away`} onPointerDown={move(m)}
          onKeyDown={(event) => { if (event.key === 'Delete') { event.stopPropagation(); void edit([{ unmark: m.name }], `Took away the marker ${m.name}`); } }}>
          <Icon name={FLAGS[m.kind ?? 'cue']} solid={m.kind !== 'hold'} /><span>{m.name}</span>
        </button>
      ))}
      {tasks.map((t) => t.kind === 'say' && <button key={t.id} type="button" className="request at" data-state={t.task} style={at(t.about!.T!)} title={t.text} onClick={() => { player.pause(); player.seek(t.about!.T!); showTalk(t.id); }}>{t.id}</button>)}
    </div>
  );
}

// What lies over all lanes

function Over({ film }: { film: Film }) {
  const head = useRef<HTMLElement>(null);
  const people = studio.use((s) => s.people);
  const about = view.use((s) => s.about);
  const line = view.use((s) => s.line);
  const reading = view.use((s) => s.reading);
  useEffect(() => { const follow = () => head.current?.style.setProperty('--t', String(player.playing ? player.T : player.shown)); follow(); return player.subscribe(follow); }, []);
  return (
    <div className="over" aria-hidden="true">
      {people.map((p) => p.looking && <div key={p.id} className="gaze at long" style={at(Math.max(0, p.looking.from), Math.max(1000 / film.fps, Math.min(film.length, p.looking.to) - Math.max(0, p.looking.from)))} />)}
      {about.T !== undefined && about.until !== undefined && <div className="stretch at long" style={at(about.T, about.until - about.T)} />}
      {line !== null && <div className="met at" style={at(line)}><b>{clock(line)}{reading !== null && <i>{reading}</i>}</b></div>}
      <i className="playhead at" ref={head} />
    </div>
  );
}

// Layers

/** The ids of a list that are in another one, written so that they are easy to compare. */
const among = (ids: Iterable<string>, all: { has(id: string): boolean }): string => { const own = [...ids].filter((id) => all.has(id)); return own.length ? `,${own.join()},` : ''; };

function Rows({ film }: { film: Film }) {
  const open = view.use((s) => s.open);
  const selected = view.use((s) => s.selected);
  const keys = view.use((s) => s.keys);
  const hover = view.use((s) => s.hover);
  const heights = view.use((s) => s.heights);
  const gap = view.use((s) => s.gap);
  const joint = view.use((s) => s.joint);
  const tool = view.use((s) => s.tool);
  const fresh = studio.use((s) => s.fresh);
  const rows = useMemo(() => rowsOf(film, open, heights), [film, open, heights]);
  const [ref, { height }] = useSize<HTMLDivElement>();
  const [top, setTop] = useState(0);
  const [drop, setDrop] = useState<{ row: number; into: boolean } | null>(null);
  const [box, setBox] = useState<{ T0: number; T1: number; y0: number; y1: number } | null>(null);
  const whole = rows.length ? rows.at(-1)!.top + rows.at(-1)!.height : 0;
  const seen = rows.filter((r) => r.top + r.height > top - 2 * ROW && r.top < top + (height || 400) + 2 * ROW);
  const cutting = rows.some((r) => r.clips);
  const chosen = useMemo(() => new Set(selected), [selected]);
  const mates = useMemo(() => (cutting ? matesOf(film, selected) : new Set<string>()), [film, selected, cutting]);
  const slips = cutting ? slipsOf(film) : new Map<string, number>();
  board.rows = rows;
  useLayoutEffect(() => { board.element = ref.current; return () => { board.element = null; }; }, []);

  // A layer picked somewhere else comes into view.
  const latest = selected.at(-1);
  useEffect(() => {
    if (latest === undefined || !ref.current) return;
    const row = rows.find((r) => r.key === latest) ?? rows.find((r) => r.clips?.some((c) => c.layer.id === latest));
    if (!row) return;
    const list = ref.current;
    if (row.top < list.scrollTop) list.scrollTop = row.top; else if (row.top + row.height > list.scrollTop + list.clientHeight) list.scrollTop = row.top + row.height - list.clientHeight;
  }, [latest]);

  const reorder = (row: Row) => (event: Press<HTMLElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, input')) return;
    const more = event.ctrlKey || event.metaKey;
    const { selected: before } = view.get();
    if (event.shiftKey && before.length) {
      const ids = rows.filter((r) => !r.property).map((r) => r.key);
      const [a, b] = [ids.indexOf(before.at(-1)!), ids.indexOf(row.layer.id)];
      select(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
      return;
    }
    if (more || !before.includes(row.layer.id)) select([row.layer.id], more);
    let target: { row: number; into: boolean } | null = null;
    drag(event, {
      move: (_dx, _dy, e) => {
        const y = heightAt(e.clientY);
        const i = Math.max(0, rows.findLastIndex((r) => y >= r.top));
        const over = rows[i];
        const share = over ? (y - over.top) / over.height : 0;
        const into = !!over?.layer.layers && !over.property && share > 0.3 && share < 0.7 && !view.get().selected.includes(over.layer.id);
        target = { row: into || share < 0.5 ? i : i + 1, into };
        setDrop(target);
      },
      end: () => { setDrop(null); if (target) void place(rows, target, view.get().selected); },
      cancel: () => setDrop(null),
      click: () => { if (!more && view.get().selected.length > 1) select([row.layer.id]); },
    });
  };

  /** Where nothing lies: a click takes a gap or lets go of everything, a drag draws a box around what to select. */
  const lasso = (event: Press<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const pressed = takePressed();
    if (event.button !== 0 || target.closest('.tree, .bar, .clip, .key, .cut, .joint, button, input')) return;
    const left = event.currentTarget.getBoundingClientRect().left + event.currentTarget.querySelector<HTMLElement>('.tree')!.offsetWidth;
    const more = event.shiftKey || event.ctrlKey || event.metaKey;
    const before = more ? view.get().selected : [];
    const timeAt = (x: number) => { const { from, px } = spanNow(); return from + (x - left) / px; };
    const [T0, y0] = [timeAt(event.clientX), heightAt(event.clientY)];
    drag(event, {
      move: (_dx, _dy, e) => {
        const [T1, y1] = [timeAt(Math.max(left, e.clientX)), heightAt(e.clientY)];
        const [[a, b], [c, d]] = [[Math.min(T0, T1), Math.max(T0, T1)], [Math.min(y0, y1), Math.max(y0, y1)]] as const;
        setBox({ T0: a, T1: b, y0: c, y1: d });
        const met = rows.filter((r) => r.top < d && r.top + r.height > c && !r.property).flatMap((r) => (r.clips ? r.clips.filter((l) => l.start < b && l.end > a).map((l) => l.layer.id) : r.start < b && r.end > a ? [r.key] : []));
        const next = [...new Set([...before, ...met])];
        if (next.join() !== view.get().selected.join()) select(next);
      },
      end: () => setBox(null), cancel: () => { setBox(null); select(before); },
      click: () => { if (!more) select([]); if (pressed) view.set({ gap: pressed }); },
    });
  };

  return (
    <div className="rows" ref={ref} onScroll={(event) => setTop(event.currentTarget.scrollTop)} onPointerDown={lasso}>
      <div className="all" style={{ height: whole }}>
        {seen.map((row) => (row.clips
          ? <TrackView key={row.key} row={row} files={film.media} chosen={among(row.clips.map((c) => c.layer.id), chosen)} mates={among(row.clips.map((c) => c.layer.id), mates)} slips={slips.size ? row.clips.flatMap((c) => { const off = slips.get(c.layer.id); return off ? [`${c.layer.id} ${off}`] : []; }).join() : ''}
              fresh={among([row.key, ...row.clips.map((c) => c.layer.id)], { has: (id) => id in fresh })} selected={chosen.has(row.key)} hover={hover === row.key} gap={gap?.track === row.key ? gap : null} joint={joint && row.clips.some((c) => c.layer.id === joint.id) ? `${joint.side} ${joint.id}` : ''} tool={tool} onTree={reorder(row)} />
          : <RowView key={row.key} row={row} top={row.top} selected={chosen.has(row.layer.id)} hover={hover === row.layer.id} keys={keys} fresh={fresh[row.layer.id]?.who ?? null} onTree={reorder(row)} length={film.length} />))}
        {drop && <i className={drop.into ? 'drop into' : 'drop'} style={{ top: rows[drop.row]?.top ?? whole, ...(drop.into ? { height: rows[drop.row]!.height } : {}) }} />}
        {box && <div className="box"><i className="at long" style={{ ...at(box.T0, box.T1 - box.T0), top: box.y0, height: box.y1 - box.y0 }} /></div>}
      </div>
      {!rows.length && <p className="empty">No layers yet. Add one with +, drop files here, or tell the agent what the film should be.</p>}
    </div>
  );
}

/** Rows go from front to back, the film's list from back to front. Tracks for sound go the other way round, the first one on top. */
async function place(rows: Row[], { row, into }: { row: number; into: boolean }, ids: string[]) {
  if (into) { await edit([{ order: ids, in: rows[row]!.layer.id }], `Put ${ids.join(', ')} into ${rows[row]!.layer.id}`); return; }
  const free = (r: Row | undefined) => r && !r.property && !ids.includes(r.layer.id);
  const [above, below] = [rows.slice(0, row).findLast(free), rows.slice(row).find(free)];
  const names = ids.join(', ');
  const heard = (r: Row | undefined) => isTrack(r?.layer) && r!.layer.track === 'sound';
  if (ids.every((id) => heard(rows.find((r) => r.key === id)))) {
    if (heard(above)) await edit([{ order: ids, after: above!.layer.id }], `Moved ${names} below ${above!.layer.id}`); else if (heard(below)) await edit([{ order: ids, before: below!.layer.id }], `Moved ${names} above ${below!.layer.id}`);
    return;
  }
  // Right under an open group's own row means in front of everything inside it.
  if (below && above && below.parent?.id === above.layer.id) await edit([{ order: ids, after: below.layer.id }], `Moved ${names}`);
  else if (above && (!below || below.depth <= above.depth)) await edit([{ order: ids, before: above.layer.id }], `Moved ${names} behind ${above.layer.id}`);
  else if (below) await edit([{ order: ids, after: below.layer.id }], `Moved ${names} in front of ${below.layer.id}`);
}

const lengthInside = (film: Film, ids: readonly string[]): string[] => {
  const list: string[] = [];
  const visit = (layers: Layer[], inside: boolean) => { for (const l of layers) { const own = inside || ids.includes(l.id); if (own) list.push(l.id); if (l.layers) visit(l.layers, own); } };
  visit(film.layers, false);
  return list;
};
function dragBar(event: Press<HTMLElement>, row: Row, side: 'move' | 'from' | 'to') {
  if (event.button !== 0) return;
  event.stopPropagation();
  const film = studio.get().film!;
  const { id } = row.layer;
  // A clip follows the rules of its track, wherever it is grabbed.
  if (clipsOf(film).has(id)) { if (side === 'move') moveClip(event, id); else trimEdge(event, id, side); return; }
  const more = event.shiftKey || event.ctrlKey || event.metaKey;
  if (more || !view.get().selected.includes(id)) select([id], more);
  const ids = side === 'move' ? outermost(film, view.get().selected) : [id];
  if (!ids.length) return;
  const targets = magnets(film, rowsOf(film, view.get().open), new Set(lengthInside(film, ids)), player.shown);
  let edits: Edit[] | null = null;
  drag(event, {
    move: (dx, _dy, e) => {
      const { px } = spanNow();
      const near = view.get().snapping && !e.altKey ? targets : [];
      const by = dx / px;
      const frame = e.altKey ? 1 : player.frame;
      if (side === 'move') {
        const [a, b] = [snap(row.start + by, near, 6 / px, frame), snap(row.end + by, near, 6 / px, frame)];
        // Whichever end is closer to something meets it.
        const useEnd = a.met === null && b.met !== null || a.met !== null && b.met !== null && Math.abs(b.T - row.end - by) < Math.abs(a.T - row.start - by);
        const shift = Number((useEnd ? b.T - row.end : a.T - row.start).toFixed(3));
        edits = [{ shift: ids, by: shift }];
        view.set({ line: useEnd ? b.T : a.T });
      } else {
        const { T } = snap(Math.max(0, Math.min(film.length, (side === 'from' ? row.start : row.end) + by)), near, 6 / px, frame);
        edits = [{ trim: id, [side]: T }];
        view.set({ line: T });
      }
      draft(edits);
    },
    end: () => { noLine(); if (edits) void edit(edits, side === 'move' ? `Moved ${ids.join(', ')} in time` : `${id} ${side === 'from' ? 'starts' : 'ends'} at ${clock(Number(edits[0]![side]))}`); },
    cancel: () => { noLine(); draft(null); },
    click: () => { if (!more && view.get().selected.length > 1) select([id]); },
  });
}

function dragKeys(event: Press<HTMLElement>, row: Row, t: number, names: string[]) {
  if (event.button !== 0) return;
  event.stopPropagation();
  const film = studio.get().film!;
  const more = event.shiftKey || event.ctrlKey || event.metaKey;
  const had = view.get().keys;
  const on = names.every((n) => had.includes(n));
  const keys = more ? (on ? had.filter((k) => !names.includes(k)) : [...new Set([...had, ...names])]) : on ? had : names;
  view.set({ keys, selected: more || view.get().selected.includes(row.layer.id) ? [...new Set([...view.get().selected, row.layer.id])] : [row.layer.id], tab: 'layer' });
  const start = row.when(t);
  const targets = magnets(film, rowsOf(film, view.get().open), new Set([row.layer.id]), player.shown);
  let result: ReturnType<typeof changeKeys> | null = null;
  drag(event, {
    move: (dx, _dy, e) => {
      const { px } = spanNow();
      const { T, met } = snap(start + dx / px, view.get().snapping && !e.altKey ? targets : [], 6 / px, e.altKey ? 1 : player.frame);
      result = changeKeys(film, keys, (k) => ({ ...k, t: k.t + row.own(T) - t }));
      draft(result.edits);
      view.set({ line: met ?? T, keys: result.keys });
    },
    end: () => { noLine(); if (result) void edit(result.edits, `Moved ${keys.length === 1 ? 'a key' : `${keys.length} keys`} of ${[...new Set(keys.map((k) => k.slice(0, k.indexOf('.'))))].join(', ')}`); },
    cancel: () => { noLine(); draft(null); view.set({ keys }); },
    click: () => { player.pause(); player.seek(start); if (!more && keys.length > names.length) view.set({ keys: names }); },
  });
}

interface RowProps { row: Row; top: number; selected: boolean; hover: boolean; keys: string[]; fresh: string | null; length: number; onTree(event: Press<HTMLElement>): void }
const RowView = memo(function RowView({ row, top, selected, hover, keys, fresh, onTree, length }: RowProps) {
  const { layer, depth, foldable, open, property } = row;
  const [renaming, setRenaming] = useState(false);
  const { id } = layer;
  if (property) return (
    <div className="track property" data-selected={selected || undefined} style={{ top }}>
      <div className="tree" style={{ paddingLeft: 30 + depth * 18 }} onPointerDown={() => { select([id]); view.set({ curve: property.address }); }}><span className="name">{wordsFor(property.name)}</span>{property.rule && <small className="rule-text" title={property.rule}>ƒ {property.rule}</small>}<Button icon="curve" label="Show its curve" onClick={() => { select([id]); view.set({ curve: property.address, graph: true }); }} /></div>
      <div className="lane">{property.keys.length > 0 && <i className="line at long" style={at(Math.min(row.when(property.keys[0]!.t), row.when(property.keys.at(-1)!.t)), Math.abs(row.when(property.keys.at(-1)!.t) - row.when(property.keys[0]!.t)))} />}<Keys row={row} times={property.keys.map((k) => ({ t: k.t, names: [keyName(property.address, k.t)] }))} keys={keys} /></div>
    </div>
  );
  const hidden = layer.hidden === true;
  return (
    <div className="track" data-selected={selected || undefined} data-hover={hover || undefined} data-hidden={hidden || undefined} data-fresh={fresh !== null || undefined} style={{ top }} onPointerEnter={() => view.set({ hover: id })} onPointerLeave={() => view.set({ hover: null })}>
      <div className="tree" style={{ paddingLeft: 6 + depth * 18 }} onPointerDown={onTree} onDoubleClick={(event) => { if (!(event.target as HTMLElement).closest('button')) setRenaming(true); }}>
        {foldable ? <button type="button" className="fold" aria-expanded={open} aria-label={open ? `Fold ${id}` : `Unfold ${id}`} onClick={() => view.set({ open: toggle(view.get().open, id) })}><Icon name="right" /></button> : <span className="fold" />}
        <Icon name={isHeard(layer) ? 'sound' : kindIcon(layer)} />
        <Name id={id} note={layer.note} renaming={renaming} onDone={() => setRenaming(false)} />
        <Button icon={hidden ? 'shut' : 'eye'} label={hidden ? 'Show' : 'Hide'} data-off={hidden || undefined} onClick={() => void edit([{ set: id, hidden: !hidden }], `${hidden ? 'Showed' : 'Hid'} ${id}`)} />
        <Button icon={layer.locked ? 'lock' : 'unlock'} label={layer.locked ? 'Let agents change it' : 'Keep agents from changing it'} data-off={layer.locked || undefined} onClick={() => void edit([{ set: id, locked: !layer.locked }], `${layer.locked ? 'Unlocked' : 'Locked'} ${id}`)} />
      </div>
      <div className="lane"><Bar row={row} length={length} /><Keys row={row} times={merged(row)} keys={keys} /></div>
    </div>
  );
}, (a, b) => a.top === b.top && a.selected === b.selected && a.hover === b.hover && a.fresh === b.fresh && a.length === b.length && a.row.layer === b.row.layer && a.row.start === b.row.start && a.row.end === b.row.end && a.row.open === b.row.open && a.row.depth === b.row.depth && a.row.property?.address === b.row.property?.address && (a.keys === b.keys || (!a.keys.some((k) => k.startsWith(`${a.row.layer.id}.`)) && !b.keys.some((k) => k.startsWith(`${a.row.layer.id}.`)))));

/** Keys of all properties of a folded layer, one mark for each moment. */
function merged(row: Row): Array<{ t: number; names: string[] }> {
  if (row.open) return [];
  const times = new Map<number, string[]>();
  for (const { address, keys } of row.moving) for (const k of keys) times.set(k.t, [...(times.get(k.t) ?? []), keyName(address, k.t)]);
  return [...times].map(([t, names]) => ({ t, names }));
}
function Keys({ row, times, keys }: { row: Row; times: Array<{ t: number; names: string[] }>; keys: string[] }) {
  return times.map(({ t, names }) => <button key={t} type="button" tabIndex={-1} className="key at" style={at(row.when(t))} data-on={names.some((n) => keys.includes(n)) || undefined} aria-label={`Key at ${clock(row.when(t))}`} title={`${names.map((n) => n.slice(n.indexOf('.') + 1, n.lastIndexOf('@'))).join(', ')} at ${clock(row.when(t))}`} onPointerDown={(event) => dragKeys(event, row, t, names)} />);
}

function Bar({ row, length }: { row: Row; length: number }) {
  const { layer, start, end } = row;
  if (end <= 0 || start >= length || end <= start) return null;
  const words = layer.type === 'text' && typeof layer.text === 'string' ? layer.text.replace(/\s+/g, ' ') : null;
  return (
    <div className="bar at long" data-type={layer.type} style={at(start, end - start)} onPointerDown={(event) => dragBar(event, row, 'move')} onDoubleClick={() => { if (row.foldable) view.set({ open: toggle(view.get().open, layer.id) }); }}>
      {row.ramps.map((r, i) => <i key={i} className="ramp" data-kind={r.kind} style={{ '--t0': r.from, '--d0': r.to - r.from } as CSSProperties} title={`${r.by === 'glyph' ? 'Letters' : r.by === 'child' ? 'Layers' : `${r.by}s`} ${r.kind === 'out' ? 'leave' : r.kind === 'in' ? 'arrive' : 'change'} one after another`} />)}
      {row.inner.map((T) => <i key={T} className="inner" style={{ '--t0': T - start } as CSSProperties} />)}
      {layer.type === 'sound' && <Wave row={row} />}
      {layer.type === 'cels' && <Cels layer={layer} end={end - start} />}
      {words && <span>{words}</span>}
      <i className="edge" data-side="from" onPointerDown={(event) => dragBar(event, row, 'from')} />
      <i className="edge" data-side="to" onPointerDown={(event) => dragBar(event, row, 'to')} />
    </div>
  );
}

/** Each drawing as a cell of its own. */
function Cels({ layer, end }: { layer: Layer; end: number }) {
  const { px } = useSpan();
  const cels = (layer.cels ?? []) as Array<{ at: number; svg?: string; use?: number }>;
  const pictures = useMemo(() => cels.map((c) => { const svg = c.svg ?? cels[c.use ?? 0]?.svg ?? ''; return `url("data:image/svg+xml,${encodeURIComponent(svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))}")`; }), [layer.cels]);
  return cels.map((c, i) => { const long = (cels[i + 1]?.at ?? end) - c.at; return c.at < end && <i key={i} className="cel" style={{ '--t0': c.at, '--d0': Math.min(long, end - c.at), ...(long * px > 13 ? { backgroundImage: pictures[i] } : {}) } as CSSProperties} />; });
}

function Wave({ row: { layer, start, end } }: { row: Row }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const span = useSpan();
  const url = studio.use((s) => s.url);
  const [, setArrived] = useState(0);
  useEffect(() => onFootage(() => setArrived((n) => n + 1)), []);
  const wave = waveOf(url, layer);
  // Only the part that is seen gets drawn, however far one has zoomed in.
  const x0 = Math.max(0, (span.from - start) * span.px);
  const x1 = Math.min((end - start) * span.px, (span.from - start) * span.px + view.get().lane);
  const width = Math.max(0, Math.ceil(x1 - x0));
  useCanvas(canvas, width, 18, (context) => {
    const heard = (x: number) => (layer.make ? x / span.px : contentAt(layer, x / span.px)) / 10;
    context.fillStyle = '#6d6d6d';
    for (let x = 0; x < width; x++) {
      const [a, b] = [heard(x0 + x), heard(x0 + x + 1)];
      const [low, high] = wave && a !== b ? peakOf(wave, Math.min(a, b), Math.max(a, b)) : [0, 0];
      const [up, down] = [high ** 0.7, (-low) ** 0.7];
      context.fillRect(x, 9 - up * 8.5, 1, Math.max(1, (up + down) * 8.5));
    }
  }, [wave, span, x0, layer.skip, layer.speed]);
  return <canvas ref={canvas} className="wave" style={{ left: x0, width }} aria-hidden="true" />;
}
