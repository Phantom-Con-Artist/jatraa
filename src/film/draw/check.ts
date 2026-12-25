import { checkClips } from '../check-clips.ts';
import { contrast, formatColor, luminance, parseColor, toLinear } from '../color.ts';
import { FONTS } from '../fonts.ts';
import { easesOf, happenings, TRAVELS } from '../events.ts';
import { isAnimated, isTrack, isWebsite, walk, type Film, type Layer } from '../format.ts';
import { filmTime, innerOf, type Inner } from '../pace.ts';
import type { Paint } from '../track.ts';
import { lookUp } from '../track.ts';
import { isSolid, seenAt, type Seen } from './measure.ts';
import type { Projector } from './projector.ts';

export interface Finding {
  level: 'error' | 'warning' | 'note';
  rule: string;
  /** Film time, in milliseconds. */
  at?: number; until?: number;
  layers?: string[];
  say: string;
  /** What usually helps. */
  fix?: string;
}

/** Something the check would call a fault, but which is meant. Kept in the plan of the film. */
export interface Meant { rule: string; layers?: string[]; why?: string }
/** What cannot be meant: it hurts people, or does not work. */
export const NEVER_MEANT = ['flashing', 'broken', 'file', 'font', 'empty film', 'never found', 'did not work', 'page error'];
const covers = ({ rule, layers }: Meant, f: Finding): boolean => rule === f.rule && !NEVER_MEANT.includes(rule) && (!layers?.length || (!!f.layers?.length && (f.layers.every((id) => layers.includes(id)) || layers.every((id) => f.layers!.includes(id)))));

const COLUMNS = 32;
const ROWS = 18;
const s = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
const px = (n: number) => `${Math.round(n)} px`;

/** The share of the smaller of two layers that lies on the other one, by their corners: turned words do not fill the upright box around them. */
function onTop(a: Seen, b: Seen): number {
  const area = (list: Array<[number, number]>) => list.reduce((sum, [x, y], i) => { const [u, v] = list[(i + 1) % list.length]!; return sum + x * v - u * y; }, 0) / 2;
  const [first, second] = [area(a.corners), area(b.corners)];
  let left = a.corners;
  for (const [i, [x, y]] of b.corners.entries()) {
    const [u, v] = b.corners[(i + 1) % b.corners.length]!;
    const side = ([m, n]: [number, number]) => ((u - x) * (n - y) - (v - y) * (m - x)) * Math.sign(second);
    left = left.flatMap((p, k) => { const next = left[(k + 1) % left.length]!, [s, t] = [side(p), side(next)]; const cross = (): [number, number] => [p[0] + ((next[0] - p[0]) * s) / (s - t), p[1] + ((next[1] - p[1]) * s) / (s - t)]; return s >= 0 ? (t >= 0 ? [p] : [p, cross()]) : t > 0 ? [cross()] : []; });
    if (left.length < 3) return 0;
  }
  return Math.abs(area(left)) / Math.max(1, Math.min(Math.abs(first), Math.abs(second)));
}
/** How much of the smaller of two boxes lies in the other. */
const shared = (a: Seen['box'], b: Seen['box']): number => {
  const [w, h] = [Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)];
  const area = (x: Seen['box']) => (x.right - x.left) * (x.bottom - x.top);
  return w > 0 && h > 0 ? (w * h) / Math.max(1, Math.min(area(a), area(b))) : 0;
};

/** Joins moments that follow each other into stretches. */
function stretches(times: number[], step: number): Array<[number, number]> {
  const list: Array<[number, number]> = [];
  for (const t of times) { const last = list.at(-1); if (last && t - last[1] <= step * 1.6) last[1] = t; else list.push([t, t]); }
  return list;
}

/** Whether the computer really has a font, or would quietly use another. */
export function hasFont(family: string): boolean {
  const ctx = new OffscreenCanvas(8, 8).getContext('2d')!;
  const width = (font: string) => { ctx.font = `72px ${font}`; return ctx.measureText('mmmmmmmmlliWQ&@').width; };
  return ['monospace', 'serif', 'sans-serif'].some((other) => Math.abs(width(`"${family.replace(/"/g, '')}", ${other}`) - width(other)) > 0.01);
}

/** The seconds a viewer needs for a text. */
export function readingTime(text: string): number {
  const clean = text.replace(/\s+/g, ' ').trim();
  const words = clean.split(' ').filter(Boolean).length;
  return Math.max(words <= 2 ? 0.8 : 1.2, (60 * words) / 150, clean.length / 17) + 0.25;
}

export async function check(projector: Projector, { from = 0, to }: { from?: number; to?: number } = {}): Promise<{ findings: Finding[]; meant: string[]; looked: { frames: number; from: number; to: number } }> {
  const scene = projector.scene!;
  const { film } = scene;
  const end = Math.min(film.length, to ?? film.length);
  const findings: Finding[] = [];
  const frame = 1000 / film.fps;
  const count = Math.max(1, Math.round((end - from) / frame));
  const every = Math.max(1, Math.round(count / 1800)); // long films are looked at more coarsely
  const [W, H] = [film.width, film.height];
  const small = Math.min(1, 160 / W);
  const short = Math.min(W, H);
  /** Nothing lies behind such a film: it is made to be laid over another one, which moves and gives it its light. */
  const overlay = [from, (from + end) / 2, end - frame].every((T) => scene.background(T)[3] < 0.5);

  // 1. Every frame, very small: light, change, flashing.
  const light: Float32Array[] = [];
  const change: number[] = [];
  const times: number[] = [];
  let before: Uint8Array | null = null;
  let blank: number[] = [];
  for (let n = 0; n < count; n += every) {
    const T = from + n * frame;
    const picture = await projector.exact({ T, scale: small, samples: 1 });
    const bytes = projector.read(picture);
    const { width, height } = picture;
    projector.gl.release(picture);
    const grid = new Float32Array(COLUMNS * ROWS);
    const cells = new Uint32Array(COLUMNS * ROWS);
    let moved = 0;
    let [low, high] = [255, 0];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const [r, g, b] = [bytes[i]!, bytes[i + 1]!, bytes[i + 2]!];
      const cell = Math.min(ROWS - 1, Math.floor((y * ROWS) / height)) * COLUMNS + Math.min(COLUMNS - 1, Math.floor((x * COLUMNS) / width));
      grid[cell]! += 0.2126 * toLinear(r / 255) + 0.7152 * toLinear(g / 255) + 0.0722 * toLinear(b / 255);
      cells[cell]!++;
      const grey = (r * 2 + g * 5 + b) >> 3;
      low = Math.min(low, grey);
      high = Math.max(high, grey);
      if (before) { const d = Math.abs(r - before[i]!) + Math.abs(g - before[i + 1]!) + Math.abs(b - before[i + 2]!); if (d > 12) moved++; }
    }
    for (let c = 0; c < grid.length; c++) grid[c]! /= Math.max(1, cells[c]!);
    light.push(grid);
    change.push(before ? moved / (width * height) : 0);
    times.push(T);
    if (high - low < 6) blank.push(T);
    before = bytes;
  }

  // Flashes: a pair of opposite changes of a tenth of full light, where the darker is below 0.8.
  const window = Math.round(1000 / frame / every);
  const turns: number[][] = Array.from({ length: COLUMNS * ROWS }, () => []);
  for (let c = 0; c < COLUMNS * ROWS; c++) {
    let [anchor, way] = [light[0]![c]!, 0];
    for (let n = 1; n < light.length; n++) {
      const v = light[n]![c]!;
      const d = v - anchor;
      if (Math.abs(d) >= 0.1 && Math.min(v, anchor) < 0.8 && Math.sign(d) !== way) { turns[c]!.push(n); way = Math.sign(d); anchor = v; } else if (way === 0 ? false : Math.sign(d) === way) anchor = v;
    }
  }
  const flashing: number[] = [];
  for (let n = 0; n < light.length; n++) {
    let area = 0;
    for (const t of turns) if (t.filter((k) => k > n - window && k <= n).length > 6) area++;
    if (area > (COLUMNS * ROWS) / 4) flashing.push(times[n]!);
  }
  for (const [a, b] of stretches(flashing, frame * every)) findings.push({ level: 'error', rule: 'flashing', at: Math.max(0, a - 1000), until: b, say: `More than three flashes in a second over a quarter of the frame or more. This can cause seizures (WCAG 2.3.1)`, fix: 'Flash less often, over a smaller area, or with less difference in light' });

  if (blank.includes(times[0]!) && from === 0 && !overlay) { const [first] = stretches(blank, frame * every); if (first![1] < end - frame * 2) findings.push({ level: first![1] > 500 ? 'warning' : 'note', rule: 'empty start', at: 0, until: first![1], say: `The first ${s(first![1] + frame)} are one flat colour. Players often show the first frame as the still picture`, fix: 'Begin with something already in the frame' }); }
  if (blank.length > times.length * 0.98) findings.push({ level: 'error', rule: 'empty film', say: 'Every frame is one flat colour' });
  findings.push(...checkClips(film, { from, to: end, flat: stretches(blank, frame * every).map(([a, b]) => [a, b + frame]) }));
  const cutShort = to === undefined ? unfinished(film) : [];
  if (cutShort.length) findings.push({ level: 'note', rule: 'abrupt end', at: end, layers: [...new Set(cutShort.map((n) => n.split('.')[0]!))], say: `The film ends while ${cutShort.slice(0, 5).join(', ')} ${cutShort.length === 1 ? 'is' : 'are'} still on the way`, fix: 'Let the last movement settle, and hold for about a second' });

  // 2. Where everything is.
  const step = Math.max(frame, (end - from) / 600);
  const paths = new Map<string, Array<{ T: number; seen: Seen }>>();
  const together: Array<{ T: number; list: Seen[] }> = [];
  await projector.scout(Array.from({ length: Math.ceil((end - 0.5 - from) / step) }, (_, i) => from + i * step));
  for (let T = from; T < end - 0.5; T += step) {
    const list = seenAt(projector, T);
    together.push({ T, list });
    for (const seen of list) { const key = `${seen.id}#${seen.copy}`; const path = paths.get(key); if (path) path.push({ T, seen }); else paths.set(key, [{ T, seen }]); }
  }
  // Nothing happens.
  /** Whether something in the picture is elsewhere at the end, or larger: too slow for a pixel to change from frame to frame, but the eye feels it. */
  const drifts = (a: number, b: number) => {
    const [one, two] = [together.findLast((n) => n.T <= a + step) ?? together[0], together.findLast((n) => n.T <= b)];
    return !!one && !!two && one.list.some((s) => {
      const then = two.list.find((o) => o.id === s.id && o.copy === s.copy);
      const shown = s.opacity > 0.1 && s.type !== 'group' && s.box.right > -W / 2 && s.box.left < W / 2 && s.box.bottom > -H / 2 && s.box.top < H / 2;
      const ground = s.type === 'shape' && [s.box, then?.box].every((o) => o && o.left <= -W / 2 && o.right >= W / 2 && o.top <= -H / 2 && o.bottom >= H / 2);
      return shown && !ground && !!then && s.corners.some(([x, y], i) => Math.hypot(then.corners[i]![0] - x, then.corners[i]![1] - y) > short * 0.003);
    });
  };
  const calm = times.filter((_, i) => i > 0 && change[i]! < 0.0004);
  const holds = (film.markers ?? []).filter((m) => m.kind === 'hold');
  for (const [a, b] of stretches(calm, frame * every)) {
    if (overlay || b - a < 1500 || holds.some((m) => m.at <= a + 400 && m.at + (m.length ?? Infinity) >= b - 400) || drifts(a, b)) continue;
    findings.push({ level: b - a > 3000 ? 'warning' : 'note', rule: 'dead air', at: a, until: b, say: `Nothing moves for ${s(b - a)}`, fix: 'Let something small keep moving, cut sooner, or mark it as meant: {"mark": "pause", "at": ' + Math.round(a) + ', "kind": "hold", "length": ' + Math.round(b - a) + '}' });
  }
  /** How fast it travels, or its edges do when it grows with the same words in it, in film pixels a second. */
  const speedAt = (path: Array<{ T: number; seen: Seen }>, i: number) => {
    const [a, b] = [path[Math.max(0, i - 1)]!, path[Math.min(path.length - 1, i + 1)]!];
    if (b.T <= a.T) return 0;
    const grows = a.seen.text === b.seen.text ? Math.max(Math.abs(b.seen.box.right - b.seen.box.left - a.seen.box.right + a.seen.box.left), Math.abs(b.seen.box.bottom - b.seen.box.top - a.seen.box.bottom + a.seen.box.top)) / 2 : 0;
    return (Math.max(Math.hypot(b.seen.x - a.seen.x, b.seen.y - a.seen.y), grows) / (b.T - a.T)) * 1000;
  };

  const texts: Array<{ id: string; path: Array<{ T: number; seen: Seen }>; rest: Array<{ T: number; seen: Seen }> }> = [];
  for (const path of paths.values()) {
    const { seen: { id, type } } = path[0]!;
    if (type !== 'text') continue;
    const rest = path.filter(({ seen }, i) => seen.opacity > 0.85 && (seen.shown ?? 1) > 0.95 && speedAt(path, i) < short * 0.06 && seen.text!.trim());
    if (rest.length) texts.push({ id, path, rest });
  }
  for (const { id, path, rest } of texts) {
    // Cut off by the edge while it is meant to be read.
    const over = (b: Seen['box']) => ({ left: -W / 2 - b.left, right: b.right - W / 2, top: -H / 2 - b.top, bottom: b.bottom - H / 2 });
    const cut = rest.map(({ T, seen }) => ({ T, seen, o: over(seen.box) })).filter(({ o, seen: { box } }) => Math.max(o.left, o.right, o.top, o.bottom) > 2 && box.right > -W / 2 && box.left < W / 2 && box.bottom > -H / 2 && box.top < H / 2);
    // On a map or a wall that the camera goes along, names come into the frame and leave it. They only have to be whole for long enough.
    const inside = stretches(rest.filter(({ seen }) => Math.max(...Object.values(over(seen.box))) <= 2).map(({ T }) => T), step).reduce((most, [a, b]) => Math.max(most, b - a), 0) / 1000;
    if (cut.length && inside >= readingTime(rest[0]!.seen.text!) && speedAt(path, path.findIndex(({ T }) => T === cut[0]!.T)) > 4) {
      findings.push({ level: 'note', rule: 'near the edge', at: cut[0]!.T, until: cut.at(-1)!.T, layers: [id], say: `${id} leaves the frame or comes into it while the picture moves; before or after that it is whole for ${inside.toFixed(1)} s` });
    } else if (cut.length) {
      const [side, by] = Object.entries(cut[0]!.o).sort((a, b) => b[1] - a[1])[0]!;
      findings.push({ level: 'error', rule: 'cut off', at: cut[0]!.T, until: cut.at(-1)!.T, layers: [id], say: `${id} reaches ${px(by)} past the ${side} edge`, fix: `Make it smaller, set its width so that it wraps, or move it ${side === 'left' ? 'right' : side === 'right' ? 'left' : side === 'top' ? 'down' : 'up'}` });
    } else {
      const near = rest.map(({ T, seen }) => ({ T, by: Math.max(W * 0.035 + over(seen.box).left, W * 0.035 + over(seen.box).right, H * 0.035 + over(seen.box).top, H * 0.035 + over(seen.box).bottom) })).filter(({ by }) => by > 1);
      if (near.length) findings.push({ level: 'note', rule: 'near the edge', at: near[0]!.T, until: near.at(-1)!.T, layers: [id], say: `${id} comes within 3.5% of the frame’s edge, where some players and platforms cover or crop it` });
    }
    const size = Math.max(...rest.map(({ seen }) => seen.size!));
    if (size < short * 0.0155) findings.push({ level: 'error', rule: 'too small', at: rest[0]!.T, layers: [id], say: `${id} is ${px(size)} tall type in a ${W} × ${H} frame: unreadable on a phone`, fix: `Use at least ${px(short * 0.026)}` });
    else if (size < short * 0.0255) findings.push({ level: 'warning', rule: 'too small', at: rest[0]!.T, layers: [id], say: `${id} is only ${px(size)} type; on a phone that is hard to read`, fix: `Use ${px(short * 0.03)} or more` });
    // Long enough to read, counted for each wording.
    const byText = new Map<string, number[]>();
    for (const { T, seen } of rest) byText.set(seen.text!, [...(byText.get(seen.text!) ?? []), T]);
    const changing = byText.size > 6; // a counter is watched, not read
    if (!changing) for (const [text, at] of byText) {
      const longest = stretches(at, step).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0]!;
      const have = (longest[1] - longest[0] + step) / 1000;
      const need = readingTime(text);
      if (have < need * 0.92 && text.trim().length > 1) findings.push({ level: have < need * 0.6 ? 'warning' : 'note', rule: 'reading time', at: longest[0], until: longest[1], layers: [id], say: `“${text.replace(/\s+/g, ' ').slice(0, 48)}${text.length > 48 ? '…' : ''}” can be read for ${have.toFixed(1)} s and needs about ${need.toFixed(1)} s`, fix: 'Hold it longer, bring it in faster, or use fewer words' });
    }
    void path;
  }

  /** Whether something that lets nothing through lies between two layers, where they would meet. */
  const hidden = (T: number, list: Seen[], a: Seen, b: Seen): boolean => {
    const meet = { left: Math.max(a.box.left, b.box.left), right: Math.min(a.box.right, b.box.right), top: Math.max(a.box.top, b.box.top), bottom: Math.min(a.box.bottom, b.box.bottom) };
    return list.slice(list.indexOf(a) + 1, list.indexOf(b)).some((c) => {
      return isSolid(projector, T, c) && c.box.left <= meet.left + 1 && c.box.right >= meet.right - 1 && c.box.top <= meet.top + 1 && c.box.bottom >= meet.bottom - 1;
    });
  };

  // Texts on top of each other.
  const clash = new Map<string, number[]>();
  for (const { T, list } of together) {
    const still = list.filter((seen) => seen.type === 'text' && seen.opacity > 0.6 && (seen.shown ?? 1) > 0.6 && seen.text!.trim());
    for (const [i, a] of still.entries()) for (const b of still.slice(i + 1)) {
      if (a.id === b.id) continue;
      const on = onTop(a, b);
      if (on > 0.06 && hidden(T, list, a, b)) continue;
      // The same words in one place are its shadow or its glow.
      if (on > 0.06 && !(a.text === b.text && on > 0.5)) { const key = [a.id, b.id].join('\u0001'); clash.set(key, [...(clash.get(key) ?? []), T]); }
    }
  }
  for (const [key, at] of clash) for (const [a, b] of stretches(at, step)) if (b - a > 120) { const layers = key.split('\u0001'); findings.push({ level: b - a > 400 ? 'warning' : 'note', rule: 'texts collide', at: a, until: b, layers, say: `${layers[0]} and ${layers[1]} lie on top of each other` }); break; }

  // Contrast: the picture without the text, where the text is.
  for (const { id, rest } of texts.slice(0, 40)) {
    const { T, seen } = rest[Math.floor(rest.length / 2)]!;
    const place = scene.places.get(id)!;
    let fill: Paint | null = null;
    try { fill = scene.valueAt(place, 'fill', T) as Paint; } catch { continue; }
    const colors = Array.isArray(fill) ? [fill] : fill.stops.map(([, c]) => c);
    if (colors.every((c) => c[3] < 0.2)) continue;
    const scale = Math.min(1, 640 / W);
    // The same words in the same place are its glow, shadow or outline, not something behind it.
    const twins = new Set(seenAt(projector, T).filter((o) => o.id !== id && o.type === 'text' && o.text === seen.text && shared(o.box, seen.box) > 0.5).map((o) => o.id));
    const others = new Set([...scene.places.values()].filter((p) => !p.children.length && p.id !== id && !twins.has(p.id) && p.layer.type !== 'adjust').map((p) => p.id));
    const picture = await projector.exact({ T, scale, samples: 1, only: others });
    const bytes = projector.read(picture, { alpha: overlay });
    const [w, h] = [picture.width, picture.height];
    projector.gl.release(picture);
    const levels: number[] = [];
    const [x0, x1, y0, y1] = [(seen.box.left + W / 2) * scale, (seen.box.right + W / 2) * scale, (seen.box.top + H / 2) * scale, (seen.box.bottom + H / 2) * scale].map(Math.round) as [number, number, number, number];
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y += 2) for (let x = Math.max(0, x0); x < Math.min(w, x1); x += 2) { const i = (y * w + x) * 4; if (bytes[i + 3]! > 200) levels.push(luminance([toLinear(bytes[i]! / 255), toLinear(bytes[i + 1]! / 255), toLinear(bytes[i + 2]! / 255)])); }
    if (levels.length < 4) continue;
    levels.sort((a, b) => a - b);
    const own = colors.map((c) => luminance(c));
    const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const worst = Math.min(...own.flatMap((o) => [0.1, 0.5, 0.9].map((q) => ratio(o, levels[Math.floor(q * (levels.length - 1))]!))));
    const large = seen.size! >= short * 0.035;
    const need = large ? 3 : 4.5;
    if (worst < need) findings.push({ level: worst < need * 0.6 ? 'error' : 'warning', rule: 'contrast', at: T, layers: [id], say: `${id} (${formatColor(colors[0]!)}) has a contrast of ${worst.toFixed(1)} to 1 with what is behind it; ${need} to 1 is needed for type this size`, fix: 'Change the colour, or put something calm behind it' });
  }

  // 3. The film as written.
  // Parts of a page that no selector has ever found.
  const lost = new Map([...scene.places.values()].filter(({ layer }) => layer.type === 'element' && !layer.hidden && ![...paths.values()].some((p) => p[0]!.seen.id === layer.id) && !projector.live.problems.size).map(({ layer }) => [layer.id, String(layer.select ?? '')] as const));
  const visible = new Set([...paths.values()].filter((p) => p.some(({ seen }) => seen.opacity > 0.02 && seen.ink.right > -W / 2 && seen.ink.left < W / 2 && seen.ink.bottom > -H / 2 && seen.ink.top < H / 2)).map((p) => p[0]!.seen.id));
  const mattes = new Set([...walk(film.layers)].map(({ layer }) => layer.matte).filter(Boolean));
  if (from === 0 && to === undefined) for (const { layer, parent } of walk(film.layers)) {
    if (['sound', 'camera', 'adjust', 'act', 'pointer'].includes(layer.type) || layer.hidden || lost.has(layer.id) || mattes.has(layer.id) || visible.has(layer.id) || (isTrack(layer) && !layer.layers.length) || (layer.type === 'group' && layer.layers?.some((l) => visible.has(l.id)))) continue;
    if (parent && !visible.has(parent.id) && parent.type === 'group') continue;
    findings.push({ level: 'warning', rule: 'never seen', layers: [layer.id], say: `${layer.id} is never visible`, fix: layer.type === 'group' && !layer.layers?.length ? 'It is an empty group' : 'Is it outside the frame, behind the end of the film, or transparent all the time?' });
  }
  for (const [id, select] of lost) findings.push({ level: 'error', rule: 'never found', layers: [id], say: `${id} finds nothing in its page with ${select}`, fix: 'measure "page" lists what is in it, with what finds each' });
  const broken = projector.live.problems;
  for (const [id, list] of projector.live.remarks) {
    if (broken.has(id)) continue;
    const website = isWebsite(scene.places.get(id)?.layer);
    const [own, noise] = [list.filter((r) => !website || r.kind === 'act' || r.kind === 'note'), list.filter((r) => website && r.kind !== 'act' && r.kind !== 'note')];
    for (const { kind, text, where } of own) findings.push({ level: kind === 'act' || kind === 'error' ? 'error' : kind === 'missing' ? 'warning' : 'note', rule: kind === 'act' ? 'did not work' : kind === 'note' || kind === 'blocked' ? 'in the page' : `page ${kind}`, layers: [where && scene.places.has(where) ? where : id], say: `${id}${where ? `, ${where}` : ''}: ${text}` });
    if (noise.length) findings.push({ level: 'note', rule: 'in the page', layers: [id], say: `${id} has ${noise.length} small faults of its own, the first: ${noise[0]!.text.slice(0, 160)}`, fix: 'Look whether anything is missing in the picture; if not, nothing has to be done' });
  }
  for (const [key, why] of [...scene.problems, ...projector.problems, ...broken]) findings.push({ level: 'error', rule: 'broken', layers: [key.split('.')[0]!], say: `${key}: ${why}` });
  for (const [key, why] of projector.assets.problems) findings.push({ level: 'error', rule: 'file', say: `${key.replace(/^(\w+):.*?([^:/]{1,60}).*$/s, '$1 $2')}: ${why}` });
  for (const family of new Set([...walk(film.layers)].filter(({ layer }) => layer.type === 'text').map(({ layer }) => (layer.font as string) ?? 'Archivo'))) {
    const known = FONTS.some((f) => f.family === family) || film.media?.some((m) => m.kind === 'font' && m.family === family);
    if (!known && !hasFont(family)) findings.push({ level: 'error', rule: 'font', say: `The font “${family}” is not here, so another one is used`, fix: `Choose one of ${FONTS.slice(0, 8).map((f) => f.family).join(', ')}, …, or add the font file as media` });
    else if (!known) findings.push({ level: 'note', rule: 'font', say: `“${family}” is installed on this computer but not part of the film; elsewhere it would look different`, fix: 'Add its file as media' });
  }

  // Straight-line speed starts and stops like a machine.
  const stiff = [...walk(film.layers)].flatMap(({ layer }) => ['x', 'y', 'scale', 'rotation'].filter((name) => { const v = layer[name]; return isAnimated(v) && (v.keys?.length ?? 0) > 1 && !v.expr && v.keys!.some((k, i) => i > 0 && k.ease === 'linear' && Math.abs(Number(k.v) - Number(v.keys![i - 1]!.v)) > (name === 'scale' ? 0.02 : 4)) && leavesOrStops(layer, name, film); }).map((name) => `${layer.id}.${name}`));
  if (stiff.length) findings.push({ level: 'note', rule: 'linear', layers: [...new Set(stiff.map((n) => n.split('.')[0]!))], say: `${stiff.slice(0, 6).join(', ')}${stiff.length > 6 ? ' and more' : ''} start${stiff.length === 1 ? 's' : ''} or stop${stiff.length === 1 ? 's' : ''} at full speed`, fix: 'Use settle to arrive, fall to leave, travel or drive in between; keep linear for things that drift through' });
  const eases = [...easesOf(film)].sort((a, b) => b[1] - a[1]);
  const all = eases.reduce((n, [, k]) => n + k, 0);
  if (all >= 10 && eases[0]![1] / all > 0.8) findings.push({ level: 'note', rule: 'sameness', say: `${Math.round((eases[0]![1] / all) * 100)}% of all movements use ${eases[0]![0]}`, fix: 'Heavy things start slowly and stop late; light things snap. Give each its own curve' });
  // What is on its way when the film opens does not begin: the eye finds it moving.
  const begins = happenings(film).filter((h) => h.kind === 'enters' || h.kind === 'parts begin' || (h.kind === 'departs' && TRAVELS.test(h.what) && h.T > frame));
  for (const h of begins) {
    const near = [...new Set(begins.filter((o) => o.T >= h.T && o.T < h.T + 60).map((o) => o.layer))];
    if (near.length > 5 && h.T >= from && h.T < end) { findings.push({ level: 'note', rule: 'all at once', at: h.T, layers: near.slice(0, 8), say: `${near.length} layers begin to move within 60 ms (${near.slice(0, 8).join(', ')}${near.length > 8 ? ', …' : ''}), so the eye does not know where to look`, fix: 'Let the most important one lead, and the others follow by 60 to 120 ms' }); break; }
  }
  if (film.brand?.colors?.length) {
    const allowed = film.brand.colors.map((c) => parseColor(lookUp(film.values, c))).filter((c) => c !== null);
    const odd = new Set<string>();
    const visit = (v: unknown) => { if (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v)) { const c = parseColor(v)!; if (c[3] > 0.02 && !allowed.some((a) => contrast(a, c) < 1.03 && Math.abs(a[0] - c[0]) + Math.abs(a[1] - c[1]) + Math.abs(a[2] - c[2]) < 0.02)) odd.add(v); } else if (Array.isArray(v)) v.forEach(visit); else if (typeof v === 'object' && v !== null) Object.values(v).forEach(visit); };
    visit([film.background, film.layers.map(function own(l: Layer): unknown { return { ...l, svg: 0, cels: 0, code: 0, html: 0, layers: l.layers?.map(own) }; })]);
    if (odd.size) findings.push({ level: 'warning', rule: 'brand colour', say: `Not among the brand’s colours: ${[...odd].slice(0, 10).join(', ')}` });
  }
  if (film.brand?.fonts?.length) { const odd = [...walk(film.layers)].filter(({ layer }) => layer.type === 'text' && !film.brand!.fonts!.includes((layer.font as string) ?? 'Archivo')).map(({ layer }) => layer.id); if (odd.length) findings.push({ level: 'warning', rule: 'brand font', layers: odd, say: `Not in a brand font: ${odd.slice(0, 8).join(', ')}` }); }

  const order = { error: 0, warning: 1, note: 2 };
  const known = Array.isArray(film.plan?.meant) ? (film.plan.meant as Meant[]) : [];
  const meant = [...new Set(findings.flatMap((f) => { const by = known.find((m) => covers(m, f)); return by ? [`${f.rule}${f.layers?.length ? ` (${f.layers.slice(0, 4).join(', ')}${f.layers.length > 4 ? ` and ${f.layers.length - 4} more` : ''})` : ''}${by.why ? `: ${by.why}` : ''}`] : []; }))];
  return { meant, findings: findings.filter((f) => !known.some((m) => covers(m, f))).sort((a, b) => order[a.level] - order[b.level] || (a.at ?? 0) - (b.at ?? 0)), looked: { frames: times.length, from, to: end } };
}

/** Movements with a key on either side of the film's last moment. */
function unfinished(film: Film): string[] {
  const found: string[] = [];
  const inners = new Map<string, Inner>();
  for (const { layer, parent } of walk(film.layers)) {
    const outer = parent ? inners.get(parent.id)! : filmTime(Infinity);
    const inner = innerOf(outer, layer);
    const when = (t: number) => outer.film((layer.at ?? 0) + t);
    inners.set(layer.id, inner);
    if (layer.type === 'sound' || layer.hidden || inner.open[1] < film.length) continue;
    for (const [name, value] of Object.entries(layer)) {
      const keys = isAnimated(value) ? value.keys ?? [] : [];
      if (keys.some((k, i) => i > 0 && when(keys[i - 1]!.t) < film.length - 1 && when(k.t) > film.length + 1 && JSON.stringify(k.v) !== JSON.stringify(keys[i - 1]!.v))) found.push(`${layer.id}.${name}`);
    }
  }
  return found;
}

/** Whether a linear movement is seen to start or stop, rather than running through its whole life. */
function leavesOrStops(layer: Layer, name: string, film: Film): boolean {
  const v = layer[name];
  if (!isAnimated(v) || !v.keys) return false;
  const [first, last] = [v.keys[0]!, v.keys.at(-1)!];
  return first.t > 1 || last.t < (layer.length ?? film.length - (layer.at ?? 0)) - 1;
}
