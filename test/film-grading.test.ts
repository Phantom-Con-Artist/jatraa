import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseColor, toEncoded, toLinear, toOklab } from '../src/film/color.ts';
import { lineThrough } from '../src/film/curve.ts';
import { scopesOf, tellLevels } from '../src/film/draw/scopes.ts';
import { applyEdits, type Edit } from '../src/film/edit.ts';
import { newFilm } from '../src/film/format.ts';
import { applyGrade, readGrade } from '../src/film/grade.ts';
import { IDENTITY, translate } from '../src/film/matrix.ts';
import { pathBounds } from '../src/film/path.ts';
import type { Seen } from '../src/film/draw/measure.ts';
import { alongOf, angleOf, colourAt, greyOf, hueAt, lineOf, movePoint, orNull, outlineOf, rangeOf, reaching, reachingCurve, reachOf, spotOf, wheelAt, withPoint, type Rgb } from '../src/app/ui/film/colours.ts';
import { groundOf, handlesOf, inLayer, inShape, outline, pulled, type Shape } from '../src/app/ui/film/shapes.ts';

/** Grading in numbers: scopes, wheels, curves, colours taken from the picture, and shapes. */
const near = (a: number, b: number, within: number, what = '') => assert.ok(Math.abs(a - b) <= within, `${what} ${a} is not ${b}`);
/** A picture of upright stripes. */
const stripes = (...colours: Array<[number, number, number]>) => { const [width, height] = [colours.length * 40, 40]; const data = new Uint8ClampedArray(width * height * 4); for (let i = 0; i < width * height; i++) data.set([...colours[Math.floor((i % width) / 40)]!, 255], i * 4); return { data, width, height }; };
const measured = (...colours: Array<[number, number, number]>) => { const { data, width, height } = stripes(...colours); return scopesOf(data, width, height); };
const tried = (edits: Edit[], film = newFilm('t', { length: 4000 })) => applyEdits(film, edits).film;
const refused = (edits: Edit[], why: RegExp) => assert.throws(() => tried(edits), why);

test('scopes say how light a picture is, how it leans and what is cut off', () => {
  const greys = measured([0, 0, 0], [64, 64, 64], [128, 128, 128], [255, 255, 255]).levels;
  assert.deepEqual([greys.light, greys.red], [[0, 0, 25.1, 100, 100], [0, 0, 25.1, 100, 100]]);
  assert.deepEqual([greys.black, greys.white, greys.strength], [0.25, 0.25, 0]);
  assert.match(tellLevels(greys).join('\n'), /dark parts neutral; bright parts neutral\n.*25% of the picture has a channel at its end.*25% is fully black/s);

  // Blue shadows and warm light, as many films have them.
  const cast = measured([20, 26, 46], [40, 46, 60], [120, 118, 116], [230, 212, 180]).levels;
  assert.ok(cast.shadows[2] > 0 && cast.shadows[0] < 0 && cast.lights[0] > 0 && cast.lights[2] < 0);
  assert.match(tellLevels(cast).join('\n'), /dark parts leaning to blue .*bright parts leaning to (orange|yellow)/);

  // Skin of any darkness lies on one line. More red or more yellow does not.
  for (const skin of [[224, 172, 140], [141, 95, 70], [92, 60, 44]] as Array<[number, number, number]>) { const { levels } = measured(skin, [90, 90, 90]); near(levels.skin, 0.5, 0.01, 'the share of skin'); near(levels.off, 0, 9, `skin ${skin}`); }
  assert.ok(measured([224, 150, 150]).levels.off < -10 && measured([220, 180, 130]).levels.off > 10);

  // In the parade each channel has its own place: a red stripe on the left is high in red alone.
  const { waves, columns } = measured([250, 10, 10], [10, 10, 250]);
  const high = (channel: number, column: number, level: number) => waves[(channel * 256 + column) * 256 + level]! > 0;
  assert.equal(columns, 80, 'a narrow picture has no gaps');
  assert.deepEqual([high(1, 0, 250), high(2, 0, 10), high(1, 70, 250), high(3, 70, 250)], [true, true, false, true]);
});

test('a wheel pushes colours to where it points on the vectorscope', () => {
  for (let hue = 0; hue < 360; hue += 15) {
    near(((hueAt(angleOf(hue)) - hue + 540) % 360) - 180, 0, 1, `hue ${hue}`);
    const [r, g, b] = applyGrade([0.18, 0.18, 0.18], readGrade({ overallHue: hue, overallColor: 1 }));
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const angle = (Math.atan2((r - y) / 1.5748, (b - y) / 1.8556) * 180) / Math.PI;
    near(((angle - angleOf(hue) + 540) % 360) - 180, 0, 0.5, `hue ${hue} on the vectorscope`);
  }
  const [x, y] = spotOf(40, 0.5);
  const back = wheelAt([x, y], 0);
  near(back.hue, 40, 1);
  near(back.amount, 0.5, 0.001);
  assert.deepEqual(wheelAt([0, 0], 77), { hue: 77, amount: 0 }, 'in the middle the hue is kept');
  assert.equal(wheelAt([3, 0], 0).amount, 1, 'not past the edge');
});

test('points are added on the line, moved between their neighbours, and leave the rest as it is', () => {
  const added = withPoint('curveAll', null, 0.3);
  assert.deepEqual(added, { points: [[0, 0], [0.3, 0.3], [1, 1]], index: 1 });
  const moved = movePoint('curveAll', added.points, 1, [0.35, 0.2]);
  assert.deepEqual(moved, [[0, 0], [0.35, 0.2], [1, 1]]);
  assert.deepEqual(movePoint('curveAll', moved, 1, [2, 9]), [[0, 0], [0.99, 1], [1, 1]], 'it stops before the next one and at the top');
  assert.deepEqual(withPoint('curveAll', moved, 0.351).index, 1, 'a click on a point takes that one');
  const on = withPoint('curveAll', moved, 0.7);
  near(on.points[2]![1], lineThrough(moved)(0.7), 0.0002, 'a new point lies on the line');
  assert.equal(orNull('curveAll', [[0, 0], [0.4, 0.4], [1, 1]]), null, 'what changes nothing is not kept');

  // A hue is changed by itself, also across the end of the circle.
  const red = withPoint('curveHueSat', null, 10);
  assert.deepEqual(red.points.map(([a]) => a), [10, 50, 330]);
  const strong = movePoint('curveHueSat', red.points, red.index, [10, 1.8]);
  const line = lineOf('curveHueSat', strong);
  near(line(10), 1.8, 0.001);
  for (const hue of [50, 120, 200, 280, 330]) near(line(hue), 1, 0.001, `hue ${hue}`);
  assert.ok(line(350) > 1.05 && line(30) > 1.05);
  assert.deepEqual(withPoint('curveLightSat', null, 0.1).points, [[0, 1], [0.1, 1], [0.35, 1], [1, 1]]);

  assert.deepEqual([reachOf('curveAll', null), reachOf('curveHueHue', null), reachOf('curveHueHue', [[0, 90]]), reachOf('curveSatSat', [[0, 3]])], [[0, 1], [-60, 60], [-180, 180], [0, 4]]);
  assert.equal(lineOf('curve', [[0, 0], [0.5, 0.2], [1, 1]])(0.25), 0.1, 'the curve on brightness has corners');
});

test('curves that make no sense are refused with what would', () => {
  const on = (value: unknown, name = 'curveAll'): Edit[] => [{ add: { id: 'a', type: 'shape', effects: [{ type: 'grade', [name]: value }] } }];
  refused(on('up'), /curve/);
  refused(on([[0, 0]]), /at least|2/);
  refused(on([[0, 0], [0.5, 3], [1, 1]]), /0 (to|and) 1/);
  refused(on([[0, 0], [0.5, 'x']]), /number|\[x, y\]|point/);
  refused(on(Array.from({ length: 20 }, (_, i) => [i / 19, i / 19])), /16/);
  const { effects } = tried(on([[1, 1], [0, 0], [0.4, 0.3]])).layers[0]!;
  assert.deepEqual(effects![0]!.curveAll, [[0, 0], [0.4, 0.3], [1, 1]], 'points may come in any order');
  assert.equal(tried(on([[30, 1.4]], 'curveHueSat')).layers[0]!.effects![0]!.curveHueSat !== undefined, true, 'one point is enough where a level line makes sense');
});

test('what should be grey becomes grey', () => {
  for (const colour of [[0.62, 0.5, 0.36], [0.4, 0.47, 0.6], [0.45, 0.52, 0.44]] as Rgb[]) {
    const { temperature, tint } = greyOf(colour);
    const [r, g, b] = applyGrade(colour.map(toLinear) as Rgb, readGrade({ temperature, tint })).map(toEncoded) as Rgb;
    near(r, g, 0.008, `${colour}`);
    near(b, g, 0.008, `${colour}`);
  }
});

test('colours drawn over are all held, and no more than is needed', () => {
  const sky: Rgb[] = Array.from({ length: 40 }, (_, i) => [0.3 + i * 0.004, 0.5 + i * 0.003, 0.8 + i * 0.002]);
  const { pick, pickHue, pickSat, pickLight } = rangeOf(sky);
  const goal = toOklab(parseColor(pick)!);
  for (const c of sky.slice(2, -2)) {
    const [L, a, b] = toOklab(c.map(toLinear) as Rgb);
    near(L, goal[0], pickLight, 'light');
    near(Math.hypot(a, b) / 0.32, Math.hypot(goal[1], goal[2]) / 0.32, pickSat, 'strength');
    near(((((Math.atan2(b, a) - Math.atan2(goal[2], goal[1])) * 180) / Math.PI + 540) % 360) - 180, 0, pickHue, 'hue');
  }
  assert.ok(pickHue < 40 && pickSat < 0.3 && pickLight < 0.3, JSON.stringify({ pickHue, pickSat, pickLight }));
  assert.equal(rangeOf([[0.5, 0.5, 0.5]]).pickHue, 180, 'grey has no hue to hold on to');
  const { data, width, height } = stripes([255, 0, 0], [0, 0, 255]);
  assert.deepEqual([colourAt({ data, width, height }, 10, 10), colourAt({ data, width, height }, 60, 10), colourAt({ data, width, height }, -30, 10)], [[1, 0, 0], [0, 0, 1], null]);
});

test('what reaches an effect is its own layer up to it, or everything behind an adjust layer', () => {
  const film = tried([
    { add: { id: 'back', type: 'shape' } },
    { add: { id: 'card', type: 'group', effects: [{ type: 'blur' }], layers: [{ id: 'one', type: 'shape' }, { id: 'two', type: 'shape', blend: 'multiply', effects: [{ type: 'blur' }, { type: 'grade' }, { type: 'glow' }] }] } },
    { add: { id: 'all', type: 'adjust', effects: [{ type: 'grade' }, { type: 'grain' }] } }, { add: { id: 'title', type: 'text', text: 'Hi' }, after: 'all' },
  ]);
  const own = reaching(film, 'two', 'grade');
  assert.deepEqual(own.layers.map((l) => [l.id, l.effects, l.layers!.map((i) => [i.id, i.blend, i.effects!.map((e) => e.type)])]), [['card', [], [['two', undefined, ['blur']]]]]);
  assert.equal(own.background, '#00000000');
  const behind = reaching(film, 'all', 'grain');
  assert.deepEqual([behind.layers.map((l) => l.id), behind.layers.at(-1)!.effects!.map((e) => e.type), behind.background], [['back', 'card', 'all'], ['grade'], film.background]);
  assert.deepEqual(reaching(film, 'two').layers[0]!.layers![0]!.effects!.length, 3, 'without an effect named, all of them count');

  // A point on a curve belongs to the colour as the curve meets it.
  const params = { exposure: 1, curveAll: [[0, 0], [1, 0.5]], curveHueSat: [[0, 0]], saturation: 0 };
  const grey: Rgb = [0.4, 0.4, 0.4];
  near(alongOf('curveAll', reachingCurve('curveAll', params)(grey)), toEncoded(toLinear(0.4) * 2), 0.001);
  near(alongOf('curveLightSat', reachingCurve('curveLightSat', params)(grey)), toOklab(Array(3).fill(toLinear(toEncoded(toLinear(0.4) * 2) * 0.5)) as Rgb)[0], 0.003, 'after the curve on levels');
  near(alongOf('curveHueSat', reachingCurve('curveHueSat', {})([1, 0, 0])), 29.2, 0.3);
});

test('a line drawn by hand becomes a smooth outline with few points', () => {
  const drawn = Array.from({ length: 120 }, (_, i) => { const a = (i / 120) * 2 * Math.PI; return [300 + Math.cos(a) * 200 + Math.sin(i * 7) * 1.2, -50 + Math.sin(a) * 120 + Math.cos(i * 5) * 1.2] as [number, number]; });
  const [sub] = outlineOf(drawn, 3)!;
  assert.ok(sub!.closed && sub!.pts.length <= 2 + 6 * 24, `${(sub!.pts.length - 2) / 6} curves`);
  for (const [i, wanted] of [100, -170, 500, 70].entries()) near(pathBounds([sub!])[i]!, wanted, 6);
  assert.equal(outlineOf([[0, 0], [1, 1]], 3), null);
});

test('a shape follows its handles, however it is turned and scaled', () => {
  const shape: Shape = { kind: 'ellipse', x: 100, y: -40, width: 300, height: 200, scale: 1.5, rotation: 30, softness: 60, path: '' };
  const there = inLayer(shape, [80, -20]);
  for (const [i, n] of inShape(shape, there).entries()) near(n, [80, -20][i]!, 1e-9);
  const pull = (grip: string, by: [number, number], keys = {}) => { const from = inLayer(shape, handlesOf(shape, 1).find((h) => h.grip === grip)!.at); const [dx, dy] = [inLayer(shape, by)[0] - shape.x, inLayer(shape, by)[1] - shape.y]; return pulled(shape, grip, from, [from[0] + dx, from[1] + dy], keys).values; };
  assert.deepEqual(pull('1,0', [25, 7]), { maskWidth: 350 }, 'its middle stays');
  assert.deepEqual(pull('0,-1', [3, -10]), { maskHeight: 220 });
  assert.deepEqual(pull('1,1', [150, 100]), { maskWidth: 600, maskHeight: 400 });
  assert.deepEqual(pull('soft', [15, 0]), { maskSoftness: 90 });
  assert.deepEqual(pulled(shape, 'move', [0, 0], [12, 3], { shiftKey: true }).values, { maskX: 112, maskY: -40 });
  near(pulled(shape, 'turn', [200, -40], [100, 60]).values.maskRotation!, 120, 0.01, 'a quarter turn');
  assert.equal(pulled(shape, 'turn', [200, -40], [100, 63], { shiftKey: true }).values.maskRotation, 120);
  assert.deepEqual(pulled({ ...shape, kind: 'path', path: 'M-50 -50L50 -50L50 50Z' }, '1,1', inLayer(shape, [50, 50]), inLayer(shape, [100, 100])).values, { maskScale: 3 });
  assert.match(outline({ ...shape, kind: 'rect', rotation: 0, scale: 1 }, translate(10, 0)), /^M-40\.0 -140\.0L260\.0 -140\.0L260\.0 60\.0L-40\.0 60\.0Z$/);

  // An adjust layer works on the whole picture, wherever it lies itself.
  const seen = (id: string, type: string, path: string[], more = {}) => ({ id, type, copy: 0, path, matrix: translate(5, 5), ...more }) as unknown as Seen;
  const all = [seen('box', 'group', []), seen('loose', 'group', ['box'], { loose: true }), seen('in', 'adjust', ['box', 'loose']), seen('top', 'adjust', []), seen('pic', 'image', [])];
  assert.deepEqual([groundOf(all, 'in'), groundOf(all, 'top'), groundOf(all, 'pic'), groundOf(all, 'gone')], [translate(5, 5), IDENTITY, translate(5, 5), null]);
});
