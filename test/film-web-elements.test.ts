import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { newFilm, type Film } from '../src/film/format.ts';
import { Camera } from '../src/film/host/camera.ts';
import { Pages } from '../src/film/host/pages.ts';
import { LocalServer } from '../src/film/host/server.ts';
import { readFilm } from '../src/film/project.ts';

const [W, H] = [160, 90];
const folder = mkdtempSync(join(tmpdir(), 'jatraa-parts-'));
let server: LocalServer;
let camera: Camera;
let pages: Pages;
before(async () => { server = await LocalServer.start(); pages = new Pages(server, folder); camera = await Camera.open(server); });
after(async () => { await camera.close(); await pages.close(); server.close(); rmSync(folder, { recursive: true, force: true }); });

type Pixel = [number, number, number, number];
const film = (layers: object[], more: Partial<Film> = {}): Film => readFilm({ ...newFilm('test', { width: W, height: H, background: '#000000', length: 4000 }), layers, ...more });
async function frame(layers: object[], T = 0, more: Partial<Film> = {}, params: object = {}): Promise<Buffer> {
  await camera.load(film(layers, more));
  const { body } = await camera.ask('frame', { T, scale: 1, pixels: 'rgba', bare: false, ...params });
  assert.deepEqual((await camera.json<{ problems: object }>('problems')).problems, {});
  return body;
}
/** A way to read a picture's pixels, as red,green,blue. */
const look = async (...args: Parameters<typeof frame>) => { const body = await frame(...args); return (x: number, y: number) => [...body.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)].join(','); };
const page = (html: string, layers: object[] = [], more: object = {}) => ({ id: 'page', type: 'web', html, ...(layers.length && { layers }), ...more });
const element = (id: string, select: string, more: object = {}) => ({ id, type: 'element', select, ...more });
/** How far two pictures are apart at most, and how many of their numbers are apart at all. */
const apart = (a: Buffer, b: Buffer) => { let [most, many] = [0, 0]; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i]! - b[i]!); most = Math.max(most, d); if (d) many++; } return { most, many }; };
const [RED, GREEN, BLUE, WHITE, BLACK] = ['255,0,0', '0,255,0', '0,0,255', '255,255,255', '0,0,0'];
/** Three squares in a row: at 10, 50 and 90, 20 wide and high. */
const three = `<style>body{margin:0;background:#fff}b{position:absolute;top:10px;width:20px;height:20px;background:#f00}</style>${[10, 50, 90].map((x) => `<b style="left:${x}px"></b>`).join('')}`;

test('an element that the film leaves alone looks as if it were not named, and so does one that was lifted out and put back', async () => {
  // Shadows, see-through colours, rounded corners and small text, over each other: this is where it would show.
  const html = `<style>body{margin:0;height:90px;background:linear-gradient(#fde,#9bd);font:11px/1.3 Inter,sans-serif}.c{position:absolute;left:20px;top:15px;width:70px;height:40px;padding:6px;border-radius:8px;background:rgba(255,255,255,.7);box-shadow:0 4px 12px rgba(0,0,60,.4)}.d{left:70px;top:35px}</style>
    <div class="c">Half through</div><div class="c d">And over it</div>`;
  const plain = await frame([page(html)]);
  assert.deepEqual(apart(plain, await frame([page(html, [element('cards', '.c')])])), { most: 0, many: 0 });
  // Nobody sees this opacity, but it is enough to draw it apart from the page.
  const lifted = await frame([page(html, [element('cards', '.c', { opacity: 0.99985 })])]);
  let far = 0;
  for (let i = 0; i < plain.length; i++) if (Math.abs(plain[i]! - lifted[i]!) > 3) far++;
  // The browser smooths round corners a little differently from one place on its canvas to another.
  assert.ok(apart(plain, lifted).many > 0 && far < 250, `${far} are apart: ${JSON.stringify(apart(plain, lifted))}`);
  // The same with a movement that has come to its end.
  assert.deepEqual(apart(plain, await frame([page(html, [element('cards', '.c', { units: [{ by: 'match', from: { y: 40, opacity: 0 }, length: 300 }] })])], 2000)), { most: 0, many: 0 });
});

test('elements move from where the page has them, one after another, and leave no trace there', async () => {
  const moved = await look([page(three, [element('all', 'b', { y: 40 })])]);
  assert.deepEqual([[20, 20], [60, 20], [100, 20], [20, 60], [60, 60], [100, 60]].map(([x, y]) => moved(x!, y!)), [WHITE, WHITE, WHITE, RED, RED, RED]);
  // At 250 ms the first has arrived, the second is on its way, the third has not begun.
  const layer = page(three, [element('all', 'b', { units: [{ by: 'match', from: { y: 50 }, step: 200, length: 200, ease: 'linear' }] })]);
  const step = await look([layer], 300, {}, { samples: 1 });
  assert.deepEqual([[20, 20], [60, 20], [60, 45], [100, 20], [100, 70]].map(([x, y]) => step(x!, y!)), [RED, WHITE, RED, WHITE, RED]);
  // A rule knows which of them it is for, and how many there are.
  const ruled = await look([page(three, [element('all', 'b', { y: { expr: 'i * 60 / (n - 1)' } })])]);
  assert.deepEqual([[20, 20], [60, 50], [100, 80]].map(([x, y]) => ruled(x!, y!)), [RED, RED, RED]);
});

test('an element turns and grows around its own middle, in depth as well', async () => {
  const turned = await look([page(three, [element('second', 'b:nth-of-type(2)', { rotation: 45, scale: 2 })])]);
  // A square of 20, twice as large and on its tip, reaches 28 to every side of 60,20.
  assert.deepEqual([[60, 20], [60, 44], [84, 20], [76, 36], [40, 45]].map(([x, y]) => turned(x!, y!)), [RED, RED, RED, WHITE, WHITE]);
  // Turned by 60 degrees around the upright axis it is half as wide.
  const deep = await look([page(three, [element('second', 'b:nth-of-type(2)', { rotationY: 60, scale: 3 })])]);
  assert.deepEqual([[60, 20], [48, 20], [34, 20], [80, 20]].map(([x, y]) => deep(x!, y!)), [RED, RED, WHITE, WHITE]);
});

test('words of an element arrive one by one, and its box stays', async () => {
  const html = '<body style="margin:0;background:#fff"><div id="t" style="position:absolute;left:10px;top:20px;width:140px;background:#0f0;font:700 24px/30px Inter;color:#00f">ab cd</div>';
  const layer = page(html, [element('t', '#t', { units: [{ by: 'word', from: { opacity: 0 }, step: 1000, length: 1 }] })]);
  const ink = (body: Buffer, from: number, to: number) => { let n = 0; for (let y = 20; y < 50; y++) for (let x = from; x < to; x++) if (body[(y * W + x) * 4 + 2]! > 128) n++; return n; };
  const [plain, first, both] = [await frame([page(html)]), await frame([layer], 500), await frame([layer], 1500)];
  const middle = 45; // between the two words
  assert.ok(ink(plain, 10, middle) > 80 && ink(plain, middle, 150) > 80, `${ink(plain, 10, middle)} ${ink(plain, middle, 150)}`);
  assert.ok(Math.abs(ink(first, 10, middle) - ink(plain, 10, middle)) < 6, 'the first word is there');
  assert.equal(ink(first, middle, 150), 0);
  assert.equal([...first.subarray((25 * W + 140) * 4, (25 * W + 140) * 4 + 3)].join(','), GREEN);
  assert.deepEqual(apart(plain, both), { most: 0, many: 0 });
});

test('what lies in a moved element goes with it: other elements, and layers that were put there', async () => {
  const html = '<body style="margin:0;background:#fff"><div id="card" style="position:absolute;left:10px;top:10px;width:60px;height:60px;background:#f00"><i id="dot" style="position:absolute;left:10px;top:10px;width:10px;height:10px;background:#00f"></i></div>';
  const goes = await look([page(html, [element('dot', '#dot', { y: 30 }), element('card', '#card', { x: 70 })])]);
  assert.deepEqual([[25, 25], [95, 25], [95, 55], [90, 25]].map(([x, y]) => goes(x!, y!)), [WHITE, RED, BLUE, RED]);
  const glued = await look([page(html, [element('card', '#card', { x: 70, layers: [{ id: 'badge', type: 'shape', width: 10, height: 10, fill: '#00ff00', pin: 'top-right' }] })])]);
  assert.deepEqual([[134, 15], [120, 15], [64, 15]].map(([x, y]) => glued(x!, y!)), [GREEN, RED, WHITE]);
  // A layer on an element at rest does not need it to be lifted. One on the page itself counts from the page's middle.
  const resting = await look([page(html, [element('card', '#card', { layers: [{ id: 'badge', type: 'shape', width: 10, height: 10, fill: '#00ff00', pin: 'top-right' }] }), { id: 'free', type: 'shape', width: 10, height: 10, x: 40, fill: '#000000' }])]);
  assert.deepEqual([[64, 15], [25, 25], [120, 45]].map(([x, y]) => resting(x!, y!)), [GREEN, BLUE, BLACK]);
});

test('an element can stay in its page while it moves, and then the page’s own edges cut it', async () => {
  const html = '<body style="margin:0;background:#fff"><div style="position:absolute;left:10px;top:10px;width:40px;height:40px;overflow:hidden;background:#00f"><b id="b" style="position:absolute;left:10px;top:10px;width:20px;height:20px;background:#f00"></b></div>';
  const inside = await look([page(html, [element('b', '#b', { x: 20, lift: false })])]);
  assert.deepEqual([[25, 30], [45, 30], [55, 30]].map(([x, y]) => inside(x!, y!)), [BLUE, RED, WHITE]);
  const out = await look([page(html, [element('b', '#b', { x: 20 })])]);
  assert.deepEqual([[25, 30], [45, 30], [55, 30]].map(([x, y]) => out(x!, y!)), [BLUE, RED, RED]);
  // Turned and grown inside the page it looks the same as when it is lifted.
  const free = '<body style="margin:0;background:#fff"><b id="b" style="position:absolute;left:60px;top:30px;width:30px;height:20px;background:#f00;transform:rotate(20deg) translateX(5px)"></b>';
  const how = { x: 10, y: -5, rotation: 30, scaleX: 1.5, scaleY: 0.7 };
  const [a, b] = [await frame([page(free, [element('b', '#b', { ...how, lift: false })])]), await frame([page(free, [element('b', '#b', how)])])];
  let far = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i + 1]! - b[i + 1]!) > 90) far++;
  assert.ok(far < 6, `${far} pixels are somewhere else`);
});

test('the film writes words and styles, and the page lays itself out anew', async () => {
  const html = '<style>body{margin:0;background:#fff}#a{height:10px;background:#f00}#b{height:20px;background:#00f}</style><div id="a"></div><div id="b"></div>';
  const taller = page(html, [element('a', '#a', { style: { height: [[0, 10, 'linear'], [1000, 50, 'linear']], background: '$tint' } })]);
  const half = await look([taller], 500, { values: { tint: '#00ff00' } });
  assert.deepEqual([5, 28, 32, 48, 52].map((y) => half(80, y)), [GREEN, GREEN, BLUE, BLUE, WHITE]);
  // A number that counts is a text of the page, and what stands beside it moves away.
  const count = '<body style="margin:0;background:#fff;font:700 20px/30px Inter"><span id="n">1</span><i style="display:inline-block;width:10px;height:10px;background:#f00"></i>';
  const edge = async (value: number) => { const at = await look([page(count, [element('n', '#n', { text: '{value}', value })])]); for (let x = 0; x < W; x++) if (at(x, 15) === RED || at(x, 18) === RED) return x; return -1; };
  const [one, many] = [await edge(1), await edge(10000)];
  assert.ok(one > 5 && many > one + 35, `${one} and ${many}`);
});

test('an element’s animations can run by a time of their own', async () => {
  const html = '<style>body{margin:0;background:#fff}b{position:absolute;width:20px;height:20px;background:#f00;animation:go 1s linear both}@keyframes go{to{transform:translateX(100px)}}#two{top:40px}</style><b id="one"></b><b id="two"></b>';
  const at = await look([page(html, [element('two', '#two', { speed: 0.5 })])], 800);
  assert.deepEqual([[82, 10], [78, 10], [42, 50], [38, 50], [62, 50]].map(([x, y]) => at(x!, y!)), [RED, WHITE, RED, WHITE, WHITE]);
  // Back and forth along a clock, while the rest of the page goes on.
  const back = await look([page(html, [element('two', '#two', { clock: [[0, 1000, 'linear'], [1000, 0, 'linear']] })])], 800);
  assert.deepEqual([[82, 10], [22, 50], [38, 50], [42, 50]].map(([x, y]) => back(x!, y!)), [RED, RED, RED, WHITE]);
});

test('a hidden element is gone from the page, and one can cut out another layer', async () => {
  const gone = await look([page(three, [element('second', 'b:nth-of-type(2)', { hidden: true })])]);
  assert.deepEqual([20, 60, 100].map((x) => gone(x, 20)), [RED, WHITE, RED]);
  const cut = await look([page(three, [element('second', 'b:nth-of-type(2)'), { id: 'wash', type: 'shape', width: W, height: H, fill: '#0000ff', matte: 'second' }])]);
  assert.deepEqual([20, 60, 100, 130].map((x) => cut(x, 20)), [RED, BLUE, RED, WHITE]);
});

test('rules follow an element wherever the page has it', async () => {
  const html = '<style>body{margin:0;background:#fff}#a{position:absolute;left:0;top:10px;width:20px;height:20px;background:#f00;animation:go 1s linear both}@keyframes go{to{left:100px}}</style><div id="a"></div>';
  const mark = { id: 'mark', type: 'shape', width: 6, height: 6, fill: '#0000ff', x: { expr: 'a.right + 10' }, y: { expr: 'a.top + 10' } };
  const at = await look([page(html, [element('a', '#a'), mark])], 500);
  assert.deepEqual([[60, 20], [80, 20], [74, 20], [86, 20]].map(([x, y]) => at(x!, y!)), [RED, BLUE, WHITE, WHITE]);
});

test('elements have effects, blend with what is behind them and are blurred as they move', async () => {
  const tinted = await look([page(three, [element('second', 'b:nth-of-type(2)', { effects: [{ type: 'fill', color: '#00ff00' }] })])]);
  assert.deepEqual([20, 60, 100].map((x) => tinted(x, 20)), [RED, GREEN, RED]);
  const multiplied = await look([page(three.replace('background:#fff', 'background:#0f0'), [element('second', 'b:nth-of-type(2)', { blend: 'multiply' })])]);
  assert.deepEqual([multiplied(20, 20), multiplied(60, 20)], [RED, BLACK]);
  const layer = page(three, [element('second', 'b:nth-of-type(2)', { x: [[0, -40, 'linear'], [1000, 1160, 'linear']] })]);
  const streak = await frame([layer], 1000 / 30);
  const row = Array.from({ length: W }, (_, x) => streak[(20 * W + x) * 4 + 1]!);
  assert.ok(row.filter((g) => g > 20 && g < 240).length > 12, `it is not blurred: ${row.join(' ')}`);
});

test('a camera that comes close finds sharp elements, also far out in the page', async () => {
  const html = '<body style="margin:0;background:#fff"><b style="position:absolute;left:140px;top:70px;width:10px;height:10px;background:linear-gradient(90deg,#000 50%,#f00 50%)"></b>';
  const layers = [page(html, [element('far', 'b', { rotation: 0.001 })]), { id: 'cam', type: 'camera', x: 65, y: 30, zoom: 12 }];
  for (const T of [0, 40, 80, 120, 160]) {
    const at = await look(layers, T);
    assert.deepEqual([30, 75, 85, 130, 150].map((x) => at(x, 45)), [BLACK, BLACK, RED, RED, WHITE], `at ${T}`);
  }
});
