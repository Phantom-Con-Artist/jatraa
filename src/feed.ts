import { describeAction } from './browser.ts';
import type { Patch, TimedAction } from './capture.ts';
import { formatMs } from './timeline.ts';

/** The two sides of a session. Only the app's own window speaks as the human. */
export type Who = 'human' | 'ai';

/** What a note is about. */
export interface Pin { atUs?: number; selector?: string }

interface Entry {
  id: number;
  by: Who;
  /** Wall-clock time in milliseconds. */
  at: number;
  /** For the human's entries: an agent has been told. */
  seen?: boolean;
}

export interface Note extends Entry, Pin {
  type: 'note';
  text: string;
  replyTo?: number;
  done: boolean;
  /** Set when the human reshaped script-driven motion, which only a source edit can change. */
  wish?: { props: string; startUs: number; durationUs: number };
}

export interface Change extends Entry {
  type: 'change';
  patch: Patch;
  why?: string;
  /** applied means it is in the source files, so the patch is no longer needed. */
  status: 'pending' | 'accepted' | 'rejected' | 'withdrawn' | 'applied';
  reason?: string;
  /** What it does to the motion, in words. */
  effect: string[];
}

export interface Question extends Entry {
  type: 'question';
  text: string;
  options: string[];
  answer?: string;
}

export interface Activity extends Omit<Entry, 'by'> {
  type: 'activity';
  by: Who | 'page';
  text: string;
  details?: string[];
  /** A contact sheet was made; its image is kept by the session. */
  sheet?: boolean;
}

export type Item = Note | Change | Question | Activity;

export interface SceneAction extends TimedAction { id: number; by: Who }

export function describePatch(patch: Patch): string {
  const parts = [
    patch.durationMs !== undefined && `lasts ${patch.durationMs}ms`,
    patch.delayMs !== undefined && `starts after ${patch.delayMs}ms`,
    patch.easing && `easing ${patch.easing}`,
    patch.keyframes && `keyframes ${JSON.stringify(patch.keyframes)}`,
    patch.css && `css ${patch.css.replace(/\s+/g, ' ').trim()}`,
  ].filter(Boolean).join(', ');
  return patch.selector ? `${[patch.selector, patch.name].filter(Boolean).join(' ')}: ${parts}` : parts;
}

export const describePin = ({ atUs, selector }: Pin): string =>
  [atUs !== undefined && ` at ${formatMs(atUs)}`, selector && ` on ${selector}`].filter(Boolean).join('');

/** One line per item, as an agent reads it. */
export function describeItem(item: Item): string {
  switch (item.type) {
    case 'note':
      return `#${item.id} ${item.wish ? 'request' : 'note'} from ${item.by === 'ai' ? 'you' : 'the human'}${describePin(item)}${item.replyTo ? ` (reply to #${item.replyTo})` : ''}: ${item.text}`;
    case 'change':
      return `#${item.id} ${item.status}, by ${item.by === 'ai' ? 'you' : 'the human'}: ${describePatch(item.patch)}${item.reason ? ` (${item.reason})` : ''}`;
    case 'question':
      return `#${item.id} you asked: ${item.text} → ${item.answer ?? 'not answered yet'}`;
    case 'activity':
      return item.text;
  }
}

export const describeTimedAction = ({ atUs, action }: TimedAction): string => `${describeAction(action)} at ${formatMs(atUs)}`;
