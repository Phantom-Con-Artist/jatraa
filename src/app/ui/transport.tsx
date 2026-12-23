import { perform, remote, ui } from './client.ts';
import { IconButton, TimeField } from './controls.tsx';
import * as Icon from './icons.tsx';
import { player, useLoop, usePlayhead, usePlaying, useSpeed } from './player.ts';
import { zoomBy } from './span.ts';

const SPEEDS = [1, 0.5, 0.25, 0.1, 0.02];

export function Transport() {
  const playing = usePlaying();
  const speed = useSpeed();
  const loop = useLoop();
  const range = remote.use((s) => s.state!.range);
  const undo = remote.use((s) => s.state!.undo);
  const redo = remote.use((s) => s.state!.redo);
  const zoomed = ui.use((s) => s.span !== null);
  const setRange = (fromUs: number, toUs: number) => void perform('setRange', { fromUs, toUs });

  return (
    <div className="transport">
      <div className="group">
        <IconButton label="Back one frame" hint="Left arrow" onClick={() => player.step(-1)}><Icon.FrameBack /></IconButton>
        <button type="button" className="play" aria-label={playing ? 'Pause' : 'Play'} title={`${playing ? 'Pause' : 'Play'} (Space)`} onClick={() => player.toggle()}>{playing ? <Icon.Pause /> : <Icon.Play />}</button>
        <IconButton label="Forward one frame" hint="Right arrow" onClick={() => player.step(1)}><Icon.FrameForward /></IconButton>
        <IconButton label="Repeat" pressed={loop} onClick={() => player.set({ loop: !loop })}><Icon.Loop /></IconButton>
      </div>
      <Timecode />
      <select aria-label="Speed" title="Speed" value={speed} onChange={(event) => player.set({ speed: Number(event.target.value) })}>
        {SPEEDS.map((value) => <option key={value} value={value}>{value}×</option>)}
      </select>
      <div className="group range">
        <span>From</span>
        <TimeField us={range.fromUs} label="Start of the range" onCommit={(us) => setRange(us, range.toUs)} />
        <span>to</span>
        <TimeField us={range.toUs} label="End of the range" min={1} onCommit={(us) => setRange(range.fromUs, us)} />
        <span>ms</span>
      </div>
      <span className="space" />
      <button type="button" className="quiet" title="Have the page do something at this moment" onClick={() => ui.set({ dialog: 'action' })}><Icon.Plus /><span>Action</span></button>
      <div className="group">
        <IconButton label={undo ? `Undo: ${undo}` : 'Nothing to undo'} hint="Ctrl+Z" disabled={!undo} onClick={() => void perform('undo')}><Icon.Undo /></IconButton>
        <IconButton label={redo ? `Redo: ${redo}` : 'Nothing to redo'} hint="Ctrl+Shift+Z" disabled={!redo} onClick={() => void perform('redo')}><Icon.Redo /></IconButton>
      </div>
      <div className="group zoom">
        <IconButton label="Zoom in" hint="+" onClick={() => zoomBy(0.5)}><Icon.ZoomIn /></IconButton>
        <IconButton label="Zoom out" hint="−" disabled={!zoomed} onClick={() => zoomBy(2)}><Icon.ZoomOut /></IconButton>
        <IconButton label="Show the whole range" hint="0" disabled={!zoomed} onClick={() => ui.set({ span: null })}><Icon.Fit /></IconButton>
      </div>
    </div>
  );
}

function Timecode() {
  const us = usePlayhead();
  return <div className="timecode"><TimeField us={us} label="Time" onCommit={(to) => { player.pause(); player.seek(to); }} /><span>ms</span></div>;
}
