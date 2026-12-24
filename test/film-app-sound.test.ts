import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { inDb, loudAt, placeOf, SILENT, tidyDb } from '../src/app/ui/film/loud.ts';
import type { Layer } from '../src/film/format.ts';
import { walk } from '../src/film/format.ts';
import { openCuttingRoom } from './cutting-room.ts';

let room: Awaited<ReturnType<typeof openCuttingRoom>>;
before(async () => { room = await openCuttingRoom(); });
after(() => room?.close());
const layer = (id: string): Layer => [...walk(room.saved().layers)].find((w) => w.layer.id === id)!.layer;
/** Waits until something is so in the film as it was saved. */
async function becomes(what: string, is: () => boolean) { for (let n = 0; n < 60; n++) { if (is()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail(`never happened: ${what}`); }
/** The middle of something in the window, once it can be reached. */
const middle = (selector: string) => room.window.evaluate((s: string) => { const e = document.querySelector(s)!; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, high: b.height }; }, selector);
/** Pulls something by so many pixels. */
async function pull(selector: string, dx: number, dy: number) {
  const { x, y } = await middle(selector);
  const { mouse } = room.window;
  await mouse.move(x, y);
  await mouse.down();
  await mouse.move(x + dx / 2, y + dy / 2, { steps: 3 });
  await mouse.move(x + dx, y + dy, { steps: 3 });
  await mouse.up();
}

test('loudness and the place of a fader belong together, and the bottom is silence', () => {
  for (const db of [-60, -24, -6, 0, 6, 12]) assert.ok(Math.abs(loudAt(placeOf(db)) - db) < 0.01, `${db} dB`);
  assert.equal(placeOf(SILENT), 0);
  assert.equal(loudAt(0), SILENT);
  assert.equal(tidyDb(0.2), 0);
  assert.ok(Math.abs(inDb(0.5) + 6.02) < 0.01);
});

test('the mixer has a strip for each sound track, and its fader and buttons change the film', async () => {
  await room.app.press('Mixer');
  await room.app.until('a strip for A1', () => document.querySelector('.faders [data-fader="A1"]'));
  await pull('.faders [data-fader="A1"] .throw input', 0, 24);
  await becomes('A1 is quieter', () => Number(layer('A1').gain) < -1);
  await room.window.click('.faders [data-fader="A1"] [aria-label="Mute"]');
  await becomes('A1 is silent', () => layer('A1').hidden === true);
  await room.window.click('.faders [data-fader="A1"] [aria-label="Let it be heard"]');
  await becomes('A1 is heard', () => !layer('A1').hidden);
  // Hearing one alone is a matter of this window.
  const before = JSON.stringify(room.saved());
  await room.window.click('.faders [data-fader="A1"] [aria-label="Hear only A1"]');
  await room.app.until('it is heard alone', () => document.querySelector('.faders [data-fader="A1"] [aria-label="Hear all tracks again"]'));
  assert.equal(JSON.stringify(room.saved()), before);
  await room.window.click('.faders [data-fader="A1"] [aria-label="Hear all tracks again"]');
  await room.app.press('Mixer');
});

test('the line on a sound makes it louder or quieter, and a click on it selects the clip', async () => {
  await room.nothing();
  await room.window.mouse.click(...Object.values(await middle('[data-clip="red_sound"] .volume')).slice(0, 2) as [number, number]);
  assert.equal(await room.selected(), 'red_sound');
  await pull('[data-clip="red_sound"] .volume', 0, 7);
  await becomes('the clip is quieter', () => Number(layer('red_sound').gain) < -1);
  await room.undo();
  await becomes('it is as it was', () => layer('red_sound').gain === undefined);
});

test('a fade is pulled out of the corner of a sound', async () => {
  await room.window.hover('[data-clip="red_sound"]');
  await pull('[data-clip="red_sound"] .fade[data-side="fadeIn"]', 30, 0);
  await becomes('it fades in', () => Number(layer('red_sound').fadeIn) > 50);
  await room.undo();
});

test('a treatment puts effects on a track, and its equalizer is pulled into shape', async () => {
  await room.window.click('.track[data-track="A1"] .name');
  const press = (name: string) => room.window.evaluate((n: string) => { ([...document.querySelectorAll('.ready')].find((b) => b.textContent === n) as HTMLElement).click(); }, name);
  await press('clear voice');
  await becomes('A1 is treated', () => layer('A1').effects?.map((e) => e.type).join() === 'eq,deesser,compressor');
  await room.app.until('the button says so', () => document.querySelector('.ready[aria-pressed="true"]')?.textContent === 'clear voice');
  await pull('.equalizer circle[aria-label="Around a place in the upper middle"]', 0, 20);
  await becomes('the upper middle is quieter', () => Number(layer('A1').effects![0]!.highMid) < 2);
  assert.equal(layer('A1').effects![0]!.cutLow, 80);
  await room.undo();
  await room.app.until('it is the treatment again', () => document.querySelector('.ready[aria-pressed="true"]')?.textContent === 'clear voice');
  await press('clear voice');
  await becomes('it is as it was', () => !layer('A1').effects?.length);
  assert.deepEqual(room.app.problems, []);
});
