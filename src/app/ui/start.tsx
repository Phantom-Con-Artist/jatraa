import { useEffect, useState } from 'react';
import { call, remote } from './client.ts';
import { prettyAddress } from './format.ts';
import * as Icon from './icons.tsx';
import { DEFAULTS, openFile } from './topbar.tsx';

/** What to open, when nothing is. */
export function Start() {
  const [address, setAddress] = useState('');
  const [recent, setRecent] = useState<Awaited<ReturnType<typeof call<'recent'>>>>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = remote.use((s) => s.state!.busy);
  const open = (address: string, { width, height, fps } = DEFAULTS) => {
    setProblem(null);
    call('open', { address, width, height, fps }).catch((error: Error) => setProblem(error.message));
  };
  useEffect(() => { call('recent').then(setRecent, () => {}); }, []);

  return (
    <main className="start">
      <div>
        <h1>Which page moves?</h1>
        <form onSubmit={(event) => { event.preventDefault(); if (address.trim()) open(address); }}>
          <input id="address" autoFocus aria-label="Page address or file" placeholder="localhost:5173, example.com or a file" spellCheck={false} value={address} disabled={!!busy} onChange={(event) => setAddress(event.target.value)} />
          <button type="submit" className="accept" disabled={!!busy || !address.trim()}>Open</button>
        </form>
        <div className="ways">
          <button type="button" className="outlined" disabled={!!busy} onClick={() => void openFile()}><Icon.Folder />Choose a file</button>
          <button type="button" className="outlined" disabled={!!busy} onClick={() => void window.desktop.samplePage().then((path) => open(path))}><Icon.Play />Try the sample</button>
          <span className="soft">or drop an HTML file here</span>
        </div>
        {busy && <p role="status" className="progress">{busy}</p>}
        {problem && <p role="alert" className="bad">{problem}</p>}
        {recent.length > 0 && (
          <section>
            <h2>Recent</h2>
            <ul>{recent.map((page) => <li key={page.url}><button type="button" disabled={!!busy} onClick={() => open(page.url, page)}><span>{prettyAddress(page.url)}</span><span className="soft">{page.width} × {page.height}</span></button></li>)}</ul>
          </section>
        )}
      </div>
    </main>
  );
}
