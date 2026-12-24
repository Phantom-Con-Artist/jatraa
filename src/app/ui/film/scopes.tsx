import { useEffect, useRef, useState } from 'react';
import { paintScope, SCOPES, scopesOf, type Levels, type ScopeKind } from '../../../film/draw/scopes.ts';
import { useSize } from '../hooks.ts';
import { Button, Item, Menu } from './bits.tsx';
import { player } from './player.ts';
import { screen } from './screen.ts';
import { measure, view } from './store.ts';

const KINDS = Object.keys(SCOPES) as ScopeKind[];
/** How wide the picture is from which is counted, and how long to wait at least before counting again. */
const [WIDTH, PAUSE, PLAYING] = [400, 40, 90];
const whole = (n: number) => Math.round(n);

/** How much of the picture has which level and colour, next to the preview and always of what is seen there. */
export function Scopes() {
  const kinds = view.use((s) => s.scopes);
  const [ground, { width, height }] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [levels, setLevels] = useState<Levels | null>(null);
  useEffect(() => {
    const context = new OffscreenCanvas(1, 1).getContext('2d')!;
    const target = canvas.current!.getContext('2d')!;
    let [last, timer] = [0, 0];
    const paint = () => {
      [last, timer] = [performance.now(), 0];
      const from = screen.canvas;
      if (!width || !height || !from.width || !screen.film) return;
      const small = Math.min(1, WIDTH / from.width);
      const [w, h] = [Math.max(1, Math.round(from.width * small)), Math.max(1, Math.round(from.height * small))];
      context.canvas.width = w; context.canvas.height = h;
      context.drawImage(from, 0, 0, w, h);
      const scopes = scopesOf(context.getImageData(0, 0, w, h).data, w, h);
      const px = window.devicePixelRatio;
      target.canvas.width = Math.round(width * px); target.canvas.height = Math.round(height * px);
      const each = target.canvas.height / kinds.length;
      for (const [i, kind] of kinds.entries()) paintScope(target, kind, scopes, [0, Math.round(i * each) + 20 * px, target.canvas.width, each - 22 * px], px, `${10 * px}px "Geist Mono Variable", monospace`);
      if (!player.playing) setLevels(scopes.levels);
    };
    const soon = () => { const wait = last + (player.playing ? PLAYING : PAUSE) - performance.now(); if (wait <= 0) { clearTimeout(timer); paint(); } else timer ||= window.setTimeout(paint, wait); };
    paint();
    const off = screen.onDraw(soon);
    return () => { off(); clearTimeout(timer); };
  }, [kinds, width, height]);
  const change = (kind: ScopeKind) => measure({ scopes: KINDS.filter((k) => (k === kind) !== kinds.includes(k)) });
  return (
    <aside className="scopes" aria-label="Scopes">
      <div className="ground-scopes" ref={ground}>
        <canvas ref={canvas} role="img" aria-label={`${kinds.map((k) => SCOPES[k].name).join(', ')} of the picture`} />
        {kinds.map((kind, i) => <b key={kind} title={SCOPES[kind].about} style={{ top: `${(i / kinds.length) * 100}%` }}>{SCOPES[kind].name}</b>)}
        {!kinds.length && <p>Choose a scope below.</p>}
      </div>
      <footer>
        <span title="From the darkest to the brightest part of the picture. 0 is black, 100 white">{levels && `${whole(levels.light[0]!)} – ${whole(levels.light[4]!)}`}</span>
        <span data-high={(levels?.white ?? 0) > 0.001 || undefined} title="The share of the picture in which red, green or blue can go no higher">{levels && levels.white > 0.001 && `${Number((levels.white * 100).toFixed(1))}% clipped`}</span>
        <span className="grow" />
        <Menu icon="more" label="Which scopes" side="end">{KINDS.map((k) => <Item key={k} data-stay title={SCOPES[k].about} on={kinds.includes(k)} onClick={() => change(k)}>{SCOPES[k].name}</Item>)}</Menu>
        <Button icon="close" label="Close the scopes" hint="W" onClick={() => measure({ measuring: false })} />
      </footer>
    </aside>
  );
}
