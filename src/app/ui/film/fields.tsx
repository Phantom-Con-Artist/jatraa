import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as Press } from 'react';
import { formatColor, parseColor, type Rgba } from '../../../film/color.ts';
import { FONTS } from '../../../film/fonts.ts';
import type { Film, Spec } from '../../../film/format.ts';
import { parsePaint } from '../../../film/track.ts';
import { drag } from '../hooks.ts';
import { Button, Icon } from './bits.tsx';
import { digitsOf, readNumber, show } from './values.ts';

/** Fields for one value each. `onTry` shows a value while it is being changed, `onSet` keeps it. */
export interface FieldProps<T> { label: string; value: T; onTry(value: T): void; onSet(value: T, nudged?: boolean): void; mixed?: boolean }

/** A number that can be typed, calculated, nudged with the arrow keys, or pulled sideways at its name (see useScrub). */
export function NumberField({ label, value, spec, onSet, mixed, rule, onRule }: FieldProps<number> & { spec: Spec; rule?: string | null; onRule?: (rule: string | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const digits = digitsOf(spec);
  // Shares and factors are easier to read in percent.
  const percent = asPercent(spec);
  const word = !rule && !mixed && value === 0 ? spec.zero : undefined;
  const written = rule ? `=${rule}` : mixed || word ? '' : show(percent ? value * 100 : value, percent ? 1 : digits);
  const keep = (n: number) => Math.max(spec.min ?? -Infinity, Math.min(spec.max ?? Infinity, n));
  const commit = () => {
    if (text === null) return;
    const typed = text.trim();
    setText(null);
    if (typed === written || (mixed && !typed) || typed === word) return;
    if (typed.startsWith('=') && onRule) { onRule(typed.slice(1).trim() || null); return; }
    const n = readNumber(typed);
    if (n === null) { setWrong(true); setTimeout(() => setWrong(false), 900); return; }
    onSet(keep(percent ? n / 100 : n));
  };
  const press = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    // Right after a value was set, undo means that value and not the letters in the field.
    if ((event.ctrlKey || event.metaKey) && text === null && 'zy'.includes(event.key.toLowerCase())) { event.preventDefault(); event.currentTarget.blur(); const { key, ctrlKey, metaKey, shiftKey } = event; document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key, ctrlKey, metaKey, shiftKey, bubbles: true, cancelable: true })); return; }
    if (event.key === 'Enter') { commit(); event.currentTarget.select(); }
    else if (event.key === 'Escape') { setText(null); event.currentTarget.blur(); }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      if (rule) return;
      const base = text === null ? value : (readNumber(text) ?? value * (percent ? 100 : 1)) / (percent ? 100 : 1);
      setText(null);
      onSet(keep(Number((base + stepOf(spec, event) * (event.key === 'ArrowUp' ? 1 : -1)).toFixed(4))), true);
    }
  };
  return (
    <span className="value" data-wrong={wrong || undefined} data-rule={rule ? true : undefined}>
      <input aria-label={label} value={text ?? written} placeholder={mixed ? 'mixed' : word} spellCheck={false} title={rule ? `Follows a rule: ${rule}` : undefined} onChange={(event) => setText(event.target.value)} onFocus={(event) => event.target.select()} onBlur={commit} onKeyDown={press} />
      <small>{word ? '' : rule ? 'ƒ' : percent ? '%' : spec.unit === '×' ? '' : spec.unit}</small>
    </span>
  );
}
/** A number to be slid. Its value is tried while the hand moves, and kept when it lets go. After that the arrow keys belong to the playhead again. */
export function Slider({ label, value, min = 0, max = 1, step = 0.01, onTry, onSet, disabled, rest, upright, title }: { label: string; value: number; /** From the bottom to the top, as a fader. */ upright?: boolean; title?: string; min?: number; max?: number; step?: number; onTry(value: number): void; onSet(value: number, nudged?: boolean): void; disabled?: boolean; /** Where a double click puts it. */ rest?: number }) {
  return <input type="range" aria-label={label} {...{ min, max, step, disabled, title }} data-upright={upright || undefined} value={Math.max(min, Math.min(max, value))} onChange={(event) => onTry(Number(event.target.value))}
    onPointerUp={(event) => { onSet(Number(event.currentTarget.value)); event.currentTarget.blur(); }} onDoubleClick={() => { if (rest !== undefined) onSet(rest); }}
    onKeyDown={(event) => { if (event.key.startsWith('Arrow')) event.stopPropagation(); }} onKeyUp={(event) => { if (event.key.startsWith('Arrow')) onSet(Number(event.currentTarget.value), true); }} />;
}
export const asPercent = ({ unit, min, max }: Spec): boolean => unit === '×' || (unit === '' && min === 0 && max === 1);
const stepOf = (spec: Spec, { shiftKey, altKey }: { shiftKey: boolean; altKey: boolean }) => (spec.step ?? 1) * (shiftKey ? 10 : altKey ? 0.1 : 1);

/** Pulling the name of a number sideways changes it. */
export const scrub = (value: number, spec: Spec, onTry: (value: number) => void, onSet: (value: number) => void, onCancel: () => void) => (event: Press<HTMLElement>) => {
  if (event.button !== 0) return;
  let now = value;
  let last = 0;
  const digits = digitsOf(spec) + (spec.step === undefined ? 0 : 1);
  drag(event, {
    move: (dx, _dy, e) => { now = Math.max(spec.min ?? -Infinity, Math.min(spec.max ?? Infinity, now + (dx - last) * stepOf(spec, e))); last = dx; onTry(Number(now.toFixed(digits))); },
    end: () => onSet(Number(now.toFixed(digits))),
    cancel: onCancel,
  });
};

export function TextField({ label, value, onSet, onTry, mixed, name, lines }: FieldProps<string> & { name?: string; lines?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => { if (text !== null && text !== value) onSet(text); setText(null); };
  const shared = { 'aria-label': label, 'data-name': name, value: text ?? (mixed ? '' : value), placeholder: mixed ? 'mixed' : undefined, spellCheck: false, onBlur: commit };
  if (lines) return <textarea {...shared} rows={1} onChange={(event) => { setText(event.target.value); onTry(event.target.value); }} onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Escape') { setText(null); onTry(value); event.currentTarget.blur(); } if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) event.currentTarget.blur(); }} />;
  return <span className="value"><input {...shared} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { setText(null); event.currentTarget.blur(); } }} /></span>;
}

export const Choice = ({ label, value, options, onSet, mixed }: { label: string; value: string; options: ReadonlyArray<string | [value: string, text: string]>; onSet: (value: string) => void; mixed?: boolean }) => (
  <span className="value select"><select aria-label={label} value={mixed ? '' : value} onChange={(event) => onSet(event.target.value)}>{mixed && <option value="">mixed</option>}{options.map((o) => { const [v, text] = typeof o === 'string' ? [o, o || 'none'] : o; return <option key={v} value={v}>{text}</option>; })}</select><Icon name="down" /></span>
);
export const Flag = ({ label, value, onSet }: { label: string; value: boolean; onSet: (value: boolean) => void }) => <label className="flag"><input type="checkbox" aria-label={label} checked={value} onChange={(event) => onSet(event.target.checked)} />{value ? 'on' : 'off'}</label>;

/** Every typeface shown in itself. */
export function FontField({ film, value, onSet, onTry }: { film: Film; value: string; onSet: (value: string) => void; onTry: (value: string | null) => void }) {
  const id = 'font-list';
  const own = (film.media ?? []).filter((m) => m.kind === 'font' && m.family).map((m) => ({ family: m.family!, about: 'came with the film' }));
  return (
    <>
      <button type="button" className="value pick" popoverTarget={id} style={{ fontFamily: `"${value}"` }}>{value}<Icon name="down" /></button>
      <div id={id} popover="auto" className="menu fonts" data-side="end" onToggle={(event) => { if (event.newState === 'closed') onTry(null); }}>
        {[...new Map([...own, ...FONTS].map((f) => [f.family, f])).values()].map(({ family, about }) => <button key={family} type="button" className="item" aria-pressed={family === value} title={about} style={{ fontFamily: `"${family}"` }} onPointerEnter={() => onTry(family)} onClick={(event) => { onSet(family); event.currentTarget.closest<HTMLElement>('[popover]')!.hidePopover(); }}>{family}</button>)}
      </div>
    </>
  );
}

const opaque = (c: Rgba): string => formatColor([c[0], c[1], c[2], 1]);
/** Paint as CSS, for a small patch. */
export function cssOf(value: unknown, film: Film): string {
  const paint = parsePaint(value, film.values);
  if (!paint) return 'transparent';
  if (Array.isArray(paint)) return formatColor(paint);
  const stops = paint.stops.map(([at, c]) => `${formatColor(c)} ${at * 100}%`).join(', ');
  return paint.gradient === 'linear' ? `linear-gradient(${paint.angle}deg, ${stops})` : paint.gradient === 'radial' ? `radial-gradient(circle at ${paint.x * 100}% ${paint.y * 100}%, ${stops})` : `conic-gradient(from ${paint.angle}deg at ${paint.x * 100}% ${paint.y * 100}%, ${stops})`;
}

interface GradientValue { gradient: 'linear' | 'radial' | 'conic'; angle?: number; x?: number; y?: number; radius?: number; stops: Array<[number, string]> }
const isGradient = (value: unknown): value is GradientValue => typeof value === 'object' && value !== null && 'gradient' in value;

/** A colour, one of the film's named colours, or a gradient. */
export function PaintField({ film, label, value, onTry, onSet, gradients }: FieldProps<unknown> & { film: Film; gradients: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const named = Object.entries(film.values ?? {}).filter(([, v]) => typeof v === 'string' && parseColor(v));
  const gradient = isGradient(value) ? value : null;
  const now = gradient ? null : parsePaint(value, film.values) as Rgba | null;
  const commit = () => { if (text !== null) { const typed = text.trim(); if (typed && typed !== value && (typed.startsWith('$') ? typed.slice(1) in (film.values ?? {}) : parseColor(typed) || parseColor(`#${typed}`))) onSet(typed.startsWith('$') || parseColor(typed) ? typed : `#${typed}`); } setText(null); };
  return (
    <span className="paint">
      <span className="value">
        <button type="button" className="patch" aria-label={`Choose ${label}`} aria-expanded={open} onClick={() => setOpen(!open)}><i style={{ background: cssOf(value, film) }} /></button>
        <input aria-label={label} value={text ?? (gradient ? `${gradient.gradient} gradient` : String(value))} readOnly={!!gradient} spellCheck={false} onChange={(event) => setText(event.target.value)} onFocus={(event) => event.target.select()} onBlur={commit} onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { setText(null); event.currentTarget.blur(); } }} />
      </span>
      {open && (
        <span className="mixing">
          {named.length > 0 && <span className="named">{named.map(([name, v]) => <button key={name} type="button" title={`$${name}`} aria-pressed={value === `$${name}`} style={{ background: v as string }} onClick={() => onSet(`$${name}`)} />)}</span>}
          {!gradient && <Mixer value={now ?? [1, 1, 1, 1]} onTry={onTry} onSet={onSet} />}
          {gradients && !gradient && <Button className="quiet" onClick={() => onSet({ gradient: 'linear', angle: 90, stops: [[0, now ? opaque(now) : '#ffffff'], [1, '#000000']] })}>Make it a gradient</Button>}
          {gradient && <GradientFields film={film} value={gradient} onTry={onTry} onSet={onSet} />}
        </span>
      )}
    </span>
  );
}

function Mixer({ value, onTry, onSet }: { value: Rgba; onTry: (value: string) => void; onSet: (value: string) => void }) {
  const [alpha, setAlpha] = useState(value[3]);
  const latest = useRef(opaque(value));
  useEffect(() => { latest.current = opaque(value); setAlpha(value[3]); }, [value.join()]);
  const whole = (hex: string, a = alpha) => (a >= 0.999 ? hex : `${hex}${Math.round(a * 255).toString(16).padStart(2, '0')}`);
  const field = useRef<HTMLInputElement>(null);
  // React hears only every change; the final one is a native event.
  useEffect(() => { const input = field.current!; const done = () => onSet(whole(input.value)); input.addEventListener('change', done); return () => input.removeEventListener('change', done); });
  return (
    <span className="mixer">
      <input ref={field} type="color" aria-label="Colour" defaultValue={latest.current} key={latest.current} onInput={(event) => onTry(whole(event.currentTarget.value))} />
      <Slider label="Strength of the colour" value={alpha} onTry={(a) => { setAlpha(a); onTry(whole(latest.current, a)); }} onSet={(a) => onSet(whole(latest.current, a))} />
      <small>{Math.round(alpha * 100)}%</small>
    </span>
  );
}

function GradientFields({ film, value, onTry, onSet }: { film: Film; value: GradientValue; onTry: (value: unknown) => void; onSet: (value: unknown) => void }) {
  const angle: Spec = { kind: 'number', rest: 90, about: '', unit: '°' };
  const stop = (i: number, change: Partial<{ at: number; color: string }>): GradientValue => ({ ...value, stops: value.stops.map(([at, color], n) => (n === i ? [change.at ?? at, change.color ?? color] : [at, color])) });
  return (
    <>
      <span className="property"><Choice label="Kind of gradient" value={value.gradient} options={['linear', 'radial', 'conic']} onSet={(g) => onSet({ ...value, gradient: g })} />{value.gradient !== 'radial' && <NumberField label="Angle" value={value.angle ?? 90} spec={angle} onTry={() => {}} onSet={(a) => onSet({ ...value, angle: a })} />}</span>
      {value.stops.map(([at, color], i) => (
        <span key={i} className="stop">
          <input type="color" aria-label={`Colour ${i + 1}`} value={parsePaint(color, film.values) ? opaque(parsePaint(color, film.values) as Rgba) : '#ffffff'} onChange={(event) => onSet(stop(i, { color: event.target.value }))} />
          <Slider label={`Place of colour ${i + 1}`} value={at} onTry={(to) => onTry(stop(i, { at: to }))} onSet={(to) => onSet(stop(i, { at: to }))} />
          <Button icon="minus" label="Take this colour out" disabled={value.stops.length < 3} onClick={() => onSet({ ...value, stops: value.stops.filter((_, n) => n !== i) })} />
        </span>
      ))}
      <span className="row"><Button className="quiet" icon="plus" onClick={() => onSet({ ...value, stops: [...value.stops, [1, value.stops.at(-1)![1]]] })}>Colour</Button><Button className="quiet" onClick={() => onSet(value.stops[0]![1])}>One colour</Button></span>
    </>
  );
}
