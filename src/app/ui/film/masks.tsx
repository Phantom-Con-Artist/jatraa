import { useEffect, useState, type PointerEvent as Press } from 'react';
import type { Edit } from '../../../film/edit.ts';
import type { Effect, Film, Layer } from '../../../film/format.ts';
import { project, type Mat4 } from '../../../film/matrix.ts';
import type { Seen } from '../../../film/draw/measure.ts';
import { drag } from '../hooks.ts';
import { Button, Icon, type IconName } from './bits.tsx';
import { onto, type Guide, type Point } from './handles.ts';
import { handle, presentOf } from './handling.ts';
import { Row } from './inspector.tsx';
import { player } from './player.ts';
import { screen } from './screen.ts';
import { groundOf, handlesOf, inLayer, outline, pulled, type Shape } from './shapes.ts';
import { draft, edit, findLayer, studio, view } from './store.ts';
import { splitEffect, startTaking } from './taking.ts';
import { effectName, partItems, rawIn, setEdit } from './values.ts';

/** Effects that work only on a part of the picture: inside a shape that is pulled on the frame, or on colours taken from it. */

interface Own { layer: Layer; effect: string; shape: Shape; ground: Mat4; t: number }
/** The shape that is open now, as it is at a moment. */
function shapeNow(film: Film, all: readonly Seen[], T: number): Own | null {
  const { part, taking } = view.get();
  if (!part || taking) return null;
  const [id, name] = splitEffect(part);
  const layer = findLayer(film, id);
  const effect = (layer?.effects ?? []).find((e) => effectName(e) === name);
  const place = screen.scene?.places.get(id);
  if (!layer || !effect || !place) return null;
  const ground = groundOf(all, id);
  const values = Object.fromEntries(partItems(layer, effect).map((i) => [i.name, presentOf(film, layer, i, T)])) as Record<string, any>;
  if (!ground || values.mask === 'none') return null;
  return { layer, effect: name, ground, t: screen.scene!.localAt(place, T), shape: { kind: values.mask, x: values.maskX, y: values.maskY, width: values.maskWidth, height: values.maskHeight, scale: Math.max(0.001, values.maskScale), rotation: values.maskRotation, softness: values.maskSoftness, path: values.maskPath } };
}

/** The open shape over the frame, with its handles. */
export function MaskMarks({ film, all, px, T, still }: { film: Film; all: readonly Seen[]; px: number; T: number; still: boolean }) {
  view.use((s) => s.part);
  view.use((s) => s.taking);
  const own = shapeNow(film, all, T);
  if (!own) return null;
  const { shape, ground } = own;
  const line = outline(shape, ground);
  // Handles keep their size, however large the layer or the shape is drawn.
  const [a, b] = [project(ground, ...inLayer(shape, [0, 0])), project(ground, ...inLayer(shape, [1, 0]))];
  const unit = px / Math.max(1e-4, Math.hypot(b[0] - a[0], b[1] - a[1]));
  const soft = shape.softness / 2;
  const turned = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  return (
    <g className="mask">
      {shape.kind !== 'line' && <path className="inside" d={line} data-mask="move" />}
      {shape.kind !== 'path' && soft > 0 && [-soft, soft].map((more) => <path key={more} className="soft" d={outline(shape, ground, more)} />)}
      <path className="edge" d={line} />
      {!still && handlesOf(shape, unit).map(({ grip, at }) => {
        const [x, y] = project(ground, ...inLayer(shape, at));
        if (grip === 'move') return <circle key={grip} cx={x} cy={y} r={5 * px} data-mask={grip} />;
        if (grip === 'turn') { const [fx, fy] = project(ground, ...inLayer(shape, shape.kind === 'line' ? [0, 0] : [0, at[1] + 24 * unit])); return <g key={grip}><line x1={fx} y1={fy} x2={x} y2={y} /><circle cx={x} cy={y} r={4.5 * px} data-mask={grip} style={{ cursor: 'grab' }} /></g>; }
        if (grip === 'soft') return <path key={grip} d={`M${x} ${y - 5 * px}l${5 * px} ${5 * px}l${-5 * px} ${5 * px}l${-5 * px} ${-5 * px}z`} data-mask={grip} style={{ cursor: 'ew-resize' }}><title>How soft the edge is</title></path>;
        return <rect key={grip} x={x - 3.5 * px} y={y - 3.5 * px} width={7 * px} height={7 * px} data-mask={grip} transform={`rotate(${turned} ${x} ${y})`} />;
      })}
    </g>
  );
}

/** Pulls the open shape by one of its handles. */
export function pullMask(event: Press<HTMLDivElement>, grip: string, start: Point, spot: (e: PointerEvent) => Point, setDoing: (doing: { guides: Guide[]; text: string; at: Point } | null) => void) {
  const film = studio.get().film!;
  player.pause();
  const own = shapeNow(film, screen.seen(), player.shown);
  const from = own && onto(own.ground, start);
  if (!own || !from) return;
  const { layer, effect, shape, ground, t } = own;
  let edits: Edit[] = [];
  drag(event, {
    move: (_dx, _dy, e) => {
      const p = spot(e);
      const to = onto(ground, p);
      if (!to) return;
      const { values, text } = pulled(shape, grip, from, to, e);
      edits = Object.entries(values).map(([name, value]) => setEdit(`${layer.id}.${effect}.${name}`, rawIn(layer, `${effect}.${name}`), value, t));
      draft(edits);
      setDoing({ guides: [], at: p, text });
    },
    end: () => { setDoing(null); if (edits.length) void edit(edits, `Shape of ${layer.id}.${effect}`); },
    cancel: () => { setDoing(null); draft(null); },
  });
}

const SHAPES: Array<[kind: string, icon: IconName, label: string]> = [['none', 'close', 'Everywhere'], ['ellipse', 'ellipse', 'In an ellipse'], ['rect', 'rect', 'In a rectangle'], ['line', 'line', 'On one side of a line'], ['path', 'path', 'In an outline of your own']];
const GEOMETRY: Record<string, string[]> = { none: [], ellipse: ['maskX', 'maskY', 'maskWidth', 'maskHeight', 'maskRotation'], rect: ['maskX', 'maskY', 'maskWidth', 'maskHeight', 'maskRotation'], line: ['maskX', 'maskY', 'maskRotation'], path: ['maskX', 'maskY', 'maskScale', 'maskRotation'] };
/** Which of them are unfolded. */
const unfolded = new Set<string>();

/** Where in the picture an effect works, and how much of it counts. */
export function PartOf({ effect, layer, layers, film, T }: { effect: Effect; layer: Layer; layers: Layer[]; film: Film; T: number }) {
  const address = `${layer.id}.${effectName(effect)}`;
  const items = Object.fromEntries(partItems(layer, effect).map((i) => [i.name, i]));
  const around = { film, layers, T };
  const now = (name: string) => presentOf(film, layer, items[name]!, T);
  const [mask, pick] = [String(now('mask')), String(now('pick'))];
  const picks = !/^#[0-9a-f]{6}00$/i.test(pick);
  const used = mask !== 'none' || picks;
  const [open, setOpen] = useState(unfolded.has(address));
  const reveal = view.use((s) => s.reveal === address);
  const taking = view.use((s) => (s.taking?.effect === address ? s.taking.what : null));
  const shaped = open && mask !== 'none';
  // The shape can be pulled as long as its values are in view, and nothing stays grey behind them.
  useEffect(() => {
    if (!shaped) return;
    view.set({ part: address });
    return () => { if (view.get().part === address) view.set({ part: null }); };
  }, [shaped, address]);
  useEffect(() => () => { if (view.get().reveal === address) view.set({ reveal: null }); if (view.get().taking?.effect === address) view.set({ taking: null }); }, [address, open]);
  const pipette = <><Button icon="pipette" label="Take the colour from the picture" className="human" on={taking === 'pick'} onClick={() => startTaking({ effect: address, what: 'pick' })} />{picks && <Button icon="close" label="Work on all colours" onClick={() => void edit([{ set: layer.id, ...Object.fromEntries(Object.keys(items).filter((n) => n.startsWith('pick') && items[n]!.raw !== undefined).map((n) => [`${effectName(effect)}.${n}`, null])) }], `All colours for ${address}`)} />}</>;
  const row = (name: string) => <Row key={name} item={items[name]!} {...around} />;
  return (
    <div className="part-of">
      <div className="effect-head">
        <button type="button" aria-expanded={open} onClick={() => { if (open) unfolded.delete(address); else unfolded.add(address); setOpen(!open); }}><Icon name="right" />Only a part of it{used && <i className="dot" />}</button>
        <span className="grow" />
        {open && used && <Button icon="eye" label="Show what it changes" className="human" on={reveal} onClick={() => view.set({ reveal: reveal ? null : address })} />}
      </div>
      {open && <>
        <div className="property"><label title="It works only inside this shape">shape</label><span className="choices">{SHAPES.map(([kind, icon, label]) => <Button key={kind} icon={icon} label={label} on={mask === kind} onClick={() => { if (kind === 'path' && !now('maskPath')) { startTaking({ effect: address, what: 'outline' }); return; } handle(items.mask!, around).onSet(kind === 'none' ? null : kind); }} />)}</span></div>
        {mask === 'path' && <div className="property"><label /><Button icon="draw" look="line" on={taking === 'outline'} onClick={() => startTaking({ effect: address, what: 'outline' })}>Draw it anew</Button></div>}
        {mask !== 'none' && [...GEOMETRY[mask]!, 'maskSoftness', 'maskInvert'].map(row)}
        {picks ? <Row item={items.pick!} {...around} beside={pipette} /> : <div className="property"><label title={items.pick!.spec.about}>colour</label><span className="quiet grow">all of them</span>{pipette}</div>}
        {picks && ['pickHue', 'pickSat', 'pickLight', 'pickSoftness', 'pickBlur', 'pickInvert'].map(row)}
        {row('mix')}
      </>}
    </div>
  );
}
