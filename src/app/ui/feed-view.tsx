import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { describePatch, type Activity, type Change, type Item, type Note, type Pin, type Question } from '../../feed.ts';
import { call, perform, remote, ui } from './client.ts';
import { ago, ms, shortName } from './format.ts';
import * as Icon from './icons.tsx';
import { differences } from './model.ts';
import { player } from './player.ts';

/** Everything said, proposed and decided, oldest first. */
export function Feed() {
  const items = remote.use((s) => s.state!.items);
  const focused = ui.use((s) => s.focusItem);
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const last = items.at(-1);

  useLayoutEffect(() => { if (atEnd.current) list.current!.scrollTop = list.current!.scrollHeight; }, [items.length, last]);
  useEffect(() => {
    if (focused === null) return;
    const entry = list.current!.querySelector(`[data-item="${focused}"]`);
    entry?.scrollIntoView({ block: 'center' });
    const timer = setTimeout(() => ui.set({ focusItem: null }), 1600);
    return () => clearTimeout(timer);
  }, [focused]);

  const pending = items.filter((i) => i.type === 'change' && i.status === 'pending');
  const groups: Array<Exclude<Item, Activity> | Activity[]> = [];
  for (const item of items) {
    const before = groups.at(-1);
    if (item.type !== 'activity') groups.push(item);
    else if (Array.isArray(before)) before.push(item);
    else groups.push([item]);
  }

  return (
    <div className="feed" ref={list} onScroll={({ currentTarget: el }) => { atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
      {!items.length && (
        <div className="hint">
          <h2>Nothing written yet</h2>
          <p>Point at something in the page and write what should change. Drag a bar in the timeline to change its timing yourself. Proposals and questions from agents show up here.</p>
        </div>
      )}
      {groups.map((group) => (Array.isArray(group)
        ? <Steps key={group[0]!.id} steps={group} />
        : <Entry key={group.id} item={group} />))}
      {pending.length > 1 && (
        <div className="all">
          <span>{pending.length} proposals are waiting</span>
          <button type="button" className="accept" onClick={() => void (async () => { for (const { id } of pending) await perform('decide', { id, accept: true }); })()}>Accept all</button>
        </div>
      )}
    </div>
  );
}

function Entry({ item }: { item: Exclude<Item, Activity> }) {
  const focused = ui.use((s) => s.focusItem === item.id);
  const quiet = item.type === 'note' ? item.done : item.type === 'change' ? !['pending', 'accepted'].includes(item.status) : item.answer !== undefined;
  return (
    <article className="entry" data-item={item.id} data-focused={focused || undefined} data-quiet={quiet || undefined}>
      <span className={`number ${item.by}`} title={`${item.by === 'human' ? 'You' : 'An agent'}, ${ago(item.at)}`}>#{item.id}</span>
      <div className="content">
        {item.type === 'note' ? <NoteBody note={item} /> : item.type === 'change' ? <ChangeBody change={item} /> : <QuestionBody question={item} />}
      </div>
    </article>
  );
}

function PinChips({ atUs, selector }: Pin) {
  if (atUs === undefined && !selector) return null;
  return (
    <div className="chips">
      {atUs !== undefined && <button type="button" className="chip" title="Go there" onClick={() => { player.pause(); player.seek(atUs); }}><Icon.Clock />{ms(atUs)} ms</button>}
      {selector && <button type="button" className="chip mono" title={selector} onClick={() => ui.set({ selected: { selector } })}><Icon.Element />{shortName(selector)}</button>}
    </div>
  );
}

function NoteBody({ note }: { note: Note }) {
  return (
    <>
      {note.replyTo !== undefined && <button type="button" className="reply-to" onClick={() => ui.set({ focusItem: note.replyTo! })}><Icon.Reply />Reply to #{note.replyTo}</button>}
      <PinChips {...note} />
      <p>{note.wish && <b>Request: </b>}{note.text}</p>
      <footer>
        {note.done ? <span><Icon.Check />Done</span> : note.by === 'human' && <span>{note.seen ? 'Seen by an agent' : 'Not seen yet'}</span>}
        <button type="button" onClick={() => { ui.set({ replyTo: note.id }); document.getElementById('composer')?.focus(); }}>Reply</button>
        <button type="button" onClick={() => void perform('setDone', { id: note.id, done: !note.done })}>{note.done ? 'Open again' : 'Done'}</button>
        {note.by === 'human' && !note.done && <button type="button" onClick={() => void perform('remove', { id: note.id })}>Remove</button>}
      </footer>
    </>
  );
}

const STATUS: Record<Change['status'], string> = { pending: 'Proposal', accepted: 'Accepted', rejected: 'Rejected', withdrawn: 'Taken back', applied: 'In the source' };

function ChangeBody({ change }: { change: Change }) {
  const [reason, setReason] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const { id, patch, status, why, effect, by } = change;
  const decide = (accept: boolean) => void perform('decide', { id, accept, ...(reason?.trim() && { reason: reason.trim() }) });
  const reject = (event: FormEvent) => { event.preventDefault(); decide(false); };

  return (
    <>
      <p className="status">{status === 'accepted' && by === 'human' ? 'Your change' : STATUS[status]}{status === 'accepted' && <span>, not in the source yet</span>}</p>
      {why && <p>{why}</p>}
      {patch.selector && <PinChips selector={patch.selector} />}
      {status === 'pending' && effect.length ? <ul className="effect">{effect.slice(0, 8).map((line) => <li key={line}>{line.startsWith(`${patch.selector} `) ? line.slice(patch.selector!.length + 1) : line}</li>)}{effect.length > 8 && <li>and {effect.length - 8} more</li>}</ul>
        : <p className="patch">{describePatch({ ...patch, selector: undefined })}</p>}
      {status === 'rejected' && change.reason && <p className="soft">“{change.reason}”</p>}
      {status === 'pending' && (reason === null ? (
        <footer>
          <button type="button" className="accept" onClick={() => decide(true)}>Accept</button>
          <button type="button" className="outlined" onClick={() => setReason('')}>Reject</button>
          <button type="button" className="outlined" onClick={() => playProposal()}><Icon.Play />Play it</button>
        </footer>
      ) : (
        <form className="reason" onSubmit={reject}>
          <input autoFocus aria-label="Reason" placeholder="Why not? (optional)" value={reason} onChange={(event) => setReason(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setReason(null); } }} />
          <button type="submit" className="outlined">Reject</button>
        </form>
      ))}
      {status === 'accepted' && (
        <footer>
          <button type="button" disabled={checking} title="Loads the source without this change and checks that the motion is the same" onClick={() => { setChecking(true); void perform('applied', { id }).then(() => setChecking(false)); }}>{checking ? 'Checking…' : 'Check the source'}</button>
          <button type="button" onClick={() => void perform('remove', { id })}>Remove</button>
        </footer>
      )}
    </>
  );
}

/** Shows the proposed version and plays it from just before the first thing that differs. */
function playProposal() {
  ui.set({ view: 'proposed', mode: 'stage' });
  const { films, shown } = remote.get();
  const [now, then] = [films[shown.current ?? '']?.timeline, films[shown.proposed ?? '']?.timeline];
  const starts = now && then ? [...differences(now, then).values()].map((d) => Math.min(d.before?.startUs ?? Infinity, d.after?.startUs ?? Infinity)) : [];
  player.pause();
  player.seek(starts.length ? Math.min(...starts) - 100_000 : player.range.fromUs);
  player.play();
}

function QuestionBody({ question }: { question: Question }) {
  const [text, setText] = useState('');
  const answer = (value: string) => { if (value.trim()) void perform('answer', { id: question.id, text: value.trim() }); };
  return (
    <>
      <p>{question.text}</p>
      {question.answer !== undefined ? <p className="answer"><Icon.Check />{question.answer}</p> : (
        <>
          {question.options.length > 0 && <div className="options">{question.options.map((o) => <button key={o} type="button" className="outlined" onClick={() => answer(o)}>{o}</button>)}</div>}
          <form className="reason" onSubmit={(event) => { event.preventDefault(); answer(text); }}>
            <input aria-label="Your answer" placeholder={question.options.length ? 'Or in your own words' : 'Your answer'} value={text} onChange={(event) => setText(event.target.value)} />
            <button type="submit" className="outlined" disabled={!text.trim()}>Answer</button>
          </form>
        </>
      )}
    </>
  );
}

const SHOWN_STEPS = 3;

/** What agents did and what happened to the page, told briefly. */
function Steps({ steps }: { steps: Activity[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? steps : steps.slice(-SHOWN_STEPS);
  return (
    <div className="steps">
      {shown.length < steps.length && <button type="button" className="more" onClick={() => setAll(true)}>Show {steps.length - shown.length} earlier</button>}
      {shown.map((step) => <Step key={step.id} step={step} />)}
    </div>
  );
}

function Step({ step }: { step: Activity }): ReactNode {
  return (
    <div className={`step ${step.by}`} data-item={step.id} title={ago(step.at)}>
      <i />
      <div>
        <span>{step.text}</span>
        {step.details && <ul className="effect">{step.details.slice(0, 6).map((d) => <li key={d}>{d}</li>)}{step.details.length > 6 && <li>and {step.details.length - 6} more</li>}</ul>}
        {step.sheet && <SheetImage id={step.id} />}
      </div>
    </div>
  );
}

/** A contact sheet an agent looked at. Older ones are not kept. */
export function SheetImage({ id, full = false }: { id: number; full?: boolean }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let made: string | undefined;
    let wanted = true;
    void call('sheet', { id }).then((data) => {
      if (!data || !wanted) return;
      made = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: 'image/png' }));
      setUrl(made);
    }, () => {});
    return () => { wanted = false; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  if (!url) return null;
  if (full) return <img className="sheet-full" src={url} alt="Contact sheet the agent looked at" />;
  return <button type="button" className="sheet-thumb" aria-label="Look at the same frames" onClick={() => ui.set({ sheet: id })}><img src={url} alt="" /></button>;
}
