import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast, formatColor, mixColors, parseColor } from '../src/film/color.ts';
import { canonicalEase, easeAt } from '../src/film/ease.ts';
import { compile } from '../src/film/expr.ts';
import { newFilm, type Film, type Layer } from '../src/film/format.ts';
import { cubeOf, makeCube, readCube, throughCube, writeCube } from '../src/film/cube.ts';
import { applyGrade, readGrade } from '../src/film/grade.ts';
import { project } from '../src/film/matrix.ts';
import { align, ellipsePath, mixPaths, parsePath, pathBounds, pointAt, polygonPath, rectPath, rulerOf, trimPath } from '../src/film/path.ts';
import { Scene, type Drawn } from '../src/film/scene.ts';

const near = (actual: number, expected: number, within = 1e-6) => assert.ok(Math.abs(actual - expected) <= within, `${actual} is not within ${within} of ${expected}`);
const film = (layers: Layer[], more: Partial<Film> = {}) => new Scene(newFilm('test', { layers, ...more }));
const at = (scene: Scene, T: number) => scene.frame({ T, F: T });
const where = (node: Drawn) => project(node.matrix, 0, 0).slice(0, 2) as [number, number];

test('eases have one spelling, start at 0 and end at 1', () => {
  assert.equal(canonicalEase('easeOutExpo'), 'expo.out');
  assert.equal(canonicalEase('ease-in-out-cubic'), 'power2.inOut');
  assert.equal(canonicalEase('wobbly'), null);
  // Spellings that agents know from GSAP and CSS.
  assert.deepEqual(['none', 'power3', 'step-end', 'steps(4, end)'].map(canonicalEase), ['linear', 'power3.out', 'hold', 'steps(4, end)']);
  near(easeAt(canonicalEase('back.out(2.5)')!, 0.3), 1 + 3.5 * (0.3 - 1) ** 3 + 2.5 * (0.3 - 1) ** 2, 0.001);
  near(easeAt(canonicalEase('elastic.out(1, 0.5)')!, 1), 1, 0.001);
  assert.equal(canonicalEase([2, 0, 0, 1]), null);
  for (const name of ['settle', 'expo.out', 'back.out', 'bounce.out', 'linear', 'steps(4)']) { near(easeAt(name, 0), 0); near(easeAt(name, 1), 1); }
});

test('keys are met exactly, and a spring swings on without a jump at its key', () => {
  const x = { keys: [{ t: 0, v: 0 }, { t: 500, v: 100, ease: 'spring(0.3)' }, { t: 1500, v: 300, ease: 'linear' }] };
  const scene = film([{ id: 'a', type: 'shape', x }]);
  const value = (T: number) => scene.valueAt(scene.places.get('a')!, 'x', T) as number;
  near(value(0), 0);
  near(value(500 - 0.001), value(500 + 0.001), 0.01);
  assert.ok(Math.max(...Array.from({ length: 50 }, (_, i) => value(i * 10))) > 110, 'a loose spring overshoots');
  near(value(1500), 300, 0.01);
});

test('smooth keys pass through without stopping and never swing past', () => {
  const scene = film([{ id: 'a', type: 'shape', x: { keys: [{ t: 0, v: 0 }, { t: 1000, v: 100, ease: 'smooth' }, { t: 2000, v: 110, ease: 'smooth' }, { t: 3000, v: 300, ease: 'smooth' }] } }]);
  const value = (T: number) => scene.valueAt(scene.places.get('a')!, 'x', T) as number;
  near(value(1000), 100);
  assert.ok(value(1010) - value(990) > 0.2, 'still moving at the key');
  for (let T = 0, last = -1; T <= 3000; T += 10) { assert.ok(value(T) >= last - 1e-9); last = value(T); }
});

test('expressions read other layers, film values and earlier moments', () => {
  const scene = film([
    { id: 'lead', type: 'shape', width: 100, x: { keys: [{ t: 0, v: 0 }, { t: 1000, v: 1000, ease: 'linear' }] } },
    { id: 'late', type: 'shape', x: { expr: 'at(lead.x, -0.1) + $gap' } },
    { id: 'beside', type: 'shape', width: 40, pin: 'left', x: { expr: 'lead.right + 960' } },
    { id: 'tail', type: 'shape', x: { expr: 'follow(lead.x, 3, 1)' } },
  ], { values: { gap: 5 } });
  const node = (id: string, T: number) => at(scene, T).find((n) => n.id === id)!;
  near(where(node('late', 500))[0], 405);
  near(where(node('beside', 500))[0], 570); // left edge at the lead's right edge
  const tail = where(node('tail', 500))[0];
  assert.ok(tail > 300 && tail < 500, `the follower trails: ${tail}`);
  near(tail, where(film(scene.film.layers, scene.film).frame({ T: 500, F: 500 }).find((n) => n.id === 'tail')!)[0]); // the same when asked for directly
  near(where(node('tail', 9000))[0], 1000, 0.01);
});

test('rules can speak of the frame like of a layer', () => {
  const scene = film([{ id: 'a', type: 'shape', width: 100, height: 40, x: { expr: 'film.right - self.w / 2' }, y: { expr: 'film.middle' } }]);
  assert.equal(where(at(scene, 0)[0]!)[0], scene.film.width / 2 - 50);
  assert.match([...scene.problems.values()][0]!, /film has no middle, only left, right/);
});

test('mistakes in expressions are explained, and loops are found', () => {
  assert.throws(() => compile('sin('), /ends too early/);
  assert.throws(() => compile('jump(2)'), /no function jump/);
  const lost = film([{ id: 'a', type: 'shape', x: { expr: 'window' } }]);
  at(lost, 0);
  assert.match([...lost.problems.values()][0]!, /window/);
  const scene = film([{ id: 'a', type: 'shape', x: { expr: 'b.x' } }, { id: 'b', type: 'shape', x: { expr: 'a.x' } }]);
  at(scene, 0);
  assert.match([...scene.problems.values()][0]!, /leads back to itself/);
});

test('groups carry their children, and a later start carries the motion', () => {
  const scene = film([{ id: 'g', type: 'group', at: 1000, x: 100, rotation: 90, layers: [{ id: 'c', type: 'shape', x: { keys: [{ t: 0, v: 0 }, { t: 1000, v: 200, ease: 'linear' }] } }] }]);
  assert.equal(at(scene, 999).length, 0);
  const [x, y] = where(at(scene, 1500)[0]!.children![0]!);
  near(x, 100);
  near(y, 100);
});

test('parts move one after another, and a clock bends time', () => {
  const scene = film([
    { id: 't', type: 'text', text: 'abcd', units: [{ by: 'glyph', step: 100, length: 200, ease: 'linear', from: { opacity: 0 } }] },
    { id: 'slow', type: 'group', clock: { keys: [{ t: 0, v: 0 }, { t: 1000, v: 500, ease: 'linear' }] }, layers: [{ id: 'c', type: 'shape', x: { keys: [{ t: 0, v: 0 }, { t: 1000, v: 100, ease: 'linear' }] } }] },
  ]);
  const [text, slow] = at(scene, 200);
  assert.deepEqual(text!.parts!.map((p) => Math.round(p.opacity * 100)), [100, 50, 0, 0]);
  near(where(slow!.children![0]!)[0], 10);
});

test('a camera sees depth, and copies are laid out', () => {
  const scene = film([{ id: 'cam', type: 'camera', z: -300 }, { id: 'near', type: 'shape', x: 100, z: 200 }, { id: 'flat', type: 'shape', x: 100 }, { id: 'dots', type: 'shape', copies: { count: 3, x: 50 } }]);
  const nodes = at(scene, 0);
  const [a, b] = [where(nodes[0]!)[0], where(nodes[1]!)[0]];
  assert.ok(a > b, 'nearer things are larger');
  assert.equal(nodes.filter((n) => n.id === 'dots').length, 3);
});

test('paths: arcs, lengths, trimming and morphing', () => {
  const circle = ellipsePath(200, 200);
  near(rulerOf(circle).length, 2 * Math.PI * 100, 0.05);
  near(pointAt(circle, 0.25).x, 100, 1e-6);
  near(rulerOf(trimPath(circle, 0.25, 0.5, 0.9)).length, Math.PI * 50, 0.05);
  assert.deepEqual(pathBounds(parsePath('M0 0A50 50 0 0 1 100 0')!).map(Math.round), [0, -50, 100, 0]);
  const [a, b] = align(rectPath(100, 100), polygonPath(5, 100, 100, 0, 0.5));
  assert.equal(a[0]!.pts.length, b[0]!.pts.length);
  assert.deepEqual(pathBounds(mixPaths(a, b, 0)).map(Math.round), [-50, -50, 50, 50]);
  assert.equal(parsePath('M0 0 L'), null);
});

test('colours mix the way they look, and contrast follows WCAG', () => {
  assert.equal(formatColor(mixColors(parseColor('#000')!, parseColor('#fff')!, 0.5)), '#636363');
  near(contrast(parseColor('#fff')!, parseColor('#767676')!), 4.54, 0.01);
  assert.equal(parseColor('blurple'), null);
});

test('a grade that changes nothing changes nothing, and survives a trip through a .cube file', () => {
  const same = applyGrade([0.2, 0.4, 0.1], readGrade({}));
  [0.2, 0.4, 0.1].forEach((v, i) => near(same[i]!, v, 1e-6));
  const cube = readCube(writeCube(cubeOf(readGrade({ exposure: 0.5, temperature: 20 }), 17), 'warm'));
  assert.equal(cube.size, 17);
  assert.ok(cube.data[17 * 17 * 8 * 3 + 17 * 8 * 3 + 8 * 3]! > cube.data[17 * 17 * 8 * 3 + 17 * 8 * 3 + 8 * 3 + 2]!, 'grey became warmer');
  assert.throws(() => readCube('hello'), /not a complete/);
  assert.throws(() => readCube('LUT_3D_SIZE 2\n0 0 0\n1 1 1\n'), /not a complete/);
});

test('a cube gives back what it holds, and what lies between', () => {
  const plain = makeCube(5, (rgb) => rgb);
  for (const color of [[0, 0, 0], [1, 1, 1], [0.1, 0.77, 0.4], [0.5, 0.5, 0.5], [0.99, 0.02, 0.63]]) throughCube(plain, color).forEach((v, i) => near(v, color[i]!, 1e-6));
  throughCube(plain, [-1, 2, 0.5]).forEach((v, i) => near(v, [0, 1, 0.5][i]!, 1e-6));
  const wide = { ...makeCube(3, (rgb) => rgb.map((v) => v * 2 - 0.5)), low: [-0.5, -0.5, -0.5] as [number, number, number], high: [1.5, 1.5, 1.5] as [number, number, number] };
  throughCube(readCube(writeCube(wide, 'wide')), [1.2, -0.3, 0.6]).forEach((v, i) => near(v, [1.2, -0.3, 0.6][i]!, 1e-5));
});
