import { useEffect, useRef, useState } from 'react';
import { heightOf, inDb, written } from './loud.ts';
import { player } from './player.ts';
import { desk, Ear, RATE } from './speaker.ts';

/** Shows how loud everything is while it is heard. All meters are drawn together, once for every picture of the screen, and rest while nothing moves. */

const watching = new Set<(elapsed: number) => boolean>();
let [last, running, quiet] = [0, false, 0];
function tick(now: number) {
  const elapsed = Math.min(0.1, (now - last) / 1000);
  last = now;
  let moving = player.playing;
  for (const draw of watching) if (draw(elapsed)) moving = true;
  quiet = moving ? 0 : quiet + elapsed;
  running = quiet < 0.5 && watching.size > 0;
  if (running) requestAnimationFrame(tick);
}
function wake() { quiet = 0; if (running || !watching.size) return; running = true; last = performance.now(); requestAnimationFrame(tick); }
player.subscribe(() => { if (player.speaker.woken) wake(); });
/** Calls for as long as something is heard, and a little longer. The answer says whether there is still something that moves. */
export function useWatch(draw: (elapsed: number) => boolean) {
  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => { const own = (elapsed: number) => latest.current(elapsed); watching.add(own); wake(); return () => { watching.delete(own); }; }, []);
}

/** How fast a meter falls, as a share of its height in a second, and how long the loudest moment stays marked. */
const [FALL, HOLD] = [1.4, 1.2];
/** Two columns, left and right. The loudest moment stays marked for a while, and turns red where a file could not hold it. */
export function Meter({ id, label }: { id: string; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef({ now: [0, 0], top: [0, 0], since: [0, 0] });
  useWatch((elapsed) => {
    const context = canvas.current?.getContext('2d');
    if (!context) return false;
    const { now, top, since } = state.current;
    const peaks = player.speaker.woken ? player.speaker.ear(id).peak() : [0, 0];
    for (const side of [0, 1]) {
      const height = heightOf(peaks[side]!);
      now[side] = Math.max(height, now[side]! - FALL * elapsed);
      since[side]! += elapsed;
      if (height >= top[side]!) { top[side] = height; since[side] = 0; } else if (since[side]! > HOLD) top[side] = Math.max(0, top[side]! - FALL * elapsed);
    }
    const dpr = devicePixelRatio;
    const [width, high] = [Math.round(context.canvas.clientWidth * dpr), Math.round(context.canvas.clientHeight * dpr)];
    if (context.canvas.width !== width || context.canvas.height !== high) { context.canvas.width = width; context.canvas.height = high; }
    context.clearRect(0, 0, width, high);
    const gap = width >= 5 * dpr ? Math.round(dpr) : 0;
    const wide = (width - gap) / 2;
    for (const side of [0, 1]) {
      const x = side * (wide + gap);
      context.fillStyle = '#00000014';
      context.fillRect(x, 0, wide, high);
      const y = Math.round(high * (1 - now[side]!));
      context.fillStyle = '#5a5a5a';
      context.fillRect(x, y, wide, high - y);
      // What comes close to the most that a file can hold.
      const near = Math.round(high * (1 - heightOf(0.84)));
      if (y < near) { context.fillStyle = '#b62420'; context.fillRect(x, y, wide, near - y); }
      if (top[side]! > 0.02) { context.fillStyle = top[side]! >= 0.999 ? '#b62420' : '#232323'; context.fillRect(x, Math.min(high - dpr, Math.round(high * (1 - top[side]!))), wide, Math.max(1, Math.round(dpr))); }
    }
    return now[0]! > 0 || now[1]! > 0 || top[0]! > 0 || top[1]! > 0;
  });
  return <canvas ref={canvas} className="meter" role="img" aria-label={label} title={label} />;
}

/** The loudest moment since it began to play, in dB. A click forgets it. */
export function Loudest({ id }: { id: string }) {
  const [most, setMost] = useState<number | null>(null);
  const held = useRef(0);
  useEffect(() => { let was = player.playing; return player.subscribe(() => { if (player.playing && !was) { held.current = 0; setMost(null); } was = player.playing; }); }, []);
  useWatch(() => { if (player.speaker.woken) { const peak = Math.max(...player.speaker.ear(id).peak()); if (peak > held.current * 1.005) { held.current = peak; setMost(inDb(peak)); } } return false; });
  return <button type="button" className="loudest" data-over={(most ?? -99) >= -0.1 || undefined} title="The loudest moment since it began to play. Click to forget it" onClick={() => { held.current = 0; setMost(null); }}>{most === null || most < -79 ? '−∞' : written(most)}</button>;
}

/** The numbers of the two filters that make low sounds count less, after ITU-R BS.1770. */
const WEIGHTS: Array<[number[], number[]]> = [[[1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]], [[1, -2, 1], [1, -1.99004745483398, 0.99007225036621]]];
let weighted: Ear | null = null;
/** How loud the last 400 ms were, in LUFS. */
function lufsNow(): number {
  if (!player.speaker.woken) return -Infinity;
  if (!weighted) {
    const audio = desk();
    let node: AudioNode = player.speaker.out;
    for (const [forward, back] of WEIGHTS) { const filter = audio.createIIRFilter(forward, back); node.connect(filter); node = filter; }
    weighted = new Ear(audio, 32_768);
    node.connect(weighted.node);
  }
  return -0.691 + 10 * Math.log10(Math.max(1e-12, weighted.energy(0.4 * RATE)));
}
/** The loudness of this moment as people hear it. */
export function Loudness() {
  const [now, setNow] = useState(-Infinity);
  const since = useRef(0);
  useWatch((elapsed) => { since.current += elapsed; if (since.current > 0.1) { since.current = 0; const lufs = lufsNow(); setNow(lufs < -69 ? -Infinity : Number(lufs.toFixed(1))); return lufs > -69; } return false; });
  return <output aria-label="Loudness now" title="How loud the last 400 ms were, as people hear it">{Number.isFinite(now) ? `−${Math.abs(now).toFixed(1)}` : '−∞'}</output>;
}
