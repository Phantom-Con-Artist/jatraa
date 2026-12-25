/** Outlines as cubic curves, so that any two can morph and any part of one can be drawn. */
export interface Sub {
  closed: boolean;
  /** x, y of the start, then for each curve its two control points and its end. */
  pts: number[];
}
export type Path = Sub[];
/** a b c d e f, as in SVG and canvas. */
export type Matrix = [number, number, number, number, number, number];

const curves = (sub: Sub) => (sub.pts.length - 2) / 6;

export function parsePath(d: string): Path | null {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g);
  if (!tokens) return d.trim() ? null : [];
  const path: Path = [];
  let sub: Sub | null = null;
  let i = 0;
  let [x, y, sx, sy] = [0, 0, 0, 0];
  let [cx, cy] = [0, 0]; // the control point a following S or T mirrors
  let command = '';
  let last = '';
  const more = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]!);
  const next = () => { const n = Number(tokens[i++]); if (!Number.isFinite(n)) throw new Error('number expected'); return n; };
  const curve = (x1: number, y1: number, x2: number, y2: number, ex: number, ey: number) => {
    if (!sub) { sub = { closed: false, pts: [x, y] }; path.push(sub); }
    sub.pts.push(x1, y1, x2, y2, ex, ey);
    [x, y] = [ex, ey];
  };
  const line = (ex: number, ey: number) => curve(x + (ex - x) / 3, y + (ey - y) / 3, x + ((ex - x) * 2) / 3, y + ((ey - y) * 2) / 3, ex, ey);
  try {
    while (i < tokens.length) {
      if (!more()) command = tokens[i++]!;
      else if (!command || /z/i.test(command)) return null;
      const relative = command === command.toLowerCase();
      const [ox, oy] = relative ? [x, y] : [0, 0];
      switch (command.toUpperCase()) {
        case 'M': {
          [x, y] = [ox + next(), oy + next()];
          [sx, sy] = [x, y];
          sub = { closed: false, pts: [x, y] };
          path.push(sub);
          command = relative ? 'l' : 'L'; // further pairs are lines
          break;
        }
        case 'L': line(ox + next(), oy + next()); break;
        case 'H': line(ox + next(), y); break;
        case 'V': line(x, oy + next()); break;
        case 'C': { const p = [next(), next(), next(), next(), next(), next()]; [cx, cy] = [ox + p[2]!, oy + p[3]!]; curve(ox + p[0]!, oy + p[1]!, cx, cy, ox + p[4]!, oy + p[5]!); break; }
        case 'S': { const [mx, my] = /[CS]/i.test(last) ? [2 * x - cx, 2 * y - cy] : [x, y]; const p = [next(), next(), next(), next()]; [cx, cy] = [ox + p[0]!, oy + p[1]!]; curve(mx, my, cx, cy, ox + p[2]!, oy + p[3]!); break; }
        case 'Q': case 'T': {
          const [qx, qy] = command.toUpperCase() === 'Q' ? [ox + next(), oy + next()] : /[QT]/i.test(last) ? [2 * x - cx, 2 * y - cy] : [x, y];
          const [ex, ey] = [ox + next(), oy + next()];
          curve(x + ((qx - x) * 2) / 3, y + ((qy - y) * 2) / 3, ex + ((qx - ex) * 2) / 3, ey + ((qy - ey) * 2) / 3, ex, ey);
          [cx, cy] = [qx, qy];
          break;
        }
        case 'A': { const p = [next(), next(), next(), next(), next(), next(), next()]; arc(x, y, p[0]!, p[1]!, p[2]!, !!p[3], !!p[4], ox + p[5]!, oy + p[6]!, curve, line); break; }
        case 'Z': {
          if (sub) { if (Math.hypot(x - sx, y - sy) > 1e-6) line(sx, sy); (sub as Sub).closed = true; }
          sub = null;
          [x, y] = [sx, sy];
          break;
        }
        default: return null;
      }
      last = command;
    }
  } catch { return null; }
  return path.filter((s) => s.pts.length > 2);
}

/** An elliptical arc as cubics, by the conversion in the SVG specification. */
function arc(x0: number, y0: number, rx: number, ry: number, turn: number, large: boolean, sweep: boolean, x1: number, y1: number, curve: (...n: [number, number, number, number, number, number]) => void, line: (x: number, y: number) => void) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) { line(x1, y1); return; }
  if (x0 === x1 && y0 === y1) return;
  const phi = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const [dx, dy] = [(x0 - x1) / 2, (y0 - y1) / 2];
  const [px, py] = [cos * dx + sin * dy, -sin * dx + cos * dy];
  const grow = Math.sqrt(Math.max(1, (px * px) / (rx * rx) + (py * py) / (ry * ry)));
  rx *= grow; ry *= grow;
  const under = Math.max(0, (rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px) / (rx * rx * py * py + ry * ry * px * px));
  const k = (large === sweep ? -1 : 1) * Math.sqrt(under);
  const [qx, qy] = [(k * rx * py) / ry, (-k * ry * px) / rx];
  const [cx, cy] = [cos * qx - sin * qy + (x0 + x1) / 2, sin * qx + cos * qy + (y0 + y1) / 2];
  const from = Math.atan2((py - qy) / ry, (px - qx) / rx);
  let span = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - from;
  if (sweep && span < 0) span += 2 * Math.PI;
  if (!sweep && span > 0) span -= 2 * Math.PI;
  const parts = Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-9);
  const step = span / parts;
  const h = (4 / 3) * Math.tan(step / 4);
  const at = (ex: number, ey: number): [number, number] => [cx + cos * rx * ex - sin * ry * ey, cy + sin * rx * ex + cos * ry * ey];
  for (let n = 0; n < parts; n++) {
    const [a, b] = [from + n * step, from + (n + 1) * step];
    const end: [number, number] = n === parts - 1 ? [x1, y1] : at(Math.cos(b), Math.sin(b));
    curve(...at(Math.cos(a) - h * Math.sin(a), Math.sin(a) + h * Math.cos(a)), ...at(Math.cos(b) + h * Math.sin(b), Math.sin(b) - h * Math.cos(b)), ...end);
  }
}

const tidy = (n: number) => Number(n.toFixed(2));
export const formatPath = (path: Path): string => path.map(({ pts, closed }) => {
  const parts = [`M${tidy(pts[0]!)} ${tidy(pts[1]!)}`];
  for (let i = 2; i < pts.length; i += 6) {
    const [x, y] = [pts[i - 2]!, pts[i - 1]!];
    const [x1, y1, x2, y2, ex, ey] = pts.slice(i, i + 6) as [number, number, number, number, number, number];
    const straight = Math.abs((x1 - x) * (ey - y) - (y1 - y) * (ex - x)) + Math.abs((x2 - x) * (ey - y) - (y2 - y) * (ex - x)) < 1e-3 * (1 + Math.hypot(ex - x, ey - y));
    parts.push(straight ? `L${tidy(ex)} ${tidy(ey)}` : `C${tidy(x1)} ${tidy(y1)} ${tidy(x2)} ${tidy(y2)} ${tidy(ex)} ${tidy(ey)}`);
  }
  return parts.join('') + (closed ? 'Z' : '');
}).join('');

export const transformPath = (path: Path, [a, b, c, d, e, f]: Matrix): Path => path.map(({ closed, pts }) => {
  const out = new Array<number>(pts.length);
  for (let i = 0; i < pts.length; i += 2) { const [x, y] = [pts[i]!, pts[i + 1]!]; out[i] = a * x + c * y + e; out[i + 1] = b * x + d * y + f; }
  return { closed, pts: out };
});

/** What was worked out about paths. A path is never changed: another one takes its place. */
const boxes = new WeakMap<Path, readonly [number, number, number, number]>();
const names = new WeakMap<Path, string>();

/** A short name for what a path looks like. Paths with the same curves have the same name. */
export function pathName(path: Path): string {
  const known = names.get(path);
  if (known !== undefined) return known;
  let [a, b, count] = [0xdeadbeef, 0x41c6ce57, 0];
  const add = (n: number) => { a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); a ^= a >>> 15; b ^= b >>> 13; };
  for (const { pts, closed } of path) { for (const n of new Uint32Array(new Float64Array(pts).buffer)) add(n); add(closed ? 1 : 2); count += pts.length; }
  const name = `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}-${count}`;
  names.set(path, name);
  return name;
}

/** Left, top, right, bottom of the drawn curves, not of their control points. */
export function pathBounds(path: Path): readonly [number, number, number, number] {
  const known = boxes.get(path);
  if (known) return known;
  const box = measured(path);
  boxes.set(path, box);
  return box;
}
function measured(path: Path): [number, number, number, number] {
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number) => { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); };
  for (const { pts } of path) {
    add(pts[0]!, pts[1]!);
    for (let i = 2; i < pts.length; i += 6) {
      add(pts[i + 4]!, pts[i + 5]!);
      for (const axis of [0, 1]) {
        const [p0, p1, p2, p3] = [pts[i - 2 + axis]!, pts[i + axis]!, pts[i + 2 + axis]!, pts[i + 4 + axis]!];
        const [a, b, c] = [-p0 + 3 * p1 - 3 * p2 + p3, 2 * (p0 - 2 * p1 + p2), p1 - p0];
        const roots = Math.abs(a) < 1e-9 ? (Math.abs(b) < 1e-9 ? [] : [-c / b]) : [(-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a), (-b - Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a)];
        for (const u of roots) if (u > 0 && u < 1) add(cubic(pts, i, 0, u), cubic(pts, i, 1, u));
      }
    }
  }
  return box[0] === Infinity ? [0, 0, 0, 0] : box;
}

const cubic = (pts: number[], i: number, axis: number, u: number) => {
  const v = 1 - u;
  return v * v * v * pts[i - 2 + axis]! + 3 * v * v * u * pts[i + axis]! + 3 * v * u * u * pts[i + 2 + axis]! + u * u * u * pts[i + 4 + axis]!;
};

function splitCurve(p: number[], u: number): [number[], number[]] {
  const mix = (a: number, b: number) => a + (b - a) * u;
  const level = (q: number[]) => Array.from({ length: q.length - 2 }, (_, i) => mix(q[i]!, q[i + 2]!));
  const [a, b, c] = [level(p), level(level(p)), level(level(level(p)))];
  return [[p[0]!, p[1]!, a[0]!, a[1]!, b[0]!, b[1]!, c[0]!, c[1]!], [c[0]!, c[1]!, b[2]!, b[3]!, a[4]!, a[5]!, p[6]!, p[7]!]];
}

const curveOf = (pts: number[], n: number) => pts.slice(n * 6, n * 6 + 8);

/** The same outline with this many curves, cutting the longest ones in half. */
function refine(sub: Sub, count: number): Sub {
  const parts = Array.from({ length: curves(sub) }, (_, n) => curveOf(sub.pts, n));
  const size = (p: number[]) => Math.hypot(p[2]! - p[0]!, p[3]! - p[1]!) + Math.hypot(p[4]! - p[2]!, p[5]! - p[3]!) + Math.hypot(p[6]! - p[4]!, p[7]! - p[5]!);
  while (parts.length < count) {
    let longest = 0;
    for (let i = 1; i < parts.length; i++) if (size(parts[i]!) > size(parts[longest]!)) longest = i;
    parts.splice(longest, 1, ...splitCurve(parts[longest]!, 0.5));
  }
  return { closed: sub.closed, pts: [...sub.pts.slice(0, 2), ...parts.flatMap((p) => p.slice(2))] };
}

/** Starts a closed outline at another of its corners. */
function rotate(sub: Sub, by: number): Sub {
  const n = curves(sub);
  const parts = Array.from({ length: n }, (_, i) => curveOf(sub.pts, (i + by) % n));
  return { closed: true, pts: [...parts[0]!.slice(0, 2), ...parts.flatMap((p) => p.slice(2))] };
}

const reverse = (sub: Sub): Sub => { const pts: number[] = []; for (let i = sub.pts.length - 2; i >= 0; i -= 2) pts.push(sub.pts[i]!, sub.pts[i + 1]!); return { closed: sub.closed, pts }; };
const area = ({ pts }: Sub) => { let sum = 0; for (let i = 0; i < pts.length - 2; i += 2) sum += pts[i]! * pts[i + 3]! - pts[i + 2]! * pts[i + 1]!; return sum; };

/** Two outlines given the same number of curves, lined up so that points travel as little as possible. */
export function align(from: Path, to: Path): [Path, Path] {
  const count = Math.max(from.length, to.length);
  const dot = (path: Path, i: number, other: Path): Sub => {
    if (path[i]) return path[i];
    const [x, y] = other[i]!.pts as [number, number]; // an outline that exists only on one side grows from a point
    return { closed: other[i]!.closed, pts: [x, y, x, y, x, y, x, y] };
  };
  const pairs = Array.from({ length: count }, (_, i) => {
    let [a, b] = [dot(from, i, to), dot(to, i, from)];
    if (curves(a) === curves(b) && from[i] && to[i] && a.closed === b.closed) return [a, b] as const; // drawn to match: trust the author
    const n = Math.max(curves(a), curves(b));
    a = refine(a, n);
    b = refine(b, n);
    if (a.closed && b.closed) {
      if (area(a) * area(b) < 0) b = reverse(b);
      const [ca, cb] = [a, b].map((s) => { const [l, t, r, d] = pathBounds([s]); return [(l + r) / 2, (t + d) / 2]; }) as [number[], number[]];
      let best = [0, Infinity] as [number, number];
      for (let by = 0; by < n; by++) {
        let sum = 0;
        for (let k = 0; k < n; k++) { const j = ((k + by) % n) * 6; sum += (a.pts[k * 6]! - ca[0]! - b.pts[j]! + cb[0]!) ** 2 + (a.pts[k * 6 + 1]! - ca[1]! - b.pts[j + 1]! + cb[1]!) ** 2; }
        if (sum < best[1] - 1e-6) best = [by, sum];
      }
      b = rotate(b, best[0]);
    }
    return [a, b] as const;
  });
  return [pairs.map(([a]) => a), pairs.map(([, b]) => b)];
}

/** Between two outlines from align. */
export const mixPaths = (a: Path, b: Path, p: number): Path => a.map((sub, i) => ({ closed: p < 0.5 ? sub.closed : b[i]!.closed, pts: sub.pts.map((v, k) => v + (b[i]!.pts[k]! - v) * p) }));

/** An angle by the shortest way round. */
const shortest = (angle: number): number => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));

/** Outlines from align, cut into so many curves that they bend evenly. */
export function forBending([a, b]: [Path, Path]): [Path, Path] {
  const cut = (sub: Sub, parts: number): Sub => ({ closed: sub.closed, pts: [...sub.pts.slice(0, 2), ...Array.from({ length: curves(sub) }, (_, n) => {
    let rest = curveOf(sub.pts, n);
    return Array.from({ length: parts }, (_, k) => { if (k === parts - 1) return rest.slice(2); const [first, second] = splitCurve(rest, 1 / (parts - k)); rest = second; return first.slice(2); }).flat();
  }).flat()] });
  const parts = a.map((sub) => Math.max(1, Math.ceil(16 / curves(sub))));
  return [a.map((sub, i) => cut(sub, parts[i]!)), b.map((sub, i) => cut(sub, parts[i]!))];
}

/** Between two outlines of forBending: every piece keeps its length and turns, instead of its points taking the straight way. So a line stays as long as it is while it curls up. */
export function bendPaths(a: Path, b: Path, p: number): Path {
  const goesOn = (path: Path, i: number) => { const [u, v] = [path[i - 1]!.pts, path[i]!.pts]; return Math.hypot(v[0]! - u.at(-2)!, v[1]! - u.at(-1)!) < 0.5; };
  const made: Path = [];
  for (let from = 0, to = 1; from < a.length; from = to++) {
    // Parts that go on where the last one ends, before and after, stay together on the way.
    while (to < a.length && goesOn(a, to) && goesOn(b, to)) to++;
    const [u, v] = [a, b].map((path) => path.slice(from, to).flatMap((sub, k) => (k ? sub.pts.slice(2) : sub.pts))) as [number[], number[]];
    const round = to === from + 1 && a[from]!.closed && b[from]!.closed;
    const pts = bent(u, v, p, round);
    let at = 0;
    for (let k = from; k < to; k++) { const long = a[k]!.pts.length; made.push({ closed: round, pts: pts.slice(at, at + long) }); at += long - 2; }
  }
  return made;
}

/** The pieces of a line, the curves’ handles included: how long each is, and where it points. */
function piecesOf(pts: number[]): { long: number[]; way: number[] } {
  const [long, way]: [number[], number[]] = [[], []];
  for (let i = 0; i + 3 < pts.length; i += 2) { const [x, y] = [pts[i + 2]! - pts[i]!, pts[i + 3]! - pts[i + 1]!]; long.push(Math.hypot(x, y)); way.push(Math.atan2(y, x)); }
  // A handle that lies on its point points nowhere, so it takes the direction beside it.
  const sure = long.map((l) => l > 1e-6);
  for (let i = 1; i < way.length; i++) if (!sure[i] && sure[i - 1]) [way[i], sure[i]] = [way[i - 1]!, true];
  for (let i = way.length - 2; i >= 0; i--) if (!sure[i] && sure[i + 1]) [way[i], sure[i]] = [way[i + 1]!, true];
  for (let i = 1; i < way.length; i++) way[i] = way[i - 1]! + shortest(way[i]! - way[i - 1]!);
  return { long, way };
}

function bent(u: number[], v: number[], p: number, round: boolean): number[] {
  const [a, b] = [piecesOf(u), piecesOf(v)];
  // The middle turns the shorter way, and both ends follow it.
  const half = a.way.length >> 1, turn = shortest(b.way[half]! - a.way[half]!) - (b.way[half]! - a.way[half]!);
  const pts = [0, 0], far = [0];
  for (const [i, long] of a.long.entries()) {
    const [l, w] = [Math.max(0, long + (b.long[i]! - long) * p), a.way[i]! + (b.way[i]! + turn - a.way[i]!) * p];
    pts.push(pts[i * 2]! + Math.cos(w) * l, pts[i * 2 + 1]! + Math.sin(w) * l);
    far.push(far[i]! + l);
  }
  // What was closed stays closed: the gap is shared out along the way.
  if (round && far.at(-1)! > 0) { const [x, y] = [pts.at(-2)!, pts.at(-1)!]; for (const [i, l] of far.entries()) { pts[i * 2]! -= (x * l) / far.at(-1)!; pts[i * 2 + 1]! -= (y * l) / far.at(-1)!; } }
  const middle = (list: number[], axis: number) => { let sum = 0; for (let i = axis; i < list.length; i += 2) sum += list[i]!; return sum / (list.length / 2); };
  const by = [0, 1].map((axis) => middle(u, axis) + (middle(v, axis) - middle(u, axis)) * p - middle(pts, axis));
  return pts.map((n, i) => n + by[i % 2]!);
}

const SAMPLES = 24;
interface Ruler { length: number; subs: Array<{ from: number; length: number; marks: Float64Array }> }
const rulers = new WeakMap<Path, Ruler>();

/** Distances along a path. */
export function rulerOf(path: Path): Ruler {
  const known = rulers.get(path);
  if (known) return known;
  let total = 0;
  const subs = path.map(({ pts }) => {
    const n = (pts.length - 2) / 6;
    const marks = new Float64Array(n * SAMPLES + 1);
    let [x, y] = [pts[0]!, pts[1]!];
    let length = 0;
    for (let k = 0; k < n; k++) for (let s = 1; s <= SAMPLES; s++) {
      const [nx, ny] = [cubic(pts, k * 6 + 2, 0, s / SAMPLES), cubic(pts, k * 6 + 2, 1, s / SAMPLES)];
      length += Math.hypot(nx - x, ny - y);
      marks[k * SAMPLES + s] = length;
      [x, y] = [nx, ny];
    }
    const from = total;
    total += length;
    return { from, length, marks };
  });
  const ruler = { length: total, subs };
  rulers.set(path, ruler);
  return ruler;
}

/** Where along a path, by distance, its points lie: what "progress" is there. */
export function stopsOf(path: Path): Array<{ x: number; y: number; share: number }> {
  const { length, subs } = rulerOf(path);
  return path.flatMap(({ pts }, i) => Array.from({ length: (pts.length - 2) / 6 + 1 }, (_, k) => ({ x: pts[k * 6]!, y: pts[k * 6 + 1]!, share: length ? (subs[i]!.from + subs[i]!.marks[k * SAMPLES]!) / length : 0 })));
}

/** Which curve lies at a distance along one outline, and where on it. */
function locate(marks: Float64Array, distance: number): [curve: number, u: number] {
  let [low, high] = [0, marks.length - 1];
  while (high - low > 1) { const mid = (low + high) >> 1; if (marks[mid]! <= distance) low = mid; else high = mid; }
  const step = marks[high]! - marks[low]!;
  const at = low + (step > 0 ? Math.max(0, Math.min(1, (distance - marks[low]!) / step)) : 0);
  const n = (marks.length - 1) / SAMPLES;
  const curve = Math.min(n - 1, Math.floor(at / SAMPLES));
  return [curve, at / SAMPLES - curve];
}

/** The point a share of the way along, and the direction there in degrees. */
export function pointAt(path: Path, share: number): { x: number; y: number; angle: number } {
  const ruler = rulerOf(path);
  if (!path.length) return { x: 0, y: 0, angle: 0 };
  const distance = Math.max(0, Math.min(1, share)) * ruler.length;
  let i = ruler.subs.length - 1;
  while (i > 0 && ruler.subs[i]!.from > distance) i--;
  const [curve, u] = locate(ruler.subs[i]!.marks, distance - ruler.subs[i]!.from);
  const { pts } = path[i]!;
  const k = curve * 6 + 2;
  const near = [Math.max(0, u - 1e-3), Math.min(1, u + 1e-3)] as const;
  return {
    x: cubic(pts, k, 0, u), y: cubic(pts, k, 1, u),
    angle: (Math.atan2(cubic(pts, k, 1, near[1]) - cubic(pts, k, 1, near[0]), cubic(pts, k, 0, near[1]) - cubic(pts, k, 0, near[0])) * 180) / Math.PI,
  };
}

function piece(sub: Sub, marks: Float64Array, from: number, to: number): Sub | null {
  if (to - from < 1e-6) return null;
  const [[c0, u0], [c1, u1]] = [locate(marks, from), locate(marks, to)];
  const pts: number[] = [];
  for (let c = c0; c <= c1; c++) {
    let p = curveOf(sub.pts, c);
    const start = c === c0 ? u0 : 0;
    const end = c === c1 ? u1 : 1;
    if (end - start < 1e-9) continue;
    if (end < 1) [p] = splitCurve(p, end);
    if (start > 0) [, p] = splitCurve(p, start / end);
    pts.push(...(pts.length ? p.slice(2) : p));
  }
  return pts.length ? { closed: false, pts } : null;
}

/** A stretch of a line, from one share of its length to another. */
export type Stretch = [from: number, to: number];

/** What is left of a line between two shares of its length. The offset may push it past the end, where it starts again. */
export function stretchesOf(start: number, end: number, offset = 0): Stretch[] {
  const span = Math.min(1, Math.max(0, end - start));
  if (span >= 1 - 1e-9) return [[0, 1]];
  if (span <= 0) return [];
  const a = (((start + offset) % 1) + 1) % 1;
  return a + span <= 1 ? [[a, a + span]] : [[a, 1], [0, a + span - 1]];
}
export const isWhole = ([first]: Stretch[]): boolean => !!first && first[1] - first[0] >= 1 - 1e-9;

/** Where only one of the two shows something. */
export function changeBetween(one: Stretch[], other: Stretch[]): Stretch[] {
  const marks = [...new Set([...one, ...other].flat())].sort((a, b) => a - b);
  const shows = (list: Stretch[], at: number) => list.some(([from, to]) => at > from && at < to);
  return marks.slice(1).flatMap((to, i): Stretch[] => { const from = marks[i]!; const middle = (from + to) / 2; return shows(one, middle) !== shows(other, middle) ? [[from, to]] : []; });
}

/** Only the part of the line between two shares of its length. */
export function trimPath(path: Path, start: number, end: number, offset = 0): Path {
  const parts = stretchesOf(start, end, offset);
  if (!parts.length) return [];
  if (isWhole(parts)) return path;
  const ruler = rulerOf(path);
  return parts.flatMap(([from, to]) => path.flatMap((sub, i) => {
    const { from: s, length, marks } = ruler.subs[i]!;
    const [f, t] = [Math.max(0, from * ruler.length - s), Math.min(length, to * ruler.length - s)];
    if (f <= 0 && t >= length) return [sub];
    return piece(sub, marks, f, t) ?? [];
  }));
}

const KAPPA = 0.5522847498;

/** Centred on 0,0. */
export function rectPath(width: number, height: number, radius = 0): Path {
  const [w, h] = [width / 2, height / 2];
  const r = Math.max(0, Math.min(radius, w, h));
  if (!r) return parsePath(`M${-w} ${-h}H${w}V${h}H${-w}Z`)!;
  const k = r * (1 - KAPPA);
  return parsePath(`M${-w + r} ${-h}H${w - r}C${w - k} ${-h} ${w} ${-h + k} ${w} ${-h + r}V${h - r}C${w} ${h - k} ${w - k} ${h} ${w - r} ${h}H${-w + r}C${-w + k} ${h} ${-w} ${h - k} ${-w} ${h - r}V${-h + r}C${-w} ${-h + k} ${-w + k} ${-h} ${-w + r} ${-h}Z`)!;
}

/** Starts at the top and runs clockwise, as a clock hand would. */
export function ellipsePath(width: number, height: number): Path {
  const [a, b] = [width / 2, height / 2];
  const [p, q] = [a * KAPPA, b * KAPPA];
  return [{ closed: true, pts: [0, -b, p, -b, a, -q, a, 0, a, q, p, b, 0, b, -p, b, -a, q, -a, 0, -a, -q, -p, -b, 0, -b] }];
}

/** A polygon, or a star when inner is given. */
export function polygonPath(points: number, width: number, height: number, radius = 0, inner?: number): Path {
  const count = Math.max(3, Math.round(points)) * (inner === undefined ? 1 : 2);
  const corners = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * 2 * Math.PI - Math.PI / 2;
    const size = inner !== undefined && i % 2 ? inner : 1;
    return [Math.cos(angle) * (width / 2) * size, Math.sin(angle) * (height / 2) * size] as const;
  });
  if (radius <= 0) return parsePath(`M${corners.map((c) => c.join(' ')).join('L')}Z`)!;
  const parts = corners.map((corner, i) => {
    const [before, after] = [corners.at(i - 1)!, corners[(i + 1) % count]!];
    const toward = (other: readonly [number, number]) => { const size = Math.hypot(other[0] - corner[0], other[1] - corner[1]); const r = Math.min(radius, size / 2) / size; return [corner[0] + (other[0] - corner[0]) * r, corner[1] + (other[1] - corner[1]) * r]; };
    const [a, b] = [toward(before), toward(after)];
    return `${i ? 'L' : 'M'}${a.join(' ')}Q${corner.join(' ')} ${b.join(' ')}`;
  });
  return parsePath(`${parts.join('')}Z`)!;
}

/** The same outline pushed around by a smooth field, so that a drawn line looks alive. Another seed is another drawing. */
export function wobblePath(path: Path, amount: number, seed: number, size = 90): Path {
  if (!amount) return path;
  const push = (x: number, y: number, k: number) => {
    // Three slow waves in directions that depend on the seed.
    let sum = 0;
    for (let i = 0; i < 3; i++) {
      const a = seed * 2.399963 + i * 2.1 + k * 1.3;
      sum += Math.sin((x * Math.cos(a) + y * Math.sin(a)) * ((1 + i * 0.7) / size) * 2 + seed * (1.7 + i) + k * 4.1) / (1 + i * 0.5);
    }
    return (sum / 2.17) * amount;
  };
  return path.map((sub) => {
    let length = 0;
    for (let i = 2; i < sub.pts.length; i += 6) length += Math.hypot(sub.pts[i + 4]! - sub.pts[i - 2]!, sub.pts[i + 5]! - sub.pts[i - 1]!);
    const { pts, closed } = refine(sub, Math.min(400, Math.max(curves(sub), Math.ceil(length / 45))));
    const out = new Array<number>(pts.length);
    for (let i = 0; i < pts.length; i += 2) { out[i] = pts[i]! + push(pts[i]!, pts[i + 1]!, 0); out[i + 1] = pts[i + 1]! + push(pts[i]!, pts[i + 1]!, 1); }
    return { closed, pts: out };
  });
}
