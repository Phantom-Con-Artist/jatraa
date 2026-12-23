import type { BrowserCapture } from './browser.ts';
import type { Box } from './capture.ts';
import { formatMs, type Timeline } from './timeline.ts';

/** Models usually shrink larger images, which would undo the detail. */
const MAX_WIDTH = 1568;
export const MAX_FRAMES = 24;

export interface SheetOptions {
  /** Zoom in on this element, framed to hold its whole path. */
  selector?: string;
  /** Overlay all frames into one image instead of a grid. */
  trail?: boolean;
  columns?: number;
}

/** Picks the moments that matter: starts, middles and ends, rather than even steps. */
export function keyTimes(timeline: Timeline, max = 12): number[] {
  const { fromUs, toUs, moves, events } = timeline;
  const weights = new Map<number, number>([[fromUs, 100], [toUs, 90]]);
  const add = (us: number, weight: number) => {
    if (us > fromUs && us < toUs) weights.set(Math.round(us), (weights.get(Math.round(us)) ?? 0) + weight);
  };
  for (const m of moves) {
    const end = m.interruptedUs ?? m.endUs ?? Math.min(toUs, m.startUs + m.durationUs);
    add(m.startUs, 2);
    add(end, 3);
    add((m.startUs + end) / 2, 2.5);
  }
  for (const e of events) add(e.atUs, 3);
  const chosen: number[] = [];
  const gap = (toUs - fromUs) / (max * 2.5);
  for (const [us] of [...weights].sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
    if (chosen.length < max && chosen.every((c) => Math.abs(c - us) >= gap)) chosen.push(us);
  }
  return chosen.sort((a, b) => a - b);
}

export async function contactSheet(capture: BrowserCapture, times: number[], options: SheetOptions = {}): Promise<Buffer> {
  if (!times.length || times.length > MAX_FRAMES) throw new Error(`A sheet needs 1 to ${MAX_FRAMES} frames`);
  const { viewport } = capture;
  let clip: Box = { x: 0, y: 0, ...viewport };
  if (options.selector) clip = await pathBox(capture, times, options.selector);

  const columns = options.trail ? 1 : options.columns ?? Math.min(times.length, clip.width > clip.height * 2.5 ? 2 : times.length <= 4 ? 2 : times.length <= 9 ? 3 : 4);
  const cell = Math.floor(Math.min(MAX_WIDTH / columns - 8, clip.width * (options.selector ? 4 : 1)));
  const scale = cell / clip.width;
  const images: string[] = [];
  for (const us of times) {
    await capture.seek(us);
    images.push((await capture.screenshot(clip, scale)).toString('base64'));
  }

  const height = Math.round(clip.height * scale);
  const labels = times.map(formatMs);
  const page = await capture.browser.newPage();
  try {
    const body = options.trail
      ? `<figure><div style="position:relative;height:${height}px">${images.map((d, i) => `<img style="position:absolute;opacity:${1 / (i + 1)}" src="data:image/png;base64,${d}">`).join('')}</div><figcaption>${labels.join(' · ')}</figcaption></figure>`
      : images.map((d, i) => `<figure><figcaption>${i + 1} · ${labels[i]}</figcaption><img src="data:image/png;base64,${d}"></figure>`).join('');
    await page.setViewport({ width: columns * (cell + 8), height: 100 });
    await page.setContent(`<style>body{margin:0;background:#333;display:grid;grid-template-columns:repeat(${columns},${cell}px);gap:8px;padding:4px}figure{margin:0}img{display:block;width:${cell}px;height:${height}px}figcaption{font:bold 15px/22px sans-serif;color:#fff}</style>${body}`);
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    return Buffer.from(await page.screenshot({ fullPage: true }));
  } finally {
    await page.close();
  }
}

async function pathBox(capture: BrowserCapture, times: number[], selector: string): Promise<Box> {
  const boxes: Box[] = [];
  for (const us of times) {
    await capture.seek(us);
    const found = await capture.inspect(selector).catch(() => []); // it may not exist yet
    boxes.push(...found.map((f) => f.box).filter((b) => b.width && b.height));
  }
  if (!boxes.length) throw new Error(`${selector} is not visible at any of the chosen times`);
  const pad = 16;
  const { width, height } = capture.viewport;
  const left = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad);
  const top = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad);
  const right = Math.min(width, Math.max(...boxes.map((b) => b.x + b.width)) + pad);
  const bottom = Math.min(height, Math.max(...boxes.map((b) => b.y + b.height)) + pad);
  if (right <= left || bottom <= top) throw new Error(`${selector} is outside the viewport at the chosen times`);
  return { x: left, y: top, width: right - left, height: bottom - top };
}
