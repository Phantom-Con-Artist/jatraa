import { useState } from 'react';
import type { ExportOptions } from '../../../film/export.ts';
import { LOUDNESS } from '../../../film/format.ts';
import { Dialog, inSeconds } from './bits.tsx';
import { Connect } from './connect.tsx';
import { Choice } from './fields.tsx';
import { player } from './player.ts';
import { LOUDNESSES } from './mixer.tsx';
import { attempt, useFilm, view } from './store.ts';

export function Dialogs() {
  const dialog = view.use((s) => s.dialog);
  const close = () => view.set({ dialog: null });
  if (dialog === 'export') return <Export onClose={close} />;
  if (dialog === 'connect') return <Dialog title="Connect an agent" onClose={close}><Connect /></Dialog>;
  if (dialog === 'shortcuts') return <Dialog title="Keyboard" onClose={close} wide><div className="keyboard">{KEYS.map(([title, keys]) => <section key={title}><h3>{title}</h3><dl>{keys.map(([key, what]) => <div key={key}><dt>{key}</dt><dd>{what}</dd></div>)}</dl></section>)}</div></Dialog>;
  return null;
}

const FORMATS: Array<{ id: string; name: string; about: string; picture: boolean; sound: boolean; clear: boolean }> = [
  { id: 'mp4', name: 'MP4', about: 'H.264, plays everywhere', picture: true, sound: true, clear: false },
  { id: 'hevc', name: 'MP4, 10 bit', about: 'H.265: smoother gradients, half the size', picture: true, sound: true, clear: false },
  { id: 'av1', name: 'AV1', about: 'the smallest files for the web', picture: true, sound: true, clear: false },
  { id: 'prores', name: 'ProRes 4444', about: 'for other editing programs, can be see-through', picture: true, sound: true, clear: true },
  { id: 'webm', name: 'WebM', about: 'for web pages, can be see-through', picture: true, sound: true, clear: true },
  { id: 'gif', name: 'GIF', about: 'without sound, 256 colours', picture: true, sound: false, clear: true },
  { id: 'webp', name: 'WebP', about: 'a better GIF', picture: true, sound: false, clear: true },
  { id: 'png', name: 'PNG pictures', about: 'a folder with one file for each frame', picture: true, sound: false, clear: true },
  { id: 'wav', name: 'WAV', about: 'only the sound', picture: false, sound: true, clear: false },
];

function Export({ onClose }: { onClose: () => void }) {
  const film = useFilm();
  const [id, setId] = useState('mp4');
  const [size, setSize] = useState('1');
  const [quality, setQuality] = useState<NonNullable<ExportOptions['quality']>>('high');
  const [part, setPart] = useState(player.range ? 'part' : 'all');
  const usual = film.loudness === undefined ? LOUDNESS : film.loudness;
  const [loudness, setLoudness] = useState(String(usual));
  const [clear, setClear] = useState(false);
  const format = FORMATS.find((f) => f.id === id)!;
  const sizes = ([['2', 2], ['1', 1], ['0.6667', 2 / 3], ['0.5', 0.5]] as const).map(([v, s]) => [v, `${Math.round((film.width * s) / 2) * 2} × ${Math.round((film.height * s) / 2) * 2}`] as [string, string]);
  const start = () => {
    const options: ExportOptions = { format: id, quality, ...(size === '1' ? {} : { width: Math.round((film.width * Number(size)) / 2) * 2 }), ...(part === 'part' && player.range ? { from: player.range[0], to: player.range[1] } : {}), ...(format.sound ? { loudness: loudness === 'null' ? null : Number(loudness) } : {}), ...(format.clear && clear ? { transparent: true } : {}) };
    onClose();
    void attempt('export', options);
  };
  return (
    <Dialog title="Export" onClose={onClose}>
      <form className="export" onSubmit={(event) => { event.preventDefault(); start(); }}>
        <fieldset><legend>Format</legend>{FORMATS.map((f) => <label key={f.id}><input type="radio" name="format" value={f.id} checked={f.id === id} onChange={() => setId(f.id)} /><b>{f.name}</b><small>{f.about}</small></label>)}</fieldset>
        <div>
          {format.picture && <div className="property"><label>size</label><Choice label="Size" value={size} options={sizes} onSet={setSize} /></div>}
          {format.picture && id !== 'png' && id !== 'gif' && <div className="property"><label>quality</label><Choice label="Quality" value={quality} options={[['draft', 'Draft, quick'], ['high', 'Good'], ['best', 'Best, large files']]} onSet={(q) => setQuality(q as typeof quality)} /></div>}
          <div className="property"><label>part</label><Choice label="Part" value={part} options={[['all', `The whole film, ${inSeconds(film.length)}`], ...(player.range ? [['part', `${inSeconds(player.range[0])} to ${inSeconds(player.range[1])}`] as [string, string]] : [])]} onSet={setPart} /></div>
          {format.sound && <div className="property"><label>loudness</label><Choice label="Loudness" value={loudness} options={[...LOUDNESSES.map(([value, name, about]) => [String(value), value === null ? 'As it was mixed' : `${name} LUFS, for ${about}`] as [string, string]), ...(LOUDNESSES.some(([value]) => value === usual) ? [] : [[String(usual), `${String(usual).replace('-', '−')} LUFS, as the film says`] as [string, string]])]} onSet={setLoudness} /></div>}
          {format.clear && <label className="flag"><input type="checkbox" checked={clear} onChange={(event) => setClear(event.target.checked)} />Leave out the background</label>}
          <p className="quiet hint">The file goes into the folder “renders” of this film. You can keep working meanwhile.</p>
          <button type="submit" className="button main">Start export</button>
        </div>
      </form>
    </Dialog>
  );
}

const KEYS: Array<[title: string, keys: Array<[string, string]>]> = [
  ['Playing', [['Space', 'Play or pause'], ['J K L', 'Slower, stop, faster'], ['← →', 'One frame, with Shift ten'], ['↑ ↓', 'To the cut, key or marker before or after'], ['Home End', 'Start or end'], ['I O', 'Play from here, until here'], ['X', 'Play only this clip'], ['Shift I, Shift O', 'Go to where that part begins or ends'], ['Alt X', 'Play all of it again'], ['M', 'Mark this moment'], ['C', 'Hold to see the film before the latest step']]],
  ['Cutting', [
    ['V', 'Select and move'], ['T', 'Trim: edges take along what comes after, the picture shows another part, the name slides the clip'], ['B', 'Cut where you click, with Shift every track'], ['Ctrl K', 'Split at the playhead, every track if nothing is selected'],
    ['[ ]', 'Start or end at the playhead, with Shift what comes after follows'], [', .', 'Move by a frame, with Shift ten'], ['Delete', 'Take away clips and close the gap'], ['Backspace', 'Take them away and leave a gap'], ['Y', 'Select everything that comes later'],
    ['R', 'What comes after a clip keeps close to it'], ['Ctrl T', 'Let clips fade into each other: where those selected meet, or at the cut nearest to the playhead'], ['Ctrl R', 'Change how fast it plays'], ['Shift R', 'Hold the picture under the playhead for a second'], ['Shift L', 'Picture and sound go together'], ['Ctrl L', 'Link clips, or part them'], ['Ctrl C, X, V', 'Copy, cut, paste. With Shift, what is there makes room'],
  ]],
  ['Sound', [['Shift M', 'Mixer'], ['S', 'Hear only the tracks on which something is selected'], ['D', 'Switch what is selected off or on'], ['Alt on the line', 'On the line that shows how loud a sound is: a click sets a key, or takes one away'], ['Shift on the line', 'Louder or quieter by small steps']]],
  ['Files', [
    ['Enter', 'Look through a file by itself'], ['Q', 'From the film to that file, and back'], ['F', 'From a clip to the same picture in its file, and back'], ['I O', 'In a file: the part begins here, ends here. X takes all of it'],
    ['F9', 'Insert at the playhead, on the selected track if there is one'], ['F10', 'Lay over what is there'], ['F11', 'In the place of the selected clip'], ['F12', 'On a track above, with Shift at the end'], ['F2', 'Give a file another name'],
  ]],
  ['While dragging', [['Ctrl on a clip', 'Clips change places'], ['Ctrl on an edge', 'What comes after follows, or not'], ['Shift on the end', 'The clip plays faster or slower, so that it fits'], ['Alt on a clip', 'Drags a copy'], ['Ctrl with a file', 'What is there makes room'], ['Alt', 'Nothing meets anything'], ['Esc', 'Put it back']]],
  ['Layers', [['Ctrl Z, Ctrl Shift Z', 'Undo, redo'], ['Ctrl A', 'Select everything'], ['Ctrl D', 'Another one'], ['Ctrl G', 'Group, with Shift take apart'], ['Alt + arrows', 'Move the selected layer by a pixel, with Shift ten'], ['N', 'Point at something for the agent']]],
  ['View', [['+ − 0', 'Zoom the timeline, show it all'], ['Ctrl + wheel', 'Zoom at the pointer'], ['Shift + wheel', 'Move along the timeline'], ['Shift G', 'Layers or curves'], ['Shift S', 'Snapping'], ['’', 'Grid'], ['Shift 1', 'Fit the preview'], ['W', 'Scopes: how light and which colours the picture is'], ['Ctrl E', 'Export'], ['F1 or ?', 'This list']]],
];
