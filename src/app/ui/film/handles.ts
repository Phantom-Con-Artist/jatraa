import type { Seen } from '../../../film/draw/measure.ts';
import type { Film } from '../../../film/format.ts';
import { invertPlane, multiply, translate, type Mat4 } from '../../../film/matrix.ts';
import type { Box } from '../../../film/scene.ts';

/** Moving, growing and turning layers by hand. All points are film pixels from the centre of the frame. */
export type Point = readonly [x: number, y: number];
/** -1, 0 or 1 across and down: [1, 1] is the bottom right corner, [0, -1] the middle of the top. */
export type Grip = readonly [x: number, y: number];

/** Where a point of the frame lies on a flat sheet, which may be turned or seen by a camera. */
export function onto(sheet: Mat4, [x, y]: Point, z = 0): Point | null {
  const back = invertPlane(z ? multiply(sheet, translate(0, 0, z)) : sheet);
  if (!back) return null;
  const w = back[2]! * x + back[5]! * y + back[8]!;
  return Math.abs(w) < 1e-12 ? null : [(back[0]! * x + back[3]! * y + back[6]!) / w, (back[1]! * x + back[4]! * y + back[7]!) / w];
}

/** How much x and y of a layer change so that it moves this far in the frame. */
export function moved(seen: Seen, by: Point, z = 0): Point | null {
  const from = onto(seen.sheet, [seen.x, seen.y], z);
  const to = onto(seen.sheet, [seen.x + by[0], seen.y + by[1]], z);
  return from && to && [to[0] - from[0], to[1] - from[1]];
}

/** How many times as wide and as high a layer gets when one of its handles is dragged. The point it turns around stays. */
export function grown(seen: Seen, grip: Grip, from: Point, to: Point): Point {
  const [a, b] = [onto(seen.matrix, from), onto(seen.matrix, to)];
  if (!a || !b) return [1, 1];
  const [ax, ay, bx, by] = [a[0] - seen.pivot[0], a[1] - seen.pivot[1], b[0] - seen.pivot[0], b[1] - seen.pivot[1]];
  if (grip[0] && grip[1]) { const long = ax * ax + ay * ay; const k = long > 1 ? Math.max(0.01, (ax * bx + ay * by) / long) : 1; return [k, k]; }
  const along = (was: number, is: number) => (Math.abs(was) > 1 ? Math.max(0.01, is / was) : 1);
  return grip[0] ? [along(ax, bx), 1] : [1, along(ay, by)];
}

/** How many of its own pixels a layer grows at one side, while the other side stays. */
export function widened(seen: Seen, grip: Grip, from: Point, to: Point): number {
  const [a, b] = [onto(seen.matrix, from), onto(seen.matrix, to)];
  return !a || !b ? 0 : grip[0] ? (b[0] - a[0]) * grip[0] : (b[1] - a[1]) * grip[1];
}

/** The angle between two places of the pointer around the point a layer turns around, clockwise in degrees. */
export function turned(seen: Seen, from: Point, to: Point): number {
  const [centre, a, b] = [onto(seen.sheet, [seen.x, seen.y]), onto(seen.sheet, from), onto(seen.sheet, to)];
  if (!centre || !a || !b) return 0;
  const angle = ((Math.atan2(b[1] - centre[1], b[0] - centre[0]) - Math.atan2(a[1] - centre[1], a[0] - centre[0])) * 180) / Math.PI;
  return angle > 180 ? angle - 360 : angle < -180 ? angle + 360 : angle;
}

/** The place of a handle on the outline. */
export function gripAt({ corners }: Seen, [x, y]: Grip): Point {
  const mix = (a: Point, b: Point, p: number): Point => [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p];
  return mix(mix(corners[0]!, corners[1]!, (x + 1) / 2), mix(corners[3]!, corners[2]!, (x + 1) / 2), (y + 1) / 2);
}

function holds(corners: Point[], [x, y]: Point): boolean {
  let side = 0;
  for (const [i, a] of corners.entries()) {
    const b = corners[(i + 1) % corners.length]!;
    const cross = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (cross && side && Math.sign(cross) !== side) return false;
    if (cross) side = Math.sign(cross);
  }
  return side !== 0;
}

const covers = ({ box }: Seen, film: Film) => box.left <= -film.width / 2 + 1 && box.right >= film.width / 2 - 1 && box.top <= -film.height / 2 + 1 && box.bottom >= film.height / 2 - 1;
const canPick = (s: Seen) => s.type !== 'adjust' && s.opacity > 0.02 && !s.loose;

/** What a click means. Groups come before what is in them, unless the selection is already inside. A background is only met where nothing else is. */
export function under(point: Point, all: Seen[], film: Film, { selected = [], deep = false }: { selected?: readonly string[]; deep?: boolean } = {}): string | null {
  const hits = all.filter((s) => canPick(s) && holds(s.corners, point)).reverse();
  const hit = hits.find((s) => !covers(s, film)) ?? hits[0];
  if (!hit) return null;
  if (deep) return hit.id;
  const entered = new Set(all.filter((s) => selected.includes(s.id)).flatMap((s) => s.path));
  return [...hit.path, hit.id].find((id) => !entered.has(id)) ?? hit.id;
}

/** One step further into the group that is selected. */
export function deeper(point: Point, all: Seen[], selected: string): string | null {
  const hit = all.filter((s) => canPick(s) && holds(s.corners, point) && s.path.includes(selected)).at(-1);
  if (!hit) return null;
  return [...hit.path, hit.id][hit.path.indexOf(selected) + 1]!;
}

/** The layers that lie mostly inside a box drawn on the frame. */
export function inside(area: Box, all: Seen[], film: Film): string[] {
  const share = ({ box }: Seen) => (Math.max(0, Math.min(area.right, box.right) - Math.max(area.left, box.left)) * Math.max(0, Math.min(area.bottom, box.bottom) - Math.max(area.top, box.top))) / Math.max(1, (box.right - box.left) * (box.bottom - box.top));
  return [...new Set(all.filter((s) => canPick(s) && !s.path.length && !covers(s, film) && share(s) > 0.5).map((s) => s.id))];
}

export interface Lines { x: number[]; y: number[] }
export interface Guide { axis: 'x' | 'y'; at: number }

/** Lines worth meeting: the frame, its middle, thirds and safe area, and the sides and middles of other layers. */
export function linesOf(film: Film, all: Seen[], without: readonly string[], more: Lines = { x: [], y: [] }): Lines {
  const others = all.filter((s) => canPick(s) && !without.includes(s.id) && !s.path.some((id) => without.includes(id)) && !covers(s, film));
  const along = (size: number, low: 'left' | 'top', high: 'right' | 'bottom', extra: number[]) => [...new Set([0, -size / 2, size / 2, -size / 6, size / 6, -size * 0.45, size * 0.45, ...others.flatMap(({ box }) => [box[low], (box[low] + box[high]) / 2, box[high]]), ...extra])];
  return { x: along(film.width, 'left', 'right', more.x), y: along(film.height, 'top', 'bottom', more.y) };
}

/** The small correction that lets a moving box meet lines nearby. */
export function align(box: Box, lines: Lines, reach: number): { by: Point; guides: Guide[] } {
  const guides: Guide[] = [];
  const nearest = (axis: 'x' | 'y', low: number, high: number): number => {
    let best: { by: number; at: number } | null = null;
    for (const at of lines[axis]) for (const own of [low, (low + high) / 2, high]) if (Math.abs(at - own) <= reach && (!best || Math.abs(at - own) < Math.abs(best.by) - 1e-6)) best = { by: at - own, at };
    if (!best) return 0;
    guides.push({ axis, at: best.at });
    return best.by;
  };
  return { by: [nearest('x', box.left, box.right), nearest('y', box.top, box.bottom)], guides };
}

export const around = (boxes: Box[]): Box => ({ left: Math.min(...boxes.map((b) => b.left)), top: Math.min(...boxes.map((b) => b.top)), right: Math.max(...boxes.map((b) => b.right)), bottom: Math.max(...boxes.map((b) => b.bottom)) });
