import { useEffect, useMemo, useReducer, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { View } from '../../session.ts';
import type { Timeline } from '../../timeline.ts';
import { call, onFrame, otherView, remote, toast, ui, useFilm, useView, type Film } from './client.ts';
import { ms } from './format.ts';
import { nearest } from './frames.ts';
import { useSize } from './hooks.ts';
import { boxAt, trackOf, type Box } from './model.ts';
import { player } from './player.ts';

const GAP = 10;
const LABEL = 22;
const SMALLEST = 120;

const AGES: View[] = ['previous', 'current', 'proposed'];
const NAMES: Record<View, string> = { previous: 'Before', current: 'Now', proposed: 'Proposed' };

/** Frames side by side, over the part of the timeline that is in view. */
export function SheetView() {
  const [area, size] = useSize<HTMLDivElement>();
  const page = remote.use((s) => s.state!.page!);
  const range = remote.use((s) => s.state!.range);
  const span = ui.use((s) => s.span) ?? range;
  const count = ui.use((s) => s.cells);
  const crop = ui.use((s) => s.crop);
  const both = ui.use((s) => s.both);
  const selector = ui.use((s) => s.selected?.selector);
  const view = useView();
  const film = useFilm();
  const other = remote.use((s) => otherView(s.state!, view));
  const { films, shown } = remote.use((s) => s);
  const versions = AGES.filter((v) => v === view || (both && v === other)).map((v) => ({ view: v, film: films[shown[v] ?? ''] }));

  const step = film ? (film.timesUs[1] ?? 0) - (film.timesUs[0] ?? 0) : 0;
  const spacing = (span.toUs - span.fromUs) / (count - 1);
  // Closer together than the film's frames, the page itself is asked for each moment.
  const exact = !!film && spacing < step && versions.some((v) => v.view !== 'previous');
  const times = useMemo(() => {
    const even = Array.from({ length: count }, (_, i) => Math.round(span.fromUs + i * spacing));
    if (exact || !film?.timesUs.length) return [...new Set(even)];
    const filmed = film.timesUs.filter((us) => us >= span.fromUs - step && us <= span.toUs + step);
    const closest = (us: number) => filmed.reduce((a, b) => (Math.abs(b - us) < Math.abs(a - us) ? b : a), filmed[0]!);
    return filmed.length ? [...new Set(even.map(closest))] : [];
  }, [count, span.fromUs, span.toUs, exact, film?.key, step]);
  const stills = [useStills(exact ? versions[0] : undefined, times), useStills(exact ? versions[1] : undefined, times)];
  useArrivals(versions.map((v) => v.film?.key).join());

  const box = useMemo(() => (crop && selector && film?.timeline ? around(film.timeline, selector, times, page) : null) ?? [0, 0, page.width, page.height] as Box, [crop, selector, film?.timeline, times, page]);
  const layout = arrange(times.length, box[2] / box[3], size.width, size.height, versions.length);
  const active = useNearest(times);

  return (
    <div className="sheet" ref={area}>
      {size.width > 0 && film && (
        <div className="cells" style={{ gridTemplateColumns: `repeat(${layout.columns}, ${layout.width}px)`, gap: GAP }}>
          {times.map((us, i) => (
            <button key={us} className="cell" aria-current={i === active || undefined} aria-label={`Go to ${ms(us)} ms`}
              onClick={() => { player.pause(); player.seek(us); }} onDoubleClick={() => ui.set({ mode: 'stage' })}>
              {versions.map((v, n) => (
                <Picture key={v.view} blob={stills[n]?.[i] ?? (exact && v.view !== 'previous' ? undefined : v.film && frameAt(v.film, us))} box={box} page={page} width={layout.width} className={v.view}>
                  {i === 0 && versions.length > 1 && <b>{NAMES[v.view]}{exact && v.view === 'previous' && ', nearest filmed frames'}</b>}
                </Picture>
              ))}
              <span>{ms(us, exact ? 3 : 1)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Re-renders now and then while frames of these films come in. */
function useArrivals(keys: string) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let timer = 0;
    const stop = onFrame((key) => { if (keys.includes(key)) timer ||= window.setTimeout(() => { timer = 0; refresh(); }, 200); });
    return () => { stop(); clearTimeout(timer); };
  }, [keys]);
}

const frameAt = (film: Film, us: number) => { const at = nearest(film, us); return at === null ? undefined : film.frames.get(at); };

function Picture({ blob, box: [x, y, w, h], page, width, className, children }: { blob: Blob | undefined; box: Box; page: { width: number; height: number }; width: number; className: string; children: ReactNode }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) { setUrl(undefined); return; }
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [blob]);
  const zoom = width / w;
  return (
    <div className={`picture ${className}`} style={{ width, height: h * zoom }}>
      {url && <img src={url} alt="" draggable={false} style={{ width: page.width * zoom, height: page.height * zoom, transform: `translate(${-x * zoom}px, ${-y * zoom}px)` }} />}
      {children}
    </div>
  );
}

/** Exact images of these moments, or null while they are being made. The page before a change can no longer be asked. */
function useStills(version: { view: View; film: Film | undefined } | undefined, times: number[]): Blob[] | null {
  const [made, setMade] = useState<{ id: string; images: Blob[] } | null>(null);
  const view = version?.view;
  const id = `${view} ${version?.film?.key} ${times.join()}`;
  useEffect(() => {
    if (!view || view === 'previous') return;
    let wanted = true;
    // Zooming asks for many sheets in a row; only the last one is worth making.
    const timer = setTimeout(() => {
      call('stills', { timesUs: times, view, scale: 1 }).then(
        (images) => { if (wanted) setMade({ id, images: images.map((data) => new Blob([data as Uint8Array<ArrayBuffer>], { type: 'image/png' })) }); },
        (error: Error) => { if (wanted) toast(error.message); },
      );
    }, 250);
    return () => { wanted = false; clearTimeout(timer); };
  }, [id]);
  return made?.id === id ? made.images : null;
}

/** The area an element covers over these moments, with some air around it. */
function around(timeline: Timeline, selector: string, times: number[], page: { width: number; height: number }): Box | null {
  const track = trackOf(timeline, selector);
  if (!track || !times.length) return null;
  const boxes = times.map((us) => boxAt(track, us));
  const left = Math.min(...boxes.map(([x]) => x));
  const top = Math.min(...boxes.map(([, y]) => y));
  const right = Math.max(...boxes.map(([x, , w]) => x + w));
  const bottom = Math.max(...boxes.map(([, y, , h]) => y + h));
  const air = Math.max(16, Math.max(right - left, bottom - top) * 0.1);
  const [x0, y0, x1, y1] = [Math.max(0, left - air), Math.max(0, top - air), Math.min(page.width, right + air), Math.min(page.height, bottom + air)];
  return x1 - x0 > 4 && y1 - y0 > 4 ? [x0, y0, x1 - x0, y1 - y0] : null; // it may be off the page
}

/** The largest cells that fit without scrolling, or small ones that scroll. */
function arrange(count: number, aspect: number, width: number, height: number, stacked: number) {
  let best = { columns: 1, width: 0 };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const byWidth = (width - (columns - 1) * GAP) / columns;
    const byHeight = (((height - (rows - 1) * GAP) / rows - LABEL) / stacked) * aspect;
    const cell = Math.floor(Math.min(byWidth, byHeight, 640));
    if (cell > best.width) best = { columns, width: cell };
  }
  if (best.width >= SMALLEST) return best;
  const columns = Math.max(1, Math.floor((width - 12 + GAP) / (SMALLEST + GAP)));
  return { columns, width: Math.floor((width - 12 - (columns - 1) * GAP) / columns) };
}

/** Which of these times the playhead is closest to. Re-renders only when that changes. */
function useNearest(times: number[]): number {
  return useSyncExternalStore(player.subscribe, () => {
    let best = 0;
    for (let i = 1; i < times.length; i++) if (Math.abs(times[i]! - player.atUs) < Math.abs(times[best]! - player.atUs)) best = i;
    return best;
  });
}
