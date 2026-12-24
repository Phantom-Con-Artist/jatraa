import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { run } from '../src/programs.ts';
import { openCuttingRoom, START, written } from './cutting-room.ts';

/** The files of a film, one of them by itself, and how pieces of them get onto the tracks, in the real app. */

let room: Awaited<ReturnType<typeof openCuttingRoom>>;
before(async () => { room = await openCuttingRoom(); await tab('Files'); });
beforeEach(async () => { await room.back(); await film(); });
after(async () => { await room?.close(); });

const tile = (id: string) => `.tile[data-file="${id}"]`;
async function tab(name: string) { await (await room.window.waitForSelector(`.side ::-p-aria([name="${name}"][role="tab"])`, { timeout: 5000 }))!.click(); }
const press = (...keys: string[]) => room.app.chord(...keys);
/** Goes back to the film, whatever is shown. */
async function film() { await room.window.evaluate(() => { for (const b of document.querySelectorAll<HTMLElement>('.shows .button')) if (b.textContent === 'Film') b.click(); }); await room.app.until('the film is shown', () => !document.querySelector('.tape')); }
/** Opens a file by itself and takes all of it, from its start. */
async function open(id: string) {
  const { x, y } = await room.app.spot(tile(id), 0.5, 0.3);
  await room.window.mouse.click(x, y, { count: 2 });
  await room.app.until(`${id} is open`, (name) => document.querySelector('.preview .head .name')?.textContent === name, id);
  await press('x');
  await press('Home');
}
const place = (selector: string) => room.window.evaluate((s) => document.querySelector(s)!.textContent, selector);
const reads = (what: string, selector: string, wanted: string) => room.app.until(`${what} reads ${wanted}`, (s, w) => document.querySelector(s)?.textContent === w, selector, wanted);
/** Goes to a second of the open file, by its strip. */
async function lookAt(second: number, length: number) { const { x, y } = await room.app.spot('.tape', second / length, 0.4); await room.window.mouse.click(x, y); }
/** Marks a part of the open file, in seconds. */
async function part(from: number, to: number, length: number, frame = 1 / 30) { await lookAt(from, length); await press('i'); await lookAt(to - frame, length); await press('o'); }

test('the files of the film can be seen, searched and sorted by kind', async () => {
  const { app, window, agent } = room;
  const names = () => window.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tile')].map((t) => t.dataset.file).join());
  assert.equal((await names()).split(',').sort().join(), 'blue,green,photo,red,tune');
  assert.match(await place(`${tile('red')} > small`) ?? '', /^0:203×$/); // its length, and how often it is used
  assert.equal(await place(`${tile('photo')} > small`), '640 × 3601×');
  // Agents' notes are found as well.
  await agent.call('edit', { edits: [{ file: 'green', about: 'A meadow in the wind, no people' }], what: 'Notes' });
  await window.type('.files input[type=search]', 'meadow');
  await app.until('only the meadow is left', () => [...document.querySelectorAll<HTMLElement>('.tile')].map((t) => t.dataset.file).join() === 'green');
  await window.evaluate(() => { const field = document.querySelector<HTMLInputElement>('.files input[type=search]')!; field.select(); });
  await window.keyboard.press('Backspace');
  await app.press('Sounds');
  await app.until('only sounds are left', () => [...document.querySelectorAll<HTMLElement>('.tile')].map((t) => t.dataset.file).join() === 'tune');
  await app.press('All');
  await app.until('all are back', () => document.querySelectorAll('.tile').length === 5);
  // Every picture and sound shows what is in it.
  await app.until('every tile has a picture', () => [...document.querySelectorAll<HTMLCanvasElement>('.tile canvas')].every((c) => { const { data } = c.getContext('2d')!.getImageData(c.width >> 1, c.height >> 1, 1, 1); return data[3] === 255; }));
});

test('a file gets another name, and goes by it from then on', async () => {
  const { app, window, saved } = room;
  const { x, y } = await app.spot(tile('blue'), 0.5, 0.3);
  await window.mouse.click(x, y);
  await press('F2');
  await window.keyboard.type('Sea at dawn');
  await press('Enter');
  await reads('the tile', `${tile('blue')} .name`, 'Sea at dawn');
  await app.until('it is written', () => true);
  for (let tries = 0; tries < 40 && saved().media!.find((m) => m.id === 'blue')!.name !== 'Sea at dawn'; tries++) await new Promise((done) => setTimeout(done, 50));
  assert.equal(saved().media!.find((m) => m.id === 'blue')!.name, 'Sea at dawn');
  // What is made from it is called like that too.
  await press('Shift', 'F12');
  await room.becomes(room.but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16 | Sea_at_dawn 12–24' }));
  await room.undo();
  await app.chord('Control', 'z');
  await reads('the tile', `${tile('blue')} .name`, 'blue');
});

test('a file opens by itself: it is played and searched apart from the film', async () => {
  const { app, window, goTo, shown } = room;
  await goTo(5); // green in the film
  await shown('green');
  await open('red');
  await shown('red');
  await reads('the place in the file', '.bar-below output', '00:00:00:00');
  await press('ArrowRight');
  await press('Shift', 'ArrowRight');
  await reads('the place in the file', '.bar-below output', '00:00:00:11');
  await lookAt(12, 20);
  await reads('the place in the file', '.bar-below output', '00:00:12:00');
  await press('Space');
  await app.until('it plays', () => document.querySelector('.bar-below output')!.textContent! > '00:00:12:10');
  await press('Space');
  assert.equal(await place('[aria-label="Playhead"]'), '00:00:05:00');
  // Q goes to the film and back, to the same place.
  const at = await place('.bar-below output');
  await press('q');
  await shown('green');
  await press('q');
  await reads('the place in the file', '.bar-below output', at!);
  // Someone who works on the timeline wants to see the film.
  await goTo(1);
  await app.until('the film is shown', () => !document.querySelector('.tape'));
  // Playing it once more from its last picture begins at the start, and at the end it stops.
  await press('q');
  await press('End');
  await reads('the place in the file', '.bar-below output', '00:00:19:29');
  await window.keyboard.press('Escape');
  await app.until('Escape shows the film', () => !document.querySelector('.tape'));
});

test('a part of a file is marked and put on the tracks in every way', async () => {
  const { app, goTo, becomes, but, undo, pick, chosen } = room;
  await goTo(4);
  await open('red');
  await part(2, 3, 20);
  await reads('how long it is', '.part-length', '0:01.000');
  await press('F9');
  await becomes(but({ V1: 'red 0–4 @2 | red4 4–5 @2 | green 5–7 @1 | red2 7–10 @10 | photo 10–11 | red3 11–13 @16', V2: 'blue 8–9 @1', A1: 'red_sound 0–4 @2 | red4_sound 4–5 @2 | green_sound 5–7 @1 | red2_sound 7–10 @10 | red3_sound 11–13 @16' }));
  // The file stays open for the next piece, and the playhead of the film is where that would go.
  await reads('the playhead', '[aria-label="Playhead"]', '00:00:05:00');
  assert.equal(await place('.preview .head .name'), 'red');
  await undo();
  await goTo(4);
  await press('q');
  await press('F10');
  await becomes(but({ V1: 'red 0–4 @2 | red4 4–5 @2 | green 5–6 @2 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–4 @2 | red4_sound 4–5 @2 | green_sound 5–6 @2 | red2_sound 6–9 @10 | red3_sound 10–12 @16' }));
  await undo();
  await goTo(4);
  await press('q');
  await press('F12');
  await becomes(but({ V2: 'red4 4–5 @2 | blue 7–8 @1', A2: 'red4_sound 4–5 @2' }));
  await undo();
  await press('Shift', 'F12');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16 | red4 12–13 @2', A1: 'red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–9 @10 | red3_sound 10–12 @16 | red4_sound 12–13 @2' }));
  await undo();
  // Only its picture, then only its sound.
  await film();
  await goTo(9);
  await press('q');
  await app.press('With its sound');
  await press('F10');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @1 | red2 6–9 @10 | red4 9–10 @2 | red3 10–12 @16' }));
  await undo();
  await app.press('With its picture');
  await film();
  await goTo(9);
  await press('q');
  await press('F10');
  await becomes(but({ A2: 'red4 9–10 @2' })); // a sound never cuts into other sound by itself
  await undo();
  // A track that is selected is where pieces go, and stays so for the next one.
  const { x, y } = await app.spot('[data-track="A1"] .name');
  await room.window.mouse.click(x, y);
  await film();
  await goTo(8);
  await room.window.mouse.click(x, y);
  await press('q');
  await press('F10');
  await becomes(but({ A1: 'red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–8 @10 | red4 8–9 @2 | red3_sound 10–12 @16' }));
  await app.until('the track is still selected', () => document.querySelector('[data-track="A1"][data-selected]'));
  await undo();
  await app.press('With its picture');
  // In the place of a clip, which keeps its length.
  await film();
  await pick('green');
  await chosen('green');
  await press('q');
  await press('F11');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–6 @2 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16', A1: 'red_sound 0–4 @2 | green_sound 4–6 @2 | red2_sound 6–9 @10 | red3_sound 10–12 @16' }));
});

test('a part of the film that is marked says where a piece goes and how long it is', async () => {
  const { goTo, becomes, but } = room;
  await goTo(4.5);
  await press('i');
  await goTo(5.5 - 1 / 30);
  await press('o');
  await open('blue');
  await lookAt(3, 12);
  await press('i');
  await press('F10');
  await becomes(but({ V1: 'red 0–4 @2 | green 4–4.5 @1 | blue2 4.5–5.5 @3 | green2 5.5–6 @2.5 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16' }));
  await room.app.until('the mark is gone, since it has been used', () => ![...document.querySelectorAll('.button')].some((b) => b.textContent === 'Whole film'));
});

test('F goes from a clip to the same picture in its file, and back', async () => {
  const { app, goTo, shown } = room;
  await goTo(5);
  await press('f');
  await app.until('its file is open', () => document.querySelector('.preview .head .name')?.textContent === 'green');
  await shown('green');
  await reads('the place in the file', '.bar-below output', '00:00:02:00'); // the clip begins at second 1
  await reads('the part the film uses', '.part-length', '0:02.000');
  await press('Shift', 'ArrowRight'); // ten of its own frames, 25 a second
  await press('f');
  await app.until('the film is shown', () => !document.querySelector('.tape'));
  await reads('the playhead', '[aria-label="Playhead"]', '00:00:05:12');
  // Where the film shows nothing of a file there is nowhere to go.
  await goTo(1);
  await press('f');
  await press('End');
  await press('f');
  await app.shows('The film does not show this picture');
});

test('the marks of a file are dragged on its strip', async () => {
  const { app, window } = room;
  await open('red');
  await part(5, 10, 20);
  const { width } = await window.evaluate(() => document.querySelector('.tape')!.getBoundingClientRect().toJSON() as { width: number });
  await app.drag('.tape .end[data-side="to"]', (width / 20) * 2);
  await reads('how long it is', '.part-length', '0:07.000');
  await app.drag('.tape .band', (width / 20) * 3);
  await reads('how long it is', '.part-length', '0:07.000');
  await reads('it shows where the part begins', '.bar-below output', '00:00:08:00');
  await press('Shift', 'o');
  await reads('Shift O goes to its last picture', '.bar-below output', '00:00:14:29');
  await press('x');
  await reads('X takes all of it', '.part-length', '0:20.000');
});

test('files are dragged from the list to the tracks and onto the picture', async () => {
  const { app, window, becomes, but, undo, perSecond, saved, goTo, shown } = room;
  /** Drags a tile to a second on a track, with keys held down. */
  const carry = async (id: string, track: string, second: number, { keys = [], higher = 0 }: { keys?: string[]; higher?: number } = {}) => {
    const from = await app.spot(tile(id), 0.5, 0.3);
    const lane = await app.spot(`[data-track="${track}"] .lane`, 0, 0.5);
    const start = await window.evaluate(() => Number(getComputedStyle(document.querySelector('.tracks')!).getPropertyValue('--from')));
    await window.mouse.move(from.x, from.y);
    await window.mouse.down();
    for (const key of keys) await window.keyboard.down(key as never);
    await window.mouse.move(from.x + 30, from.y + 30);
    await window.mouse.move(lane.x + (second - start / 1000) * (await perSecond()), lane.y - higher, { steps: 6 });
    await app.until('it can be seen where it would go', () => document.querySelector('.ghost[data-there]'));
    await window.mouse.up();
    for (const key of keys) await window.keyboard.up(key as never);
  };
  // Its end meets the start of what comes next, and it lies over what was there.
  await carry('photo', 'V2', 1.02);
  await becomes(but({ V2: 'photo2 1–6 | blue 7–8 @1' }));
  await undo();
  // With Ctrl, what is there makes room.
  await carry('tune', 'A1', 4.03, { keys: ['Control'] });
  await becomes(but({ V1: 'red 0–4 @2 | green 24–26 @1 | red2 26–29 @10 | photo 29–30 | red3 30–32 @16', V2: 'blue 27–28 @1', A1: 'red_sound 0–4 @2 | tune 4–24 | green_sound 24–26 @1 | red2_sound 26–29 @10 | red3_sound 30–32 @16' }));
  await undo();
  // Above the last track there is room for another. All of the file comes when nothing is marked in it.
  await open('blue');
  await film();
  await carry('blue', 'V2', 0.02, { higher: 40 });
  await becomes(but({ V3: 'blue2 0–12' }));
  await undo();
  // On the picture it becomes a layer that lies there.
  await goTo(1);
  const from = await app.spot(tile('photo'), 0.5, 0.3);
  const to = await app.spot('.preview .frame', 0.25, 0.25);
  await window.mouse.move(from.x, from.y);
  await window.mouse.down();
  await window.mouse.move(to.x, to.y, { steps: 6 });
  await window.mouse.up();
  await app.until('it is on the frame', () => document.querySelector('.marks .chosen'));
  for (let tries = 0; tries < 40 && !saved().layers.some((l) => l.id === 'photo2'); tries++) await new Promise((done) => setTimeout(done, 50));
  const layer = saved().layers.find((l) => l.id === 'photo2')!;
  assert.deepEqual({ type: layer.type, at: layer.at, x: layer.x, y: layer.y }, { type: 'image', at: 1000, x: -480, y: -270 });
  await app.chord('Control', 'z');
  await shown('red');
  // Let go beside everything, nothing happens. Escape puts it back as well.
  await window.mouse.move(from.x, from.y);
  await window.mouse.down();
  await window.mouse.move(from.x + 40, from.y + 60, { steps: 4 });
  await window.mouse.up();
  await becomes(START);
  assert.equal(await window.evaluate(() => document.querySelectorAll('.ghost').length), 0);
});

test('the picture of an open file is dragged to the tracks, only its marked part', async () => {
  const { app, window, becomes, but, perSecond } = room;
  await open('red');
  await part(2, 3, 20);
  const from = await app.spot('.preview .frame', 0.5, 0.5);
  const lane = await app.spot('[data-track="V2"] .lane', 0, 0.5);
  const start = await window.evaluate(() => Number(getComputedStyle(document.querySelector('.tracks')!).getPropertyValue('--from')));
  await window.mouse.move(from.x, from.y);
  await window.mouse.down();
  await window.mouse.move(lane.x + (6.02 - start / 1000) * (await perSecond()), lane.y, { steps: 8 });
  await window.mouse.up();
  await becomes(but({ V2: 'red4 6–7 @2 | blue 7–8 @1', A2: 'red4_sound 6–7 @2' }));
});

test('what is in a file is noted for people and agents', async () => {
  const { app, window, agent } = room;
  await open('green');
  await window.click('.about');
  await window.keyboard.type('Calm, for the ending');
  await press('Enter');
  for (let tries = 0; tries < 40; tries++) { if (/Calm, for the ending/.test(await agent.call('media', {}))) break; await new Promise((done) => setTimeout(done, 50)); }
  assert.match(await agent.call('media', {}), /green.*Calm, for the ending/s);
  await app.chord('Control', 'z');
});

test('agents know which part of a file the person means', async () => {
  const { app, window, agent } = room;
  await open('red');
  await part(5, 8, 20);
  let report = '';
  for (let tries = 0; tries < 40 && !/up to 8 s|to 8 s of it/.test(report); tries++) { await new Promise((done) => setTimeout(done, 100)); report = await agent.call('film', {}); }
  assert.match(report, /They look through the file red, at 7\.97 s of it, and have marked from 5 s to 8 s of it/);
  // N asks for something to be done with this part.
  await press('n');
  await app.until('the part is in the request', () => document.querySelector('.composer .chip')?.textContent === 'red, 5 s to 8 s');
  await window.keyboard.type('Open the film with this');
  await press('Enter');
  await app.until('it is asked', () => document.querySelector('.request .where')?.textContent === 'red, 5 s to 8 s');
  const said = await agent.call('talk', { wait: 5 });
  assert.match(said, /about the file red, from 5 s to 8 s of it: Open the film with this/);
  assert.match(said, /its first picture, the middle and the last[^]*\[image\]/);
  const id = Number(/REQUEST (\d+)/.exec(said)![1]);
  await agent.call('talk', { done: id, say: 'It opens the film' });
  // Its words lead back to the part.
  await film();
  await app.until('it is done', () => document.querySelector('.request[data-state="done"]'));
  await window.click('.request .where');
  await app.until('red is open', () => document.querySelector('.part-length')?.textContent === '0:03.000');
  await tab('Files');
});

test('files the film does not use can be taken out, others not', async () => {
  const { app, window, agent } = room;
  const count = () => window.evaluate(() => document.querySelectorAll('.tile').length);
  const { x, y } = await app.spot(tile('red'), 0.5, 0.3);
  await window.mouse.click(x, y);
  await press('Delete');
  await app.shows('The film uses red');
  assert.equal(await count(), 5);
  const tune = await app.spot(tile('tune'), 0.5, 0.3);
  await window.mouse.click(tune.x, tune.y);
  await press('Delete');
  await app.until('it is gone', () => document.querySelectorAll('.tile').length === 4);
  assert.doesNotMatch(await agent.call('media', {}), /media\/tune/);
  await app.chord('Control', 'z');
  await app.until('it is back', () => document.querySelectorAll('.tile').length === 5);
});

test('files from outside go where they are dropped, whole folders too', async () => {
  const { app, window, becomes, but, perSecond, saved, undo } = room;
  const folder = join(app.dir, 'more');
  mkdirSync(join(folder, 'inside'), { recursive: true });
  await Promise.all(['one', 'inside/two'].map((name, i) => run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${i ? 'yellow' : 'purple'}:s=320x180:r=30:d=1`, '-pix_fmt', 'yuv420p', join(folder, `${name}.mp4`)])));
  const client = await window.createCDPSession();
  const drop = async (paths: string[], { x, y }: { x: number; y: number }) => {
    const data = { items: [], files: paths, dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'dragOver', 'drop'] as const) await client.send('Input.dispatchDragEvent', { type, x, y, data });
  };
  // Onto a track, at the time under the pointer. It meets what is near.
  const lane = await app.spot('[data-track="V2"] .lane', 0, 0.5);
  const start = await window.evaluate(() => Number(getComputedStyle(document.querySelector('.tracks')!).getPropertyValue('--from')));
  await drop([join(folder, 'one.mp4')], { x: lane.x + (2.02 - start / 1000) * (await perSecond()), y: lane.y });
  await becomes(but({ V2: 'one 2–3 | blue 7–8 @1' }));
  await undo();
  await app.chord('Control', 'z'); // the file as well
  await app.until('the file is gone again', () => document.querySelectorAll('.tile').length === 5);
  // Onto the list, they are only taken in: a whole folder is one step.
  await drop([folder], await app.spot('.files .tiles', 0.5, 0.9));
  await app.until('both are there', () => document.querySelectorAll('.tile').length === 7);
  assert.equal(written(saved()), START);
  await app.chord('Control', 'z');
  await app.until('both are gone in one step', () => document.querySelectorAll('.tile').length === 5);
});

test('nothing went wrong in the window', () => assert.deepEqual(room.app.problems, []));
