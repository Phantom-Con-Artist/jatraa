import { useRef, useState, type KeyboardEvent, type PointerEvent as Press } from 'react';
import type { Edit } from '../../../film/edit.ts';
import { isHeard, type Effect, type Film, type Layer } from '../../../film/format.ts';
import { TREATMENT_KINDS, treatmentOf, TREATMENTS } from '../../../film/library/treatments.ts';
import { bandFilters, BANDS, heldBack, responseOf } from '../../../film/sound/dsp.ts';
import { drag, useWheel } from '../hooks.ts';
import { Button } from './bits.tsx';
import { Slider } from './fields.tsx';
import { handle, presentOf, type Around } from './handling.ts';
import { Fold, Row } from './inspector.tsx';
import { useTrial } from './library.tsx';
import { useWatch } from './meters.tsx';
import { player } from './player.ts';
import { draft, edit } from './store.ts';
import { effectItems, effectName, type Property } from './values.ts';

/** Work on sounds by hand: an equalizer to pull into shape, a compressor as a curve, and ready-made ways to begin. */

interface PanelProps { effect: Effect; layer: Layer; layers: Layer[]; film: Film; T: number }
const [W, H] = [256, 150];

/** Where a sound is heard among those that the window plays by themselves: its track in the film, or all the others. */
export const stemOf = (film: Film, id: string): string => { const holds = (l: Layer): boolean => l.id === id || !!l.layers?.some(holds); const top = film.layers.find(holds); return top?.track === 'sound' ? top.id : ''; };

/** The settings of an effect at the playhead, and how several of them are changed at once. */
function settings({ effect, layer, layers, film, T }: PanelProps) {
  const around: Around = { film, layers, T };
  const items = Object.fromEntries(effectItems(layer, effect).map((i) => [i.name, i])) as Record<string, Property>;
  return {
    around, items,
    now: (name: string): number => Number(presentOf(film, layer, items[name]!, T)),
    make: (values: Record<string, number | null>): Edit[] => Object.entries(values).flatMap(([name, value]) => handle(items[name]!, around).make(value)),
  };
}

// Equalizer

const [LOW, HIGH] = [20, 20_000];
const X = (hz: number): number => (Math.log(Math.max(LOW, Math.min(HIGH, hz)) / LOW) / Math.log(HIGH / LOW)) * W;
const hzAt = (x: number): number => LOW * (HIGH / LOW) ** (Math.max(0, Math.min(W, x)) / W);
/** To two or three figures. Nobody hears the rest. */
const tidyHz = (hz: number): number => (hz < 100 ? Math.round(hz) : hz < 1000 ? Math.round(hz / 5) * 5 : Math.round(hz / 50) * 50);
export const inHz = (hz: number): string => (hz >= 1000 ? `${Number((hz / 1000).toFixed(hz < 10_000 ? 2 : 1))} kHz` : `${Math.round(hz)} Hz`);
const TITLES: Record<string, string> = { cutLow: 'Cut', low: 'Low', lowMid: 'Low mid', highMid: 'High mid', high: 'High', cutHigh: 'Cut' };
const LONG: Record<string, string> = { cutLow: 'Takes away what is lower', low: 'All low parts', lowMid: 'Around a place in the lower middle', highMid: 'Around a place in the upper middle', high: 'All high parts', cutHigh: 'Takes away what is higher' };
let lastBand = 'highMid';

export function Equalizer(props: PanelProps) {
  const { effect, layer, film } = props;
  const { items, now, make, around } = settings(props);
  const [held, setHeld] = useState(lastBand);
  const box = useRef<HTMLDivElement>(null);
  const choose = (name: string) => { lastBand = name; setHeld(name); };
  const words = `Tone of ${layer.id}`;
  const most = BANDS.some((b) => !b.sharp && Math.abs(now(b.name)) > 13) ? 26 : 15;
  const Y = (db: number): number => H / 2 - (db / most) * (H / 2);
  const filters = BANDS.flatMap((band) => bandFilters(band, now));
  const at = (hz: number): number => filters.reduce((sum, f) => sum + responseOf(f, hz), 0);
  const path = Array.from({ length: 129 }, (_, i) => { const x = (i / 128) * W; return `${i ? 'L' : 'M'}${x.toFixed(1)} ${Y(Math.max(-most * 1.2, Math.min(most * 1.2, at(hzAt(x))))).toFixed(1)}`; }).join('');
  /** Where the handle of a band is. A cut that is off waits at its edge. */
  const spotOf = ({ name, at: place, sharp }: (typeof BANDS)[number]): [number, number] => (sharp ? [now(name) ? X(now(name)) : name === 'cutLow' ? 0 : W, Y(0)] : [X(now(place)), Y(now(name))]);
  /** What a band becomes when its handle is put somewhere. */
  const moved = ({ name, at: place, sharp }: (typeof BANDS)[number], [x, y]: [number, number]): Record<string, number | null> => {
    if (sharp) return { [name]: name === 'cutLow' ? (x < 2 ? null : tidyHz(hzAt(x))) : x > W - 2 ? null : tidyHz(hzAt(x)) };
    const { min = LOW, max = HIGH } = items[place]!.spec;
    const db = ((H / 2 - y) / (H / 2)) * most;
    return { [place]: Math.max(min, Math.min(max, tidyHz(hzAt(x)))), [name]: Math.abs(db) < 0.3 ? 0 : Math.max(-24, Math.min(24, Number(db.toFixed(1)))) };
  };
  const pull = (event: Press<Element>, band: (typeof BANDS)[number]) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    choose(band.name);
    const { width, height } = box.current!.getBoundingClientRect();
    const [x, y] = spotOf(band);
    let edits: Edit[] = [];
    drag(event, {
      move: (dx, dy, e) => { const slow = e.shiftKey ? 0.2 : 1; edits = make(moved(band, [x + (dx / width) * W * slow, y + (dy / height) * H * slow])); draft(edits); },
      end: () => { if (edits.length) void edit(edits, words); },
      cancel: () => draft(null),
    });
  };
  /** Anywhere else the nearest handle is taken. */
  const press = (event: Press<SVGSVGElement>) => {
    const { left, top, width, height } = box.current!.getBoundingClientRect();
    const [x, y] = [((event.clientX - left) / width) * W, ((event.clientY - top) / height) * H];
    const far = (b: (typeof BANDS)[number]) => { const [bx, by] = spotOf(b); return Math.hypot(bx - x, (by - y) * 0.4); };
    pull(event, [...BANDS].sort((a, b) => far(a) - far(b))[0]!);
  };
  const reset = (band: (typeof BANDS)[number]) => { const names = [band.name, band.at, ...(band.width ? [band.width] : [])].filter((n, i, all) => all.indexOf(n) === i && items[n]!.raw !== undefined); if (names.length) void edit(make(Object.fromEntries(names.map((n) => [n, null]))), words); };
  const keys = (event: KeyboardEvent, band: (typeof BANDS)[number]) => {
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); reset(band); return; }
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[event.key];
    if (!by || event.altKey || event.ctrlKey) return;
    event.preventDefault(); event.stopPropagation();
    const [x, y] = spotOf(band);
    const step = event.shiftKey ? 4 : 1;
    void edit(make(moved(band, [x + by[0] * step * 1.4, y - (by[1] * step * 0.5 * (H / 2)) / most])), words, `eq ${band.name} ${layer.id}`);
  };
  // The wheel makes the held one wider or narrower.
  useWheel(box, (event) => {
    const band = BANDS.find((b) => b.name === held);
    if (!band?.width || !now(band.name) || event.ctrlKey) return;
    event.preventDefault();
    void edit(make({ [band.width]: Number(Math.max(0.1, Math.min(4, now(band.width) * (event.deltaY > 0 ? 1.12 : 1 / 1.12))).toFixed(2)) }), words, `eq width ${band.name} ${layer.id}`);
  });
  const band = BANDS.find((b) => b.name === held)!;
  const used = ({ name, sharp }: (typeof BANDS)[number]) => (sharp ? now(name) > 0 : Math.abs(now(name)) > 0.01 || typeof items[name]!.raw === 'object');
  return (
    <div className="curve-field equalizer">
      <div ref={box} className="graph">
        <Tones id={stemOf(film, layer.id)} />
        <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Equalizer of ${layer.id}`} onPointerDown={press}>
          {[100, 1000, 10_000].map((hz) => <g key={hz}><path className="guides" d={`M${X(hz)} 0V${H}`} /><text x={X(hz) + 2} y={H - 3}>{hz < 1000 ? hz : `${hz / 1000}k`}</text></g>)}
          {[-10, 10].map((db) => <path key={db} className="guides" d={`M0 ${Y(db)}H${W}`} />)}
          <path className="rest" d={`M0 ${Y(0)}H${W}`} />
          <path className="curve" d={path} />
          {BANDS.map((b) => { const [x, y] = spotOf(b); return <circle key={b.name} cx={x} cy={Math.max(4, Math.min(H - 4, y))} r={4.500} data-on={held === b.name || undefined} data-off={!used(b) || undefined} tabIndex={0} role="slider" aria-label={LONG[b.name]} aria-valuenow={now(b.name)} aria-valuetext={b.sharp ? (now(b.name) ? inHz(now(b.name)) : 'off') : `${now(b.name)} dB at ${inHz(now(b.at))}`} onFocus={() => choose(b.name)} onPointerDown={(event) => pull(event, b)} onDoubleClick={(event) => { event.stopPropagation(); reset(b); }} onKeyDown={(event) => keys(event, b)}><title>{LONG[b.name]}. Double click puts it back{b.width ? ', the wheel makes it wider or narrower' : ''}</title></circle>; })}
        </svg>
      </div>
      <div className="choices" role="tablist" aria-label="Part of the equalizer">{BANDS.map((b) => <Button key={b.name} role="tab" aria-selected={held === b.name} on={held === b.name} title={LONG[b.name]} onClick={() => choose(b.name)}>{TITLES[b.name]}{used(b) && <i className="dot" />}</Button>)}</div>
      {[band.name, band.at, band.width].filter((n, i, all): n is string => !!n && all.indexOf(n) === i).map((n) => <Row key={n} item={items[n]!} {...around} />)}
    </div>
  );
}

/** What is heard at the moment, from low to high, behind the curve. */
function Tones({ id }: { id: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useWatch(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return false;
    const [wide, high] = [context.canvas.clientWidth, context.canvas.clientHeight];
    if (context.canvas.width !== wide || context.canvas.height !== high) { context.canvas.width = wide; context.canvas.height = high; }
    context.clearRect(0, 0, wide, high);
    if (!player.speaker.woken || !wide) return false;
    const heard = player.speaker.ear(id).tones();
    let any = false;
    context.beginPath();
    context.moveTo(0, high);
    for (let x = 0; x <= wide; x += 2) {
      const [from, to] = [hzAt((x / wide) * W), hzAt(((x + 2) / wide) * W)];
      // High parts are weaker in nearly all sounds, and drawn as strong as they seem.
      const db = heard(from, to) + 3.5 * Math.log2(from / 1000);
      const y = Math.max(0, Math.min(1, (db + 84) / 66));
      if (y > 0.01) any = true;
      context.lineTo(x, high * (1 - y));
    }
    context.lineTo(wide, high);
    context.fillStyle = '#00000017';
    context.fill();
    return any;
  });
  return <canvas ref={canvas} aria-hidden="true" />;
}

// Compressor

const FLOOR = -60;
/** How loud a sound comes out for how loud it goes in. The corner and the end can be pulled. */
export function Compressor(props: PanelProps) {
  const { layer } = props;
  const { now, make } = settings(props);
  const box = useRef<SVGSVGElement>(null);
  const [threshold, ratio, knee] = [now('threshold'), now('ratio'), now('knee')];
  const size = H;
  const at = (db: number): number => ((db - FLOOR) / -FLOOR) * size;
  const out = (db: number): number => db + heldBack(db, threshold, ratio, knee);
  const path = Array.from({ length: 61 }, (_, i) => { const db = FLOOR + i; return `${i ? 'L' : 'M'}${at(db).toFixed(1)} ${(size - at(out(db))).toFixed(1)}`; }).join('');
  const words = `Compressor of ${layer.id}`;
  const pull = (what: 'threshold' | 'ratio') => (event: Press<Element>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const { width, height } = box.current!.getBoundingClientRect();
    const loudest = threshold - threshold / ratio; // how loud the loudest sound comes out
    let edits: Edit[] = [];
    drag(event, {
      move: (dx, dy, e) => {
        const slow = e.shiftKey ? 0.2 : 1;
        if (what === 'threshold') edits = make({ threshold: Math.max(-70, Math.min(0, Math.round((threshold + (dx / width) * -FLOOR * slow) * 2) / 2)) });
        else { const to = Math.max((threshold * 29) / 30, Math.min(0, loudest - (dy / height) * -FLOOR * slow)); edits = make({ ratio: threshold < 0 ? Number((threshold / (threshold - to)).toFixed(1)) : 1 }); }
        draft(edits);
      },
      end: () => { if (edits.length) void edit(edits, words); },
      cancel: () => draft(null),
    });
  };
  return (
    <div className="curve-field compressor">
      <svg ref={box} viewBox={`0 0 ${size} ${size}`} role="group" aria-label={`Compressor of ${layer.id}`}>
        {[-40, -20].map((db) => <path key={db} className="guides" d={`M${at(db)} 0V${size}M0 ${size - at(db)}H${size}`} />)}
        <path className="rest" d={`M0 ${size}L${size} 0`} />
        <path className="curve" d={path} />
        <circle cx={at(Math.max(FLOOR, threshold))} cy={size - at(Math.max(FLOOR, out(threshold)))} r={4.500} role="slider" tabIndex={-1} aria-label="Where it begins" aria-valuenow={threshold} aria-valuetext={`${threshold} dB`} onPointerDown={pull('threshold')}><title>{`Begins at ${threshold} dB. Drag it to the side`}</title></circle>
        <circle cx={size} cy={size - at(out(0))} r={4.500} role="slider" tabIndex={-1} aria-label="How much it holds back" aria-valuenow={ratio} aria-valuetext={`${ratio} to 1`} onPointerDown={pull('ratio')}><title>{`${ratio} : 1. Drag it up or down`}</title></circle>
      </svg>
    </div>
  );
}

// Ready-made

/** Treatments for what is selected. Resting on one plays the film with it, a click keeps it. */
export function Treatments({ layer, layers, film }: { layer: Layer; layers: Layer[]; film: Film }) {
  const trying = useTrial();
  const ids = layers.filter(isHeard).map((l) => l.id);
  const own = treatmentOf(layer.effects);
  const words = ids.length > 3 ? `${ids.length} sounds` : ids.join(', ');
  const listen = (name: string) => { const T = trying.home(); const from = T > film.length - 1500 ? 0 : T; trying.start([{ treatment: name, on: ids }], from, Math.min(film.length, from + 7000)); };
  const strong = (amount: number): Edit[] => [{ treatment: own!.name, on: ids, ...(amount < 1 ? { amount: Number(amount.toFixed(2)) } : {}) }];
  return (
    <Fold id="ready-made" title="Ready-made" start={own !== null || !layer.effects?.length}>
      <div className="treatments" onPointerLeave={trying.stop}>
        {TREATMENT_KINDS.map(([kind, title]) => (
          <div key={kind}><h4>{title}</h4>{Object.entries(TREATMENTS).filter(([, t]) => t.kind === kind).map(([name, t]) => (
            <button key={name} type="button" className="ready" aria-pressed={own?.name === name} title={`${t.about[0]!.toUpperCase()}${t.about.slice(1)}. For ${t.for}`} onPointerEnter={() => listen(name)} onPointerLeave={trying.stop}
              onClick={() => { trying.stop(); const off = own?.name === name; void edit([{ treatment: off ? null : name, on: ids }], off ? `No treatment for ${words}` : `${name[0]!.toUpperCase()}${name.slice(1)}: ${words}`); }}>{name}</button>
          ))}</div>
        ))}
      </div>
      {own && <div className="property"><label title="How much of it is heard">strength</label><Slider label="Strength of the treatment" min={0.05} max={1} step={0.05} rest={1} value={own.amount} onTry={(to) => draft(strong(to))} onSet={(to, nudged) => void edit(strong(to), `Strength of ${own.name}`, nudged ? `treatment ${ids.join()}` : undefined)} /></div>}
    </Fold>
  );
}
