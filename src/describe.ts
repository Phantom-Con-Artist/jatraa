import { formatMs, targetOf, type Move, type Timeline } from './timeline.ts';

/** Writes a timeline as compact text for a language model. */
export function describe(timeline: Timeline): string {
  const names = new Map(timeline.elements.map((e) => [e.id, e.text ? `${e.selector} "${e.text}"` : e.selector]));
  const lines = [
    `${timeline.source}`,
    `${formatMs(timeline.fromUs)} to ${formatMs(timeline.toUs)}, ${timeline.viewport.width}x${timeline.viewport.height}, ${timeline.fps} fps`,
    '',
    timeline.moves.length ? `MOTION (${timeline.moves.length})` : 'MOTION: none',
  ];
  for (const m of timeline.moves) lines.push(`  ${names.get(m.element)}${m.pseudo ?? ''}  ${describeMove(m)}`);
  if (timeline.staggers.length) {
    lines.push('', 'STAGGERS');
    for (const s of timeline.staggers) {
      lines.push(`  ${s.moves.length} elements, ${formatMs(s.gapUs)} apart: ${s.moves.map((i) => targetOf(timeline, timeline.moves[i]!)).join(', ')}`);
    }
  }
  if (timeline.events.length) {
    lines.push('', 'EVENTS');
    for (const e of timeline.events) lines.push(`  ${formatMs(e.atUs)}  ${e.type}  ${[e.element === undefined ? '' : names.get(e.element), e.detail].filter(Boolean).join('  ')}`);
  }
  if (timeline.blindSpots.length) lines.push('', 'NOT DESCRIBED', ...timeline.blindSpots.map((b) => `  ${b}`));
  return lines.join('\n');
}

export function describeMove(m: Move): string {
  const time = m.easing.name === 'jump' ? `at ${formatMs(m.startUs)}` : `${formatMs(m.startUs)} to ${m.endUs === null ? 'beyond the end' : formatMs(m.endUs)}`;
  const { spring, error, points, name } = m.easing;
  const notes = [
    name + (spring ? ` stiffness ${spring.stiffness} damping ${spring.damping}` : ''),
    m.iterations !== 1 && `${formatMs(m.durationUs)} x ${m.iterations}`,
    m.direction,
    m.overshoot !== undefined && `overshoots ${Number((m.overshoot * 100).toFixed(1))}%`,
    points && `progress ${points.join(' ')}`,
    m.interruptedUs !== undefined && `INTERRUPTED at ${formatMs(m.interruptedUs)}`,
    error !== undefined && error > 0.01 && `fit error ${error}`,
    m.keyframes && `keyframes at ${m.keyframes.map((k) => `${Number((k.offset * 100).toFixed(1))}%`).join(' ')}`,
  ].filter(Boolean);
  const changes = m.changes.map((c) => `${c.prop} ${c.from} → ${c.to}`).join(', ');
  return `${time}  ${changes}  [${notes.join(', ')}]  (${m.precision}, ${m.source}${m.name && m.source !== 'css-transition' ? ` ${m.name}` : ''})`;
}
