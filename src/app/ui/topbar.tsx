import { useEffect, useRef, useState } from 'react';
import { perform, remote, ui } from './client.ts';
import { IconButton } from './controls.tsx';
import { prettyAddress, shortAddress } from './format.ts';
import { Button } from './film/bits.tsx';
import { shell, WindowButtons } from './film/top.tsx';
import * as Icon from './icons.tsx';

export const DEFAULTS = { width: 1280, height: 720, fps: 60 };
const SIZES = [['Laptop', 1280, 720], ['Full HD', 1920, 1080], ['Tablet', 820, 1180], ['Phone', 390, 844]] as const;

export function openPage(address: string, change: Partial<typeof DEFAULTS> = {}): Promise<boolean> {
  const { width, height, fps } = { ...(remote.get().state?.page ?? DEFAULTS), ...change };
  return perform('open', { address, width, height, fps });
}

export async function openFile() {
  const file = await window.desktop.chooseFile();
  if (file) void openPage(file);
}

export function TopBar() {
  const page = remote.use((s) => s.state!.page);
  const busy = remote.use((s) => s.state!.busy);
  return (
    <header className="topbar">
      <span className="studio"><Button className="quiet" icon="video" title="Back to the films" onClick={() => shell.set({ place: 'films' })}>Films</Button></span>
      {page && (
        <>
          <Address url={page.url} />
          <IconButton label="Open a file" hint="Ctrl+O" onClick={() => void openFile()}><Icon.Folder /></IconButton>
          <IconButton label="Load the page again" hint="Ctrl+R" onClick={() => void perform('reload')}><Icon.Reload /></IconButton>
          <PageSize {...page} />
        </>
      )}
      {busy && page && <span className="busy">{busy}</span>}
      <span className="space" />
      <People />
      <span className="studio"><WindowButtons /></span>
    </header>
  );
}

function Address({ url }: { url: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (editing) field.current!.select(); }, [editing]);
  return (
    <form className="address" onSubmit={(event) => {
      event.preventDefault();
      if (draft?.trim()) void openPage(draft).then((opened) => { if (opened) setDraft(null); });
      (document.activeElement as HTMLElement | null)?.blur();
    }}>
      <input id="address" ref={field} aria-label="Page address or file" title={prettyAddress(url)} spellCheck={false} value={draft ?? (editing ? prettyAddress(url) : shortAddress(url))}
        onFocus={() => setEditing(true)} onBlur={() => setEditing(false)} onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Escape') { setDraft(null); event.currentTarget.blur(); } }} />
    </form>
  );
}

function PageSize({ url, width, height, fps }: { url: string; width: number; height: number; fps: number }) {
  const popover = useRef<HTMLFormElement>(null);
  const [size, setSize] = useState({ width, height, fps });
  useEffect(() => setSize({ width, height, fps }), [width, height, fps]);
  const apply = (next: typeof size) => {
    popover.current!.hidePopover();
    if (next.width !== width || next.height !== height || next.fps !== fps) void openPage(url, next);
  };
  const field = (name: keyof typeof size, label: string, min: number, max: number) => (
    <label>{label}<input type="number" required min={min} max={max} value={size[name] || ''} onChange={(event) => setSize({ ...size, [name]: Number(event.target.value) })} /></label>
  );
  return (
    <>
      <button type="button" className="quiet size" popoverTarget="page-size" title="Page size and frame rate">{width} × {height}, {fps} fps</button>
      <form id="page-size" popover="auto" ref={popover} onSubmit={(event) => { event.preventDefault(); apply(size); }}>
        <div className="presets">{SIZES.map(([name, w, h]) => <button key={name} type="button" className="outlined" onClick={() => apply({ ...size, width: w, height: h })}>{name}</button>)}</div>
        <div className="fields">{field('width', 'Width', 100, 3840)}{field('height', 'Height', 100, 3840)}{field('fps', 'Frames per second', 1, 1000)}</div>
        <p className="soft">Page scripts get a frame this often. CSS motion is exact at any time.</p>
        <button type="submit" className="accept">Use this size</button>
      </form>
    </>
  );
}

function People() {
  const agents = remote.use((s) => s.state!.agents);
  return (
    <div className="people">
      {agents.map((a) => <span key={a.id} className="person ai" title={a.doing ? `${a.name} is ${a.doing}` : a.name}><i data-busy={!!a.doing || undefined} /><b>{a.name}</b>{(a.doing ?? (a.waiting ? 'waiting for you' : null)) && <span>{a.doing ?? 'waiting for you'}</span>}</span>)}
      {!agents.length && <button type="button" className="quiet" onClick={() => ui.set({ dialog: 'connect' })}>Connect an agent</button>}
    </div>
  );
}
