import type { RawAnimation, RawRecording, RawValue } from './clock.ts';
import { fitEasing } from './easing.ts';
import type { ElementInfo, Move, PropChange, Stagger, Timeline, TimelineEvent } from './timeline.ts';

/** Smallest change that counts as motion. */
const THRESHOLD: Record<string, number> = { opacity: 1e-4, scaleX: 1e-4, scaleY: 1e-4 };
const COLORS = new Set(['background', 'color', 'fill', 'stroke']);

/** Measured properties that a declared CSS property already explains. */
const EXPLAINS: Record<string, string[]> = {
  transform: ['x', 'y', 'z', 'scaleX', 'scaleY', 'rotate', 'rotateX', 'rotateY'],
  translate: ['x', 'y'], scale: ['scaleX', 'scaleY'], rotate: ['rotate'],
  left: ['x'], right: ['x'], marginLeft: ['x'], top: ['y'], bottom: ['y'], marginTop: ['y'],
  width: ['width'], height: ['height'], filter: ['blur'], backgroundColor: ['background'],
  borderRadius: ['radius'], borderTopLeftRadius: ['radius'], strokeDashoffset: ['dashOffset'],
};
const PROPS_WITH_SAME_NAME = ['opacity', 'color', 'fill', 'stroke'];

const round = (n: number, digits = 3) => Number(n.toFixed(digits));

export interface Context {
  source: string;
  viewport: { width: number; height: number };
  fps: number;
  fromUs: number;
  toUs: number;
  actions: Array<{ atUs: number; detail: string }>;
  /** Also produce curves and screen boxes. */
  detail?: boolean;
}

export function analyze(raw: RawRecording, context: Context): Timeline {
  const { fps, fromUs, toUs } = context;
  const frameUs = 1e6 / fps;
  const frames: number[] = [];
  for (let n = Math.ceil((fromUs - 1) / frameUs); Math.round(n * frameUs) <= toUs; n++) frames.push(Math.round(n * frameUs));

  const events: TimelineEvent[] = context.actions
    .filter((a) => a.atUs >= fromUs && a.atUs <= toUs)
    .map((a) => ({ atUs: a.atUs, type: 'action', detail: a.detail }));
  for (const a of raw.audio) if (a.atUs >= fromUs && a.atUs <= toUs) events.push({ atUs: a.atUs, type: 'audio', detail: a.detail });
  // Only the outermost element of an added or removed group is worth reporting.
  const parentOf = new Map(raw.elements.map((e) => [e.id, e.parent]));
  const flips = new Set(raw.presence.map((p) => `${p.atUs}:${p.element}:${p.present}`));
  for (const p of raw.presence) {
    if (flips.has(`${p.atUs}:${parentOf.get(p.element)}:${p.present}`)) continue;
    events.push({ atUs: p.atUs, type: p.present ? 'appear' : 'disappear', element: p.element, detail: '' });
  }

  const moves: Move[] = raw.animations.map(declaredMove).filter((m) => m.startUs <= toUs && (m.interruptedUs ?? m.endUs ?? Infinity) >= fromUs);
  const explained = new Map<string, Array<[number, number]>>();
  for (const m of moves) {
    if (m.pseudo) continue; // its values are not measured
    const props = m.changes.flatMap((c) => EXPLAINS[c.prop] ?? (PROPS_WITH_SAME_NAME.includes(c.prop) ? [c.prop] : []));
    for (const prop of props) {
      const key = `${m.element}:${prop}`;
      explained.set(key, [...(explained.get(key) ?? []), [m.startUs - 2 * frameUs, (m.interruptedUs ?? m.endUs ?? Infinity) + 2 * frameUs]]);
    }
  }

  for (const [id, track] of Object.entries(raw.tracks)) {
    const element = Number(id);
    const found: Move[] = [];
    for (const [prop, points] of Object.entries(track)) {
      if (prop === 'text') {
        const counted = countingText(points);
        if (!counted) {
          const [first, last] = [points[1]!, points.at(-1)!];
          events.push({ atUs: first[0], type: 'text', element, detail: points.length === 2 ? `"${points[0]![1]}" → "${last[1]}"` : `changes ${points.length - 1} times, ending as "${last[1]}"` });
          continue;
        }
        found.push(...sampledMoves(element, 'text', counted, frames, frameUs, toUs));
        continue;
      }
      if ((prop === 'width' || prop === 'height') && track.text) continue; // the box is only following its text
      const inherited = prop === 'color' && sameTrack(raw.tracks[parentOf.get(element) ?? -1]?.color, points);
      if (inherited) continue;
      const windows = explained.get(`${element}:${prop}`) ?? [];
      if (COLORS.has(prop)) found.push(...colorMoves(element, prop, points as Array<[number, string]>, frames, frameUs, toUs, windows));
      else found.push(...sampledMoves(element, prop, points as Array<[number, number]>, frames, frameUs, toUs, windows));
    }
    moves.push(...mergeProps(found, frameUs));
  }

  moves.sort((a, b) => a.startUs - b.startUs || a.element - b.element);
  events.sort((a, b) => a.atUs - b.atUs);
  const used = new Set([...moves.map((m) => m.element), ...events.flatMap((e) => e.element ?? [])]);
  const elements: ElementInfo[] = raw.elements.filter((e) => used.has(e.id));
  if (context.detail) for (const m of moves) {
    const curve = curveOf(m, raw.tracks[m.element], toUs);
    if (curve) m.curve = curve;
  }
  return {
    version: 1, source: context.source, viewport: context.viewport, fps, fromUs, toUs,
    elements, moves, staggers: findStaggers(moves, parentOf, frameUs), events, blindSpots: raw.blindSpots,
    ...(context.detail && { boxes: raw.boxes }),
  };
}

const parseColor = (c: string) => { const n = (c.match(/[\d.]+/g) ?? []).map(Number); return [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0, (n[3] ?? 1) * 255]; };

/** Turns colors into the channel that changes most, and leaves numbers alone. */
function asNumbers(points: Array<[number, RawValue]>): Array<[number, number]> | null {
  if (points.every(([, v]) => typeof v === 'number')) return points as Array<[number, number]>;
  if (!points.every(([, v]) => String(v).startsWith('rgb'))) return countingText(points);
  const colors = points.map(([t, v]) => [t, parseColor(String(v))] as const);
  const spread = [0, 1, 2, 3].map((ch) => Math.max(...colors.map(([, c]) => c[ch]!)) - Math.min(...colors.map(([, c]) => c[ch]!)));
  const channel = spread.indexOf(Math.max(...spread));
  return colors.map(([t, c]) => [t, c[channel]!]);
}

/** The measured shape of a move, from the property that changed most relative to its own scale. */
function curveOf(move: Move, track: Record<string, Array<[number, RawValue]>> | undefined, toUs: number): number[] | undefined {
  if (!track || move.pseudo || move.easing.name === 'jump') return;
  const end = Math.min(toUs, move.interruptedUs ?? Infinity, move.startUs + (move.endUs === null && move.precision === 'sampled' ? toUs : move.durationUs));
  if (end <= move.startUs) return;
  const steps = 40;
  let best: number[] | undefined;
  let bestSpan = 0;
  for (const prop of move.changes.flatMap((c) => EXPLAINS[c.prop] ?? [c.prop])) {
    const numbers = track[prop] && asNumbers(track[prop]);
    if (!numbers) continue;
    const points = prop.startsWith('rotate') ? unwind(numbers) : numbers;
    const at = (us: number) => {
      const next = points.findIndex(([t]) => t > us);
      if (next === 0) return points[0]![1];
      if (next < 0) return points.at(-1)![1];
      const [[t0, a], [t1, b]] = [points[next - 1]!, points[next]!];
      return a + ((b - a) * (us - t0)) / (t1 - t0);
    };
    const values = Array.from({ length: steps + 1 }, (_, i) => at(move.startUs + ((end - move.startUs) * i) / steps));
    const low = Math.min(...values);
    const high = Math.max(...values);
    const span = (high - low) / (['opacity', 'scaleX', 'scaleY'].includes(prop) ? 1 : 100);
    if (span <= bestSpan) continue;
    bestSpan = span;
    // Progress runs from start to end value, or between the extremes when it comes back to where it began.
    const returns = Math.abs(values.at(-1)! - values[0]!) < (high - low) * 0.3;
    const [zero, one] = returns ? [low, high] : [values[0]!, values.at(-1)!];
    best = values.map((v) => round((v - zero) / (one - zero)));
  }
  return best;
}

function declaredMove(a: RawAnimation): Move {
  const rate = Math.abs(a.rate) || 1;
  const startUs = Math.round(a.bornUs + (a.delay * 1000) / rate);
  const durationUs = Math.round((a.duration * 1000) / rate);
  const first = a.keyframes[0];
  const last = a.keyframes.at(-1);
  const props = new Set(a.keyframes.flatMap((k) => Object.keys(k.values)));
  const changes: PropChange[] = [...props].map((prop) => ({ prop, from: first?.values[prop] ?? '(current)', to: last?.values[prop] ?? '(current)' }));
  const steps = new Set(a.keyframes.slice(0, -1).map((k) => k.easing));
  const perKeyframe = steps.size === 1 ? [...steps][0]! : 'per keyframe';
  const easing = a.easing === 'linear' ? perKeyframe : perKeyframe === 'linear' ? a.easing : `${a.easing} over ${perKeyframe}`;
  const kinds: Record<string, string> = { CSSAnimation: 'css-animation', CSSTransition: 'css-transition' };
  return {
    element: a.element,
    precision: 'declared',
    source: kinds[a.kind] ?? 'web-animation',
    ...(a.name && { name: a.name }),
    ...(a.pseudo && { pseudo: a.pseudo }),
    changes,
    startUs,
    endUs: a.iterations === 'infinite' ? null : startUs + Math.round(durationUs * a.iterations),
    durationUs,
    delayUs: Math.round((a.delay * 1000) / rate),
    iterations: a.iterations,
    ...(a.direction !== 'normal' && { direction: a.direction }),
    easing: { name: easing },
    ...(a.interruptedUs !== undefined && { interruptedUs: a.interruptedUs }),
    ...(a.keyframes.length > 2 && { keyframes: a.keyframes }),
  };
}

function countingText(points: Array<[number, RawValue]>): Array<[number, number]> | null {
  if (points.length < 4) return null;
  const numbers = points.map(([t, v]) => [t, Number(String(v).replace(/[^\d.-]/g, '') || NaN)] as [number, number]);
  return numbers.every(([, n]) => Number.isFinite(n)) ? numbers : null;
}

const sameTrack = (a: Array<[number, RawValue]> | undefined, b: Array<[number, RawValue]>) => JSON.stringify(a) === JSON.stringify(b);

/** Measured angles jump at 180 degrees. This makes a full turn read as 0 to 360. */
function unwind(points: Array<[number, number]>): Array<[number, number]> {
  let turns = 0;
  return points.map(([t, v], i) => {
    const step = i ? v - points[i - 1]![1] : 0;
    if (Math.abs(step) > 180) turns -= Math.sign(step);
    return [t, v + turns * 360];
  });
}

/** Expands stored changes to one value per frame. Frames before the first point have no value. */
function dense<T>(points: Array<[number, T]>, frames: number[]): Array<[number, T]> {
  const out: Array<[number, T]> = [];
  let i = -1;
  for (const t of frames) {
    while (i + 1 < points.length && points[i + 1]![0] <= t) i++;
    if (i >= 0) out.push([t, points[i]![1]]);
  }
  return out;
}

/** Changes inside the explained windows belong to a declared animation and are left out. */
function sampledMoves(element: number, prop: string, points: Array<[number, number]>, frames: number[], frameUs: number, toUs: number, explained: Array<[number, number]> = []): Move[] {
  const series = dense(prop.startsWith('rotate') ? unwind(points) : points, frames);
  const threshold = THRESHOLD[prop] ?? 0.01;
  const runs: Array<[number, number]> = [];
  const pause = Math.max(2, Math.round(50_000 / frameUs));
  let begin = -1;
  let lastChange = -1;
  const close = () => {
    if (begin >= 0) runs.push([begin, lastChange]);
    begin = -1;
  };
  for (let i = 1; i < series.length; i++) {
    const time = series[i]![0];
    if (explained.some(([a, b]) => time >= a && time <= b)) close();
    else if (Math.abs(series[i]![1] - series[i - 1]![1]) > threshold) {
      if (begin < 0) begin = i - 1;
      lastChange = i;
    } else if (begin >= 0 && i - lastChange > pause) close();
  }
  close();
  // A settling spring pauses at each turn. Rejoin those last wobbles with the move they belong to.
  const size = ([a, b]: [number, number]) => { const v = series.slice(a, b + 1).map(([, n]) => n); return Math.max(...v) - Math.min(...v); };
  const joined: Array<[number, number]> = [];
  for (const run of runs) {
    const previous = joined.at(-1);
    if (previous && size(run) < size(previous) * 0.02 && run[0] - previous[1] < (previous[1] - previous[0]) * 0.25) previous[1] = run[1];
    else joined.push(run);
  }
  // A value that is first set and then animated from there makes one big step before the real motion.
  const parts = joined.flatMap(([a, b]): Array<[number, number]> => {
    if (b - a < 4) return [[a, b]];
    const step = (i: number) => series[i + 1]![1] - series[i]![1];
    const after = Math.max(Math.abs(step(a + 1)), Math.abs(step(a + 2)));
    const turnsBack = Math.sign(step(a)) === -Math.sign(step(a + 1) || step(a + 2));
    if (Math.abs(step(a)) <= after * (turnsBack ? 3 : 8)) return [[a, b]];
    let start = a + 1;
    while (start < b && Math.abs(step(start)) <= threshold) start++;
    return [[a, a + 1], [start, b]];
  });
  return parts.map(([a, b]) => describeRun(element, prop, series.slice(a, b + 1), frameUs, toUs));
}

function describeRun(element: number, prop: string, run: Array<[number, number]>, frameUs: number, toUs: number): Move {
  const times = run.map(([t]) => t);
  const values = run.map(([, v]) => v);
  const from = values[0]!;
  const to = values.at(-1)!;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const unfinished = toUs - times.at(-1)! < frameUs * 1.5;
  const move: Move = {
    element, precision: 'sampled', source: 'script',
    changes: [{ prop, from: round(from), to: round(to) }],
    startUs: times[0]!, endUs: unfinished ? null : times.at(-1)!, durationUs: times.at(-1)! - times[0]!, iterations: 1,
    easing: { name: 'custom' },
  };
  if (run.length === 2) {
    move.startUs = times[1]!;
    move.endUs = times[1]!;
    move.durationUs = 0;
    move.easing = { name: 'jump' };
    return move;
  }
  if (Math.abs(to - from) < (high - low) * 0.3) {
    move.easing = { name: 'back-and-forth' };
    move.changes = [{ prop, from: round(low), to: round(high) }];
    return move;
  }
  const progress = values.map((v) => (v - from) / (to - from));
  if (unfinished) {
    const steady = progress.every((p, i) => Math.abs(p - i / (progress.length - 1)) < 0.02);
    move.easing = { name: steady ? 'linear' : 'unfinished' };
    return move;
  }
  const fit = fitEasing(times, progress, frameUs);
  move.easing = fit.easing;
  // Fitted times are good to about a tenth of a millisecond at best.
  move.startUs = Math.max(0, Math.round(fit.startUs / 100) * 100);
  move.endUs = Math.round(fit.endUs / 100) * 100;
  move.durationUs = move.endUs - move.startUs;
  const overshoot = Math.max(...progress) - 1;
  if (overshoot > 0.005) move.overshoot = round(overshoot);
  return move;
}

function colorMoves(element: number, prop: string, points: Array<[number, string]>, frames: number[], frameUs: number, toUs: number, explained: Array<[number, number]>): Move[] {
  if (points.some(([, c]) => !c.startsWith('rgb'))) return [];
  const at = (us: number) => points.findLast(([t]) => t <= us)?.[1] ?? points[0]![1];
  return sampledMoves(element, prop, asNumbers(points)!, frames, frameUs, toUs, explained).map((m) => ({
    ...m,
    changes: [{ prop, from: at(m.startUs - (m.durationUs ? 0 : 1)), to: at((m.endUs ?? toUs) + frameUs) }],
  }));
}

/** Properties of one element that move together become one move. */
function mergeProps(moves: Move[], frameUs: number): Move[] {
  const out: Move[] = [];
  const near = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) <= frameUs * 1.5);
  for (const m of moves) {
    const twin = out.find((o) => near(o.startUs, m.startUs) && near(o.endUs, m.endUs) && o.easing.name === m.easing.name);
    if (twin) twin.changes.push(...m.changes);
    else out.push(m);
  }
  return out;
}

function findStaggers(moves: Move[], parentOf: Map<number, number | null>, frameUs: number): Stagger[] {
  const groups = new Map<string, number[]>();
  moves.forEach((m, i) => {
    if (m.easing.name === 'jump') return;
    const key = [parentOf.get(m.element), m.source, m.easing.name, m.changes.map((c) => c.prop).join(), m.precision === 'declared' ? m.durationUs : ''].join('|');
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const staggers: Stagger[] = [];
  for (const group of groups.values()) {
    if (group.length < 3 || new Set(group.map((i) => moves[i]!.element)).size !== group.length) continue;
    const gaps = group.slice(1).map((i, n) => moves[i]!.startUs - moves[group[n]!]!.startUs);
    const gapUs = Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length);
    if (gapUs > 0 && gaps.every((g) => Math.abs(g - gapUs) <= frameUs)) staggers.push({ moves: group, gapUs });
  }
  return staggers;
}
