import { useEffect, useRef, useState } from 'react';
import { perform, remote, ui } from './client.ts';
import { IconButton } from './controls.tsx';
import { Feed } from './feed-view.tsx';
import { ms, shortName } from './format.ts';
import * as Icon from './icons.tsx';
import { player, usePlayhead } from './player.ts';
import { SelectionCard } from './selection.tsx';

export function Panel() {
  return (
    <aside className="panel" aria-label="Conversation">
      <SelectionCard />
      <Feed />
      <Waiting />
      <Composer />
    </aside>
  );
}

function Waiting() {
  const waiting = remote.use((s) => s.state!.agents.find((a) => a.waiting)?.name);
  if (!waiting) return null;
  return (
    <div className="waiting" role="status">
      <span><b>{waiting}</b> is waiting for you</span>
      <button type="button" className="outlined" onClick={() => void perform('carryOn')}>Carry on</button>
    </div>
  );
}

/** Notes carry the moment and the element they are about, unless told not to. */
function Composer() {
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  /** null follows the playhead, except at the very start, where a note is more likely about everything. */
  const [pinTime, setPinTime] = useState<boolean | null>(null);
  const [pinElement, setPinElement] = useState(true);
  const us = usePlayhead();
  const selector = ui.use((s) => s.selected?.selector);
  const replyTo = ui.use((s) => s.replyTo);
  const connected = remote.use((s) => s.state!.agents.length > 0);
  const start = remote.use((s) => s.state!.range.fromUs);
  const timed = pinTime ?? us > start;

  useEffect(() => { setPinElement(true); }, [selector]);
  useEffect(() => {
    const area = field.current!;
    area.style.height = 'auto';
    area.style.height = `${Math.min(140, area.scrollHeight)}px`;
  }, [text]);

  const send = async () => {
    const words = text.trim();
    if (!words) return;
    setText('');
    const sent = await perform('note', { text: words, ...(replyTo !== null ? { replyTo } : { ...(timed && { atUs: us }), ...(pinElement && selector && { selector }) }) });
    if (sent) { ui.set({ replyTo: null }); setPinTime(null); } else setText(words);
  };

  return (
    <form className="composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <div className="chips">
        {replyTo !== null ? (
          <span className="chip"><Icon.Reply />Replying to #{replyTo}<IconButton label="Do not reply" onClick={() => ui.set({ replyTo: null })}><Icon.Close /></IconButton></span>
        ) : (
          <>
            <button type="button" className="chip" aria-pressed={timed} title={timed ? 'Attached to this moment' : 'Not attached to a moment'} onClick={() => setPinTime(!timed)}><Icon.Clock />{ms(us)} ms</button>
            {selector && <button type="button" className="chip mono" aria-pressed={pinElement} title={pinElement ? `Attached to ${selector}` : 'Not attached to an element'} onClick={() => setPinElement(!pinElement)}><Icon.Element />{shortName(selector)}</button>}
          </>
        )}
      </div>
      <div className="write">
        <textarea id="composer" ref={field} rows={1} aria-label="Write a note" placeholder={replyTo !== null ? 'Reply' : 'Write a note'} value={text}
          onFocus={() => player.pause()} onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); }
            if (event.key === 'Escape') { ui.set({ replyTo: null }); event.currentTarget.blur(); }
          }} />
        <button type="submit" className="send" aria-label="Send" title="Send (Enter)" disabled={!text.trim()}><Icon.Send /></button>
      </div>
      {!connected && <p className="soft">No agent is connected. Notes are kept until one is. <button type="button" className="link" onClick={() => ui.set({ dialog: 'connect' })}>Connect one</button></p>}
    </form>
  );
}
