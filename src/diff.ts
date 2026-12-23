import { describeMove } from './describe.ts';
import { formatMs, targetOf, type Move, type Timeline } from './timeline.ts';

function byKey(timeline: Timeline): Map<string, Move> {
  const count = new Map<string, number>();
  return new Map(timeline.moves.map((m) => {
    const base = `${targetOf(timeline, m)} ${m.source} ${m.name ?? m.changes.map((c) => c.prop).sort().join()}`;
    const n = count.get(base) ?? 0;
    count.set(base, n + 1);
    return [`${base} ${n}`, m];
  }));
}

/** Says in plain words how the motion differs between two versions of a page. */
export function diffTimelines(before: Timeline, after: Timeline): string[] {
  const old = byKey(before);
  const now = byKey(after);
  const lines: string[] = [];
  const label = (t: Timeline, m: Move) => `${targetOf(t, m)} ${m.changes.map((c) => c.prop).join(', ')}`;

  for (const [key, b] of now) {
    const a = old.get(key);
    if (!a) { lines.push(`new: ${targetOf(after, b)}  ${describeMove(b)}`); continue; }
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
    if (parts.length) lines.push(`${label(after, b)}: ${parts.join(', ')}`);
  }
  for (const [key, a] of old) if (!now.has(key)) lines.push(`gone: ${label(before, a)}`);
  return lines;
}
