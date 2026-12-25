import { useEffect, useMemo, useRef, useState } from 'react';
import { applyEdits, type Edit } from '../../../film/edit.ts';
import { isHeard, newFilm, walk, type Film } from '../../../film/format.ts';
import { filmTime, innerOf, lifeIn, type Inner } from '../../../film/pace.ts';
import { LOOKS } from '../../../film/library/looks.ts';
import { PIXEL_KINDS, PIXELS } from '../../../film/library/pixels.ts';
import { MOVES, type Move } from '../../../film/library/moves.ts';
import { Button, Icon } from './bits.tsx';
import { Choice, NumberField, Slider } from './fields.tsx';
import { Fold } from './inspector.tsx';
import { player, useRest } from './player.ts';
import { screen } from './screen.ts';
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

  /** What a move cannot do without, from what is selected or lies in the film. A text says what is missing. `sure` also works out places, which takes a moment. */
  const needed = (name: string, T: number, sure: boolean): object | string => {
    if (name === 'count') return ids.every((id) => /\d/.test(String(findLayer(film, id)!.text ?? ''))) ? {} : 'Works on text with a number in it';
    if (name === 'dance') { const sounds = [...walk(film.layers)].map((w) => w.layer).filter((l) => l.type === 'sound' && !l.hidden); const sound = sounds.find((l) => l.role === 'music') ?? sounds[0]; return sound ? { sound: sound.id } : 'Add music first'; }
    if (!['follow', 'aim', 'pan'].includes(name)) return {};
    const id = ids.find((i) => { const layer = findLayer(film, i)!; return !isHeard(layer) && !['camera', 'adjust', 'act'].includes(layer.type); });
    if (!id) return `Select the layer that the camera should ${name === 'follow' ? 'follow' : 'go to'}`;
    if (name === 'follow') return { layer: id };
    const to = sure ? screen.standFor(id, Math.min(T, film.length - 1000 / film.fps)) : { zoom: 1, x: 0, y: 0 };
    return !to ? `${id} is not in the picture when the camera would arrive` : name === 'aim' ? to : { x: to.x, y: to.y };
  };
  /** The edits that put a move on what is selected, and the time in which it can be seen. A text says why it cannot be done. */
  const plan = (name: string, sure = true): { edits: Edit[]; from: number; to: number } | string => {
    const move = MOVES[name]!;
    const long = length ?? move.length;
    const T = Math.round(trying.home());
    if (move.kind === 'join' && ids.length !== 2) return 'Select the two layers it should join';
    if (move.kind !== 'camera' && !ids.length) return 'Select a layer first';
    if (move.on && types.some((t) => !move.on!.includes(t))) return `Works on ${move.on.join(' and ')} layers`;
    const more = needed(name, T + long, sure);
    if (typeof more === 'string') return more;
    const given = { ...more, ...(length === null ? {} : { length }) };
    if (move.kind === 'camera') return { edits: [{ move: name, T, ...given }], from: T, to: T + (name === 'follow' ? Math.max(long, 3000) : long) };
    if (move.kind === 'join') return { edits: [{ move: name, on: ids[0], to: ids[1], T, ...given }], from: T, to: T + long };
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
                const can = plan(name, false);
                const real = () => { const it = plan(name); return typeof it === 'string' ? null : it; };
                return (
                  <button key={name} type="button" className="move" disabled={typeof can === 'string'} title={typeof can === 'string' ? can : m.about}
                    onPointerEnter={() => { const it = real(); if (it) trying.start(it.edits, it.from - 200, it.to + 350); else trying.stop(); }}
                    onClick={() => { const it = real(); if (it) { trying.stop(); void edit(it.edits, `${name}${kind === 'camera' ? '' : ` on ${ids.join(', ')}`}${out && kind === 'in and out' ? ', on the way out' : ''}`); } }}>
                    <Icon name="curve" /><span>{name}</span><small>{m.about}</small>
                  </button>
                );
              })}
            </Fold>
          );
        })}
      </div>
      <Pixels ids={ids} words={words} trying={trying} />
    </>
  );
}

const PRINTED: Array<[string, string]> = [['', 'as designed'], ['square', 'squares'], ['dot', 'dots'], ['diamond', 'diamonds'], ['line', 'lines'], ['ring', 'rings'], ['cross', 'crosses']];
/** Pictures that move by their colours alone. Those without a drawing go on what is selected, or fill the frame. */
function Pixels({ ids, words, trying }: { ids: string[]; words: string; trying: ReturnType<typeof useTrial> }) {
  const film = useFilm();
  const [mark, setMark] = useState('');
  const seen = ids.filter((id) => { const layer = findLayer(film, id)!; return !isHeard(layer) && !['camera', 'act', 'pointer'].includes(layer.type); });
  const own = seen.filter((id) => findLayer(film, id)!.effects?.some((e) => e.type === 'cycle'));
  const printed = mark ? { mark } : {};
  // Each is shown by itself, in a small film of the same shape with pixels that can be made out.
  const pictures = useMemo(() => {
    const by = 180 / Math.min(film.width, film.height);
    const small = { ...newFilm('pixels', { width: Math.max(16, Math.round(film.width * by)), height: Math.max(16, Math.round(film.height * by)), length: 4000 }), background: '#101828' };
    return Object.fromEntries(Object.entries(PIXELS).map(([name, { cycle }]) => [name, applyEdits(small, [{ pixel: name, size: mark && mark !== 'square' ? 7 : Math.max(3, Math.round(Number(cycle.size ?? 6) / 5)), ...printed }]).film]));
  }, [film.width, film.height, mark]);
  const found = PIXEL_KINDS.map(([kind, title]) => ({ kind, title, list: Object.entries(PIXELS).filter(([name, p]) => p.kind === kind && (!words || `${name} ${p.about} ${p.for} pixel`.toLowerCase().includes(words.toLowerCase()))) })).filter((k) => k.list.length);
  const goesOn = (name: string) => !PIXELS[name]!.code && seen.length > 0;
  const plan = (name: string): Edit[] => [{ pixel: name, ...printed, ...(goesOn(name) ? { on: seen } : {}) }];
  return found.length > 0 && (
    <Fold id="pixel motion" title="Pixels and halftones" extra={own.length > 0 && <Button className="quiet" onClick={() => void edit([{ pixel: null, on: own }], `No pixel motion on ${own.join(', ')}`)}>Take off</Button>}>
      <div className="property"><label title="What each pixel is printed as. All but squares are halftones">printed</label><Choice label="Printed as" value={mark} options={PRINTED} onSet={setMark} /></div>
      {found.map(({ kind, title, list }) => (
        <div key={kind} role="group" aria-label={title}>
          <p className="quiet hint">{title}{(kind === 'surface' || kind === 'halftone') && (seen.length ? `, on ${seen.join(', ')}` : ', filling the frame. Select a layer to put one on it')}</p>
          <div className="looks" onPointerLeave={trying.stop}>
            {list.map(([name, p]) => (
              <button key={name} type="button" className="look" data-pixel={name} title={`${p.about}. For ${p.for}`} onPointerEnter={() => { const T = trying.home(); const from = T > film.length - 1500 ? 0 : T; trying.start(plan(name), from, Math.min(film.length, from + 4000)); }}
                onClick={() => { trying.stop(); void edit(plan(name), `${name}${goesOn(name) ? ` on ${seen.join(', ')}` : ''}`); }}><Shot film={pictures[name]!} T={1000} width={132} rank={3} /><span>{name}</span></button>
            ))}
          </div>
        </div>
      ))}
    </Fold>
  );
}
const move = (n: number) => (n ? '' : 'Select a layer, then rest on a movement to see it on your film. Camera movements need none, unless they go to a layer or follow one.');

function life(film: Film, id: string): { from: number; to: number } {
  const visit = (layers: Film['layers'], outer: Inner): { from: number; to: number } | null => {
    for (const l of layers) {
      if (l.id === id) { const [from, to] = lifeIn(outer, l); return { from: Math.max(outer.open[0], from), to: Math.min(outer.open[1], to) }; }
      const inside = l.layers && visit(l.layers, innerOf(outer, l));
      if (inside) return inside;
    }
    return null;
  };
  return visit(film.layers, filmTime(film.length)) ?? { from: 0, to: film.length };
}

/** Plays edits that are only tried, and puts everything back afterwards. */
export function useTrial() {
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
      <div className="property"><label>strength</label><Slider label="Strength of the look" disabled={!now} value={now ? amount : 1} onTry={(to) => draft([{ look: now, amount: to }])} onSet={(to, nudged) => void edit([{ look: now, amount: to }], `Strength of ${now}`, nudged ? 'look' : undefined)} /><small>{Math.round(amount * 100)}%</small></div>
      <div className="looks" onPointerLeave={() => draft(null)}>
        <button type="button" className="look" aria-pressed={!now} onClick={() => { if (now) void edit([{ look: null }], 'No look'); }} onPointerEnter={() => draft(now ? [{ look: null }] : null)}><Shot film={plain} T={T} width={132} rank={3} /><span>none</span></button>
        {LOOK_KINDS.flatMap((kind) => Object.entries(LOOKS).filter(([, l]) => l.kind === kind)).map(([name, l]) => (
          <button key={name} type="button" className="look" aria-pressed={now === name} title={`${l.about}. For ${l.for}`} onPointerEnter={() => draft([{ look: name }])} onClick={() => void edit([{ look: name }], `Look: ${name}`)}><Shot film={pictures[name]!} T={T} width={132} rank={3} /><span>{name}</span></button>
        ))}
      </div>
    </>
  );
}
