import { useMemo, useRef, useState, type PointerEvent as Press } from 'react';
import { bezierOf, canonicalEase, easeAt, type Bezier, type Ease } from '../../../film/ease.ts';
import { specsOf, type Film, type Key } from '../../../film/format.ts';
import { drag, useSize } from '../hooks.ts';
import type { Span } from './lane.ts';
import { player } from './player.ts';
import { movingOf, type Moving } from './rows.ts';
import { screen } from './screen.ts';
import { draft, edit, findLayer, select, view } from './store.ts';
import { changeKeys, keyName, show, wordsFor } from './values.ts';

const NAMED = ['settle', 'travel', 'drive', 'fall', 'linear', 'smooth', 'hold', 'spring', 'back.out', 'bounce.out'];
const plot = (ease: Ease | undefined, width: number, height: number, room = 0): string => Array.from({ length: 41 }, (_, i) => `${i ? 'L' : 'M'}${((i / 40) * width).toFixed(2)} ${(height - room - easeAt(ease, i / 40, 0.6) * (height - room * 2)).toFixed(2)}`).join('');

/** How a movement gets to a key: a list of names, and handles for a curve of one's own. */
export function EaseField({ ease, onTry, onSet, onCancel }: { ease: Ease | undefined; onTry: (ease: Ease) => void; onSet: (ease: Ease) => void; onCancel: () => void }) {
  const [held, setHeld] = useState<Bezier | null>(null);
  const now = held ?? ease;
  const bezier = bezierOf(now);
  const name = Array.isArray(now) ? null : now ?? 'power2.inOut';
  const [w, h, room] = [240, 120, 26];
  const spot = (x: number, y: number): [number, number] => [x * w, h - room - y * (h - room * 2)];
  const pull = (which: 0 | 1) => (event: Press<SVGElement>) => {
    const start = bezier!;
    const box = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    let next = start;
    drag(event, {
      move: (dx, dy) => {
        const x = Math.max(0, Math.min(1, start[which * 2]! + dx / box.width));
        const y = Math.max(-0.8, Math.min(1.8, start[which * 2 + 1]! - (dy / box.height) * (h / (h - room * 2))));
        next = start.map((v, i) => (i === which * 2 ? Number(x.toFixed(3)) : i === which * 2 + 1 ? Number(y.toFixed(3)) : v)) as Bezier;
        setHeld(next);
        onTry(next);
      },
      end: () => { setHeld(null); onSet(next); },
      cancel: () => { setHeld(null); onCancel(); },
    });
  };
  return (
    <div className="ease">
      <svg viewBox={`-6 0 ${w + 12} ${h}`} className="ease-curve" role="img" aria-label={`Ease ${name ?? bezier!.join(', ')}`}>
        <path className="guides" d={`M0 ${h - room}H${w}M0 ${room}H${w}`} />
        <path className="curve" d={plot(now, w, h, room)} />
        {bezier && [0, 1].map((i) => { const [x, y] = spot(bezier[i * 2]!, bezier[i * 2 + 1]!); const [ex, ey] = spot(i, i); return <g key={i} className="handle"><path d={`M${ex} ${ey}L${x} ${y}`} /><circle cx={x} cy={y} r="5" onPointerDown={pull(i as 0 | 1)} /></g>; })}
      </svg>
      <div className="ease-names">{NAMED.map((n) => <button key={n} type="button" aria-pressed={name === n} title={n} onPointerEnter={() => onTry(n)} onPointerLeave={onCancel} onClick={() => onSet(n)}><svg viewBox="-2 -5 28 26" aria-hidden="true"><path d={plot(n, 24, 16)} /></svg><small>{n.replace('.out', '')}</small></button>)}</div>
      <input aria-label="Ease as text" defaultValue={Array.isArray(ease) ? ease.join(', ') : ease ?? 'power2.inOut'} key={String(ease)} spellCheck={false} onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); }} onBlur={(event) => { const text = event.target.value.trim(); const parts = text.split(/[\s,]+/).map(Number); const next = canonicalEase(parts.length === 4 && parts.every(Number.isFinite) ? parts : text); if (next && String(next) !== String(ease)) onSet(next); }} />
    </div>
  );
}

/** The value of moving properties over time. Keys can be pulled in time and value, and the handles between them bent. */
export function Curves({ film, span, width }: { film: Film; span: Span; width: number }) {
  const selected = view.use((s) => s.selected);
  const curve = view.use((s) => s.curve);
  const keys = view.use((s) => s.keys);
  const layer = findLayer(film, selected.at(-1));
  const lines = useMemo(() => (layer ? movingOf(layer).filter((m) => kindOf(film, layer.id, m) === 'number') : []), [layer, film]);
  const one = lines.find((l) => l.address === curve) ?? lines[0];
  return (
    <div className="rows curves">
      <div className="tree list">
        {!lines.length && <p className="quiet">{layer ? 'Nothing in this layer moves by numbers yet.' : 'Select a layer to see its curves.'}</p>}
        {lines.map((l) => <button key={l.address} type="button" aria-pressed={l === one} onClick={() => { select([layer!.id]); view.set({ curve: l.address }); }}>{wordsFor(l.name)}{l.rule && <small>ƒ</small>}</button>)}
      </div>
      <div className="lane">{one && layer && <Graph key={one.address} film={film} layer={layer.id} line={one} span={span} width={width} keys={keys} />}</div>
    </div>
  );
}

const kindOf = (film: Film, id: string, { name, keys }: Moving): string => { const layer = findLayer(film, id)!; return specsOf(layer.type)[name]?.kind ?? (keys.length ? (typeof keys[0]!.v === 'number' ? 'number' : 'other') : 'number'); };

function Graph({ film, layer, line, span, width, keys }: { film: Film; layer: string; line: Moving; span: Span; width: number; keys: string[] }) {
  const [ref, { height }] = useSize<HTMLDivElement>();
  const svg = useRef<SVGSVGElement>(null);
  const { scene } = screen;
  const place = scene?.places.get(layer);
  const when = (t: number): number => (place ? scene!.filmTime(place, t) : t);
  const start = when(0);
  const name = line.address.slice(layer.length + 1);
  const read = (T: number): number => { try { return place ? Number(scene!.valueAt(place, name, T)) : 0; } catch { return 0; } };
  const samples = useMemo(() => {
    const list: Array<[number, number]> = [];
    for (let x = 0; x <= width; x += 3) { const T = span.from + x / span.px; if (T >= start - 1 && T <= film.length) list.push([x, read(T)]); }
    return list;
  }, [film, span, width, name, scene]);
  const values = [...samples.map(([, v]) => v), ...line.keys.map((k) => Number(k.v))].filter(Number.isFinite);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const pad = (high - low || 1) * 0.18;
  const [bottom, top] = [low - pad, high + pad];
  const X = (t: number) => (when(t) - span.from) * span.px;
  const Y = (v: number) => height - ((v - bottom) / (top - bottom)) * height;
  const step = 10 ** Math.floor(Math.log10((top - bottom) / 3)) || 1;
  const grid = Array.from({ length: Math.min(12, Math.ceil((top - bottom) / step) + 1) }, (_, i) => (Math.ceil(bottom / step) + i) * step).filter((v) => v < top);
  const names = grid.length > 6 ? grid.filter((_, i) => i % 2 === 0) : grid;
  const pullKey = (key: Key) => (event: Press<SVGElement>) => {
    const own = keyName(line.address, key.t);
    view.set({ keys: [own], tab: 'layer' });
    let result: ReturnType<typeof changeKeys> | null = null;
    drag(event, {
      move: (dx, dy, e) => {
        const t = e.shiftKey ? key.t : ((T: number) => (place ? scene!.localAt(place, T) : T))(Math.round((when(key.t) + dx / span.px) / player.frame) * player.frame);
        const v = Number((Number(key.v) - (dy / height) * (top - bottom)).toFixed(3));
        result = changeKeys(film, [own], (k) => ({ ...k, t, v }));
        draft(result.edits);
        view.set({ keys: result.keys });
      },
      end: () => { if (result) void edit(result.edits, `Key of ${line.address}`); },
      cancel: () => { draft(null); view.set({ keys: [own] }); },
      click: () => { player.pause(); player.seek(when(key.t)); },
    });
  };
  /** Handles belong to the key a movement arrives at. */
  const bend = (a: Key, b: Key, which: 0 | 1) => (event: Press<SVGElement>) => {
    const from = bezierOf(b.ease)!;
    const [w, h] = [(b.t - a.t) * span.px, Y(Number(a.v)) - Y(Number(b.v))];
    let next: Bezier = from;
    drag(event, {
      move: (dx, dy) => {
        next = [...from] as Bezier;
        next[which * 2] = Number(Math.max(0, Math.min(1, from[which * 2]! + dx / w)).toFixed(3));
        if (Math.abs(h) > 2) next[which * 2 + 1] = Number((from[which * 2 + 1]! - dy / h).toFixed(3));
        draft(changeKeys(film, [keyName(line.address, b.t)], (k) => ({ ...k, ease: next })).edits);
      },
      end: () => void edit(changeKeys(film, [keyName(line.address, b.t)], (k) => ({ ...k, ease: next })).edits, `Curve of ${line.address}`),
      cancel: () => draft(null),
    });
  };
  return (
    <div className="graph" ref={ref}>
      {height > 0 && (
        <svg ref={svg} width={width} height={height}>
          {names.map((v) => <g key={v}><line className="guides" x1={0} x2={width} y1={Y(v)} y2={Y(v)} /><text x={6} y={Y(v) - 4}>{show(v, 3)}</text></g>)}
          <path className="value-line" d={samples.map(([x, v], i) => `${i ? 'L' : 'M'}${x} ${Y(v).toFixed(1)}`).join('')} />
          {line.keys.slice(1).map((b, i) => {
            const a = line.keys[i]!;
            const curve = bezierOf(b.ease);
            if (!curve || !keys.some((k) => k === keyName(line.address, b.t) || k === keyName(line.address, a.t))) return null;
            return [0, 1].map((n) => { const [x, y] = [X(a.t + (b.t - a.t) * curve[n * 2]!), Y(Number(a.v) + (Number(b.v) - Number(a.v)) * curve[n * 2 + 1]!)]; const end = n ? b : a; return <g key={`${b.t}-${n}`} className="handle"><line x1={X(end.t)} y1={Y(Number(end.v))} x2={x} y2={y} /><circle cx={x} cy={y} r={4} onPointerDown={bend(a, b, n as 0 | 1)} /></g>; });
          })}
          {line.keys.map((k) => <path key={k.t} className="curve-key" data-on={keys.includes(keyName(line.address, k.t)) || undefined} d={`M${X(k.t)} ${Y(Number(k.v)) - 5.5}l5.500 5.500-5.500 5.500-5.500-5.500z`} onPointerDown={pullKey(k)} />)}
        </svg>
      )}
      {line.rule && <p className="quiet rule-note">Follows ƒ {line.rule}</p>}
    </div>
  );
}
