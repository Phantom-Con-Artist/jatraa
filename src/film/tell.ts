import type { Seen } from './draw/measure.ts';
import type { PageThen } from './draw/projector.ts';
import type { Colors } from './draw/pixels.ts';
import { tellLevels } from './draw/scopes.ts';
import type { Film } from './format.ts';
import type { Heard } from './sound/listen.ts';
import type { Remark } from './web/talk.ts';

/** Turns what was measured into the few lines an agent needs. */
const n = (value: number, digits = 0) => { const text = value.toFixed(digits); return text === '-0' ? '0' : digits ? String(Number(text)) : text; };
export const when = (T: number, fps: number) => `${(T / 1000).toFixed(3)} s (f${Math.round((T * fps) / 1000)})`;

type Box = Seen['box'];
export interface Whole extends Seen { copies: number }

/** One entry for each layer: copies are taken together. */
export function whole(list: Seen[]): Whole[] {
  const all = new Map<string, Whole>();
  for (const seen of list) {
    const known = all.get(seen.id);
    if (!known) { all.set(seen.id, { ...seen, copies: 1 }); continue; }
    known.copies++;
    if (seen.under !== known.under) delete known.under;
    known.opacity = Math.max(known.opacity, seen.opacity);
    known.box = { left: Math.min(known.box.left, seen.box.left), top: Math.min(known.box.top, seen.box.top), right: Math.max(known.box.right, seen.box.right), bottom: Math.max(known.box.bottom, seen.box.bottom) };
  }
  return [...all.values()];
}
const wide = (b: Box) => b.right - b.left;
const tall = (b: Box) => b.bottom - b.top;

/** Where the camera stands when a box is in the middle and fills this share of the picture. The box is where it is without a camera. */
export const standFor = (box: Box, film: Film, fill = 0.7) => ({ zoom: Number(Math.min((film.width * fill) / wide(box), (film.height * fill) / tall(box)).toFixed(3)), x: Math.round((box.left + box.right) / 2), y: Math.round((box.top + box.bottom) / 2) });

/** Where a layer is in the frame, in one line. */
export function tellBox(s: Whole, film: Film): string {
  if (['camera', 'sound', 'adjust'].includes(s.type)) return `${s.id} (${s.type})`;
  const { box } = s;
  if (s.type === 'group' && s.loose !== false && wide(box) < 0.01 && tall(box) < 0.01) return `${s.id}  nothing in it is seen at this moment`;
  const out = [['left', -film.width / 2 - box.left], ['right', box.right - film.width / 2], ['top', -film.height / 2 - box.top], ['bottom', box.bottom - film.height / 2]].filter((o): o is [string, number] => (o[1] as number) > 1);
  const gone = box.right <= -film.width / 2 || box.left >= film.width / 2 || box.bottom <= -film.height / 2 || box.top >= film.height / 2;
  return [
    `${s.id}  x ${n(box.left)} to ${n(box.right)}, y ${n(box.top)} to ${n(box.bottom)}  (${n(wide(box))}×${n(tall(box))})`,
    s.copies > 1 ? `${s.copies} copies together` : '',
    s.size === undefined ? '' : `type ${n(s.size)} px`,
    Math.abs(s.rotation) > 0.05 ? `turned ${n(s.rotation, 1)}°` : '',
    s.opacity < 0.995 ? `opacity ${n(s.opacity, 2)}` : '',
    s.shown !== undefined && s.shown < 0.99 ? `${n(s.shown * 100)}% of its letters have arrived` : '',
    s.under ? `HIDDEN behind ${s.under}, which lies in front of it: {"order": "${s.id}", "after": "${s.under}"} brings it forward` : '',
    gone ? 'OUTSIDE THE FRAME' : out.length && s.type !== 'group' && wide(box) < film.width * 0.98 && tall(box) < film.height * 0.98 ? `reaches past the frame: ${out.map(([side, by]) => `${side} ${n(by)}`).join(', ')}` : '',
  ].filter(Boolean).join('  ');
}

/** What is in a page: a line for each thing, with what finds it. Those that can be seen have the numbers of the picture. */
export function tellPage(page: PageThen, first = 0): string[] {
  const { room: [, room], scrolled: [, down], items, left, hidden, lost } = page;
  if (lost) return [`${page.id}: nothing in the page fits ${lost}`];
  const line = (item: PageThen['items'][number], at: string) => [
    `${'  '.repeat(item.deep)}${item.select}`, `${item.kind}${item.name ? ` "${item.name}"` : ''}`, at, item.does ? { click: 'can be clicked', type: 'can be typed into', choose: 'has a choice', scroll: 'scrolls by itself' }[item.does] : '',
    item.all ? `one of ${item.all[1]}, all: ${item.all[0]}` : '', item.covered ? 'hidden now' : '', item.known ? `in the film: ${item.known}` : '',
  ].filter(Boolean).join('  ');
  const [here, away] = [items.filter((item) => !item.away), items.filter((item) => item.away)];
  return [
    `${page.id}${page.title ? ` "${page.title}"` : ''}  ${n(page.width)}×${n(page.height)} px${room > page.height + 2 ? `, ${n(room)} px with all that can be scrolled to, scrolled ${n(down)} px down` : ''}`,
    ...here.map((item, i) => `  ${first ? `${String(first + i).padStart(2)}  ` : ''}${line(item, `x ${n(item.box.left)} to ${n(item.box.right)}, y ${n(item.box.top)} to ${n(item.box.bottom)}`)}`),
    ...(away.length ? ['  Seen only after scrolling', ...away.map((item) => `  ${line(item, `${n(item.y + down)} px from the top, ${n(item.width)}×${n(item.height)}`)}`)] : []),
    ...(left ? [`  ${left} more: ask for a part of the page with "within"`] : []),
    ...(hidden ? [`  ${hidden} more are hidden at this moment, such as closed menus`] : []),
  ];
}

/** What went wrong in a page that can be shown. Of the noise of a website only the sum. */
export function tellRemarks(list: Remark[], website: boolean): string[] {
  const [own, noise] = [list.filter((r) => !website || r.kind === 'act' || r.kind === 'note'), list.filter((r) => website && r.kind !== 'act' && r.kind !== 'note')];
  return [...own.map((r) => `${r.where ? `${r.where}: ` : ''}${r.text}`), ...(noise.length ? [`${noise.length} small ${noise.length === 1 ? 'fault' : 'faults'} of the website itself, such as: ${noise[0]!.text.slice(0, 140)}`] : [])];
}

/** Distances, paddings and what lines up, for layers that are seen together. */
export function tellGaps(list: Seen[], film: Film): string[] {
  const all = whole(list);
  const lines = ['To the edges of the frame: left, right, top, bottom', ...all.map(({ id, box }) => `  ${id}  ${n(box.left + film.width / 2)}, ${n(film.width / 2 - box.right)}, ${n(box.top + film.height / 2)}, ${n(film.height / 2 - box.bottom)}`)];
  const between: string[] = [];
  for (const [i, a] of all.entries()) {
    // Only neighbours: what lies between two others says enough.
    const near = all.slice(i + 1).map((b) => {
      const [dx, dy] = [Math.max(b.box.left - a.box.right, a.box.left - b.box.right), Math.max(b.box.top - a.box.bottom, a.box.top - b.box.bottom)];
      return { b, dx, dy, far: Math.hypot(Math.max(0, dx), Math.max(0, dy)) };
    }).sort((p, q) => p.far - q.far).slice(0, 4);
    for (const { b, dx, dy } of near) {
      const inside = (x: Box, y: Box) => x.left >= y.left - 0.5 && x.right <= y.right + 0.5 && x.top >= y.top - 0.5 && x.bottom <= y.bottom + 0.5;
      const [inner, outer] = inside(a.box, b.box) ? [a, b] : inside(b.box, a.box) ? [b, a] : [null, null];
      if (inner && outer) between.push(`  ${inner.id} is inside ${outer.id}, with ${n(inner.box.left - outer.box.left)} left, ${n(outer.box.right - inner.box.right)} right, ${n(inner.box.top - outer.box.top)} above, ${n(outer.box.bottom - inner.box.bottom)} below`);
      else if (dx <= 0 && dy <= 0) between.push(`  ${a.id} and ${b.id} overlap by ${n(-dx)}×${n(-dy)} px`);
      else between.push(`  ${a.id} to ${b.id}: ${[dx > 0 ? `${n(dx)} px ${b.box.left >= a.box.right ? 'to the right' : 'to the left'}` : '', dy > 0 ? `${n(dy)} px ${b.box.top >= a.box.bottom ? 'down' : 'up'}` : ''].filter(Boolean).join(' and ')}`);
    }
  }
  if (between.length) lines.push('Between them', ...between.slice(0, 24));
  const edges: Array<[string, (b: Box) => number]> = [['left edge', (b) => b.left], ['middle x', (b) => (b.left + b.right) / 2], ['right edge', (b) => b.right], ['top edge', (b) => b.top], ['middle y', (b) => (b.top + b.bottom) / 2], ['bottom edge', (b) => b.bottom]];
  const [same, nearly]: [string[], string[]] = [[], []];
  for (const [name, of] of edges) {
    const sorted = all.map((s) => ({ id: s.id, at: of(s.box) })).sort((a, b) => a.at - b.at);
    for (let i = 0; i < sorted.length; ) {
      let j = i + 1;
      while (j < sorted.length && sorted[j]!.at - sorted[i]!.at <= 1) j++;
      if (j - i > 1) same.push(`  ${name} at ${n(sorted[i]!.at)}: ${sorted.slice(i, j).map((s) => s.id).join(', ')}`);
      const next = sorted[j];
      if (next && next.at - sorted[j - 1]!.at <= 10) nearly.push(`  ${name} of ${sorted[j - 1]!.id} and ${next.id}: ${n(next.at - sorted[j - 1]!.at, 1)} px apart`);
      i = j;
    }
  }
  if (same.length) lines.push('In line', ...same);
  if (nearly.length) lines.push('Nearly in line, which looks like a mistake', ...nearly);
  return lines;
}

/** What is under a place someone points at, the topmost first. */
export function underneath(list: Seen[], [x, y, width, height]: [number, number, number, number], film: Film): Whole[] {
  const hit = whole(list).filter(({ box, opacity, type }) => opacity > 0.02 && !['camera', 'adjust', 'sound'].includes(type) && box.left < x + width && box.right > x && box.top < y + height && box.bottom > y).reverse();
  const ground = ({ box }: Whole) => wide(box) * tall(box) >= film.width * film.height * 0.9;
  return [...hit.filter((w) => !ground(w)), ...hit.filter(ground)];
}

const BARS = '▁▂▃▄▅▆▇█';
/** A curve as one line of text. */
export function spark(values: number[], columns = 60, top = Math.max(...values, 1e-9), bottom = 0): string {
  const size = Math.max(1, values.length / columns);
  let line = '';
  for (let i = 0; i < values.length; i += size) { const v = Math.max(...values.slice(Math.floor(i), Math.max(Math.floor(i) + 1, Math.floor(i + size)))); line += BARS[Math.max(0, Math.min(7, Math.floor(((v - bottom) / (top - bottom || 1)) * 7.999)))]; }
  return line;
}

export function tellColors({ main, points, light, crushed, blown, levels }: Colors, name: (color: string) => string): string[] {
  return [
    ...main.map(({ color, share }) => `  ${color}  ${n(share * 100, 1)}%  ${name(color)}`),
    `Light: on average ${n(light.mean, 2)}, darkest ${n(light.dark, 2)}, brightest ${n(light.bright, 2)} (0 black, 1 white)${crushed > 0.02 ? `; ${n(crushed * 100)}% is pure black` : ''}${blown > 0.02 ? `; ${n(blown * 100)}% is pure white` : ''}`,
    'On the scopes',
    ...tellLevels(levels),
    ...points.map(({ at, color }) => `At ${n(at[0])}, ${n(at[1])}: ${color}  ${name(color)}`),
  ];
}

/** How much moves over time: a curve, the calm stretches and the jumps. */
/** How much the picture changes from frame to frame. `cuts` are those that are known from the tracks. */
export function tellChange({ at, change }: { at: number[]; change: number[] }, fps: number, cuts: number[] = []): string[] {
  if (!at.length) return ['There are too few frames to compare'];
  const top = Math.max(...change);
  const calm: Array<[number, number]> = [];
  for (const [i, c] of change.entries()) if (c < 0.0006) { const last = calm.at(-1); if (last && at[i]! - last[1] <= (at[1] ?? at[0]!) - at[0]! + 0.5) last[1] = at[i]!; else calm.push([at[i]!, at[i]!]); }
  const quiet = calm.filter(([a, b]) => b - a > 200);
  const jumps = change.map((c, i) => ({ c, T: at[i]!, by: c / Math.max(0.002, ((change[i - 1] ?? 0) + (change[i + 1] ?? 0)) / 2) })).filter((j) => j.c > 0.03 && j.by > 4 && !cuts.some((T) => Math.abs(T - j.T) < 1500 / fps)).sort((a, b) => b.c - a.c).slice(0, 12).sort((a, b) => a.T - b.T);
  return [
    `${n(at[0]!)} ms ${spark(change, 72, top)} ${n(at.at(-1)!)} ms`,
    `The most in one frame: ${n(top * 100, 1)}% at ${when(at[change.indexOf(top)]!, fps)}. On average ${n((change.reduce((a, b) => a + b, 0) / change.length) * 100, 2)}%`,
    quiet.length ? `Still: ${quiet.slice(0, 12).map(([a, b]) => `${n(a)} to ${n(b)}`).join(', ')} ms` : 'It never stands still for longer than 200 ms',
    ...(cuts.length ? [`Cuts on the tracks: ${cuts.map((T) => n(T)).join(' ')} ms`] : []),
    ...(jumps.length ? [`${cuts.length ? 'Other jumps' : 'Jumps'}, as at a cut: ${jumps.map((j) => `${n(j.T)} ms (${n(j.c * 100)}%)`).join(', ')}`] : []),
  ];
}

/** What a sound does. `film` says when a moment of it is heard in the film, or null when it is not, and `start` when it begins there. */
export function tellHeard(id: string, heard: Heard, film: (ms: number) => number | null = (ms) => ms, start = 0): string[] {
  const T = (s: number) => film(s * 1000) ?? 0;
  const within = (s: number) => film(s * 1000) !== null;
  const beats = heard.beats.filter(within);
  const hits = heard.onsets.filter(([s]) => within(s)).sort((a, b) => b[1] - a[1]).slice(0, 32).sort((a, b) => a[0] - b[0]);
  return [
    `${id}  ${n(heard.seconds, 2)} s${start ? `, begins at ${n(start)} ms` : ''}`,
    `  loudness ${spark(heard.all)}`,
    `  bass     ${spark(heard.low)}`,
    heard.tempo ? `  ${n(heard.tempo, 1)} beats a minute, ${heard.sure > 0.6 ? 'clear' : heard.sure > 0.35 ? 'fairly clear' : 'uncertain'} (${n(heard.sure, 2)}). Beats at ${beats.map(T).sort((a, b) => a - b).slice(0, 96).map((t) => n(t)).join(' ')}${beats.length > 96 ? ` … ${beats.length} in all` : ''}` : '  no steady beat',
    ...(heard.parts.length > 1 && heard.parts.length <= 60 ? [`  heard, with pauses between: ${heard.parts.filter(([a, b]) => within(a) || within(b)).map(([a, b]) => `${n(film(a * 1000) ?? start)}–${n(film(b * 1000) ?? T(a) + (b - a) * 1000)}`).join(' ')} ms`] : []),
    hits.length ? `  clearest hits at ${hits.sort((a, b) => T(a[0]) - T(b[0])).map(([s, strength]) => `${n(T(s))}${strength > 0.8 ? '!' : ''}`).join(' ')}` : '  no clear hits',
  ];
}
