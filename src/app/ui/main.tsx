import { useEffect, useRef, useState, type DragEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { otherView, perform, remote, toast, ui, useFilm, useOther, useView } from './client.ts';
import { IconButton, Segments } from './controls.tsx';
import { Dialogs } from './dialogs.tsx';
import { Button } from './film/bits.tsx';
import { Home } from './film/home.tsx';
import { studio, view } from './film/store.ts';
import { Studio } from './film/studio.tsx';
import { shell } from './film/top.tsx';
import * as Icon from './icons.tsx';
import { Panel } from './panel.tsx';
import { player } from './player.ts';
import { SheetView } from './sheet-view.tsx';
import { zoomBy } from './span.ts';
import { Stage } from './stage.tsx';
import { Start } from './start.tsx';
import { TimelinePanel } from './timeline.tsx';
import { openFile, openPage, TopBar } from './topbar.tsx';

/** Looking into a web page that exists already. */
function Pages() {
  useShortcuts();
  const url = remote.use((s) => s.state?.page?.url);
  const problem = remote.use((s) => s.problem);
  const [dropping, setDropping] = useState(false);
  const accept = (event: DragEvent) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDropping(true); } };
  return (
    <div className="pages"><div className="app" data-dropping={dropping || undefined} onDragEnter={accept} onDragOver={accept}
      onDragLeave={(event) => { if (!event.relatedTarget) setDropping(false); }}
      onDrop={(event) => {
        event.preventDefault();
        setDropping(false);
        const file = event.dataTransfer.files[0];
        if (file) void openPage(window.desktop.pathOf(file));
      }}>
      <TopBar />
      {problem && <p className="banner" role="alert">{problem}</p>}
      {url ? <Workspace key={url} /> : <Start />}
      <Dialogs />
      <Toast />
    </div></div>
  );
}

function Workspace() {
  const mode = ui.use((s) => s.mode);
  const error = remote.use((s) => s.state!.error);
  const filmed = useFilm()?.done;
  const played = useRef(false);
  useEffect(() => { player.pause(); player.seek(player.range.fromUs); }, []);
  // A page plays when it is opened, as it would in a browser.
  useEffect(() => {
    if (!filmed || played.current) return;
    played.current = true;
    if (player.atUs === player.range.fromUs) player.play();
  }, [filmed]);
  return (
    <div className="workspace">
      <main className="viewer">
        <ViewBar />
        {error && <p className="banner" role="alert"><span>{error}</span><button type="button" className="outlined" onClick={() => void perform('reload')}>Try again</button></p>}
        {mode === 'stage' ? <Stage /> : <SheetView />}
      </main>
      <Panel />
      <TimelinePanel />
    </div>
  );
}

const TOOLS = [['select', 'Select', Icon.Pointer], ['click', 'Click on the page at this moment', Icon.Click], ['hover', 'Point at something at this moment', Icon.Hover]] as const;
const CELLS = [6, 12, 24, 48];

function ViewBar() {
  const { mode, tool, cells, crop, both } = { mode: ui.use((s) => s.mode), tool: ui.use((s) => s.tool), cells: ui.use((s) => s.cells), crop: ui.use((s) => s.crop), both: ui.use((s) => s.both) };
  const selected = ui.use((s) => s.selected !== null);
  const view = useView();
  const other = useOther();
  const film = useFilm();
  const proposals = remote.use((s) => s.state!.items.filter((i) => i.type === 'change' && i.status === 'pending').length);
  const comparable = remote.use((s) => otherView(s.state!, view));
  const versions = proposals || view === 'proposed'
    ? [{ value: 'current' as const, text: 'Now' }, { value: 'proposed' as const, text: <>Proposed{proposals > 1 && ` (${proposals})`}<i className="dot ai" /></>, title: 'With the open proposals (B)' }]
    : [{ value: 'previous' as const, text: 'Before', title: 'Before the latest change (B)' }, { value: 'current' as const, text: 'Now' }];
  return (
    <div className="viewbar">
      <Segments label="View" value={mode} onChange={(value) => ui.set({ mode: value })} options={[{ value: 'stage', text: 'Page' }, { value: 'sheet', text: 'Contact sheet', title: 'Frames side by side (S)' }]} />
      {comparable && <Segments label="Version" value={view} onChange={(value) => ui.set({ view: value })} options={versions} />}
      <span className="space" />
      {mode === 'stage' ? (
        <div className="group" role="group" aria-label="Tool">
          {TOOLS.map(([value, name, Shape]) => <IconButton key={value} label={name} pressed={tool === value} onClick={() => ui.set({ tool: value })}><Shape /></IconButton>)}
        </div>
      ) : (
        <>
          <label className="check"><input type="checkbox" checked={crop} disabled={!selected} onChange={(event) => ui.set({ crop: event.target.checked })} />Zoom in on the selection</label>
          <label className="check"><input type="checkbox" checked={both && !!other} disabled={!other} onChange={(event) => ui.set({ both: event.target.checked })} />Both versions</label>
          <select aria-label="Number of frames" value={cells} onChange={(event) => ui.set({ cells: Number(event.target.value) })}>{CELLS.map((n) => <option key={n} value={n}>{n} frames</option>)}</select>
        </>
      )}
      {film?.error && <span className="bad">{film.error}</span>}
    </div>
  );
}

function Toast() {
  const text = ui.use((s) => s.toast);
  return <div className="toast" role="status" data-shown={text !== null || undefined}>{text && <><span>{text}</span><IconButton label="Dismiss" onClick={() => ui.set({ toast: null })}><Icon.Close /></IconButton></>}</div>;
}

const focusAddress = () => document.getElementById('address')?.focus();

function useShortcuts() {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const { state } = remote.get();
      if (!state?.page || target.closest('input, textarea, select, dialog, [popover]')) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (event.ctrlKey || event.metaKey) {
        if (key === 'z') { event.preventDefault(); void perform(event.shiftKey ? 'redo' : 'undo'); }
        else if (key === 'y') { event.preventDefault(); void perform('redo'); }
        return;
      }
      if (event.altKey) return;
      const { fromUs, toUs } = state.range;
      const other = otherView(state, ui.get().view);
      const actions: Record<string, () => void> = {
        ' ': () => player.toggle(),
        ArrowLeft: () => player.step(event.shiftKey ? -10 : -1),
        ArrowRight: () => player.step(event.shiftKey ? 10 : 1),
        Home: () => player.seek(fromUs),
        End: () => { player.pause(); player.seek(toUs); },
        b: () => { if (other) ui.set({ view: other }); },
        s: () => ui.set({ mode: ui.get().mode === 'stage' ? 'sheet' : 'stage' }),
        n: () => document.getElementById('composer')?.focus(),
        '+': () => zoomBy(0.5), '=': () => zoomBy(0.5), '-': () => zoomBy(2), 0: () => ui.set({ span: null }),
        Escape: () => ui.set(ui.get().tool === 'select' ? { selected: null } : { tool: 'select' }),
      };
      if (!Object.hasOwn(actions, key)) return;
      event.preventDefault(); // also keeps Space from pressing the button that was clicked last
      actions[key]!();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
}

window.desktop.onCommand((name) => {
  const pages = shell.get().place === 'pages';
  if (name === 'address') { shell.set({ place: 'pages' }); setTimeout(focusAddress, 0); }
  if (name === 'open-file' && pages) void openFile();
  if (name === 'reload' && pages && remote.get().state?.page) void perform('reload');
  if (name === 'connect' || name === 'shortcuts') { if (pages) ui.set({ dialog: name }); else view.set({ dialog: name }); }
});

/** A film that opens comes to the front, and so does a page while no film is open. */
let seen = { folder: null as string | null, page: null as string | null };
const arrive = () => {
  const now = { folder: studio.get().folder, page: remote.get().state?.page?.url ?? null };
  if (now.folder !== seen.folder && now.folder) shell.set({ place: 'films' });
  else if (now.page !== seen.page && now.page) { if (now.folder) toast('A web page was opened for looking into. Close this film to see it.'); else shell.set({ place: 'pages' }); }
  seen = now;
};
studio.subscribe(arrive);
remote.subscribe(arrive);

function Root() {
  const connected = remote.use((s) => s.state !== null);
  const known = studio.use((s) => s.known);
  const place = shell.use((s) => s.place);
  const making = studio.use((s) => s.film !== null);
  if (!connected || !known) return null;
  if (place === 'pages') return <Pages />;
  return <>{making ? <Studio /> : <Home />}<FilmToast /></>;
}

function FilmToast() {
  const text = ui.use((s) => s.toast);
  const problem = remote.use((s) => s.problem);
  if (text === null && !problem) return null;
  return <div className="studio"><div className="toast" role="status"><span>{text ?? problem}</span><Button icon="close" label="Dismiss" onClick={() => { if (text !== null) ui.set({ toast: null }); else remote.set({ problem: null }); }} /></div></div>;
}

createRoot(document.getElementById('root')!).render(<Root />);
