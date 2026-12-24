import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openCuttingRoom } from './cutting-room.ts';

/** Cutting with keys, menus and the buttons of the tracks, in the real app. Every deed starts from the same cut and is taken back again. */

let room: Awaited<ReturnType<typeof openCuttingRoom>>;
before(async () => { room = await openCuttingRoom(); });
beforeEach(() => room.back());
after(async () => { await room?.close(); });

/** Opens the menu of something and chooses from it. */
async function choose(selector: string, [across, down]: [number, number], item: string) {
  const { x, y } = await room.app.spot(selector, across, down);
  await room.window.mouse.click(x, y, { button: 'right' });
  await room.app.until(`the menu with “${item}”`, (name) => [...document.querySelectorAll<HTMLElement>('.menu.spot .item')].some((i) => i.innerText.startsWith(name)), item);
  await room.window.evaluate((name) => [...document.querySelectorAll<HTMLElement>('.menu.spot .item')].find((i) => i.innerText.startsWith(name))!.click(), item);
  await room.app.until('the menu is gone', () => !document.querySelector('.menu.spot'));
}

test('brackets let a clip begin or end at the playhead', async () => {
  const { window, goTo, becomes, but, undo } = room;
  await goTo(5);
  await window.keyboard.press(']'); // nothing is selected, so the clip under the playhead is meant
  await becomes(but({ V1: 'red 0–4 @2 | green 4–5 @1 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–4 @2 | green_sound 4–5 @1 | red2_sound 6–9 @10 | red3_sound 10–12 @16' }));
  await undo();
  await window.keyboard.press('r');
  await window.keyboard.press('[');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–5 @2 | red2 5–8 @10 | photo 8–9 | red3 9–11 @16', V2: 'blue 6–7 @1', A1: 'red_sound 0–4 @2 | green_sound 4–5 @2 | red2_sound 5–8 @10 | red3_sound 9–11 @16' }));
  // What was under the playhead still is, and it is where the clip begins now.
  await room.app.until('the playhead stays with its picture', () => document.querySelector('[aria-label="Playhead"]')!.textContent === '00:00:04:00');
  await undo();
  await window.keyboard.press('r');
});

test('clips are nudged by frames, taken away and split with keys', async () => {
  const { app, window, pick, goTo, becomes, but, undo } = room;
  await pick('blue');
  await window.keyboard.press('.');
  await window.keyboard.press('.');
  await becomes(but({ V2: 'blue 7.067–8.067 @1' }));
  await undo(); // two in a row are one step
  await app.chord('Shift', '<');
  await becomes(but({ V2: 'blue 6.667–7.667 @1' }));
  await undo();
  await pick('green');
  await window.keyboard.press('Delete');
  await becomes(but({ V1: 'red 0–4 @2 | red2 4–7 @10 | photo 7–8 | red3 8–10 @16', V2: 'blue 5–6 @1', A1: 'red_sound 0–4 @2 | red2_sound 4–7 @10 | red3_sound 8–10 @16' }));
  await undo();
  await pick('green');
  await window.keyboard.press('Backspace');
  await becomes(but({ V1: 'red 0–4 @2 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–4 @2 | red2_sound 6–9 @10 | red3_sound 10–12 @16' }));
  await undo();
  await goTo(7.5);
  await room.nothing();
  await app.chord('Control', 'b');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–7.5 @10 | red4 7.5–9 @11.5 | photo 9–10 | red3 10–12 @16', V2: 'blue 7–7.5 @1 | blue2 7.5–8 @1.5', A1: 'red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–7.5 @10 | red2_sound2 7.5–9 @11.5 | red3_sound 10–12 @16' }));
  await undo();
});

test('clips are copied, cut out and pasted, over what is there or in between', async () => {
  const { app, window, pick, goTo, becomes, but, undo, chosen } = room;
  await pick('green');
  await app.chord('Control', 'c');
  await goTo(10);
  await app.chord('Control', 'v');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–9 @10 | photo 9–10 | green2 10–12 @1', A1: 'red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–9 @10 | green_sound2 10–12 @1' }));
  await chosen('green2,green_sound2');
  await undo();
  await goTo(4);
  await app.chord('Control', 'Shift', 'v');
  await becomes(but({ V1: 'red 0–4 @2 | green2 4–6 @1 | green 6–8 @1 | red2 8–11 @10 | photo 11–12 | red3 12–14 @16', V2: 'blue 9–10 @1', A1: 'red_sound 0–4 @2 | green_sound2 4–6 @1 | green_sound 6–8 @1 | red2_sound 8–11 @10 | red3_sound 12–14 @16' }));
  await undo();
  await pick('blue');
  await app.chord('Control', 'x');
  await becomes(but({ V2: '' }));
  await goTo(1);
  await app.chord('Control', 'v');
  await becomes(but({ V2: 'blue 1–2 @1' }));
  await app.chord('Control', 'z');
  await undo();
  await window.keyboard.press('Escape');
});

test('picture and sound can be edited apart, and are told when they are out of step', async () => {
  const { app, window, pull, clip, becomes, but, undo } = room;
  await app.chord('Shift', 'l');
  await pull(`${clip('green_sound')} .edge[data-side="to"]`, [0.5, 0.6], -0.5);
  await becomes(but({ A1: 'red_sound 0–4 @2 | green_sound 4–5.5 @1 | red2_sound 6–9 @10 | red3_sound 10–12 @16' }));
  await undo();
  await pull(clip('photo'), [0.5, 0.25], -0.5);
  await pull(clip('red3'), [0.5, 0.25], -0.5);
  await app.until('the sound says by how much', () => document.querySelector('[data-clip="red3_sound"] .slipped')?.textContent === '+15 f');
  await choose(clip('red3_sound'), [0.5, 0.25], 'Bring back in step');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–8.5 @10 | photo 8.5–9.5 | red3 9.5–11.5 @16', A1: 'red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–9 @10 | red3_sound 10–12 @16.5' }));
  await app.chord('Control', 'z');
  await app.chord('Control', 'z');
  await undo();
  await app.chord('Shift', 'l');
  await room.pick('green');
  await app.chord('Control', 'l');
  await app.until('nothing goes along any more', () => !document.querySelector('.clip[data-mate]'));
  await window.keyboard.press('Backspace');
  await becomes(but({ V1: 'red 0–4 @2 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16' }));
  await app.chord('Control', 'z');
  await undo();
});

test('the menus do what they say', async () => {
  const { app, clip, becomes, but, undo, chosen, goTo } = room;
  await goTo(5);
  await choose(clip('green'), [0.5, 0.5], 'Split at the playhead');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–5 @1 | green2 5–6 @2 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–4 @2 | green_sound 4–5 @1 | green_sound2 5–6 @2 | red2_sound 6–9 @10 | red3_sound 10–12 @16' }));
  await undo();
  await choose(clip('photo'), [0.5, 0.5], 'Take away, leave a gap');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–9 @10 | red3 10–12 @16' }));
  await choose('[data-track="V1"] .lane', [0.79, 0.7], 'Close this gap');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–9 @10 | red3 9–11 @16', A1: 'red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–9 @10 | red3_sound 9–11 @16' }));
  await app.chord('Control', 'z');
  await undo();
  await choose('[data-track="V2"] > .tree', [0.4, 0.5], 'Add a track above');
  await app.until('a third track', () => [...document.querySelectorAll<HTMLElement>('.track.clips')].map((t) => t.dataset.track).join() === 'V3,V2,V1,A1');
  await choose('[data-track="V2"] > .tree', [0.4, 0.5], 'Take away empty tracks');
  await app.until('two tracks again', () => [...document.querySelectorAll<HTMLElement>('.track.clips')].map((t) => t.dataset.track).join() === 'V2,V1,A1');
  await room.back();
  await choose('[data-track="V1"] .lane', [0.99, 0.02], 'Tall');
  await app.until('a tall track', () => document.querySelector('[data-track="V1"]')!.clientHeight > 95);
  await choose('[data-track="V1"] > .tree', [0.4, 0.5], 'Usual height');
  await app.until('a usual one', () => document.querySelector('[data-track="V1"]')!.clientHeight < 60);
  await room.pick('red2');
  await room.window.keyboard.press('y');
  await chosen('red2,photo,red3');
});

test('compound clips hold others and can be taken apart', async () => {
  const { app, pick, becomes, but, window, chosen } = room;
  await pick('red2');
  await pick('photo', true);
  await app.chord('Control', 'g');
  await app.until('one clip instead of two', () => document.querySelectorAll('[data-track="V1"] .clip').length === 4);
  await chosen('scene');
  await app.chord('Control', 'Shift', 'g');
  await app.until('two again', () => document.querySelectorAll('[data-track="V1"] .clip').length === 5);
  await app.chord('Control', 'z');
  await app.chord('Control', 'z');
  await becomes(but({}));
  await window.keyboard.press('Escape');
});

test('tracks can be muted, hidden, locked, kept steady and made taller', async () => {
  const { app, window, saved, shown, goTo, but, becomes, undo, clip, pull } = room;
  const button = (track: string, label: string) => window.evaluate((t, l) => document.querySelector<HTMLElement>(`[data-track="${t}"] > .tree button[aria-label="${l}"]`)!.click(), track, label);
  const track = (id: string) => saved().layers.find((l) => l.id === id)!;
  const has = async (what: string, check: () => boolean) => { for (let tries = 0; tries < 60; tries++) { try { if (check()) return; } catch { /* being written */ } await new Promise((done) => setTimeout(done, 50)); } throw new Error(`Never: ${what}`); };
  await goTo(7.5);
  await shown('blue');
  await button('V2', 'Hide');
  await shown('red');
  await button('V2', 'Show');
  await shown('blue');
  await button('A1', 'Mute');
  await has('A1 is muted', () => track('A1').hidden === true);
  await button('A1', 'Let it be heard');
  await has('A1 is heard', () => !track('A1').hidden);
  await button('V1', 'Lock');
  await has('V1 is locked', () => track('V1').locked === true);
  await pull(clip('photo'), [0.5, 0.25], 0.5);
  await pull(`${clip('red')}`, [0.99, 0.6], -0.5);
  await room.pick('red2');
  await window.keyboard.press('Delete');
  await app.shows('The track V1 is locked');
  await new Promise((done) => setTimeout(done, 600));
  await becomes(but({})); // it stays as it is
  await button('V1', 'Unlock');
  await has('V1 is free', () => !track('V1').locked);
  // A steady track does not follow when others get shorter.
  await button('V2', 'Keep it steady when other tracks get longer or shorter');
  await has('V2 is steady', () => track('V2').steady === true);
  await room.pick('green');
  await window.keyboard.press('Delete');
  await becomes(but({ V1: 'red 0–4 @2 | red2 4–7 @10 | photo 7–8 | red3 8–10 @16', A1: 'red_sound 0–4 @2 | red2_sound 4–7 @10 | red3_sound 8–10 @16' }));
  await undo();
  await button('V2', 'Let it follow the other tracks');
  const before = await window.evaluate(() => document.querySelector('[data-track="V1"]')!.clientHeight);
  await app.drag('[data-track="V1"] .taller', 0, 40);
  await app.until('V1 is taller', (was) => document.querySelector('[data-track="V1"]')!.clientHeight === was + 40, before);
});

test('nothing went wrong in the window', () => { assert.deepEqual(room.app.problems, []); });
