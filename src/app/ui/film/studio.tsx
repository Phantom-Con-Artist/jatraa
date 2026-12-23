import { useEffect, useState, type CSSProperties, type DragEvent } from 'react';
import { arrivalOf } from '../../../film/events.ts';
import { Button, Divider } from './bits.tsx';
import { Dialogs } from './dialogs.tsx';
import { Inspector, layerDeeds } from './inspector.tsx';
import { zoomAll, zoomBy } from './lane.ts';
import { player } from './player.ts';
import { holdBefore, letGo, nudge, Preview, redo, startPointing, undo } from './preview.tsx';
import { rowsOf } from './rows.ts';
import { draft, drafting, edit, onAgentStep, select, studio, view } from './store.ts';
import { Talk } from './talk.tsx';
import { addFiles, addMarker, setRange, Timeline } from './timeline.tsx';
import { FilmBar } from './top.tsx';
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
  const [dropping, setDropping] = useState(false);
  useShortcuts();
  useFollowing();
  const accept = (event: DragEvent) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDropping(true); } };
  return (
    <div className="studio making" data-dropping={dropping || undefined} style={{ '--left': `${sizes.talk}px`, '--right': `${sizes.inspector}px`, '--low': `${sizes.timeline}px` } as CSSProperties}
      onDragEnter={accept} onDragOver={accept} onDragLeave={(event) => { if (!event.relatedTarget) setDropping(false); }}
      onDrop={(event) => { event.preventDefault(); setDropping(false); const paths = [...event.dataTransfer.files].map((f) => window.desktop.pathOf(f)).filter(Boolean); if (paths.length) void addFiles(paths); }}>
      <FilmBar />
      <div className="workspace">
        {hidden.talk ? <Button icon="left" className="bring left" label="Show the conversation" onClick={() => view.set({ hidden: { ...hidden, talk: false } })} /> : <><Talk /><Divider label="Width of the conversation" along="x" value={sizes.talk} onChange={size('talk', 240, 520)} /></>}
        <Preview />
        {hidden.inspector ? <Button icon="rightside" className="bring right" label="Show the values" onClick={() => view.set({ hidden: { ...hidden, inspector: false } })} /> : <><Divider label="Width of the values" along="x" flip value={sizes.inspector} onChange={size('inspector', 260, 460)} /><Inspector /></>}
      </div>
      <Divider label="Height of the timeline" along="y" flip value={sizes.timeline} onChange={size('timeline', 190, window.innerHeight - 260)} />
      <Timeline />
      <Dialogs />
    </div>
  );
}

let busy = 0;
/** While the person does nothing, the playhead goes to what an agent changes or looks at. */
function useFollowing() {
  useEffect(() => {
    const touch = () => { busy = performance.now(); };
    for (const name of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(name, touch, { capture: true, passive: true });
    const free = () => view.get().follow && !player.playing && !drafting() && view.get().tool === 'select' && performance.now() - busy > 4000;
    const off = onAgentStep((touched) => {
      const { film } = studio.get();
      if (!film || !free()) return;
      const rows = rowsOf(film, new Set(film.layers.map((l) => l.id))).filter((r) => !r.property && touched.includes(r.key) && r.layer.type !== 'sound');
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

function removeChosen() {
  const { keys, selected } = view.get();
  const film = studio.get().film!;
  if (keys.length) { const { edits } = changeKeys(film, keys, () => null); view.set({ keys: [] }); if (edits.length) void edit(edits, `Took away ${keys.length === 1 ? 'a key' : `${keys.length} keys`}`); } else if (selected.length) layerDeeds.remove(selected);
}
/** J and L change speed as on an editing desk; K stops. */
function shuttle(way: 1 | -1) {
  if (way < 0) { if (player.playing && player.speed > 0.25) player.set({ speed: player.speed / 2 }); else player.step(-1); return; }
  if (player.playing) player.set({ speed: Math.min(4, player.speed * 2) }); else { player.set({ speed: 1 }); player.play(); }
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
      if (event.ctrlKey || event.metaKey) {
        run(({
          z: () => (shift ? redo() : undo()), y: redo, d: () => { if (selected.length) layerDeeds.copy(selected); }, e: () => view.set({ dialog: 'export' }),
          g: () => { if (selected.length) { if (shift) layerDeeds.ungroup(selected.at(-1)!); else layerDeeds.group(selected); } }, k: () => { if (selected.length) layerDeeds.split(selected); },
          a: () => select(studio.get().film!.layers.map((l) => l.id)),
        } as Record<string, () => void>)[key]);
        return;
      }
      if (alt) { const by = shift ? 10 : 1; run(({ ArrowLeft: () => nudge(-by, 0), ArrowRight: () => nudge(by, 0), ArrowUp: () => nudge(0, -by), ArrowDown: () => nudge(0, by) } as Record<string, () => void>)[key]); return; }
      if (shift && 'gs1'.includes(key.toLowerCase())) { run(({ g: () => view.set({ graph: !view.get().graph }), s: () => view.set({ snapping: !view.get().snapping }) } as Record<string, () => void>)[key]); return; }
      if (event.code === 'Digit1' && shift) { run(() => view.set({ zoom: null })); return; }
      run(({
        ' ': () => player.toggle(), ArrowLeft: () => player.step(shift ? -10 : -1), ArrowRight: () => player.step(shift ? 10 : 1), Home: () => player.seek(player.bounds[0]), End: () => { player.pause(); player.seek(player.bounds[1]); },
        ArrowUp: () => jump(-1), ArrowDown: () => jump(1), '?': () => view.set({ dialog: 'shortcuts' }),
        j: () => shuttle(-1), k: () => player.pause(), l: () => shuttle(1), i: () => setRange('from'), o: () => setRange('until'), m: addMarker, n: startPointing, v: () => view.set({ tool: 'select', about: {} }),
        b: () => { if (!event.repeat) void holdBefore(studio.get().log.findLast((e) => e.kind === 'step' && !e.undone)?.id ?? null); },
        '[': () => { if (selected.length) layerDeeds.start(selected); }, ']': () => { if (selected.length) layerDeeds.end(selected); }, Delete: removeChosen, Backspace: removeChosen,
        '+': () => zoomBy(1.5), '=': () => zoomBy(1.5), '-': () => zoomBy(1 / 1.5), 0: zoomAll, "'": () => view.set({ guides: view.get().guides.includes('grid') ? view.get().guides.filter((g) => g !== 'grid') : [...view.get().guides, 'grid'] }),
        Escape: () => { if (drafting()) draft(null); else if (view.get().tool === 'point') view.set({ tool: 'select', about: {} }); else if (view.get().keys.length) view.set({ keys: [] }); else select([]); },
      } as Record<string, () => void>)[key]);
    };
    const release = (event: KeyboardEvent) => { if (event.key.toLowerCase() === 'b') letGo(); };
    window.addEventListener('keydown', press);
    window.addEventListener('keyup', release);
    return () => { window.removeEventListener('keydown', press); window.removeEventListener('keyup', release); };
  }, []);
}

/** From one moment where something happens to the next: keys, starts, ends and markers. */
function jump(way: 1 | -1) {
  const film = studio.get().film!;
  const chosen = view.get().selected;
  const rows = rowsOf(film, new Set(chosen)).filter((r) => !r.property && (!chosen.length || chosen.includes(r.key)));
  const times = [...new Set([0, film.length, ...rows.flatMap((r) => [r.start, r.end, ...r.moving.flatMap((m) => m.keys.map((k) => r.start + k.t))]), ...(chosen.length ? [] : (film.markers ?? []).map((m) => m.at))])].filter((T) => T >= 0 && T <= film.length).sort((a, b) => a - b);
  const next = way > 0 ? times.find((T) => T > player.shown + 1) : times.findLast((T) => T < player.shown - 1);
  if (next !== undefined) { player.pause(); player.seek(next); }
}
