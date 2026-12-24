import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { applyEdits, type Edit } from '../src/film/edit.ts';
import { isTrack, newFilm, PASSAGES, type Film, type Layer } from '../src/film/format.ts';
import { equal } from '../src/film/history.ts';
import { Camera } from '../src/film/host/camera.ts';
import { LocalServer } from '../src/film/host/server.ts';
import { readFilm } from '../src/film/project.ts';
import { mix, placeSounds } from '../src/film/sound/mix.ts';
import { RATE, type Samples } from '../src/film/sound/samples.ts';
import { heldIn, jointsOf, shareAt } from '../src/film/transitions.ts';

/** How one clip becomes the next: what is stored, what is seen and what is heard. */

const media: Film['media'] = [
  { id: 'cat', kind: 'video', file: 'a.mp4', width: 160, height: 90, length: 10_000, fps: 30, sound: true }, { id: 'dog', kind: 'video', file: 'b.mp4', width: 160, height: 90, length: 10_000, fps: 30, sound: true },
  { id: 'song', kind: 'sound', file: 'c.wav', length: 10_000 },
];
const empty = () => newFilm('cut', { width: 160, height: 90, background: '#000000', media });
const edit = (film: Film, ...edits: Edit[]) => applyEdits(film, edits);
const clip = (film: Film, id: string): Layer => film.layers.filter(isTrack).flatMap((t) => t.layers).find((l) => l.id === id)!;
const joints = (film: Film, track: string) => jointsOf(film.layers.find((l) => l.id === track)!, film.fps).map((j) => `${j.a?.id ?? '-'}>${j.b?.id ?? '-'} ${Math.round(j.from)}-${Math.round(j.to)}`);
/** Two shots with their sound, cut at 2 s, with a second of each file to spare. */
const two = () => edit(empty(), { clip: 'cat', from: 1000, to: 3000 }, { clip: 'dog', from: 1000, to: 3000 }).film;

test('a transition belongs to the clip that comes, and its sound fades along', () => {
  const { film } = edit(two(), { transition: 'dog', length: 600 });
  assert.deepEqual(clip(film, 'dog').transition, { length: 600 });
  assert.deepEqual(clip(film, 'dog_sound').transition, { length: 600 });
  assert.deepEqual([joints(film, 'V1'), joints(film, 'A1')], [['cat>dog 1700-2300'], ['cat_sound>dog_sound 1700-2300']]);
  assert.deepEqual([clip(film, 'cat').length, clip(film, 'dog').at], [2000, 2000], 'the clips stay as they are');

  // Another kind keeps the length and forgets what only the old kind had.
  const wiped = edit(film, { transition: 'dog', type: 'wipe', angle: 90, softness: 20 }, { transition: 'dog', type: 'push' }).film;
  assert.deepEqual(clip(wiped, 'dog').transition, { length: 600, type: 'push' });
  assert.deepEqual(clip(wiped, 'dog_sound').transition, { length: 600 }, 'sounds know no kinds');
  assert.deepEqual(clip(edit(two(), { transition: 'dog', length: '10f', alone: true }).film, 'dog_sound').transition, undefined);
  const plain = edit(wiped, { transition: 'dog', type: 'cut' }).film;
  assert.deepEqual([clip(plain, 'dog').transition, clip(plain, 'dog_sound').transition], [undefined, undefined]);
  assert.ok(equal(readFilm(JSON.parse(JSON.stringify(wiped))), wiped), 'it is the same after opening it again');

  // By its other end, for a whole track, or right with a new clip.
  assert.deepEqual(joints(edit(two(), { transition: 'cat', edge: 'end', type: 'iris' }).film, 'V1'), ['cat>dog 1767-2267']);
  const three = edit(two(), { clip: 'cat', from: 5000, to: 6000, transition: { type: 'zoom', length: 200 } }).film;
  assert.deepEqual([joints(three, 'V1'), joints(three, 'A1')], [['dog>cat2 3900-4100'], ['dog_sound>cat2_sound 3900-4100']]);
  assert.deepEqual(joints(edit(three, { transition: 'V1', length: 400 }).film, 'V1'), ['cat>dog 1800-2200', 'dog>cat2 3800-4200']);
});

test('a clip can come out of nothing and go into it', () => {
  const { film } = edit(two(), { transition: 'cat', type: 'dip', length: 500 }, { transition: 'dog', edge: 'end', type: 'dip', length: 1000 });
  assert.deepEqual(joints(film, 'V1'), ['->cat 0-500', 'dog>- 3000-4000']);
  assert.deepEqual(clip(film, 'dog').ending, { type: 'dip', length: 1000 });
  // What comes later takes over, and a gap makes two of one.
  const later = edit(film, { clip: 'cat', from: 0, to: 1000 }, { transition: 'cat2', length: 400 });
  assert.match(later.notes.join(), /dog no longer goes by itself at its end/);
  assert.deepEqual(joints(later.film, 'V1'), ['->cat 0-500', 'dog>cat2 3800-4200']);
  assert.deepEqual(joints(edit(later.film, { shift: 'cat2', by: 500 }).film, 'V1'), ['->cat 0-500', '->cat2 4500-4900']);
});

test('where there is too little room or material, it is told', () => {
  const short = edit(two(), { transition: 'dog', length: 5000 });
  assert.deepEqual(joints(short.film, 'V1'), ['cat>dog 0-4000']);
  assert.match(short.notes.join(), /dog takes 4000 ms/);
  assert.match(short.notes.join(), /first picture of dog stands still for 1000 ms/, 'only a second of the file lies before it');
  const [joint] = jointsOf(short.film.layers[0]!, 30);
  assert.deepEqual(heldIn(short.film, joint!), { a: 0, b: 1000 });
  // A clip shares its time between how it comes and how it goes.
  const crowd = edit(two(), { clip: 'cat', from: 5000, to: 6000 }, { clip: 'dog', from: 5000, to: 7000 }, { transition: ['cat2', 'dog2'], length: 1500 }).film;
  assert.deepEqual(joints(crowd, 'V1'), ['dog>cat2 3267-4500', 'cat2>dog2 4500-5767']);
  for (const [align, at] of [['before', '1500-2000'], ['after', '2000-2500']]) assert.deepEqual(joints(edit(two(), { transition: 'dog', align }).film, 'V1'), [`cat>dog ${at}`]);
});

test('cutting takes a transition along or away as one expects', () => {
  const film = edit(two(), { transition: 'dog', length: 600 }).film;
  const split = edit(film, { split: 'dog', T: 3000 }).film;
  assert.deepEqual(joints(split, 'V1'), ['cat>dog 1700-2300'], 'the later half begins with a plain cut');
  assert.deepEqual(joints(edit(film, { split: 'cat', T: 1000 }).film, 'V1'), ['cat2>dog 1700-2300']);
  assert.deepEqual(joints(edit(film, { clip: 'song', at: 1500, on: 'A1', how: 'overwrite', to: 1000 }).film, 'A1'), [], 'its beginning was cut away');
  assert.deepEqual(joints(edit(film, { roll: 'dog', by: 200 }).film, 'V1'), ['cat>dog 1900-2500']);
  assert.deepEqual(joints(edit(film, { remove: 'cat', ripple: true }).film, 'V1'), ['->dog 0-600']);
  const held = edit(film, { freeze: 'dog', T: 3000, length: 500, as: 'still' }).film;
  assert.deepEqual([clip(held, 'still').transition, clip(held, 'dog2').transition], [undefined, undefined]);
});

test('what is no transition is refused with a word of help', () => {
  const film = edit(two(), { add: { id: 'title', type: 'text', text: 'Hi' } }).film;
  const refused = (...edits: Edit[]) => { let said = ''; try { applyEdits(film, edits); } catch (error) { said = (error as Error).message; } return said; };
  assert.match(refused({ transition: 'title' }), /"transition" is for clips on tracks, and title is on none/);
  assert.match(refused({ transition: 'dog', type: 'wype' }), /Did you mean "wipe"/);
  assert.match(refused({ transition: 'dog', lenght: 300 }), /Did you mean "length"/);
  assert.match(refused({ transition: 'dog_sound', type: 'wipe' }), /sounds always fade from one to the other/);
  assert.match(refused({ set: 'V1', transition: 'wipe' }), /V1 is a track, which has no transition of its own/);
});

let server: LocalServer;
let camera: Camera;
before(async () => { server = await LocalServer.start(); camera = await Camera.open(server); });
after(async () => { await camera.close(); server.close(); });

const [W, H] = [160, 90];
const plate = (id: string, fill: string, more: Partial<Layer> = {}): Layer => ({ id, type: 'shape', width: W, height: H, fill, at: id === 'one' ? 0 : 1000, length: 1000, ...more });
const cut = (one: Layer, two: Layer | null, more: Partial<Film> = {}): Film => newFilm('test', { width: W, height: H, background: '#000000', length: 2000, fps: 25, layers: [{ id: 'V1', type: 'group', track: 'picture', layers: two ? [one, two] : [one] }], ...more });
async function look(film: Film, T: number) {
  await camera.load(film);
  const { body } = await camera.ask('frame', { T, scale: 1, pixels: 'rgba', bare: false });
  return (x: number, y: number) => [...body.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)] as [number, number, number];
}
const near = (got: number[], want: number[], within = 2) => assert.ok(got.every((v, i) => Math.abs(v - want[i]!) <= within), `${got} is not ${want}`);
const lit = (share: number) => Math.round(255 * (share <= 0.0031308 ? 12.92 * share : 1.055 * share ** (1 / 2.4) - 0.055));

test('a dissolve mixes light, evenly from its first frame to its last', async () => {
  const film = cut(plate('one', '#ffffff'), plate('two', '#000000', { transition: { length: 400 } }));
  for (const [T, share] of [[760, 1], [800, 0.95], [960, 0.55], [1000, 0.45], [1160, 0.05], [1200, 0]] as const) near((await look(film, T))(80, 45), [lit(share), lit(share), lit(share)]);
  const [joint] = jointsOf(film.layers[0]!, 25);
  assert.ok(Math.abs(shareAt(joint!, 800, 25) - 0.05) < 1e-9);
  // Out of nothing, what lies behind is seen; a flash is white, a dip black.
  near((await look(cut(plate('one', '#ffffff', { transition: { length: 400 } }), null, { background: '#ff0000' }), 160))(80, 45), [255, lit(0.45), lit(0.45)]);
  const dip = cut(plate('one', '#ff0000'), plate('two', '#0000ff', { transition: { type: 'dip', length: 200 } }));
  near((await look(dip, 960))(80, 45), [lit(0.4), 0, 0], 3); near((await look(dip, 1000))(80, 45), [0, 0, 0]); near((await look(dip, 1040))(80, 45), [0, 0, lit(0.4)], 3);
  near((await look(cut(plate('one', '#ff0000'), plate('two', '#0000ff', { transition: { type: 'flash', length: 200 } })), 1000))(80, 45), [255, 255, 255], 12);
});

test('edges and pictures go the way they are told, inside the picture of the clip', async () => {
  const film = (how: object, more: Partial<Layer> = {}) => cut(plate('one', '#ff0000', more), plate('two', '#0000ff', { ...more, transition: { length: 200, softness: 0, ease: 'linear', ...how } }));
  const [red, blue] = [[255, 0, 0], [0, 0, 255]];
  // The middle one of five frames: half of the way.
  const T = 1000;
  for (const [how, topLeft, topRight, bottomLeft, bottomRight] of [
    [{ type: 'wipe' }, blue, red, blue, red], [{ type: 'wipe', angle: 180 }, red, blue, red, blue], [{ type: 'wipe', angle: 90 }, blue, blue, red, red],
    [{ type: 'push' }, blue, red, blue, red], [{ type: 'slide', angle: 270 }, red, red, blue, blue], [{ type: 'reveal' }, blue, red, blue, red],
  ] as Array<[object, ...number[][]]>) {
    const at = await look(film({ align: 'after', ...how }), T + 80);
    [[20, 10], [140, 10], [20, 80], [140, 80]].forEach(([x, y], i) => near(at(x!, y!), [topLeft, topRight, bottomLeft, bottomRight][i]!));
  }
  const small = await look(film({ type: 'push', align: 'after' }, { width: 80, height: 40 }), T + 80);
  near(small(50, 45), blue); near(small(110, 45), red); near(small(10, 45), [0, 0, 0]); near(small(150, 45), [0, 0, 0]);
  // Every kind begins with the old picture and ends with the new one.
  for (const type of PASSAGES) {
    const long = film({ type, length: 1600, align: 'center', ease: 'power4.inOut' });
    near((await look(long, 160))(30, 30), red, 30);
    near((await look(long, 1760))(30, 30), blue, 30);
  }
});

test('gradings pass from one to the other, and clips that shine keep shining', async () => {
  const grey = { id: 'back', type: 'shape', width: W, height: H, fill: '#808080' } as Layer;
  const grade = (id: string, exposure: number, at: number, more: object = {}): Layer => ({ id, type: 'adjust', at, length: 1000, effects: [{ type: 'grade', exposure }], ...more });
  const film = cut(grade('one', 1, 0), grade('two', -1, 1000, { transition: { type: 'wipe', length: 200, softness: 0, ease: 'linear', align: 'after' } }));
  film.layers.unshift(grey);
  const at = await look(film, 1080);
  near(at(20, 45), [92, 92, 92], 3); near(at(140, 45), [176, 176, 176], 3);
  const light = cut(plate('one', '#404040', { blend: 'add' }), plate('two', '#404040', { blend: 'add', transition: { length: 200, align: 'after' } }));
  light.layers.unshift(grey);
  const lone = (await look(light, 500))(80, 45);
  assert.ok(lone[0] > 135);
  near((await look(light, 1080))(80, 45), lone, 2);
});

test('a group that has nothing more to show keeps its last picture', async () => {
  const inner = (id: string, fill: string): Layer => ({ id, type: 'group', at: id === 'one' ? 0 : 1000, length: 1000, layers: [{ id: `${id}_V1`, type: 'group', track: 'picture', layers: [{ id: `${id}_clip`, type: 'shape', width: W, height: H, fill, length: 1000 }] }] });
  const film = cut(inner('one', '#ff0000'), { ...inner('two', '#0000ff'), transition: { type: 'wipe', length: 400, softness: 0, ease: 'linear' } });
  const at = await look(film, 1000);
  near(at(20, 45), [0, 0, 255]); near(at(150, 45), [255, 0, 0]);
});

const noise = (seconds: number, seed: number): Samples => { let s = seed; const x = Float32Array.from({ length: seconds * RATE }, () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s / 2 ** 31) * 0.3; }); return { left: x, right: x }; };
const power = (x: Float32Array, from: number, to: number) => { let sum = 0; for (let i = Math.round(from * RATE); i < to * RATE; i++) sum += x[i]! ** 2; return Math.sqrt(sum / ((to - from) * RATE)); };

test('sounds fade into each other without a hole or a bump', () => {
  const [cat, dog] = [noise(10, 7), noise(10, 99)];
  const heard = (film: Film) => mix(film, (id) => (id === 'cat' ? cat : dog)).left;
  const film = edit(two(), { transition: 'dog', length: 800 }).film;
  const parts = placeSounds(film);
  assert.deepEqual(parts.map((p) => [p.from, p.to, ...p.wide].map(Math.round)), [[0, 2000, 0, 2400], [2000, 4000, 1600, 4000]]);
  const usual = power(cat.left, 0, 5);
  const out = heard(film);
  for (let t = 1.5; t < 2.5; t += 0.05) assert.ok(Math.abs(20 * Math.log10(power(out, t, t + 0.05) / usual)) < 0.6, `${t}: ${power(out, t, t + 0.05) / usual}`);
  // Before the cut the new one is there already, and after it the old one still is.
  const one = mix(film, () => dog, { only: new Set(['dog_sound']) }).left;
  assert.ok(power(one, 1.62, 1.7) > 0.001 && power(one, 1.9, 2) > usual * 0.5 && power(one, 1.5, 1.59) === 0);
  assert.equal(one[Math.round(3 * RATE)], dog.left[Math.round(2 * RATE)], 'it plays what it did before');

  // Where a file has nothing more, that side is done by the cut.
  const bare = edit(empty(), { clip: 'cat', from: 8000, to: 10_000 }, { clip: 'dog', from: 0, to: 2000 }, { transition: 'dog', length: 800 }).film;
  assert.deepEqual(placeSounds(bare).map((p) => p.wide.map(Math.round)), [[0, 2000], [2000, 4000]]);
  const quiet = heard(bare);
  assert.ok(power(quiet, 1.99, 2.01) < usual * 0.2 && power(quiet, 1.5, 1.55) > usual * 0.9);

  // The halves of one sound go on as if nothing was there.
  const split = edit(two(), { split: 'cat', T: 1000 }, { transition: 'cat2', length: 600 }).film;
  assert.deepEqual([...heard(split).slice(0, 2 * RATE)].map((v, i) => Math.abs(v - cat.left[RATE + i]!)).slice(200, -200).filter((d) => d > 1e-5).length, 0);
});

test('the sound inside of clips made of several fades as well, at any speed', () => {
  const [cat, dog] = [noise(10, 7), noise(10, 99)];
  const usual = power(cat.left, 0, 5);
  const film = edit(two(), { group: ['cat', 'cat_sound'], as: 'first' }, { trim: 'first', to: 1500 }, { shift: 'dog', by: -500 }, { transition: 'dog', length: 600 }).film;
  const out = mix(film, (id) => (id === 'cat' ? cat : dog), { only: new Set(['cat_sound']) }).left;
  assert.ok(power(out, 1.1, 1.18) > usual * 0.95 && power(out, 1.55, 1.7) > usual * 0.1 && power(out, 1.55, 1.7) < usual * 0.65 && power(out, 1.81, 2) === 0, 'it goes on after its end');
  const fast = edit(two(), { speed: 'dog', by: 2 }, { transition: 'dog', length: 400 }).film;
  const parts = placeSounds(fast);
  assert.deepEqual(parts[1]!.wide.map(Math.round), [1800, 3000]);
  const bent = mix(fast, (id) => (id === 'cat' ? cat : dog)).left;
  for (let t = 1.7; t < 2.3; t += 0.1) assert.ok(Math.abs(20 * Math.log10(power(bent, t, t + 0.1) / usual)) < 1.5, `${t}`);
});
