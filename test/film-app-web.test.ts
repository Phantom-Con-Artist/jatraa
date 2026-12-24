import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { Film, Layer } from '../src/film/format.ts';
import { openApp } from './window.ts';

/** Live pages in the real window: seen there, worked on by hand and by an agent, and in the exported file. */

let app: Awaited<ReturnType<typeof openApp>>;
let window: typeof app.window;
let agent: Awaited<ReturnType<typeof app.join>>;
before(async () => { app = await openApp(); ({ window } = app); await window.setViewport({ width: 1440, height: 900 }); });
after(async () => { await agent?.leave(); await app?.close(); });

const saved = (): Film => JSON.parse(readFileSync(join(app.dir, 'films/Page/film.json'), 'utf8')) as Film;
const find = (id: string, layers = saved().layers): Layer | undefined => { for (const l of layers) { if (l.id === id) return l; const inside = find(id, l.layers ?? []); if (inside) return inside; } return undefined; };
/** The colour of the preview at a place given in film pixels from the centre. */
const colour = (x: number, y: number) => window.evaluate(async (px, py) => {
  const canvas = document.querySelector<HTMLCanvasElement>('.frame > canvas')!;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const picture = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
  const context = picture.getContext('2d')!;
  context.drawImage(canvas, 0, 0);
  return [...context.getImageData(Math.round((px / 1920 + 0.5) * canvas.width), Math.round((py / 1080 + 0.5) * canvas.height), 1, 1).data].slice(0, 3).join();
}, x, y);
const shown = async (what: string, x: number, y: number, want: string) => {
  let is = '';
  for (let tries = 0; tries < 150; tries++) { is = await colour(x, y); if (is === want) return; await new Promise((done) => setTimeout(done, 50)); }
  throw new Error(`The preview never showed ${what}; it is ${is} there, not ${want}. The time is ${await window.evaluate(() => document.querySelector('.time, .clock, time')?.textContent)}\n${app.problems.join('\n')}`);
};
const perSecond = () => window.evaluate(() => Number(getComputedStyle(document.querySelector('.tracks')!).getPropertyValue('--px')) * 1000);
const goTo = async (seconds: number) => { const { x, y } = await app.spot('.ruler', 0, 0.7); const from = await window.evaluate(() => Number(getComputedStyle(document.querySelector('.tracks')!).getPropertyValue('--from'))); await window.mouse.click(x + (seconds - from / 1000) * await perSecond(), y); };

const HTML = '<style>body{margin:0;background:#fff}#go{position:absolute;left:100px;top:100px;width:200px;height:100px;border:0;background:#f00}#go.on{background:#0f0}</style><button id="go" onclick="this.classList.add(\'on\')"></button>';

test('an agent puts a live page into the film, and the window shows it by the film’s clock', async () => {
  await app.shows('New film');
  await window.type('.begin input', 'Page');
  await app.press('Create film');
  await app.until('the studio is there', () => document.querySelector('.studio.making .timeline'));
  agent = await app.join('claude-code');
  await agent.call('film');
  await agent.call('edit', { what: 'A page', edits: [
    { film: { length: 3000, background: '#0000ff' } },
    { add: { id: 'site', type: 'web', html: HTML, width: 800, height: 600, layers: [{ id: 'click', type: 'act', do: 'click', on: '#go', at: 1500 }] } },
  ] });
  await goTo(0.5);
  await shown('the page', 300, 200, '255,255,255');
  await shown('the button before the click', -200, -150, '255,0,0');
  await goTo(2.5);
  await shown('the button after the click', -200, -150, '0,255,0');
  await goTo(0.5);
  await shown('the button before the click again', -200, -150, '255,0,0');
  await shown('what is behind the page', 800, 0, '0,0,255');
  assert.deepEqual(app.problems, []);
});

test('the film with its page is exported', async () => {
  await app.press('Export');
  await app.shows('Start export');
  await window.select('.export select[aria-label="Quality"]', 'draft');
  await app.press('Start export');
  await app.until('the file is ready', () => document.querySelector('.made'));
  const file = join(app.dir, 'films/Page/renders/Page.mp4');
  const at = (T: number) => { const bytes = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(T), '-i', file, '-frames:v', '1', '-vf', 'crop=20:20:750:380,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']); return [...bytes]; };
  const [before, afterwards] = [at(0.5), at(2.5)];
  assert.ok(before[0]! > 200 && before[1]! < 60, `before the click: ${before}`);
  assert.ok(afterwards[1]! > 200 && afterwards[0]! < 60, `after the click: ${afterwards}`);
});

/** Chooses something from the menu for new layers. */
const add = async (name: string) => {
  await app.press('Add a layer');
  const [x, y] = await window.waitForFunction((n) => { const one = [...document.querySelectorAll<HTMLElement>('.menu button, .menu [role=menuitem]')].find((b) => b.textContent!.trim().startsWith(n)); if (!one) return null; one.scrollIntoView({ block: 'nearest' }); const r = one.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, {}, name).then((h) => h!.jsonValue() as Promise<number[]>);
  await window.mouse.click(x!, y!);
};
const fill = async (label: string, text: string) => {
  const field = await window.waitForFunction((l) => [...document.querySelectorAll<HTMLElement>('.layer-pane input, .layer-pane textarea')].find((i) => (i.getAttribute('aria-label') ?? i.closest('label')?.textContent ?? '').trim().toLowerCase() === l), {}, label);
  await (field as unknown as { click(o: object): Promise<void> }).click({ clickCount: 3 });
  await window.keyboard.type(text);
  await window.keyboard.press('Enter');
};

test('a page is added by hand, shows the address it is given, and says what did not work in it', async () => {
  const site = createServer((_, response) => { response.setHeader('content-type', 'text/html'); response.end('<title>x</title><body style="margin:0;background:#ff0"><button id="b" style="position:absolute;left:0;top:0;width:200px;height:200px;background:#0ff;border:0">Buy</button>'); });
  await new Promise<void>((done) => { site.listen(0, '127.0.0.1', done); });
  try {
    await app.until('the film is back', () => document.querySelector('.studio.making .timeline'));
    await window.keyboard.press('Escape');
    await agent.call('edit', { edits: [{ remove: 'site' }] });
    await add('Web page');
    await app.until('its settings are there', () => document.querySelector('.layer-pane')?.textContent?.includes('React code'));
    await fill('address', `http://127.0.0.1:${(site.address() as AddressInfo).port}/`);
    await shown('the site', 0, 0, '255,255,0');
    await add('Click');
    await app.until('the click is chosen', () => document.querySelector('.layer-pane')?.textContent?.includes('Action'));
    await fill('where', 'text=Sell');
    await goTo(2.5);
    await app.until('what went wrong', () => document.querySelector('.layer-pane .problem')?.textContent?.includes('There are: “Buy”'));
    // It is easier to click on the thing itself.
    await (await window.waitForSelector('.layer-pane [data-name="on"] button'))!.click();
    const part = await window.waitForFunction(() => { const one = [...document.querySelectorAll('.page-parts rect')].find((r) => r.textContent!.includes('Buy')); if (!one) return null; const r = one.getBoundingClientRect(); return r.width ? [r.x + r.width / 2, r.y + r.height / 2] : null; }).then((h) => h!.jsonValue() as Promise<number[]>);
    await window.mouse.click(part[0]!, part[1]!);
    await app.until('nothing is wrong any more', () => !document.querySelector('.layer-pane .problem') && !document.querySelector('.page-parts'));
    await add('Part of the page');
    const button = await window.waitForFunction(() => { const one = [...document.querySelectorAll('.page-parts rect')].find((r) => r.textContent!.includes('Buy')); if (!one) return null; const r = one.getBoundingClientRect(); return r.width ? [r.x + r.width / 2, r.y + r.height / 2] : null; }).then((h) => h!.jsonValue() as Promise<number[]>);
    await window.mouse.click(button[0]!, button[1]!);
    await app.until('the part has a name', () => [...document.querySelectorAll<HTMLInputElement>('.layer-pane [data-name="select"] input')].some((i) => i.value === '#b'));
    assert.deepEqual(app.problems, []);
  } finally { site.close(); }
});
