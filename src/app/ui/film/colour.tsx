import { useEffect, useMemo, useState } from 'react';
import type { Edit } from '../../../film/edit.ts';
import { isTrack, type Effect, type Film, type Layer } from '../../../film/format.ts';
import { toast } from '../client.ts';
import { Button, inSeconds, Item, Menu } from './bits.tsx';
import { clipsOf, deeds } from './deeds.ts';
import { Choice, Flag, Slider } from './fields.tsx';
import { Grading } from './grading.tsx';
import { Fold } from './inspector.tsx';
import { Looks } from './library.tsx';
import { PartOf } from './masks.tsx';
import { useRest } from './player.ts';
import { ask, attempt, draft, edit, findLayer, select, useFilm, view } from './store.ts';
import { effectName } from './values.ts';

/** Everything about colour in one place: what is selected or lies under the playhead, and below it the whole film. */
export function Colour() {
  const film = useFilm();
  const T = useRest();
  const selected = view.use((s) => s.selected);
  const layers = useMemo(() => (selected.length ? selected : deeds.meant()).flatMap((id) => findLayer(film, id) ?? []).filter((l) => l.type !== 'sound' && l.type !== 'camera' && !isTrack(l)), [film, selected, T]);
  const layer = layers.at(-1);
  return (
    <>
      {layer ? <GradeOf key={layer.id} {...{ layer, layers, film, T }} /> : <p className="empty">Select a clip or put the playhead on one to grade it.</p>}
      <Fold id="whole film" title="The whole film" extra={<Menu icon="more" label="More for the whole film" side="end"><WholeFilm film={film} /></Menu>}>
        <RollOff film={film} />
        <Looks />
      </Fold>
    </>
  );
}

/** A grade that waits to be given to another layer. */
let kept: Effect | null = null;

function GradeOf({ layer, layers, film, T }: { layer: Layer; layers: Layer[]; film: Film; T: number }) {
  const effect = (layer.effects ?? []).find((e) => e.type === 'grade') ?? null;
  const name = effect ? effectName(effect) : 'grade';
  const off = effect?.off === true;
  const filmed = layer.type === 'video' || layer.type === 'image';
  const give = (to: Layer[], grade: Effect) => void edit(to.map((l): Edit => { const own = (l.effects ?? []).filter((e) => e.type !== 'grade'); return { set: l.id, effects: [...own.filter((e) => e.type === 'lut'), grade, ...own.filter((e) => e.type !== 'lut')] }; }), `The grade for ${to.map((l) => l.id).join(', ')}`);
  const others = layers.filter((l) => l !== layer);
  return (
    <Fold id="grade" title={`Colours of ${layer.id}`} extra={<>
      {effect && <Button icon={off ? 'shut' : 'eye'} label={off ? 'Switch the grade on' : 'Switch the grade off'} data-off={off || undefined} onClick={() => void edit([{ set: layer.id, [`${name}.off`]: off ? null : true }], `Grade of ${layer.id} ${off ? 'on' : 'off'}`)} />}
      <Menu icon="more" label="More for these colours" side="end">
        <Item icon="copy" disabled={!effect} onClick={() => { kept = effect; }}>Copy the grade</Item>
        <Item disabled={!kept} onClick={() => { if (kept) give(layers, kept); }}>Paste it here</Item>
        {effect && others.length > 0 && <Item onClick={() => give(others, effect)}>Give it to all that is selected</Item>}
        <hr />
        <Item icon="export" disabled={!layer.effects?.length} onClick={() => void attempt('saveLut', { id: layer.id }).then((done) => { if (done) toast(`Saved ${done.file}${done.left.length ? `. A LUT cannot hold ${done.left.join(', ')}` : ''}`); })}>Save as a LUT</Item>
        <Item icon="trash" disabled={!effect} onClick={() => void edit([{ set: layer.id, effects: (layer.effects ?? []).filter((e) => e !== effect) }], `No grade on ${layer.id}`)}>Take the grade away</Item>
      </Menu>
    </>}>
      {filmed && <Recorded layer={layer} layers={layers} film={film} />}
      {filmed && <Like layer={layer} film={film} />}
      <Grading {...{ effect, layer, layers, film, T }} />
      {effect && <PartOf {...{ effect, layer, layers, film, T }} />}
    </Fold>
  );
}

type Recordings = Record<string, { name: string; about: string }>;
let known: Recordings | null = null;
/** How a camera has recorded a clip, so that it shows the way it was meant. */
function Recorded({ layer, layers, film }: { layer: Layer; layers: Layer[]; film: Film }) {
  const [list, setList] = useState(known);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!known) void ask('recordings').then((all) => { known = all; setList(all); }, () => {}); }, []);
  const effect = (layer.effects ?? []).find((e) => e.id === 'recorded');
  const source = String(film.media?.find((m) => m.id === effect?.src)?.source ?? '');
  const now = effect ? Object.entries(list ?? {}).find(([, { name }]) => source.startsWith(`${name} to sRGB`))?.[0] ?? '' : '';
  const ids = layers.filter((l) => l.type === 'video' || l.type === 'image').map((l) => l.id);
  return <div className="property" data-busy={busy || undefined}><label title="Cameras record more light than a screen can show, in a way of their own. This brings it back">recorded in</label><Choice label="Recorded in" value={now} options={[['', 'ordinary colours'], ...Object.entries(list ?? {}).map(([id, { about }]) => [id, `${id}: ${about}`] as [string, string])]} onSet={(as) => { setBusy(true); void attempt('recorded', { ids, as: as || null }).finally(() => setBusy(false)); }} /></div>;
}

/** Gives a clip the colours of another one, or of a picture. */
function Like({ layer, film }: { layer: Layer; film: Film }) {
  const [busy, setBusy] = useState(false);
  const effect = (layer.effects ?? []).find((e) => e.id === 'match');
  const like = String(film.media?.find((m) => m.id === effect?.src)?.source ?? '').replace('Colours like ', '');
  const own = clipsOf(film).get(layer.id);
  const track = own?.track.layers ?? [];
  const at = track.indexOf(own?.clip as Layer);
  const beside = [['The clip before', track[at - 1]], ['The clip after', track[at + 1]]].flatMap(([words, clip]) => { const there = clip && clipsOf(film).get((clip as Layer).id); return there ? [{ words: words as string, note: (clip as Layer).id, T: (there.start + there.end) / 2 }] : []; });
  const to = (target: string | number) => { setBusy(true); void attempt('match', { like: target, layer: layer.id }).finally(() => setBusy(false)); };
  const files = (film.media ?? []).filter((m) => (m.kind === 'image' || m.kind === 'video') && m.id !== layer.src);
  return (
    <div className="property" data-busy={busy || undefined}>
      <label title="Gives it the colours of another clip or picture">colours like</label>
      <Menu label="Colours like" className="value" text={<span className="grow">{busy ? 'looking…' : effect ? like || 'another' : 'its own'}</span>}>
        {beside.map(({ words, note, T }) => <Item key={words} icon="swap" note={note} onClick={() => to(Math.round(T))}>{words}</Item>)}
        {(film.markers ?? []).slice(0, 12).map((m) => <Item key={m.at} icon="flag" note={inSeconds(m.at)} onClick={() => to(m.at)}>{m.name || 'Marker'}</Item>)}
        {files.map((m) => <Item key={m.id} icon={m.kind === 'video' ? 'video' : 'image'} onClick={() => to(m.id)}>{m.name ?? m.id}</Item>)}
        {!beside.length && !files.length && <p className="quiet hint">Add a picture that has the colours you want.</p>}
        {effect && <><hr /><Item icon="close" onClick={() => void edit([{ set: layer.id, effects: (layer.effects ?? []).filter((e) => e !== effect) }], `${layer.id}: its own colours`)}>Its own colours</Item></>}
      </Menu>
      {effect && <Slider label="How much like it" value={typeof effect.amount === 'number' ? effect.amount : 1} onTry={(amount) => draft([{ set: layer.id, 'match.amount': amount }])} onSet={(amount, nudged) => void edit([{ set: layer.id, 'match.amount': amount }], `Colours of ${layer.id}`, nudged ? `match ${layer.id}` : undefined)} />}
    </div>
  );
}

const VIEW = 'view';
/** Light above white, as film shows it. */
function RollOff({ film }: { film: Film }) {
  const [busy, setBusy] = useState(false);
  const there = film.layers.some((l) => l.id === VIEW && l.type === 'adjust' && l.effects?.some((e) => e.type === 'lut' && e.takes === 'ACEScct'));
  return <div className="property" data-busy={busy || undefined}><label title="Bright light fades out softly as on film (ACES 2.0), instead of ending at white">soft white</label><Flag label="Bright light fades out as on film" value={there} onSet={(on) => { setBusy(true); void attempt('view', { view: on ? 'film' : null }).finally(() => setBusy(false)); }} /></div>;
}

function WholeFilm({ film }: { film: Film }) {
  const own = film.layers.find((l) => l.type === 'adjust' && l.effects?.some((e) => e.type === 'grade') && l.id.startsWith('grade'));
  const over = ['look', VIEW].find((id) => film.layers.some((l) => l.id === id));
  const make = () => { if (own) { select([own.id]); return; } void edit([{ add: { id: 'grade', type: 'adjust', effects: [{ type: 'grade' }] }, ...(over ? { before: over } : {}) }], 'A grade for the whole film').then((made) => { if (made?.length) select([made.at(-1)!]); }); };
  return <><Item icon="wheels" onClick={make}>{own ? 'Its grade' : 'Grade the whole film'}</Item><Item icon="export" disabled={!film.layers.some((l) => l.id === 'look')} onClick={() => void attempt('saveLut', { id: 'look' }).then((done) => { if (done) toast(`Saved ${done.file}`); })}>Save its look as a LUT</Item></>;
}
