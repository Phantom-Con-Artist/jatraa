import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openCuttingRoom, START } from './cutting-room.ts';

/** Cutting by hand on the tracks of the real app. Every deed starts from the same cut and is taken back again. */

let room: Awaited<ReturnType<typeof openCuttingRoom>>;
before(async () => { room = await openCuttingRoom(); });
beforeEach(() => room.back());
after(async () => { await room?.close(); });

const EDGE = { from: '.edge[data-side="from"]', to: '.edge[data-side="to"]' };

test('what an agent cuts lies on tracks, with pictures of the footage in the clips', async () => {
  await room.becomes(START);
  await room.app.until('the tracks from the front to the back, and the sound below', () => [...document.querySelectorAll<HTMLElement>('.track.clips')].map((t) => t.dataset.track).join() === 'V2,V1,A1');
  // Every clip shows its own colour somewhere below its name.
  await room.app.until('pictures in the clips', () => {
    const near = (id: string, wanted: number[]) => {
      const clip = document.querySelector<HTMLElement>(`[data-clip="${id}"]`)!.getBoundingClientRect();
      const canvas = document.querySelector<HTMLElement>(`[data-clip="${id}"]`)!.closest('.lane')!.querySelector<HTMLCanvasElement>('canvas.contents')!;
      const [box, by] = [canvas.getBoundingClientRect(), canvas.width / canvas.getBoundingClientRect().width];
      const { data } = canvas.getContext('2d')!.getImageData(Math.round((clip.left + clip.width / 2 - box.left) * by), Math.round((box.height - 12) * by), 1, 1);
      return wanted.every((v, i) => Math.abs(data[i]! - v) < 40);
    };
    return near('red', [254, 0, 0]) && near('green', [0, 192, 0]) && near('blue', [0, 0, 254]) && near('photo', [255, 255, 255]) && near('red3', [254, 0, 0]);
  });
});

test('the preview shows the clip under the playhead, and what lies on top of it', async () => {
  for (const [at, colour] of [[1, 'red'], [5, 'green'], [7.5, 'blue'], [6.5, 'red'], [9.5, 'white'], [11, 'red']] as Array<[number, string]>) { await room.goTo(at); await room.shown(colour); }
  // From cut to cut with the arrows, and the first frame of each clip is its own.
  await room.goTo(0);
  await room.nothing();
  for (const colour of ['green', 'red', 'blue', 'red', 'white', 'red']) { await room.window.keyboard.press('ArrowDown'); await room.shown(colour); }
  await room.window.keyboard.press('ArrowUp');
  await room.shown('white');
});

test('an edge can be dragged, over a gap and no further than the file goes', async () => {
  const { pull, clip, becomes, but, undo } = room;
  await pull(`${clip('blue')} ${EDGE.to}`, [0.5, 0.6], -0.5);
  await becomes(but({ V2: 'blue 7–7.5 @1' }));
  await undo();
  await pull(`${clip('blue')} ${EDGE.from}`, [0.5, 0.6], -5); // only one second of the file lies before it
  await becomes(but({ V2: 'blue 6–8' }));
  await undo();
  await pull(`${clip('green')} ${EDGE.from}`, [0.5, 0.6], 0.5); // its sound comes along
  await becomes(but({ V1: 'red 0–4 @2 | green 4.5–6 @1.5 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–4 @2 | green_sound 4.5–6 @1.5 | red2_sound 6–9 @10 | red3_sound 10–12 @16' }));
  await undo();
  await pull(`${clip('red')} ${EDGE.to}`, [0.2, 0.6], 2); // the next clip is in the way
  await new Promise((done) => setTimeout(done, 600));
  await becomes(START);
});

test('with Ctrl or the trim tool, what comes after an edge follows', async () => {
  const { pull, clip, becomes, but, undo, window, nothing } = room;
  const shorter = but({ V1: 'red 0–4 @2 | green 4–5.5 @1.5 | red2 5.5–8.5 @10 | photo 8.5–9.5 | red3 9.5–11.5 @16', V2: 'blue 6.5–7.5 @1', A1: 'red_sound 0–4 @2 | green_sound 4–5.5 @1.5 | red2_sound 5.5–8.5 @10 | red3_sound 9.5–11.5 @16' });
  await pull(`${clip('green')} ${EDGE.from}`, [0.5, 0.6], 0.5, { keys: ['Control'] });
  await becomes(shorter);
  assert.equal(room.saved().length, 11500, 'the film ends with its clips');
  await undo();
  await nothing();
  await window.keyboard.press('t');
  await pull(`${clip('green')} ${EDGE.from}`, [0.5, 0.6], 0.5);
  await becomes(shorter);
  await undo();
  await pull(`${clip('red')} ${EDGE.to}`, [0.2, 0.6], 1);
  await becomes(but({ V1: 'red 0–5 @2 | green 5–7 @1 | red2 7–10 @10 | photo 10–11 | red3 11–13 @16', V2: 'blue 8–9 @1', A1: 'red_sound 0–5 @2 | green_sound 5–7 @1 | red2_sound 7–10 @10 | red3_sound 11–13 @16' }));
  await undo();
  await window.keyboard.press('v');
});

test('the cut between two clips can be moved', async () => {
  const { becomes, but, undo, pull, app } = room;
  assert.equal(await app.window.evaluate(() => document.querySelectorAll('[data-track="V1"] .cut').length), 4);
  await pull('[data-track="V1"] .cut:nth-of-type(2)', [0.5, 0.7], 0.5);
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6.5 @1 | red2 6.5–9 @10.5 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–4 @2 | green_sound 4–6.5 @1 | red2_sound 6.5–9 @10.5 | red3_sound 10–12 @16' }));
  await undo();
});

test('a clip can be moved along, and up and down between the tracks', async () => {
  const { pull, clip, becomes, but, undo } = room;
  await pull(clip('blue'), [0.5, 0.25], -5.5);
  await becomes(but({ V2: 'blue 1.5–2.5 @1' }));
  await undo();
  // On the track below it takes the place of what is there. The sound stays.
  await pull(clip('blue'), [0.5, 0.25], -5.5, { tracks: 1 });
  await becomes(but({ V1: 'red 0–1.5 @2 | blue 1.5–2.5 @1 | red4 2.5–4 @4.5 | green 4–6 @1 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16', V2: '' }));
  await undo();
  // Above the last track there is a new one.
  await pull(clip('photo'), [0.5, 0.25], 0, { tracks: -2 });
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–9 @10 | red3 10–12 @16', V3: 'photo 9–10' }));
  await undo();
  // Close to the end of another clip it meets it.
  await pull(clip('blue'), [0.5, 0.25], -2.95);
  await becomes(but({ V2: 'blue 4–5 @1' }));
  await undo();
});

test('with Ctrl clips change places, and with Alt a copy goes', async () => {
  const { pull, clip, becomes, but, undo, chosen } = room;
  await pull(clip('green'), [0.5, 0.25], 3.5, { keys: ['Control'] });
  await becomes(but({ V1: 'red 0–4 @2 | red2 4–7 @10 | green 7–9 @1 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–4 @2 | red2_sound 4–7 @10 | green_sound 7–9 @1 | red3_sound 10–12 @16' }));
  await undo();
  await pull(clip('photo'), [0.5, 0.25], 1, { tracks: -1, keys: ['Alt'] });
  await becomes(but({ V2: 'blue 7–8 @1 | photo2 10–11' }));
  await chosen('photo2');
  await undo();
});

test('the trim tool shows another part of a clip, or moves it between its neighbours', async () => {
  const { pull, clip, becomes, but, undo, window, nothing } = room;
  await nothing();
  await window.keyboard.press('t');
  await pull(clip('red2'), [0.5, 0.7], 1);
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–9 @9 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–9 @9 | red3_sound 10–12 @16' }));
  await undo();
  await pull(clip('green'), [0.4, 0.1], 0.5);
  await becomes(but({ V1: 'red 0–4.5 @2 | green 4.5–6.5 @1 | red2 6.5–9 @10.5 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–4.5 @2 | green_sound 4.5–6.5 @1 | red2_sound 6.5–9 @10.5 | red3_sound 10–12 @16' }));
  await undo();
  await window.keyboard.press('v');
});

test('the blade cuts where it is clicked, and with Shift all tracks', async () => {
  const { app, clip, becomes, but, undo, window, nothing } = room;
  await nothing();
  await window.keyboard.press('b');
  const { x, y } = await app.spot(clip('red2'), 0.5, 0.6);
  await window.mouse.click(x, y);
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–7.5 @10 | red4 7.5–9 @11.5 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–7.5 @10 | red2_sound2 7.5–9 @11.5 | red3_sound 10–12 @16' }));
  await undo();
  await window.keyboard.down('Shift');
  await window.mouse.click(x, y);
  await window.keyboard.up('Shift');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–7.5 @10 | red4 7.5–9 @11.5 | photo 9–10 | red3 10–12 @16', V2: 'blue 7–7.5 @1 | blue2 7.5–8 @1.5', A1: 'red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–7.5 @10 | red2_sound2 7.5–9 @11.5 | red3_sound 10–12 @16' }));
  await undo();
  await window.keyboard.press('v');
});

test('a gap can be closed, and a box selects what lies in it', async () => {
  const { app, clip, becomes, but, undo, window, nothing, pick, chosen, pull, perSecond } = room;
  await pick('photo');
  await window.keyboard.press('Backspace');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–9 @10 | red3 10–12 @16' }));
  const { x, y } = await app.spot(clip('red2'), 1, 0.6);
  await window.mouse.click(x + 0.5 * (await perSecond()), y);
  await app.until('the gap is marked', () => document.querySelector('[data-track="V1"] .gap'));
  await window.keyboard.press('Delete');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–9 @10 | red3 9–11 @16', A1: 'red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–9 @10 | red3_sound 9–11 @16' }));
  await app.chord('Control', 'z');
  await undo();
  // From the empty place above green down into the track with the pictures.
  await nothing();
  const from = await app.spot('[data-track="V2"] .lane', 0, 0.3);
  const second = await perSecond();
  await window.mouse.move(from.x + 4.5 * second, from.y);
  await window.mouse.down();
  await window.mouse.move(from.x + 7.5 * second, from.y + 60, { steps: 5 });
  await window.mouse.up();
  await chosen('blue,green,red2');
  // Together they move as one.
  await pull(clip('blue'), [0.5, 0.25], 0.5);
  await becomes(but({ V1: 'red 0–4 @2 | green 4.5–6.5 @1 | red2 6.5–9.5 @10 | photo 9.5–10 | red3 10–12 @16', V2: 'blue 7.5–8.5 @1', A1: 'red_sound 0–4 @2 | green_sound 4.5–6.5 @1 | red2_sound 6.5–9.5 @10 | red3_sound 10–12 @16' }));
  await undo();
  await nothing();
});

test('nothing went wrong in the window', () => { assert.deepEqual(room.app.problems, []); });
