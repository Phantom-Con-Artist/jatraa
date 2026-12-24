import { useEffect, useMemo, useRef, useState } from 'react';
import { applyEdits, type Edit } from '../../../film/edit.ts';
import { skipOf, type Film } from '../../../film/format.ts';
import { LOOKS } from '../../../film/library/looks.ts';
import { MOVES, type Move } from '../../../film/library/moves.ts';
import { Button, Icon } from './bits.tsx';
import { NumberField } from './fields.tsx';
import { Fold } from './inspector.tsx';
import { player, useRest } from './player.ts';
import { draft, edit, findLayer, useFilm, view } from './store.ts';
import { Shot } from './talk.tsx';
import { outermost } from './deeds.ts';

const KINDS: Array<[Move['kind'], string]> = [['in and out', 'Arrive and leave'], ['accent', 'Emphasis'], ['loop', 'Keep moving'], ['camera', 'Camera'], ['join', 'From one to the next']];
const MS = { kind: 'number', rest: 0, about: '', unit: 'ms', min: 40, step: 20 } as const;

/** Ready-made movements. Resting on one plays it on the real film; a click keeps it. */
export function Moves() {
  const film = useFilm();
  const selected = view.use((s) => s.selected);
  const [words, setWords] = useState('');
  const [out, setOut] = useState(false);
  const [length, setLength] = useState<number | null>(null);
  const trying = useTrial();
  const ids = useMemo(() => outermost(film, selected), [film, selected]);
  const types = ids.map((id) => findLayer(film, id)!.type);

  /** The edits that put a move on what is selected, and the time in which it can be seen. */
  const plan = (name: string): { edits: Edit[]; from: number; to: number } | null => {
    const move = MOVES[name]!;
    const long = length ?? move.length;
    const T = Math.round(trying.home());
    const given = length === null ? {} : { length };
    if (move.kind === 'camera') return { edits: [{ move: name, T, ...given }], from: T, to: T + long };
    if (move.kind === 'join') return ids.length === 2 ? { edits: [{ move: name, on: ids[0], to: ids[1], T, ...given }], from: T, to: T + long } : null;
    if (!ids.length || (move.on && types.some((t) => !move.on!.includes(t)))) return null;
    if (move.kind === 'accent') return { edits: [{ move: name, on: ids, T, ...given }], from: T, to: T + long + (ids.length - 1) * 80 };
    const lives = ids.map((id) => life(film, id));
    if (move.kind === 'loop') return { edits: [{ move: name, on: ids, ...given }], from: T, to: T + Math.max(long, 2000) };
    return out ? { edits: [{ move: name, on: ids, out: true, ...given }], from: Math.max(...lives.map((l) => l.to)) - long, to: Math.max(...lives.map((l) => l.to)) } : { edits: [{ move: name, on: ids, ...given }], from: Math.min(...lives.map((l) => l.from)), to: Math.min(...lives.map((l) => l.from)) + long + (ids.length - 1) * 80 };
  };
  const tell = move(ids.length);
  return (
    <>
      <div className="seek"><Icon name="search" /><input type="search" placeholder="Find a movement" aria-label="Find a movement" value={words} onChange={(event) => setWords(event.target.value)} onKeyDown={(event) => event.stopPropagation()} /></div>
      <div className="options">
        <span className="choices"><Button on={!out} onClick={() => setOut(false)}>Arrive</Button><Button on={out} onClick={() => setOut(true)}>Leave</Button></span>
        <NumberField label="Length" value={length ?? 0} mixed={length === null} spec={MS} onTry={() => {}} onSet={(n) => setLength(n || null)} />
        {length !== null && <Button icon="close" label="Usual length" onClick={() => setLength(null)} />}
      </div>
      {!ids.length && <p className="quiet hint">{tell}</p>}
      <div className="moves" onPointerLeave={trying.stop}>
        {KINDS.map(([kind, title]) => {
          const list = Object.entries(MOVES).filter(([name, m]) => m.kind === kind && (!words || `${name} ${m.about}`.toLowerCase().includes(words.toLowerCase())));
          return list.length > 0 && (
            <Fold key={kind} id={`moves ${kind}`} title={title}>
              {list.map(([name, m]) => {
                const can = plan(name);
                return (
                  <button key={name} type="button" className="move" disabled={!can} title={can ? m.about : kind === 'join' ? 'Select the two layers it should join' : m.on && ids.length ? `Works on ${m.on.join(' and ')} layers` : 'Select a layer first'}
                    onPointerEnter={() => { if (can) trying.start(can.edits, can.from - 200, can.to + 350); else trying.stop(); }}
                    onClick={() => { if (can) { trying.stop(); void edit(can.edits, `${name}${kind === 'camera' ? '' : ` on ${ids.join(', ')}`}${out && kind === 'in and out' ? ', on the way out' : ''}`); } }}>
                    <Icon name="curve" /><span>{name}</span><small>{m.about}</small>
                  </button>
                );
              })}
            </Fold>
          );
        })}
      </div>
    </>
  );
}
const move = (n: number) => (n ? '' : 'Select a layer, then rest on a movement to see it on your film. Camera movements need no selection.');

function life(film: Film, id: string): { from: number; to: number } {
  const visit = (layers: Film['layers'], from: number, to: number): { from: number; to: number } | null => {
    for (const l of layers) {
      const start = from + (l.at ?? 0);
      const end = l.length === undefined ? to : Math.min(to, start + l.length);
      if (l.id === id) return { from: start, to: end };
      const inside = l.layers && visit(l.layers, start - skipOf(l), end);
      if (inside) return { from: Math.max(start, inside.from), to: inside.to };
    }
    return null;
  };
  return visit(film.layers, 0, film.length) ?? { from: 0, to: film.length };
}

/** Plays edits that are only tried, and puts everything back afterwards. */
function useTrial() {
  const was = useRef<{ T: number; range: [number, number] | null; playing: boolean } | null>(null);
  const timer = useRef(0);
  const stop = () => {
    clearTimeout(timer.current);
    if (!was.current) return;
    const { T, range } = was.current;
    was.current = null;
    player.pause();
    player.set({ range });
    draft(null);
    player.seek(T);
  };
  const start = (edits: Edit[], from: number, to: number) => {
    clearTimeout(timer.current);
    // Passing over the list on the way elsewhere plays nothing.
    timer.current = window.setTimeout(() => {
      was.current ??= { T: player.T, range: player.range, playing: player.playing };
      draft(edits);
      player.playRange(from, to);
    }, 140);
  };
  useEffect(() => stop, []);
  return { start, stop, home: () => was.current?.T ?? player.shown };
}

const LOOK_KINDS = ['natural', 'film', 'mood', 'one colour', 'graphic'] as const;
/** Colour gradings, each shown on the film's own picture at the playhead. */
export function Looks() {
  const film = useFilm();
  const T = useRest();
  const layer = findLayer(film, 'look');
  const now = layer?.type === 'adjust' && typeof layer.note === 'string' && layer.note in LOOKS ? layer.note : null;
  const amount = typeof layer?.opacity === 'number' ? layer.opacity : 1;
  const plain = useMemo(() => (now ? applyEdits(film, [{ look: null }]).film : film), [film, now]);
  const pictures = useMemo(() => Object.fromEntries(Object.keys(LOOKS).map((name) => [name, applyEdits(plain, [{ look: name }]).film])), [plain]);
  useEffect(() => () => draft(null), []);
  return (
    <>
      <div className="property"><label>strength</label><input type="range" aria-label="Strength of the look" min={0} max={1} step={0.01} disabled={!now} value={now ? amount : 1} onChange={(event) => draft([{ look: now, amount: Number(event.target.value) }])} onPointerUp={(event) => void edit([{ look: now, amount: Number(event.currentTarget.value) }], `Strength of ${now}`)} onKeyUp={(event) => void edit([{ look: now, amount: Number(event.currentTarget.value) }], `Strength of ${now}`, 'look')} /><small>{Math.round(amount * 100)}%</small></div>
      <div className="looks" onPointerLeave={() => draft(null)}>
        <button type="button" className="look" aria-pressed={!now} onClick={() => { if (now) void edit([{ look: null }], 'No look'); }} onPointerEnter={() => draft(now ? [{ look: null }] : null)}><Shot film={plain} T={T} width={132} rank={3} /><span>none</span></button>
        {LOOK_KINDS.flatMap((kind) => Object.entries(LOOKS).filter(([, l]) => l.kind === kind)).map(([name, l]) => (
          <button key={name} type="button" className="look" aria-pressed={now === name} title={`${l.about}. For ${l.for}`} onPointerEnter={() => draft([{ look: name }])} onClick={() => void edit([{ look: name }], `Look: ${name}`)}><Shot film={pictures[name]!} T={T} width={132} rank={3} /><span>{name}</span></button>
        ))}
      </div>
    </>
  );
}
