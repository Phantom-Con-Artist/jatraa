import { pageAddress } from './address.ts';
import type { Action, Patch } from './capture.ts';
import type { Pin } from './feed.ts';
import type { Focus, Session } from './session.ts';
import type { Store } from './store.ts';

/**
 * What the app's window can ask for. Only the window gets these: agents go through
 * agent.ts, which has no way to accept a change or speak as the human.
 */
export function humanMethods(session: Session, store?: Store) {
  return {
    open: ({ address, width, height, fps }: { address: string; width: number; height: number; fps: number }) =>
      session.open('human', { url: pageAddress(address), width, height, fps }),
    recent: () => store?.recent() ?? [],
    reload: () => session.reload('human'),
    applied: ({ id }: { id: number }) => session.reload('human', [id]),
    setRange: ({ fromUs, toUs }: { fromUs: number; toUs: number }) => session.setRange(fromUs, toUs),
    act: ({ action, atUs }: { action: Action; atUs: number }) => session.act('human', action, atUs),
    removeAction: ({ id }: { id: number }) => session.removeAction(id),
    change: ({ patch }: { patch: Patch }) => session.change(patch),
    wish: (wish: Parameters<Session['wish']>[0]) => session.wish(wish),
    decide: ({ id, accept, reason }: { id: number; accept: boolean; reason?: string }) => session.decide(id, accept, reason),
    remove: ({ id }: { id: number }) => session.remove(id),
    note: (note: Pin & { text: string; replyTo?: number }) => { session.note('human', note); },
    setDone: ({ id, done }: { id: number; done: boolean }) => session.setDone('human', id, done),
    answer: ({ id, text }: { id: number; text: string }) => session.answer(id, text),
    carryOn: () => session.carryOn(),
    undo: () => session.undo(),
    redo: () => session.redo(),
    focus: (focus: Focus) => { session.focus = focus; },
    still: ({ atUs, view, scale }: { atUs: number; view: 'current' | 'proposed'; scale: number }) => session.still(atUs, view, scale),
    stills: ({ timesUs, view, scale }: { timesUs: number[]; view: 'current' | 'proposed'; scale: number }) => session.stills(timesUs, view, scale),
    pick: ({ x, y, atUs, view }: { x: number; y: number; atUs: number; view: 'current' | 'proposed' }) => session.pick(x, y, atUs, view),
    sheet: ({ id }: { id: number }) => session.sheets.get(id) ?? null,
  };
}

export type HumanMethods = ReturnType<typeof humanMethods>;
