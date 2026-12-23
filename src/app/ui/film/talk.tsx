import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { About, Entry, Say, Step } from '../../../film/desk.ts';
import type { Film } from '../../../film/format.ts';
import { arrivalOf } from '../../../film/events.ts';
import { Button, Dialog, Icon, inSeconds, Item, kindIcon, Menu, plural } from './bits.tsx';
import { darkroom } from './darkroom.ts';
import { player } from './player.ts';
import { holding, startPointing } from './preview.tsx';
import { rowsOf } from './rows.ts';
import { ask, attempt, findLayer, select, studio, view } from './store.ts';

/** The conversation with the agents and the record of the work, in one stream. */
export function Talk() {
  const log = studio.use((s) => s.log);
  const parts = useMemo(() => gather(log), [log]);
  const stream = useRef<HTMLDivElement>(null);
  const entries = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const last = useRef(0);
  const focus = view.use((s) => s.focus);
  // The latest stays in view, also when a picture arrives after its entry, unless someone has scrolled back.
  useLayoutEffect(() => {
    const follow = new ResizeObserver(() => { if (stuck.current) stream.current!.scrollTop = stream.current!.scrollHeight; });
    follow.observe(entries.current!);
    follow.observe(stream.current!);
    return () => follow.disconnect();
  }, []);
  useEffect(() => {
    if (focus === null) return;
    const entry = stream.current!.querySelector<HTMLElement>(`[data-entry="${focus}"]`);
    if (entry) { entry.scrollIntoView({ block: 'center', behavior: 'smooth' }); entry.animate([{ background: 'var(--peach)' }, { background: 'transparent' }], 1400); }
    view.set({ focus: null });
  }, [focus]);
  return (
    <section className="talk" aria-label="Direction">
      <div className="head"><b>Direction</b><span className="grow" />
        <Menu icon="more" label="More" side="end">
          <Item icon="keep" onClick={() => void attempt('keep', { name: `Version ${log.filter((e) => e.kind === 'point').length + 1}` })}>Keep this version</Item>
          <Item icon="link" onClick={() => view.set({ dialog: 'connect' })}>Connect an agent…</Item>
          <hr />
          <Item on={view.get().follow} onClick={() => view.set({ follow: !view.get().follow })}>Follow the agent’s work</Item>
        </Menu>
        <Button icon="left" label="Hide this side" onClick={() => view.set({ hidden: { ...view.get().hidden, talk: true } })} />
      </div>
      <div className="stream" ref={stream} onScroll={(event) => { const { scrollTop, scrollHeight, clientHeight } = event.currentTarget; if (scrollHeight - scrollTop - clientHeight < 40) stuck.current = true; else if (scrollTop < last.current) stuck.current = false; last.current = scrollTop; }}>
        <div ref={entries}>
          {!parts.length && <Empty />}
          {parts.map((part) => (Array.isArray(part) ? <Steps key={part[0]!.id} steps={part} /> : <One key={part.id} entry={part} log={log} />))}
        </div>
      </div>
      <Composer />
    </section>
  );
}

function Empty() {
  const people = studio.use((s) => s.people);
  return (
    <div className="empty">
      <p>{people.length ? `${people[0]!.name} is here. Say what the film should be, or point at a moment and say what should happen there.` : 'Everything an agent does shows up here, step by step, and each step can be taken back.'}</p>
      {!people.length && <Button look="line" icon="link" onClick={() => view.set({ dialog: 'connect' })}>Connect an agent</Button>}
    </div>
  );
}

/** Steps in a row by the same hand come together. Those made for a request are shown with it. */
function gather(log: Entry[]): Array<Entry | Step[]> {
  const asked = new Set(log.flatMap((e) => (e.kind === 'say' && e.task ? e.steps ?? [] : [])));
  const parts: Array<Entry | Step[]> = [];
  for (const entry of log) {
    if (entry.kind === 'step') {
      if (asked.has(entry.id)) continue;
      const last = parts.at(-1);
      if (Array.isArray(last) && last[0]!.who === entry.who) last.push(entry); else parts.push([entry]);
    } else parts.push(entry);
  }
  return parts;
}

const SHOWN = 4;
function Steps({ steps, all }: { steps: Step[]; all?: boolean }) {
  const [open, setOpen] = useState(false);
  const extra = all || open ? 0 : Math.max(0, steps.length - SHOWN);
  return (
    <div className="steps">
      {steps.length > SHOWN && !all && <button type="button" className="more" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="right" />{open ? 'All steps' : plural(extra, 'earlier step')}</button>}
      {steps.slice(extra).map((s) => <StepLine key={s.id} step={s} />)}
    </div>
  );
}

function StepLine({ step }: { step: Step }) {
  const film = studio.use((s) => s.film!);
  const layer = findLayer(film, step.layers[0]);
  return (
    <div className="step" data-hand={step.agent ? 'agent' : 'person'} data-undone={step.undone || undefined} data-entry={step.id}>
      <button type="button" className="what" title={[step.what, ...step.lines.slice(0, 12)].join('\n')} onClick={() => goTo(film, step)}><Icon name={step.undone ? 'undo' : 'check'} /><span>{step.what}</span></button>
      <aside>
        {!step.undone && <Button icon="compare" label="Hold to see the film before this step" {...holding(() => step.id)} />}
        <Button icon={step.undone ? 'redo' : 'undo'} label={step.undone ? 'Do it again' : 'Take this step back'} onClick={() => void attempt(step.undone ? 'redoStep' : 'undoStep', { id: step.id })} />
      </aside>
      <Icon name={kindIcon(layer)} />
    </div>
  );
}

/** Selects what a step was about, and goes there if it cannot be seen now. */
function goTo(film: Film, step: Step) {
  const ids = step.layers.filter((id) => findLayer(film, id));
  if (!ids.length) return;
  select(ids);
  const row = rowsOf(film, new Set(film.layers.map((l) => l.id))).find((r) => r.key === ids[0]);
  if (row && (player.T < row.start || player.T >= row.end)) { player.pause(); player.seek(arrivalOf(film, ids[0]!) ?? row.start); }
}

const Who = ({ entry: { agent, who } }: { entry: Entry }) => <strong data-hand={agent ? 'agent' : 'person'}><Icon name={agent ? 'agent' : 'person'} />{agent ? who : 'You'}</strong>;

function One({ entry, log }: { entry: Entry; log: Entry[] }) {
  const url = studio.use((s) => s.url);
  const folder = studio.use((s) => s.folder);
  const [large, setLarge] = useState(false);
  if (entry.kind === 'say') return entry.task ? <Request entry={entry} log={log} /> : entry.to !== undefined && log.some((e) => e.id === entry.to && e.kind === 'say' && e.task) ? null : <article data-entry={entry.id}><Who entry={entry} /><p>{entry.text}</p>{entry.about && <Where about={entry.about} />}</article>;
  if (entry.kind === 'ask') return <Question entry={entry} />;
  if (entry.kind === 'look') return entry.picture ? (
    <div className="look-at" data-entry={entry.id}>
      <button type="button" title={`${entry.who} looked at ${entry.text}. Click to see it large`} onClick={() => setLarge(true)}><img src={`${url}picture/${entry.picture}`} alt={entry.text} loading="lazy" onError={(event) => { event.currentTarget.closest('.look-at')!.remove(); }} /></button>
      <small>{entry.text}</small>
      {large && <Dialog title={`What ${entry.who} looked at`} wide onClose={() => setLarge(false)}><img src={`${url}picture/${entry.picture}`} alt={entry.text} /><p className="quiet">{entry.text}</p></Dialog>}
    </div>
  ) : null;
  if (entry.kind === 'file') return <div className="made" data-entry={entry.id}><Icon name="export" /><span title={entry.file}><b>{entry.file.split(/[\\/]/).at(-1)}</b><small>{entry.text}</small></span><Button className="quiet" onClick={() => window.desktop.showFile(entry.file.startsWith('/') || /^[A-Za-z]:/.test(entry.file) ? entry.file : `${folder}/${entry.file}`)}>Show in folder</Button></div>;
  if (entry.kind === 'point') return <div className="made" data-entry={entry.id}><Icon name="keep" /><span>{entry.name}</span><Button className="quiet" onClick={() => void attempt('restore', { id: entry.id })}>Go back to it</Button></div>;
  return null;
}

const STATES = { open: 'Waiting', doing: 'Working', done: 'Done' } as const;
function Request({ entry, log }: { entry: Say; log: Entry[] }) {
  const [saying, setSaying] = useState(false);
  const good = view.use((s) => s.good.has(entry.id));
  const answers = log.filter((e): e is Say => e.kind === 'say' && e.to === entry.id);
  const steps = log.filter((e): e is Step => e.kind === 'step' && !!entry.steps?.includes(e.id));
  const state = entry.task!;
  const waiting = studio.use((s) => s.people.length === 0);
  return (
    <article className="request" data-entry={entry.id} data-state={state}>
      <header><Who entry={entry} /><span className="grow" />{state !== 'done' && <Button className="quiet undo" icon="close" label="Take this request back" onClick={() => void attempt('withdraw', { id: entry.id })} />}<small data-state={state}>#{entry.id} {state === 'doing' && entry.taken ? `${entry.taken} · Working` : state === 'open' && waiting ? 'Waiting for an agent' : STATES[state]}</small></header>
      {entry.about && <Where about={entry.about} />}
      <p>{entry.text}</p>
      {steps.length > 0 && <Steps steps={steps} />}
      {answers.map((a) => <div key={a.id} className="answer"><Who entry={a} /><p>{a.text}</p></div>)}
      {state === 'done' && <Proof entry={entry} steps={steps} />}
      {state === 'done' && !good && (
        <div className="verdict">
          <Button look="line" icon="check" onClick={() => view.set({ good: new Set([...view.get().good, entry.id]) })}>Good</Button>
          <Button look="line" onClick={() => setSaying(!saying)} aria-expanded={saying}>Not yet…</Button>
          {saying && <form onSubmit={(event) => { event.preventDefault(); const text = new FormData(event.currentTarget).get('why') as string; void attempt('reopen', { id: entry.id, text: text.trim() || undefined }).then(() => setSaying(false)); }}><input name="why" autoFocus placeholder="What is still missing?" aria-label="What is still missing?" /><Button look="main" icon="send" label="Send" onClick={(event) => event.currentTarget.form!.requestSubmit()} /></form>}
        </div>
      )}
    </article>
  );
}

/** The moment a request was about, before and after. Holding the picture switches. */
function Proof({ entry, steps }: { entry: Say; steps: Step[] }) {
  const film = studio.use((s) => s.film!);
  const first = steps.find((s) => !s.undone);
  const [before, setBefore] = useState<Film | null>(null);
  const [held, setHeld] = useState(false);
  const T = Math.min(film.length - 1, entry.about?.until !== undefined ? (entry.about.T! + entry.about.until) / 2 : entry.about?.T ?? player.shown);
  useEffect(() => { if (first) void ask('before', { id: first.id }).then(setBefore, () => {}); }, [first?.id]);
  if (!first) return null;
  return <button type="button" className="proof" title="Hold to see it before" onPointerDown={() => setHeld(true)} onPointerUp={() => setHeld(false)} onPointerLeave={() => setHeld(false)} onKeyDown={(event) => { if (event.key === ' ') setHeld(true); }} onKeyUp={() => setHeld(false)} onClick={() => { player.pause(); player.seek(T); }}><Shot film={held && before ? before : film} T={T} width={272} region={entry.about?.region} /><em>{held ? 'Before' : 'After'}</em></button>;
}

/** One moment of a film as a small picture. */
export function Shot({ film, T, width, region, rank = 2 }: { film: Film; T: number; width: number; region?: [number, number, number, number]; rank?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const height = (width * film.height) / film.width;
  useEffect(() => darkroom.order({ film, T, height: Math.round(height * window.devicePixelRatio), rank: rank * 1000, done: (picture) => {
    const element = canvas.current;
    if (!element) return;
    element.width = picture.width;
    element.height = picture.height;
    element.getContext('2d')!.putImageData(picture, 0, 0);
  } }), [film, T, height]);
  return <span className="shot" style={{ aspectRatio: `${film.width} / ${film.height}` }}><canvas ref={canvas} />{region && <i style={{ left: `${(region[0] / film.width + 0.5) * 100}%`, top: `${(region[1] / film.height + 0.5) * 100}%`, width: `${(region[2] / film.width) * 100}%`, height: `${(region[3] / film.height) * 100}%` }} />}</span>;
}

/** What someone pointed at, as words one can click. */
function Where({ about }: { about: About }) {
  const go = () => { if (about.T !== undefined) { player.pause(); player.seek(about.T); } if (about.layers?.length) select(about.layers.filter((id) => findLayer(studio.get().film, id))); };
  return <button type="button" className="where" onClick={go} title="Go there"><Icon name="pin" />{about.T !== undefined && <span>{about.until !== undefined ? `${inSeconds(about.T)} to ${inSeconds(about.until)}` : inSeconds(about.T)}</span>}{about.layers?.length ? <span>{about.layers.join(', ')}</span> : null}{about.region && <span>an area</span>}{about.path && <span>a line</span>}</button>;
}

function Question({ entry }: { entry: Extract<Entry, { kind: 'ask' }> }) {
  const [own, setOwn] = useState(false);
  const answer = (text: string) => void attempt('answer', { id: entry.id, text });
  return (
    <article className="question" data-entry={entry.id} data-open={entry.answer === undefined || undefined}>
      <Who entry={entry} />
      <p>{entry.text}</p>
      {entry.answer !== undefined ? <p className="said"><Icon name="person" />{entry.answer}</p> : (
        <div className="verdict">
          {entry.options.map((o) => <Button key={o} look="line" onClick={() => answer(o)}>{o}</Button>)}
          {!own && <Button className="quiet" onClick={() => setOwn(true)}>Something else…</Button>}
          {own && <form onSubmit={(event) => { event.preventDefault(); const text = (new FormData(event.currentTarget).get('own') as string).trim(); if (text) answer(text); }}><input name="own" autoFocus aria-label="Your answer" placeholder="Your answer" /></form>}
        </div>
      )}
    </article>
  );
}

function Composer() {
  const about = view.use((s) => s.about);
  const pointing = view.use((s) => s.tool === 'point');
  const agent = studio.use((s) => s.people[0]?.name ?? null);
  const [text, setText] = useState('');
  const without = (change: Partial<About>) => { const next = { ...about, ...change }; for (const [k, v] of Object.entries(next)) if (v === undefined || (Array.isArray(v) && !v.length)) delete next[k as keyof About]; view.set({ about: next, ...(Object.keys(next).length ? {} : { tool: 'select' as const }) }); };
  const send = async () => {
    const words = text.trim();
    if (!words) return;
    const id = await attempt('request', { text: words, about: Object.keys(about).length ? about : undefined });
    if (id === null) return;
    setText('');
    view.set({ about: {}, tool: 'select', focus: id });
  };
  return (
    <form className="composer" data-pointing={pointing || undefined} onSubmit={(event) => { event.preventDefault(); void send(); }}>
      {Object.keys(about).length > 0 && (
        <div className="chips">
          {about.T !== undefined && <Chip icon="clock" onDrop={() => without({ T: undefined, until: undefined })}>{about.until !== undefined ? `${inSeconds(about.T)} to ${inSeconds(about.until)}` : inSeconds(about.T)}</Chip>}
          {about.layers?.map((id) => <Chip key={id} icon={kindIcon(findLayer(studio.get().film, id))} onDrop={() => without({ layers: about.layers!.filter((l) => l !== id) })}>{id}</Chip>)}
          {about.region && <Chip icon="point" onDrop={() => without({ region: undefined })}>Area on the frame</Chip>}
          {about.path && <Chip icon="draw" onDrop={() => without({ path: undefined })}>Line on the frame</Chip>}
        </div>
      )}
      <textarea id="composer" value={text} rows={1} aria-label="What should happen" placeholder={agent ? `Direct ${agent}…` : 'Say what should happen…'} onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } if (event.key === 'Escape') { event.currentTarget.blur(); if (pointing) startPointing(); } }} />
      <div className="row"><Button icon="point" on={pointing} className="human" title="Point at a moment, a layer or a place (N)" onClick={startPointing}>Point</Button><span className="grow" /><Button look="main" icon="send" label="Send" hint="Enter" disabled={!text.trim()} onClick={() => void send()} /></div>
    </form>
  );
}
const Chip = ({ icon, children, onDrop }: { icon: Parameters<typeof Icon>[0]['name']; children: React.ReactNode; onDrop: () => void }) => <span className="chip"><Icon name={icon} />{children}<button type="button" aria-label="Leave this out" onClick={onDrop}><Icon name="close" /></button></span>;
