import { useEffect, useState, type CSSProperties, type DragEvent } from 'react';
import { arrivalOf } from '../../../film/events.ts';
import { isTrack } from '../../../film/format.ts';
import { toast } from '../client.ts';
import { Button, Divider } from './bits.tsx';
import { placeAt } from './carry.ts';
import { addFiles, clipsOf, deeds, jointNow, put, rippling, type Way } from './deeds.ts';
import { Dialogs } from './dialogs.tsx';
import { usesOf } from './files.tsx';
import { Inspector } from './inspector.tsx';
import { spanNow, zoomAll, zoomBy } from './lane.ts';
import { hearAlone, keepMixing, mixing } from './mixing.ts';
import { player, type Player } from './player.ts';
import { PointerMenu } from './pointer-menu.tsx';
import { holdBefore, letGo, nudge, Preview, redo, startPointing, undo } from './preview.tsx';
import { magnets, rowsOf, snap } from './rows.ts';
import { Side } from './side.tsx';
import { deck, mark, matchFrame, meantPieces, setMarks, showFilm, turn } from './source.ts';
import { draft, drafting, edit, findLayer, measure, onAgentStep, select, studio, view } from './store.ts';
import { addMarker, setRange, Timeline } from './timeline.tsx';
import { FilmBar } from './top.tsx';
import './whereabouts.ts';
import { changeKeys } from './values.ts';

type Sizes = Record<'talk' | 'inspector' | 'timeline', number>;
/** What suits a window of this size, for everything the person has not sized. */
const usual = (): Sizes => ({ talk: innerWidth <= 1280 ? 280 : 312, inspector: innerWidth <= 1280 ? 268 : 300, timeline: innerHeight <= 800 ? 268 : innerHeight >= 1000 ? 372 : 320 });
const stored = (): Partial<Sizes> => { try { return JSON.parse(localStorage.getItem('sizes') ?? '{}'); } catch { return {}; } };
function useSizes() {
  const [own, setOwn] = useState(stored);
  const [fitting, setFitting] = useState(usual);
  useEffect(() => { const change = () => setFitting(usual()); addEventListener('resize', change); return () => removeEventListener('resize', change); }, []);
  const size = (name: keyof Sizes, least: number, most: number) => (value: number) => setOwn((now) => { const next = { ...now, [name]: Math.round(Math.max(least, Math.min(most, value))) }; localStorage.setItem('sizes', JSON.stringify(next)); return next; });
  return [{ ...fitting, ...own, timeline: Math.min(own.timeline ?? fitting.timeline, innerHeight - 260) }, size] as const;
}

/** The place where a film is made: conversation, preview, values and timeline. */
export function Studio() {
  const hidden = view.use((s) => s.hidden);
  const [sizes, size] = useSizes();
  const [dropping, setDropping] = useState<Landing['on'] | null>(null);
  useShortcuts();
  useFollowing();
  const accept = (event: DragEvent) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDropping(landing(event).on); } };
  const over = () => { setDropping(null); view.set({ line: null, reading: null }); };
  return (
    <div className="studio making" data-dropping={dropping || undefined} style={{ '--left': `${sizes.talk}px`, '--right': `${sizes.inspector}px`, '--low': `${sizes.timeline}px` } as CSSProperties}
      onDragEnter={accept} onDragOver={accept} onDragLeave={(event) => { if (!event.relatedTarget) over(); }}
      onDrop={(event) => { event.preventDefault(); const { on, spot } = landing(event); over(); const paths = [...event.dataTransfer.files].map((f) => window.desktop.pathOf(f)).filter(Boolean); if (paths.length) void addFiles(paths, on === 'files' ? null : spot); }}>
      <FilmBar />
      <div className="workspace">
        {hidden.talk ? <Button icon="left" className="bring left" label="Show conversation and files" onClick={() => view.set({ hidden: { ...hidden, talk: false } })} /> : <><Side /><Divider label="Width of the left side" along="x" value={sizes.talk} onChange={size('talk', 240, 520)} /></>}
        <Preview />
        {hidden.inspector ? <Button icon="rightside" className="bring right" label="Show the values" onClick={() => view.set({ hidden: { ...hidden, inspector: false } })} /> : <><Divider label="Width of the values" along="x" flip value={sizes.inspector} onChange={size('inspector', 260, 460)} /><Inspector /></>}
      </div>
      <Divider label="Height of the timeline" along="y" flip value={sizes.timeline} onChange={size('timeline', 190, window.innerHeight - 260)} />
      <Timeline />
      <Dialogs />
      <PointerMenu />
    </div>
  );
}

/** Where files from outside would go: onto the tracks at a time, only into the list, or into the film as it suits them. */
interface Landing { on: 'tracks' | 'files' | 'film'; spot?: { at: number; on?: string[] } }
function landing(event: DragEvent): Landing {
  if ((event.target as Element).closest('.side') && view.get().side === 'files') { view.set({ line: null, reading: null }); return { on: 'files' }; }
  const film = studio.get().film!;
  const heard = event.dataTransfer.items.length > 0 && [...event.dataTransfer.items].every((item) => item.type.startsWith('audio/'));
  const place = placeAt(event, heard, film);
  if (place?.on !== 'tracks') { view.set({ line: null, reading: null }); return { on: 'film' }; }
  const { T } = snap(place.T, view.get().snapping && !event.altKey ? magnets(film, rowsOf(film, view.get().open), new Set(), player.shown) : [], 8 / spanNow().px, player.frame);
  view.set({ line: T, reading: place.track ?? null });
  return { on: 'tracks', spot: { at: T, ...(place.track ? { on: [place.track] } : {}) } };
}

let busy = 0;
/** While the person does nothing, the playhead goes to what an agent changes or looks at. */
function useFollowing() {
  useEffect(() => {
    const touch = () => { busy = performance.now(); };
    for (const name of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(name, touch, { capture: true, passive: true });
    const free = () => view.get().follow && !player.playing && !drafting() && view.get().tool !== 'point' && performance.now() - busy > 4000;
    const off = onAgentStep((touched) => {
      const { film } = studio.get();
      if (!film || !free()) return;
      const rows = rowsOf(film, new Set(film.layers.map((l) => l.id))).filter((r) => !r.property && !r.clips && touched.includes(r.key) && r.layer.type !== 'sound');
      const row = rows[0];
      if (!row || rows.some((r) => player.T >= r.start && player.T < r.end && player.T >= (arrivalOf(film, r.key) ?? r.start) - 1)) return;
      player.reach(Math.max(row.start, arrivalOf(film, row.key) ?? row.start));
    });
    let looked = '';
    const eyes = studio.subscribe(() => {
      const look = studio.get().people.find((p) => p.looking)?.looking;
      const words = look ? `${look.from} ${look.to}` : '';
      if (words === looked) return;
      looked = words;
      if (look && free() && (player.T < look.from || player.T > look.to)) player.seek(look.from);
    });
    return () => { off(); eyes(); for (const name of ['pointerdown', 'keydown', 'wheel'] as const) window.removeEventListener(name, touch, { capture: true }); };
  }, []);
}

/** Takes away what is chosen: keys, a gap, a transition, clips or layers. Clips leave a gap unless it is to be closed. */
function removeChosen(close: boolean) {
  const { keys, selected, gap, joint } = view.get();
  const film = studio.get().film!;
  if (keys.length) { const { edits } = changeKeys(film, keys, () => null); view.set({ keys: [] }); if (edits.length) void edit(edits, `Took away ${keys.length === 1 ? 'a key' : `${keys.length} keys`}`); } else if (gap) deeds.closeGap(gap); else if (jointNow(film, joint)) deeds.plain(joint!); else if (selected.length) deeds.remove(selected, close);
}
/** J and L change speed as on an editing desk; K stops. */
function shuttle(of: Player, way: 1 | -1) {
  if (way < 0) { if (of.playing && of.speed > 0.25) of.set({ speed: of.speed / 2 }); else of.step(-1); return; }
  if (of.playing) of.set({ speed: Math.min(4, of.speed * 2) }); else { of.set({ speed: 1 }); of.play(); }
}
/** Puts the open file, or those picked in the list, on the tracks. Without any, the key keeps its usual meaning. */
function bring(way: Way): (() => void) | undefined { const pieces = meantPieces(); return pieces.length ? () => void put(pieces, way) : undefined; }

/** Takes up a tool. Blade and trim are for clips, so without any there is nothing to pick up. */
function pick(tool: 'select' | 'blade' | 'trim') {
  if (tool !== 'select' && !studio.get().film!.layers.some(isTrack)) return;
  view.set({ tool, line: null, reading: null, ...(view.get().tool === 'point' ? { about: {} } : {}) });
}

/** Lets only the sound tracks be heard on which something is selected, or all of them again. */
function soloChosen() {
  const film = studio.get().film!;
  const on = clipsOf(film);
  const { selected } = view.get();
  const ids = [...new Set(selected.flatMap((id) => { const own = on.get(id)?.track.id ?? id; return film.layers.some((l) => l.id === own && l.track === 'sound') ? [own] : []; }))];
  const { solo } = mixing.get();
  if (!ids.length && !solo.length) { toast('Select a sound track or a clip on it first'); return; }
  if (!ids.length || ids.every((id) => solo.includes(id))) mixing.set({ solo: [] }); else { mixing.set({ solo: [] }); for (const id of ids) hearAlone(id, true); }
}
/** Switches what is selected off, so that it is neither seen nor heard, or on again. */
function offChosen() {
  const film = studio.get().film!;
  const ids = view.get().selected;
  if (!ids.length) return;
  const off = ids.some((id) => !findLayer(film, id)?.hidden);
  void edit(ids.map((id) => ({ set: id, hidden: off })), `${off ? 'Switched off' : 'Switched on'} ${ids.length > 3 ? `${ids.length} layers` : ids.join(', ')}`);
}

/** Goes to the field with the speed of what is selected, or of the clip under the playhead. */
function toSpeed() {
  const ids = deeds.meant();
  if (!ids.length) return;
  select(ids);
  view.set({ tab: 'layer', hidden: { ...view.get().hidden, inspector: false } });
  requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.inspector [data-name="speed"] input')?.focus());
}

function useShortcuts() {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (!studio.get().film || event.defaultPrevented || target.closest('input:not([type="range"], [type="radio"], [type="checkbox"]), textarea, select, dialog, [popover]')) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const { selected } = view.get();
      const { shiftKey: shift, altKey: alt } = event;
      const run = (action: (() => void) | undefined) => { if (!action) return; event.preventDefault(); action(); };
      const { source, shows } = view.get();
      const filed = shows === 'source' && source ? source : null;
      /** The film's playhead, or that of the file that is open by itself. */
      const own = filed ? deck : player;
      const [from, until] = filed ? [filed.from, filed.to] : player.range ?? [null, null];
      if (event.ctrlKey || event.metaKey) {
        run(({
          z: () => (shift ? redo() : undo()), y: redo, d: () => { if (selected.length) deeds.copy(selected); }, e: () => view.set({ dialog: 'export' }),
          g: () => { if (selected.length) { if (shift) deeds.ungroup(selected.at(-1)!); else deeds.group(selected); } }, k: () => deeds.split(selected), b: () => deeds.split(selected), l: () => deeds.link(selected), r: toSpeed, t: () => deeds.fade(selected),
          a: () => select(studio.get().film!.layers.flatMap((l) => (isTrack(l) ? l.layers.map((c) => c.id) : [l.id]))),
          // Words that are marked somewhere in the window are copied as words.
          ...(getSelection()?.toString() ? {} : { c: () => deeds.keep(selected), x: () => deeds.cut(selected) }), v: () => deeds.paste(shift),
        } as Record<string, () => void>)[key]);
        return;
      }
      if (alt) { const by = shift ? 10 : 1; run(({ ArrowLeft: () => nudge(-by, 0), ArrowRight: () => nudge(by, 0), ArrowUp: () => nudge(0, -by), ArrowDown: () => nudge(0, by) } as Record<string, () => void>)[key] ?? (event.code === 'KeyX' ? () => { if (filed) setMarks(null, null); else player.set({ range: null }); } : undefined)); return; }
      if (shift && 'gslrm'.includes(key)) { run(({ m: () => keepMixing({ open: !mixing.get().open }), r: () => deeds.still(deeds.meant(), 1000), g: () => view.set({ graph: !view.get().graph }), s: () => view.set({ snapping: !view.get().snapping }), l: () => view.set({ linked: !view.get().linked }) } as Record<string, () => void>)[key]); return; }
      // What these keys write with Shift differs from one keyboard to the next.
      const place = shift ? ({ KeyI: () => own.seek(from ?? 0), KeyO: () => own.seek((until ?? own.length) - own.frame), Digit1: () => view.set({ zoom: null }), Comma: () => { if (selected.length) deeds.nudge(selected, -10); }, Period: () => { if (selected.length) deeds.nudge(selected, 10); }, BracketLeft: () => deeds.trim(deeds.meant(), 'from', !rippling()), BracketRight: () => deeds.trim(deeds.meant(), 'to', !rippling()) } as Record<string, () => void>)[event.code] : undefined;
      if (place) { run(place); return; }
      run(({
        ' ': () => own.toggle(), ArrowLeft: () => own.step(shift ? -10 : -1), ArrowRight: () => own.step(shift ? 10 : 1), Home: () => own.seek(own.bounds[0]), End: () => { own.pause(); own.seek(own.bounds[1]); },
        ArrowUp: () => jump(-1), ArrowDown: () => jump(1), F9: bring('insert'), F10: bring('overwrite'), F11: bring('replace'), F12: bring(shift ? 'append' : 'top'), f: () => { if (!matchFrame()) toast(filed ? 'The film does not show this picture' : 'No clip lies under the playhead'); }, q: turn, '?': () => view.set({ dialog: 'shortcuts' }),
        j: () => shuttle(own, -1), k: () => own.pause(), l: () => shuttle(own, 1), i: () => (filed ? mark('from') : setRange('from')), o: () => (filed ? mark('until') : setRange('until')), ...(filed ? {} : { m: addMarker }), n: startPointing, v: () => pick('select'), a: () => pick('select'), t: () => pick('trim'), b: () => pick('blade'),
        ...(filed ? {} : { c: () => { if (!event.repeat) void holdBefore(studio.get().log.findLast((e) => e.kind === 'step' && !e.undone)?.id ?? null); } }),
        s: soloChosen, d: offChosen,
        w: () => measure({ measuring: !view.get().measuring }), r: () => view.set({ ripple: !view.get().ripple }), x: () => (filed ? setMarks(null, null) : deeds.mark()), y: () => deeds.later(), ',': () => { if (selected.length) deeds.nudge(selected, -1); }, '.': () => { if (selected.length) deeds.nudge(selected, 1); },
        '[': () => deeds.trim(deeds.meant(), 'from'), ']': () => deeds.trim(deeds.meant(), 'to'), Delete: () => removeChosen(true), Backspace: () => removeChosen(false),
        '+': () => zoomBy(1.5), '=': () => zoomBy(1.5), '-': () => zoomBy(1 / 1.5), 0: zoomAll, "'": () => view.set({ guides: view.get().guides.includes('grid') ? view.get().guides.filter((g) => g !== 'grid') : [...view.get().guides, 'grid'] }),
        Escape: () => { if (drafting()) draft(null); else if (view.get().taking) view.set({ taking: null }); else if (view.get().reveal) view.set({ reveal: null }); else if (filed) showFilm(); else if (view.get().tool !== 'select') pick('select'); else if (view.get().gap || view.get().joint) view.set({ gap: null, joint: null }); else if (view.get().keys.length) view.set({ keys: [] }); else select([]); },
      } as Record<string, () => void>)[key]);
    };
    const release = (event: KeyboardEvent) => { if (event.key.toLowerCase() === 'c') letGo(); };
    window.addEventListener('keydown', press);
    window.addEventListener('keyup', release);
    return () => { window.removeEventListener('keydown', press); window.removeEventListener('keyup', release); };
  }, []);
}

/** From one moment where something happens to the next: cuts, keys, starts, ends and markers. In a file, to its marks and where parts of it are used. */
function jump(way: 1 | -1) {
  const film = studio.get().film!;
  const { source, shows } = view.get();
  if (shows === 'source' && source) { go(deck, way, [0, deck.length - deck.frame, source.from ?? 0, (source.to ?? deck.length) - deck.frame, ...(usesOf(film).get(source.id) ?? []).flatMap((u) => [u.from, u.to])]); return; }
  const { selected } = view.get();
  const on = clipsOf(film);
  // A clip is one among many: what counts then is every cut, and what moves in the clip itself.
  const chosen = selected.some((id) => on.has(id)) ? [] : selected;
  const rows = rowsOf(film, new Set(selected)).filter((r) => !r.property && (!chosen.length || chosen.includes(r.key)));
  go(player, way, [0, film.length, ...rows.flatMap((r) => (r.clips ? r.clips.flatMap((c) => [c.start, c.end]) : [r.start, r.end, ...r.moving.flatMap((m) => m.keys.map((k) => r.when(k.t)))])), ...(chosen.length ? [] : (film.markers ?? []).map((m) => m.at))]);
}
function go(of: Player, way: 1 | -1, moments: number[]) {
  const times = moments.filter((T) => T >= 0 && T <= of.length).sort((a, b) => a - b);
  const next = way > 0 ? times.find((T) => T > of.shown + 1) : times.findLast((T) => T < of.shown - 1);
  if (next !== undefined) { of.pause(); of.seek(next); }
}
