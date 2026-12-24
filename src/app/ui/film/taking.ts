import type { PointerEvent as Press } from 'react';
import type { Points } from '../../../film/curve.ts';
import type { Edit } from '../../../film/edit.ts';
import { formatPath, pathBounds, transformPath } from '../../../film/path.ts';
import { toast } from '../client.ts';
import { drag } from '../hooks.ts';
import { alongOf, colourAt, greyOf, lineOf, movePoint, outlineOf, rangeOf, reaching, reachingCurve, reachOf, withPoint, written, type Rgb } from './colours.ts';
import { onto, type Point } from './handles.ts';
import { paramsNow } from './handling.ts';
import { player } from './player.ts';
import { screen } from './screen.ts';
import { groundOf } from './shapes.ts';
import { draft, edit, findLayer, studio, view, type Taking } from './store.ts';
import { rawIn, setEdit } from './values.ts';

/** Colours and outlines taken from the frame for an effect. */
export const ADVICE: Record<Taking['what'], string> = {
  pick: 'Click a colour, or draw over everything that has it',
  grey: 'Click something that should be grey or white',
  curve: 'Click a colour and pull it up or down',
  outline: 'Draw around the part it should work on',
  part: 'Click the part of the page that you mean',
};

/** An effect by its address, such as sky.grade. */
export const splitEffect = (address: string): [layer: string, effect: string] => { const dot = address.indexOf('.'); return [address.slice(0, dot), address.slice(dot + 1)]; };

/** Begins to take something from the frame, or stops when that is what was being done. */
export function startTaking(taking: Taking) {
  const now = view.get().taking;
  const same = now?.effect === taking.effect && now.what === taking.what && now.curve === taking.curve;
  player.pause();
  view.set({ taking: same ? null : taking, tool: 'select', shows: 'film' });
}

export function take(event: Press<HTMLDivElement>, taking: Taking, start: Point, spot: (e: PointerEvent) => Point, show: (line: string | null) => void) {
  if (taking.what === 'part') return; // those can be clicked themselves
  const film = studio.get().film!;
  const [id, effect] = splitEffect(taking.effect);
  const layer = findLayer(film, id);
  const place = screen.scene?.places.get(id);
  if (!layer || !place) { view.set({ taking: null }); return; }
  const t = screen.scene!.localAt(place, player.shown);
  const set = (values: Record<string, unknown>): Edit[] => Object.entries(values).map(([name, value]) => setEdit(`${id}.${effect}.${name}`, rawIn(layer, `${effect}.${name}`), value, t));
  let edits: Edit[] = [];
  const attempt = (values: Record<string, unknown>) => { edits = set(values); draft(edits); };
  const over = (words: string, stay = false) => { show(null); if (!stay) view.set({ taking: null }); if (edits.length) void edit(edits, words); else draft(null); };
  const cancel = () => { show(null); draft(null); };

  if (taking.what === 'outline') {
    const ground = groundOf(screen.seen(), id);
    if (!ground) { toast(`${id} is not to be seen here`); view.set({ taking: null }); return; }
    const points: Point[] = [start];
    const near = 1.5 * (film.width / screen.canvas.clientWidth);
    drag(event, {
      move: (_dx, _dy, e) => { const p = spot(e); const last = points.at(-1)!; if (Math.hypot(p[0] - last[0], p[1] - last[1]) > near * 2) points.push(p); show(`M${points.map((q) => q.map((n) => n.toFixed(1)).join(' ')).join('L')}Z`); },
      end: () => {
        const path = outlineOf(points.flatMap((p) => { const own = onto(ground, p); return own ? [own] : []; }), near);
        if (!path) { cancel(); toast('Draw a line around something'); return; }
        const [l, top, r, b] = pathBounds(path);
        const [x, y] = [Math.round((l + r) / 2), Math.round((top + b) / 2)];
        edits = set({ mask: 'path', maskPath: formatPath(transformPath(path, [1, 0, 0, 1, -x, -y])), maskX: x, maskY: y, maskScale: 1, maskRotation: 0 });
        over(`An outline for ${taking.effect}`);
      },
      cancel, click: cancel,
    });
    return;
  }

  const picture = screen.read(reaching(film, id, effect), Math.min(720, film.height));
  const colour = ([x, y]: Point, reach?: number): Rgb | null => picture && colourAt(picture, ((x + film.width / 2) * picture.width) / film.width, ((y + film.height / 2) * picture.height) / film.height, reach);
  const first = colour(start);
  if (!first) { toast(`There is nothing of ${id} here`); return; }

  if (taking.what === 'grey') {
    attempt({ ...greyOf(first) });
    drag(event, { move: (_dx, _dy, e) => { const c = colour(spot(e)); if (c) attempt({ ...greyOf(c) }); }, end: () => over(`Grey is grey in ${id}`), click: () => over(`Grey is grey in ${id}`), cancel });
    return;
  }
  if (taking.what === 'curve') {
    const name = taking.curve!;
    const points = (rawIn(layer, `${effect}.${name}`) as Points | undefined) ?? null;
    const { points: list, index } = withPoint(name, points, alongOf(name, reachingCurve(name, paramsNow(film, layer, effect, player.shown))(first)));
    const [low, high] = reachOf(name, points);
    attempt({ [name]: list });
    drag(event, { move: (_dx, dy) => attempt({ [name]: movePoint(name, list, index, [list[index]![0], lineOf(name, list)(list[index]![0]) - (dy / 240) * (high - low)]) }), end: () => over(`Curve of ${id}`, true), click: () => over(`Curve of ${id}`, true), cancel });
    return;
  }
  // The colours of everything that is drawn over count, a click means just one.
  const colours: Rgb[] = [first];
  const { reveal } = view.get();
  const line: Point[] = [start];
  attempt({ pick: written(first) });
  drag(event, {
    move: (_dx, _dy, e) => {
      const p = spot(e);
      const last = line.at(-1)!;
      const far = Math.hypot(p[0] - last[0], p[1] - last[1]);
      const steps = Math.min(40, Math.max(1, Math.round((far * picture!.width) / film.width / 2)));
      for (let i = 1; i <= steps; i++) { const c = colour([last[0] + ((p[0] - last[0]) * i) / steps, last[1] + ((p[1] - last[1]) * i) / steps], 0); if (c) colours.push(c); }
      line.push(p);
      show(`M${line.map((q) => q.map((n) => n.toFixed(1)).join(' ')).join('L')}`);
      if (reveal !== taking.effect) view.set({ reveal: taking.effect });
      attempt(rangeOf(colours));
    },
    end: () => { view.set({ reveal }); over(`Colours for ${taking.effect}`); },
    click: () => over(`A colour for ${taking.effect}`),
    cancel: () => { view.set({ reveal }); cancel(); },
  });
}
