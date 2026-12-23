import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ms, parseTime } from './format.ts';

export function IconButton({ label, hint, pressed, children, ...rest }: { label: string; hint?: string; pressed?: boolean; children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return <button type="button" {...rest} className={`icon-button ${rest.className ?? ''}`} aria-label={label} aria-pressed={pressed} title={hint ? `${label} (${hint})` : label}>{children}</button>;
}

export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<{ value: T; text: ReactNode; title?: string }>; onChange: (value: T) => void }) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)}>{o.text}</button>)}
    </div>
  );
}

/** A time in milliseconds. Arrow keys nudge it by 10, with Shift by 100 and with Alt by 1. */
export function TimeField({ us, label, min = 0, className, onCommit }: { us: number; label: string; min?: number; className?: string; onCommit: (us: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef(0);
  const text = draft ?? ms(us);

  const commit = (value: string | null) => {
    clearTimeout(timer.current);
    setDraft(null);
    const parsed = value === null ? null : parseTime(value);
    if (parsed !== null && parsed >= min && parsed !== us) onCommit(parsed);
  };
  const press = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') { commit(draft); event.currentTarget.select(); }
    else if (event.key === 'Escape') { clearTimeout(timer.current); setDraft(null); event.currentTarget.blur(); }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const size = event.shiftKey ? 100_000 : event.altKey ? 1000 : 10_000;
      const next = Math.max(min, (parseTime(text) ?? us) + (event.key === 'ArrowUp' ? size : -size));
      setDraft(ms(next));
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => commit(ms(next)), 450); // several presses count as one edit
    }
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <input className={`time ${className ?? ''}`} aria-label={`${label}, in milliseconds`} title={label} value={text} spellCheck={false} inputMode="decimal"
      onChange={(event) => setDraft(event.target.value)} onFocus={(event) => event.target.select()} onBlur={() => { if (draft !== null) commit(draft); }} onKeyDown={press} />
  );
}

export function Dialog({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : undefined} aria-label={title} onClose={onClose} onClick={(event) => { if (event.target === ref.current) ref.current.close(); }}>
      <div className="dialog-body">
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
