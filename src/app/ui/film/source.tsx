import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as Press, type RefObject } from 'react';
import type { Media } from '../../../film/format.ts';
import { drag, useCanvas, useSize, useWheel } from '../hooks.ts';
import { Button, timecode, type IconName } from './bits.tsx';
import { carry } from './carry.ts';
import { put, type Way } from './deeds.ts';
import { callOf, usesOf } from './files.tsx';
import { onFootage, peakOf, smallAt, waveOf } from './footage.ts';
import { useOf } from './player.ts';
import { clock } from './rows.ts';
import { closeSource, deck, mark, pieceOf, setMarks, showFilm, sourceScreen, turn } from './source.ts';
import { edit, studio, useFilm, view } from './store.ts';

/** The file that is open by itself, in the place of the film: to look through it and to choose what is wanted of it. */

/** Says what is shown, once there are two things to show. */
export function Shows() {
  const open = view.use((s) => s.source !== null);
  const shows = view.use((s) => s.shows);
  if (!open) return null;
  return <div className="shows" role="group" aria-label="What is shown"><Button on={shows === 'film'} title="The film (Q)" onClick={showFilm}>Film</Button><Button on={shows === 'source'} title="The file that is open (Q)" onClick={() => { if (shows === 'film') turn(); }}>Source</Button></div>;
}

export function Source() {
  const film = useFilm();
  const source = view.use((s) => s.source);
  const media = film.media?.find((m) => m.id === source?.id);
  if (!source || !media) return null;
  const facts = [...(media.width ? [`${media.width} × ${media.height}`] : []), ...(media.fps && media.kind === 'video' ? [`${Number(media.fps.toFixed(2))} fps`] : [])].join(', ');
  return (
    <>
      <div className="head">
        <Shows />
        <b className="name" title={media.file}>{callOf(media)}</b><small className="quiet facts">{facts}</small>
        <About key={media.id} media={media} />
        <Button icon="close" label="Close the file" onClick={closeSource} />
      </div>
      <Ground media={media} />
      {media.kind !== 'image' && <Tape key={media.id} media={media} />}
      <Bar media={media} />
    </>
  );
}

/** What is in the file, in words. Agents read it and write it too. */
function About({ media }: { media: Media }) {
  const [text, setText] = useState<string | null>(null);
  const keep = () => { const words = (text ?? '').trim(); if (text !== null && words !== (media.about ?? '')) void edit([{ file: media.id, about: words || null }], words ? `Noted what is in ${callOf(media)}` : `No note about ${callOf(media)}`); setText(null); };
  return <input className="about" aria-label="What is in it" placeholder="What is in it? Agents read this too" value={text ?? media.about ?? ''} title={media.about} onChange={(event) => setText(event.target.value)} onBlur={keep}
    onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { setText(null); const { currentTarget } = event; setTimeout(() => currentTarget.blur(), 0); } }} />;
}

/** The picture, which can be dragged to where it is wanted. */
function Ground({ media }: { media: Media }) {
  const [ground, size] = useSize<HTMLDivElement>();
  const frame = useRef<HTMLDivElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const heard = media.kind === 'sound';
  const [width, height] = [media.width ?? 1280, media.height ?? 720];
  const scale = Math.max(0.01, Math.min((size.width - 40) / width, (size.height - 32) / height, 2));
  useLayoutEffect(() => { if (!heard) frame.current!.prepend(sourceScreen.canvas); }, [heard]);
  useLayoutEffect(() => { if (size.width && !heard) sourceScreen.fit(Math.round(width * scale * window.devicePixelRatio), Math.round(height * scale * window.devicePixelRatio)); }, [width, height, scale, size.width, heard]);
  const press = (event: Press<HTMLElement>) => {
    if (event.button !== 0) return;
    (document.activeElement as HTMLElement | null)?.blur();
    carry(event, () => [pieceOf(media.id)], { picture: heard ? null : sourceScreen.canvas, name: callOf(media), click: () => { if (media.kind !== 'image') deck.toggle(); } });
  };
  return (
    <div className="ground" ref={ground} data-source>
      {heard ? <div className="heard" onPointerDown={press}><canvas ref={wave} aria-hidden="true" /><Around media={media} canvas={wave} width={size.width} height={size.height} /></div>
        : <div className="table"><div className="frame" ref={frame} style={{ width: width * scale, height: height * scale }} onPointerDown={press}>{sourceScreen.broken && <p className="broken">This cannot be shown here: {sourceScreen.broken}</p>}</div></div>}
    </div>
  );
}

/** Seconds of a sound that are seen large, with the playhead in the middle. */
const SEEN = 8;
function Around({ media, canvas, width, height }: { media: Media; canvas: RefObject<HTMLCanvasElement | null>; width: number; height: number }) {
  const T = useOf(deck, (p) => p.T);
  const url = studio.use((s) => s.url);
  const { from, to } = view.use((s) => s.source)!;
  const arrived = useArrivals();
  useCanvas(canvas, width, height, (context) => {
    const px = width / SEEN / 1000;
    const x = (t: number) => width / 2 + (t - T) * px;
    context.fillStyle = '#e2e2e2';
    context.fillRect(x(0), 0, (media.length ?? 0) * px, height);
    if (from !== null || to !== null) { context.fillStyle = '#ffe9da'; context.fillRect(x(from ?? 0), 0, ((to ?? media.length ?? 0) - (from ?? 0)) * px, height); }
    drawWave(context, url, media, T - width / 2 / px, 1 / px, width, height * 0.12, height * 0.76, '#5c5c5c');
    context.fillStyle = '#b93f00';
    context.fillRect(Math.round(width / 2), 0, 1.5, height);
  }, [T, url, media, from, to, arrived]);
  return null;
}
/** Counts what has arrived of pictures and sounds, for whatever is drawn from them. */
function useArrivals(): number { const [n, setN] = useState(0); useEffect(() => onFootage(() => setN((k) => k + 1)), []); return n; }

function drawWave(context: CanvasRenderingContext2D, url: string, media: Media, from: number, each: number, width: number, top: number, height: number, colour: string) {
  const wave = waveOf(url, { src: media.id });
  if (!wave) return;
  context.fillStyle = colour;
  for (let x = 0; x < width; x++) {
    const T = from + x * each;
    if (T < 0 || T > (media.length ?? 0)) continue;
    const [low, high] = peakOf(wave, T / 10, (T + each) / 10);
    const [up, down] = [high ** 0.8, (-low) ** 0.8];
    context.fillRect(x, top + height / 2 - (up * height) / 2, 1, Math.max(0.75, ((up + down) * height) / 2));
  }
}

const TALL = 52;
/** All of the file from left to right, with the part that is wanted and those the film has already. */
function Tape({ media }: { media: Media }) {
  const film = useFilm();
  const url = studio.use((s) => s.url);
  const { from: a, to: b } = view.use((s) => s.source)!;
  const length = media.length ?? 1;
  const [box, { width }] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The part that is seen, when someone has looked closer. */
  const [[from, to], setSeen] = useState<[number, number]>([0, length]);
  const arrived = useArrivals();
  const px = width / (to - from);
  const frame = 1000 / (media.fps ?? film.fps);
  const parts = useMemo(() => usesOf(film).get(media.id) ?? [], [film, media.id]);
  const sounds = media.kind === 'sound' || !!media.sound;
  useCanvas(canvas, width, TALL, (context) => {
    context.fillStyle = '#e2e2e2';
    context.fillRect(0, 0, width, TALL);
    const pictures = media.kind === 'video' ? (sounds ? TALL - 18 : TALL) : 0;
    if (pictures) {
      const wide = Math.max(20, Math.round((pictures * (media.width ?? 16)) / (media.height ?? 9)));
      for (let i = Math.floor((from * px) / wide); i * wide < to * px; i++) {
        const x = i * wide - from * px;
        const small = smallAt(url, media, ((i + 0.5) * wide) / px, wide / px, [0, length]);
        if (small) context.drawImage(small.picture, small.x, small.y, small.width, small.height, x, 0, wide - 1, pictures);
      }
    }
    if (sounds) drawWave(context, url, media, from, 1 / px, width, pictures, TALL - pictures, '#6d6d6d');
  }, [url, media, from, to, arrived]);

  const show = (start: number, long: number) => { const own = Math.min(length, Math.max(frame * 8, long)); const first = Math.max(0, Math.min(length - own, start)); setSeen([first, first + own]); };
  useWheel(box, (event) => {
    event.preventDefault();
    const at = from + (event.clientX - box.current!.getBoundingClientRect().left) / px;
    if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) { show(from + ((event.shiftKey ? event.deltaY || event.deltaX : event.deltaX) * (event.deltaMode ? 24 : 1)) / px, to - from); return; }
    const factor = Math.exp(event.deltaY * (event.deltaMode ? 0.05 : 0.0022));
    show(at - (at - from) * factor, (to - from) * factor);
  });
  // What plays or is stepped to stays in view.
  const T = useOf(deck, (p) => p.shown);
  useEffect(() => { if (T < from || T > to) show(T - (to - from) * 0.1, to - from); }, [T]);

  const time = (e: { clientX: number }) => { const at = from + (e.clientX - box.current!.getBoundingClientRect().left) / px; return Math.max(0, Math.min(length, Math.round(at / frame) * frame)); };
  const seek = (event: Press<HTMLElement>) => {
    if (event.button !== 0) return;
    (document.activeElement as HTMLElement | null)?.blur();
    const was = deck.playing;
    deck.pause();
    deck.seek(time(event));
    const on = () => { if (was) deck.play(); };
    drag(event, { move: (_dx, _dy, e) => deck.seek(time(e)), end: on, click: on });
  };
  /** Moves one end of the wanted part, or all of it. */
  const pull = (event: Press<HTMLElement>, what: 'from' | 'to' | 'both') => {
    if (event.button !== 0) return;
    event.stopPropagation();
    deck.pause();
    const was: [number | null, number | null] = [a, b];
    const [first, last] = [a ?? 0, b ?? length];
    const start = time(event);
    drag(event, {
      move: (_dx, _dy, e) => {
        const by = time(e) - start;
        if (what === 'both') { const own = Math.max(-first, Math.min(length - last, by)); setMarks(first + own, last + own); deck.seek(first + own); return; }
        const T = Math.max(what === 'to' ? first + frame : 0, Math.min(what === 'from' ? last - frame : length, (what === 'from' ? first : last) + by));
        setMarks(what === 'from' ? T : a, what === 'to' ? T : b);
        deck.seek(what === 'from' ? T : T - frame);
      },
      cancel: () => setMarks(...was),
      click: () => { if (what !== 'both') deck.seek(what === 'from' ? first : last - frame); },
    });
  };
  const x = (t: number) => (t - from) * px;
  const marked = a !== null || b !== null;
  return (
    <div className="tape" ref={box} role="slider" aria-label="Place in the file" aria-valuemin={0} aria-valuemax={length} aria-valuenow={Math.round(T)} aria-valuetext={clock(T)} onPointerDown={seek} style={{ height: TALL }}>
      <canvas ref={canvas} style={{ height: TALL }} aria-hidden="true" />
      {parts.map((p, i) => <i key={i} className="used" title="The film uses this part" style={{ left: x(p.from), width: Math.max(2, (p.to - p.from) * px) }} />)}
      {marked && <><i className="outside" style={{ left: 0, width: Math.max(0, x(a ?? 0)) }} /><i className="outside" style={{ left: x(b ?? length), right: 0 }} />
        <div className="wanted" style={{ left: x(a ?? 0), width: Math.max(2, ((b ?? length) - (a ?? 0)) * px) }}>
          <i className="band" title="Drag to move the part" onPointerDown={(event) => pull(event, 'both')} />
          <i className="end" data-side="from" title="Where the part begins" onPointerDown={(event) => pull(event, 'from')} />
          <i className="end" data-side="to" title="Where the part ends" onPointerDown={(event) => pull(event, 'to')} />
        </div></>}
      <i className="now" style={{ left: x(T) }} />
    </div>
  );
}

const WAYS: Array<[Way, IconName, string, string, string]> = [
  ['append', 'append', 'At the end', 'Shift F12', 'Adds it after the last clip'], ['insert', 'insert', 'Insert', 'F9', 'Puts it at the playhead of the film. What comes later makes room'], ['overwrite', 'overwrite', 'Lay over', 'F10', 'Puts it at the playhead of the film, over what is there'],
  ['top', 'top', 'On top', 'F12', 'Puts it on a track above, at the playhead of the film'], ['replace', 'swap', 'Replace', 'F11', 'Puts it in the place of the selected clip, which keeps its length'],
];
function Bar({ media }: { media: Media }) {
  const { from, to, sound } = view.use((s) => s.source)!;
  const { T, playing, length, fps } = { T: useOf(deck, (p) => p.shown), playing: useOf(deck, (p) => p.playing), length: useOf(deck, (p) => p.length), fps: 1000 / deck.frame };
  const moves = media.kind !== 'image';
  const part = (to ?? length) - (from ?? 0);
  const wants = (next: false | 'only' | undefined) => view.set({ source: { ...view.get().source!, sound: next } });
  return (
    <div className="bar-below">
      {moves && <>
        <output aria-label="Place in the file">{timecode(T, fps)}</output>
        <Button icon="back" label="One frame back" hint="←" onClick={() => deck.step(-1)} />
        <Button icon={playing ? 'pause' : 'play'} solid label={playing ? 'Pause the file' : 'Play the file'} hint="Space" onClick={() => deck.toggle()} />
        <Button icon="next" label="One frame on" hint="→" onClick={() => deck.step(1)} />
        <i className="rule" />
        <Button icon="from" label="The part begins here" hint="I" on={from !== null} onClick={() => mark('from')} />
        <Button icon="until" label="The part ends here" hint="O" on={to !== null} onClick={() => mark('until')} />
        <button type="button" className="part-length" title={from !== null || to !== null ? 'How long the part is. Click to take all of it (X)' : 'How long the file is'} data-marked={from !== null || to !== null || undefined} onClick={() => setMarks(null, null)}>{clock(part)}</button>
        {media.kind === 'video' && media.sound && <>
          <i className="rule" />
          <Button icon="video" label="With its picture" on={sound !== 'only'} onClick={() => wants(sound === 'only' ? undefined : 'only')} />
          <Button icon="speaker" label="With its sound" on={sound !== false} onClick={() => wants(sound === false ? undefined : false)} />
        </>}
      </>}
      <span className="grow" />
      <div className="ways">{WAYS.map(([way, icon, name, key, about]) => <Button key={way} icon={icon} look={way === 'append' ? 'line' : 'plain'} title={`${about} (${key})`} aria-label={name} onClick={() => void put([pieceOf(media.id)], way)}><span>{name}</span></Button>)}</div>
    </div>
  );
}
