import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { BrowserCapture } from './browser.ts';
import type { Action } from './capture.ts';
import { describe } from './describe.ts';
import { contactSheet, keyTimes, MAX_FRAMES } from './sheet.ts';
import { formatMs, toUs } from './timeline.ts';

const INSTRUCTIONS = `Jatraa shows you animation as text and still images, on a clock you control.
Time only moves when you ask, and is in milliseconds; fractions down to 0.001 (one microsecond) work.
Usual order: open, describe, then sheet for anything you need to see. Zoom a sheet with selector and close-together times.
"declared" values come from the animation's own definition. "sampled" ones were measured on each frame, with timing and easing fitted.
Use act to click, hover, type or scroll at a chosen time. Use patch to try a change; it never edits source files, so apply the final values there yourself.`;

export async function serve(): Promise<void> {
  const server = new McpServer({ name: 'jatraa', version: '0.1.0' }, { instructions: INSTRUCTIONS });
  let capture: BrowserCapture | undefined;
  // Tool calls share one page, so they must run one at a time.
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  };
  const current = () => {
    if (!capture) throw new Error('Open a page first');
    return capture;
  };
  const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });
  const ms = z.number().min(0).max(600_000);

  server.registerTool('open', {
    description: 'Open a page (http, https or file address) with its clock stopped at 0ms. Replaces any open page, actions and patches.',
    inputSchema: { url: z.url(), width: z.number().int().min(100).max(3840).default(1280), height: z.number().int().min(100).max(3840).default(720), fps: z.number().int().min(1).max(1000).default(60).describe('How often page scripts get a frame') },
  }, ({ url, ...options }) => inTurn(async () => {
    const next = await BrowserCapture.open(url, options);
    await capture?.close();
    capture = next;
    return text(`Opened ${url}, stopped at 0ms`);
  }));

  server.registerTool('describe', {
    description: 'Describe all motion in a time range: what moves, from and to, when, easing, overshoot, staggers and events.',
    inputSchema: { fromMs: ms.default(0), toMs: ms.default(3000), format: z.enum(['text', 'json']).default('text') },
  }, ({ fromMs, toMs, format }) => inTurn(async () => {
    const timeline = await current().record(toUs(fromMs), toUs(toMs));
    return text(format === 'json' ? JSON.stringify(timeline) : describe(timeline));
  }));

  server.registerTool('sheet', {
    description: 'Contact sheet of labelled frames. Without timesMs it picks the key moments in the range. trail overlays the frames in one image to show the path.',
    inputSchema: { timesMs: z.array(ms).min(1).max(MAX_FRAMES).optional(), fromMs: ms.default(0), toMs: ms.default(3000), selector: z.string().optional().describe('Zoom in on this element'), trail: z.boolean().default(false), columns: z.number().int().min(1).max(8).optional() },
  }, ({ timesMs, fromMs, toMs, ...options }) => inTurn(async () => {
    const page = current();
    const times = timesMs?.map(toUs).sort((a, b) => a - b) ?? keyTimes(await page.record(toUs(fromMs), toUs(toMs)));
    const image = await contactSheet(page, times, options);
    return { content: [{ type: 'image' as const, data: image.toString('base64'), mimeType: 'image/png' }, { type: 'text' as const, text: `Frames: ${times.map(formatMs).join(', ')}` }] };
  }));

  server.registerTool('inspect', {
    description: 'Exact position, size, style and running animations of matching elements at one moment.',
    inputSchema: { selector: z.string(), atMs: ms },
  }, ({ selector, atMs }) => inTurn(async () => {
    await current().seek(toUs(atMs));
    return text(JSON.stringify(await current().inspect(selector), null, 1));
  }));

  server.registerTool('act', {
    description: 'Do something at a chosen time, then describe or sheet the range after it. Snaps to the nearest frame and is repeated whenever time goes back.',
    inputSchema: { type: z.enum(['click', 'hover', 'type', 'press', 'scroll']), atMs: ms, selector: z.string().optional(), text: z.string().optional(), key: z.string().optional(), y: z.number().optional() },
  }, ({ type, atMs, selector, text: typed, key, y }) => inTurn(async () => {
    const need = <T>(value: T | undefined, name: string): T => {
      if (value === undefined) throw new Error(`${type} needs ${name}`);
      return value;
    };
    const action: Action = type === 'press' ? { type, key: need(key, 'key') }
      : type === 'scroll' ? { type, y: need(y, 'y') }
      : type === 'type' ? { type, selector: need(selector, 'selector'), text: need(typed, 'text') }
      : { type, selector: need(selector, 'selector') };
    await current().act(action, toUs(atMs));
    return text(`Done at ${formatMs(current().nowUs)}`);
  }));

  server.registerTool('patch', {
    description: 'Try new timing, easing or keyframes on CSS animations, transitions and Web Animations, or add css. Patches stack; clear removes them all. Script-driven motion can only be changed in its source.',
    inputSchema: { selector: z.string().optional(), name: z.string().optional().describe('Only this animation name, transition property or id'), durationMs: ms.optional(), delayMs: z.number().optional(), easing: z.string().optional(), keyframes: z.array(z.record(z.string(), z.union([z.string(), z.number()]))).optional(), css: z.string().optional(), clear: z.boolean().default(false), checkUntilMs: ms.default(3000).describe('Play up to here to confirm the patch matched something') },
  }, ({ clear, checkUntilMs, ...patch }) => inTurn(async () => {
    const page = current();
    if (clear) {
      await page.clearPatches();
      return text('All patches removed');
    }
    await page.patch(patch);
    if (!patch.selector) return text('Stylesheet added');
    await page.seek(Math.max(page.nowUs, toUs(checkUntilMs)));
    const hits = (await page.patchHits()).at(-1)!;
    return text(hits ? `Changed ${hits} animation(s). Describe again to see the result.` : `Nothing matched by ${formatMs(page.nowUs)}. The motion may be script-driven, start later, or need an action first.`);
  }));

  const stop = async () => { await capture?.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  server.server.onclose = stop;
  process.stdin.on('end', stop);
  await server.connect(new StdioServerTransport());
}
