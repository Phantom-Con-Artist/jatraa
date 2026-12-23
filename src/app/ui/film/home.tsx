import { useEffect, useMemo, useState } from 'react';
import type { Shelf } from '../../../film/person.ts';
import { Button, Icon, inSeconds, Item, Menu, Pegs } from './bits.tsx';
import { Dialogs } from './dialogs.tsx';
import { Choice } from './fields.tsx';
import { RATES, SIZES } from './film-panel.tsx';
import { attempt, studio } from './store.ts';
import { isMac, shell, useShelf, WindowButtons } from './top.tsx';

/** Nothing is open: begin a film, or go on with one. */
export function Home() {
  const films = useShelf();
  const offer = studio.use((s) => s.offer);
  const fetching = studio.use((s) => s.fetching);
  return (
    <div className="studio home">
      <header className="topbar" data-mac={isMac || undefined}><span className="mark"><Pegs /></span><b>Jatraa</b><span className="grow" /><Button className="quiet" icon="page" onClick={() => shell.set({ place: 'pages' })}>Look into a web page</Button>{!isMac && <i className="rule" />}<WindowButtons /></header>
      <div className="library">
        <div className="begin">
          <NewFilm />
          <section><h2>Work with an agent</h2><p>An agent makes the film with you: every layer, key and frame shows up here as it is made.</p><Connect short /></section>
        </div>
        <section className="recent">
          <header><h2>Films</h2><Button look="line" icon="folder" onClick={() => void window.desktop.chooseFolder('Open a film folder').then((target) => { if (target) void attempt('open', { target }); })}>Open a folder…</Button></header>
          {offer && <p className="offer"><Icon name="agent" /><span>{offer.text}</span><Button look="line" onClick={() => void attempt('open', { target: offer.folder })}>Open it</Button></p>}
          {fetching !== null && <p className="quiet">Getting the renderer ready, {Math.round(fetching * 100)}%. This happens once.</p>}
          {films && !films.length && <p className="quiet">The films you make are listed here.</p>}
          <div className="posters">{films?.map((f) => <Poster key={f.folder} film={f} />)}</div>
        </section>
      </div>
      <Dialogs />
    </div>
  );
}

function NewFilm() {
  const [name, setName] = useState('');
  const [size, setSize] = useState(SIZES[0]![0]);
  const [seconds, setSeconds] = useState('12');
  const [fps, setFps] = useState('30');
  const [busy, setBusy] = useState(false);
  const make = async () => {
    const [, width, height] = SIZES.find(([n]) => n === size)!;
    const length = Math.max(0.1, Number(seconds.replace(',', '.')) || 12) * 1000;
    setBusy(true);
    await attempt('make', { name: name.trim() || 'Untitled film', width, height, fps: Number(fps), length });
    setBusy(false);
  };
  return (
    <form onSubmit={(event) => { event.preventDefault(); void make(); }}>
      <h2>New film</h2>
      <div className="property"><label htmlFor="film-name">name</label><span className="value"><input id="film-name" autoFocus placeholder="Untitled film" value={name} onChange={(event) => setName(event.target.value)} /></span></div>
      <div className="property"><label>format</label><Choice label="Format" value={size} options={SIZES.map(([n, w, h]) => [n, `${n}, ${w} × ${h}`] as [string, string])} onSet={setSize} /></div>
      <div className="property"><label htmlFor="film-length">length</label><span className="value"><input id="film-length" inputMode="decimal" value={seconds} onChange={(event) => setSeconds(event.target.value)} /><small>s</small></span></div>
      <div className="property"><label>frame rate</label><Choice label="Frame rate" value={fps} options={RATES.map((r) => [String(r), `${r} fps`] as [string, string])} onSet={setFps} /></div>
      <button type="submit" className="button main" disabled={busy}><Icon name="plus" />Create film</button>
    </form>
  );
}

const ago = (time: number): string => {
  const minutes = (Date.now() - time) / 60_000;
  if (minutes < 1) return 'just now';
  const words = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (minutes < 60) return words.format(-Math.round(minutes), 'minute');
  if (minutes < 60 * 24) return words.format(-Math.round(minutes / 60), 'hour');
  return minutes < 60 * 24 * 14 ? words.format(-Math.round(minutes / 60 / 24), 'day') : new Date(time).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
};
function Poster({ film }: { film: Shelf }) {
  const picture = useMemo(() => (film.poster ? URL.createObjectURL(new Blob([film.poster as Uint8Array<ArrayBuffer>])) : null), [film.poster]);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]);
  return (
    <article data-missing={film.missing || undefined}>
      <button type="button" className="poster" disabled={film.missing} onClick={() => void attempt('open', { target: film.folder })}>{picture ? <img src={picture} alt="" /> : <Icon name="video" />}</button>
      <div><b title={film.folder}>{film.name}</b><small>{film.missing ? 'The folder is gone' : `${film.width} × ${film.height}, ${inSeconds(film.length)}, ${ago(film.changed)}`}</small></div>
      <Menu icon="more" label="More" side="end"><Item icon="folder" onClick={() => window.desktop.showFile(`${film.folder}/film.json`)}>Show in folder</Item><Item icon="close" onClick={() => void attempt('forget', { folder: film.folder })}>Take off this list</Item></Menu>
    </article>
  );
}

const quote = (word: string) => (/^[\w./:@=-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);
/** How an agent gets in: one command for Claude Code, and the same as settings for others. */
export function Connect({ short }: { short?: boolean }) {
  const [setup, setSetup] = useState<Awaited<ReturnType<typeof window.desktop.agentSetup>>>();
  useEffect(() => { void window.desktop.agentSetup().then(setSetup); }, []);
  if (!setup) return null;
  const { command, args, env } = setup;
  const variables = Object.entries(env);
  const claude = ['claude mcp add --scope user jatraa', ...variables.map(([k, v]) => `-e ${k}=${quote(v)}`), '--', ...[command, ...args].map(quote)].join(' ');
  if (short) return <><p className="quiet">For Claude Code, run this once in a terminal. Then ask it for a film.</p><Copyable text={claude} /></>;
  return (
    <>
      <p>Any agent that speaks MCP can join. It sees this film and what you do, hears what you ask for, and works in the open: every step shows up at once and can be taken back.</p>
      <h3>Claude Code</h3><p>Run this once in a terminal, then start a new session and ask for a film.</p><Copyable text={claude} />
      <h3>Codex</h3><Copyable text={['codex mcp add jatraa', ...variables.map(([k, v]) => `--env ${k}=${quote(v)}`), '--', ...[command, ...args].map(quote)].join(' ')} />
      <h3>Others</h3><p>Add this to the agent’s MCP settings.</p><Copyable text={JSON.stringify({ mcpServers: { jatraa: { command, args, ...(variables.length ? { env } : {}) } } }, null, 2)} />
    </>
  );
}
function Copyable({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="copyable"><pre>{text}</pre><Button look="line" icon={copied ? 'check' : 'copy'} onClick={() => void window.desktop.copy(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? 'Copied' : 'Copy'}</Button></div>;
}
