import { compile, type Env } from '../expr.ts';
import { seenAt, type Seen } from './measure.ts';
import type { Projector } from './projector.ts';
import { frameOf } from '../scene.ts';

/** Something that has to be true, such as "title.bottom < line.top - 20", at a moment or all through a stretch. */
export interface Claimed { that: string; at?: number; from?: number; to?: number; /** How far off still counts. */ within?: number }
export interface Outcome { that: string; ok: boolean; say: string; at?: number }

const SIGNS = ['<=', '>=', '==', '!=', '<', '>'] as const;
type Sign = (typeof SIGNS)[number];

/** Cuts text at a sign that is not inside brackets or quotes. */
function cutAt(text: string, signs: readonly string[]): { parts: string[]; found: string[] } {
  const [parts, found]: [string[], string[]] = [[], []];
  let [depth, quote, from] = [0, '', 0];
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '(') depth++; else if (c === ')') depth--;
    if (depth) continue;
    const sign = signs.find((s) => text.startsWith(s, i));
    if (sign) { parts.push(text.slice(from, i)); found.push(sign); i += sign.length - 1; from = i + 1; }
  }
  return { parts: [...parts, text.slice(from)].map((p) => p.trim()), found };
}

/** `or` holds a whole condition with || in it, which is only true or false. */
interface Comparison { left: string; sign: Sign | 'or'; right: string }
function claimsOf(that: string): Comparison[] {
  if (cutAt(that, ['||', ' or ']).found.length) return [{ left: cutAt(that, [' or ']).parts.map((part) => cutAt(part, [' and ']).parts.join(' && ')).join(' || '), sign: 'or', right: '1' }];
  return cutAt(that, ['&&', ' and ']).parts.map((part) => {
    const { parts, found } = cutAt(part, SIGNS);
    if (found.length !== 1) throw new Error(`"${part}" is not a comparison. Write one such as title.bottom < line.top - 20`);
    return { left: parts[0]!, sign: found[0] as Sign, right: parts[1]! };
  });
}

/** What can be asked of a layer besides its own properties: where it really is in the frame, with everything around it worked in. */
const measured = (seen: Seen, name: string): number | undefined => {
  switch (name) {
    case 'left': case 'right': case 'top': case 'bottom': return seen.box[name];
    case 'x': case 'y': case 'scale': case 'rotation': case 'opacity': case 'size': case 'shown': return seen[name];
    case 'w': case 'width': return seen.box.right - seen.box.left;
    case 'h': case 'height': return seen.box.bottom - seen.box.top;
    case 'cx': return (seen.box.left + seen.box.right) / 2;
    case 'cy': return (seen.box.top + seen.box.bottom) / 2;
  }
  return undefined;
};

class NotThere extends Error {}

/** Tries promises on every frame they are about, and says where the first and the worst break is. */
export async function expect(projector: Projector, list: Claimed[]): Promise<Outcome[]> {
  const scene = projector.scene!;
  const { film } = scene;
  const frame = 1000 / film.fps;
  projector.gl.release(await projector.exact({ T: list[0]?.at ?? list[0]?.from ?? 0, scale: 0.05, samples: 1 })); // sizes are right once fonts are here
  const moments = new Map<number, Map<string, Seen>>();
  const seen = (T: number) => { let found = moments.get(T); if (!found) { found = new Map(); for (const s of seenAt(projector, T)) if (s.copy === 0) found.set(s.id, s); moments.set(T, found); } return found; };
  const env = (T: number): Env => ({
    t: T / 1000, T: T / 1000, value: 0, i: 0, n: 1, w: 1,
    ref: (id, name) => {
      if (id === null) return scene.filmValue(name, T);
      if (id === 'film') { const value = frameOf(film)[name]; if (value !== undefined) return value; }
      const place = scene.places.get(id);
      if (!place) throw new Error(`There is no layer "${id}"${['frame', 'screen', 'canvas'].includes(id) ? '. The frame is called film: film.width, film.right' : ''}`);
      const now = seen(T).get(id);
      if (name === 'speed') { const [a, b] = [seen(T - frame).get(id), now]; return a && b ? (Math.hypot(b.x - a.x, b.y - a.y) / frame) * 1000 : 0; }
      if (name === 'there') return now && now.opacity > 0.01 ? 1 : 0;
      const value = now && measured(now, name);
      if (value !== undefined) return value;
      if (['left', 'right', 'top', 'bottom', 'x', 'y', 'w', 'h', 'width', 'height', 'cx', 'cy', 'opacity', 'scale', 'rotation', 'size', 'shown'].includes(name)) throw new NotThere(id);
      return scene.valueAt(place, name, T);
    },
    shift: (seconds) => env(T + seconds * 1000),
    sound: () => 0,
    memory: (_, make) => make(),
  });
  const show = (n: number) => Number(n.toFixed(2));
  /** Whether a place or size was asked for while the camera shows the film larger, smaller or from elsewhere. */
  const camera = film.layers.find((l) => l.type === 'camera' && !l.hidden);
  const throughCamera = (T: number, words: string): boolean => {
    if (!camera || !/\.(left|right|top|bottom|x|y|w|h|cx|cy|width|height|size|scale)\b/.test(words)) return false;
    const place = scene.places.get(camera.id)!;
    return (['zoom', 'x', 'y', 'z', 'rotation', 'rotationX', 'rotationY'] as const).some((name) => Math.abs(Number(scene.valueAt(place, name, T)) - (name === 'zoom' ? 1 : 0)) > 1e-3);
  };
  /** Where a layer is seen, turned or sized otherwise than its own property says: the property as well. */
  const own = (T: number, words: string): string => {
    const told: string[] = [];
    for (const [, id, name] of words.matchAll(/([\w-]+)\.(x|y|scale|rotation|opacity)\b/g)) {
      const place = scene.places.get(id!);
      const [now, set] = [seen(T).get(id!)?.[name as 'x'], place && Number(scene.valueAt(place, name!, T))];
      if (now !== undefined && set !== undefined && Math.abs(now - set) > (name === 'x' || name === 'y' ? 1 : 0.005)) told.push(`${id}.${name} itself is set to ${show(set)}`);
    }
    return told.length ? ` (seen in the frame, with all that is around it; ${[...new Set(told)].join(', ')})` : '';
  };
  const timesOf = (promise: Claimed): number[] => {
    const [from, to] = promise.at !== undefined ? [promise.at, promise.at] : [promise.from ?? 0, Math.min(promise.to ?? film.length, film.length - frame)];
    const times: number[] = [];
    for (let T = from; T <= to + 0.01; T += Math.max(frame, (to - from) / 2400)) times.push(T);
    return times;
  };
  // What lies in a page has to be asked for beforehand.
  await projector.scout(new Set(list.flatMap((promise) => timesOf(promise).flatMap((T) => (promise.that.includes('.speed') ? [T - frame, T] : [T])))));
  return list.map((promise): Outcome => {
    const { that, within = 0.5 } = promise;
    try {
      const claims = claimsOf(that).map((c) => ({ ...c, a: compile(c.left), b: compile(c.right) }));
      const times = timesOf(promise);
      const from = promise.at ?? promise.from ?? 0;
      if (!times.length) throw new Error('there is no frame in that stretch');
      let first: number | null = null;
      let last = 0;
      let count = 0;
      const absent = new Map<number, string>();
      let worst: { T: number; by: number; say: string } | null = null;
      for (const T of times) for (const c of claims) {
        let [a, b, by] = [0, 0, 0];
        try {
          a = Number(c.a(env(T)));
          b = Number(c.b(env(T)));
          by = c.sign === 'or' ? (a ? -1 : 1) : c.sign === '==' ? Math.abs(a - b) - within : c.sign === '!=' ? (Math.abs(a - b) <= within ? 1 : -1) : c.sign.startsWith('<') ? a - b : b - a;
        } catch (error) { if (!(error instanceof NotThere)) throw error; absent.set(T, error.message); break; }
        const broken = c.sign === '<' || c.sign === '>' ? by >= 0 : by > (c.sign === '==' || c.sign === '!=' || c.sign === 'or' ? 0 : 1e-6);
        if (!broken) continue;
        first ??= T;
        last = T;
        count++;
        if (!worst || by > worst.by) worst = { T, by, say: c.sign === 'or' ? 'none of it is true' : `${c.left} is ${show(a)}${/^-?[\d.]+$/.test(c.right) ? '' : `, ${c.right} is ${show(b)}`}${throughCamera(T, `${c.left} ${c.right}`) ? ', as the camera shows it' : ''}${own(T, `${c.left} ${c.right}`)}` };
      }
      const [missing] = absent.values();
      if (absent.size === times.length) return { that, ok: false, at: from, say: `${missing} is not in the picture ${times.length === 1 ? `at ${Math.round(from)} ms` : 'on any of these frames'}` };
      const left = absent.size ? `. ${absent.size} frames without ${missing} do not count` : '';
      if (first === null) return { that, ok: true, say: `${times.length === 1 ? `true at ${Math.round(from)} ms` : `true from ${Math.round(times[0]!)} to ${Math.round(times.at(-1)!)} ms, on ${times.length - absent.size} frames`}${left}` };
      return { that, ok: false, at: first, say: `${times.length === 1 ? `false at ${Math.round(first)} ms` : `false on ${count} of ${times.length} frames, first at ${Math.round(first)} ms, last at ${Math.round(last)} ms`}${left}. ${times.length > 1 ? `Worst at ${Math.round(worst!.T)} ms: ` : ''}${worst!.say}` };
    } catch (error) { return { that, ok: false, say: `cannot be tried: ${(error as Error).message}` }; }
  });
}
