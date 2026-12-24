import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { LayerType } from '../../../film/format.ts';

const PATHS = {
  down: 'M4 6l4 4 4-4', right: 'M6 4l4 4-4 4', undo: 'M6 3L2 7l4 4M2 7h8q4 0 4 6', redo: 'M10 3l4 4-4 4M14 7H6q-4 0-4 6',
  close: 'M4 4l8 8M4 12l8-8', minimize: 'M3 8h10', maximize: 'M3 3h10v10H3z', restore: 'M3 5.5h7.500v7.500H3zM5.500 5.500V3H13v7.500h-2.500',
  export: 'M2 10v4h12v-4M8 11V2m-4 4 4-4 4 4', agent: 'M8 1v14M1 8h14M3 3l10 10M3 13L13 3M5 1l6 14M1 5l14 6M1 11l14-6M5 15L11 1', person: 'M5 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M2 14q1-8 12 0Z',
  left: 'M1.5 2.5h13v11h-13zM6 3v10', rightside: 'M1.5 2.5h13v11h-13zM10 3v10', select: 'M3 2l11 7-5 1-2 5z', point: 'M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4M5 8h6M8 5v6',
  safe: 'M1 3h14v10H1zM4 6h8v4H4z', grid: 'M2 2h12v12H2zM6 2v12m4 0V2M2 6h12M2 10h12', snap: 'M2 3v6a6 6 0 0 0 12 0V3h-4v6a2 2 0 0 1-4 0V3ZM2 6h4m4 0h4', compare: 'M8 1v14M5 3H2v10h3m6 0h3V3h-3',
  eye: 'M1 8Q8-2 15 8Q8 18 1 8ZM6 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0', shut: 'M1 7q7 8 14 0M3 10l-1.500 2M8 11.500v2.500M13 10l1.500 2', lock: 'M3 7h10v7H3zM5 7V5a3 3 0 0 1 6 0v2', unlock: 'M3 7h10v7H3zM5 7V5a3 3 0 0 1 6 0',
  click: 'M6.500 6.500l7.500 5-3.300.8-1.300 3.200zM6 1v2M1 6h2M2.500 2.500l1.300 1.300M9.500 2.500L8.200 3.800', key: 'M8 2l6 6-6 6-6-6z', keyboard: 'M1.5 4h13v8.5h-13zM4 7h1m1.5 0h1m1.5 0h1m1.5 0h1M5 10h6', alignleft: 'M2 3h12M2 7h8M2 11h12M2 14h7', aligncenter: 'M2 3h12M4 7h8M2 11h12M5 14h6', alignright: 'M2 3h12M6 7h8M2 11h12M7 14h7',
  send: 'M8 14V2M3 7l5-5 5 5', check: 'M2 8l4 4 8-8', plus: 'M2 8h12M8 2v12', minus: 'M2 8h12', play: 'M4 2v12l10-6z', pause: 'M4 2.500h3v11H4zM9.500 2.500h3v11h-3z', back: 'M3 3v10M13 3L6 8l7 5z', next: 'M13 3v10M3 3l7 5-7 5z',
  loop: 'M2 8V6q0-2 2-2h9l-3-3m4 7v2q0 2-2 2H3l3 3', from: 'M10 2H6v12h4', until: 'M6 2h4v12H6', folder: 'M1.5 3h5l2 2h6v8h-13z', sound: 'M2 7v2m3-5v8m3-10v12m3-9v6m3-5v4', mute: 'M2 6h3l4-3v10l-4-3H2zM11 6l4 4M15 6l-4 4', speaker: 'M2 6h3l4-3v10l-4-3H2zM11.500 5.500q2 2.500 0 5M13.500 3.500q3.500 4.500 0 9',
  text: 'M3 5V3h10v2M8 3v10m-3 0h6', shape: 'M2 2h12v12H2zM2 2l12 12', draw: 'M2 11l9-9 3 3-9 9H2zM9 4l3 3', image: 'M2 3h12v10H2zM2 11l4-4 3 3 2-2 3 3M10.500 5.500h.4', video: 'M2 3h12v10H2zM5 3v10M11 3v10M2 6.500h3M2 9.500h3M11 6.500h3M11 9.500h3', cels: 'M2 5h10v9H2zM5 2h10v9', shader: 'M2 12q3-10 6-4t6-4M2 14h12', web: 'M2 3h12v10H2zM2 6h12M4 4.500h.3', adjust: 'M2 8a6 6 0 1 0 12 0 6 6 0 1 0-12 0M8 2v12M10 4v8M12 5v6', camera: 'M1 4h9v8H1zM10 7l5-3v8l-5-3',
  clock: 'M2 8a6 6 0 1 0 12 0 6 6 0 1 0-12 0M8 4v4l3 2', pin: 'M3 6a5 5 0 1 1 10 0q0 3-5 9-5-6-5-9M7 6h2', zoom: 'M2 7a5 5 0 1 0 10 0 5 5 0 1 0-10 0M11 11l4 4', curve: 'M2 13C10 13 6 3 14 3M2 10v4h4m4-12h4v4', layers: 'M1 6l7-4 7 4-7 4zM1 10l7 4 7-4', more: 'M3 8h.4M8 8h.4M13 8h.4',
  flag: 'M3 14V2h9l-2 3 2 3H3', beat: 'M8 3l5 5-5 5-5-5z', link: 'M7 5H5a3 3 0 0 0 0 6h2m2 0h2a3 3 0 1 0 0-6H9M5 8h6', search: 'M2 7a5 5 0 1 0 10 0 5 5 0 1 0-10 0M11 11l4 4', keep: 'M4 2h8v12l-4-3-4 3z', trash: 'M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10M7 7v4M9.500 7v4', page: 'M2 3h12v10H2zM2 6h12', copy: 'M5 5h9v9H5zM11 5V2H2v9h3', target: 'M8 1v3m0 8v3M1 8h3m8 0h3M4 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  blade: 'M2 4h12v8H2zM5 8h1.500m3 0H11M2 8h.5m11 0h.5M8 6.500v3', trim: 'M1.500 3v10M14.500 3v10M4.500 8h7M6.500 6l-2 2 2 2M9.500 6l2 2-2 2', ripple: 'M2 3v10M5 8h9.500M8 5L5 8l3 3', tracks: 'M1.500 3h13v4h-13zM1.500 9h13v4h-13zM6 3v4M10 9v4',
  scope: 'M1.500 2.500h13v11h-13zM4 10V8M6 11V6M8 9V5M10 11V7M12 9V8', pipette: 'M13.500 2.500a1.800 1.800 0 0 0-2.600 0L9 4.400 7.800 3.200 6.700 4.300l5 5 1.100-1.100L11.600 7l1.900-1.900a1.800 1.800 0 0 0 0-2.600M8 5.500L3 10.500 2 14l3.500-1 5-5', wheels: 'M2 8a6 6 0 1 0 12 0 6 6 0 1 0-12 0M8 8l3-3M6.500 8h3M8 6.500v3',
  ellipse: 'M1.500 8a6.500 4.500 0 1 0 13 0 6.500 4.500 0 1 0-13 0', rect: 'M2 4h12v8H2z', line: 'M1.500 11L14.500 5M4 6V2.500M6.500 5V2M9 4V1.500', path: 'M3 5q4-5 8-2t2 6-6 5-5-4 1-5z',
  alone: 'M2.500 10V8a5.500 5.500 0 0 1 11 0v2M2.500 9.500H5v4H3.500q-1 0-1-1zM13.500 9.500H11v4h1.500q1 0 1-1z', mixer: 'M3 2v12M8 2v12M13 2v12M1.500 10.500h3M6.500 5h3M11.500 8h3', mic: 'M6 3.500a2 2 0 0 1 4 0v4a2 2 0 0 1-4 0zM3.500 7.500a4.500 4.500 0 0 0 9 0M8 12v2.500M5.500 14.500h5',
  append: 'M1.500 5h7v6h-7zM11 8h4M13 6v4', insert: 'M1 9.500h4.500v4H1zM10.500 9.500H15v4h-4.500zM8 2v9M5.500 8.500L8 11l2.500-2.500', overwrite: 'M1.500 9.500h13v4h-13zM8 1.500v5.500M5.500 4.700L8 7.200l2.500-2.500', top: 'M1.500 10h13v4h-13zM4.500 3h7v4h-7z', swap: 'M2.500 5.500h10L10 3M13.500 10.500h-10L6 13', joint: 'M1.500 3.500h13v9h-13zM1.500 12.500l13-9M1.500 3.500l13 9',
} as const;
export type IconName = keyof typeof PATHS;

export const Icon = ({ name, solid }: { name: IconName; solid?: boolean }) => <svg className={solid ? 'icon solid' : 'icon'} viewBox="0 0 16 16" aria-hidden="true"><path d={PATHS[name]} /></svg>;
/** Three pegs of an animator's desk, one round between two flat ones: paper hung on them always lines up. */
export const Pegs = () => <svg className="pegs" viewBox="0 0 34 16" aria-hidden="true"><rect y="6.5" width="10" height="3.4" rx=".5" /><circle cx="17" cy="8.2" r="4.6" /><rect x="24" y="6.5" width="10" height="3.4" rx=".5" /></svg>;

const KIND: Record<LayerType, IconName> = { text: 'text', shape: 'shape', image: 'image', video: 'video', cels: 'cels', shader: 'shader', web: 'web', element: 'target', act: 'click', pointer: 'select', group: 'folder', adjust: 'adjust', camera: 'camera', sound: 'sound' };
export const kindIcon = (layer: { type: LayerType; path?: unknown } | null): IconName => (!layer ? 'layers' : layer.type === 'shape' && layer.path ? 'draw' : KIND[layer.type]);

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & { icon?: IconName; /** Named by this where only the icon is seen. */ label?: string; /** Its key on the keyboard. */ hint?: string; on?: boolean; look?: 'main' | 'line' | 'plain'; solid?: boolean };
export function Button({ icon, label, hint, on, look = 'plain', solid, children, className, ...rest }: ButtonProps) {
  const title = rest.title ?? (label ? (hint ? `${label} (${hint})` : label) : undefined);
  return <button type="button" {...rest} className={`button ${look} ${children === undefined || children === null ? 'only' : ''} ${className ?? ''}`} aria-label={label} aria-pressed={on} title={title}>{icon && <Icon name={icon} solid={solid} />}{children}</button>;
}

/** A button that opens a list. Clicking anything in it closes it, unless it is marked with data-stay. */
export function Menu({ icon, label, text, side = 'start', className, children, onOpen, disabled }: { icon?: IconName; label: string; text?: ReactNode; side?: 'start' | 'end'; className?: string; children: ReactNode; onOpen?: () => void; disabled?: boolean }) {
  const id = useId();
  return (
    <>
      <button type="button" className={`button plain ${text === undefined ? 'only' : ''} ${className ?? ''}`} popoverTarget={id} aria-label={label} title={label} disabled={disabled}>{icon && <Icon name={icon} />}{text}{text !== undefined && <Icon name="down" />}</button>
      <div id={id} popover="auto" className="menu" data-side={side} onToggle={(event) => { if (event.newState === 'open') onOpen?.(); }}
        onClick={(event) => { if (!(event.target as HTMLElement).closest('[data-stay]')) event.currentTarget.hidePopover(); }}>{children}</div>
    </>
  );
}
export function Item({ icon, children, note, on, ...rest }: Omit<ButtonProps, 'look' | 'label' | 'hint'> & { note?: ReactNode }) {
  return <button type="button" {...rest} className="item" aria-pressed={on}>{icon ? <Icon name={icon} /> : <span className="gap">{on && <Icon name="check" />}</span>}<span>{children}</span>{note && <small>{note}</small>}</button>;
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'sheet wide' : 'sheet'} aria-label={title} onClose={onClose} onPointerDown={(event) => { if (event.target === ref.current) ref.current.close(); }}>
      <header><h2>{title}</h2><Button icon="close" label="Close" onClick={() => ref.current!.close()} /></header>
      <div className="inner">{children}</div>
    </dialog>
  );
}

/** A handle between two parts of the window. Arrow keys work too. */
export function Divider({ label, value, along, onChange, step = 26, flip }: { label: string; value: number; along: 'x' | 'y'; onChange: (value: number) => void; step?: number; flip?: boolean }) {
  const sign = flip ? -1 : 1;
  return <div className="divider" data-along={along} role="separator" tabIndex={0} aria-label={label} aria-orientation={along === 'x' ? 'vertical' : 'horizontal'} aria-valuenow={Math.round(value)}
    onKeyDown={(event) => { const by = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key]; if (by) { event.preventDefault(); event.stopPropagation(); onChange(value + by * sign * step); } }}
    onPointerDown={(event) => {
      const target = event.currentTarget;
      const from = along === 'x' ? event.clientX : event.clientY;
      target.setPointerCapture(event.pointerId);
      const move = (e: PointerEvent) => onChange(value + ((along === 'x' ? e.clientX : e.clientY) - from) * sign);
      const stop = () => { target.removeEventListener('pointermove', move); target.removeEventListener('lostpointercapture', stop); };
      target.addEventListener('pointermove', move);
      target.addEventListener('lostpointercapture', stop);
    }} />;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** 3.5 s, as people say it. */
export const inSeconds = (ms: number): string => `${Number((ms / 1000).toFixed(3))} s`;
/** Hours, minutes, seconds and frames. */
export function timecode(T: number, fps: number): string {
  const rate = Math.max(1, Math.round(fps));
  const frames = Math.round((T * fps) / 1000);
  const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
  return `${two(frames / rate / 3600)}:${two((frames / rate / 60) % 60)}:${two((frames / rate) % 60)}:${two(frames % rate)}`;
}
