import { useState } from 'react';
import { parseColor } from '../../../film/color.ts';
import { isAnimated, walk, type Film, type Media } from '../../../film/format.ts';
import { Button, Icon, Item, Menu, plural, type IconName } from './bits.tsx';
import { NumberField, PaintField, TextField } from './fields.tsx';
import { addMedia, Fold } from './inspector.tsx';
import { addFiles } from './timeline.tsx';
import { draft, edit, select, useFilm } from './store.ts';

export const SIZES: Array<[name: string, width: number, height: number]> = [['16:9 Full HD', 1920, 1080], ['16:9 4K', 3840, 2160], ['9:16 upright', 1080, 1920], ['1:1 square', 1080, 1080], ['4:5 feed', 1080, 1350], ['21:9 wide', 2560, 1080]];
export const RATES = [24, 25, 30, 50, 60];
const PIXELS = { kind: 'number', rest: 0, about: '', unit: 'px', min: 16, max: 8192, step: 1 } as const;
const set = (change: object, what: string) => void edit([{ film: change }], what);
const ICONS: Record<Media['kind'], IconName> = { image: 'image', video: 'video', sound: 'sound', font: 'text', lut: 'adjust' };

export function FilmPanel() {
  const film = useFilm();
  return (
    <>
      <Fold id="film" title="Film">
        <div className="property"><label>name</label><TextField label="Name" value={film.name} onTry={() => {}} onSet={(name) => set({ name }, `Named the film ${name}`)} /></div>
        <div className="property"><label>size</label><NumberField label="Width" value={film.width} spec={PIXELS} onTry={() => {}} onSet={(width) => set({ width: Math.round(width) }, `The film is ${width} wide`)} /><NumberField label="Height" value={film.height} spec={PIXELS} onTry={() => {}} onSet={(height) => set({ height: Math.round(height) }, `The film is ${height} high`)} /><Menu icon="down" label="Usual sizes" side="end">{SIZES.map(([name, width, height]) => <Item key={name} on={width === film.width && height === film.height} note={`${width} × ${height}`} onClick={() => set({ width, height }, `${name}`)}>{name}</Item>)}</Menu></div>
        <div className="property"><label>rate</label><NumberField label="Frames per second" value={film.fps} spec={{ kind: 'number', rest: 30, about: '', min: 1, max: 240, step: 1 }} onTry={() => {}} onSet={(fps) => set({ fps }, `${fps} frames per second`)} /><Menu icon="down" label="Usual rates" side="end">{RATES.map((fps) => <Item key={fps} on={fps === film.fps} onClick={() => set({ fps }, `${fps} frames per second`)}>{fps} fps</Item>)}</Menu></div>
        <div className="property"><label>length</label><NumberField label="Length" value={film.length} spec={{ kind: 'number', rest: 0, about: '', unit: 'ms', min: 100, step: 100 }} onTry={() => {}} onSet={(length) => set({ length }, `The film lasts ${length} ms`)} /></div>
        <div className="property"><label>background</label><PaintField film={film} label="Background" gradients={false} value={isAnimated(film.background) ? film.background.keys?.[0]?.v ?? '#000000' : film.background} onTry={(background) => draft([{ film: { background } }])} onSet={(background) => set({ background }, 'Background')} /></div>
        <div className="property"><label title="How long the shutter is open, as on a film camera. 180° looks natural, 0 is sharp">shutter</label><NumberField label="Shutter" value={film.shutter?.angle ?? 180} spec={{ kind: 'number', rest: 180, about: '', unit: '°', min: 0, max: 720, step: 15 }} onTry={() => {}} onSet={(angle) => set({ shutter: { angle } }, angle ? `Shutter at ${angle}°` : 'No motion blur')} /></div>
      </Fold>
      <Values film={film} />
      <Files film={film} />
      <Brand film={film} />
    </>
  );
}

/** Colours and numbers with a name. Changing one changes everything that uses it. */
function Values({ film }: { film: Film }) {
  const [name, setName] = useState('');
  const entries = Object.entries(film.values ?? {});
  const add = () => { const key = name.trim().replace(/\W+/g, '_'); if (!key) return; set({ values: { [key]: '#ed5909' } }, `New value ${key}`); setName(''); };
  return (
    <Fold id="values" title="Colours and values">
      {!entries.length && <p className="quiet hint">Give colours and numbers a name, use them as $name, and change them all at once.</p>}
      {entries.map(([key, value]) => (
        <div key={key} className="property"><label title={`$${key}`}>${key}</label>
          {typeof value === 'number' ? <NumberField label={key} value={value} spec={{ kind: 'number', rest: 0, about: '', step: 1 }} onTry={(v) => draft([{ film: { values: { [key]: v } } }])} onSet={(v) => set({ values: { [key]: v } }, `$${key}`)} />
            : typeof value === 'string' && parseColor(value) ? <PaintField film={film} label={key} gradients={false} value={value} onTry={(v) => draft([{ film: { values: { [key]: v } } }])} onSet={(v) => set({ values: { [key]: v } }, `$${key}`)} />
              : typeof value === 'string' ? <TextField label={key} value={value} onTry={() => {}} onSet={(v) => set({ values: { [key]: v } }, `$${key}`)} /> : <span className="quiet">moves over time</span>}
          <Button icon="trash" label={`Take $${key} away`} onClick={() => set({ values: { [key]: null } }, `No $${key}`)} />
        </div>
      ))}
      <form className="property" onSubmit={(event) => { event.preventDefault(); add(); }}><label>new</label><span className="value"><input aria-label="Name of a new value" placeholder="accent" value={name} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => event.stopPropagation()} /></span><Button icon="plus" label="Add" disabled={!name.trim()} onClick={add} /></form>
    </Fold>
  );
}

function Files({ film }: { film: Film }) {
  const users = new Map<string, string[]>();
  for (const { layer } of walk(film.layers)) for (const src of [layer.src, ...(layer.effects ?? []).map((e) => e.src)]) if (typeof src === 'string' && src) users.set(src, [...(users.get(src) ?? []), layer.id]);
  const media = film.media ?? [];
  return (
    <Fold id="files" title="Files" extra={<Button icon="plus" label="Add files" onClick={() => void addMedia()} />}>
      {!media.length && <p className="quiet hint">Pictures, clips, sounds, typefaces and colour tables. Drop them anywhere on the window.</p>}
      {media.map((m) => { const used = users.get(m.id) ?? []; return <div key={m.id} className="file"><Icon name={ICONS[m.kind]} /><button type="button" title={m.file} onClick={() => select(used)}>{m.name ?? m.id}</button><small>{m.kind === 'font' ? m.family : used.length ? plural(used.length, 'layer') : 'not used'}</small></div>; })}
      {media.length > 0 && <Button className="quiet" onClick={() => void addFiles()}>Add to the timeline…</Button>}
    </Fold>
  );
}

/** What agents have to keep to. */
function Brand({ film }: { film: Film }) {
  const brand = film.brand ?? {};
  return (
    <Fold id="brand" title="Brand" start={!!film.brand}>
      <p className="quiet hint">Agents keep to this, and checks report what does not.</p>
      <div className="property"><label>colours</label><TextField label="Colours, separated by commas" value={(brand.colors ?? []).join(', ')} onTry={() => {}} onSet={(text) => { const colors = text.split(/[\s,]+/).filter((c) => parseColor(c)); set({ brand: { colors: colors.length ? colors : undefined } }, 'Brand colours'); }} /></div>
      <div className="property"><label>typefaces</label><TextField label="Typefaces, separated by commas" value={(brand.fonts ?? []).join(', ')} onTry={() => {}} onSet={(text) => { const fonts = text.split(',').map((f) => f.trim()).filter(Boolean); set({ brand: { fonts: fonts.length ? fonts : undefined } }, 'Brand typefaces'); }} /></div>
      <div className="property" data-stacked><label>rules</label><TextField label="Rules in words" lines value={brand.notes ?? ''} onTry={() => {}} onSet={(notes) => set({ brand: { notes: notes || undefined } }, 'Brand rules')} /></div>
    </Fold>
  );
}
