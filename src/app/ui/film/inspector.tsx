import { useMemo, useState, type ReactNode } from 'react';
import { formatColor, type Rgba } from '../../../film/color.ts';
import type { Edit } from '../../../film/edit.ts';
import type { Ease } from '../../../film/ease.ts';
import { EFFECTS, isAnimated, isTrack, skipOf, specsOf, type Effect, type Film, type Key, type Layer, type Unit } from '../../../film/format.ts';
import { formatPath, type Path } from '../../../film/path.ts';
import { lookUp } from '../../../film/track.ts';
import { Button, Icon, Item, kindIcon, Menu, type IconName } from './bits.tsx';
import { EaseField } from './curves.tsx';
import { alone, clipsOf, deeds, rippling, type On } from './deeds.ts';
import { Choice, Flag, FontField, NumberField, PaintField, scrub, TextField } from './fields.tsx';
import { FilmPanel } from './film-panel.tsx';
import { Looks, Moves } from './library.tsx';
import { player, useRest } from './player.ts';
import { screen } from './screen.ts';
import { attempt, draft, edit, findLayer, select, studio, useFilm, view } from './store.ts';
import { changeKeys, copyItems, effectItems, effectName, groupsOf, keyEdits, keysOf, neighbours, rawIn, setEdit, stateOf, wordsFor, type Property } from './values.ts';

const TABS = [['layer', 'Layer'], ['moves', 'Moves'], ['looks', 'Looks'], ['film', 'Film']] as const;

export function Inspector() {
  const tab = view.use((s) => s.tab);
  return (
    <section className="inspector" aria-label="Inspector">
      <div className="head tabs" role="tablist">
        {TABS.map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => view.set({ tab: id })}>{name}</button>)}
        <span className="grow" />
        <Button icon="rightside" label="Hide this side" onClick={() => view.set({ hidden: { ...view.get().hidden, inspector: true } })} />
      </div>
      <div className="pane" role="tabpanel">{tab === 'layer' ? <LayerPane /> : tab === 'moves' ? <Moves /> : tab === 'looks' ? <Looks /> : <FilmPanel />}</div>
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
const MAIN = new Set(['text', 'font', 'weight', 'size', 'tracking', 'leading', 'align', 'shape', 'width', 'height', 'radius', 'src', 'path', 'zoom', 'fov', 'shake', 'make', 'gain', 'pan', 'role', 'fadeIn', 'fadeOut', 'x', 'y', 'z', 'scale', 'rotation', 'opacity', 'fill', 'stroke', 'strokeWidth', 'blur', 'blend', 'trimStart', 'trimEnd', 'motionBlur', 'exposure', 'temperature', 'tint', 'contrast', 'saturation', 'black', 'white', 'count', 'arrange', 'component', 'code', 'html', 'cels', 'boil']);

function LayerPane() {
  const film = useFilm();
  const selected = view.use((s) => s.selected);
  const T = useRest();
  const layers = useMemo(() => selected.flatMap((id) => findLayer(film, id) ?? []), [film, selected]);
  const layer = layers.at(-1);
  if (!layer) return <p className="empty">Select a layer in the preview or in the timeline to see and change its values.</p>;
  const groups = groupsOf(layer);
  const time = groups.find((g) => g.id === 'time');
  const clip = clipsOf(film).get(layer.id);
  return (
    <div className="layer-pane" key={layer.id}>
      <Name layer={layer} count={layers.length} />
      <KeyPane film={film} />
      {groups.filter((g) => g.id !== 'time').map((g) => <Group key={g.id} id={g.id} title={g.title} items={g.items} film={film} layers={layers} T={T} />)}
      {!isTrack(layer) && <Fold id="time" title="Time">{clip ? <ClipTiming own={clip} /> : <Timing layer={layer} film={film} />}{time?.items.filter((i) => (MAIN.has(i.name) || i.raw !== undefined || i.name === 'hold') && !(clip && i.name === 'skip')).map((i) => <Row key={i.address} item={i} film={film} layers={layers} T={T} />)}</Fold>}
      {(layer.type === 'text' || layer.type === 'group' || layer.units) && <Parts layer={layer} />}
      {layer.type !== 'sound' && layer.type !== 'camera' && <Effects layer={layer} layers={layers} film={film} T={T} />}
      {'copies' in specsOf(layer.type) && <Copies layer={layer} layers={layers} film={film} T={T} />}
      <Fold id="note" title="Note"><TextField label="Note" lines value={typeof layer.note === 'string' ? layer.note : ''} onTry={() => {}} onSet={(note) => void edit([{ set: layer.id, note: note || null }], `Note on ${layer.id}`)} /></Fold>
    </div>
  );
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
  const shown = items.filter((i) => all || MAIN.has(i.name) || i.raw !== undefined).filter((i) => !(i.name === 'path' && layers.at(-1)!.shape !== 'path' && i.raw === undefined && !all));
  const more = items.length > shown.length || all;
  return (
    <Fold id={id} title={title} extra={<>{extra}{more && <Button className="quiet" aria-pressed={all} onClick={() => { if (all) wide.delete(id); else wide.add(id); setAll(!all); }}>{all ? 'Less' : 'More'}</Button>}</>}>
      {shown.map((i) => <Row key={i.address} item={i} film={film} layers={layers} T={T} />)}
    </Fold>
  );
}

/** What a property is right now, written as the film writes it. */
function presentOf(film: Film, layer: Layer, item: Property, T: number): unknown {
  const { raw, spec, name } = item;
  if (!isAnimated(raw)) return raw === undefined ? spec.rest : spec.kind === 'number' ? lookUp(film.values, raw) : raw;
  const { scene } = screen;
  const place = scene?.places.get(layer.id);
  const address = item.address.slice(layer.id.length + 1);
  let value: unknown;
  try { value = place ? scene!.valueAt(place, address, T) : undefined; } catch { value = undefined; }
  if (value === undefined || value === null) return keysOf(raw)[0]?.v ?? spec.rest;
  if (spec.kind === 'color') return formatColor(value as Rgba);
  if (spec.kind === 'paint') return Array.isArray(value) ? formatColor(value as Rgba) : { ...(value as object), stops: (value as { stops: Array<[number, Rgba]> }).stops.map(([at, c]) => [at, formatColor(c)]) };
  if (spec.kind === 'path') return formatPath(value as Path);
  return name === 'text' && !keysOf(raw).length ? raw.value ?? value : value;
}

export function Row({ item, film, layers, T }: { item: Property; film: Film; layers: Layer[]; T: number }) {
  const layer = layers.at(-1)!;
  const { spec, name, label } = item;
  const inner = item.address.slice(layer.id.length + 1);
  const place = screen.scene?.places.get(layer.id);
  const t = place ? screen.scene!.localAt(place, T) : T;
  const now = presentOf(film, layer, item, T);
  const state = stateOf(item.raw, t);
  // The same property of everything that is selected changes together.
  const targets = layers.filter((l) => l === layer || (inner.includes('.') ? rawIn(l, inner) !== undefined : name in specsOf(l.type)));
  const mixed = targets.some((l) => l !== layer && JSON.stringify(rawIn(l, inner)) !== JSON.stringify(item.raw));
  const localOf = (l: Layer) => { const p = screen.scene?.places.get(l.id); return p ? screen.scene!.localAt(p, T) : T; };
  const make = (value: unknown): Edit[] => targets.map((l) => setEdit(`${l.id}.${inner}`, rawIn(l, inner), value, localOf(l)));
  const words = `${label} of ${targets.map((l) => l.id).join(', ')}`;
  const onTry = (value: unknown) => draft(make(value));
  const onSet = (value: unknown, nudged?: boolean) => void edit(make(value), words, nudged ? `nudge ${inner} ${targets.map((l) => l.id).join()}` : undefined);
  const rule = isAnimated(item.raw) ? item.raw.expr ?? null : null;
  const onRule = (text: string | null) => void edit(targets.map((l) => ({ set: l.id, [inner]: text ? { expr: text } : now })), text ? `Rule for ${words}` : `No rule for ${words}`);

  let field: ReactNode;
  switch (spec.kind) {
    case 'number': field = <NumberField label={label} value={Number(now)} spec={spec} mixed={mixed} rule={rule} onRule={spec.still ? undefined : onRule} onTry={onTry} onSet={onSet} />; break;
    case 'color': case 'paint': field = <PaintField film={film} label={label} value={now} gradients={spec.kind === 'paint'} onTry={onTry} onSet={onSet} />; break;
    case 'choice': field = name === 'align' ? <Align value={String(now)} onSet={onSet} /> : <Choice label={label} value={String(now)} options={spec.options!} mixed={mixed} onSet={onSet} />; break;
    case 'flag': field = <Flag label={label} value={Boolean(now)} onSet={onSet} />; break;
    case 'media': field = <Choice label={label} value={String(now)} options={[['', 'none'], ...(film.media ?? []).filter((m) => (layer.type === 'sound' ? m.kind === 'sound' || m.sound : name === 'src' && EFFECTS.lut!.params[name] === spec ? m.kind === 'lut' : m.kind === layer.type)).map((m) => [m.id, m.name ?? m.id] as [string, string])]} onSet={onSet} />; break;
    case 'object': field = <span className="quiet">{Array.isArray(now) ? `${now.length}` : now ? 'set' : 'none'}</span>; break;
    default:
      if (name === 'font') field = <FontField film={film} value={String(now)} onTry={(family) => { if (family === null) draft(null); else onTry(family); }} onSet={onSet} />;
      else if (name === 'matte') field = <Choice label={label} value={String(now)} options={[['', 'none'], ...film.layers.filter((l) => l.id !== layer.id && l.type !== 'sound' && l.type !== 'camera').map((l) => l.id)]} onSet={(id) => onSet(id)} />;
      else field = <TextField label={label} name={name} lines={name === 'text' || spec.kind !== 'text'} value={String(now ?? '')} mixed={mixed} onTry={onTry} onSet={onSet} />;
  }
  const stacked = name === 'text' || spec.kind === 'code' || spec.kind === 'path';
  const pull = spec.kind === 'number' && !rule ? scrub(Number(now), spec, onTry, (v) => onSet(v), () => draft(null)) : undefined;
  const { before, after } = neighbours(item.raw, t);
  return (
    <div className="property" data-stacked={stacked || undefined} data-state={state}>
      <label title={spec.about || label} data-pull={pull ? true : undefined} onPointerDown={pull} onDoubleClick={() => { if (item.raw !== undefined) void edit(targets.map((l) => ({ set: l.id, [inner]: null })), `Reset ${words}`); }}>{label}</label>
      {field}
      {!spec.still && (
        <span className="keying">
          {(before || after) && <button type="button" className="jump" aria-label="Key before" disabled={!before} onClick={() => { player.pause(); player.seek(T + before!.t - t); }}><Icon name="right" /></button>}
          <button type="button" className="key-button" data-state={state} aria-label={state === 'here' ? `Take away the key of ${label}` : `Key for ${label}`} title={{ still: 'Never moves. Click to set a key here', moves: 'Moves. Click to set a key here', here: 'Key here. Click to take it away', rule: 'Follows a rule' }[state]} onClick={() => void edit(targets.flatMap((l) => keyEdits(`${l.id}.${inner}`, rawIn(l, inner), state === 'here' ? null : now, localOf(l))), state === 'here' ? `No key for ${words}` : `Key for ${words}`)}><Icon name="key" solid={state === 'here'} /></button>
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
    <Fold id="effects" title="Effects" extra={<Menu icon="plus" label="Add an effect" side="end">{Object.entries(EFFECTS).map(([name, { about }]) => <Item key={name} title={about} onClick={() => void edit([{ set: layer.id, [name in specsOf(layer.type) ? `${name}.off` : name]: name in specsOf(layer.type) ? false : {} }], `${name} on ${layer.id}`)}>{name}</Item>)}</Menu>}>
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
  const few = items.length <= 7;
  const shown = items.filter((i) => few || all || MAIN.has(i.name) || i.raw !== undefined);
  const off = effect.off === true;
  return (
    <div className="effect" data-off={off || undefined}>
      <div className="effect-head">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} title={EFFECTS[effect.type]?.about}><Icon name="right" />{name}</button><span className="grow" />
        {!few && open && <Button className="quiet" onClick={() => setAll(!all)}>{all ? 'Less' : 'More'}</Button>}
        {onUp && <Button icon="send" label="Earlier" onClick={onUp} />}
        {!onUp && onDown && <Button icon="down" label="Later" onClick={onDown} />}
        <Button icon={off ? 'shut' : 'eye'} label={off ? 'Switch on' : 'Switch off'} onClick={() => void edit([{ set: layer.id, [`${name}.off`]: off ? null : true }], `${name} ${off ? 'on' : 'off'}`)} />
        <Button icon="trash" label="Take it away" onClick={() => void edit([{ set: layer.id, effects: (layer.effects ?? []).filter((e) => e !== effect) }], `No ${name} on ${layer.id}`)} />
      </div>
      {open && shown.map((i) => <Row key={i.address} item={i} film={film} layers={layers} T={T} />)}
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
