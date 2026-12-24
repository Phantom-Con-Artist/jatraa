import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openCuttingRoom } from './cutting-room.ts';

/** Where one clip becomes the next, set and changed by hand in the real app. */

let room: Awaited<ReturnType<typeof openCuttingRoom>>;
before(async () => { room = await openCuttingRoom(); });
beforeEach(() => room.back());
after(async () => { await room?.close(); });

const joint = (id: string) => `.joint[data-joint="${id}"]`;
const V1 = (change: (clip: string) => string) => 'red 0–4 @2 | green 4–6 @1 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16'.split(' | ').map(change).join(' | ');
const A1 = (change: (clip: string) => string) => 'red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–9 @10 | red3_sound 10–12 @16'.split(' | ').map(change).join(' | ');
const add = (id: string, how: string) => (clip: string) => (clip.startsWith(`${id} `) ? `${clip} ${how}` : clip);
const click = async (selector: string, across = 0.25, down = 0.5, button: 'left' | 'right' = 'left') => { const { x, y } = await room.app.spot(selector, across, down); await room.window.mouse.click(x, y, { button }); };
const item = async (words: string) => { await (await room.window.waitForSelector(`.menu.spot ::-p-text(${words})`, { timeout: 5000 }))!.click(); };

test('Ctrl T fades at the cut nearest to the playhead, and Delete takes only that away', async () => {
  const { app, but, becomes, goTo, window, colour } = room;
  await goTo(3.6);
  await app.chord('Control', 't');
  await becomes(but({ V1: V1(add('green', 'in dissolve')), A1: A1(add('green_sound', 'in 500')) }));
  await app.until('it is picked', () => document.querySelector('.joint[data-joint="green"][data-selected]') && document.querySelector('.joint-pane b')?.textContent === 'dissolve');
  await goTo(4);
  let mixed = '';
  for (let tries = 0; tries < 60 && !/^\d+,\d+,\d+$/.test(mixed); tries++) { mixed = await colour(); await new Promise((done) => setTimeout(done, 50)); }
  const [r, g] = mixed.split(',').map(Number) as [number, number];
  assert.ok(r > 120 && r < 230 && g > 90 && g < 200, `both are seen: ${mixed}`);
  await window.keyboard.press('Delete');
  await room.becomes(but({}));
  await app.until('it is gone', () => !document.querySelector('.joint'));
  assert.equal(await room.selected(), '');
});

test('between clips that are chosen, and at the end of a single one', async () => {
  const { app, but, becomes, pick, goTo, undo } = room;
  await pick('red');
  await pick('green', true);
  await pick('red2', true);
  await app.chord('Control', 't');
  await becomes(but({ V1: V1((c) => add('red2', 'in dissolve')(add('green', 'in dissolve')(c))), A1: A1((c) => add('red2_sound', 'in 500')(add('green_sound', 'in 500')(c))) }));
  await undo();
  await pick('red3');
  await goTo(11.8);
  await app.chord('Control', 't');
  await becomes(but({ V1: V1(add('red3', 'out dissolve')), A1: A1(add('red3_sound', 'out 500')) }));
  await undo();
});

test('its edges make it longer on both sides, and its middle moves the cut', async () => {
  const { app, but, becomes, pull, goTo, window } = room;
  await goTo(4);
  await app.chord('Control', 't');
  await app.until('it is there', () => document.querySelector('.joint[data-joint="green"]'));
  await pull(`${joint('green')} .edge[data-side="to"]`, [0.5, 0.5], 0.5);
  await becomes(but({ V1: V1(add('green', 'in dissolve 1500')), A1: A1(add('green_sound', 'in 1500')) }));
  await pull(joint('green'), [0.2, 0.5], -0.5);
  await becomes(but({ V1: 'red 0–3.5 @2 | green 3.5–6 @0.5 in dissolve 1500 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–3.5 @2 | green_sound 3.5–6 @0.5 in 1500 | red2_sound 6–9 @10 | red3_sound 10–12 @16' }));
  await window.keyboard.press('Escape');
});

test('another kind from its own picture, with the values that belong to it', async () => {
  const { app, but, becomes, window } = room;
  await click('.cut', 0.5, 0.5, 'right');
  await item('push');
  await becomes(but({ V1: V1(add('green', 'in push')), A1: A1(add('green_sound', 'in 500')) }));
  await app.until('all kinds are shown', () => document.querySelectorAll('.passages .look').length === 15 && document.querySelector('.joint-pane [data-name="angle"]') && !document.querySelector('.joint-pane [data-name="softness"]'));
  await (await window.waitForSelector('.passages ::-p-text(wipe)'))!.click();
  await becomes(but({ V1: V1(add('green', 'in wipe')), A1: A1(add('green_sound', 'in 500')) }));
  const field = await window.waitForSelector('.joint-pane [data-name="angle"] input');
  await field!.click({ count: 3 });
  await window.keyboard.type('90');
  await window.keyboard.press('Enter');
  await becomes(but({ V1: V1(add('green', 'in wipe angle=90')), A1: A1(add('green_sound', 'in 500')) }));
  await click(joint('green'), 0.2, 0.5, 'right');
  await (await window.waitForSelector('.menu.spot .speeds ::-p-text(0.25)'))!.click();
  await becomes(but({ V1: V1(add('green', 'in wipe 250 angle=90')), A1: A1(add('green_sound', 'in 250')) }));
  await app.press('The same at every cut of V1');
  await becomes(but({ V1: V1((c) => (c.startsWith('red ') ? c : `${c} in wipe 250 angle=90`)), A1: A1((c) => (/^(green|red2)_/.test(c) ? `${c} in 250` : c === 'red3_sound 10–12 @16' ? `${c} in 250` : c)) }));
  await click(joint('green'), 0.2, 0.5, 'right');
  await item('Make a plain cut of it');
  await app.until('one less', () => !document.querySelector('.joint[data-joint="green"]') && !!document.querySelector('.joint[data-joint="red2"]'));
});

test('what lies beyond the cut is missing: the picture stands still, and that shows', async () => {
  const { agent, app, but, becomes } = room;
  await agent.call('edit', { edits: [{ slip: 'green', by: -1000 }, { transition: 'green', length: 800 }] });
  await becomes(but({ V1: V1((c) => (c.startsWith('green ') ? 'green 4–6 in 800' : c)), A1: A1((c) => (c.startsWith('green_') ? 'green_sound 4–6 in 800' : c)) }));
  await app.until('a mark for it', () => /Stands still for/.test(document.querySelector<HTMLElement>('.joint[data-joint="green"][data-held]')?.title ?? ''));
  await click(joint('green'));
  await app.until('and words', () => /first picture of green for/.test(document.querySelector('.joint-pane')?.textContent ?? ''));
  assert.deepEqual(app.problems, []);
});
