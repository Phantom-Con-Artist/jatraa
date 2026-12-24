import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import puppeteer, { type Page } from 'puppeteer-core';

/** The real app without a screen, driven like a person would: through its window. */

export const root = fileURLToPath(new URL('..', import.meta.url));

export async function openApp(...args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'jatraa-app-'));
  const env = { ...process.env, JATRAA_DATA: join(dir, 'data'), JATRAA_SOCKET: join(dir, 'app.sock'), JATRAA_FILMS: join(dir, 'films') } as Record<string, string>;
  const headless = process.platform === 'linux' ? ['--ozone-platform=headless'] : [];
  const start = (...more: string[]): ChildProcess => spawn(createRequire(import.meta.url)('electron') as unknown as string, [...headless, root, ...more], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  const port = await new Promise<number>((resolve) => { const server = createServer().listen(0, '127.0.0.1', () => { const { port: free } = server.address() as { port: number }; server.close(() => resolve(free)); }); });
  const app = start(`--remote-debugging-port=${port}`, ...args);
  let output = '';
  app.stderr!.on('data', (data) => { output += data; });
  let window!: Page;
  for (let tries = 0; !window; tries++) {
    const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null);
    const page = (await browser?.pages())?.find((p) => p.url().endsWith('/build/index.html'));
    if (page) window = page;
    else if (tries > 100 || app.exitCode !== null) throw new Error(`The window did not open\n${output}`);
    else { await browser?.disconnect(); await new Promise((done) => setTimeout(done, 100)); }
  }
  /** What went wrong in the window. */
  const problems: string[] = [];
  window.on('pageerror', (error) => problems.push(String((error as Error).stack ?? error)));
  window.on('console', (message) => { if (message.type() === 'error') problems.push(`${message.text()} ${message.location().url ?? ''}`.trim()); });

  /** Waits until something is true in the window. */
  const until = async <A extends unknown[]>(what: string, check: (...args: A) => unknown, ...given: A) => {
    await window.waitForFunction(check as never, { timeout: 20_000, polling: 50 }, ...given).catch(async () => { throw new Error(`Never happened: ${what}. The window says:\n${await window.evaluate(() => document.body.innerText)}\n${problems.join('\n')}`); });
  };
  const shows = (text: string) => until(`the window shows “${text}”`, (t) => document.body.innerText.includes(t), text);
  const press = async (name: string) => (await window.waitForSelector(`::-p-aria([name="${name}"][role="button"])`, { timeout: 5000 }))!.click();
  /** The middle of something, or another point of it given in shares of its size. */
  const spot = async (selector: string, across = 0.5, down = 0.5) => {
    const { x, y, width, height } = (await (await window.waitForSelector(selector, { timeout: 5000 }))!.boundingBox())!;
    return { x: x + width * across, y: y + height * down };
  };
  const dragFrom = async ({ x, y }: { x: number; y: number }, dx: number, dy = 0) => {
    await window.mouse.move(x, y);
    await window.mouse.down();
    await window.mouse.move(x + dx, y + dy, { steps: 6 });
    await window.mouse.up();
  };
  const drag = async (selector: string, dx: number, dy = 0) => dragFrom(await spot(selector), dx, dy);
  const chord = async (...keys: string[]) => {
    for (const key of keys.slice(0, -1)) await window.keyboard.down(key as never);
    await window.keyboard.press(keys.at(-1) as never);
    for (const key of keys.slice(0, -1).reverse()) await window.keyboard.up(key as never);
  };

  /** An agent joins over the same command it would use outside. */
  const join_ = async (name: string, room?: 'pages') => {
    const client = new Client({ name, version: '1' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(root, 'src/cli.ts'), 'mcp', ...(room ? [room] : [])], env }));
    const call = async (tool: string, input: object = {}) => ((await client.callTool({ name: tool, arguments: input as Record<string, unknown> })).content as Array<{ text?: string }>).map((c) => c.text ?? '[image]').join('\n');
    return { call, leave: () => client.close() };
  };

  const close = async () => {
    await window.browser().disconnect();
    const closed = new Promise((done) => app.once('exit', done));
    if (app.exitCode === null && app.kill()) await closed;
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, env, app, window, start, problems, until, shows, press, spot, drag, dragFrom, chord, join: join_, close };
}
