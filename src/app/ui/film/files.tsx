import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as Press } from 'react';
import { walk, type Film, type Media } from '../../../film/format.ts';
import { coverOf } from '../../../film/pace.ts';
import { useCanvas, useSize } from '../hooks.ts';
import { Button, Icon, Item, type IconName } from './bits.tsx';
import { carry } from './carry.ts';
import { addFiles, put, takeOut } from './deeds.ts';
import { onFootage, peakOf, smallAt, stillOf, waveOf } from './footage.ts';
import { openMenu } from './menu.ts';
import { clock } from './rows.ts';
import { openSource, pieceOf } from './source.ts';
import { edit, findLayer, select, studio, useFilm, view } from './store.ts';

/** Everything the film can use: footage, sounds, pictures, typefaces and colour tables. */

export const KIND_ICONS: Record<Media['kind'], IconName> = { image: 'image', video: 'video', sound: 'sound', font: 'text', lut: 'adjust' };
const GROUPS: Array<[Media['kind'] | 'all', string]> = [['all', 'All'], ['video', 'Clips'], ['sound', 'Sounds'], ['image', 'Pictures'], ['font', 'Type'], ['lut', 'LUTs']];
export const callOf = (media: Media): string => media.name ?? media.id;
/** 0:12, or 1:02:03 when it is that long. */
const lasts = (ms: number): string => { const s = Math.round(ms / 1000); const two = (n: number) => String(n).padStart(2, '0'); return ms < 9500 ? `${(ms / 1000).toFixed(1)} s` : s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`; };

/** Which parts of each file the film shows or plays, by the file. */
interface Use { layer: string; from: number; to: number; /** Shared by a picture and its sound. */ link?: string }
export function usesOf(film: Film): Map<string, Use[]> {
  const uses = new Map<string, Use[]>();
  const families = new Map((film.media ?? []).flatMap((m) => (m.family ? [[m.family, m.id]] : [])));
  const note = (id: unknown, use: Use) => { if (typeof id === 'string' && id) uses.set(id, [...(uses.get(id) ?? []), use]); };
  for (const { layer } of walk(film.layers)) {
    const [from, to] = coverOf(layer, 0, layer.length ?? film.length);
    note(layer.src, { layer: layer.id, from, to, ...(layer.link ? { link: String(layer.link) } : {}) });
    if (layer.type === 'text') note(families.get(String(layer.font)), { layer: layer.id, from: 0, to: 0 });
    for (const effect of layer.effects ?? []) note(effect.src, { layer: layer.id, from: 0, to: 0 });
  }
  return uses;
}

/** How often a file is used. A picture and its own sound count once. */
const timesOf = (uses: Use[] = []): number => new Set(uses.map((u) => u.link ?? u.layer)).size;

export function Files() {
  const film = useFilm();
  const picked = view.use((s) => s.files);
  const source = view.use((s) => s.source);
  const adding = studio.use((s) => s.adding);
  const [words, setWords] = useState('');
  const [group, setGroup] = useState<Media['kind'] | 'all'>('all');
  const [renaming, setRenaming] = useState<string | null>(null);
  const uses = useMemo(() => usesOf(film), [film]);
  const media = film.media ?? [];
  const groups = GROUPS.filter(([kind]) => kind === 'all' || media.some((m) => m.kind === kind));
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const seen = media.filter((m) => (group === 'all' || m.kind === group) && wanted.every((w) => `${callOf(m)} ${m.id} ${m.file} ${m.about ?? ''} ${m.source ?? ''} ${m.family ?? ''}`.toLowerCase().includes(w)));
  const latest = useRef(seen);
  latest.current = seen;

  const pick = (id: string, event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    const { files } = view.get();
    if (event.shiftKey && files.length) { const ids = latest.current.map((m) => m.id); const [a, b] = [ids.indexOf(files.at(-1)!), ids.indexOf(id)]; const [low, high] = [Math.min(a, b), Math.max(a, b)]; view.set({ files: [...ids.slice(Math.max(0, low), high + 1).filter((i) => i !== id), id] }); return; }
    if (event.ctrlKey || event.metaKey) { view.set({ files: files.includes(id) ? files.filter((f) => f !== id) : [...files, id] }); return; }
    view.set({ files: [id] });
  };
  const press = (event: KeyboardEvent<HTMLElement>, id: string) => {
    const tiles = [...event.currentTarget.parentElement!.querySelectorAll<HTMLElement>('.tile')];
    const i = tiles.indexOf(event.currentTarget);
    const across = tiles.findIndex((t) => t.offsetTop > tiles[0]!.offsetTop);
    const to = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - (across < 0 ? 1 : across), ArrowDown: i + (across < 0 ? 1 : across) }[event.key];
    const ids = view.get().files.includes(id) ? view.get().files : [id];
    if (to !== undefined) { const next = tiles[to]; if (next) { next.focus(); view.set({ files: [next.dataset.file!] }); } } else if (event.key === 'Enter') openSource(id); else if (event.key === 'F2') setRenaming(id); else if (event.key === 'Delete' || event.key === 'Backspace') takeOut(ids); else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div className="files">
      {media.length > 0 && <div className="seek"><Icon name="search" /><input type="search" placeholder="Find a file" aria-label="Find a file" value={words} onChange={(event) => setWords(event.target.value)} onKeyDown={(event) => event.stopPropagation()} /></div>}
      {groups.length > 2 && <div className="kinds">{groups.map(([kind, name]) => <Button key={kind} on={group === kind} onClick={() => setGroup(kind)}>{name}</Button>)}</div>}
      <div className="tiles" role="listbox" aria-label="Files" aria-multiselectable="true" onPointerDown={(event) => { if (event.target === event.currentTarget) view.set({ files: [] }); }}>
        {seen.map((m) => <Tile key={m.id} media={m} uses={[...new Set((uses.get(m.id) ?? []).map((u) => `${u.from} ${u.to}`))].join()} times={timesOf(uses.get(m.id))} picked={picked.includes(m.id)} open={source?.id === m.id} marks={source?.id === m.id ? `${source.from} ${source.to}` : ''} renaming={renaming === m.id} onRename={setRenaming} onPick={pick} onPress={press} />)}
        {!media.length && <p className="empty">Clips, sounds, pictures, typefaces and colour tables. Drop files or whole folders here, or anywhere on the window to use them at once.</p>}
        {media.length > 0 && !seen.length && <p className="empty">Nothing here is called that, and no note says it.</p>}
      </div>
      {adding ? <p className="foot" role="status"><i style={{ width: `${(100 * adding.done) / adding.of}%` }} />Adding {adding.name}{adding.of > 1 ? `, ${adding.done + 1} of ${adding.of}` : ''}</p> : !media.length && <Button look="line" icon="plus" className="first" onClick={() => void addFiles(undefined, null)}>Add files…</Button>}
    </div>
  );
}

interface TileProps {
  media: Media; /** Parts the film uses, as from to,from to. */ uses: string; times: number; picked: boolean; open: boolean; marks: string; renaming: boolean;
  onRename(id: string | null): void; onPick(id: string, event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): void; onPress(event: KeyboardEvent<HTMLElement>, id: string): void;
}
const Tile = memo(function Tile({ media, uses, times, picked, open, renaming, onRename, onPick, onPress }: TileProps) {
  const { id, kind, length } = media;
  const canvas = useRef<HTMLCanvasElement>(null);
  /** Where the pointer rests on the picture, from 0 to 1. */
  const [share, setShare] = useState<number | null>(null);
  const parts = uses ? uses.split(',').map((u) => u.split(' ').map(Number) as [number, number]) : [];
  const { from, to } = pieceOf(id);
  const looks = kind === 'video' || kind === 'sound' || kind === 'image';
  const long = (kind === 'video' || kind === 'sound') && !!length;
  const T = share !== null && long ? share * length : undefined;
  const hover = (event: Press<HTMLElement>) => { if (!long || event.buttons) return; const box = event.currentTarget.getBoundingClientRect(); setShare(Math.max(0, Math.min(0.999, (event.clientX - box.left) / box.width))); };
  const press = (event: Press<HTMLElement>) => {
    if (event.button !== 0 || (event.target as Element).closest('button, input')) return;
    const { files } = view.get();
    const plain = !event.shiftKey && !event.ctrlKey && !event.metaKey;
    if (!plain || !files.includes(id)) onPick(id, event);
    const keys = { shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey };
    carry(event, () => (view.get().files.includes(id) ? view.get().files : [id]).map(pieceOf), { picture: canvas.current, name: callOf(media), click: () => { if (plain && files.length > 1 && files.includes(id)) onPick(id, keys); } });
  };
  const about = [callOf(media), ...(media.name ? [media.id] : []), media.file, ...(media.about ? [media.about] : []), ...(media.source ? [media.source] : [])].join('\n');
  return (
    <div className="tile" role="option" tabIndex={0} aria-selected={picked} aria-label={callOf(media)} data-file={id} data-kind={kind} data-open={open || undefined} title={share === null ? about : undefined}
      onPointerDown={press} onDoubleClick={(event) => { if (!(event.target as Element).closest('input, .name')) openSource(id, T === undefined ? {} : { T }); }} onKeyDown={(event) => onPress(event, id)}
      onContextMenu={(event) => { if (!view.get().files.includes(id)) onPick(id, { shiftKey: false, ctrlKey: false, metaKey: false }); openMenu(event, { file: id }); }}>
      <div className="thumb" onPointerMove={hover} onPointerLeave={() => setShare(null)}>
        {looks ? <Thumb media={media} T={T} canvas={canvas} /> : <span className="type">{kind === 'font' ? <b style={{ fontFamily: `"${media.family}"` }}>Aa</b> : <Icon name="adjust" />}</span>}
        {long && <span className="parts">{parts.map(([a, b], i) => <i key={i} style={{ left: `${(100 * a) / length}%`, width: `${(100 * (Math.min(b, length) - a)) / length}%` }} />)}{(from !== undefined || to !== undefined) && <i className="wanted" style={{ left: `${(100 * (from ?? 0)) / length}%`, width: `${(100 * ((to ?? length) - (from ?? 0))) / length}%` }} />}</span>}
        {T !== undefined && <><i className="here" style={{ left: `${share! * 100}%` }} /><small className="time">{clock(T, 0)}</small></>}
        <Button icon="more" label="What can be done with it" onClick={(event) => { if (!view.get().files.includes(id)) view.set({ files: [id] }); openMenu(event, { file: id }); }} />
      </div>
      <Called media={media} renaming={renaming} onRename={onRename} />
      <small>{long ? lasts(length) : kind === 'image' ? `${media.width} × ${media.height}` : kind === 'font' ? media.family : 'colour table'}{times > 0 && <em title={`Used ${times === 1 ? 'once' : `${times} times`} in the film`}>{times}×</em>}</small>
    </div>
  );
});

/** A name that turns into a field. */
function Called({ media, renaming, onRename }: { media: Media; renaming: boolean; onRename(id: string | null): void }) {
  const name = callOf(media);
  if (!renaming) return <span className="name" onDoubleClick={() => onRename(media.id)}>{name}</span>;
  return <input className="name" autoFocus defaultValue={name} aria-label="Name of the file" onFocus={(event) => event.target.select()} onPointerDown={(event) => event.stopPropagation()}
    onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { event.currentTarget.value = name; event.currentTarget.blur(); } }}
    onBlur={(event) => { onRename(null); const to = event.target.value.trim(); if (to !== name) void edit([{ file: media.id, name: to === media.id ? null : to || null }], to ? `Called ${name} ${to}` : `${media.id} has its own name again`); }} />;
}

/** A small picture of a file, at a time of it. It is drawn once someone can see it. */
function Thumb({ media, T, canvas }: { media: Media; T: number | undefined; canvas: React.RefObject<HTMLCanvasElement | null> }) {
  const url = studio.use((s) => s.url);
  const [box, { width, height }] = useSize<HTMLSpanElement>();
  const [near, setNear] = useState(false);
  const [arrived, setArrived] = useState(0);
  const complete = useRef(false);
  useLayoutEffect(() => { const watch = new IntersectionObserver(([entry]) => { if (entry!.isIntersecting) setNear(true); }, { rootMargin: '200px' }); watch.observe(box.current!); return () => watch.disconnect(); }, []);
  useEffect(() => onFootage(() => { if (!complete.current) setArrived((n) => n + 1); }), []);
  useCanvas(canvas, near ? width : 0, height, (context) => {
    complete.current = true;
    if (media.kind === 'sound') {
      const wave = waveOf(url, { src: media.id });
      context.fillStyle = '#e2e2e2';
      context.fillRect(0, 0, width, height);
      context.fillStyle = '#6d6d6d';
      if (!wave) { complete.current = false; return; }
      const each = (media.length ?? 0) / 10 / width;
      for (let x = 0; x < width; x++) { const [low, high] = peakOf(wave, x * each, (x + 1) * each); const [up, down] = [high ** 0.7, (-low) ** 0.7]; context.fillRect(x, height / 2 - up * height * 0.42, 1, Math.max(1, (up + down) * height * 0.42)); }
      return;
    }
    const length = media.length ?? 1000;
    const small = media.kind === 'image' ? stillOf(url, media) : smallAt(url, media, T ?? length * 0.3, length / (T === undefined ? 32 : width), [0, length]);
    context.fillStyle = '#111';
    context.fillRect(0, 0, width, height);
    if (!small) { context.fillStyle = '#d2d2d2'; context.fillRect(0, 0, width, height); complete.current = false; return; }
    const scale = Math.min(width / small.width, height / small.height);
    const [w, h] = [small.width * scale, small.height * scale];
    if (media.alpha) { context.fillStyle = '#c9c9c9'; context.fillRect(0, 0, width, height); }
    context.drawImage(small.picture, small.x, small.y, small.width, small.height, (width - w) / 2, (height - h) / 2, w, h);
  }, [media, T, url, near, arrived]);
  return <span ref={box} className="picture"><canvas ref={canvas} aria-hidden="true" /></span>;
}

/** What can be done with files. Shown at the pointer. */
export function FileItems({ id }: { id: string }) {
  const film = studio.use((s) => s.film!);
  const files = view.use((s) => s.files);
  const folder = studio.use((s) => s.folder);
  const media = film.media?.find((m) => m.id === id);
  if (!media) return null;
  const ids = files.includes(id) ? files : [id];
  const pieces = ids.map(pieceOf);
  const looks = ['video', 'sound', 'image'].includes(media.kind);
  const users = [...new Set(ids.flatMap((i) => (usesOf(film).get(i) ?? []).map((u) => u.layer)))].filter((l) => findLayer(film, l));
  return (
    <>
      {looks && <>
        <Item icon="eye" note="Enter" onClick={() => openSource(id)}>Look through it</Item>
        <hr />
        <Item icon="append" note="Shift F12" onClick={() => void put(pieces, 'append')}>Add at the end</Item>
        <Item icon="insert" note="F9" onClick={() => void put(pieces, 'insert')}>Insert at the playhead</Item>
        <Item icon="overwrite" note="F10" onClick={() => void put(pieces, 'overwrite')}>Lay over the playhead</Item>
        <Item icon="top" note="F12" onClick={() => void put(pieces, 'top')}>On a track above</Item>
        <Item icon="swap" note="F11" disabled={ids.length > 1} onClick={() => void put(pieces, 'replace')}>In the place of a clip</Item>
        <hr />
      </>}
      {users.length > 0 && <Item icon="target" onClick={() => select(users)}>Select where it is used</Item>}
      <Item onClick={() => { const name = document.querySelector<HTMLElement>(`.tile[data-file="${CSS.escape(id)}"] .name`); name?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); }}>Rename</Item>
      <Item icon="folder" onClick={() => window.desktop.showFile(`${folder}/${media.file}`)}>Show in its folder</Item>
      <hr />
      <Item icon="trash" note="Delete" onClick={() => takeOut(ids)}>Take out of the film</Item>
    </>
  );
}
