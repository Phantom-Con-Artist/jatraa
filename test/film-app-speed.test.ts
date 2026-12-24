import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openCuttingRoom } from './cutting-room.ts';

/** Clips that play faster, slower, backwards or not at all, changed by hand in the real app. */

let room: Awaited<ReturnType<typeof openCuttingRoom>>;
before(async () => { room = await openCuttingRoom(); });
beforeEach(() => room.back());
after(async () => { await room?.close(); });

const choose = async (selector: string, item: string) => {
  const { x, y } = await room.app.spot(selector, 0.5, 0.5);
  await room.window.mouse.click(x, y, { button: 'right' });
  await (await room.window.waitForSelector(`.menu.spot ::-p-text(${item})`, { timeout: 5000 }))!.click();
};

test('a clip gets its speed from the menu, with its sound, and says so', async () => {
  const { clip, becomes, but, undo, app } = room;
  await choose(clip('red'), '200');
  await becomes(but({ V1: 'red 0–2 @2 ×2 | green 4–6 @1 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–2 @2 ×2 | green_sound 4–6 @1 | red2_sound 6–9 @10 | red3_sound 10–12 @16' }));
  await app.until('a mark on the clip', () => document.querySelector('[data-clip="red"] .pace')?.textContent === '2×');
  await room.goTo(1);
  await room.shown('red');
  await undo();
  await choose(clip('blue'), 'Play it backwards');
  await becomes(but({ V2: 'blue 7–8 @2 ×-1' }));
  await room.goTo(7.5);
  await room.shown('blue');
  await undo();
});

test('the end of a clip dragged with Shift makes it faster or slower', async () => {
  const { clip, becomes, but, undo, pull } = room;
  await pull(`${clip('blue')} .edge[data-side="to"]`, [0.5, 0.6], 1, { keys: ['Shift'] });
  await becomes(but({ V2: 'blue 7–9 @1 ×0.5' }));
  await undo();
  await pull(`${clip('green')} .edge[data-side="to"]`, [0.3, 0.6], -1, { keys: ['Shift', 'Control'] });
  await becomes(but({ V1: 'red 0–4 @2 | green 4–5 @1 ×2 | red2 5–8 @10 | photo 8–9 | red3 9–11 @16', V2: 'blue 6–7 @1', A1: 'red_sound 0–4 @2 | green_sound 4–5 @1 ×2 | red2_sound 5–8 @10 | red3_sound 9–11 @16' }));
  await undo();
});

test('the picture under the playhead is held, and what comes after moves on', async () => {
  const { becomes, but, undo, chosen, goTo, window, pick, app } = room;
  await pick('green');
  await goTo(5);
  await app.chord('Shift', 'r');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–5 @1 | green_still 5–6 @2.017 ×0 | green2 6–7 @2 | red2 7–10 @10 | photo 10–11 | red3 11–13 @16', V2: 'blue 8–9 @1', A1: 'red_sound 0–4 @2 | green_sound 4–5 @1 | green_sound2 6–7 @2 | red2_sound 7–10 @10 | red3_sound 11–13 @16' }));
  await chosen('green_still');
  await goTo(5.5);
  await room.shown('green');
  await undo();
  await window.keyboard.press('Escape');
});

test('the field in the inspector changes the speed, and its key begins a ramp', async () => {
  const { becomes, but, undo, window, pick, app } = room;
  await pick('blue');
  await app.chord('Control', 'r');
  await app.until('the field has the focus', () => document.activeElement?.getAttribute('aria-label') === 'speed');
  await window.keyboard.type('50');
  await window.keyboard.press('Enter');
  await becomes(but({ V2: 'blue 7–9 @1 ×0.5' }));
  await app.until('it offers to mix pictures in slow motion', () => document.querySelector('.inspector [data-name="between"]'));
  await undo();
  await pick('blue');
  await room.goTo(7);
  await (await window.waitForSelector('.inspector [data-name="speed"] .key-button'))!.click();
  await becomes(but({ V2: 'blue 7–8 @1 ×ramp' }));
  await undo();
});

test('nothing went wrong in the window', () => { assert.deepEqual(room.app.problems, []); });
