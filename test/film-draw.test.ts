import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { formatColor, parseColor, toEncoded, toLinear, type Rgba } from '../src/film/color.ts';
import { EFFECTS, newFilm, type Effect, type Film, type Layer } from '../src/film/format.ts';
import { applyGrade, readGrade } from '../src/film/grade.ts';
import { Camera } from '../src/film/host/camera.ts';
import { LocalServer } from '../src/film/host/server.ts';

let server: LocalServer;
let camera: Camera;
before(async () => { server = await LocalServer.start(); camera = await Camera.open(server); });
after(async () => { await camera.close(); server.close(); });

type Rgb = [number, number, number];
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

test('a grade on the graphics card gives the colours it gives in numbers, with every kind of curve', async () => {
  const colours: Rgb[] = [[0.8, 0.3, 0.1], [0.1, 0.4, 0.9], [0.45, 0.62, 0.2], [0.5, 0.5, 0.5], [0.95, 0.85, 0.7], [0.05, 0.08, 0.03]];
  const grades: Array<Record<string, unknown>> = [
    { curveAll: [[0, 0.04], [0.25, 0.15], [0.75, 0.85], [1, 0.98]] }, { curveRed: [[0, 0], [0.5, 0.6], [1, 1]], curveBlue: [[0, 0.1], [1, 0.8]] },
    { curveHueHue: [[29, 0], [55, 30], [105, 0]] }, { curveHueSat: [[264, 0.2], [55, 1.6]] }, { curveHueLight: [[145, 0.1]] }, { curveLightSat: [[0, 0], [0.6, 1.5], [1, 0]], curveSatSat: [[0, 2], [1, 0.5]] },
    { exposure: 0.4, contrast: 1.2, curve: [[0, 0], [0.5, 0.6], [1, 1]], shadowsHue: 220, shadowsColor: 0.4, curveGreen: [[0, 0], [0.4, 0.3], [1, 1]], curveHueSat: [[29, 0.5]], redSat: 1.3, saturation: 0.8 },
  ];
  for (const grade of grades) {
    const at = await look(colours.map((c, i): Layer => ({ id: `c${i}`, type: 'shape', width: 20, height: 90, x: -70 + i * 26, fill: formatColor([...c.map(toLinear), 1] as Rgba) })).concat({ id: 'over', type: 'adjust', effects: [{ type: 'grade', ...grade } as Effect] }));
    for (const [i, c] of colours.entries()) {
      const want = applyGrade((parseColor(formatColor([...c.map(toLinear), 1] as Rgba))!).slice(0, 3) as Rgb, readGrade(grade)).map((v) => Math.round(255 * Math.max(0, Math.min(1, toEncoded(Math.max(0, v))))));
      const got = at(10 + i * 26, 45).slice(0, 3);
      assert.ok(got.every((v, k) => Math.abs(v - want[k]!) <= 1), `${JSON.stringify(grade)}: ${c} became ${got}, not ${want}`);
    }
  }
});

test('an effect works only inside its shape, only on the colour that was picked, and only so much', async () => {
  /** The ordered noise that hides steps may move a value by one. */
  const same = (got: number[], want: number[], why?: string) => assert.ok(got.every((v, i) => Math.abs(v - want[i]!) <= 1), `${why ?? ''}: ${got} is not ${want}`);
  const grey = box('grey', '#808080');
  const darker = async (more: object, ...layers: Layer[]) => look([...(layers.length ? layers : [grey]), { id: 'over', type: 'adjust', effects: [{ type: 'grade', exposure: -2, ...more } as Effect] }]);
  const [full, dark] = [128, (await darker({}))(80, 45)[0]];
  assert.ok(dark < 75);
  let at = await darker({ mask: 'ellipse', maskWidth: 60, maskHeight: 40, maskX: 20, maskSoftness: 0 });
  same([at(100, 45)[0], at(127, 45)[0], at(100, 27)[0], at(74, 60)[0], at(66, 45)[0], at(133, 45)[0]], [dark, dark, dark, full, full, full]);
  at = await darker({ mask: 'rect', maskWidth: 80, maskHeight: 20, maskRotation: 90, maskSoftness: 0, maskInvert: true });
  same([at(80, 10)[0], at(80, 80)[0], at(95, 45)[0], at(40, 45)[0]], [full, full, dark, dark], 'turned, and the other way round');
  at = await darker({ mask: 'line', maskY: -10, maskSoftness: 20 });
  same([at(80, 10)[0], at(80, 60)[0]], [dark, full], 'above the line');
  assert.ok(at(80, 35)[0] > dark + 10 && at(80, 35)[0] < full - 10, 'with a gradual edge');
  at = await darker({ mask: 'path', maskPath: 'M-20 -20 L20 -20 L20 20 L-20 20 Z', maskX: 30, maskScale: 0.5, maskSoftness: 0 });
  same([at(110, 45)[0], at(102, 38)[0], at(97, 45)[0], at(124, 45)[0]], [dark, dark, full, full], 'a drawn shape, moved and half as large');
  near((await darker({ mix: 0.5 }))(80, 45)[0], 101, 3); // half the light between them
  // Sky and skin: only the one like the colour changes.
  const two = [box('sky', '#5b9bd5', { width: 80, x: -40 }), box('skin', '#c98f6b', { width: 80, x: 40 })];
  const plain = await look(two);
  at = await darker({ pick: '#4f8fd0' }, ...two);
  assert.ok(at(30, 45)[2] < plain(30, 45)[2] - 60);
  same(at(120, 45), plain(120, 45));
  at = await darker({ pick: '#4f8fd0', pickInvert: true }, ...two);
  same(at(30, 45), plain(30, 45));
  assert.ok(at(120, 45)[0] < plain(120, 45)[0] - 60);
  // What it works on can be shown.
  await camera.load(newFilm('test', { width: W, height: H, background: '#000000', layers: [...two, { id: 'over', type: 'adjust', effects: [{ type: 'grade', exposure: -2, pick: '#4f8fd0' }] }] }));
  const { body } = await camera.ask('frame', { T: 0, scale: 1, pixels: 'rgba', bare: false, reveal: 'over.grade' });
  assert.deepEqual([...body.subarray((45 * W + 120) * 4, (45 * W + 120) * 4 + 3)], [118, 118, 118]);
  near(body[(45 * W + 30) * 4 + 2]!, plain(30, 45)[2], 2);
});

test('fast things blur along their way by half the frame', async () => {
  const at = await look([box('ball', '#ffffff', { width: 10, height: 40, x: { keys: [{ t: 0, v: -60 }, { t: 100, v: 60, ease: 'linear' }] } })], 50, { fps: 25 });
  // 48 px in a frame, 24 px while the shutter is open: 10 of 34 px are lit at any moment.
  near(at(80, 45)[0], 175, 8);
  assert.equal(at(50, 45)[0], 0);
  const sharp = await look([box('ball', '#ffffff', { width: 10, height: 40, motionBlur: false, x: { keys: [{ t: 0, v: -60 }, { t: 100, v: 60, ease: 'linear' }] } })], 50, { fps: 25 });
  assert.equal(sharp(80, 45)[0], 255);
});

test('a shape far larger than the frame sits where it should while it glides past, and its many moments share a picture', async () => {
  // A fence of 200 posts, each 100 px wide with a gap as wide.
  const fence = Array.from({ length: 200 }, (_, i) => `M${i * 200} -500h100v1000h-100z`).join('');
  const layers = (motionBlur: boolean, more: Partial<Layer> = {}): Layer[] => [{ id: 'fence', type: 'shape', shape: 'path', path: fence, fill: '#ffffff', motionBlur, x: { keys: [{ t: 0, v: -10000 }, { t: 2000, v: -14000, ease: 'linear' }] }, ...more }];
  for (const T of [0, 40, 520, 1960]) {
    const at = await look(layers(false), T, { fps: 25 });
    for (const x of [3, 41, 79, 118, 157]) { const post = ((x + 0.5 - W / 2 + 10000 + 2 * T) % 200) - 100; if (Math.abs(post) > 2 && Math.abs(post) < 98) assert.equal(at(x, 45)[0], post < 0 ? 255 : 0, `at ${T} ms, ${x}`); }
  }
  // With an outline there are two pictures in one, and both have their colour.
  const lined = await look(layers(false, { stroke: '#00ff00', strokeWidth: 20 }), 0, { fps: 25 });
  assert.deepEqual([lined(105, 45), lined(82, 45)], [[255, 255, 255, 255], [0, 255, 0, 255]]);
  // 40 px while the shutter is open: every frame is made of many moments, but the card is not filled with a picture for each.
  await camera.ask('rest');
  await camera.load(newFilm('test', { width: W, height: H, fps: 25, background: '#000000', layers: layers(true), shutter: { angle: 180 } }));
  for (let T = 0; T < 1000; T += 40) await camera.ask('frame', { T, scale: 1, samples: 48, pixels: 'rgba', bare: false });
  const { held } = await camera.json<{ held: number }>('about');
  assert.ok(held > 0 && held < 60, `${held} MB for 25 frames`);
  await camera.ask('rest');
  assert.equal((await camera.json<{ held: number }>('about')).held, 0, 'with nothing to do it gives everything back');
  assert.equal((await look(layers(false), 40, { fps: 25 }))(3, 45)[0], ((3.5 - W / 2 + 10080) % 200) < 100 ? 255 : 0, 'and draws again when asked');
});

test('a line that is being drawn is as long as it says, sharp and blurred', async () => {
  const line = (trimEnd: unknown): Layer => ({ id: 'line', type: 'shape', shape: 'path', path: 'M-60 0H60', fill: '#00000000', stroke: '#ffffff', strokeWidth: 10, cap: 'butt', trimEnd } as Layer);
  const long = async (trimEnd: unknown, T: number, params: object) => { const at = await look([line(trimEnd)], T, { fps: 25 }, params); let sum = 0; for (let x = 0; x < W; x++) sum += (at(x, 45)[0] / 255) ** 2.2; return sum; };
  for (const share of [0.1, 0.37, 0.5001, 0.93, 1]) near(await long(share, 0, { samples: 1 }), share * 120, 0.6);
  // It grows by 24 px in a frame, so by 12 px while the shutter is open, and is seen half as long on the way.
  const grows = { keys: [{ t: 0, v: 0 }, { t: 200, v: 1, ease: 'linear' }] };
  near(await long(grows, 80, {}), 48, 0.8);
});

test('a streak fades out towards its ends', async () => {
  const at = await look([box('bar', '#ffffff', { width: 6, height: 60, effects: [{ type: 'streak', length: 120 }] })]);
  const row = Array.from({ length: 78 }, (_, i) => at(80 + i, 45)[0]);
  assert.ok(row[0]! > 40 && row.at(-1)! < 12, row.join(' '));
  assert.ok(row.every((v, i) => !i || v <= row[i - 1]! + 1), `it never grows again: ${row.join(' ')}`);
  assert.ok(Math.max(...row.slice(4).map((v, i) => row[i + 3]! - v)) < 26, `no hard end: ${row.join(' ')}`);
});

test('on the first frame after a cut nothing of the old shot is left, however fast it moved', async () => {
  const moving = (id: string, fill: string, at: number): Layer => box(id, fill, { at, length: 400, width: 40, x: { keys: [{ t: 0, v: -60 }, { t: 400, v: 60, ease: 'linear' }] } });
  const track: Layer = { id: 'V1', type: 'group', track: 'picture', layers: [moving('red', '#ff0000', 0), moving('green', '#00ff00', 400)] };
  for (const [T, lit, dark] of [[360, 0, 1], [400, 1, 0]] as const) {
    const at = await look([track], T, { fps: 25 });
    let [most, other] = [0, 0];
    for (let x = 0; x < W; x++) { most = Math.max(most, at(x, 45)[lit]!); other = Math.max(other, at(x, 45)[dark]!); }
    assert.ok(most > 200 && other === 0, `at ${T} ms: ${most} of its own, ${other} of the other`);
  }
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
