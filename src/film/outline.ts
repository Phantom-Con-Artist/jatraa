import { bezierOf } from './ease.ts';
import { happenings, type Happening } from './events.ts';
import { isAnimated, isTrack, skipOf, STRUCTURE, walk, type Animated, type Film, type Key, type Layer, type Media } from './format.ts';
import { endOf, gapsOf, inOrder, startOf } from './tracks.ts';

const num = (n: number) => String(Number(n.toFixed(1)));
const cut = (text: string, most: number) => { const line = text.replace(/\s+/g, ' ').trim(); return line.length > most ? `${line.slice(0, most - 1)}…` : line; };

/** A value the way edits are written: keys as [time, value, ease]. Long code is shortened unless it is asked for. */
export function compact(value: unknown, whole = false): unknown {
  if (isAnimated(value)) {
    const keys = (value.keys as Key[] | undefined)?.map((k) => [k.t, k.v, ...(k.ease === undefined ? [] : [k.ease])]);
    if (keys && value.expr === undefined) return keys;
    return { ...(keys ? { keys } : {}), ...(value.expr === undefined ? {} : { expr: value.expr }), ...(value.value === undefined ? {} : { value: value.value }) };
  }
  if (typeof value === 'string' && !whole && value.length > 240) return `${value.slice(0, 200)}… (${value.length} characters)`;
  if (Array.isArray(value)) return value.map((v) => compact(v, whole));
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, compact(v, whole)]));
  return value;
}

/** Layers as text that can be changed and sent back. One line each, groups with their children below. */
export function writeLayer(layer: Layer, whole = false, indent = ''): string {
  const { layers, ...own } = layer;
  const line = JSON.stringify(compact(own, whole));
  return layers?.length ? `${indent}${line.slice(0, -1)},"layers":[\n${layers.map((l) => writeLayer(l, whole, `${indent} `)).join(',\n')}]}` : `${indent}${line}`;
}

const still = (value: unknown) => (typeof value === 'number' || typeof value === 'string' ? value : null);

function whatItIs(layer: Layer, media: Map<string, Media>): string {
  if (isTrack(layer)) return `track for ${layer.track === 'sound' ? 'sound' : 'pictures'}, ${layer.layers.length} ${layer.layers.length === 1 ? 'clip' : 'clips'}${layer.steady ? ', steady' : ''}`;
  const from = skipOf(layer) ? ` from ${num(skipOf(layer))}` : '';
  const size = () => { const [w, h] = [still(layer.width), still(layer.height)]; return w || h ? ` ${w ?? '?'}×${h ?? '?'}` : ''; };
  switch (layer.type) {
    case 'text': return `text “${cut(String(layer.text ?? ''), 48)}” ${still(layer.size) ?? 120} px ${String(layer.font ?? 'Archivo')} ${still(layer.weight) ?? 600}`;
    case 'shape': return `${String(layer.shape ?? 'rect')}${size() || (layer.shape === 'path' ? '' : ' 400×400')}`;
    case 'image': case 'video': return `${layer.type} ${layer.src ? String(layer.src) : 'drawn as SVG'}${from}${size()}`;
    case 'cels': return `${(layer.cels as unknown[] | undefined)?.length ?? 0} drawings${size()}`;
    case 'sound': return `sound ${layer.src ? String(layer.src) : String(layer.make ?? '')}${from}${layer.role ? `, ${String(layer.role)}` : ''}${still(layer.gain) ? `, ${still(layer.gain)} dB` : ''}`;
    case 'web': return `web ${layer.component ? String(layer.component) : 'page'}${from}${size()}`;
    case 'group': return `${layer.layers?.some(isTrack) ? `clips in one, with ${layer.layers.length} ${layer.layers.length === 1 ? 'track' : 'tracks'}` : `group of ${layer.layers?.length ?? 0}`}${from}${size()}`;
    default: return layer.type;
  }
}

/** Everything in the film, one line for each layer, back to front, in film time. */
export function outline(film: Film, { from = 0, to = Infinity, depth = Infinity }: { from?: number; to?: number; depth?: number } = {}): string[] {
  const media = new Map((film.media ?? []).map((m) => [m.id, m]));
  const lines: string[] = [];
  // Inside a group time counts from its zero, and what lies outside its opening is not seen.
  const visit = (layers: Layer[], zero: number, open: [number, number], level: number) => {
    const linked = new Map<string, string[]>();
    for (const t of layers) if (isTrack(t)) for (const l of t.layers) if (l.link) linked.set(String(l.link), [...(linked.get(String(l.link)) ?? []), l.id]);
    walkThrough(layers, zero, open, level, linked);
  };
  const walkThrough = (layers: Layer[], zero: number, open: [number, number], level: number, linked: Map<string, string[]>) => {
    for (const layer of layers) {
      const clip = layer.type === 'sound' && layer.src ? media.get(String(layer.src))?.length : undefined;
      const start = zero + (layer.at ?? 0);
      const end = layer.length !== undefined ? start + layer.length : clip !== undefined ? start + clip - skipOf(layer) : open[1];
      const [at, until] = [Math.max(open[0], start), Math.min(open[1], end)];
      const unseen = until <= at && end > start;
      if (unseen ? end < from || start > to : until < from || at > to) continue;
      const lands = layer.type === 'sound' && layer.make && typeof layer.lands === 'number' && layer.lands >= 0 ? zero + layer.lands : null;
      const place = (['x', 'y', 'z', 'scale', 'rotation'] as const).filter((n) => still(layer[n]) !== null).map((n) => `${n} ${still(layer[n])}`);
      const colour = still(layer.fill);
      const moving = Object.entries(layer).filter(([name, v]) => !STRUCTURE.includes(name) && isAnimated(v)).map(([name, v]) => { const { keys, expr } = v as { keys?: Key[]; expr?: string }; return keys?.length ? `${name} (${keys.length} keys, ${num(start + keys[0]!.t)} to ${num(start + keys.at(-1)!.t)}${expr ? ', with a rule' : ''})` : `${name} (rule)`; });
      const mates = layer.link ? (linked.get(String(layer.link)) ?? []).filter((id) => id !== layer.id) : [];
      const gaps = isTrack(layer) ? gapsOf(layer, film).map(([a, b]) => `${num(zero + a)}–${num(zero + b)}`) : [];
      const more = [
        unseen ? 'outside what the group shows' : '', mates.length ? `with ${mates.slice(0, 3).join(', ')}` : '', gaps.length ? `gaps ${gaps.slice(0, 8).join(', ')}${gaps.length > 8 ? ` and ${gaps.length - 8} more` : ''}` : '',
        layer.pin && layer.pin !== 'center' ? `pinned ${String(layer.pin)}` : '', ...place, colour === null ? '' : String(colour),
        moving.length ? `moving: ${moving.join(', ')}` : '',
        layer.units?.length ? `${layer.units.map((u) => `${u.by} by ${u.by} ${u.from ? 'in' : u.to ? 'out' : 'effect'}`).join(', ')}` : '',
        layer.copies ? `${still((layer.copies as { count?: Animated<number> }).count) ?? 'changing number of'} copies` : '',
        layer.effects?.length ? `effects: ${layer.effects.map((e) => `${e.id && e.id !== e.type ? `${e.id} (${e.type})` : e.type}${e.off ? ' off' : ''}`).join(', ')}` : '',
        layer.matte ? `shown through ${String(layer.matte)}` : '', layer.hidden ? 'hidden' : '', layer.locked ? 'locked by the person' : '', layer.note ? `(${cut(String(layer.note), 60)})` : '',
      ].filter(Boolean);
      lines.push(`${'  '.repeat(level)}${layer.id}  ${whatItIs(layer, media)}  ${lands === null ? `${num(unseen ? start : at)}–${num(isTrack(layer) ? zero + Math.max(0, ...layer.layers.map(endOf)) : unseen ? end : until)}` : `lands at ${num(lands)}`}${more.length ? `  ${more.join(' · ')}` : ''}`);
      if (layer.layers?.length) { if (isTrack(layer) && level + 1 < depth) walkThrough(inOrder(layer.layers), zero, open, level + 1, linked); else if (level + 1 < depth) visit(layer.layers, start - skipOf(layer), [at, until], level + 1); else lines.push(`${'  '.repeat(level + 1)}… ${[...walk(layer.layers)].length} layers inside`); }
    }
  };
  visit(film.layers, 0, [0, film.length], 0);
  return lines;
}

/** How the clips around some of them lie now, one line for each track. With the film before, also where a track changed that none of them is on, as after a removal. */
export function clipsAround(film: Film, ids: string[], before?: Film, most = 9): string[] {
  const wanted = new Set(ids);
  const was = new Map([...walk(before?.layers ?? [])].flatMap(({ layer }) => (isTrack(layer) ? [[layer.id, new Map(layer.layers.map((l) => [l.id, `${startOf(l)} ${endOf(l)}`]))] as const] : [])));
  return [...walk(film.layers)].flatMap(({ layer: track, parent }) => {
    if (!isTrack(track)) return [];
    const clips = inOrder(track.layers);
    const at = clips.flatMap((l, i) => (wanted.has(l.id) ? [i] : []));
    const old = was.get(track.id);
    if (!at.length && old) { const first = clips.findIndex((l) => old.get(l.id) !== `${startOf(l)} ${endOf(l)}`); if (first >= 0) at.push(first); else if (old.size > clips.length) at.push(clips.length - 1); }
    const near = at.flatMap((i) => [i - 1, i, i + 1]).filter((i) => i >= 0 && i < clips.length);
    if (!near.length) return at.length ? [`${track.id}  empty`] : [];
    const [first, last] = [near[0]!, Math.min(near.at(-1)!, near[0]! + most - 1)];
    const words = clips.slice(first, last + 1).flatMap((l, i) => { const earlier = clips[first + i - 1]; const gap = startOf(l) - (earlier ? endOf(earlier) : 0); return [...(gap > 500 / film.fps ? [`${num(gap)} ms gap`] : []), `${l.id} ${num(startOf(l))}–${num(endOf(l))}`]; });
    return [`${track.id}${parent ? ` in ${parent.id}` : ''}  ${first ? '… ' : ''}${words.join(' | ')}${last < clips.length - 1 ? ' …' : ''}`];
  });
}

/** The film in a few lines, before its layers. */
export function summary(film: Film, folder: string): string[] {
  const frames = Math.round((film.length * film.fps) / 1000);
  return [
    `“${film.name}”  ${film.width}×${film.height}, ${Number(film.fps.toFixed(3))} frames a second, ${num(film.length)} ms (${frames} frames), background ${typeof film.background === 'string' ? film.background : 'changing'}`,
    `Folder: ${folder}`,
    ...(film.values && Object.keys(film.values).length ? [`Values: ${Object.entries(film.values).map(([k, v]) => `$${k} ${isAnimated(v) ? '(moving)' : String(v)}`).join(', ')}`] : []),
    ...(film.markers?.length ? [`Markers: ${film.markers.slice(0, 60).map((m) => `${m.name} ${num(m.at)}${m.length ? `–${num(m.at + m.length)}` : ''}${m.kind ? ` (${m.kind})` : ''}`).join(', ')}${film.markers.length > 60 ? ` and ${film.markers.length - 60} more` : ''}`] : []),
    ...(film.media?.length ? [`Media: ${film.media.map((m) => `${m.id} (${m.kind}${m.width ? ` ${m.width}×${m.height}` : ''}${m.length ? ` ${(m.length / 1000).toFixed(1)} s` : ''}${m.family ? ` “${m.family}”` : ''})`).join(', ')}`] : []),
    ...(film.brand ? [`Brand rules: ${JSON.stringify(film.brand)}`] : []),
  ];
}

/** The moments worth a look: where things land, and halfway through what moves. Never more than asked for. */
export function moments(film: Film, from: number, to: number, most: number): number[] {
  const frame = 1000 / film.fps;
  const snap = (T: number) => Number((Math.round(Math.max(from, Math.min(to, T)) / frame) * frame).toFixed(3));
  const events = happenings(film).filter((h) => h.T >= from - 1 && h.T <= to + 1);
  const wanted = new Map<number, number>();
  const want = (T: number, weight: number) => { const at = snap(Math.min(T, film.length - frame)); wanted.set(at, (wanted.get(at) ?? 0) + weight); };
  want(from, 2);
  want(Math.min(to, film.length - frame), 2);
  const weigh: Record<Happening['kind'], number> = { lands: 3, 'parts done': 3, enters: 1, departs: 1, leaves: 1, 'parts begin': 1 };
  for (const [i, h] of events.entries()) {
    want(h.kind === 'leaves' ? h.T - frame : h.T, weigh[h.kind]);
    const next = events[i + 1];
    if ((h.kind === 'departs' || h.kind === 'parts begin' || h.kind === 'enters') && next && next.T - h.T > frame * 4) want((h.T + next.T) / 2, 1.5);
  }
  // What a piece of footage shows is seen best in its middle.
  for (const t of film.layers) if (isTrack(t) && t.track === 'picture' && !t.hidden) for (const l of t.layers) { const T = (startOf(l) + endOf(l)) / 2; if (T >= from && T <= to) want(T, 2.5); }
  for (const m of film.markers ?? []) if (m.at >= from && m.at <= to) want(m.at, m.kind === 'scene' ? 2.5 : 0.5);
  // Spread out: the strongest first, and none too close to one that has been chosen.
  const chosen: number[] = [];
  const room = (to - from) / most / 1.6;
  for (const near of [room, room / 2, frame * 0.9]) for (const [T] of [...wanted].sort((a, b) => b[1] - a[1] || a[0] - b[0])) if (chosen.length < most && chosen.every((c) => Math.abs(c - T) >= near)) chosen.push(T);
  for (let n = 0; chosen.length < Math.min(most, 6) && n < most; n++) { const T = snap(from + ((to - from) * (n + 0.5)) / most); if (chosen.every((c) => Math.abs(c - T) >= frame * 0.9)) chosen.push(T); }
  return chosen.sort((a, b) => a - b);
}

/** What goes on around a moment, in a few words. */
export function around(film: Film, T: number, reach: number): string {
  const near = happenings(film).filter((h) => Math.abs(h.T - T) <= reach);
  const words = [...new Map(near.map((h) => [`${h.layer} ${h.kind}`, `${h.layer} ${h.kind === 'parts done' ? 'has arrived' : h.kind === 'parts begin' ? 'begins' : h.kind}${h.what && !h.kind.startsWith('parts') ? ` (${h.what})` : ''}`])).values()];
  return words.slice(0, 4).join(', ');
}

/** An ease as words an agent can place. */
export const easeWords = (ease: Key['ease']): string => (typeof ease === 'string' ? ease : ease ? `bezier ${ease.join(', ')}` : 'power2.inOut');
