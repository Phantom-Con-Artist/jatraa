import { useEffect, useMemo, useRef } from 'react';
import type { Film } from '../../../film/format.ts';
import { darkroom } from './darkroom.ts';
import type { Span } from './lane.ts';
import { player, usePlaying } from './player.ts';
import { studio, view } from './store.ts';

/** Small pictures of the film along the timeline. They are made one after another, and those that turn out different light up in the colour of whoever changed them. */
interface Cell { picture: ImageBitmap; film: Film; bytes: Uint32Array; changed: number; by: 'person' | 'agent' }

const KEPT = 700;
const GLOW_MS = 1800;
const LADDER = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048, 3072, 4096, 8192];
const COLORS = { person: '237, 89, 9', agent: '0, 104, 135' };

function same(a: Uint32Array, b: Uint32Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function Strip({ film, span, width, height }: { film: Film; span: Span; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const cells = useRef(new Map<number, Cell>());
  const orders = useRef(new Map<number, { film: Film; cancel(): void }>());
  const asked = useRef(0);
  const playing = usePlaying();
  const frame = 1000 / film.fps;
  const wide = (height * film.width) / film.height;
  const last = Math.max(1, Math.ceil(film.length / frame - 1e-6));
  /** Frames from one picture to the next, so that whole pictures lie side by side. */
  const every = LADDER.find((n) => n * frame * span.px >= wide * 0.97) ?? LADDER.at(-1)!;
  const visible = useMemo(() => {
    const list: number[] = [];
    const first = Math.max(0, Math.floor(span.from / (every * frame)) * every);
    for (let n = first; n < last && (n * frame - span.from) * span.px < width; n += every) list.push(n);
    return list;
  }, [span, every, frame, last, width]);

  const draw = () => {
    asked.current = 0;
    const context = canvas.current?.getContext('2d');
    if (!context || !width) return;
    const dpr = window.devicePixelRatio;
    const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)];
    if (context.canvas.width !== w || context.canvas.height !== h) { context.canvas.width = w; context.canvas.height = h; }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, w, h);
    const now = performance.now();
    let glowing = false;
    for (const n of visible) {
      // Until its own picture is there, the nearest one stands in.
      const cell = cells.current.get(n) ?? nearest(cells.current, n, every);
      const x = Math.round((n * frame - span.from) * span.px * dpr);
      const right = Math.round((Math.min(n + every, last) * frame - span.from) * span.px * dpr) - 1;
      const room = right - x;
      if (room < 1) continue;
      context.fillStyle = '#e4e4e4';
      context.fillRect(x, 0, room, h);
      if (!cell) continue;
      const { picture } = cell;
      const scale = room > picture.width * 1.25 ? h / picture.height : Math.max(room / picture.width, h / picture.height);
      const [cw, ch] = [Math.min(picture.width, room / scale), Math.min(picture.height, h / scale)];
      context.drawImage(picture, (picture.width - cw) / 2, (picture.height - ch) / 2, cw, ch, x, 0, cw * scale, ch * scale);
      const glow = 1 - (now - cell.changed) / GLOW_MS;
      if (glow > 0 && cells.current.get(n) === cell) { glowing = true; context.fillStyle = `rgba(${COLORS[cell.by]}, ${Math.min(1, glow * 1.6)})`; context.fillRect(x, h - Math.round(3 * dpr), room, Math.round(3 * dpr)); }
    }
    if (glowing) ask();
  };
  const latest = useRef(draw);
  latest.current = draw;
  const ask = () => { asked.current ||= requestAnimationFrame(() => latest.current()); };

  // What is seen but was made of an older film gets made again: first what the change was about, then what is near the playhead.
  useEffect(() => {
    ask();
    if (!width) return;
    // Pictures of a film that is no longer the one shown, as of a drag that was taken back, must not arrive any more.
    for (const [n, own] of orders.current) if (own.film !== film || !visible.includes(n)) { own.cancel(); orders.current.delete(n); }
    const { fresh } = studio.get();
    const about = Object.keys(fresh);
    const wait = setTimeout(() => {
      const { lookingFrom, lookingTo } = seenByAgent();
      for (const [i, n] of visible.entries()) {
        if (cells.current.get(n)?.film === film) continue;
        orders.current.get(n)?.cancel();
        const T = n * frame;
        const wanted = T >= lookingFrom && T <= lookingTo ? 0 : cells.current.has(n) ? 1 : 0.5;
        orders.current.set(n, { film, cancel: darkroom.order({
          film, T, height: Math.round(height * window.devicePixelRatio), rank: wanted * 1000 + (about.length ? i : Math.abs(T - player.T) / 1000),
          done: (picture) => {
            orders.current.delete(n);
            const bytes = new Uint32Array(picture.data.buffer);
            const before = cells.current.get(n);
            void createImageBitmap(picture).then((bitmap) => {
              const changed = before && !same(before.bytes, bytes) ? performance.now() : before?.changed ?? (studio.get().hand === 'agent' ? performance.now() : 0);
              cells.current.delete(n);
              cells.current.set(n, { picture: bitmap, film, bytes, changed, by: studio.get().hand });
              for (const old of cells.current.keys()) { if (cells.current.size <= KEPT) break; if (!visible.includes(old)) cells.current.delete(old); }
              ask();
            });
          },
        }) });
      }
    }, 90); // several changes in a row are one change here
    return () => clearTimeout(wait);
  }, [film, visible, height, width, playing]);
  useEffect(() => () => { for (const { cancel } of orders.current.values()) cancel(); cancelAnimationFrame(asked.current); }, []);

  return <canvas ref={canvas} className="strip" style={{ width, height }} aria-hidden="true" />;
}

const nearest = (cells: Map<number, Cell>, n: number, reach: number): Cell | undefined => { for (let d = 1; d <= reach; d++) { const cell = cells.get(n - d) ?? cells.get(n + d); if (cell) return cell; } return undefined; };
const seenByAgent = () => { const looks = studio.get().people.flatMap((p) => (p.looking ? [p.looking] : [])); return { lookingFrom: Math.min(Infinity, ...looks.map((l) => l.from)), lookingTo: Math.max(-Infinity, ...looks.map((l) => l.to)) }; };
/** Clears the hint where something met, when nothing is dragged any more. */
export const noLine = () => { if (view.get().line !== null) view.set({ line: null }); };
