import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import puppeteer, { type Page } from 'puppeteer-core';

/** The real app, driven like a person would: through its window. */

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'jatraa-app-'));
const env = { ...process.env, JATRAA_DATA: join(dir, 'data'), JATRAA_SOCKET: join(dir, 'app.sock') } as Record<string, string>;
const problems: string[] = [];
const headless = process.platform === 'linux' ? ['--ozone-platform=headless'] : [];
const start = (...args: string[]) => spawn(createRequire(import.meta.url)('electron') as unknown as string, [...headless, root, ...args], { env, stdio: ['ignore', 'ignore', 'pipe'] });
let app: ChildProcess;
let window: Page;

const freePort = () => new Promise<number>((resolve) => { const server = createServer().listen(0, '127.0.0.1', () => { const { port } = server.address() as { port: number }; server.close(() => resolve(port)); }); });

/** Waits until something is true in the window. */
const until = async <A extends unknown[]>(what: string, check: (...args: A) => unknown, ...args: A) => {
  await window.waitForFunction(check as any, { timeout: 20_000, polling: 50 }, ...args).catch(() => { throw new Error(`Never happened: ${what}. The window says:\n${lastText}`); });
};
let lastText = '';
const shows = async (text: string) => until(`the window shows "${text}"`, (t) => document.body.innerText.includes(t), text).catch(async (error) => { lastText = await window.evaluate(() => document.body.innerText); throw new Error(`${error.message.split('\n')[0]}\n${lastText}`); });
const filmed = () => until('the page is filmed', () => document.querySelector('.timeline[data-filmed]'));
const press = async (name: string) => {
  const button = await window.waitForSelector(`::-p-aria([name="${name}"][role="button"])`, { timeout: 5000 });
  await button!.click();
};
const choose = (label: string) => window.evaluate((l) => [...document.querySelectorAll<HTMLElement>('.label')].find((b) => b.title === l)!.click(), label);
const drag = async (selector: string, dx: number) => {
  const { x, y, width, height } = (await (await window.waitForSelector(selector))!.boundingBox())!;
  await window.mouse.move(x + width / 2, y + height / 2);
  await window.mouse.down();
  await window.mouse.move(x + width / 2 + dx, y + height / 2, { steps: 5 });
  await window.mouse.up();
};

before(async () => {
  const port = await freePort();
  app = start(`--remote-debugging-port=${port}`, join(root, 'test/pages/three.html'));
  let output = '';
  app.stderr!.on('data', (data) => { output += data; });
  for (let tries = 0; !window; tries++) {
    const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null);
    const page = (await browser?.pages())?.find((p) => p.url().endsWith('/build/index.html'));
    if (page) window = page;
    else if (tries > 100 || app.exitCode !== null) throw new Error(`The window did not open\n${output}`);
    else { await browser?.disconnect(); await new Promise((done) => setTimeout(done, 100)); }
  }
  window.on('pageerror', (error) => problems.push(String(error)));
  window.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  await window.setViewport({ width: 1300, height: 850 });
  await filmed();
});

after(async () => {
  await window?.browser().disconnect();
  const closed = new Promise((done) => app.once('exit', done));
  if (app.exitCode === null && app.kill()) await closed;
  rmSync(dir, { recursive: true, force: true });
});

test('a page given on the command line is filmed and plays once by itself', async () => {
  assert.deepEqual(await window.evaluate(() => [...document.querySelectorAll('.label .name')].map((n) => n.textContent)), ['#css', '#waapi', '#raf']);
  await until('it plays to the end', () => document.querySelector<HTMLInputElement>('.timecode input')!.value === '3000');
  const pixel = await window.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('.viewport canvas')!; return [...c.getContext('2d')!.getImageData(Math.round((680 / 1280) * c.width), Math.round((60 / 720) * c.height), 1, 1).data].slice(0, 3); });
  assert.ok(pixel[0]! > 200 && pixel[1]! < 100, `the red box should have arrived, but there is ${pixel}`);
});

test('dragging a bar changes declared motion, and undo brings it back', async () => {
  await choose('#css');
  await drag('.bar.selected .body', 60);
  await shows('not in the source yet');
  await until('the start has changed', () => Number(document.querySelector<HTMLInputElement>('.timing input')!.value) > 200);
  await filmed();
  await window.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await window.keyboard.down('Control');
  await window.keyboard.press('z');
  await window.keyboard.up('Control');
  await until('the start is back', () => document.querySelector<HTMLInputElement>('.timing input')!.value === '200' && !document.body.innerText.includes('not in the source yet'));
  await filmed();
});

test('an agent hears what the person asks for, and its proposal waits for them', async (t) => {
  // Motion that a script runs cannot be changed from outside, so dragging it becomes a request.
  await choose('#raf');
  await drag('.bar.selected .body', 40);
  await shows('Request:');

  const client = new Client({ name: 'claude-code', version: '1' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(root, 'src/cli.ts'), 'mcp', 'pages'], env }));
  const call = async (name: string, args = {}) => ((await client.callTool({ name, arguments: args })).content as Array<{ text?: string }>).map((c) => c.text ?? '[image]').join('\n');
  await shows('Claude Code');
  assert.match(await call('status'), /OPEN NOTES\n {2}#\d+ request from the human .*on #raf: x should start at [\d.]+ms instead of 0ms/);

  assert.match(await call('patch', { selector: '#css', durationMs: 400, why: 'It drags' }), /Proposed as #\d+/);
  await shows('It drags');
  const waiting = call('wait', { seconds: 20 });
  await shows('is waiting for you');
  await press('Accept');
  assert.match(await waiting, /The human accepted #\d+, #css: lasts 400ms/);
  await shows('Accepted, not in the source yet');
  await filmed();
  await choose('#css');
  await until('the bar is shorter', () => document.querySelectorAll<HTMLInputElement>('.timing input')[1]!.value === '400');
});

test('the contact sheet shows exact moments when zoomed in', async () => {
  await press('Contact sheet');
  await until('twelve frames', () => document.querySelectorAll('.cell img').length === 12);
  const { x, y, width } = (await (await window.$('.head-area'))!.boundingBox())!;
  await window.mouse.move(x + width * 0.2, y + 40);
  await window.keyboard.down('Control');
  for (let i = 0; i < 10; i++) await window.mouse.wheel({ deltaY: -100 });
  await window.keyboard.up('Control');
  await until('times between frames', () => /\.\d{3}$/.test(document.querySelector('.cell > span')!.textContent!) && document.querySelectorAll('.cell img').length === 12);
});

test('starting the app again shows the page in the window that is open', async () => {
  const again = start(join(root, 'test/pages/click.html'));
  assert.equal(await new Promise((done) => again.once('exit', done)), 0);
  await until('the other page', () => document.querySelector<HTMLInputElement>('#address')!.value.endsWith('/click.html'));
  await filmed();
});

test('nothing went wrong in the window along the way', () => assert.deepEqual(problems, []));
