import { useState } from 'react';
import type { ExportOptions } from '../../../film/export.ts';
import { Dialog, inSeconds } from './bits.tsx';
import { Connect } from './connect.tsx';
import { Choice } from './fields.tsx';
import { player } from './player.ts';
import { attempt, useFilm, view } from './store.ts';

export function Dialogs() {
  const dialog = view.use((s) => s.dialog);
  const close = () => view.set({ dialog: null });
  if (dialog === 'export') return <Export onClose={close} />;
  if (dialog === 'connect') return <Dialog title="Connect an agent" onClose={close}><Connect /></Dialog>;
  if (dialog === 'shortcuts') return <Dialog title="Keyboard" onClose={close} wide><dl className="keyboard">{KEYS.map(([keys, what]) => <div key={keys}><dt>{keys}</dt><dd>{what}</dd></div>)}</dl></Dialog>;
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
  const [loudness, setLoudness] = useState('-14');
  const [clear, setClear] = useState(false);
  const format = FORMATS.find((f) => f.id === id)!;
  const sizes = ([['2', 2], ['1', 1], ['0.6667', 2 / 3], ['0.5', 0.5]] as const).map(([v, s]) => [v, `${Math.round((film.width * s) / 2) * 2} × ${Math.round((film.height * s) / 2) * 2}`] as [string, string]);
  const start = () => {
    const options: ExportOptions = { format: id, quality, ...(size === '1' ? {} : { width: Math.round((film.width * Number(size)) / 2) * 2 }), ...(part === 'part' && player.range ? { from: player.range[0], to: player.range[1] } : {}), ...(format.sound ? { loudness: loudness === 'none' ? null : Number(loudness) } : {}), ...(format.clear && clear ? { transparent: true } : {}) };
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
          {format.sound && <div className="property"><label>loudness</label><Choice label="Loudness" value={loudness} options={[['-14', '−14 LUFS, for the web'], ['-16', '−16 LUFS, for podcasts'], ['-23', '−23 LUFS, for television'], ['none', 'As it is mixed']]} onSet={setLoudness} /></div>}
          {format.clear && <label className="flag"><input type="checkbox" checked={clear} onChange={(event) => setClear(event.target.checked)} />Leave out the background</label>}
          <p className="quiet hint">The file goes into the folder “renders” of this film. You can keep working meanwhile.</p>
          <button type="submit" className="button main">Start export</button>
        </div>
      </form>
    </Dialog>
  );
}

const KEYS: Array<[string, string]> = [
  ['Space', 'Play or pause'], ['← →', 'One frame, with Shift ten'], ['↑ ↓', 'To the moment before or after where something happens'], ['Home End', 'Start or end'], ['J K L', 'Slower, stop, faster'], ['I O', 'Play from here, until here'], ['M', 'Mark this moment'],
  ['N', 'Point at something for the agent'], ['V', 'Select and move'], ['B', 'Hold to see the film before the latest step'], ['Alt + arrows', 'Move the selected layer by a pixel, with Shift ten'],
  ['Ctrl Z, Ctrl Shift Z', 'Undo, redo'], ['Ctrl A', 'Select all layers'], ['Ctrl D', 'Copy layers'], ['Ctrl G', 'Group, with Shift take apart'], ['Ctrl K', 'Split at the playhead'], ['[ ]', 'Start or end at the playhead'], ['Delete', 'Take away keys or layers'],
  ['+ − 0', 'Zoom the timeline, show it all'], ['Ctrl + wheel', 'Zoom at the pointer'], ['Shift + wheel', 'Move along the timeline'], ['Shift G', 'Layers or curves'], ['Shift S', 'Snapping'], ['’', 'Grid'], ['Shift 1', 'Fit the preview'], ['Ctrl E', 'Export'], ['F1 or ?', 'This list'], ['Alt while dragging', 'No snapping'], ['Esc', 'Put back what is being dragged, or select nothing'],
];
