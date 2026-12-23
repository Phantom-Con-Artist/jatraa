import { describeMove } from './describe.ts';
import { formatMs, targetOf, type Move, type Timeline } from './timeline.ts';

/** Names each move so that it can be found again in another version of the page. */
export function keyMoves(timeline: Timeline): Map<string, Move> {
  const count = new Map<string, number>();
  return new Map(timeline.moves.map((m) => {
    const base = `${targetOf(timeline, m)} ${m.source} ${m.name ?? m.changes.map((c) => c.prop).sort().join()}`;
    const n = count.get(base) ?? 0;
    count.set(base, n + 1);
    return [`${base} ${n}`, m];
  }));
}

/** Says in plain words how one move differs between two versions of a page. */
export function diffMoves(a: Move, b: Move): string[] {
  // Fitted times carry a little noise, declared ones none.
  const slack = b.precision === 'declared' ? 100 : 2000;
  const parts: string[] = [];
  const time = (word: string, x: number | null, y: number | null) => {
    if (x === y || (x !== null && y !== null && Math.abs(x - y) <= slack)) return;
    parts.push(`${word} ${x === null ? 'never' : formatMs(x)} → ${y === null ? 'never' : formatMs(y)}`);
  };
  time('starts', a.startUs, b.startUs);
  time('lasts', a.durationUs, b.durationUs);
  time('ends', a.endUs, b.endUs);
  if (a.easing.name !== b.easing.name) parts.push(`easing ${a.easing.name} → ${b.easing.name}`);
  else if (a.easing.spring && b.easing.spring) {
    for (const k of ['stiffness', 'damping'] as const) {
      const [x, y] = [a.easing.spring[k], b.easing.spring[k]];
      if (Math.abs(x - y) > x * 0.02) parts.push(`${k} ${x} → ${y}`);
    }
  }
  if (a.iterations !== b.iterations) parts.push(`repeats ${a.iterations} → ${b.iterations}`);
  if (Math.abs((a.overshoot ?? 0) - (b.overshoot ?? 0)) > 0.01) parts.push(`overshoot ${Math.round((a.overshoot ?? 0) * 100)}% → ${Math.round((b.overshoot ?? 0) * 100)}%`);
  for (const change of b.changes) {
    const was = a.changes.find((c) => c.prop === change.prop);
    const same = (x: number | string, y: number | string) => x === y || (typeof x === 'number' && typeof y === 'number' && Math.abs(x - y) < 0.05);
    if (was && !(same(was.from, change.from) && same(was.to, change.to))) parts.push(`${change.prop} was ${was.from} → ${was.to}, now ${change.from} → ${change.to}`);
  }
  if ((a.interruptedUs === undefined) !== (b.interruptedUs === undefined)) parts.push(b.interruptedUs === undefined ? 'no longer interrupted' : `interrupted at ${formatMs(b.interruptedUs)}`);
  return parts;
}

/** Says in plain words how the motion differs between two versions of a page. */
export function diffTimelines(before: Timeline, after: Timeline): string[] {
  const old = keyMoves(before);
  const now = keyMoves(after);
  const lines: string[] = [];
  const label = (t: Timeline, m: Move) => `${targetOf(t, m)} ${m.changes.map((c) => c.prop).join(', ')}`;
  const changed = new Map<string, Array<{ a: Move; b: Move; line: string }>>();

  for (const [key, b] of now) {
    const a = old.get(key);
    if (!a) { lines.push(`new: ${targetOf(after, b)}  ${describeMove(b)}`); continue; }
    const parts = diffMoves(a, b);
    if (!parts.length) continue;
    // Siblings that change alike are told in one line, whenever each of them starts.
    const alike = parts.filter((p) => !/^(starts|ends) /.test(p)).join(', ');
    const family = `${label(after, b).replace(/:nth-of-type\(\d+\)/g, '')}\n${alike}`;
    changed.set(family, [...(changed.get(family) ?? []), { a, b, line: `${label(after, b)}: ${parts.join(', ')}` }]);
  }
  for (const [family, group] of changed) {
    const [name, alike] = family.split('\n');
    const shifts = group.map(({ a, b }) => b.startUs - a.startUs);
    const spread = (side: 'a' | 'b') => [group[0]!, group.at(-1)!].map((g) => formatMs(g[side].startUs)).join('…');
    const starts = shifts.every((s) => Math.abs(s) <= 2000) ? '' : shifts.every((s) => Math.abs(s - shifts[0]!) <= 2000) ? `start ${formatMs(Math.abs(shifts[0]!))} ${shifts[0]! < 0 ? 'earlier' : 'later'}` : `start ${spread('a')} → ${spread('b')}`;
    const words = [starts, alike].filter(Boolean).join(', ');
    if (group.length < 3 || !words) lines.push(...group.map((g) => g.line));
    else lines.push(`${group.length} × ${name}: ${words}`);
  }
  for (const [key, a] of old) if (!now.has(key)) lines.push(`gone: ${label(before, a)}`);
  return lines;
}
