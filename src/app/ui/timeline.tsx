import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { describeAction } from '../../capture.ts';
import { describeMove } from '../../describe.ts';
import type { Change, Note } from '../../feed.ts';
import { targetOf, type Move, type Timeline } from '../../timeline.ts';
import { onFrame, otherView, perform, remote, ui, useFilm, useOther, useUpdating, useView, type Film } from './client.ts';
import { earliest, setTiming } from './edits.ts';
import { ms, shortName } from './format.ts';
import { follow, useSize, useWheel } from './hooks.ts';
import * as Icon from './icons.tsx';
import { differences, endOf, isJump, propsOf, rowsOf, type Bar, type Difference, type Row } from './model.ts';
import { player, usePlayhead } from './player.ts';
import { showSpan, zoomBy } from './span.ts';
import { Transport } from './transport.tsx';

const LANE = 26;
const BAR = 18;
/** Distance in pixels from a bar's end that resizes instead of moving. */
const EDGE = 7;
const MAGNET = 5;

interface Scale { fromUs: number; toUs: number; width: number; x(us: number): number; us(x: number): number }

const makeScale = ({ fromUs, toUs }: { fromUs: number; toUs: number }, width: number): Scale => ({
  fromUs, toUs, width,
  x: (us) => ((us - fromUs) / (toUs - fromUs)) * width,
  us: (x) => fromUs + (x / width) * (toUs - fromUs),
});

export function TimelinePanel() {
  const film = useFilm();
  const updating = useUpdating();
  const [height, setHeight] = useState(() => Number(localStorage.getItem('timeline-height')) || 300);
  const resize = (event: ReactPointerEvent) => {
    const start = event.clientY + height;
    let now = height;
    follow(event, (e) => setHeight(now = Math.max(140, Math.min(window.innerHeight * 0.7, start - e.clientY))), () => localStorage.setItem('timeline-height', String(now)));
  };
  return (
    <section className="timeline" aria-label="Timeline" style={{ height }} data-filmed={(film?.done && !updating) || undefined}>
      <div className="resizer" onPointerDown={resize} />
      <Transport />
      {film?.timeline ? <Tracks film={film} timeline={film.timeline} /> : <p className="empty">The motion shows up here once the page has been filmed.</p>}
    </section>
  );
}

function Tracks({ film, timeline }: { film: Film; timeline: Timeline }) {
  const body = useRef<HTMLDivElement>(null);
  const [area, { width }] = useSize<HTMLDivElement>();
  const range = remote.use((s) => s.state!.range);
  const zoomed = ui.use((s) => s.span);
  const span = zoomed ?? range;
  const scale = useMemo(() => makeScale(span, Math.max(1, width)), [span, width]);

  useWheel(body, (event) => {
    const { left } = area.current!.getBoundingClientRect();
    const length = scale.toUs - scale.fromUs;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoomBy(Math.exp(Math.max(-100, Math.min(100, event.deltaY)) * 0.004), scale.us(Math.max(0, Math.min(scale.width, event.clientX - left))));
    } else if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      event.preventDefault();
      if (zoomed) showSpan(scale.fromUs + ((event.deltaX || event.deltaY) / scale.width) * length, length);
    }
  });

  /** Moves the playhead while the pointer is down. */
  const scrub = (event: ReactPointerEvent) => {
    if (event.button) return;
    const { left } = area.current!.getBoundingClientRect();
    const seek = (e: { clientX: number }) => player.seek(scale.us(e.clientX - left));
    player.pause();
    seek(event);
    follow(event, seek);
  };

  const rows = rowsOf(timeline);
  return (
    <div className="tracks" ref={body}>
      <div className="head">
        <div className="corner">{rows.length ? `${rows.length} moving` : 'Nothing moves'}</div>
        <div className="head-area" ref={area} onPointerDown={scrub}>
          <Ruler scale={scale} fps={timeline.fps} />
          <Coverage film={film} scale={scale} />
          <Marks timeline={timeline} scale={scale} />
        </div>
      </div>
      <Rows film={film} timeline={timeline} rows={rows} scale={scale} onScrub={scrub} />
      <div className="over"><Gaze scale={scale} /><Playhead scale={scale} /></div>
      {zoomed && <Overview range={range} scale={scale} />}
    </div>
  );
}

function ticksOf({ fromUs, toUs, width }: Scale) {
  const rough = ((toUs - fromUs) * 90) / width;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, Math.round([1, 2, 5, 10].map((n) => n * power).find((s) => s >= rough)!));
  const ticks: number[] = [];
  for (let us = Math.ceil(fromUs / step) * step; us <= toUs; us += step) ticks.push(us);
  return ticks;
}

function Ruler({ scale, fps }: { scale: Scale; fps: number }) {
  const frameUs = 1e6 / fps;
  const showFrames = scale.x(scale.fromUs + frameUs) > 7;
  const frames: number[] = [];
  if (showFrames) for (let n = Math.ceil(scale.fromUs / frameUs); n * frameUs <= scale.toUs; n++) frames.push(n * frameUs);
  return (
    <svg className="ruler" width={scale.width} height={24} aria-hidden="true">
      {frames.map((us) => <line key={us} className="frame-tick" x1={scale.x(us)} x2={scale.x(us)} y1={18} y2={24} />)}
      {ticksOf(scale).map((us) => (
        <Fragment key={us}>
          <line x1={scale.x(us)} x2={scale.x(us)} y1={14} y2={24} />
          <text x={scale.x(us) + 4} y={14}>{ms(us)}</text>
        </Fragment>
      ))}
    </svg>
  );
}

/** A line under the ruler showing which moments have been filmed. */
function Coverage({ film, scale }: { film: Film; scale: Scale }) {
  const line = useRef<SVGPathElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const step = (film.timesUs[1] ?? 0) - (film.timesUs[0] ?? 0);
      let path = '';
      let last = -Infinity;
      for (const us of film.have) {
        if (us - last > step * 1.5) path += `M${scale.x(us).toFixed(1)} 1`;
        else path += `L${scale.x(us).toFixed(1)} 1`;
        last = us;
      }
      line.current?.setAttribute('d', path);
    };
    draw();
    const stop = onFrame((key) => { if (key === film.key) frame ||= requestAnimationFrame(draw); });
    return () => { stop(); cancelAnimationFrame(frame); };
  }, [film, scale]);
  return <svg className="coverage" width={scale.width} height={2} aria-hidden="true"><path ref={line} /></svg>;
}

/** What happened at a moment rather than over time: actions, notes and events of the page. */
function Marks({ timeline, scale }: { timeline: Timeline; scale: Scale }) {
  const actions = remote.use((s) => s.state!.actions);
  const items = remote.use((s) => s.state!.items);
  const inside = (us: number) => us >= scale.fromUs && us <= scale.toUs;
  const notes = items.filter((i): i is Note => i.type === 'note' && !i.done && !i.wish && i.atUs !== undefined && inside(i.atUs));
  const events = new Map<number, string[]>();
  for (const e of timeline.events) {
    if (e.type === 'action' || !inside(e.atUs)) continue;
    const name = timeline.elements.find((el) => el.id === e.element)?.selector ?? '';
    events.set(e.atUs, [...(events.get(e.atUs) ?? []), [name, { appear: 'appears', disappear: 'disappears', text: 'text', audio: '', action: '' }[e.type], e.detail].filter(Boolean).join(' ')]);
  }
  return (
    <div className="marks">
      {[...events].map(([us, what]) => <i key={us} className="event" style={{ left: scale.x(us) }} title={`${ms(us)} ms\n${what.slice(0, 12).join('\n')}${what.length > 12 ? `\nand ${what.length - 12} more` : ''}`} />)}
      {actions.filter((a) => inside(a.atUs)).map((a) => (
        <span key={a.id} className={`mark ${a.by}`} style={{ left: scale.x(a.atUs) }} onPointerDown={(event) => event.stopPropagation()}>
          <button type="button" title={`${describeAction(a.action)} at ${ms(a.atUs)} ms`} onClick={() => { player.pause(); player.seek(a.atUs); }}><Icon.Click />{describeAction(a.action)}</button>
          <button type="button" className="remove" aria-label={`Remove ${describeAction(a.action)}`} title="Remove" onClick={() => void perform('removeAction', { id: a.id })}><Icon.Close /></button>
        </span>
      ))}
      {notes.map((n) => (
        <button key={n.id} type="button" className={`mark note ${n.by}`} style={{ left: scale.x(n.atUs!) }} title={n.text} onPointerDown={(event) => event.stopPropagation()}
          onClick={() => { player.pause(); player.seek(n.atUs!); ui.set({ focusItem: n.id, ...(n.selector && { selected: { selector: n.selector } }) }); }}>#{n.id}</button>
      ))}
    </div>
  );
}

interface Drag { key: string; startUs: number; durationUs: number; guideUs: number | null }

function Rows({ film, timeline, rows, scale, onScrub }: { film: Film; timeline: Timeline; rows: Row[]; scale: Scale; onScrub: (event: ReactPointerEvent) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const view = useView();
  const other = useOther();
  const selected = ui.use((s) => s.selected);
  const hovered = ui.use((s) => s.hovered);
  const held = ui.use((s) => s.held);
  const items = remote.use((s) => s.state!.items);
  const agents = remote.use((s) => s.state!.agents);
  const [drag, setDrag] = useState<Drag | null>(null);

  const changed = useMemo(() => {
    if (!other?.timeline || other.timeline.source !== timeline.source) return new Map<string, Difference>();
    return differences(other.timeline, timeline);
  }, [other?.timeline, timeline]);
  // Where moves are in the other version. A move that only exists there gets a row of its own below.
  const ghosts = [...changed].flatMap(([key, { before }]) => (before && other?.timeline ? { key, move: before, selector: targetOf(other.timeline, before) } : []));
  const ghostName = { current: 'Now', proposed: 'Proposed', previous: 'Before' }[otherView(remote.get().state!, view) ?? 'current'];
  const mine = items.filter((i): i is Change => i.type === 'change' && i.by === 'human' && i.status === 'accepted');
  const wishes = items.filter((i): i is Note => i.type === 'note' && !i.done && !!i.wish);

  // Bars write their words after whatever is drawn there already.
  const taken = new Map(ghosts.map(({ key, move }) => [key, scale.x(endOf(move, other!.timeline!))]));
  for (const { selector, wish } of wishes) {
    const bar = rows.find((r) => r.selector === selector)?.bars.find((b) => propsOf(b.move) === wish!.props);
    if (bar) taken.set(bar.key, Math.max(taken.get(bar.key) ?? 0, scale.x(wish!.startUs + wish!.durationUs)));
  }

  let bottom = 0;
  const placed = rows.map((row) => { const y = bottom; bottom += row.lanes * LANE; return { row, y }; });
  const lost = [...new Set(ghosts.map((g) => g.selector))].filter((s) => !rows.some((r) => r.selector === s)).map((selector) => { const y = bottom; bottom += LANE; return { selector, y }; });

  /** Dragging a bar moves it; dragging one of its ends changes how long it lasts. */
  const grab = (event: ReactPointerEvent<SVGGElement>, row: Row, { key, move }: Bar) => {
    if (event.button) return;
    event.stopPropagation();
    player.pause();
    ui.set({ selected: { selector: row.selector, key } });
    if (view === 'previous' || isJump(move)) return;
    const { left } = svg.current!.getBoundingClientRect();
    const repeats = move.iterations === 'infinite' ? 1 : move.iterations;
    const natural = move.interruptedUs === undefined && !(move.precision === 'sampled' && move.endUs === null);
    const endUs = move.startUs + move.durationUs * repeats;
    const [x0, x1] = [scale.x(move.startUs), scale.x(endUs)];
    const edge = Math.min(EDGE, (x1 - x0) / 4);
    const at = event.clientX - left;
    const mode = at <= x0 + edge ? 'start' : natural && at >= x1 - edge && at <= x1 + EDGE ? 'end' : 'move';
    const grabbed = scale.us(at);
    const born = earliest(move);
    const magnets = [player.atUs, ...remote.get().state!.actions.map((a) => a.atUs), ...rows.flatMap((r) => r.bars.filter((b) => b.key !== key).flatMap((b) => [b.move.startUs, endOf(b.move, timeline)]))];
    // One step is about a pixel, so zooming in gives finer steps. Alt goes finer still and ignores the magnets.
    const pixel = 10 ** Math.ceil(Math.log10((scale.toUs - scale.fromUs) / scale.width));
    let result: Drag | null = null;

    follow(event, (e) => {
      if (!result && Math.abs(e.clientX - event.clientX) < 3) return;
      const step = Math.max(1, e.altKey ? pixel / 10 : pixel);
      const magnet = (us: number) => (e.altKey ? undefined : magnets.find((m) => Math.abs(scale.x(m) - scale.x(us)) <= MAGNET));
      const round = (us: number) => Math.round(us / step) * step;
      const delta = scale.us(e.clientX - left) - grabbed;
      let { startUs, durationUs } = move;
      let guideUs: number | null = null;
      if (mode === 'end') {
        guideUs = magnet(endUs + delta) ?? null;
        durationUs = Math.max(1000, guideUs !== null ? Math.round((guideUs - startUs) / repeats) : round((endUs + delta - startUs) / repeats));
      } else {
        const wanted = Math.max(born, move.startUs + delta);
        guideUs = magnet(wanted) ?? null;
        startUs = guideUs ?? born + round(wanted - born);
        const end = mode === 'move' ? magnet(wanted + endUs - move.startUs) : undefined;
        if (guideUs === null && end !== undefined) { guideUs = end; startUs = end - (endUs - move.startUs); }
        startUs = Math.max(born, startUs);
        if (mode === 'start') {
          startUs = Math.min(startUs, endUs - 1000 * repeats);
          durationUs = Math.round((endUs - startUs) / repeats);
        }
      }
      setDrag(result = { key, startUs, durationUs, guideUs });
    }, (e) => {
      setDrag(null);
      if (result && e.type === 'pointerup') void setTiming(row.selector, key, move, result);
    });
  };

  useEffect(() => { labels.current!.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' }); }, [selected?.selector]);

  const isMine = (selector: string, move: Move) => mine.some(({ patch }) => patch.selector === selector && (!patch.name || patch.name === move.name));
  return (
    <div className="rows">
      <div className="labels" ref={labels}>
        {placed.map(({ row }) => (
          <button key={row.selector} type="button" className="label" style={{ height: row.lanes * LANE }} aria-pressed={selected?.selector === row.selector} data-hovered={hovered === row.selector || undefined}
            title={row.selector} onClick={() => ui.set({ selected: { selector: row.selector } })}
            onPointerEnter={() => ui.set({ hovered: row.selector })} onPointerLeave={() => ui.set({ hovered: null })}>
            {agents.some((a) => a.looking?.selector === row.selector) && <i className="eye" title="An agent is looking at this" />}
            <span className="name">{shortName(row.selector)}</span>
            {row.text && <span className="text">{row.text}</span>}
          </button>
        ))}
        {lost.map(({ selector }) => <span key={selector} className="label lost" style={{ height: LANE }}><span className="name">{shortName(selector)}</span></span>)}
      </div>
      <svg className="bars" ref={svg} width={scale.width} height={Math.max(bottom, 1)} onPointerDown={onScrub} data-view={view}>
        {ticksOf(scale).map((us) => <line key={us} className="grid" x1={scale.x(us)} x2={scale.x(us)} y1={0} y2={bottom} />)}
        {placed.map(({ row, y }) => (selected?.selector === row.selector || hovered === row.selector) && <rect key={row.selector} className="row-light" x={0} y={y} width={scale.width} height={row.lanes * LANE} />)}
        <Staggers timeline={timeline} placed={placed} scale={scale} />
        {ghosts.map(({ key, move, selector }) => {
          const home = placed.find((p) => p.row.selector === selector);
          const y = (home?.y ?? lost.find((l) => l.selector === selector)!.y) + (home?.row.bars.find((b) => b.key === key)?.lane ?? 0) * LANE;
          return <Ghost key={key} x={scale.x(move.startUs)} end={scale.x(endOf(move, other!.timeline!))} y={y} scale={scale} title={`${ghostName}: ${describeMove(move)}`} />;
        })}
        {placed.map(({ row, y }) => row.bars.map((bar, i) => {
          const moved = drag?.key === bar.key ? drag : held?.key === bar.key && held.film === film.key ? held : null;
          const next = row.bars.slice(i + 1).find((b) => b.lane === bar.lane);
          return (
            <Fragment key={bar.key}>
              {moved && <Ghost x={scale.x(bar.move.startUs)} end={scale.x(endOf(bar.move, timeline))} y={y + bar.lane * LANE} scale={scale} title="" />}
              <BarShape move={bar.move} timeline={timeline} scale={scale} y={y + bar.lane * LANE} moved={moved} dragging={drag?.key === bar.key}
                taken={taken.get(bar.key) ?? 0} limit={next ? scale.x(next.move.startUs) : scale.width}
                look={[selected?.selector === row.selector && (!selected.key || selected.key === bar.key) && 'selected', view === 'proposed' && changed.has(bar.key) ? 'ai' : isMine(row.selector, bar.move) && 'human'].filter(Boolean).join(' ')}
                onGrab={(event) => grab(event, row, bar)} />
            </Fragment>
          );
        }))}
        {wishes.map((note) => {
          const home = placed.find((p) => p.row.selector === note.selector);
          const bar = home?.row.bars.find((b) => propsOf(b.move) === note.wish!.props);
          if (!home || !bar) return null;
          const { startUs, durationUs } = note.wish!;
          return <Ghost key={note.id} className="wish" x={scale.x(startUs)} end={scale.x(startUs + durationUs)} y={home.y + bar.lane * LANE} scale={scale} title={`Requested in #${note.id}: ${note.text}`} />;
        })}
        {drag?.guideUs != null && <line className="guide" x1={scale.x(drag.guideUs)} x2={scale.x(drag.guideUs)} y1={0} y2={bottom} />}
      </svg>
    </div>
  );
}

function Ghost({ x, end, y, scale, title, className = '' }: { x: number; end: number; y: number; scale: Scale; title: string; className?: string }) {
  // Far outside the view, browsers lose precision.
  const left = Math.max(-20, x);
  const right = Math.min(scale.width + 20, end);
  if (right < left) return null;
  return <rect className={`ghost ${className}`} x={left} y={y + (LANE - BAR) / 2} width={Math.max(3, right - left)} height={BAR} rx={3}><title>{title}</title></rect>;
}

interface BarProps {
  move: Move;
  timeline: Timeline;
  scale: Scale;
  y: number;
  /** Where it has been dragged to. */
  moved: { startUs: number; durationUs: number } | null;
  dragging: boolean;
  /** Its words go after this point, which a ghost may already cover, and before the limit. */
  taken: number;
  limit: number;
  look: string;
  onGrab: (event: ReactPointerEvent<SVGGElement>) => void;
}

function BarShape({ move, timeline, scale, y, moved, dragging, taken, limit, look, onGrab }: BarProps) {
  const startUs = moved?.startUs ?? move.startUs;
  const durationUs = moved?.durationUs ?? move.durationUs;
  const endUs = moved ? (move.endUs === null ? timeline.toUs : startUs + (durationUs * (move.endUs - move.startUs)) / (move.durationUs || 1)) : endOf(move, timeline);
  const [x0, x1] = [scale.x(startUs), scale.x(endUs)];
  if (x1 < -200 || x0 > scale.width) return null;
  const middle = y + LANE / 2;
  const top = y + (LANE - BAR) / 2;
  const title = `${describeMove(move)}${move.precision === 'declared' ? '\nDrag to move it, drag an end to change how long it lasts' : '\nA script runs this. Dragging it sends the agents a request'}`;

  if (isJump(move)) return <g className={`bar jump ${look}`} onPointerDown={onGrab}><title>{title}</title><path d={`M${x0} ${middle - 6}l6 6-6 6-6-6z`} /></g>;

  const left = Math.max(-20, x0);
  const right = Math.max(left + 3, Math.min(scale.width + 20, x1));
  const curve = trace(move, timeline, scale, startUs, durationUs, Math.max(0, x0), Math.min(scale.width, x1));
  const line = curve.map(([x, v], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${(top + 2 + (1 - v) * (BAR - 4)).toFixed(1)}`).join('');
  const base = top + BAR;
  const words = dragging ? `starts ${ms(startUs)}, lasts ${ms(durationUs)}` : `${propsOf(move)} ${ms(move.durationUs, 1)} ms`;
  const size = words.length * 6 + 12;
  const after = (dragging ? right : Math.max(right, taken)) + 7;
  const beside = dragging || limit - after > size - 7;
  const waits = move.delayUs && move.delayUs > 0 ? scale.x(earliest(move)) : null;
  return (
    <g className={`bar ${move.precision === 'declared' ? '' : 'script'} ${look}`} onPointerDown={onGrab}>
      <title>{title}</title>
      {waits !== null && <line className="delay" x1={Math.max(-20, waits)} x2={left} y1={middle} y2={middle} />}
      <rect className="body" x={left} y={top} width={right - left} height={BAR} rx={3} />
      {curve.length > 1 && <><path className="fill" d={`${line}L${curve.at(-1)![0].toFixed(1)} ${base}L${curve[0]![0].toFixed(1)} ${base}Z`} /><path className="curve" d={line} /></>}
      {move.interruptedUs !== undefined && <line className="cut" x1={x1} x2={x1} y1={top - 2} y2={base + 2} />}
      {beside ? <text x={after} y={middle + 4}>{words}</text> : right - left > size + 8 && <text className="within" x={Math.min(right, scale.width) - 7} y={middle + 4} textAnchor="end">{words}</text>}
      {x1 - x0 > EDGE * 4 && <><rect className="edge" x={x0} y={top} width={EDGE} height={BAR} /><rect className="edge" x={x1 - EDGE} y={top} width={EDGE * 1.5} height={BAR} /></>}
    </g>
  );
}

/** A move's measured curve between two points of the screen, repeated as often as the motion repeats. */
function trace(move: Move, timeline: Timeline, scale: Scale, startUs: number, durationUs: number, left: number, right: number): Array<[x: number, value: number]> {
  const { curve } = move;
  if (!curve || right <= left) return [];
  const low = Math.min(0, ...curve);
  const high = Math.max(1, ...curve);
  // An interrupted move has only been measured up to its end.
  const measured = Math.min(durationUs, (move.interruptedUs ?? Infinity) - startUs, Math.max(1, timeline.toUs - startUs));
  const turns = move.iterations === 'infinite' ? Infinity : Math.ceil(move.iterations);
  const swings = move.direction?.startsWith('alternate');
  const steps = Math.max(8, Math.min(300, Math.ceil((right - left) / 3)));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const x = left + ((right - left) * i) / steps;
    const t = Math.max(0, (scale.us(x) - startUs) / measured);
    const turn = Math.min(Math.floor(t), turns - 1);
    const within = Math.min(1, t - turn);
    const at = (swings && turn % 2 ? 1 - within : within) * (curve.length - 1);
    const [a, b] = [curve[Math.floor(at)]!, curve[Math.ceil(at)]!];
    return [x, (a + (b - a) * (at % 1) - low) / (high - low)];
  });
}

/** Lines through the starts of things that follow each other at an even pace. */
function Staggers({ timeline, placed, scale }: { timeline: Timeline; placed: Array<{ row: Row; y: number }>; scale: Scale }) {
  return timeline.staggers.map(({ moves, gapUs }, n) => {
    const points = moves.flatMap((i) => {
      const move = timeline.moves[i]!;
      for (const { row, y } of placed) { const bar = row.bars.find((b) => b.move === move); if (bar) return [[scale.x(move.startUs), y + bar.lane * LANE + LANE / 2] as const]; }
      return [];
    });
    if (points.length < 2 || points.every(([x]) => x < 0 || x > scale.width)) return null;
    return (
      <g key={n} className="stagger">
        <title>{`${moves.length} moves, ${ms(gapUs)} ms apart`}</title>
        <polyline points={points.map((p) => p.join()).join(' ')} />
        <text x={points[0]![0] - 6} y={points[0]![1] + 4} textAnchor="end">{ms(gapUs, 1)} apart</text>
      </g>
    );
  });
}

/** Where agents are looking right now. */
function Gaze({ scale }: { scale: Scale }) {
  const agents = remote.use((s) => s.state!.agents);
  return agents.map(({ id, name, looking }) => {
    if (!looking) return null;
    const left = Math.max(0, scale.x(looking.fromUs));
    const right = Math.min(scale.width, scale.x(looking.toUs));
    if (right < left) return null;
    return (
      <div key={id} className="gaze" style={{ left, width: Math.max(2, right - left) }}>
        <span>{name}</span>
        {looking.timesUs?.filter((us) => us >= scale.fromUs && us <= scale.toUs).map((us) => <i key={us} style={{ left: scale.x(us) - left }} />)}
      </div>
    );
  });
}

function Playhead({ scale }: { scale: Scale }) {
  const us = usePlayhead();
  const outside = us < scale.fromUs || us > scale.toUs;
  // While playing, the view turns the page when the playhead leaves it.
  useEffect(() => { if (player.playing && outside && ui.get().span) showSpan(us, scale.toUs - scale.fromUs); }, [outside]);
  return outside ? null : <div className="playhead" style={{ transform: `translateX(${Math.min(scale.x(us), scale.width - 1)}px)` }} />;
}

/** Shows which part of the range is in view, and moves it. */
function Overview({ range, scale }: { range: { fromUs: number; toUs: number }; scale: Scale }) {
  const total = range.toUs - range.fromUs;
  const length = scale.toUs - scale.fromUs;
  const pan = (event: ReactPointerEvent<HTMLElement>) => {
    const { left, width } = event.currentTarget.parentElement!.getBoundingClientRect();
    const offset = event.clientX - left - ((scale.fromUs - range.fromUs) / total) * width;
    follow(event, (e) => showSpan(range.fromUs + ((e.clientX - left - offset) / width) * total, length));
  };
  return (
    <div className="overview">
      <div className="thumb" onPointerDown={pan} style={{ left: `${((scale.fromUs - range.fromUs) / total) * 100}%`, width: `max(14px, ${(length / total) * 100}%)` }} />
    </div>
  );
}
