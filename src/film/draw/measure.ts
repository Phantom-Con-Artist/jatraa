import { multiply, project, type Mat4, IDENTITY } from '../matrix.ts';
import { cover, type Box, type Drawn, type Passing } from '../scene.ts';
import type { Paint } from '../track.ts';
import type { Projector } from './projector.ts';

/** Where a layer is in the frame at one moment. Film pixels from the centre, like x and y in the film. */
export interface Seen {
  id: string; type: string; copy: number;
  /** The four corners, clockwise from the top left, and the straight box around them. */
  corners: Array<[number, number]>;
  box: Box;
  /** What can hold ink: for text this includes parts below the baseline. */
  ink: Box;
  /** The point it turns around, in the frame and in the layer's own pixels. */
  x: number; y: number; pivot: [number, number];
  /** From the layer's own pixels to the frame, and from those of the sheet it is placed on. */
  matrix: Mat4; sheet: Mat4;
  scale: number; rotation: number;
  /** Including that of the groups around it. */
  opacity: number;
  /** The groups it is in, outermost first. */
  path: string[];
  text?: string;
  /** For text: the share of glyphs that have arrived, and the drawn size of its letters. */
  shown?: number; size?: number;
  /** For groups without a size: the box is that of what is inside. */
  loose?: boolean;
  /** The layer in front that hides all of it, when one was asked for. */
  under?: string;
  /** Corners of each part that is on its way. */
  parts?: Array<{ box: Box; opacity: number }>;
}

const EVERYWHERE: Box = { left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 };

/** Every visible layer at a moment, back to front. */
export function seenAt(projector: Projector, T: number, { parts = false } = {}): Seen[] {
  const list: Seen[] = [];
  const visit = (nodes: Drawn[], outer: Mat4, opacity: number, path: string[], passing?: Passing) => {
    for (const node of nodes) {
      const hand = node.place.layer.type === 'pointer';
      if (hand && node.layer.type !== 'pointer') continue; // a ring from its click
      const matrix = multiply(outer, node.matrix);
      const { geometry: { box, ownPivot }, props } = node;
      // While one clip becomes the next, each is there as far as it has come or not yet gone.
      const share = passing && node.side !== undefined ? Math.max(0, Math.min(1, node.side ? passing.share : 1 - passing.share)) : 1;
      const all = opacity * node.opacity * share * (node.spot?.opacity ?? 1);
      const corners = ([[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]] as const).map(([x, y]) => { const [px, py] = project(matrix, x, y); return [px, py] as [number, number]; });
      const pivot: [number, number] = ownPivot || props.anchorX === undefined ? [0, 0] : [box.left + (box.right - box.left) * props.anchorX, box.top + (box.bottom - box.top) * props.anchorY];
      const [x, y] = project(matrix, ...pivot);
      const across = [corners[1]![0] - corners[0]![0], corners[1]![1] - corners[0]![1]] as const;
      const seen: Seen = { id: node.id, type: node.layer.type, copy: node.copy * 1000 + (node.match ?? 0), corners, box: cover(matrix, box, EVERYWHERE), ink: cover(matrix, projector.inkOf(node), EVERYWHERE), x, y, pivot, matrix, sheet: multiply(outer, node.sheet), scale: box.right > box.left ? Math.hypot(...across) / (box.right - box.left) : Math.hypot(matrix[0]!, matrix[1]!), rotation: (Math.atan2(across[1], across[0]) * 180) / Math.PI, opacity: all, path };
      if (node.spot?.text) seen.text = node.spot.text;
      if (node.layer.type === 'text') {
        seen.text = String(props.text);
        seen.size = props.size * seen.scale;
        if (node.parts) {
          seen.shown = node.parts.filter((p) => p.opacity > 0.9 && p.blur < props.size * 0.03 && (!p.clip || inside(p.matrix, node.geometry[`${p.kind}s`]![p.index]!.box, p.clip))).length / Math.max(1, node.parts.length);
          if (parts) seen.parts = node.parts.map((p) => ({ box: cover(p.matrix ? multiply(matrix, p.matrix) : matrix, node.geometry[`${p.kind}s`]![p.index]!.box, EVERYWHERE), opacity: p.opacity }));
        }
      }
      const at = list.push(seen);
      if (!node.children || hand) continue;
      visit(node.children, node.picture ? matrix : outer, all, [...path, node.id], node.passing);
      if (box.right > box.left) continue;
      seen.loose = true;
      const kids = list.slice(at).filter((s) => s.opacity > 0.01 && s.box.right > s.box.left);
      if (!kids.length) continue;
      const around = (name: 'box' | 'ink'): Box => ({ left: Math.min(...kids.map((s) => s[name].left)), top: Math.min(...kids.map((s) => s[name].top)), right: Math.max(...kids.map((s) => s[name].right)), bottom: Math.max(...kids.map((s) => s[name].bottom)) });
      [seen.box, seen.ink] = [around('box'), around('ink')];
      const b = seen.box;
      seen.corners = [[b.left, b.top], [b.right, b.top], [b.right, b.bottom], [b.left, b.bottom]];
    }
  };
  visit(projector.scene!.frame({ T, F: T }), IDENTITY, 1, []);
  return list;
}

/** Whether nothing behind a layer can be seen through it: a plain, full rectangle. */
export function isSolid(projector: Projector, T: number, { id, type, opacity, rotation }: Seen): boolean {
  const place = projector.scene!.places.get(id)!, { layer } = place;
  if (opacity < 0.97 || type !== 'shape' || !['rect', undefined].includes(layer.shape as string | undefined) || layer.path || layer.blend || layer.blur || layer.trimEnd || layer.effects?.length || Math.abs(rotation % 90) > 0.5) return false;
  let fill: Paint;
  try { fill = projector.scene!.valueAt(place, 'fill', T) as Paint; } catch { return false; }
  return (Array.isArray(fill) ? [fill] : fill.stops.map(([, one]) => one)).every((one) => one[3] > 0.97);
}

/** Says of every layer which one in front hides all of it that lies in the frame. */
export function findCovers(projector: Projector, T: number, list: Seen[]) {
  const [w, h] = [projector.scene!.film.width / 2, projector.scene!.film.height / 2];
  const solid = list.map((c, i) => ({ c, i })).filter(({ c }) => isSolid(projector, T, c));
  if (solid.length) for (const [i, s] of list.entries()) {
    const box = { left: Math.max(-w, s.box.left), right: Math.min(w, s.box.right), top: Math.max(-h, s.box.top), bottom: Math.min(h, s.box.bottom) };
    if (box.right <= box.left || box.bottom <= box.top || ['camera', 'sound', 'adjust', 'act', 'pointer'].includes(s.type)) continue;
    const over = solid.find(({ c, i: k }) => k > i && !c.path.includes(s.id) && c.box.left <= box.left + 1 && c.box.right >= box.right - 1 && c.box.top <= box.top + 1 && c.box.bottom >= box.bottom - 1);
    if (over) s.under = over.c.id;
  }
}

/** Whether a part has come out from behind the edge that hides it. */
function inside(matrix: Mat4 | null, box: Box, clip: Box): boolean {
  if (!matrix) return true;
  const b = cover(matrix, box, EVERYWHERE);
  const room = (clip.bottom - clip.top) * 0.1;
  return b.top >= clip.top - room && b.bottom <= clip.bottom + room && b.left >= clip.left - room * 4 && b.right <= clip.right + room * 4;
}

export interface Track { id: string; copy: number; at: number[]; x: number[]; y: number[]; scale: number[]; rotation: number[]; opacity: number[]; width: number[]; height: number[] }

/** A layer followed over a stretch of time. Moments where it is not there are left out. */
export function trackOf(projector: Projector, ids: string[], times: number[]): Track[] {
  const tracks = new Map<string, Track>();
  for (const T of times) for (const s of seenAt(projector, T)) {
    if (!ids.includes(s.id)) continue;
    const key = `${s.id}#${s.copy}`;
    let track = tracks.get(key);
    if (!track) tracks.set(key, (track = { id: s.id, copy: s.copy, at: [], x: [], y: [], scale: [], rotation: [], opacity: [], width: [], height: [] }));
    track.at.push(T); track.x.push(s.x); track.y.push(s.y); track.scale.push(s.scale); track.rotation.push(s.rotation); track.opacity.push(s.opacity);
    track.width.push(s.loose ? 0 : s.box.right - s.box.left); track.height.push(s.loose ? 0 : s.box.bottom - s.box.top);
  }
  return [...tracks.values()];
}
