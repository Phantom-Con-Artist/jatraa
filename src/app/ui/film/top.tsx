import { useEffect, useState } from 'react';
import type { Shelf } from '../../../film/person.ts';
import { createStore } from '../store.ts';
import { Button, Icon, inSeconds, Item, Menu, Pegs } from './bits.tsx';
import { redo, undo } from './preview.tsx';
import { ask, attempt, onShelf, studio, view } from './store.ts';

/** Whether the window fills its screen, and which of the two workplaces is shown. */
export const shell = createStore({ large: false, place: 'films' as 'films' | 'pages' });
window.desktop.onLarge((large) => shell.set({ large }));
export const isMac = window.desktop.platform === 'darwin';

/** The window has no frame of the system, so these take its place. On a Mac the system draws them. */
export function WindowButtons() {
  const large = shell.use((s) => s.large);
  if (isMac) return null;
  return (
    <span className="window-buttons">
      <Button icon="minimize" label="Minimise" onClick={() => window.desktop.window('minimize')} />
      <Button icon={large ? 'restore' : 'maximize'} label={large ? 'Restore' : 'Maximise'} onClick={() => window.desktop.window('maximize')} />
      <Button icon="close" label="Close" className="shut-window" onClick={() => window.desktop.window('close')} />
    </span>
  );
}

export function useShelf(): Shelf[] | null {
  const [films, setFilms] = useState<Shelf[] | null>(null);
  useEffect(() => { const load = () => void ask('films').then(setFilms, () => {}); load(); const off = onShelf(load); return () => { off(); }; }, []);
  return films;
}

export function FilmBar() {
  const film = studio.use((s) => s.film!);
  const folder = studio.use((s) => s.folder);
  const offer = studio.use((s) => s.offer);
  const { undo: back, redo: again } = { undo: studio.use((s) => s.undo), redo: studio.use((s) => s.redo) };
  const [others, setOthers] = useState<Shelf[]>([]);
  const settings = () => view.set({ tab: 'film', hidden: { ...view.get().hidden, inspector: false } });
  return (
    <header className="topbar" data-mac={isMac || undefined}>
      <button type="button" className="button mark" aria-label="All films" title="All films" onClick={() => void attempt('close')}><Pegs /></button>
      <Menu label="This film" className="film-name" text={film.name} onOpen={() => void ask('films').then((list) => setOthers(list.filter((f) => f.folder !== folder && !f.missing).slice(0, 7)), () => {})}>
        {others.map((f) => <Item key={f.folder} icon="video" note={inSeconds(f.length)} onClick={() => void attempt('open', { target: f.folder })}>{f.name}</Item>)}
        {others.length > 0 && <hr />}
        <Item icon="layers" onClick={() => void attempt('close')}>All films</Item>
        <Item icon="adjust" onClick={settings}>Film settings</Item>
        <Item icon="folder" onClick={() => window.desktop.showFile(`${folder}/film.json`)}>Show in folder</Item>
        <Item icon="keyboard" note="F1" onClick={() => view.set({ dialog: 'shortcuts' })}>Keyboard shortcuts</Item>
      </Menu>
      <button type="button" className="button quiet facts" title="Film settings" onClick={settings}><span>{film.width} × {film.height}</span><span>{Number(film.fps.toFixed(3))} fps</span><span>{inSeconds(film.length)}</span></button>
      <i className="rule" />
      <Button icon="undo" label={back ? `Undo: ${back}` : 'Nothing to undo'} hint={back ? 'Ctrl Z' : undefined} disabled={!back} onClick={undo} />
      <Button icon="redo" label={again ? `Redo: ${again}` : 'Nothing to redo'} hint={again ? 'Ctrl Shift Z' : undefined} disabled={!again} onClick={redo} />
      {offer && <><i className="rule" /><Button className="offered" icon="agent" title="Open that film" onClick={() => void attempt('open', { target: offer.folder })}>{offer.text}. <b>Show</b></Button></>}
      <span className="grow" />
      <People />
      <ExportButton />
      {!isMac && <i className="rule" />}
      <WindowButtons />
    </header>
  );
}

function People() {
  const people = studio.use((s) => s.people);
  if (!people.length) return <Button className="quiet" icon="link" onClick={() => view.set({ dialog: 'connect' })}>Connect an agent</Button>;
  return <span className="people" role="status">{people.slice(0, 3).map((p) => <span key={p.id} className="guest" data-busy={p.doing ? true : undefined} title={p.doing ? `${p.name} is ${p.doing}` : p.waiting ? `${p.name} waits for you` : p.name}><Icon name="agent" /><b>{p.name}</b><small>{p.doing ?? (p.waiting ? 'waits for you' : '')}</small></span>)}</span>;
}

function ExportButton() {
  const job = studio.use((s) => s.jobs.find((j) => j.state === 'running') ?? s.jobs.find((j) => j.state === 'waiting') ?? null);
  if (!job) return <Button look="main" icon="export" onClick={() => view.set({ dialog: 'export' })}>Export</Button>;
  const share = job.total ? job.done / job.total : 0;
  return <Menu label={`${job.title}: ${job.text}`} side="end" className="exporting" text={<><i style={{ width: `${share * 100}%` }} /><span>{job.state === 'waiting' ? 'Waiting…' : `${Math.round(share * 100)}%`}</span></>}><p className="quiet hint">{job.title}<br />{job.text}</p><Item icon="close" onClick={() => void attempt('stopExport', { id: job.id })}>Stop</Item><Item icon="export" onClick={() => view.set({ dialog: 'export' })}>Export another file…</Item></Menu>;
}
