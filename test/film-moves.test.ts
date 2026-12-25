import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { parseColor, contrast } from '../src/film/color.ts';
import { applyEdits } from '../src/film/edit.ts';
import { arrivalOf, happenings } from '../src/film/events.ts';
import { newFilm, walk, type Film, type Layer } from '../src/film/format.ts';
import { Camera } from '../src/film/host/camera.ts';
import { LocalServer } from '../src/film/host/server.ts';
import { equal } from '../src/film/history.ts';
import { MOVES } from '../src/film/library/moves.ts';
import { describeTrack } from '../src/film/motion.ts';
import { moments, outline, summary, writeLayer } from '../src/film/outline.ts';
import { assignRoles, buildPalette, difference, HARMONIES, mainColors, readable, seenWithout, type Harmony } from '../src/film/palette.ts';
import { readFilm } from '../src/film/project.ts';
import type { Outcome } from '../src/film/draw/expect.ts';

let server: LocalServer;
let camera: Camera;
before(async () => { server = await LocalServer.start(); camera = await Camera.open(server); });
after(async () => { await camera.close(); server.close(); });

const [W, H] = [320, 180];
const things: Record<string, Layer> = {
  text: { id: 'a', type: 'text', text: 'Good morning', size: 34, fill: '#ffcc33', x: 12, y: 6 },
  shape: { id: 'a', type: 'shape', width: 120, height: 60, radius: 12, fill: '#33aaff', x: -20, y: 8, rotation: 10 },
  path: { id: 'a', type: 'shape', shape: 'path', path: 'M-60 0 L0 -40 L60 20', stroke: '#ff5577', strokeWidth: 8, fill: '#00000000' },
  group: { id: 'a', type: 'group', x: 10, layers: [{ id: 'one', type: 'shape', width: 40, height: 40, x: -50, fill: '#ff5577' }, { id: 'two', type: 'shape', width: 40, height: 40, fill: '#55ff99' }, { id: 'three', type: 'shape', width: 40, height: 40, x: 50, fill: '#ffee55' }] },
};
const film = (...layers: Layer[]): Film => { const empty = newFilm('moves', { width: W, height: H, background: '#101014', length: 6000 }); return layers.length ? applyEdits(empty, [{ add: structuredClone(layers) }]).film : empty; };
/** What some moves cannot do without. */
const needs: Record<string, object> = { count: { to: 40 }, dance: { sound: 'music' }, pan: { x: 70 }, aim: { zoom: 1.4, x: 40 }, follow: { layer: 'b' } };
async function shot(f: Film, T: number): Promise<Buffer> { await camera.load(f); return (await camera.ask('frame', { T, scale: 0.5, samples: 1, pixels: 'rgba', bare: false })).body; }
/** The share of pixels that differ clearly. */
const differs = (a: Buffer, b: Buffer) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 40) n++; return n / (a.length / 4); };
const thingFor = (on?: string[]) => (on?.includes('text') ? things.text! : on?.includes('group') && on.length === 1 ? things.group! : on?.includes('shape') && on.length < 3 ? things.path! : things.shape!);

test('every way in ends on the resting picture, and every way out leaves nothing', async () => {
  const faults: string[] = [];
  const empty = await shot(film(), 0);
  for (const [name, move] of Object.entries(MOVES).filter(([, m]) => m.kind === 'in and out')) {
    const layer = thingFor(move.on);
    const rest = await shot(film(layer), 5000);
    const come = applyEdits(film(layer), [{ move: name, on: 'a', at: 100, ...needs[name] }]).film;
    if (!equal(readFilm(JSON.parse(JSON.stringify(come))), come)) faults.push(`${name} is another film after opening it again`);
    if (differs(await shot(come, 5000), rest) > 0.005) faults.push(`${name} does not come to rest`);
    if (differs(await shot(come, 0), rest) < 0.004) faults.push(`${name} is there before it comes`);
    const go = applyEdits(film(layer), [{ move: name, on: 'a', at: 500, out: true }]).film;
    if (differs(await shot(go, 400), rest) > 0.005) faults.push(`${name} changes the layer before it goes`);
    if (differs(await shot(go, 5000), empty) > 0.002) faults.push(`${name} leaves something behind`);
  }
  assert.deepEqual(faults, []);
});

test('accents come back to rest, and joins end on the next scene alone', async () => {
  const faults: string[] = [];
  for (const [name, move] of Object.entries(MOVES).filter(([, m]) => m.kind === 'accent')) {
    const layer = thingFor(move.on);
    const after = applyEdits(film(layer), [{ move: name, on: 'a', at: 300, ...needs[name] }]).film;
    const left = differs(await shot(after, 5800), await shot(film(layer), 5800));
    if (left > 0.002 && !['underline', 'mark', 'count'].includes(name)) faults.push(`${name} does not come back: ${left}`);
  }
  const scene = (id: string, fill: string, at = 0): Layer => ({ id, type: 'group', at, layers: [{ id: `${id}_bg`, type: 'shape', width: W, height: H, fill }, { id: `${id}_mark`, type: 'shape', shape: 'ellipse', width: 60, height: 60, x: id === 'one' ? -60 : 60, fill: '#ffffff' }] });
  for (const [name] of Object.entries(MOVES).filter(([, m]) => m.kind === 'join')) {
    const joined = applyEdits(film(scene('one', '#aa2233'), scene('two', '#2233aa', 2000)), [{ move: name, on: 'one', to: 'two', T: 2000 }]).film;
    if (differs(await shot(joined, 5000), await shot(film(scene('two', '#2233aa')), 3000)) > 0.002) faults.push(`${name} does not end on the next scene`);
    if (differs(await shot(joined, 200), await shot(film(scene('one', '#aa2233')), 200)) > 0.002) faults.push(`${name} changes the first scene early`);
  }
  assert.deepEqual(faults, []);
});

test('loops and camera moves draw at any time', async () => {
  for (const [name, move] of Object.entries(MOVES).filter(([, m]) => m.kind === 'loop' || m.kind === 'camera')) {
    const { film: f } = applyEdits(film(move.on?.includes('text') ? things.text! : things.shape!, { id: 'b', type: 'shape', width: 30, height: 30, z: 300, x: 80, fill: '#fff' }, { id: 'music', type: 'sound', make: 'impact', lands: 1000 }), [{ move: name, ...needs[name], ...(move.kind === 'camera' ? { ...(name === 'rack' ? { on: 'b' } : {}) } : { on: 'a' }), at: 200 }]);
    const last = await shot(f, 1450);
    let most = 0;
    for (const T of [100, 420, 1030]) most = Math.max(most, differs(await shot(f, T), last));
    assert.ok(most > 0.0005, `${name} does not move`);
    const { problems } = await camera.json<{ problems: object }>('problems');
    assert.deepEqual(problems, {}, name);
  }
});

test('a stagger spreads starts, and landing puts the arrival on the mark', () => {
  const three = ['p', 'q', 'r'].map((id): Layer => ({ id, type: 'shape', width: 40, height: 40, y: { keys: [{ t: 0, v: 90 }, { t: 300, v: 0 }] } }));
  let { film: f } = applyEdits(film(...three), [{ stagger: ['p', 'q', 'r'], by: 80, T: 1000 }]);
  assert.deepEqual(f.layers.map((l) => l.at), [1000, 1080, 1160]);
  ({ film: f } = applyEdits(f, [{ mark: 'drop', at: 2500 }, { land: 'q', on: 'drop' }]));
  assert.equal(arrivalOf(f, 'q'), 2500, 'what the eye takes for the arrival is on the marker');
  const key = happenings(f).find((h) => h.layer === 'q' && h.kind === 'lands')!.T;
  assert.ok(key > 2500 && key < 2600, `the last key comes a little later, when nothing is seen to move: ${key}`);
});

test('the outline tells what is there, and its layers can be sent back', () => {
  const { film: f } = applyEdits(film(things.group!), [{ add: { id: 'title', type: 'text', text: 'Hello there', at: 400, x: [[0, -50], [300, 0, 'settle']] } }, { mark: 'hit', at: 900 }]);
  const lines = outline(f);
  assert.match(lines[0]!, /^a {2}group of 3/);
  assert.match(lines.at(-1)!, /title {2}text “Hello there”.*400–6000.*x \(2 keys, 400 to 700\)/);
  assert.match(summary(f, '/x').join('\n'), /320×180, 30 frames a second, 6000 ms \(180 frames\)[\s\S]*Markers: hit 900/);
  const again = applyEdits(film(), [{ add: JSON.parse(f.layers.map((l) => writeLayer(l)).join('\n').split('\n{"id":"title"')[1]!.replace(/^/, '{"id":"title"')) as object }]).film;
  assert.deepEqual([...walk(again.layers)][0]!.layer, [...walk(f.layers)].at(-1)!.layer);
  const looks = moments(f, 0, 6000, 6);
  assert.ok(looks.some((T) => Math.abs(T - 700) < 17), `the landing is worth a look: ${looks}`);
});

test('motion is told as numbers that can be acted on', async () => {
  await camera.load(applyEdits(film(things.shape!), [{ set: 'a', x: [[0, -100], [500, 60, 'back.out']], rotation: 0 }]).film);
  const times = Array.from({ length: 60 }, (_, i) => (i * 1000) / 60);
  const [track] = await camera.json<any[]>('tracks', { layers: ['a'], times });
  const [line] = describeTrack(track, 30);
  assert.match(line!, /^x -100 → 60px {2}0–\d+ ms \(f0–f15, \d+ ms\), fast in and slow to rest; fastest \d+(\.\d+)?px\/s at \d+; goes (9|10)\.\d% too far; turns round 1×$/);
});

test('claims about the picture are tried on every frame', async () => {
  await camera.load(applyEdits(film({ id: 'title', type: 'shape', width: 100, height: 20, y: -40 }, { id: 'line', type: 'shape', width: 100, height: 4, y: 0 }), [{ set: 'title', y: [[0, -40], [1000, 30, 'linear']] }]).film);
  const list = await camera.json<Outcome[]>('expect', { list: [
    { that: 'title.bottom < line.top', at: 0 },
    { that: 'title.bottom < line.top', from: 0, to: 1000 },
    { that: 'title.cx == line.cx and title.w == 100', at: 500 },
    { that: 'title.left > film.left + 20', from: 0, to: 6000 },
    { that: 'nobody.x < 4', at: 0 },
  ] });
  assert.deepEqual(list.map((o) => o.ok), [true, false, true, true, false]);
  assert.match(list[1]!.say, /^false on \d+ of 31 frames, first at 4\d\d ms, last at 1000 ms\. Worst at 1000 ms: title\.bottom is 40, line\.top is -2$/);
  assert.match(list[4]!.say, /no layer "nobody"/);
});

test('colours and change are read from the picture', async () => {
  await camera.load(film({ id: 'l', type: 'shape', width: W / 2, height: H, x: -W / 4, fill: '#cc2244' }, { id: 'r', type: 'shape', width: 20, height: 20, x: { keys: [{ t: 1000, v: 40 }, { t: 1500, v: 120, ease: 'linear' }] } as never, fill: '#ffffff' }));
  const c = await camera.json<any>('colors', { T: 0, points: [[-100, 0], [40, 0], [100, 60]] });
  assert.deepEqual(c.points.map((p: any) => p.color), ['#cc2244', '#ffffff', '#101014']);
  assert.ok(c.main.some((m: any) => difference(m.color, '#cc2244') < 0.02 && Math.abs(m.share - 0.5) < 0.03), JSON.stringify(c.main));
  const e = await camera.json<any>('energy', { from: 0, to: 2000 });
  const during = e.change.filter((_: number, i: number) => e.at[i] > 1040 && e.at[i] < 1480);
  const still = e.change.filter((_: number, i: number) => e.at[i] < 990 || e.at[i] > 1540);
  assert.ok(Math.min(...during) > 0.0002 && Math.max(...still) === 0, JSON.stringify({ during, still: Math.max(...still) }));
});

test('palettes can be read, keep their colours apart, and say when they cannot', () => {
  for (const base of ['#e2472b', '#2b6fe2', '#f4d03f', '#777777']) for (const harmony of Object.keys(HARMONIES) as Harmony[]) for (const ground of ['dark', 'light', 'colour'] as const) {
    const { roles } = buildPalette(base, { harmony, ground });
    const c = (a: string, b: string) => contrast(parseColor(roles[a])!, parseColor(roles[b])!);
    assert.ok(c('text', 'bg') >= (ground === 'colour' ? 4.4 : 6.9) && c('soft', 'bg') >= 4.4 && c('accent', 'bg') >= 2.95 && c('onAccent', 'accent') >= 4.4, `${base} ${harmony} ${ground} ${JSON.stringify(roles)}`);
  }
  assert.ok(contrast(parseColor(readable('#666666', '#555555'))!, parseColor('#555555')!) >= 4.45);
  assert.ok(difference(seenWithout('#d0402a', 'without green cones'), seenWithout('#7a7a20', 'without green cones')) < difference('#d0402a', '#7a7a20') / 2);
  assert.ok(assignRoles(['#0b1020', '#d0402a', '#7a7a20', '#f3efe6']).notes.length > 0);
  const px = new Uint8ClampedArray(4000 * 4).map((_, i) => [i < 12000 ? 20 : 230, i < 12000 ? 20 : 60, i < 12000 ? 30 : 40, 255][i % 4]!);
  assert.deepEqual(mainColors(px).map((s) => [s.color, s.share]), [['#14141e', 0.75], ['#e63c28', 0.25]]);
});
