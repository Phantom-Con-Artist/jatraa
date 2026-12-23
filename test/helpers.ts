import { after } from 'node:test';
import { BrowserCapture, type OpenOptions } from '../src/browser.ts';
import type { Move, Timeline } from '../src/timeline.ts';

export const pageUrl = (name: string) => new URL(`./pages/${name}.html`, import.meta.url).href;

export async function openPage(name: string, options?: OpenOptions) {
  const capture = await BrowserCapture.open(pageUrl(name), options);
  after(() => capture.close());
  return capture;
}

export function movesOf(timeline: Timeline, selector: string): Move[] {
  const ids = timeline.elements.filter((e) => e.selector === selector).map((e) => e.id);
  return timeline.moves.filter((m) => ids.includes(m.element));
}

export const near = (actual: number | null, expected: number, tolerance: number) => actual !== null && Math.abs(actual - expected) <= tolerance;
