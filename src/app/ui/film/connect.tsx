import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { clients, FIRST_WORDS, type Client, type Setup } from '../../../connect.ts';
import { Button, Icon } from './bits.tsx';
import { Choice } from './fields.tsx';
import { studio } from './store.ts';

/** Every program that agents run in, with what to paste for it. The one chosen last comes first the next time. */
function useClients(): { all: Client[]; one: Client; choose(id: string): void } | null {
  const [setup, setSetup] = useState<Setup>();
  const [id, setId] = useState(() => localStorage.getItem('agent') ?? 'claude');
  useEffect(() => { void window.desktop.agentSetup().then(setSetup); }, []);
  const all = useMemo(() => (setup ? clients(setup, { windows: window.desktop.platform === 'win32' }) : null), [setup]);
  if (!all) return null;
  return { all, one: all.find((c) => c.id === id) ?? all[0]!, choose: (next) => { setId(next); localStorage.setItem('agent', next); } };
}

/** How an agent gets in: which one, what to paste, what to say. */
export function Connect() {
  const people = studio.use((s) => s.people);
  const known = useClients();
  if (!known) return null;
  const { all, one, choose } = known;
  const step = (event: KeyboardEvent) => {
    const by = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const next = all[(all.indexOf(one) + by + all.length) % all.length]!;
    choose(next.id);
    document.getElementById(`client-${next.id}`)?.focus();
  };
  return (
    <div className="connect">
      <div className="clients" role="tablist" aria-label="Your agent" aria-orientation="vertical" onKeyDown={step}>
        {all.map((c) => <button key={c.id} id={`client-${c.id}`} type="button" role="tab" aria-selected={c === one} tabIndex={c === one ? 0 : -1} onClick={() => choose(c.id)}>{c.name}</button>)}
      </div>
      <div role="tabpanel" aria-labelledby={`client-${one.id}`}>
        <h3>1. Let {one.id === 'other' ? 'it' : one.name} in</h3>
        <p>{one.where}</p>
        <Copyable key={one.id} text={one.text} />
        <h3>2. Ask for a film</h3>
        <p>In your own words, or with these.</p>
        <Copyable text={FIRST_WORDS} />
        <p className="joined" role="status" data-on={people.length > 0 || undefined}><Icon name={people.length ? 'check' : 'agent'} />{people.length ? `${people.map((p) => p.name).join(', ')} ${people.length === 1 ? 'is' : 'are'} here.` : 'The agent shows up here as soon as its session begins. It works in the open: every step can be seen, changed and taken back.'}</p>
      </div>
    </div>
  );
}

/** The same in little, for the start screen. */
export function ConnectShort() {
  const known = useClients();
  if (!known) return null;
  const { all, one, choose } = known;
  return (
    <>
      <div className="property"><label>agent</label><Choice label="Agent" value={one.id} options={all.map((c) => [c.id, c.name] as [string, string])} onSet={choose} /></div>
      <p className="quiet">{one.where}</p>
      <Copyable key={one.id} text={one.text} />
    </>
  );
}

function Copyable({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="copyable"><pre>{text}</pre><Button look="line" icon={copied ? 'check' : 'copy'} onClick={() => void window.desktop.copy(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? 'Copied' : 'Copy'}</Button></div>;
}
