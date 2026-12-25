import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { Film, Key, Layer } from '../src/film/format.ts';
import { openApp } from './window.ts';

/** Making a film in the real app, by hand and with an agent at the same time. */

let app: Awaited<ReturnType<typeof openApp>>;
let window: typeof app.window;
let agent: Awaited<ReturnType<typeof app.join>>;

before(async () => {
  app = await openApp();
  ({ window } = app);
  await window.setViewport({ width: 1440, height: 900 });
});
after(async () => { await agent?.leave(); await app?.close(); });

const saved = (): Film => JSON.parse(readFileSync(join(app.dir, 'films/Coffee/film.json'), 'utf8')) as Film;
const layer = (id: string): Layer => { const all = (layers: Layer[]): Layer[] => layers.flatMap((l) => [l, ...all(l.layers ?? [])]); return all(saved().layers).find((l) => l.id === id)!; };
/** Waits until the film on the disk says something. */
async function written(what: string, check: () => boolean) {
  for (let tries = 0; tries < 100; tries++) {
    try { if (check()) return; } catch { /* being written */ }
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error(`Never written: ${what}\n${JSON.stringify(saved(), null, 1)}\n${app.problems.join('\n')}`);
}
const near = (a: unknown, b: number, by: number) => typeof a === 'number' && Math.abs(a - b) <= by;
/** The colour of the preview at a place given in film pixels from the centre. */
const colour = (x: number, y: number) => window.evaluate(async (px, py) => {
  const canvas = document.querySelector<HTMLCanvasElement>('.frame > canvas')!;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const picture = document.createElement('canvas');
  Object.assign(picture, { width: canvas.width, height: canvas.height });
  const context = picture.getContext('2d')!;
  context.drawImage(canvas, 0, 0);
  return [...context.getImageData(Math.round((px / 1920 + 0.5) * canvas.width), Math.round((py / 1080 + 0.5) * canvas.height), 1, 1).data].slice(0, 3);
}, x, y);
const shown = async (what: string, x: number, y: number, good: (rgb: number[]) => boolean) => {
  let rgb: number[] = [];
  for (let tries = 0; tries < 60; tries++) { rgb = await colour(x, y); if (good(rgb)) return; await new Promise((done) => setTimeout(done, 50)); }
  throw new Error(`The preview never showed ${what}; it is ${rgb} there`);
};
const orange = ([r, g, b]: number[]) => r! > 220 && g! > 90 && g! < 150 && b! < 100;
/** The film's own pixels on the screen. */
const onFrame = async (x: number, y: number) => app.spot('.frame', x / 1920 + 0.5, y / 1080 + 0.5);
const track = (name: string) => `.track:has(> .tree > .name[title="${name}"])`;
const perSecond = () => window.evaluate(() => Number(getComputedStyle(document.querySelector('.tracks')!).getPropertyValue('--px')) * 1000);
const goTo = async (seconds: number) => { const { x, y } = await app.spot('.ruler', 0, 0.7); const from = await window.evaluate(() => Number(getComputedStyle(document.querySelector('.tracks')!).getPropertyValue('--from'))); await window.mouse.click(x + (seconds - from / 1000) * await perSecond(), y); };

const menusClosed = () => window.evaluate(() => [...document.querySelectorAll('.menu')].every((m) => !m.checkVisibility()));

test('a film is made on the start screen', async () => {
  await app.shows('New film');
  await window.type('.begin input', 'Coffee');
  await app.press('Create film');
  await app.until('the studio is there', () => document.querySelector('.studio.making .timeline'));
  await app.shows('No layers yet');
  assert.ok(await menusClosed());
  assert.ok(existsSync(join(app.dir, 'films/Coffee/film.json')));
});

test('what an agent makes appears in the timeline, the preview and the conversation', async () => {
  agent = await app.join('claude-code');
  assert.match(await agent.call('film'), /“Coffee”.*1920×1080[^]*The person has it open/);
  await app.shows('Claude Code');
  await agent.call('edit', { what: 'Card and title', edits: [
    { mark: 'drop', at: 3000, kind: 'beat' },
    { add: { id: 'card', type: 'group', at: 1000, y: 200, layers: [{ id: 'panel', type: 'shape', width: 800, height: 300, fill: '#ff7a45' }, { id: 'line', type: 'text', text: 'Ready', size: 90, fill: '#14121f' }] } },
    { add: { id: 'title', type: 'text', text: 'Good morning', size: 160, y: -200 } }, { move: 'rise', on: 'title' },
  ] });
  await app.shows('Card and title');
  await app.until('both rows', () => [...document.querySelectorAll('.track .name')].map((n) => n.textContent).join() === 'title,card');
  await goTo(4);
  await shown('the card', -300, 200, orange);
  await app.until('the frames above the layers', () => { const canvas = document.querySelector<HTMLCanvasElement>('canvas.strip')!; const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height); let hits = 0; for (let i = 0; i < data.length; i += 4) if (data[i]! > 220 && data[i + 1]! > 90 && data[i + 1]! < 150 && data[i + 2]! < 100) hits++; return hits > 60; });
});

test('a bar can be dragged, and undo brings it back', async () => {
  const second = await perSecond();
  await app.dragFrom(await app.spot(`${track('card')} .bar`, 0.5), second * 0.5);
  await written('the card starts later', () => near(layer('card').at, 1500, 20));
  await app.chord('Control', 'z');
  await written('the card starts where it did', () => layer('card').at === 1000);
  await app.dragFrom(await app.spot(`${track('card')} .edge[data-side="to"]`, 0.5), -second * 2);
  await written('the card ends earlier', () => near(layer('card').length, layer('card').at! * 0 + saved().length - 1000 - 2000, 40));
  await app.chord('Control', 'z');
  await written('the card lasts to the end', () => layer('card').length === undefined);
});

test('a layer can be dragged in the preview, and the agent hears of it', async () => {
  await goTo(4);
  const from = await onFrame(-300, 260);
  await window.mouse.click(from.x, from.y);
  await app.until('the card is selected', () => document.querySelector('.track[data-selected] .name')?.textContent === 'card');
  const scale = await window.evaluate(() => document.querySelector('.frame')!.clientWidth / 1920);
  await window.keyboard.down('Alt'); // without meeting others
  await app.dragFrom(from, 150 * scale, 60 * scale);
  await window.keyboard.up('Alt');
  await written('the card has moved', () => near(layer('card').x, 150, 3) && near(layer('card').y, 260, 3));
  await shown('the ground where the card was', -390, 120, (rgb) => !orange(rgb));
  assert.match(await agent.call('film'), /The person, step \d+: card: y 260; x 150/);
});

test('values change by typing, and keys are set where the playhead is', async () => {
  const set = async (name: string, value: string) => { const field = (await window.waitForSelector(`.inspector input[aria-label="${name}"]`))!; await field.click({ count: 3 }); await field.type(value); await window.keyboard.press('Enter'); };
  await set('rotation', '12');
  await written('the card is turned', () => layer('card').rotation === 12);
  const key = async (name: string) => window.evaluate((n) => [...document.querySelectorAll('.inspector .property')].find((p) => p.querySelector('label')?.textContent === n)!.querySelector<HTMLElement>('.key-button')!.click(), name);
  await key('rotation');
  await written('a key', () => (layer('card').rotation as { keys: Key[] }).keys.length === 1);
  await goTo(5);
  await set('rotation', '0');
  await written('a second key', () => { const { keys } = layer('card').rotation as { keys: Key[] }; return keys.length === 2 && near(keys[0]!.t, 3000, 20) && near(keys[1]!.t, 4000, 20) && keys[1]!.v === 0; });
  const second = await perSecond();
  await app.drag(`${track('card')} .key:last-child`, second * 0.5);
  await written('the key comes later', () => near((layer('card').rotation as { keys: Key[] }).keys[1]!.t, 4500, 25));
  await window.keyboard.press('Delete');
  await written('the key is gone', () => (layer('card').rotation as { keys: Key[] }).keys.length === 1);
});

test('ready-made movements and looks are one click away', async () => {
  await app.until('the tab', () => { const tab = [...document.querySelectorAll<HTMLElement>('.tabs [role=tab]')].find((t) => t.textContent === 'Moves')!; tab.click(); return document.querySelector('.move'); });
  await window.evaluate(() => [...document.querySelectorAll<HTMLElement>('.move')].find((m) => m.textContent!.startsWith('pop'))!.click());
  await written('the card pops up', () => (layer('card').scale as { keys?: Key[] }).keys!.length >= 2);
  // What a move needs comes from the selection: the camera goes to the card, then follows it.
  const press = (name: string) => window.evaluate((n) => [...document.querySelectorAll<HTMLElement>('.move')].find((m) => m.querySelector('span')!.textContent === n)!.click(), name);
  const camera = () => saved().layers.find((l) => l.type === 'camera');
  await press('aim');
  await written('the camera goes to the card', () => ((camera()?.zoom as { keys?: Key[] } | undefined)?.keys?.length ?? 0) >= 2);
  await app.chord('Control', 'z');
  await press('follow');
  await written('the camera follows the card', () => /follow\(card\.cx/.test((camera()?.x as { expr?: string } | undefined)?.expr ?? ''));
  await app.chord('Control', 'z');
  // Pixels and halftones: on what is selected, or as a layer of their own.
  await app.until('the ready-made ones', () => document.querySelector('[data-pixel="molten"]'));
  await window.evaluate(() => document.querySelector<HTMLElement>('[data-pixel="molten"]')!.click());
  await written('the card glows', () => (layer('card').effects ?? []).some((e) => e.type === 'cycle' && e.by === 'place'));
  await window.evaluate(() => { const choice = document.querySelector<HTMLSelectElement>('select[aria-label="Printed as"]')!; choice.value = 'dot'; choice.dispatchEvent(new Event('change', { bubbles: true })); });
  await window.evaluate(() => document.querySelector<HTMLElement>('[data-pixel="ice"]')!.click());
  await written('as dots now', () => (layer('card').effects ?? []).filter((e) => e.type === 'cycle').map((e) => e.mark).join() === 'dot');
  await app.press('Take off');
  await written('without them', () => !layer('card').effects?.some((e) => e.type === 'cycle'));
  await window.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tabs [role=tab]')].find((t) => t.textContent === 'Colour')!.click());
  await window.evaluate(() => [...document.querySelectorAll<HTMLElement>('.look')].find((l) => l.textContent === 'noir')!.click());
  await written('a look', () => layer('look').note === 'noir');
  await shown('the card without its colour', -100, 200, ([r, g, b]) => Math.abs(r! - g!) < 25 && Math.abs(g! - b!) < 25);
  await app.chord('Control', 'z');
  await shown('the card in colour again', -100, 200, orange);
});

test('the person points at the frame, and the agent answers there', async () => {
  await window.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await window.keyboard.press('n');
  const from = await onFrame(-700, -300);
  const to = await onFrame(700, -120);
  await app.dragFrom(from, to.x - from.x, to.y - from.y);
  await window.keyboard.type('Make this smaller');
  await window.keyboard.press('Enter');
  await app.shows('Make this smaller');
  const heard = await agent.call('talk', { wait: 5 });
  const [, number] = /REQUEST (\d+) of the person, at 5\.00 s .*Make this smaller/.exec(heard) ?? [];
  assert.ok(number, heard);
  await agent.call('edit', { what: 'Smaller title', for: Number(number), edits: [{ set: 'title', size: 110 }] });
  await agent.call('talk', { done: Number(number), say: 'The title is 110 px now' });
  await app.shows('The title is 110 px now');
  await app.press('Good');
  await app.until('it is settled', () => !document.querySelector('.verdict'));
});

test('a change of an agent can be taken back on its own', async () => {
  await agent.call('edit', { what: 'Wrong colour', edits: [{ set: 'panel', fill: '#00ff00' }] });
  await agent.call('edit', { what: 'Other text', edits: [{ set: 'line', text: 'Hot' }] });
  await app.shows('Other text');
  await window.evaluate(() => { const step = [...document.querySelectorAll<HTMLElement>('.step')].find((s) => s.textContent!.includes('Wrong colour'))!; step.querySelector<HTMLElement>('[aria-label="Take this step back"]')!.click(); });
  await written('orange again, with the new text', () => layer('panel').fill === '#ff7a45' && layer('line').text === 'Hot');
});

test('a film is exported from the window', async () => {
  await agent.call('edit', { edits: [{ film: { length: 3000 } }] });
  await app.press('Export');
  await app.shows('Start export');
  await window.select('.export select[aria-label="Quality"]', 'draft');
  await app.press('Start export');
  await app.shows('Coffee.mp4');
  const file = join(app.dir, 'films/Coffee/renders/Coffee.mp4');
  await app.until('the file is ready', () => document.querySelector('.made'));
  assert.ok(existsSync(file) && statSync(file).size > 20_000);
});

const sameFilm = async () => { await app.until('the same film', () => [...document.querySelectorAll('.track .name')].map((n) => n.textContent).join() === 'title,card'); await app.shows('Other text'); };

test('the film goes on after the window was closed and opened', async () => {
  await window.reload();
  await sameFilm();
});

test('a film given on the command line opens in the window that is there', async () => {
  await app.press('All films');
  await app.shows('New film');
  await app.until('the film with a picture of it', () => document.querySelector<HTMLImageElement>('.poster img')?.naturalWidth);
  assert.ok(await menusClosed());
  const again = app.start(join(app.dir, 'films/Coffee/film.json'));
  assert.equal(await new Promise((done) => again.once('exit', done)), 0);
  await sameFilm();
});

test('nothing went wrong in the window along the way', () => assert.deepEqual(app.problems, []));
