import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import type { Effect, Film, Layer } from '../src/film/format.ts';
import { walk } from '../src/film/format.ts';
import { openCuttingRoom } from './cutting-room.ts';

/** Colour by hand in the real app: scopes, wheels, curves, shapes on the picture, and colours taken from it. */

let room: Awaited<ReturnType<typeof openCuttingRoom>>;
let start = '';
before(async () => {
  room = await openCuttingRoom();
  start = JSON.stringify(room.saved().layers);
  await tab('Colour');
});
/** Everything a test has done can be undone. */
afterEach(async () => {
  await room.nothing();
  await wait(300);
  const now = () => { try { return JSON.stringify(room.saved().layers); } catch { return ''; } };
  for (let steps = 0; steps < 20 && now() !== start; steps++) { const was = now(); await room.app.chord('Control', 'z'); for (let tries = 0; tries < 40 && ['', was].includes(now()); tries++) await wait(50); }
  assert.equal(now(), start);
});
after(async () => { await room?.close(); });

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const click = (selector: string, text?: string) => room.window.evaluate((s, t) => { const one = [...document.querySelectorAll<HTMLElement>(s)].find((e) => !t || e.textContent!.startsWith(t)); if (!one) throw new Error(`There is no ${s} ${t ?? ''}`); one.scrollIntoView({ block: 'center' }); one.click(); }, selector, text);
const tab = (name: string) => click('.tabs [role=tab]', name);
const see = async (selector: string) => { await room.window.waitForSelector(selector, { timeout: 5000 }); await room.window.evaluate((s) => document.querySelector(s)!.scrollIntoView({ block: 'center' }), selector); };
const layer = (film: Film, id: string): Layer => [...walk(film.layers)].find(({ layer: l }) => l.id === id)!.layer;
const effect = (id: string, type = 'grade'): Effect | undefined => layer(room.saved(), id).effects?.find((e) => (e.id ?? e.type) === type);
/** Waits until something is true of the film on the disk. */
const holds = async (what: string, check: () => unknown) => { for (let tries = 0; tries < 80; tries++) { try { if (check()) return; } catch { /* being written */ } await wait(50); } throw new Error(`Never happened: ${what}\n${JSON.stringify(room.saved().layers)}\n${room.app.problems.join('\n')}`); };
const near = (a: unknown, b: number, within: number) => typeof a === 'number' && Math.abs(a - b) <= within;
/** The size of a film pixel in the preview. */
const zoom = () => room.window.evaluate(() => document.querySelector('.frame')!.getBoundingClientRect().width / 1920);

test('scopes stand next to the preview and follow it', async () => {
  const { app, window, goTo } = room;
  await goTo(1);
  await room.shown('red');
  const wide = await zoom();
  await window.keyboard.press('w');
  /** The darkest and brightest part of the picture, as the scopes have it. */
  const says = async (light: number) => { let now = ''; for (let tries = 0; tries < 80; tries++) { now = await window.evaluate(() => document.querySelector('.scopes footer')?.textContent ?? ''); if (/^(\d+) – (\d+)/.exec(now)?.slice(1).every((n) => near(Number(n), light, 1))) return; await wait(50); } assert.fail(`The scopes say “${now}” and not ${light}`); };
  await says(21);
  assert.ok((await zoom()) < wide, 'the picture makes room for them');
  /** The brightest pixel in the left, middle and right third of the parade: one third for each channel. */
  const parade = () => window.evaluate(() => { const canvas = document.querySelector<HTMLCanvasElement>('.scopes canvas')!; const { width, height } = canvas; const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, Math.round(height / 3)); return [0, 1, 2].map((third) => { const from = 24 * devicePixelRatio; const each = (width - from) / 3; let best = [0, 0]; for (let y = 24; y < height / 3; y++) { const at = (y * width + Math.round(from + each * (third + 0.5))) * 4; const own = data[at + third]! - (data[at + ((third + 1) % 3)]! + data[at + ((third + 2) % 3)]!) / 2; if (own > best[0]!) best = [own, y]; } return best[1]! / (height / 3); }); });
  const [red, green] = await parade();
  assert.ok(red! < 0.3 && green! > 0.85, `red is high and green is low: ${red}, ${green}`);
  await goTo(5);
  await says(54);
  await click('.scopes .menu .item', 'Waveform');
  await app.until('four of them', () => document.querySelectorAll('.ground-scopes b').length === 4);
  await click('.scopes .menu .item', 'Waveform');
  await window.keyboard.press('w');
  await app.until('they are gone', () => !document.querySelector('.scopes'));
});

test('a wheel pushes colour into the clip under the playhead, also with keys', async () => {
  const { app, window, goTo } = room;
  await goTo(5);
  await app.until('the clip in front is meant', () => document.querySelector('.fold-head')?.textContent?.includes('green'));
  await see('.wheel[data-name="midtones"]');
  await app.drag('.wheel[data-name="midtones"] .disc', 40, 0);
  await holds('blue in the midtones', () => near(effect('green')?.midtonesHue, 248, 5) && near(effect('green')?.midtonesColor, 0.27, 0.06));
  assert.equal(effect('red'), undefined);
  // Small steps from the keyboard count as one.
  const was = effect('green')!.midtonesColor as number;
  await window.focus('.wheel[data-name="midtones"] .disc');
  for (let i = 0; i < 4; i++) await window.keyboard.press('ArrowRight');
  await holds('a little more of it', () => near(effect('green')?.midtonesColor, was + 0.04, 0.002));
  await window.evaluate(() => { const slider = document.querySelector<HTMLInputElement>('.wheel[data-name="midtones"] input[type=range]')!; slider.focus(); });
  await window.keyboard.press('ArrowRight');
  await holds('a little brighter', () => effect('green')?.midtonesLift === 0.005);
  await click('.wheel[data-name="midtones"] .key-button');
  await holds('keys for all of it', () => ['Hue', 'Color', 'Lift'].every((part) => (effect('green')![`midtones${part}`] as { keys: unknown[] }).keys.length === 1));
  await click('.wheel[data-name="midtones"] .key-button');
  const { x, y } = await app.spot('.wheel[data-name="midtones"] .disc');
  await window.mouse.click(x, y, { count: 2 });
  await holds('it is as it was', () => effect('green') && !Object.keys(effect('green')!).some((name) => name.startsWith('midtones')));
});

test('a curve gets points from the hand and from the picture', async () => {
  const { app, window, goTo } = room;
  await goTo(1);
  await see('.curve-field');
  const points = () => window.evaluate(() => document.querySelectorAll('.curve-field circle').length);
  await app.dragFrom(await app.spot('.curve-field > svg', 0.5, 0.5), 0, 20);
  await holds('a point that lies lower', () => { const [, middle] = effect('red')!.curveAll as Array<[number, number]>; return near(middle![0], 0.5, 0.02) && near(middle![1], 0.38, 0.05); });
  assert.equal(await points(), 3);
  await window.evaluate(() => document.querySelector<SVGElement>('.curve-field circle:nth-of-type(2)')!.focus());
  await window.keyboard.press('Delete');
  await holds('no curve any more', () => effect('red')!.curveAll === undefined);

  await click('.curve-pane [role=tab]', 'By hue');
  await click('.curve-pane .choices:nth-of-type(3) [role=tab], .curve-pane [aria-label="Curve"] [role=tab]', 'Strength');
  await click('.curve-field button[aria-label="Take a point from the picture"]');
  await app.dragFrom(await app.spot('.frame'), 0, 60);
  await holds('less of the red that was clicked', () => { const list = effect('red')!.curveHueSat as Array<[number, number]>; return list.length === 3 && near(list.find(([hue]) => near(hue, 29, 1.5))?.[1], 0.5, 0.05) && list.filter(([, y]) => y === 1).length === 2; });
  await window.keyboard.press('Escape');
  await app.until('nothing is taken any more', () => !document.querySelector('.frame[data-taking]'));
  assert.equal(await points(), 3);
  assert.notEqual(await room.colour(), 'red', 'the red is weaker');
});

test('what should be grey is clicked', async () => {
  const { app, window, goTo, agent } = room;
  await agent.call('edit', { edits: [{ add: { id: 'wall', type: 'shape', fill: '#c8b090', at: 9000 } }] });
  await goTo(9.5);
  await window.click('.track > .tree > .name[title="wall"]');
  await click('.button[aria-label="Click on something grey"]');
  const { x, y } = await app.spot('.frame');
  await window.mouse.click(x, y);
  await holds('the wall is cooler', () => near(effect('wall')?.temperature, -105, 3) && near(effect('wall')?.tint, 22, 3));
  await app.until('and looks grey', () => { const canvas = document.querySelector<HTMLCanvasElement>('.frame > canvas')!; const picture = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')!; picture.drawImage(canvas, 0, 0); const [r, g, b] = picture.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data; return Math.abs(r! - g!) < 4 && Math.abs(g! - b!) < 4 && r! > 100; });
});

test('an effect works only inside a shape that is pulled on the frame', async () => {
  const { app, window, goTo, agent } = room;
  await agent.call('edit', { edits: [{ set: 'red', grade: { exposure: -5 } }] });
  await goTo(1);
  await room.shown('black').catch(() => {}); // nearly
  await click('.part-of button', 'Only a part');
  await click('.part-of button[aria-label="In an ellipse"]');
  await holds('an ellipse', () => effect('red')!.mask === 'ellipse');
  await app.until('it can be pulled', () => document.querySelector('.mask [data-mask="1,0"]'));
  const px = await zoom();
  await app.drag('.mask [data-mask="1,0"]', 50, 0);
  await holds('wider on both sides', () => near(effect('red')!.maskWidth, 600 + 100 / px, 8));
  await app.dragFrom(await app.spot('.mask .edge', 0.3, 0.5), 60, 40);
  await holds('it has moved', () => near(effect('red')!.maskX, 60 / px, 4) && near(effect('red')!.maskY, 40 / px, 4));
  assert.equal(layer(room.saved(), 'red').x, undefined, 'the clip itself stays');
  await app.drag('.mask [data-mask="soft"]', 20, 0);
  await holds('a softer edge', () => near(effect('red')!.maskSoftness, 80 + 40 / px, 6));

  // Only what it changes is shown in colour.
  await click('.part-of button[aria-label="Show what it changes"]');
  const at = (across: number, down: number) => window.evaluate(async (u, v) => { await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); const canvas = document.querySelector<HTMLCanvasElement>('.frame > canvas')!; const picture = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')!; picture.drawImage(canvas, 0, 0); return [...picture.getImageData(canvas.width * u, canvas.height * v, 1, 1).data].slice(0, 3); }, across, down);
  await app.until('it is grey outside', () => { const canvas = document.querySelector<HTMLCanvasElement>('.frame > canvas')!; const picture = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')!; picture.drawImage(canvas, 0, 0); const [r, g, b] = picture.getImageData(10, 10, 1, 1).data; return Math.abs(r! - 118) < 3 && Math.abs(g! - 118) < 3 && Math.abs(b! - 118) < 3; });
  assert.ok((await at(0.55, 0.6))[0]! > 200, 'red inside');
  await window.keyboard.press('Escape');
  await app.until('red outside again', () => { const canvas = document.querySelector<HTMLCanvasElement>('.frame > canvas')!; const picture = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')!; picture.drawImage(canvas, 0, 0); const [r, g] = picture.getImageData(10, 10, 1, 1).data; return r! > 200 && g! < 60; });

  // An outline of one's own.
  await click('.part-of button[aria-label="In an outline of your own"]');
  const middle = await app.spot('.frame');
  await window.mouse.move(middle.x + 80, middle.y);
  await window.mouse.down();
  for (let i = 1; i <= 24; i++) { const a = (i / 24) * 2 * Math.PI; await window.mouse.move(middle.x + 80 * Math.cos(a), middle.y + 60 * Math.sin(a)); }
  await window.mouse.up();
  await holds('it works inside the line that was drawn', () => { const { mask, maskPath, maskX, maskY } = effect('red')!; return mask === 'path' && /^M.*C.*Z$/.test(String(maskPath)) && near(maskX, 0, 8) && near(maskY, 0, 8); });
});

test('an effect works only on colours taken from the picture', async () => {
  const { app, window, goTo } = room;
  await goTo(7.5);
  await room.shown('blue');
  await see('.wheel[data-name="overall"]');
  await app.drag('.wheel[data-name="overall"] .disc', 0, -20);
  await holds('a grade', () => effect('blue'));
  await window.evaluate(() => { const head = [...document.querySelectorAll<HTMLElement>('.part-of button')].find((b) => b.textContent!.includes('Only a part'))!; if (head.getAttribute('aria-expanded') !== 'true') head.click(); });
  await click('.part-of button[aria-label="Take the colour from the picture"]');
  await app.shows('Click a colour');
  await app.dragFrom(await app.spot('.frame', 0.4, 0.4), 60, 40);
  await holds('the blue of the clip, narrowly', () => { const { pick, pickHue, pickSat } = effect('blue')!; return /^#0000f[c-f]$/.test(String(pick)) && pickHue === 10 && pickSat === 0.08; });
  await app.until('done with taking', () => !document.querySelector('.frame[data-taking]'));
  await click('.part-of button[aria-label="Work on all colours"]');
  await holds('all colours again', () => !Object.keys(effect('blue')!).some((name) => name.startsWith('pick')));
});

test('a grade goes from clip to clip, and out as a LUT', async () => {
  const { app, window, goTo, pick, nothing } = room;
  await nothing();
  await goTo(5);
  await see('.wheel[data-name="overall"]');
  await app.drag('.wheel[data-name="overall"] .disc', 30, 0);
  await holds('a grade', () => effect('green'));
  await click('.fold-out .menu .item', 'Copy the grade');
  await pick('red3');
  await pick('red', true);
  await click('.fold-out .menu .item', 'Paste it here');
  await holds('both have it', () => ['red', 'red3'].every((id) => effect(id)?.overallColor === effect('green')!.overallColor));
  await nothing();
  await goTo(5);
  await app.until('the green one is meant', () => document.querySelector('.fold-head')?.textContent?.includes('green'));
  await click('.fold-out .menu .item', 'Save as a LUT');
  await app.shows('Saved renders/Cut green.cube');
  const file = join(app.dir, 'films/Cut/renders/Cut green.cube');
  assert.ok(existsSync(file) && /LUT_3D_SIZE 33/.test(readFileSync(file, 'utf8')));
  await click('.fold-out .menu .item', 'The clip before');
  await holds('green takes on the colours of red', () => effect('green', 'match')?.type === 'lut');
  await app.until('the picture turns red', () => { const canvas = document.querySelector<HTMLCanvasElement>('.frame > canvas')!; const picture = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')!; picture.drawImage(canvas, 0, 0); const [r, g] = picture.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data; return r! > g!; });
  await window.keyboard.press('Escape');
});

test('nothing went wrong in the window along the way', () => assert.deepEqual(room.app.problems, []));
