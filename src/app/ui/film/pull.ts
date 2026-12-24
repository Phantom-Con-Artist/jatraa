import { applyEdits, type Edit } from '../../../film/edit.ts';
import type { Film } from '../../../film/format.ts';
import { drag } from '../hooks.ts';
import { panBy, spanNow } from './lane.ts';
import { player } from './player.ts';
import { magnets, rowsOf, snap } from './rows.ts';
import { draft, edit, studio, view } from './store.ts';

interface Pull {
  /** The edits for a distance in time. It is always a whole number of frames. */
  make(by: number, event: PointerEvent): Edit[];
  /** Times that go along: whichever comes close to something meets it. */
  edges: number[];
  /** Layers that are no longer where they were, so nothing can meet them there. */
  without: ReadonlySet<string>;
  /** What the step is called. */
  what(by: number, film: Film): string;
  /** Where a line shows what happens. Null shows none. */
  line?(by: number, film: Film): number | null;
  /** What is written next to it. */
  say?(by: number, film: Film): string;
  /** The moment worth seeing meanwhile. Afterwards the playhead goes back. */
  show?(film: Film, by: number): number | null;
  /** Anything besides the distance that changes what is possible, such as the track under the pointer. */
  also?(event: PointerEvent): string;
  /** Alt has a meaning of its own here, so it does not keep things from meeting. */
  alt?: boolean;
  click?(event: PointerEvent): void;
  done?(touched: string[], film: Film): void;
}
interface Tried { n: number; edits: Edit[]; film: Film }

/** Three frames later as +3 f. */
export const frames = (by: number): string => { const n = Math.round(by / player.frame); return `${n < 0 ? '−' : '+'}${Math.abs(n)} f`; };

const BORDER = 22;

/** Drags something along the time by whole frames. The engine is asked at every step, so nothing goes further than it can: no clip runs past its file or into its neighbour. */
export function pull(event: { currentTarget: Element; pointerId: number; clientX: number; clientY: number }, { make, edges, without, what, line, say, show, also, alt, click, done }: Pull) {
  const film = studio.get().film!;
  const frame = 1000 / film.fps;
  const was = player.T;
  const lane = event.currentTarget.closest('.lane')!.getBoundingClientRect();
  const timeAt = (x: number) => { const { from, px } = spanNow(); return from + (x - lane.left) / px; };
  const start = timeAt(event.clientX);
  const targets = magnets(film, rowsOf(film, view.get().open), without, player.shown);
  const ms = (n: number) => Number((n * frame).toFixed(3));
  let limits = { key: '', low: -Infinity, high: Infinity };
  let now: Tried | null = null;
  let latest: PointerEvent | null = null;
  let timer = 0;
  /** What was shown before it began, as a film that gets longer meanwhile must not slide away under the pointer. */
  const { span } = view.get();

  const attempt = (n: number, e: PointerEvent): Tried | null => { try { const edits = n || also ? make(ms(n), e) : []; return { n, edits, film: edits.length ? applyEdits(film, edits).film : film }; } catch { return null; } };
  const reach = (wanted: number, e: PointerEvent): Tried => {
    const key = also?.(e) ?? '';
    if (key !== limits.key) limits = { key, low: -Infinity, high: Infinity };
    const n = Math.max(limits.low, Math.min(limits.high, wanted));
    const straight = attempt(n, e);
    if (straight) return straight;
    // Somewhere between here and there it becomes impossible.
    let [good, bad, best] = [0, n, null as Tried | null];
    while (Math.abs(bad - good) > 1) { const middle = Math.trunc((good + bad) / 2); const tried = attempt(middle, e); if (tried) [good, best] = [middle, tried]; else bad = middle; }
    if (n > 0) limits.high = good; else if (n < 0) limits.low = good;
    return best ?? attempt(0, e) ?? { n: 0, edits: [], film };
  };
  const move = (e: PointerEvent) => {
    latest = e;
    let by = timeAt(e.clientX) - start;
    if (view.get().snapping && (alt || !e.altKey)) {
      const { px } = spanNow();
      let nearest: number | null = null;
      for (const edge of edges) { const { met } = snap(edge + by, targets, 7 / px, frame); if (met !== null && (nearest === null || Math.abs(met - edge - by) < Math.abs(nearest - by))) nearest = met - edge; }
      by = nearest ?? by;
    }
    now = reach(Math.round(by / frame), e);
    draft(now.edits, now.film);
    const at = line ? line(ms(now.n), now.film) : edges.length ? edges[0]! + ms(now.n) : null;
    view.set({ line: at === null ? null : Math.max(0, at), reading: say?.(ms(now.n), now.film) ?? null });
    const T = show?.(now.film, ms(now.n));
    if (typeof T === 'number') player.seek(T);
  };
  /** At the border of what is shown, more comes into view. */
  const further = () => {
    if (!latest || !view.get().span) return;
    const over = latest.clientX > lane.right - BORDER ? latest.clientX - lane.right + BORDER : latest.clientX < lane.left + BORDER ? latest.clientX - lane.left - BORDER : 0;
    if (!over || latest.clientX < lane.left - 60) return;
    const { from } = spanNow();
    panBy(Math.max(-40, Math.min(40, over)));
    if (spanNow().from !== from) move(latest);
  };
  const over = () => { clearInterval(timer); view.set({ line: null, reading: null, ...(span === null ? { span: null } : {}) }); if (show) player.seek(was); };
  drag(event, {
    move: (_dx, _dy, e) => { if (!timer) { timer = window.setInterval(further, 40); if (span === null) view.set({ span: spanNow() }); } move(e); },
    end: () => { over(); const last = now; if (last?.edits.length) void edit(last.edits, what(ms(last.n), last.film)).then((touched) => { if (touched) done?.(touched, last.film); }); else draft(null); },
    cancel: () => { over(); draft(null); },
    click,
  });
}
