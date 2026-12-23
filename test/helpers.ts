import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { callTool } from '../src/agent.ts';
import { BrowserCapture, type OpenOptions } from '../src/browser.ts';
import type { Item } from '../src/feed.ts';
import { Session } from '../src/session.ts';
import type { Store } from '../src/store.ts';
import type { Take } from '../src/studio.ts';
import type { Move, Timeline } from '../src/timeline.ts';

export const pageUrl = (name: string) => new URL(`./pages/${name}.html`, import.meta.url).href;
export const sampleUrl = new URL('../samples/ticket.html', import.meta.url).href;

export async function openPage(url: string, options?: OpenOptions) {
  const capture = await BrowserCapture.open(url, options);
  after(() => capture.close());
  return capture;
}

/** A folder that is gone after the tests. */
export function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'jatraa-test-'));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true })); // after every session has closed
  return dir;
}

/** A session with a person at the window and one agent. */
export async function together(url: string, store?: Store) {
  const session = new Session({ shared: true, store, cameras: 2 });
  after(() => session.close());
  await session.open('human', { url, width: 640, height: 480, fps: 60 });
  const agent = session.join('Tester');
  session.news(agent);
  const call = async (name: string, input: Record<string, unknown> = {}) => {
    const { content, isError } = await callTool(session, agent, name, input, new AbortController().signal);
    return { text: content.map((c) => (c.type === 'text' ? c.text : '[image]')).join('\n'), isError };
  };
  return { session, agent, call };
}

export const find = <T extends Item['type']>(session: Session, type: T) => session.state.items.filter((i): i is Extract<Item, { type: T }> => i.type === type);

export const filmed = (session: Session, key: string) => new Promise<Take>((resolve) => {
  const check = () => { const take = session.studio!.takes.get(key); if (take?.done) { session.studio!.off('end', check); resolve(take); } };
  session.studio!.on('end', check);
  check();
});

export function movesOf(timeline: Timeline, selector: string): Move[] {
  const ids = timeline.elements.filter((e) => e.selector === selector).map((e) => e.id);
  return timeline.moves.filter((m) => ids.includes(m.element));
}

export const near = (actual: number | null, expected: number, tolerance: number) => actual !== null && Math.abs(actual - expected) <= tolerance;
