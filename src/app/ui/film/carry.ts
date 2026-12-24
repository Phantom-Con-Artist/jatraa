import { isTrack, type Film, type Media } from '../../../film/format.ts';
import type { Edit } from '../../../film/edit.ts';
import { drag } from '../hooks.ts';
import { board, heightAt } from './clips.tsx';
import { editsFor, freely, tracksOf, type Piece } from './deeds.ts';
import { spanNow } from './lane.ts';
import { player } from './player.ts';
import { clock, magnets, rowsOf, snap } from './rows.ts';
import { draft, edit, findLayer, select, studio, view } from './store.ts';

/** Files on their way from the list, the viewer or another program to a place in the film. */

/** Where something would go that is let go here. */
export type Place = { on: 'tracks'; T: number; track?: string; /** A track that does not exist yet. */ fresh?: boolean } | { on: 'frame'; x: number; y: number } | null;

/** What lies under the pointer, in the film as it was when the drag began: a track that is only tried out must not count. `heard` is for sounds, which have tracks of their own. */
export function placeAt({ clientX, clientY }: { clientX: number; clientY: number }, heard: boolean, film: Film, all = board.rows): Place {
  const under = document.elementFromPoint(clientX, clientY);
  if (under?.closest('.preview .ground') && view.get().shows === 'film') {
    const box = document.querySelector('.preview .frame')!.getBoundingClientRect();
    const share = [(clientX - box.left) / box.width - 0.5, (clientY - box.top) / box.height - 0.5] as const;
    if (Math.abs(share[0]) > 0.5 || Math.abs(share[1]) > 0.5) return null;
    // Close to the middle is the middle.
    const [x, y] = share.map((s, i) => (Math.abs(s) < 0.06 ? 0 : Math.round(s * (i ? film.height : film.width)))) as [number, number];
    return { on: 'frame', x, y };
  }
  if (!under?.closest('.timeline .tracks') || view.get().graph) return null;
  const lane = document.querySelector('.timeline .ruler')!.getBoundingClientRect();
  const { from, px } = spanNow();
  const T = Math.max(0, from + (clientX - lane.left) / px);
  const kind = heard ? 'sound' : 'picture';
  const lanes = tracksOf(film).filter((t) => !t.locked);
  const rows = all.filter((r) => r.clips && lanes.some((t) => t.id === r.layer.id));
  const y = heightAt(clientY);
  const over = rows.find((r) => y >= r.top && y < r.top + r.height);
  if (over && (over.layer.track === kind || !heard)) return { on: 'tracks', T, track: over.key };
  const same = rows.filter((r) => r.layer.track === kind);
  // Beyond the last one of its kind there is room for another.
  if (same.length && (heard ? y > same.at(-1)!.top + same.at(-1)!.height : y < same[0]!.top)) { let n = 1; while (findLayer(film, `${heard ? 'A' : 'V'}${n}`)) n++; return { on: 'tracks', T, track: `${heard ? 'A' : 'V'}${n}`, fresh: true }; }
  return { on: 'tracks', T };
}

/** Takes files along with the pointer. Over the tracks they lie where they would go, with Ctrl they make room; on the picture they become a layer there. */
export function carry(event: { currentTarget: Element; pointerId: number; clientX: number; clientY: number }, wanted: () => Piece[], { picture, name, click }: { picture?: HTMLCanvasElement | null; name: string; click?(event: PointerEvent): void }) {
  let ghost: HTMLElement | null = null;
  let plan: { edits: Edit[]; film: Film; made: string[]; what: string } | null = null;
  let [pieces, film, heard, targets, rows] = [[] as Piece[], studio.get().film!, false, [] as number[], board.rows];
  let said = '';
  const { span } = view.get();

  const begin = () => {
    film = studio.get().film!;
    ({ rows } = board);
    const media = new Map((film.media ?? []).map((m) => [m.id, m]));
    pieces = wanted().filter((p) => ['video', 'image', 'sound'].includes(media.get(p.id)?.kind ?? ''));
    heard = pieces.length > 0 && pieces.every((p) => media.get(p.id)!.kind === 'sound' || p.sound === 'only');
    targets = view.get().snapping ? magnets(film, rowsOf(film, view.get().open), new Set(), player.shown) : [];
    ghost = document.createElement('div');
    ghost.className = 'ghost';
    if (picture?.width) { const copy = document.createElement('canvas'); copy.width = picture.width; copy.height = picture.height; copy.getContext('2d')!.drawImage(picture, 0, 0); ghost.append(copy); }
    ghost.append(Object.assign(document.createElement('span'), { textContent: pieces.length > 1 ? `${pieces.length} files` : name }));
    document.querySelector('.studio')!.append(ghost);
    if (span === null) view.set({ span: spanNow() }); // the film gets longer meanwhile and must not slide away under the pointer
  };
  /** What letting go here would do. */
  const planAt = (e: PointerEvent): typeof plan => {
    const place = pieces.length ? placeAt(e, heard, film, rows) : null;
    if (!place) return null;
    if (place.on === 'frame') {
      const one = film.media!.find((m): m is Media => m.id === pieces[0]!.id)!;
      if (heard || pieces.length > 1) return null;
      const what = `Put ${name} on the picture`;
      if (one.kind === 'image' || !film.layers.some(isTrack)) { const add = { ...freely(film, one), x: place.x, y: place.y } as Edit; return { ...editsOf([{ add }, ...(one.sound ? [{ add: { id: `${String(add.id)}_sound`, type: 'sound', src: one.id, at: add.at } }] : [])]), what, made: [String(add.id)] }; }
      // Where there are tracks, a clip lies on one above, at half the size.
      const { edits } = editsFor(film, pieces, 'top', { at: player.shown });
      return { ...editsOf([{ ...edits[0]!, scale: 0.5, x: place.x, y: place.y }]), what, made: [] };
    }
    const how = e.ctrlKey || e.metaKey ? 'insert' : 'overwrite';
    const on = place.track ? [place.track] : [];
    const { px } = spanNow();
    const first = editsFor(film, pieces, how, { at: snap(place.T, [], 0, player.frame).T, on });
    const [start, end] = [Math.min(...first.made.map((c) => c.start)), Math.max(...first.made.map((c) => c.end))];
    // Whichever end comes close to something meets it.
    const near = e.altKey ? [] : [start, end].flatMap((edge) => { const { met } = snap(edge, targets, 8 / px, player.frame); return met === null ? [] : [met - edge]; }).sort((a, b) => Math.abs(a) - Math.abs(b));
    const made = near.length && Math.abs(near[0]!) > 0.01 ? editsFor(film, pieces, how, { at: Math.max(0, snap(start + near[0]!, [], 0, player.frame).T), on }) : first;
    const at = Math.min(...made.made.map((c) => c.start));
    const track = made.made.find((c) => !c.clip.link || c.track.track === 'picture')?.track.id;
    view.set({ line: at, reading: `${track ?? ''}${how === 'insert' ? ', makes room' : ''}` });
    return { edits: made.edits, film: made.film, made: made.made.map((c) => c.clip.id), what: `${how === 'insert' ? 'Inserted' : 'Put'} ${pieces.length > 1 ? `${pieces.length} files` : name} at ${clock(at)}` };
  };
  const editsOf = (edits: Edit[]) => ({ edits, film });
  const over = () => { ghost?.remove(); view.set({ line: null, reading: null, ...(span === null ? { span: null } : {}) }); };
  drag(event, {
    move: (_dx, _dy, e) => {
      if (!ghost) begin();
      ghost!.style.translate = `${e.clientX + 10}px ${e.clientY + 8}px`;
      const key = `${e.clientX} ${e.clientY} ${e.ctrlKey} ${e.metaKey} ${e.altKey}`;
      if (key === said) return;
      said = key;
      const before = plan;
      try { plan = planAt(e); } catch { plan = null; }
      if (!plan) view.set({ line: null, reading: null });
      ghost!.toggleAttribute('data-there', !!plan);
      if (plan) draft(plan.edits, plan.film === film ? undefined : plan.film); else if (before) draft(null);
    },
    end: () => {
      over();
      const last = plan;
      if (!last) { draft(null); return; }
      void edit(last.edits, last.what).then((touched) => { if (touched) select(last.made.length ? last.made : touched.filter((id) => !isTrack(findLayer(studio.get().film, id)))); });
    },
    cancel: () => { over(); draft(null); },
    click,
  });
}
