import { useRef, useState, type PointerEvent } from 'react';
import { bezierOf, CSS_EASINGS, NAMED_EASINGS, nameOf, toCss, type Bezier } from './easings.ts';
import { follow } from './hooks.ts';

const SIDE = 104;
const LEFT = 10;
const WIDTH = SIDE + 2 * LEFT;
const HEIGHT = 140;

interface Props {
  easing: string;
  /** What was measured, drawn underneath. */
  curve?: number[];
  /** Scripts know GSAP's names; CSS needs the curve spelled out. */
  names: boolean;
  onCommit: (easing: string) => void;
}

/** Shapes an easing by its two handles, by name or as text. */
export function EasingEditor({ easing, curve, names, onCommit }: Props) {
  const [drag, setDrag] = useState<Bezier | null>(null);
  const [text, setText] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const known = bezierOf(easing);
  const bezier = drag ?? known;

  // The plot makes room for curves that overshoot. While dragging, its scale stays put.
  const settled = [0, 1, ...(known ? [known[1], known[3]] : []), ...(curve ?? [])];
  const low = Math.min(...settled);
  const unit = Math.min(SIDE, (HEIGHT - 16) / (Math.max(...settled) - low));
  const x = (value: number) => LEFT + value * SIDE;
  const y = (value: number) => HEIGHT - 8 - (value - low) * unit;

  const pull = (index: 0 | 2) => (event: PointerEvent<SVGCircleElement>) => {
    const box = svg.current!.getBoundingClientRect();
    const start = known!;
    let next: Bezier = [...start];
    follow(event, (e) => {
      next = [...start];
      next[index] = Math.max(0, Math.min(1, Math.round(((e.clientX - box.left - LEFT) / SIDE) * 100) / 100));
      next[index + 1] = Math.max(-1, Math.min(2, Math.round((low + (box.top + HEIGHT - 8 - e.clientY) / unit) * 100) / 100));
      setDrag(next);
    }, (e) => {
      setDrag(null);
      if (e.type === 'pointerup' && next.join() !== start.join()) onCommit(toCss(next));
    });
  };
  const pick = (name: string) => onCommit(names || name in CSS_EASINGS ? name : toCss(NAMED_EASINGS[name]!));

  return (
    <div className="easing">
      <svg ref={svg} width={WIDTH} height={HEIGHT} aria-hidden="true">
        <rect className="frame" x={x(0)} y={y(1)} width={SIDE} height={y(0) - y(1)} />
        {curve && <polyline className="measured" points={curve.map((v, i) => `${x(i / (curve.length - 1)).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} />}
        {bezier && (
          <>
            <path className="curve" d={`M${x(0)} ${y(0)}C${x(bezier[0])} ${y(bezier[1])} ${x(bezier[2])} ${y(bezier[3])} ${x(1)} ${y(1)}`} />
            <path className="arm" d={`M${x(0)} ${y(0)}L${x(bezier[0])} ${y(bezier[1])}M${x(1)} ${y(1)}L${x(bezier[2])} ${y(bezier[3])}`} />
            <circle className="handle" cx={x(bezier[0])} cy={y(bezier[1])} r={5} onPointerDown={pull(0)} />
            <circle className="handle" cx={x(bezier[2])} cy={y(bezier[3])} r={5} onPointerDown={pull(2)} />
          </>
        )}
      </svg>
      <div className="easing-fields">
        <select aria-label="Easing" value={nameOf(easing) ?? ''} onChange={(event) => pick(event.target.value)}>
          <option value="" disabled>{bezier ? 'Custom curve' : 'Choose a curve'}</option>
          <optgroup label="CSS">{Object.keys(CSS_EASINGS).map((n) => <option key={n}>{n}</option>)}</optgroup>
          <optgroup label="Named">{Object.keys(NAMED_EASINGS).map((n) => <option key={n}>{n}</option>)}</optgroup>
        </select>
        <textarea aria-label="Easing as CSS" className="mono" rows={3} spellCheck={false} value={text ?? (drag ? toCss(drag) : easing)}
          onChange={(event) => setText(event.target.value)} onBlur={() => setText(null)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') event.currentTarget.blur();
            if (event.key !== 'Enter') return;
            event.preventDefault();
            const typed = text?.trim();
            setText(null);
            if (typed && typed !== easing) onCommit(typed);
          }} />
      </div>
    </div>
  );
}
