import { useEffect, useRef, type PointerEvent } from 'react';
import type { Timeline } from '../../timeline.ts';
import { call, onFrame, perform, remote, toast, ui, useFilm, useOther, useUpdating, useView, type Film } from './client.ts';
import { ms } from './format.ts';
import { decoded, nearest, prepare } from './frames.ts';
import { useSize } from './hooks.ts';
import { boxAt, elementAt, rowsOf, trackOf, type Box } from './model.ts';
import { player, usePlayhead, usePlaying } from './player.ts';
import { createStore } from './store.ts';

const MARGIN = 20;
/** The time of the image on screen, which may be a little off the playhead. */
const onScreen = createStore({ us: null as number | null });

export function Stage() {
  const [area, size] = useSize<HTMLDivElement>();
  const page = remote.use((s) => s.state!.page!);
  const tool = ui.use((s) => s.tool);
  const film = useFilm();
  const zoom = Math.max(0.02, Math.min((size.width - 2 * MARGIN) / page.width, (size.height - 2 * MARGIN) / page.height, 2));

  const at = (event: PointerEvent) => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    return [(event.clientX - left) / zoom, (event.clientY - top) / zoom] as const;
  };
  const hover = (event: PointerEvent) => {
    const hovered = film?.timeline && !player.playing ? elementAt(film.timeline, ...at(event), player.atUs) : null;
    if (hovered !== ui.get().hovered) ui.set({ hovered });
  };

  return (
    <div className="stage" ref={area} data-tool={tool}>
      {size.width > 0 && (
        <div className="viewport" style={{ width: Math.round(page.width * zoom), height: Math.round(page.height * zoom) }}
          onPointerMove={hover} onPointerLeave={() => ui.set({ hovered: null })}
          onClick={(event) => void choose(...at(event as unknown as PointerEvent), film?.timeline ?? null)}>
          <Screen zoom={zoom} />
          {film?.timeline && <Overlay timeline={film.timeline} zoom={zoom} />}
          <Caption />
        </div>
      )}
    </div>
  );
}

let clicks = 0;

/** Selects what was clicked, or does the click on the page itself when that tool is chosen. */
async function choose(x: number, y: number, timeline: Timeline | null) {
  const { tool, selected, view } = ui.get();
  const ticket = ++clicks;
  const atUs = player.atUs;
  player.pause();

  if (tool !== 'select') {
    const picked = await call('pick', { x, y, atUs, view: view === 'proposed' ? view : 'current' }).catch(() => null);
    if (!picked) { toast('There is nothing to point at here'); return; }
    ui.set({ tool: 'select' });
    if (await perform('act', { action: { type: tool, selector: picked.selector }, atUs })) toast(`The page now gets a ${tool} on ${picked.selector} at ${ms(atUs)} ms`);
    return;
  }

  // The nearest moving thing is the likely target. Clicking it again goes to exactly what is there.
  const quick = timeline && elementAt(timeline, x, y, atUs);
  if (quick && quick !== selected?.selector) ui.set({ selected: { selector: quick } });
  if (view === 'previous') { if (!quick) ui.set({ selected: null }); return; }
  const picked = await call('pick', { x, y, atUs, view }).catch(() => null);
  if (ticket !== clicks) return;
  const moving = new Set(timeline ? rowsOf(timeline).map((r) => r.selector) : []);
  const mover = (picked && [picked.selector, ...picked.within].find((s) => moving.has(s))) ?? quick;
  if (mover && mover !== selected?.selector) { ui.set({ selected: { selector: mover } }); return; }
  if (!picked) { ui.set({ selected: null }); return; }
  const { selector, box } = picked;
  ui.set({ selected: { selector, box: [box.x, box.y, box.width, box.height] } });
}

function Screen({ zoom }: { zoom: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const page = remote.use((s) => s.state!.page!);
  const view = useView();
  const key = remote.use((s) => s.state!.shots[view]);
  const standIn = remote.use((s) => s.shown[view]);
  const density = zoom * window.devicePixelRatio;
  const width = Math.round(page.width * density);
  const height = Math.round(page.height * density);

  useEffect(() => {
    const context = canvas.current!.getContext('2d', { alpha: false })!;
    context.imageSmoothingQuality = 'high';
    let frame = 0;
    let timer = 0;
    let closed = false;
    let still: { us: number; image: ImageBitmap } | null = null;
    const film = (k: string | null): Film | undefined => remote.get().films[k ?? ''];

    const show = (image: ImageBitmap, us: number) => {
      context.drawImage(image, 0, 0, width, height);
      if (onScreen.get().us !== us) onScreen.set({ us });
    };
    const paint = () => {
      frame = 0;
      const us = player.atUs;
      if (still?.us === us) { show(still.image, us); return; }
      for (const candidate of [key, standIn]) {
        const from = film(candidate);
        const filmed = from ? nearest(from, us) : null;
        if (!from || filmed === null) continue;
        // A film in the making may have nothing near this moment yet, so the older one is shown.
        const step = (from.timesUs[1] ?? 0) - (from.timesUs[0] ?? 0);
        if (candidate !== standIn && standIn && Math.abs(us - filmed) > 1.5 * step) continue;
        if (player.playing) prepare(from, filmed);
        const image = decoded(from, filmed, redraw);
        if (image) show(image, filmed);
        return;
      }
    };
    const redraw = () => { if (!closed) frame ||= requestAnimationFrame(paint); };

    /** The film has a frame every 1/30 s. When the playhead rests elsewhere, the page is asked for that exact moment. */
    const refine = async () => {
      const us = player.atUs;
      const scale = Math.max(1, Math.min(2, density));
      if (still?.us === us || (scale === 1 && film(key)?.frames.has(us))) return;
      const data = await call('still', { atUs: us, view: view === 'proposed' ? view : 'current', scale }).catch(() => null);
      if (!data || closed || us !== player.atUs) return;
      const image = await createImageBitmap(new Blob([data as Uint8Array<ArrayBuffer>]));
      still?.image.close();
      still = { us, image };
      redraw();
    };
    const moved = () => {
      redraw();
      clearTimeout(timer);
      if (!player.playing && view !== 'previous') timer = window.setTimeout(() => void refine(), 120);
    };

    const stop = [player.subscribe(moved), onFrame((k) => { if (k === key && !player.playing) redraw(); })];
    if (!key && !standIn) onScreen.set({ us: null });
    moved();
    return () => {
      closed = true;
      for (const end of stop) end();
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      still?.image.close();
    };
  }, [view, key, standIn, width, height, density]);

  return <canvas ref={canvas} width={width} height={height} />;
}

/** Says so when the image is not of exactly this moment. */
function Caption() {
  const us = usePlayhead();
  const playing = usePlaying();
  const shown = onScreen.use((s) => s.us);
  const updating = useUpdating();
  if (shown === null) return <p className="caption">Filming the page…</p>;
  if (playing) return null;
  if (updating) return <p className="caption">Filming the new version…</p>;
  return Math.abs(us - shown) >= 500 ? <p className="caption">Showing {ms(shown, 1)} ms</p> : null;
}

function Overlay({ timeline, zoom }: { timeline: Timeline; zoom: number }) {
  const page = remote.use((s) => s.state!.page!);
  const selected = ui.use((s) => s.selected);
  const other = useOther();
  return (
    <svg className="overlay" viewBox={`0 0 ${page.width} ${page.height}`} aria-hidden="true">
      {selected && other?.timeline && <Path timeline={other.timeline} selector={selected.selector} zoom={zoom} ghost />}
      {selected && <Path timeline={timeline} selector={selected.selector} zoom={zoom} />}
      <Boxes timeline={timeline} zoom={zoom} />
    </svg>
  );
}

/** Where an element's middle goes, with a dot for every filmed frame: wide gaps mean speed. */
function Path({ timeline, selector, zoom, ghost = false }: { timeline: Timeline; selector: string; zoom: number; ghost?: boolean }) {
  const track = trackOf(timeline, selector);
  if (!track) return null;
  const middle = ([, x, y, width, height]: (typeof track)[number]) => [x + width / 2, y + height / 2] as const;
  const points = track.map(middle);
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  if (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys) < 2) return null;
  const dots: Array<readonly [number, number]> = [];
  let next = -Infinity;
  for (const [i, entry] of track.entries()) {
    if (entry[0] + 1000 < next) continue;
    next = entry[0] + 1e6 / 30;
    dots.push(points[i]!);
  }
  return (
    <g className={ghost ? 'path ghost' : 'path'}>
      <polyline points={points.map((p) => p.map((n) => n.toFixed(1)).join()).join(' ')} />
      {!ghost && dots.slice(0, 900).map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.8 / zoom} />)}
    </g>
  );
}

function Boxes({ timeline, zoom }: { timeline: Timeline; zoom: number }) {
  const playhead = usePlayhead();
  const shown = onScreen.use((s) => s.us);
  // While a film is in the making, the image can be of a rather different moment, and outlines go with it.
  const us = shown !== null && Math.abs(playhead - shown) > 50_000 ? shown : playhead;
  const selected = ui.use((s) => s.selected);
  const hovered = ui.use((s) => s.hovered);
  const agents = remote.use((s) => s.state!.agents);
  const items = remote.use((s) => s.state!.items);
  const find = (selector: string): Box | null => {
    const track = trackOf(timeline, selector);
    return track ? boxAt(track, us) : null;
  };
  const chosen = selected && (find(selected.selector) ?? selected.box ?? null);
  const pins = items.filter((i) => i.type === 'note' && !i.done && i.selector && i.atUs !== undefined && Math.abs(i.atUs - us) < 60_000);
  return (
    <>
      {hovered && hovered !== selected?.selector && <Outline box={find(hovered)} className="hovered" />}
      {agents.map(({ id, name, looking }) => {
        const box = looking?.selector ? find(looking.selector) : null;
        return box && (
          <g key={id} className="gaze">
            <Outline box={box} className="gaze" />
            <text x={box[0]} y={box[1] - 5 / zoom} fontSize={11 / zoom}>{name}</text>
          </g>
        );
      })}
      {chosen && <Outline box={chosen} className="selected" />}
      {pins.map((note) => {
        const box = note.type === 'note' && find(note.selector!);
        return box && <text key={note.id} className={`pin ${note.by}`} x={box[0] + box[2] + 4 / zoom} y={box[1] + 9 / zoom} fontSize={11 / zoom}>#{note.id}</text>;
      })}
    </>
  );
}

const Outline = ({ box, className }: { box: Box | null; className: string }) =>
  box && <rect className={`outline ${className}`} x={box[0]} y={box[1]} width={Math.max(0, box[2])} height={Math.max(0, box[3])} />;
