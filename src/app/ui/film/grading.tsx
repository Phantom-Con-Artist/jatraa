import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as Press } from 'react';
import { fromOklab, toEncoded } from '../../../film/color.ts';
import type { Points } from '../../../film/curve.ts';
import type { Edit } from '../../../film/edit.ts';
import { HUES, type Effect, type Film, type Layer } from '../../../film/format.ts';
import { drag } from '../hooks.ts';
import { Button, Icon } from './bits.tsx';
import { alongOf, CURVES, hueAt, lineOf, movePoint, neutral, orNull, reaching, reachingCurve, reachOf, roundOf, spotOf, wheelAt, withPoint } from './colours.ts';
import { darkroom } from './darkroom.ts';
import { NumberField, Slider } from './fields.tsx';
import { handle, paramsNow, type Around } from './handling.ts';
import { Row } from './inspector.tsx';
import { draft, edit, view } from './store.ts';
import { startTaking } from './taking.ts';
import { effectItems, effectName, type Property } from './values.ts';

/** Grading by hand: warmth and light, colour wheels, curves, and each hue by itself. */

const FIRST = ['exposure', 'contrast', 'temperature', 'tint', 'saturation', 'black', 'white'];
const WHEELS: Array<[name: string, title: string]> = [['shadows', 'Shadows'], ['midtones', 'Midtones'], ['highlights', 'Highlights'], ['overall', 'Everything']];

/** The grade of a layer. Where there is none yet, the first change makes one. */
export function Grading({ effect, layer, layers, film, T }: { effect: Effect | null; layer: Layer; layers: Layer[]; film: Film; T: number }) {
  const own = effect ?? ({ type: 'grade' } as Effect);
  const items = Object.fromEntries(effectItems(layer, own).map((i) => [i.name, i]));
  const around = { film, layers, T };
  const address = `${layer.id}.${effectName(own)}`;
  const taking = view.use((s) => (s.taking?.effect === address ? s.taking.what : null));
  return (
    <div className="grading">
      {FIRST.map((name) => <Row key={name} item={items[name]!} {...around} beside={name === 'temperature' ? <Button icon="pipette" label="Click on something grey" className="human" on={taking === 'grey'} onClick={() => startTaking({ effect: address, what: 'grey' })} /> : undefined} />)}
      <div className="wheels">{WHEELS.map(([name, title]) => <Wheel key={name} name={name} title={title} items={items} around={around} />)}</div>
      {['balance', 'blend'].filter((name) => WHEELS.slice(0, 3).some(([wheel]) => items[`${wheel}Hue`]!.raw !== undefined || items[`${wheel}Lift`]!.raw !== undefined) || items[name]!.raw !== undefined).map((name) => <Row key={name} item={items[name]!} {...around} />)}
      <CurvePane effect={own} layer={layer} items={items} around={around} />
      <Hues items={items} around={around} />
    </div>
  );
}

const RING = `conic-gradient(${Array.from({ length: 25 }, (_, i) => `hsl(${hueAt(90 - i * 15)} 70% 58%)`).join(', ')})`;
const LIFT = 0.4;

/** Colour pushed into one part of the light: which one by the angle, how much by the distance. Below it, how bright that part is. */
function Wheel({ name, title, items, around }: { name: string; title: string; items: Record<string, Property>; around: Around }) {
  const [hue, amount, lift] = ['Hue', 'Color', 'Lift'].map((part) => handle(items[name + part]!, around)) as [ReturnType<typeof handle>, ReturnType<typeof handle>, ReturnType<typeof handle>];
  const [h, a, l] = [Number(hue.now), Number(amount.now), Number(lift.now)];
  const [x, y] = spotOf(h, a);
  const words = `${title} of ${hue.layer.id}`;
  const make = (to: { hue: number; amount: number }): Edit[] => [...hue.make(to.hue), ...amount.make(to.amount)];
  const keyed = [hue, amount, lift].some((v) => v.state !== 'still');
  const press = (event: Press<HTMLElement>) => {
    if (event.button !== 0) return;
    const reach = event.currentTarget.clientWidth / 2;
    let edits: Edit[] = [];
    // It moves less than the hand, for small changes are what is needed here.
    drag(event, { move: (dx, dy, e) => { const slow = (e.shiftKey ? 0.1 : 0.4) / reach; edits = make(wheelAt([x + dx * slow, y - dy * slow], h)); draft(edits); }, end: () => { if (edits.length) void edit(edits, words); }, cancel: () => draft(null) });
  };
  const keys = (event: KeyboardEvent) => {
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[event.key];
    if (!by || event.altKey || event.ctrlKey) return;
    event.preventDefault(); event.stopPropagation();
    const step = event.shiftKey ? 0.05 : 0.01;
    void edit(make(wheelAt([x + by[0] * step, y + by[1] * step], h)), words, `wheel ${name} ${hue.layer.id}`);
  };
  const reset = () => { const edits = [hue, amount, lift].filter((v, i) => items[name + ['Hue', 'Color', 'Lift'][i]!]!.raw !== undefined).flatMap((v) => v.targets.map((t) => ({ set: t.id, [v.inner]: null }))); if (edits.length) void edit(edits, `Reset ${words}`); };
  return (
    <div className="wheel" data-name={name}>
      <header><b title={`Double-click to put it back`} onDoubleClick={reset}>{title}</b><button type="button" className="key-button" data-state={keyed ? (hue.state === 'here' || lift.state === 'here' ? 'here' : 'moves') : 'still'} aria-label={`Key for ${title.toLowerCase()}`} title="Set or take away a key here" onClick={() => { const here = hue.state === 'here' || lift.state === 'here'; void edit([hue, amount, lift].filter((v) => !here || v.state === 'here').flatMap((v) => v.keys(v.now)), `${here ? 'No key' : 'Key'} for ${words}`); }}><Icon name="key" solid={hue.state === 'here' || lift.state === 'here'} /></button></header>
      <div className="disc" role="slider" tabIndex={0} aria-label={`Colour of the ${title.toLowerCase()}`} aria-valuenow={Math.round(a * 100)} aria-valuetext={`${Math.round(a * 100)}% at ${Math.round(h)}°`} style={{ '--ring': RING } as React.CSSProperties} onPointerDown={press} onKeyDown={keys} onDoubleClick={reset}>
        <i style={{ left: `${50 + x * 50}%`, top: `${50 - y * 50}%`, background: a > 0.004 ? `hsl(${h} ${Math.round(40 + a * 50)}% 55%)` : undefined }} />
      </div>
      <div className="lift"><Slider label={`Light of the ${title.toLowerCase()}`} min={-LIFT} max={LIFT} step={0.005} value={l} rest={0} onTry={lift.onTry} onSet={lift.onSet} /><NumberField label={`Light of the ${title.toLowerCase()} in numbers`} value={l} spec={items[`${name}Lift`]!.spec} onTry={() => {}} onSet={lift.onSet} /></div>
    </div>
  );
}

// Curves

const [W, H] = [256, 168];
const BARS = 64;
/** Which curve was open last. */
let last = 'curveAll';

/** How often each place along a curve occurs in the picture, as it is when it gets there. */
function useOccurring(name: string, { layer, effect, film, T }: { layer: Layer; effect: Effect; film: Film; T: number }): number[] | null {
  const [bars, setBars] = useState<{ name: string; list: number[] } | null>(null);
  const input = useMemo(() => reaching(film, layer.id, effectName(effect)), [film, layer.id, effectName(effect)]);
  useEffect(() => darkroom.order({ film: input, T, height: 90, rank: 1500, done: ({ data }) => {
    const before = reachingCurve(name, paramsNow(film, layer, effectName(effect), T));
    const counts = new Array<number>(BARS).fill(0);
    const wide = roundOf(name) || 1;
    const every = Math.max(1, Math.floor(data.length / 4 / 6000)) * 4;
    for (let i = 0; i < data.length; i += every) {
      if (data[i + 3]! < 128) continue;
      const rgb = before([data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255]);
      // Greys have a hue only on paper.
      if (roundOf(name) && Math.max(...rgb) - Math.min(...rgb) < 0.06) continue;
      counts[Math.min(BARS - 1, Math.max(0, Math.floor((alongOf(name, rgb) / wide) * BARS)))]!++;
    }
    const most = [...counts].sort((a, b) => b - a)[1] || 1;
    setBars({ name, list: counts.map((n) => Math.min(1, Math.sqrt(n / most))) });
  } }), [input, T, name]);
  return bars?.name === name ? bars.list : null;
}
/** A hue as in the film's own colours, for looking at. */
const shade = (hue: number, light = 0.72, chroma = 0.13): string => { const a = (hue * Math.PI) / 180; return `rgb(${fromOklab([light, chroma * Math.cos(a), chroma * Math.sin(a)]).map((c) => Math.round(toEncoded(Math.max(0, Math.min(1, c))) * 255)).join(' ')})`; };
const HUE_STOPS = Array.from({ length: 25 }, (_, i) => i * 15);
const TRACE: Record<string, string> = { curveRed: '#d2352b', curveGreen: '#1d8a3c', curveBlue: '#2a62d8' };

function CurvePane({ effect, layer, items, around }: { effect: Effect; layer: Layer; items: Record<string, Property>; around: Around }) {
  const [name, setName] = useState(last);
  const [open, setOpen] = useState(!folded.has('curves'));
  const show = (next: string) => { last = next; setName(next); const { taking } = view.get(); if (taking?.what === 'curve') view.set({ taking: { ...taking, curve: next } }); };
  const used = (names: string[]) => names.some((n) => items[n]!.raw !== undefined);
  // The curve on brightness alone comes from agents and looks. It is offered once there is one.
  const groups = used(['curve']) ? CURVES.map((g, i) => (i ? g : { ...g, curves: [...g.curves, ['curve', 'Tone'] as [string, string]] })) : CURVES;
  const group = groups.find((g) => g.curves.some(([n]) => n === name)) ?? groups[0]!;
  const shown = group.curves.some(([n]) => n === name) ? name : group.curves[0]![0];
  return (
    <div className="curve-pane">
      <div className="effect-head"><button type="button" aria-expanded={open} onClick={() => { flip('curves'); setOpen(!open); }}><Icon name="right" />Curves{!open && used(groups.flatMap((g) => g.curves.map(([n]) => n))) && <i className="dot" />}</button></div>
      {open && <>
        <div className="choices" role="tablist" aria-label="Kind of curve">{groups.map((g) => <Button key={g.title} role="tab" aria-selected={g === group} on={g === group} onClick={() => show(g.curves[0]![0])}>{g.title}{used(g.curves.map(([n]) => n)) && <i className="dot" />}</Button>)}</div>
        <div className="choices" role="tablist" aria-label="Curve">{group.curves.map(([n, label]) => <Button key={n} role="tab" aria-selected={n === shown} on={n === shown} style={{ color: TRACE[n] }} onClick={() => show(n)}>{label}{used([n]) && <i className="dot" />}</Button>)}</div>
        <CurveField key={shown} name={shown} item={items[shown]!} effect={effect} layer={layer} around={around} />
      </>}
    </div>
  );
}
const folded = new Set<string>(['hues']);
const flip = (id: string) => { if (!folded.delete(id)) folded.add(id); };

/** A curve that is pulled into shape: a click adds a point, a double click takes it away. */
export function CurveField({ name, item, effect, layer, around }: { name: string; item: Property; effect: Effect; layer: Layer; around: Around }) {
  const own = handle(item, around);
  const points = (Array.isArray(item.raw) && item.raw.length ? item.raw : null) as Points | null;
  const [held, setHeld] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const bars = useOccurring(name, { layer, effect, film: around.film, T: around.T });
  const taking = view.use((s) => s.taking?.what === 'curve' && s.taking.effect === `${layer.id}.${effectName(effect)}`);
  const wide = roundOf(name) || 1;
  const straight = neutral(name, 0) !== neutral(name, 1);
  const [low, high] = reachOf(name, points);
  const X = (x: number) => (x / wide) * W;
  const Y = (y: number) => H - ((y - low) / (high - low)) * H;
  const line = lineOf(name, points);
  const path = Array.from({ length: 129 }, (_, i) => `${i ? 'L' : 'M'}${((i / 128) * W).toFixed(1)} ${Y(Math.max(low, Math.min(high, line((i / 128) * wide)))).toFixed(1)}`).join('');
  const set = (next: Points | null) => own.make(next);
  const words = `Curve of ${layer.id}`;
  const spot = (e: { clientX: number; clientY: number }): [number, number] => { const box = svg.current!.getBoundingClientRect(); return [((e.clientX - box.left) / box.width) * wide, high - ((e.clientY - box.top) / box.height) * (high - low)]; };
  const pull = (event: Press<SVGElement>, list: Points, index: number, fresh: boolean) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const box = svg.current!.getBoundingClientRect();
    const [x, y] = list[index]!;
    let next = list;
    setHeld(index);
    if (fresh) draft(set(list));
    drag(event, {
      move: (dx, dy, e) => { const slow = e.shiftKey ? 0.2 : 1; next = movePoint(name, list, index, [x + (dx / box.width) * wide * slow, y - (dy / box.height) * (high - low) * slow]); draft(set(next)); },
      end: () => void edit(set(next), words),
      click: () => { if (fresh) void edit(set(list), words); },
      cancel: () => draft(null),
    });
  };
  const without = (index: number) => { if (!points) return; const next = points.filter((_, i) => i !== index); setHeld(null); void edit(set(next.length > (straight ? 1 : 0) ? orNull(name, next) : null), words); };
  const press = (event: KeyboardEvent, index: number) => {
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[event.key];
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); without(index); return; }
    if (!by || event.altKey || event.ctrlKey || !points) return;
    event.preventDefault(); event.stopPropagation();
    const step = event.shiftKey ? 0.05 : 0.01;
    void edit(set(movePoint(name, points, index, [points[index]![0] + by[0] * step * wide, points[index]![1] + by[1] * step * (high - low)])), words, `curve ${item.address} ${index}`);
  };
  const point = held === null ? null : points?.[held];
  const say = (n: number, of: 'x' | 'y') => (of === 'x' ? (wide > 1 ? `${Math.round(n)}°` : `${Math.round(n * 100)}`) : straight ? `${Math.round(n * 100)}` : name === 'curveHueHue' ? `${n > 0 ? '+' : ''}${Number(n.toFixed(1))}°` : name === 'curveHueLight' ? `${n > 0 ? '+' : ''}${Math.round(n * 100)}` : `${Math.round(n * 100)}%`);
  return (
    <div className="curve-field" data-name={name}>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={item.spec.about} onPointerDown={(event) => { const [x] = spot(event); const { points: list, index } = withPoint(name, points, Math.max(0, Math.min(wide, x))); pull(event, list, index, true); }}>
        <defs>{wide > 1 && <linearGradient id="all-hues">{HUE_STOPS.map((hue) => <stop key={hue} offset={hue / 360} stopColor={shade(hue)} />)}</linearGradient>}{name === 'curveLightSat' && <linearGradient id="all-lights"><stop offset="0" stopColor="#000" /><stop offset="1" stopColor="#fff" /></linearGradient>}{name === 'curveSatSat' && <linearGradient id="all-strengths"><stop offset="0" stopColor="#999" /><stop offset="1" stopColor={shade(29, 0.62, 0.22)} /></linearGradient>}</defs>
        {[0.25, 0.5, 0.75].map((s) => <path key={s} className="guides" d={`M${W * s} 0V${H}M0 ${H * s}H${W}`} />)}
        {bars && <g className="bars">{bars.map((n, i) => n > 0 && <rect key={i} x={(i / BARS) * W} width={W / BARS} y={H - n * H * 0.8} height={n * H * 0.8} fill={wide > 1 ? shade(((i + 0.5) / BARS) * 360) : TRACE[name]} />)}</g>}
        {!straight && <rect y={H - 5} width={W} height={5} fill={`url(#${wide > 1 ? 'all-hues' : name === 'curveLightSat' ? 'all-lights' : 'all-strengths'})`} />}
        <path className="rest" d={straight ? `M0 ${Y(0)}L${W} ${Y(1)}` : `M0 ${Y(neutral(name, 0))}H${W}`} />
        <path className="curve" d={path} style={{ stroke: TRACE[name] }} />
        {(points ?? (straight ? ([[0, 0], [1, 1]] as Points) : [])).map(([x, y], i, all) => (
          <circle key={i} cx={X(x)} cy={Y(Math.max(low, Math.min(high, y)))} r={4.5} data-on={(held === i && !!points) || undefined} tabIndex={0} role="slider" aria-label={`Point ${i + 1}`} aria-valuenow={y} aria-valuetext={`${say(x, 'x')} becomes ${say(y, 'y')}`} onFocus={() => setHeld(i)} onPointerDown={(event) => pull(event, all.map((p) => [...p]), i, false)} onDoubleClick={(event) => { event.stopPropagation(); without(i); }} onKeyDown={(event) => press(event, i)} />
        ))}
      </svg>
      <footer>
        <span>{point ? `${say(point[0], 'x')} → ${say(point[1], 'y')}` : points ? '' : 'Click to add a point'}</span>
        <span className="grow" />
        <Button icon="pipette" label="Take a point from the picture" className="human" on={taking} onClick={() => startTaking({ effect: `${layer.id}.${effectName(effect)}`, what: 'curve', curve: name })} />
        <Button className="quiet" disabled={!points} onClick={() => { setHeld(null); void edit(set(null), `Reset the ${words.toLowerCase()}`); }}>Reset</Button>
      </footer>
    </div>
  );
}

/** Each hue by itself: turned, stronger or weaker, lighter or darker. */
function Hues({ items, around }: { items: Record<string, Property>; around: Around }) {
  const [open, setOpen] = useState(!folded.has('hues'));
  const names = Object.keys(HUES) as Array<keyof typeof HUES>;
  const used = names.some((hue) => ['Shift', 'Sat', 'Light'].some((part) => items[hue + part]!.raw !== undefined));
  return (
    <div className="hues">
      <div className="effect-head"><button type="button" aria-expanded={open} onClick={() => { flip('hues'); setOpen(!open); }}><Icon name="right" />Single colours{!open && used && <i className="dot" />}</button></div>
      {open && <div className="hue-rows"><span /><small>turn</small><small>strength</small><small>light</small>{names.map((hue) => [
        <label key={hue} title={hue}><i style={{ background: shade(HUES[hue], 0.68, 0.17) }} /></label>,
        ...['Shift', 'Sat', 'Light'].map((part) => { const own = handle(items[hue + part]!, around); return <NumberField key={hue + part} label={`${hue} ${{ Shift: 'turn', Sat: 'strength', Light: 'light' }[part]}`} value={Number(own.now)} spec={items[hue + part]!.spec} mixed={own.mixed} rule={own.rule} onTry={own.onTry} onSet={own.onSet} />; }),
      ])}</div>}
    </div>
  );
}
