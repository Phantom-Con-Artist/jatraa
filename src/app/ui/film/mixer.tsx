import { isTrack, LOUDNESS, walk, type Film, type Layer } from '../../../film/format.ts';
import type { Sounding } from '../../../film/person.ts';
import { Button, Icon, Item, Menu } from './bits.tsx';
import { NumberField, Slider } from './fields.tsx';
import { handle } from './handling.ts';
import { loudAt, MOST, placeOf, SILENT, tidyDb } from './loud.ts';
import { Loudest, Loudness, Meter } from './meters.tsx';
import { hearAlone, keepMixing, mixing } from './mixing.ts';
import { useRest } from './player.ts';
import { edit, select, studio, useFilm, view } from './store.ts';
import { groupsOf } from './values.ts';

/** The faders of the film: a strip for each sound track, one for all sounds that lie elsewhere, and one for everything together. */

export const soundTracks = (film: Film): Layer[] => film.layers.filter((l) => l.track === 'sound');
/** Whether anything is heard that is on no sound track of the film. */
const strays = (film: Film): boolean => film.layers.some((l) => l.track !== 'sound' && [{ layer: l }, ...(l.layers ? walk(l.layers) : [])].some(({ layer }) => layer.type === 'sound' && !layer.hidden));

export function Mixer() {
  const film = useFilm();
  const sound = studio.use((s) => s.sound);
  const tracks = soundTracks(film);
  const others = strays(film);
  return (
    <section className="faders" aria-label="Mixer">
      {tracks.map((track) => <Strip key={track.id} track={track} film={film} sound={sound} />)}
      {others && <Others sound={sound} alone={!tracks.length} />}
      {!tracks.length && !others && <p className="quiet">Each sound track gets a fader here.</p>}
      <Whole film={film} sound={sound} />
    </section>
  );
}

/** How loud a track is in the whole film. */
const loudWords = (sound: Sounding | null, id: string): string => { const own = sound?.tracks[id]; return own?.lufs == null ? '' : `${own.lufs.toFixed(1)} LUFS over the whole film, its loudest moment ${own.peak.toFixed(1)} dB`; };

export function Alone({ id, name, more }: { id: string; name: string; more?: string }) {
  const solo = mixing.use((s) => s.solo);
  const on = solo.includes(id);
  return <Button icon="alone" label={on ? 'Hear all tracks again' : `Hear only ${name}`} title={on ? 'Hear all tracks again' : `Hear only ${name}. With Shift, together with those that are heard alone already${more ?? ''}`} on={on} data-off={on || undefined} className="human" onClick={(event) => hearAlone(id, event.shiftKey)} />;
}

const DB = { kind: 'number', rest: 0, about: '', unit: 'dB', min: SILENT, max: 24, step: 0.5 } as const;
function Strip({ track, film, sound }: { track: Layer; film: Film; sound: Sounding | null }) {
  const T = useRest();
  const { id } = track;
  const picked = view.use((s) => s.selected.includes(id));
  const items = groupsOf(track).flatMap((g) => g.items);
  const own = (name: string) => handle(items.find((i) => i.name === name)!, { film, layers: [track], T });
  const [gain, pan] = [own('gain'), own('pan')];
  const [db, side] = [Number(gain.now), Number(pan.now)];
  const off = track.hidden === true;
  const effects = (track.effects ?? []).filter((e) => !e.off).map((e) => e.type);
  return (
    <div className="fader" data-fader={id} data-selected={picked || undefined} data-off={off || undefined}>
      <Slider label={`Side of ${id}`} title={side ? `${Math.round(Math.abs(side) * 100)} % to the ${side < 0 ? 'left' : 'right'}` : 'In the middle'} min={-1} max={1} step={0.05} rest={0} value={side} onTry={pan.onTry} onSet={pan.onSet} />
      <div className="throw">
        <Slider label={`Loudness of ${id}`} title={`${loudWords(sound, id) || 'How loud the track is'}. Double click for 0 dB`} upright step={0.002} rest={placeOf(0)} value={placeOf(db)} onTry={(v) => gain.onTry(tidyDb(loudAt(v)))} onSet={(v, nudged) => gain.onSet(nudged ? tidyDb(Math.min(MOST, db + (v > placeOf(db) ? 0.5 : -0.5))) : tidyDb(loudAt(v)), nudged)} />
        <Meter id={id} label={loudWords(sound, id) || `Level of ${id}`} />
      </div>
      <NumberField label={`Loudness of ${id} in dB`} value={db} spec={DB} onTry={() => {}} onSet={gain.onSet} />
      <div className="group">
        <Button icon={off ? 'mute' : 'speaker'} label={off ? 'Let it be heard' : 'Mute'} data-off={off || undefined} onClick={() => void edit([{ set: id, hidden: !off }], `${off ? 'Unmuted' : 'Muted'} ${id}`)} />
        <Alone id={id} name={id} />
      </div>
      <button type="button" className="fader-name" aria-pressed={picked} title={`${id}${effects.length ? `, with ${effects.join(', ')}` : ''}. Click for its values and effects`} onClick={() => { select([id]); view.set({ tab: 'layer', hidden: { ...view.get().hidden, inspector: false } }); }}><b>{id}</b>{effects.length > 0 && <em>fx</em>}</button>
    </div>
  );
}

/** Everything that is on no sound track. It has no fader, since there is nothing in the film that could hold its value. */
function Others({ sound, alone }: { sound: Sounding | null; alone: boolean }) {
  return (
    <div className="fader" data-fader="">
      <div className="throw"><Meter id="" label={loudWords(sound, '') || 'Level of all other sounds'} /></div>
      <div className="group">{!alone && <Alone id="" name="what is on no sound track" />}</div>
      <span className="fader-name" title="Sounds that lie on no sound track, such as those in compound clips and groups">{alone ? 'Sounds' : 'Others'}</span>
    </div>
  );
}

/** How loud finished files are brought to, and for what. */
export const LOUDNESSES: Array<[value: number | null, name: string, about: string]> = [[-14, '−14', 'the web'], [-16, '−16', 'podcasts'], [-23, '−23', 'television'], [null, 'As it is', 'as it was mixed']];

function Whole({ film, sound }: { film: Film; sound: Sounding | null }) {
  const { asFile, scrub } = { asFile: mixing.use((s) => s.asFile), scrub: mixing.use((s) => s.scrub) };
  const target = film.loudness === undefined ? LOUDNESS : film.loudness;
  return (
    <div className="fader whole" data-fader="*">
      <Menu icon="more" label="More about the sound" side="end">
        <small>Finished files are brought to</small>
        {LOUDNESSES.map(([value, name, about]) => <Item key={name} on={target === value} note={about} onClick={() => void edit([{ film: { loudness: value } }], value === null ? 'Files keep the sound as it was mixed' : `Files are brought to ${name} LUFS`)}>{value === null ? name : `${name} LUFS`}</Item>)}
        <hr />
        <Item on={asFile} onClick={() => mixing.set({ asFile: !asFile })}>Hear it as loud as in a file</Item>
        <Item on={scrub} onClick={() => keepMixing({ scrub: !scrub })}>Hear moments while moving the playhead</Item>
      </Menu>
      <div className="throw">
        <dl>
          <dt>Now</dt><dd><Loudness /></dd>
          <dt title="Over the whole film, in LUFS">Film</dt><dd aria-label="Loudness of the film">{sound?.lufs == null ? '…' : sound.lufs.toFixed(1).replace('-', '−')}</dd>
          <dt title="What finished files are brought to, in LUFS">File</dt><dd>{target === null ? '=' : String(target).replace('-', '−')}</dd>
        </dl>
        <Meter id="*" label="Level of everything together" />
      </div>
      <Loudest id="*" />
      <Button icon="export" className="human" label={asFile ? 'Hear it as it was mixed' : 'Hear it as loud as in a file'} on={asFile} onClick={() => mixing.set({ asFile: !asFile })} />
      <span className="fader-name">Film</span>
    </div>
  );
}

/** Opens and closes the faders. */
export const MixerButton = () => { const open = mixing.use((s) => s.open); return <Button icon="mixer" label="Mixer" hint="Shift M" on={open} onClick={() => keepMixing({ open: !open })} />; };
