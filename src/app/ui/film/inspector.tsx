import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Edit } from '../../../film/edit.ts';
import type { Ease } from '../../../film/ease.ts';
import { EFFECTS, effectNote, effectsFor, isAnimated, isHeard, isTrack, isWebsite, skipOf, specsOf, type Effect, type Film, type Key, type Layer, type Unit } from '../../../film/format.ts';
import { isBent } from '../../../film/pace.ts';
import { tellRemarks } from '../../../film/tell.ts';
import { Button, Icon, Item, kindIcon, Menu, type IconName } from './bits.tsx';
import { EaseField } from './curves.tsx';
import { alone, clipsOf, deeds, jointNow, paceEdits, plays, rippling, type On } from './deeds.ts';
import { Choice, Flag, FontField, NumberField, PaintField, scrub, TextField } from './fields.tsx';
import { FilmPanel } from './film-panel.tsx';
import { JointPane } from './joints.tsx';
import { Colour } from './colour.tsx';
import { Grading } from './grading.tsx';
import { handle } from './handling.ts';
import { Moves } from './library.tsx';
import { PartOf } from './masks.tsx';
import { player, useRest } from './player.ts';
import { screen } from './screen.ts';
import { Compressor, Equalizer, Treatments } from './sounding.tsx';
import { startTaking } from './taking.ts';
import { attempt, draft, edit, findLayer, select, studio, useFilm, view } from './store.ts';
import { changeKeys, copyItems, effectItems, effectName, groupsOf, keysOf, rawIn, wordsFor, type Property } from './values.ts';

const TABS = [['layer', 'Layer'], ['moves', 'Moves'], ['looks', 'Colour'], ['film', 'Film']] as const;

export function Inspector() {
  const tab = view.use((s) => s.tab);
  return (
    <section className="inspector" aria-label="Inspector">
      <div className="head tabs" role="tablist">
        {TABS.map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => view.set({ tab: id })}>{name}</button>)}
        <span className="grow" />
        <Button icon="rightside" label="Hide this side" onClick={() => view.set({ hidden: { ...view.get().hidden, inspector: true } })} />
      </div>
      <div className="pane" role="tabpanel">{tab === 'layer' ? <LayerPane /> : tab === 'moves' ? <Moves /> : tab === 'looks' ? <Colour /> : <FilmPanel />}</div>
    </section>
  );
}

const closed = new Set<string>(['parts', 'copies']);
const wide = new Set<string>();
/** A part of the panel that folds away and stays that way. */
export function Fold({ id, title, extra, children, start = true }: { id: string; title: ReactNode; extra?: ReactNode; children: ReactNode; start?: boolean }) {
  const [open, setOpen] = useState(!closed.has(id) && start);
  return (
    <section className="fold-out">
      <div className="fold-head"><button type="button" aria-expanded={open} onClick={() => { if (open) closed.add(id); else closed.delete(id); setOpen(!open); }}><Icon name="right" />{title}</button><span className="grow" />{extra}</div>
      {open && children}
    </section>
  );
}

/** What is always shown. The rest appears once it is used, or with "More". */
const MAIN = new Set(['do', 'on', 'to', 'key', 'select', 'look', 'html', 'text', 'font', 'weight', 'size', 'tracking', 'leading', 'align', 'shape', 'width', 'height', 'radius', 'src', 'path', 'zoom', 'fov', 'shake', 'make', 'gain', 'pan', 'role', 'fadeIn', 'fadeOut', 'x', 'y', 'z', 'scale', 'rotation', 'opacity', 'fill', 'stroke', 'strokeWidth', 'blur', 'blend', 'trimStart', 'trimEnd', 'motionBlur', 'exposure', 'temperature', 'tint', 'contrast', 'saturation', 'black', 'white', 'count', 'arrange', 'component', 'code', 'html', 'cels', 'boil']);

function LayerPane() {
  const film = useFilm();
  const selected = view.use((s) => s.selected);
  const T = useRest();
  const joint = view.use((s) => s.joint);
  const layers = useMemo(() => selected.flatMap((id) => findLayer(film, id) ?? []), [film, selected]);
  const layer = layers.at(-1);
  if (joint && jointNow(film, joint)) return <JointPane own={joint} film={film} />;
  if (!layer) return <p className="empty">Select a layer in the preview or in the timeline to see and change its values.</p>;
  const heard = isHeard(layer);
  // What is only heard has no place and no look.
  const groups = groupsOf(layer).filter((g) => !heard || g.id === 'sound' || g.id === 'time');
  const time = groups.find((g) => g.id === 'time');
  const clip = clipsOf(film).get(layer.id);
  return (
    <div className="layer-pane" key={layer.id}>
      <Name layer={layer} count={layers.length} />
      <Faults layer={layer} />
      <KeyPane film={film} />
      {groups.filter((g) => g.id !== 'time').map((g) => <Group key={g.id} id={g.id} title={g.title} items={g.items} film={film} layers={layers} T={T} />)}
      {!isTrack(layer) && <Fold id="time" title="Time">{clip ? <ClipTiming own={clip} /> : <Timing layer={layer} film={film} />}{time?.items.filter((i) => timely(i, layer, !!clip)).map((i) => <Row key={i.address} item={i} film={film} layers={layers} T={T} {...(i.name === 'speed' && !isAnimated(i.raw) ? { how: (by) => paceEdits(layers.map((l) => l.id), { by }) } : {})} />)}</Fold>}
      {!heard && (layer.type === 'text' || layer.type === 'group' || layer.units) && <Parts layer={layer} />}
      {heard && <Treatments {...{ layer, layers, film }} />}
      {layer.type !== 'camera' && layer.type !== 'act' && <Effects layer={layer} layers={layers} film={film} T={T} />}
      {!heard && 'copies' in specsOf(layer.type) && <Copies layer={layer} layers={layers} film={film} T={T} />}
      <Fold id="note" title="Note"><TextField label="Note" lines value={typeof layer.note === 'string' ? layer.note : ''} onTry={() => {}} onSet={(note) => void edit([{ set: layer.id, note: note || null }], `Note on ${layer.id}`)} /></Fold>
    </div>
  );
}

/** Why a layer cannot be shown, and what did not work in a page. */
function Faults({ layer }: { layer: Layer }) {
  const [, again] = useState(0);
  useEffect(() => screen.onDraw(() => { if (!player.playing) again((n) => n + 1); }), []);
  const broken = [...screen.problems].flatMap(([key, why]) => (key === layer.id || key.startsWith(`${layer.id}.`) ? [why] : []));
  const remarks = layer.type === 'act' ? [...screen.remarks.values()].flat().filter((r) => r.where === layer.id).map((r) => r.text) : tellRemarks(screen.remarks.get(layer.id) ?? [], isWebsite(layer));
  const all = [...broken, ...remarks];
  if (!all.length) return null;
  return <div className="problem">{all.slice(0, 4).map((line) => <p key={line}>{line.slice(0, 400)}</p>)}{all.length > 4 && <p>and {all.length - 4} more</p>}</div>;
}

/** What belongs to the time of a layer: how fast it plays wherever that means something, and the rest once it is used. */
function timely({ name, raw }: Property, layer: Layer, clip: boolean): boolean {
  if (name === 'speed') return plays(layer);
  if (name === 'skip') return !clip && raw !== undefined;
  return MAIN.has(name) || raw !== undefined || name === 'hold' || (name === 'between' && isBent(layer));
}

function Name({ layer, count }: { layer: Layer; count: number }) {
  const { id } = layer;
  const hidden = layer.hidden === true;
  const ids = view.use((s) => s.selected);
  return (
    <div className="head name-row">
      <Icon name={kindIcon(layer)} />
      <b>{count > 1 ? `${count} layers` : id}</b>
      <span className="grow" />
      <Button icon={hidden ? 'shut' : 'eye'} label={hidden ? 'Show' : 'Hide'} data-off={hidden || undefined} onClick={() => void edit(ids.map((l) => ({ set: l, hidden: !hidden })), `${hidden ? 'Showed' : 'Hid'} ${ids.join(', ')}`)} />
      <Button icon={layer.locked ? 'lock' : 'unlock'} label={layer.locked ? 'Let agents change it' : 'Keep agents from changing it'} data-off={layer.locked || undefined} onClick={() => void edit(ids.map((l) => ({ set: l, locked: !layer.locked })), `${layer.locked ? 'Unlocked' : 'Locked'} ${ids.join(', ')}`)} />
      <Menu icon="more" label="More" side="end"><LayerMenu layer={layer} ids={ids} /></Menu>
    </div>
  );
}

function LayerMenu({ layer, ids }: { layer: Layer; ids: string[] }) {
  return (
    <>
      <Item icon="copy" note="Ctrl D" onClick={() => deeds.copy(ids)}>Copy</Item>
      <Item icon="folder" note="Ctrl G" onClick={() => deeds.group(ids)}>Group</Item>
      {layer.type === 'group' && <Item note="Ctrl Shift G" onClick={() => deeds.ungroup(layer.id)}>Take the group apart</Item>}
      {!isTrack(layer) && <>
        <hr />
        <Item icon="from" note="[" onClick={() => deeds.trim(ids, 'from')}>Start at the playhead</Item>
        <Item icon="until" note="]" onClick={() => deeds.trim(ids, 'to')}>End at the playhead</Item>
        <Item note="Ctrl K" onClick={() => deeds.split(ids)}>Split at the playhead</Item>
      </>}
      <hr />
      <Item icon="trash" note="Delete" onClick={() => deeds.remove(ids, true)}>Take away</Item>
    </>
  );
}

// Rows

function Group({ id, title, items, film, layers, T, extra }: { id: string; title: string; items: Property[]; film: Film; layers: Layer[]; T: number; extra?: ReactNode }) {
  const [all, setAll] = useState(wide.has(id));
  const shown = items.filter((i) => all || MAIN.has(i.name) || i.raw !== undefined || (i.name === 'keepPitch' && isBent(layers.at(-1)!))).filter((i) => !(i.name === 'path' && layers.at(-1)!.shape !== 'path' && i.raw === undefined && !all));
  const more = items.length > shown.length || all;
  return (
    <Fold id={id} title={title} extra={<>{extra}{more && <Button className="quiet" aria-pressed={all} onClick={() => { if (all) wide.delete(id); else wide.add(id); setAll(!all); }}>{all ? 'Less' : 'More'}</Button>}</>}>
      {shown.map((i) => <Row key={i.address} item={i} film={film} layers={layers} T={T} />)}
    </Fold>
  );
}

/** One property: its name, a field for its value, and its keys. `how` makes the edits for a value that does more than change one number. */
export function Row({ item, film, layers, T, how, beside }: { item: Property; film: Film; layers: Layer[]; T: number; how?: (value: unknown) => Edit[]; /** Something that helps to find the value. */ beside?: ReactNode }) {
  const own = handle(item, { film, layers, T }, how);
  const { layer, now, state, t, mixed, words, rule, onTry, onSet, onRule } = own;
  const { spec, name, label } = item;
  const inPage = (layer.type === 'element' && name === 'select') || (layer.type === 'act' && (name === 'on' || name === 'to'));
  const pointing = view.use((s) => s.taking?.what === 'part' && s.taking.effect === item.address);

  let field: ReactNode;
  switch (spec.kind) {
    case 'number': field = <NumberField label={label} value={Number(now)} spec={spec} mixed={mixed} rule={rule} onRule={spec.still ? undefined : onRule} onTry={onTry} onSet={onSet} />; break;
    case 'color': case 'paint': field = <PaintField film={film} label={label} value={now} gradients={spec.kind === 'paint'} onTry={onTry} onSet={onSet} />; break;
    case 'choice': field = name === 'align' ? <Align value={String(now)} onSet={onSet} /> : <Choice label={label} value={String(now)} options={spec.options!} mixed={mixed} onSet={onSet} />; break;
    case 'flag': field = <Flag label={label} value={Boolean(now)} onSet={onSet} />; break;
    case 'media': field = <Choice label={label} value={String(now)} options={[['', 'none'], ...(film.media ?? []).filter((m) => (layer.type === 'sound' ? m.kind === 'sound' || m.sound : name === 'src' && EFFECTS.lut!.params[name] === spec ? m.kind === 'lut' : m.kind === layer.type)).map((m) => [m.id, m.name ?? m.id] as [string, string])]} onSet={onSet} />; break;
    case 'curve': field = <span className="quiet">{Array.isArray(now) ? `${now.length} points` : 'none'}</span>; break;
    case 'object': field = <span className="quiet">{Array.isArray(now) ? `${now.length}` : now ? 'set' : 'none'}</span>; break;
    default:
      if (name === 'font') field = <FontField film={film} value={String(now)} onTry={(family) => { if (family === null) draft(null); else onTry(family); }} onSet={onSet} />;
      else if (name === 'matte') field = <Choice label={label} value={String(now)} options={[['', 'none'], ...film.layers.filter((l) => l.id !== layer.id && l.type !== 'sound' && l.type !== 'camera').map((l) => l.id)]} onSet={(id) => onSet(id)} />;
      else field = <TextField label={label} name={name} lines={name === 'text' || spec.kind !== 'text'} value={String(now ?? '')} mixed={mixed} onTry={onTry} onSet={(v) => { if (pointing) view.set({ taking: null }); onSet(v); }} />;
  }
  const stacked = name === 'text' || spec.kind === 'code' || spec.kind === 'path';
  const pull = spec.kind === 'number' && !rule ? scrub(Number(now), spec, onTry, (v) => onSet(v), () => draft(null)) : undefined;
  const { before, after } = own;
  return (
    <div className="property" data-name={name} data-stacked={stacked || undefined} data-state={state}>
      <label title={spec.about || label} data-pull={pull ? true : undefined} onPointerDown={pull} onDoubleClick={own.reset}>{label}</label>
      {field}
      {beside ?? (inPage && <Button icon="point" label="Click on it in the page" className="human" on={pointing} onClick={() => startTaking({ effect: item.address, what: 'part' })} />)}
      {!spec.still && (
        <span className="keying">
          {(before || after) && <button type="button" className="jump" aria-label="Key before" disabled={!before} onClick={() => { player.pause(); player.seek(T + before!.t - t); }}><Icon name="right" /></button>}
          <button type="button" className="key-button" data-state={state} aria-label={state === 'here' ? `Take away the key of ${label}` : `Key for ${label}`} title={{ still: 'Never moves. Click to set a key here', moves: 'Moves. Click to set a key here', here: 'Key here. Click to take it away', rule: 'Follows a rule' }[state]} onClick={() => void edit(own.keys(state === 'here' ? null : now), state === 'here' ? `No key for ${words}` : `Key for ${words}`)}><Icon name="key" solid={state === 'here'} /></button>
          {(before || after) && <button type="button" className="jump next" aria-label="Key after" disabled={!after} onClick={() => { player.pause(); player.seek(T + after!.t - t); }}><Icon name="right" /></button>}
        </span>
      )}
    </div>
  );
}

const ALIGN: Array<[string, IconName]> = [['left', 'alignleft'], ['center', 'aligncenter'], ['right', 'alignright']];
const Align = ({ value, onSet }: { value: string; onSet: (value: string) => void }) => <span className="choices">{ALIGN.map(([name, icon]) => <Button key={name} icon={icon} label={name} on={value === name} onClick={() => onSet(name)} />)}</span>;

const MS = { kind: 'number', rest: 0, about: '', unit: 'ms', min: 0, step: 10 } as const;
function Timing({ layer, film }: { layer: Layer; film: Film }) {
  const { id } = layer;
  const lands = typeof layer.lands === 'number' && layer.lands >= 0;
  const at = layer.at ?? 0;
  const shift = (T: number): Edit[] => [{ shift: id, by: T - at }];
  const long = (length: number): Edit[] => [{ set: id, length }];
  const place = screen.scene?.places.get(id);
  const whole = place ? screen.scene!.lengthOf(place) : film.length - at;
  return (
    <>
      {!lands && <div className="property"><label data-pull onPointerDown={scrub(at, { ...MS, min: undefined }, (T) => draft(shift(T)), (T) => void edit(shift(T), `${id} starts at ${T} ms`), () => draft(null))} title="When it starts, within the film or its group">start</label><NumberField label="Start" value={at} spec={{ ...MS, min: undefined }} onTry={() => {}} onSet={(T, nudged) => void edit(shift(T), `${id} starts at ${T} ms`, nudged ? `start ${id}` : undefined)} /></div>}
      <div className="property"><label data-pull onPointerDown={scrub(whole, MS, (n) => draft(long(n)), (n) => void edit(long(n), `${id} lasts ${n} ms`), () => draft(null))} title="How long it is there">length</label><NumberField label="Length" value={whole} spec={MS} onTry={() => {}} onSet={(n, nudged) => void edit(long(n), `${id} lasts ${n} ms`, nudged ? `length ${id}` : undefined)} />{layer.length !== undefined && <Button className="quiet" title="Let it stay until the end" onClick={() => void edit([{ set: id, length: null }], `${id} stays until the end`)}>to the end</Button>}</div>
    </>
  );
}

/** A clip follows the rules of its track: it takes its sound along, and nothing goes on past the end of its file. */
function ClipTiming({ own: { clip, start, end } }: { own: On }) {
  const { id } = clip;
  const at = clip.at ?? 0;
  const plays = (clip.type === 'video' || clip.type === 'sound') && !clip.make;
  const ripple = rippling() ? { ripple: true } : {};
  const shift = (T: number): Edit[] => [{ shift: id, by: T - at, how: 'overwrite', ...alone() }];
  const long = (n: number): Edit[] => [{ trim: id, to: start + n, ...ripple, ...alone() }];
  const slip = (from: number): Edit[] => [{ slip: id, by: from - skipOf(clip), ...alone() }];
  const field = (label: string, about: string, value: number, make: (n: number) => Edit[], words: (n: number) => string) => <div className="property"><label data-pull title={about} onPointerDown={scrub(value, { ...MS, step: player.frame }, (n) => draft(make(n)), (n) => void edit(make(n), words(n)), () => draft(null))}>{label}</label><NumberField label={label[0]!.toUpperCase() + label.slice(1)} value={value} spec={{ ...MS, step: player.frame }} onTry={() => {}} onSet={(n, nudged) => void edit(make(n), words(n), nudged ? `${label} ${id}` : undefined)} /></div>;
  return (
    <>
      {field('start', 'When it starts. What it lands on makes room', at, shift, (T) => `${id} starts at ${T} ms`)}
      {field('length', 'How long it is there', end - start, long, (n) => `${id} lasts ${n} ms`)}
      {plays && field('from', 'Where in its file it begins', skipOf(clip), slip, (n) => `${id} shows its file from ${n} ms on`)}
    </>
  );
}

/** The ease and time of the keys that are selected in the timeline. */
function KeyPane({ film }: { film: Film }) {
  const keys = view.use((s) => s.keys);
  const own = useMemo(() => keys.flatMap((name) => { const at = name.lastIndexOf('@'); const address = name.slice(0, at); const dot = address.indexOf('.'); const layer = findLayer(film, address.slice(0, dot)); const key = layer && keysOf(rawIn(layer, address.slice(dot + 1))).find((k) => Math.abs(k.t - Number(name.slice(at + 1))) < 0.01); return key ? [{ address, key }] : []; }), [film, keys]);
  if (!own.length) return null;
  const last = own.at(-1)!;
  const change = (f: (key: Key) => Key): Edit[] => changeKeys(film, keys, f).edits;
  const words = own.length === 1 ? `key of ${last.address}` : `${own.length} keys`;
  return (
    <Fold id="keys" title={own.length === 1 ? `Key of ${wordsFor(last.address.slice(last.address.indexOf('.') + 1))}` : `${own.length} keys`} extra={<Button icon="trash" label="Take the keys away" hint="Delete" onClick={() => { const { edits } = changeKeys(film, keys, () => null); view.set({ keys: [] }); void edit(edits, `Took away the ${words}`); }} />}>
      {own.length === 1 && <div className="property"><label>time</label><NumberField label="Time of the key" value={last.key.t} spec={{ ...MS, min: undefined }} onTry={() => {}} onSet={(t) => { const moved = changeKeys(film, keys, (k) => ({ ...k, t })); view.set({ keys: moved.keys }); void edit(moved.edits, `Moved the ${words}`); }} /></div>}
      <EaseField ease={last.key.ease as Ease | undefined} onTry={(ease) => draft(change((k) => ({ ...k, ease })))} onSet={(ease) => void edit(change((k) => ({ ...k, ease })), `Ease of the ${words}`)} onCancel={() => draft(null)} />
    </Fold>
  );
}

// Parts, effects, copies

const BY: Array<[string, string]> = [['glyph', 'letters'], ['word', 'words'], ['line', 'lines'], ['child', 'layers inside'], ['copy', 'copies']];
const ORDERS = ['forward', 'backward', 'center', 'edges', 'random'];
function Parts({ layer }: { layer: Layer }) {
  const units = layer.units ?? [];
  const save = (next: Unit[], what: string) => void edit([{ set: layer.id, units: next.length ? next : null }], what);
  const change = (i: number, by: Partial<Unit>): Unit[] => units.map((u, n) => (n === i ? { ...u, ...by } : u));
  const by = layer.type === 'text' ? BY.slice(0, 3) : BY.slice(3, 4);
  return (
    <Fold id="parts" title="Parts" start={units.length > 0} extra={<Button icon="plus" label="Let the parts come one after another" onClick={() => save([...units, { by: layer.type === 'text' ? 'word' : 'child', from: { y: 40, opacity: 0 }, step: 60, length: 600, ease: 'settle' } as Unit], `Parts of ${layer.id} arrive`)} />}>
      {!units.length && <p className="quiet hint">Letters, words, lines or layers can come and go one after another.</p>}
      {units.map((unit, i) => (
        <div key={i} className="unit">
          <div className="property"><label>{unit.from ? 'arrive' : unit.to ? 'leave' : 'change'}</label><Choice label="What moves" value={unit.by} options={by} onSet={(v) => save(change(i, { by: v as Unit['by'] }), `Parts of ${layer.id}`)} /><Button icon="trash" label="Take this away" onClick={() => save(units.filter((_, n) => n !== i), `Parts of ${layer.id}`)} /></div>
          <div className="property"><label>order</label><Choice label="Order" value={unit.order ?? 'forward'} options={ORDERS} onSet={(v) => save(change(i, { order: v as Unit['order'] }), `Order of the parts of ${layer.id}`)} /></div>
          <div className="property"><label title="From one part to the next">step</label><NumberField label="Step" value={unit.step ?? 60} spec={{ ...MS, step: 5 }} onTry={() => {}} onSet={(v) => save(change(i, { step: v, within: undefined }), `Parts of ${layer.id}`)} /></div>
          <div className="property"><label title="How long each part takes">length</label><NumberField label="Length" value={unit.length ?? 600} spec={MS} onTry={() => {}} onSet={(v) => save(change(i, { length: v }), `Parts of ${layer.id}`)} /></div>
          {(['from', 'to', 'add'] as const).flatMap((side) => Object.entries((unit[side] as Record<string, unknown> | undefined) ?? {}).map(([name, value]) => typeof value === 'number' && (
            <div key={side + name} className="property"><label>{side === 'from' ? 'from' : side === 'to' ? 'to' : 'add'} {wordsFor(name)}</label><NumberField label={`${side} ${name}`} value={value} spec={specsOf(layer.type)[name] ?? { kind: 'number', rest: 0, about: '', step: 0.01 }} onTry={() => {}} onSet={(v) => save(change(i, { [side]: { ...(unit[side] as object), [name]: v } }), `Parts of ${layer.id}`)} /></div>
          )))}
          <EaseField ease={unit.ease as Ease | undefined} onTry={() => {}} onSet={(ease) => save(change(i, { ease } as Partial<Unit>), `Ease of the parts of ${layer.id}`)} onCancel={() => {}} />
        </div>
      ))}
    </Fold>
  );
}

function Effects({ layer, layers, film, T }: { layer: Layer; layers: Layer[]; film: Film; T: number }) {
  const effects = layer.effects ?? [];
  const order = (from: number, to: number) => { const next = [...effects]; next.splice(to, 0, ...next.splice(from, 1)); void edit([{ set: layer.id, effects: next }], `Order of the effects of ${layer.id}`); };
  return (
    <Fold id="effects" title="Effects" extra={<Menu icon="plus" label="Add an effect" side="end">{Object.entries(effectsFor(layer)).map(([name, { about }]) => <Item key={name} title={about} onClick={() => void edit([{ set: layer.id, [name in specsOf(layer.type) ? `${name}.off` : name]: name in specsOf(layer.type) ? false : {} }], `${name} on ${layer.id}`)}>{name}</Item>)}</Menu>}>
      {!effects.length && <p className="quiet hint">None yet.</p>}
      {effects.map((effect, i) => <OneEffect key={effectName(effect) + i} effect={effect} last={i === effects.length - 1} onUp={i ? () => order(i, i - 1) : null} onDown={i < effects.length - 1 ? () => order(i, i + 1) : null} {...{ layer, layers, film, T }} />)}
    </Fold>
  );
}
function OneEffect({ effect, layer, layers, film, T, onUp, onDown }: { effect: Effect; last: boolean; layer: Layer; layers: Layer[]; film: Film; T: number; onUp: (() => void) | null; onDown: (() => void) | null }) {
  const name = effectName(effect);
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  const items = effectItems(layer, effect);
  const graded = effect.type === 'grade';
  const heard = isHeard(layer);
  const few = items.length <= 8 || graded;
  const shown = items.filter((i) => few || all || MAIN.has(i.name) || i.raw !== undefined || (effect.type === 'cycle' && ['colors', 'speed', 'shift', 'by', 'mark'].includes(i.name)));
  const off = effect.off === true;
  return (
    <div className="effect" data-off={off || undefined}>
      <div className="effect-head">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} title={effectNote(effect.type)}><Icon name="right" />{name}</button><span className="grow" />
        {!few && open && effect.type !== 'eq' && <Button className="quiet" onClick={() => setAll(!all)}>{all ? 'Less' : 'More'}</Button>}
        {onUp && <Button icon="send" label="Earlier" onClick={onUp} />}
        {!onUp && onDown && <Button icon="down" label="Later" onClick={onDown} />}
        <Button icon={off ? 'shut' : 'eye'} label={off ? 'Switch on' : 'Switch off'} onClick={() => void edit([{ set: layer.id, [`${name}.off`]: off ? null : true }], `${name} ${off ? 'on' : 'off'}`)} />
        <Button icon="trash" label="Take it away" onClick={() => void edit([{ set: layer.id, effects: (layer.effects ?? []).filter((e) => e !== effect) }], `No ${name} on ${layer.id}`)} />
      </div>
      {open && effect.type === 'eq' && <Equalizer {...{ effect, layer, layers, film, T }} />}
      {open && effect.type === 'compressor' && <Compressor {...{ effect, layer, layers, film, T }} />}
      {open && (graded ? <Grading {...{ effect, layer, layers, film, T }} /> : (effect.type === 'eq' ? items.filter((i) => i.name === 'mix') : shown).map((i) => <Row key={i.address} item={i} film={film} layers={layers} T={T} />))}
      {open && !heard && <PartOf {...{ effect, layer, layers, film, T }} />}
    </div>
  );
}

function Copies({ layer, layers, film, T }: { layer: Layer; layers: Layer[]; film: Film; T: number }) {
  const has = !!layer.copies;
  const items = copyItems(layer);
  return (
    <Fold id="copies" title="Copies" start={has} extra={has ? <Button icon="trash" label="Only one" onClick={() => void edit([{ set: layer.id, copies: null }], `One ${layer.id}`)} /> : <Button icon="plus" label="Repeat it" onClick={() => void edit([{ set: layer.id, copies: { count: 5, x: 120 } }], `Five copies of ${layer.id}`)} />}>
      {!has && <p className="quiet hint">Repeats the layer in a line, a ring or a grid.</p>}
      {has && items.filter((i) => MAIN.has(i.name) || i.raw !== undefined || ['x', 'y', 'delay', 'fade', 'scale', 'rotation'].includes(i.name)).filter((i) => (layer.copies as { arrange?: string }).arrange === 'ring' ? !['columns'].includes(i.name) : i.name !== 'radius' && i.name !== 'sweep').map((i) => <Row key={i.address} item={i} film={film} layers={layers} T={T} />)}
    </Fold>
  );
}
