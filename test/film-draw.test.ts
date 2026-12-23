import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { EFFECTS, newFilm, type Film, type Layer } from '../src/film/format.ts';
import { Camera } from '../src/film/host/camera.ts';
import { LocalServer } from '../src/film/host/server.ts';

let server: LocalServer;
let camera: Camera;
before(async () => { server = await LocalServer.start(); camera = await Camera.open(server); });
after(async () => { await camera.close(); server.close(); });

const [W, H] = [160, 90];
/** The picture at a moment, and a way to read its pixels. */
async function look(layers: Layer[], T = 0, more: Partial<Film> = {}, params: object = {}) {
  await camera.load(newFilm('test', { width: W, height: H, background: '#000000', layers, ...more }));
  const { body } = await camera.ask('frame', { T, scale: 1, pixels: 'rgba', bare: false, ...params });
  assert.equal(body.length, W * H * 4);
  return (x: number, y: number) => [...body.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)] as [number, number, number, number];
}
const box = (id: string, fill: unknown, more: Partial<Layer> = {}): Layer => ({ id, type: 'shape', width: W, height: H, fill, ...more });
const near = (got: number, want: number, within = 1) => assert.ok(Math.abs(got - want) <= within, `${got} is not ${want}`);

test('half transparent white over black gives the light of half as many lamps', async () => {
  const at = await look([box('black', '#000000'), box('white', '#ffffff', { opacity: 0.5 })]);
  near(at(80, 45)[0], 188);
});

test('flat colours come out exactly as written, without noise', async () => {
  const at = await look([box('a', '#e2472b')]);
  const seen = new Set<string>();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) seen.add(at(x, y).join());
  assert.deepEqual([...seen], ['226,71,43,255']);
});

test('edges cover part of a pixel, and shapes sit where they should', async () => {
  const at = await look([box('bar', '#ffffff', { width: 20, height: 10, x: 0.5 })]);
  assert.deepEqual([at(69, 45)[0], at(71, 45)[0], at(89, 45)[0], at(91, 45)[0]], [0, 255, 255, 0]);
  near(at(70, 45)[0], 188, 2); // half covered on the left
  near(at(90, 45)[0], 188, 2); // and on the right
});

test('blend modes, mattes and adjustment layers', async () => {
  const multiply = await look([box('a', '#808080'), box('b', '#ff0000', { blend: 'multiply' })]);
  assert.deepEqual(multiply(10, 10).slice(0, 3).map((v) => Math.round(v / 4)), [32, 0, 0]);
  const matte = await look([box('hole', '#ffffff', { shape: 'ellipse', width: 40, height: 40 }), box('red', '#ff0000', { matte: 'hole' })]);
  assert.deepEqual([matte(80, 45)[0], matte(10, 10)[0]], [255, 0]);
  const inverted = await look([box('hole', '#ffffff', { shape: 'ellipse', width: 40, height: 40 }), box('red', '#ff0000', { matte: 'hole', matteBy: 'alpha-inverted' })]);
  assert.deepEqual([inverted(80, 45)[0], inverted(10, 10)[0]], [0, 255]);
  const graded = await look([box('a', '#808080'), { id: 'grey', type: 'adjust', effects: [{ type: 'grade', exposure: 1 }] }]);
  near(graded(80, 45)[0], 176, 2); // twice the light
});

test('fast things blur along their way by half the frame', async () => {
  const at = await look([box('ball', '#ffffff', { width: 10, height: 40, x: { keys: [{ t: 0, v: -60 }, { t: 100, v: 60, ease: 'linear' }] } })], 50, { fps: 25 });
  // 48 px in a frame, 24 px while the shutter is open: 10 of 34 px are lit at any moment.
  near(at(80, 45)[0], 175, 8);
  assert.equal(at(50, 45)[0], 0);
  const sharp = await look([box('ball', '#ffffff', { width: 10, height: 40, motionBlur: false, x: { keys: [{ t: 0, v: -60 }, { t: 100, v: 60, ease: 'linear' }] } })], 50, { fps: 25 });
  assert.equal(sharp(80, 45)[0], 255);
});

test('text is drawn with the fonts that come along, whole or in parts', async () => {
  const text = (units?: Layer['units']): Layer => ({ id: 't', type: 'text', text: 'HI', font: 'Anton', size: 80, fill: '#ffffff', ...(units ? { units } : {}) });
  const ink = (at: Awaited<ReturnType<typeof look>>) => { let sum = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) sum += at(x, y)[0] / 255; return sum; };
  const whole = ink(await look([text()]));
  const parts = ink(await look([text([{ by: 'glyph', from: { opacity: 0 }, length: 10, step: 0 }])], 500));
  assert.ok(whole > 1000, `there is ink: ${whole}`);
  near(parts, whole, whole * 0.02);
});

test('every effect draws something', async () => {
  const layers = Object.keys(EFFECTS).filter((e) => e !== 'lut').map((type, i): Layer => box(`e${i}`, { gradient: 'linear', angle: 30, stops: [[0, '#2040ff'], [1, '#ffd080']] }, { width: 60, height: 40, effects: [{ type }], hidden: false, at: i * 40, length: 40 }));
  await camera.load(newFilm('test', { width: W, height: H, fps: 25, background: '#000000', length: layers.length * 40, layers }));
  for (const [i, layer] of layers.entries()) {
    const { body } = await camera.ask('frame', { T: i * 40, scale: 1, samples: 1, pixels: 'rgba', bare: false });
    let light = 0;
    for (let k = 0; k < body.length; k += 4) light += body[k]! + body[k + 1]! + body[k + 2]!;
    assert.ok(light > 10_000, `${layer.effects![0]!.type} leaves nothing`);
  }
});

test('layers written in GLSL get their own values, and mistakes name the line', async () => {
  const at = await look([{ id: 's', type: 'shader', code: 'vec4 paint(vec2 p, vec2 uv, float t) { return vec4(ink * step(0.5, uv.x) * bright, 1.0); }', values: { ink: '#00ff00', bright: { keys: [{ t: 0, v: 0 }, { t: 100, v: 1, ease: 'linear' }] } } }], 100);
  assert.deepEqual([at(10, 45).slice(0, 3), at(150, 45).slice(0, 3)], [[0, 0, 0], [0, 255, 0]]);
  await look([{ id: 's', type: 'shader', code: 'vec4 paint(vec2 p, vec2 uv, float t) {\n  return vec4(nope);\n}' }]);
  const { problems } = await camera.json<{ problems: Record<string, string> }>('problems');
  assert.match(problems['s.code']!, /nope/);
});

test('video bytes use the narrow range of BT.709', async () => {
  await camera.load(newFilm('test', { width: W, height: H, background: '#ffffff', layers: [box('red', '#ff0000', { width: W / 2, pin: 'left' })] }));
  const eight = (await camera.ask('frame', { T: 0, scale: 1, pixels: 'yuv420p' })).body;
  assert.equal(eight.length, W * H * 1.5);
  near(eight[W * 10 + 10]!, 62.6);
  assert.equal(eight[W * 10 + 150], 235);
  assert.deepEqual([eight[W * H + 5], eight[W * H + 75], eight[W * H * 1.25 + 5], eight[W * H * 1.25 + 75]].map((v) => Math.round(v! / 2) * 2), [102, 128, 240, 128]);
  const ten = (await camera.ask('frame', { T: 0, scale: 1, pixels: 'yuv420p10le' })).body;
  assert.equal(ten.length, W * H * 3);
  assert.equal(ten.readUInt16LE((W * 10 + 150) * 2), 940);
});
