import { IDENTITY, project, type Mat4 } from '../../../film/matrix.ts';
import type { Seen } from '../../../film/draw/measure.ts';
import { formatPath, parsePath, pathBounds } from '../../../film/path.ts';
import type { Grip, Point } from './handles.ts';

/** The shape an effect works in, as it is pulled on the frame. */
export interface Shape { kind: 'ellipse' | 'rect' | 'line' | 'path'; x: number; y: number; width: number; height: number; scale: number; rotation: number; softness: number; path: string }

/** From the pixels a shape is measured in to the frame: those of its layer, or of the whole picture for an adjust layer. */
export function groundOf(all: readonly Seen[], id: string): Mat4 | null {
  const own = all.find((s) => s.id === id && s.copy === 0) ?? all.find((s) => s.id === id);
  if (!own) return null;
  if (own.type !== 'adjust') return own.matrix;
  return own.path.toReversed().map((outer) => all.find((s) => s.id === outer)).find((s) => s && !s.loose)?.matrix ?? IDENTITY;
}

const turn = ({ rotation }: Shape): Point => { const r = (rotation * Math.PI) / 180; return [Math.cos(r), Math.sin(r)]; };
/** A point of the shape, measured from its middle before it is scaled and turned, in the pixels of its layer. */
export function inLayer(s: Shape, [x, y]: Point): Point { const [c, n] = turn(s); return [s.x + (x * c - y * n) * s.scale, s.y + (x * n + y * c) * s.scale]; }
/** The other way round. */
export function inShape(s: Shape, [x, y]: Point): Point { const [c, n] = turn(s); const [dx, dy] = [(x - s.x) / s.scale, (y - s.y) / s.scale]; return [dx * c + dy * n, dy * c - dx * n]; }

/** Half its width and height. */
export function sizeOf(s: Shape): Point {
  if (s.kind !== 'path') return [s.width / 2, s.height / 2];
  const path = parsePath(s.path);
  if (!path?.length) return [0, 0];
  const [l, t, r, b] = pathBounds(path);
  return [Math.max(Math.abs(l), Math.abs(r)), Math.max(Math.abs(t), Math.abs(b))];
}

/** Its outline as an SVG path in the frame. `more` lies so many of its own pixels outside of it. */
export function outline(s: Shape, ground: Mat4, more = 0): string {
  const at = (p: Point): string => { const [x, y] = project(ground, ...inLayer(s, p)); return `${x.toFixed(1)} ${y.toFixed(1)}`; };
  const [w, h] = sizeOf(s).map((n) => Math.max(0, n + more)) as [number, number];
  if (s.kind === 'line') return `M${at([-1e4, more])}L${at([1e4, more])}`;
  if (s.kind === 'rect') return `M${[[-w, -h], [w, -h], [w, h], [-w, h]].map((p) => at(p as unknown as Point)).join('L')}Z`;
  if (s.kind === 'ellipse') return `M${Array.from({ length: 64 }, (_, i) => { const a = (i / 32) * Math.PI; return at([Math.cos(a) * w, Math.sin(a) * h]); }).join('L')}Z`;
  const path = parsePath(s.path);
  if (!path?.length || more) return '';
  return formatPath(path.map(({ closed, pts }) => { const out: number[] = []; for (let i = 0; i < pts.length; i += 2) { const [x, y] = project(ground, ...inLayer(s, [pts[i]!, pts[i + 1]!])); out.push(x, y); } return { closed, pts: out }; }));
}

/** Where its handles are, in its own pixels. `px` is as many of them as make one of the screen. */
export function handlesOf(s: Shape, px: number): Array<{ grip: string; at: Point }> {
  const [w, h] = sizeOf(s);
  const move = { grip: 'move', at: [0, 0] as Point };
  if (s.kind === 'line') return [move, { grip: 'turn', at: [0, -Math.max(70 * px, s.softness / 2 + 24 * px)] }, { grip: 'soft', at: [0, s.softness / 2 + 8 * px] }];
  const corners: Array<{ grip: string; at: Point }> = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ grip: `${x},${y}`, at: [x! * w, y! * h] as Point }));
  const sides: Array<{ grip: string; at: Point }> = s.kind === 'path' ? [] : [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([x, y]) => ({ grip: `${x},${y}`, at: [x! * w, y! * h] as Point }));
  return [move, ...corners, ...sides, { grip: 'turn', at: [0, -h - 24 * px] }, { grip: 'soft', at: [softEdge(s) + s.softness / 2 + 8 * px, h * 0.5] }];
}
const softEdge = (s: Shape): number => { const [w] = sizeOf(s); return s.kind === 'ellipse' ? w * Math.sqrt(0.75) : w; };

const tenth = (n: number) => Number(n.toFixed(1));
/** What becomes of a shape when one of its handles is pulled from one point of its layer to another, and how to say it. */
export function pulled(s: Shape, grip: string, from: Point, to: Point, { shiftKey = false } = {}): { values: Record<string, number>; text: string } {
  if (grip === 'move') {
    let [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    if (shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    return { values: { maskX: tenth(s.x + dx), maskY: tenth(s.y + dy) }, text: `${tenth(s.x + dx)}, ${tenth(s.y + dy)}` };
  }
  if (grip === 'turn') {
    const angle = ((Math.atan2(to[1] - s.y, to[0] - s.x) - Math.atan2(from[1] - s.y, from[0] - s.x)) * 180) / Math.PI;
    const next = s.rotation + (((angle + 180) % 360) + 360) % 360 - 180;
    const kept = shiftKey ? Math.round(next / 15) * 15 : tenth(next);
    return { values: { maskRotation: kept }, text: `${kept}°` };
  }
  const [a, b] = [inShape(s, from), inShape(s, to)];
  if (grip === 'soft') {
    const next = Math.max(0, Math.round(s.softness + 2 * (s.kind === 'line' ? b[1] - a[1] : b[0] - a[0])));
    return { values: { maskSoftness: next }, text: `edge ${next} px` };
  }
  const [x, y] = grip.split(',').map(Number) as unknown as Grip;
  if (x && y) {
    const by = Math.max(0.01, Math.hypot(...b) / Math.max(1e-6, Math.hypot(...a)));
    if (s.kind === 'path') { const scale = Number((s.scale * by).toFixed(3)); return { values: { maskScale: scale }, text: `${tenth(scale * 100)}%` }; }
    const [width, height] = [Math.max(1, tenth(s.width * by)), Math.max(1, tenth(s.height * by))];
    return { values: { maskWidth: width, maskHeight: height }, text: `${width} × ${height}` };
  }
  const size = Math.max(1, tenth(x ? s.width + 2 * x * (b[0] - a[0]) : s.height + 2 * y * (b[1] - a[1])));
  return { values: { [x ? 'maskWidth' : 'maskHeight']: size }, text: `${size} px` };
}
