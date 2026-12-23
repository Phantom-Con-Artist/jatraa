import { useEffect, useState } from 'react';
import type { Action } from '../../capture.ts';
import { call, ui } from './client.ts';
import { Dialog, TimeField } from './controls.tsx';
import { SheetImage } from './feed-view.tsx';
import * as Icon from './icons.tsx';
import { player } from './player.ts';

export function Dialogs() {
  const dialog = ui.use((s) => s.dialog);
  const sheet = ui.use((s) => s.sheet);
  const close = () => ui.set({ dialog: null });
  if (sheet !== null) return <Dialog title="What the agent looked at" wide onClose={() => ui.set({ sheet: null })}><SheetImage id={sheet} full /></Dialog>;
  if (dialog === 'connect') return <Connect onClose={close} />;
  if (dialog === 'shortcuts') return <Shortcuts onClose={close} />;
  if (dialog === 'action') return <AddAction onClose={close} />;
  return null;
}

const quote = (word: string) => (/^[\w./:@=-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);

function Connect({ onClose }: { onClose: () => void }) {
  const [setup, setSetup] = useState<Awaited<ReturnType<typeof window.desktop.agentSetup>>>();
  useEffect(() => { void window.desktop.agentSetup().then(setSetup); }, []);
  if (!setup) return null;
  const { command, args, env } = setup;
  const variables = Object.entries(env);
  // The name comes first, or it would be read as one more variable.
  const claude = ['claude mcp add --scope user jatraa', ...variables.map(([k, v]) => `-e ${k}=${quote(v)}`), '--', ...[command, ...args].map(quote)].join(' ');
  const json = JSON.stringify({ mcpServers: { jatraa: { command, args, ...(variables.length && { env }) } } }, null, 2);
  return (
    <Dialog title="Connect an agent" onClose={onClose}>
      <p>Any agent that speaks MCP can join. It sees this page, your notes and your changes, and what it proposes waits here for your decision.</p>
      <h3>Claude Code</h3>
      <p>Run this once in a terminal, then start a new session.</p>
      <Copyable text={claude} />
      <h3>Other agents</h3>
      <p>Add this to the agent’s MCP settings.</p>
      <Copyable text={json} />
      <p className="soft">An agent hears from you whenever it uses Jatraa. Ask it to wait for you when you want it to stay around.</p>
    </Dialog>
  );
}

function Copyable({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copyable">
      <pre>{text}</pre>
      <button type="button" className="outlined" onClick={() => void window.desktop.copy(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? <><Icon.Check />Copied</> : 'Copy'}</button>
    </div>
  );
}

const KEYS: Array<[string, string]> = [
  ['Space', 'Play or pause'], ['← →', 'One frame back or forward'], ['Shift ← →', 'Ten frames'], ['Home End', 'Start or end of the range'],
  ['B', 'Switch between the two versions'], ['S', 'Switch between page and contact sheet'], ['N', 'Write a note'],
  ['+ −', 'Zoom the timeline'], ['0', 'Show the whole range'], ['Ctrl + wheel', 'Zoom the timeline around the pointer'], ['Shift + wheel', 'Move along the timeline'],
  ['Alt while dragging', 'Finer steps, without snapping'], ['Ctrl Z', 'Undo'], ['Ctrl Shift Z', 'Redo'], ['Ctrl L', 'Open an address'], ['Ctrl O', 'Open a file'], ['Ctrl R', 'Load the page again'], ['Esc', 'Clear the selection'],
];

function Shortcuts({ onClose }: { onClose: () => void }) {
  return <Dialog title="Keyboard shortcuts" onClose={onClose}><dl className="keys">{KEYS.map(([keys, what]) => <div key={keys}><dt>{keys}</dt><dd>{what}</dd></div>)}</dl></Dialog>;
}

const KINDS: Array<[Action['type'], string]> = [['click', 'Click'], ['hover', 'Point at'], ['type', 'Type'], ['press', 'Press a key'], ['scroll', 'Scroll']];

/** Something for the page to react to, repeated each time it plays. */
function AddAction({ onClose }: { onClose: () => void }) {
  const [type, setType] = useState<Action['type']>('click');
  const [selector, setSelector] = useState(ui.get().selected?.selector ?? '');
  const [value, setValue] = useState('');
  const [atUs, setAtUs] = useState(player.atUs);
  const [trying, setTrying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pointed = type === 'click' || type === 'hover' || type === 'type';
  const ready = (!pointed || selector.trim()) && (type === 'click' || type === 'hover' || value.trim() !== '') && (type !== 'scroll' || Number.isFinite(Number(value)));

  const add = async () => {
    const action: Action = type === 'press' ? { type, key: value.trim() } : type === 'scroll' ? { type, y: Number(value) } : type === 'type' ? { type, selector: selector.trim(), text: value } : { type, selector: selector.trim() };
    setTrying(true);
    setProblem(null);
    await call('act', { action, atUs }).then(onClose, (error: Error) => { setProblem(error.message); setTrying(false); });
  };
  return (
    <Dialog title="Add an action" onClose={onClose}>
      <p>The page does this every time it plays. To click something you can see, the click tool above the page is quicker.</p>
      <form className="action" onSubmit={(event) => { event.preventDefault(); void add(); }}>
        <label>Do<select value={type} onChange={(event) => { setType(event.target.value as Action['type']); setValue(''); }}>{KINDS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></label>
        {pointed && <label>Element<input className="mono" value={selector} placeholder="#button" spellCheck={false} onChange={(event) => setSelector(event.target.value)} /></label>}
        {type === 'type' && <label>Text<input value={value} onChange={(event) => setValue(event.target.value)} /></label>}
        {type === 'press' && <label>Key<input value={value} placeholder="Enter" onChange={(event) => setValue(event.target.value)} /></label>}
        {type === 'scroll' && <label>Down to, in pixels<input value={value} inputMode="numeric" placeholder="800" onChange={(event) => setValue(event.target.value)} /></label>}
        <label>At, in milliseconds<TimeField us={atUs} label="When" onCommit={setAtUs} /></label>
        {problem && <p role="alert" className="bad">{problem}</p>}
        <button type="submit" className="accept" disabled={!ready || trying}>{trying ? 'Trying it…' : 'Add'}</button>
      </form>
    </Dialog>
  );
}
