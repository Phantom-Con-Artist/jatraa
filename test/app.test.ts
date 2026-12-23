import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openApp, root } from './window.ts';

/** Looking into web pages, in the real app. */

let app: Awaited<ReturnType<typeof openApp>>;
let window: typeof app.window;
const { until, shows, press, drag } = {
  until: (...args: Parameters<typeof app.until>) => app.until(...args), shows: (text: string) => app.shows(text), press: (name: string) => app.press(name), drag: (selector: string, dx: number) => app.drag(selector, dx),
};
const filmed = () => until('the page is filmed', () => document.querySelector('.timeline[data-filmed]'));
const choose = (label: string) => window.evaluate((l) => [...document.querySelectorAll<HTMLElement>('.label')].find((b) => b.title === l)!.click(), label);

before(async () => {
  app = await openApp(join(root, 'test/pages/three.html'));
  ({ window } = app);
  await window.setViewport({ width: 1300, height: 850 });
  await filmed();
});
after(() => app?.close());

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

  const { call, leave } = await app.join('claude-code', 'pages');
  t.after(leave);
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
  const again = app.start(join(root, 'test/pages/click.html'));
  assert.equal(await new Promise((done) => again.once('exit', done)), 0);
  await until('the other page', () => document.querySelector<HTMLInputElement>('#address')!.value.endsWith('/click.html'));
  await filmed();
});

test('nothing went wrong in the window along the way', () => assert.deepEqual(app.problems, []));
