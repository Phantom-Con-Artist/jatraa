import type { Move } from '../../timeline.ts';
import type { Note } from '../../feed.ts';
import { perform, remote, toast, ui } from './client.ts';
import { propsOf, wishText } from './model.ts';

export interface Timing { startUs?: number; durationUs?: number; easing?: string }

export const openWish = (selector: string, move: Move): NonNullable<Note['wish']> | undefined =>
  remote.get().state?.items.find((i): i is Note => i.type === 'note' && !i.done && i.selector === selector && i.wish?.props === propsOf(move))?.wish;

/** An animation cannot start before whatever triggers it. */
export const earliest = (move: Move): number => (move.precision === 'declared' ? move.startUs - (move.delayUs ?? 0) : 0);

/**
 * Gives a move new timing. Declared motion changes at once. Motion that a script runs cannot be
 * reached from outside, so the wish goes to the agents, who can edit the source.
 */
export async function setTiming(selector: string, key: string, move: Move, timing: Timing): Promise<void> {
  const startUs = Math.max(earliest(move), timing.startUs ?? move.startUs);
  const durationUs = timing.durationUs ?? move.durationUs;
  if (move.precision === 'declared') {
    if (timing.easing && !CSS.supports('animation-timing-function', timing.easing)) { toast(`“${timing.easing}” is not an easing CSS knows`); return; }
    const patch = {
      ...(startUs !== move.startUs && { delayMs: (startUs - earliest(move)) / 1000 }),
      ...(durationUs !== move.durationUs && { durationMs: durationUs / 1000 }),
      ...(timing.easing && timing.easing !== move.easing.name && { easing: timing.easing }),
    };
    if (!Object.keys(patch).length) return;
    // What is on screen may be older than what this leads to, so the bar stays where it was dropped.
    const film = Object.values(remote.get().shown).find((k) => k && remote.get().films[k]?.timeline?.moves.includes(move));
    if (film) ui.set({ held: { key, startUs, durationUs, film } });
    if (!await perform('change', { patch: { selector, ...(move.name && { name: move.name }), ...patch } })) ui.set({ held: null });
    return;
  }
  const before = openWish(selector, move);
  const easing = timing.easing ?? before?.easing;
  const wish = {
    props: propsOf(move),
    startUs: timing.startUs ?? before?.startUs ?? move.startUs,
    durationUs: timing.durationUs ?? before?.durationUs ?? move.durationUs,
    ...(easing && { easing }),
  };
  if (wish.startUs === move.startUs && wish.durationUs === move.durationUs && !easing) return;
  await perform('wish', { selector, atUs: move.startUs, text: wishText(move, wish), ...wish });
}
