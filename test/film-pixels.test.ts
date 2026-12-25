import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { parseColor, toEncoded, toOklab } from '../src/film/color.ts';
import { applyEdits, type Edit } from '../src/film/edit.ts';
import { EFFECTS, MARKS, newFilm, PASSAGES, SOUND_EFFECTS, TYPES, type Film, type Layer } from '../src/film/format.ts';
import { equal } from '../src/film/history.ts';
import { Camera } from '../src/film/host/camera.ts';
import { LocalServer } from '../src/film/host/server.ts';
import { LOOKS } from '../src/film/library/looks.ts';
import { MOVES } from '../src/film/library/moves.ts';
import { cycleOf, PIXELS } from '../src/film/library/pixels.ts';
import { page, PAGE_NOTES } from '../src/film/library/reference.ts';
import { guides, lookUp } from '../src/film/library/shelf.ts';
import { TREATMENTS } from '../src/film/library/treatments.ts';
import { readFilm } from '../src/film/project.ts';

/** Pictures that move by their colours alone: the effect `cycle`, the scenes, and the verb `pixel`. */
let server: LocalServer;
let camera: Camera;
before(async () => { server = await LocalServer.start(); camera = await Camera.open(server); });
after(async () => { await camera.close(); server.close(); });

const [W, H] = [160, 90];
type Rgb = [number, number, number];
interface Picture { width: number; height: number; at(x: number, y: number): Rgb; data: Buffer }
async function shoot(T: number, scale = 1): Promise<Picture> {
  const { body: data } = await camera.ask('frame', { T, scale, pixels: 'rgba', bare: false });
  const width = Math.round(size[0] * scale);
  return { width, height: data.length / 4 / width, data, at: (x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)] as Rgb };
}
let size: [number, number] = [W, H];
async function put(film: Film) { size = [film.width, film.height]; await camera.load(film); }
const film = (layers: Layer[], more: Partial<Film> = {}) => newFilm('pixels', { width: W, height: H, background: '#000000', length: 20_000, layers, ...more });
const rgb = (hex: string): Rgb => parseColor(hex)!.slice(0, 3).map((c) => Math.round(toEncoded(c) * 255)) as Rgb;
const near = (got: Rgb, hex: string, what = '', within = 2) => assert.ok(got.every((v, i) => Math.abs(v - rgb(hex)[i]!) <= within), `${what} ${got} is not ${rgb(hex)}`);
const [RED, GREEN, BLUE, GREY] = ['#ff0000', '#00ff00', '#0000ff', '#808080'];
const row = (...colors: string[]) => ({ gradient: 'linear', stops: colors.map((c, i) => [i / Math.max(1, colors.length - 1), c]) });
/** Upright stripes of 40 pixels in one group. */
const stripes = (colors: string[], effect: object): Layer => ({ id: 'art', type: 'group', layers: colors.map((fill, i): Layer => ({ id: `s${i}`, type: 'shape', shape: 'rect', width: 40, height: H, x: (i - (colors.length - 1) / 2) * 40, fill })), effects: [{ type: 'cycle', size: 0, ...effect }] });
const flat = (effect: object, fill: unknown = '#808080', more: Partial<Layer> = {}): Layer => ({ id: 'flat', type: 'shape', shape: 'rect', width: W, height: H, fill, effects: [{ type: 'cycle', ...effect }], ...more });
const lightness = ({ data }: Picture) => { let sum = 0; for (let i = 0; i < data.length; i += 4) sum += data[i + 1]!; return sum / (data.length / 4) / 255; };

test('colours move on by one while every pixel stays, and other colours are left alone', async () => {
  const art = (more: object) => film([stripes([RED, GREEN, BLUE, GREY], { by: 'color', colors: row(RED, GREEN, BLUE), steps: 0, speed: 1, blend: 0, ...more })]);
  const seen = async (T: number) => { const p = await shoot(T); return [20, 60, 100, 140].map((x) => p.at(x, 45)); };
  const are = (got: Rgb[], want: string[], what: string) => got.forEach((c, i) => near(c, want[i]!, `${what}, stripe ${i}:`));
  await put(art({}));
  are(await seen(0), [RED, GREEN, BLUE, GREY], 'at first');
  are(await seen(900), [RED, GREEN, BLUE, GREY], 'before the step');
  are(await seen(1000), [BLUE, RED, GREEN, GREY], 'after one');
  are(await seen(3000), [RED, GREEN, BLUE, GREY], 'once around');
  await put(art({ speed: -1 }));
  are(await seen(1000), [GREEN, BLUE, RED, GREY], 'backwards');
  await put(art({ back: true }));
  are(await seen(1000), [GREEN, RED, GREEN, GREY], 'there and back');
  await put(art({ speed: 0, into: row('#102030', '#405060', '#708090') }));
  are(await seen(500), ['#102030', '#405060', '#708090', GREY], 'by night');
  // Fading instead of jumping, and faded in the way colours look and not in the way they are stored.
  await put(art({ blend: 1 }));
  const [half] = await seen(500);
  assert.ok(half![0] > 90 && half![2] > 90 && half![1] < 160, `between red and blue: ${half}`);
  // Keys on shift move it to a beat.
  await put(art({ speed: 0, shift: { keys: [{ t: 0, v: 0 }, { t: 500, v: 1, ease: 'hold' }] } }));
  are(await seen(400), [RED, GREEN, BLUE, GREY], 'before the beat');
  are(await seen(500), [BLUE, RED, GREEN, GREY], 'on the beat');
});

test('bands run the way they are told, from light, place, middle and direction', async () => {
  /** Where along the middle line it is brightest. */
  const brightest = (p: Picture, x0 = 0, x1 = W) => { let [best, at] = [-1, 0]; for (let x = x0; x < x1; x++) { const v = p.at(x, 45)[1]; if (v > best) [best, at] = [v, x]; } return at; };
  const band = { colors: row('#000000', '#ffffff', '#000000'), steps: 32, size: 0 };
  await put(film([flat({ ...band, by: 'place', angle: 0, length: W, speed: 8 })]));
  const [a, b] = [brightest(await shoot(500)), brightest(await shoot(1500))];
  assert.ok(Math.abs(b - a - 40) <= 6, `eight colours of 32 are a quarter of the way to the right: ${a} to ${b}`);
  await put(film([flat({ ...band, by: 'middle', length: 80, speed: 8 })]));
  const [c, d] = [brightest(await shoot(0), 80), brightest(await shoot(500), 80)];
  assert.ok(d > c + 5, `outwards: ${c} to ${d}`);
  await put(film([flat({ ...band, by: 'light', speed: 0 }, { gradient: 'linear', angle: 0, stops: [[0, '#000000'], [1, '#ffffff']] })]));
  const lit = await shoot(0);
  assert.ok(Math.abs(brightest(lit) - 80) < 26 && lit.at(2, 45)[1] < 60 && lit.at(157, 45)[1] < 60, 'the middle tone has the middle colour');
  await put(film([flat({ ...band, by: 'turn', repeat: 4, speed: 4 })]));
  assert.notDeepEqual((await shoot(0)).data, (await shoot(1000)).data);
});

test('a picture is in one state for a whole frame, also when things near it move', async () => {
  const mover: Layer = { id: 'mover', type: 'shape', shape: 'rect', width: 10, height: 10, y: 30, fill: '#ffffff', x: { keys: [{ t: 0, v: -400 }, { t: 1000, v: 400, ease: 'linear' }] } };
  await put(film([mover, stripes([RED, GREEN, BLUE, GREY], { by: 'color', colors: row(RED, GREEN, BLUE), steps: 0, speed: 60, blend: 0 })], { fps: 30, shutter: { angle: 360 } }));
  for (const T of [100, 133.333, 500, 766.667]) for (const x of [20, 60, 100]) {
    const got = (await shoot(T)).at(x, 10);
    assert.ok([RED, GREEN, BLUE].some((c) => got.every((v, i) => Math.abs(v - rgb(c)[i]!) <= 2)), `${got} at ${T} is two colours at once`);
  }
});

test('halftones print light as large marks, or dark ones as ink, right to the border of the picture', async () => {
  const printed = async (effect: object, fill: string) => { await put(film([flat({ colors: '#ffffff', speed: 0, size: 12, mark: 'dot', ...effect }, fill)])); return shoot(0); };
  const covered = async (effect: object, fill: string) => lightness(await printed(effect, fill));
  for (const mark of MARKS.filter((m) => m !== 'square')) {
    const [dark, mid, light] = [await covered({ mark }, '#202020'), await covered({ mark }, '#808080'), await covered({ mark }, '#f0f0f0')];
    assert.ok(dark < mid && mid < light, `${mark}: ${dark}, ${mid}, ${light}`);
    assert.ok(await covered({ mark, ink: true }, '#202020') > await covered({ mark, ink: true }, '#f0f0f0'), `${mark} as ink`);
  }
  assert.ok(await covered({}, '#ffffff') > 0.995, 'white is covered whole');
  // Paper has no holes, though the cells are turned and do not fit the frame.
  for (const screen of [0, 15, 45]) { const p = await printed({ screen, size: 17, paper: '#00ff00', colors: '#00ff00' }, '#808080'); for (const [x, y] of [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1], [80, 0], [0, 45], [W - 1, 45], [80, H - 1]] as const) near(p.at(x, y), GREEN, `screen ${screen}, ${x} ${y}:`); }
  // A picture that is smaller than the frame keeps its size.
  await put(film([flat({ colors: '#ffffff', speed: 0, size: 17, screen: 45, mark: 'dot', paper: '#00ff00' }, '#808080', { width: 100, height: 50 })]));
  const small = await shoot(0);
  near(small.at(28, 45), '#000000'); near(small.at(80, 18), '#000000');
  assert.ok(small.at(31, 45)[1] > 200 && small.at(80, 21)[1] > 200 && small.at(128, 45)[1] > 200);
  // The marks can also follow what passes instead of the picture.
  await put(film([flat({ colors: '#ffffff', steps: 32, speed: 16, by: 'place', angle: 0, length: 320, size: 10, mark: 'dot', swell: 1 }, '#808080')]));
  const share = (p: Picture, x0: number) => { let sum = 0; for (let y = 0; y < H; y++) for (let x = x0; x < x0 + 40; x++) sum += p.at(x, y)[1]; return sum / (40 * H * 255); };
  const [first, later] = [await shoot(0), await shoot(1000)];
  assert.ok(Math.abs(share(first, 0) - share(later, 0)) > 0.1, 'they grow and shrink');
  // Its own colours stay.
  near((await printed({ own: 1, colors: '#ffffff' }, '#ff0000')).at(86, 51), RED, 'own colour:'); // in the middle of a dot
});

test('a scene is the same picture at any size, follows its pixel size, and only its colours move', async () => {
  const at = async (width: number, height: number, scale: number, more: Edit[] = [], T = 1000) => { const { film: made } = applyEdits(newFilm('scene', { width, height, length: 5000, background: '#000000' }), [{ pixel: 'clouds' }, ...more]); await put(made); return shoot(T, scale); };
  const apart = (a: Picture, b: Picture) => { assert.equal(a.data.length, b.data.length); let sum = 0; for (let i = 0; i < a.data.length; i++) sum += Math.abs(a.data[i]! - b.data[i]!); return sum / a.data.length; };
  const [hd, uhd] = [await at(1920, 1080, 0.25), await at(3840, 2160, 0.125)];
  assert.ok(apart(hd, uhd) < 6, `4K differs by ${apart(hd, uhd)}`);
  /** How many squares of so many pixels hold a single colour, but for the fine noise that hides steps in eight bits. */
  const whole = (p: Picture, cell: number) => { let [same, all] = [0, 0]; for (let y = 0; y + cell <= p.height; y += cell) for (let x = 0; x + cell <= p.width; x += cell) { all++; const first = p.at(x, y); let one = true; for (let j = 0; j < cell && one; j++) for (let i = 0; i < cell && one; i++) one = p.at(x + i, y + j).every((v, k) => Math.abs(v - first[k]!) <= 2); same += Number(one); } return same / all; };
  assert.ok(whole(await at(960, 540, 1, [{ set: 'clouds', 'cycle.size': 10 }]), 10) > 0.99, 'the drawing goes by the pixels of the cycle');
  // The number of a pixel never changes: after a whole round the picture is the same again.
  const { steps, speed } = PIXELS.clouds!.cycle as { steps: number; speed: number };
  const [now, round, between] = [await at(960, 540, 0.5, [], 0), await at(960, 540, 0.5, [{ film: { length: 20_000 } }], (steps / speed) * 1000), await at(960, 540, 0.5, [], 1500)];
  assert.ok(apart(now, round) < 0.6 && apart(now, between) > 3, `${apart(now, round)}, ${apart(now, between)}`);
  // What a scene says is still stays still.
  const { film: town } = applyEdits(newFilm('town', { width: 960, height: 540, length: 20_000, background: '#000000' }), [{ pixel: 'city', speed: 3 }]);
  await put(town);
  const [one, two] = [await shoot(0), await shoot(2000)];
  const wall = rgb(PIXELS.city!.still!.near!);
  let [walls, changed, lamps] = [0, 0, 0];
  for (let i = 0; i < one.data.length; i += 4) { const same = [0, 1, 2].every((k) => one.data[i + k] === two.data[i + k]); if (!same) lamps++; if ([0, 1, 2].every((k) => Math.abs(one.data[i + k]! - wall[k]!) <= 2)) { walls++; if (!same) changed++; } }
  assert.ok(walls > 50_000 && lamps > 1000, `${walls} of wall, ${lamps} lamps`);
  assert.equal(changed, 0, 'walls do not light up');
});

test('every ready-made one draws, moves, prints, and is the same film after it was saved', async () => {
  const base = applyEdits(newFilm('all', { width: 480, height: 270, length: 4000, background: '#101828' }), [{ add: { id: 'title', type: 'text', text: 'AMA', size: 150, weight: 900 } }]).film;
  for (const [name, { code, open, about, cycle }] of Object.entries(PIXELS)) for (const mark of [undefined, 'dot'] as const) {
    const edits: Edit[] = [{ pixel: name, as: 'it', ...(mark ? { mark } : {}) }];
    const { film: made } = applyEdits(newFilm(name, { width: 480, height: 270, length: 4000, background: '#101828' }), edits);
    assert.ok(equal(readFilm(JSON.parse(JSON.stringify(made))), made), name);
    await put(made);
    const [a, b] = [await shoot(400), await shoot(2100)];
    const { problems } = await camera.json<{ problems: Record<string, string> }>('problems');
    assert.deepEqual(problems, {}, name);
    assert.ok(!a.data.equals(b.data), `${name} stands still`);
    let drawn = 0;
    for (let i = 0; i < a.data.length; i += 4) if (Math.abs(a.data[i]! - 16) + Math.abs(a.data[i + 1]! - 24) + Math.abs(a.data[i + 2]! - 40) > 12) drawn++;
    const share = drawn / (a.data.length / 4);
    assert.ok(open ? share > 0.0005 && share < 0.95 : mark || share > 0.9, `${name}${mark ? ' as dots' : ''} fills ${share}`);
    // A row that runs around closes, so that nobody sees where it begins.
    const stops = (cycle.colors as { stops: Array<[number, string]> }).stops;
    if (!mark && !cycle.back && !cycle.swell && Number(cycle.steps) > 0 && cycle.blend !== 0 && !open) { const [p, q] = [toOklab(parseColor(stops[0]![1])!), toOklab(parseColor(stops.at(-1)![1])!)]; assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.12, `${name} jumps where its colours begin again`); }
    if (!code) { const { film: worn } = applyEdits(base, [{ pixel: name, on: 'title' }]); await put(worn); const p = await shoot(500); assert.ok(p.at(2, 2).every((v, i) => v === [16, 24, 40][i]), `${name} stays inside the title`); }
    assert.ok(about.length > 15);
  }
});

test('the verb puts a cycle where it belongs, exchanges it and takes it off', () => {
  const begin = applyEdits(newFilm('verb', { length: 4000 }), [{ add: { id: 'title', type: 'text', text: 'Hi', effects: [{ type: 'grade', contrast: 1.1 }, { type: 'glow' }] } }, { add: { id: 'eye', type: 'camera' } }, { add: { id: 'wind', type: 'sound', make: 'drone' } }]).film;
  const tried = (edits: Edit[], from = begin) => applyEdits(from, edits);
  const kinds = (made: Film) => made.layers.find((l) => l.id === 'title')!.effects!.map((e) => e.type);
  const { film: worn, notes } = tried([{ pixel: 'molten', on: 'title', speed: 20 }]);
  assert.deepEqual(kinds(worn), ['grade', 'cycle', 'glow'], 'after what corrects, before what lies around');
  assert.match(notes.join('\n'), /title\.cycle\.speed/);
  const other = tried([{ pixel: 'ice', on: 'title' }], worn).film;
  assert.deepEqual(kinds(other), ['grade', 'cycle', 'glow'], 'one takes the place of the other');
  assert.equal(other.layers[0]!.effects![1]!.speed, PIXELS.ice!.cycle.speed);
  assert.deepEqual(kinds(tried([{ pixel: null, on: 'title' }], other).film), ['grade', 'glow']);
  const { film: two } = tried([{ pixel: 'halftone pulse' }, { pixel: 'halftone pulse' }, { pixel: 'stars', at: 500, length: 900 }]);
  assert.deepEqual(two.layers.map((l) => l.id).filter((id) => /pulse|stars/.test(id)), ['halftone-pulse', 'halftone-pulse2', 'stars']);
  assert.deepEqual([two.layers.find((l) => l.id === 'stars')!.at, two.layers.find((l) => l.id === 'stars')!.length], [500, 900]);
  const refused = (edits: Edit[], why: RegExp) => assert.throws(() => tried(edits), why);
  refused([{ pixel: 'waterfal' }], /Did you mean "waterfall"/);
  refused([{ pixel: 'toString' }], /There is no pixel motion "toString"/);
  refused([{ pixel: 'waterfall', on: 'title' }], /scene of its own.*molten/s);
  refused([{ pixel: 'molten', on: 'title', at: 300 }], /"at" is for a new layer/);
  refused([{ pixel: 'molten', on: 'eye' }], /camera, which has no surface/);
  refused([{ pixel: 'molten', on: 'wind' }], /heard, not seen/);
  refused([{ pixel: null }], /from which layers/);
  refused([{ pixel: null, on: 'title' }], /title has no cycle/);
  refused([{ pixel: 'sea', mark: 'blob' }], /mark must be one of square, dot/);
  refused([{ pixel: 'sea', size: 0 }], /at least 1/);
  refused([{ pixel: 'sea', as: 'title' }], /There is a layer title already/);
  // Small films get small pixels, and never none.
  assert.deepEqual([cycleOf('sea', 2160).size, cycleOf('sea', 1080).size, cycleOf('sea', 90).size], [12, 6, 1]);
});

test('each name means one thing in the library, and agents find all of it', () => {
  for (const name of Object.keys(PIXELS)) {
    const also = [[LOOKS, 'look'], [MOVES, 'move'], [TREATMENTS, 'treatment'], [EFFECTS, 'effect'], [SOUND_EFFECTS, 'sound effect'], [TYPES, 'type']].filter(([list]) => name in (list as object)).map(([, what]) => what);
    assert.deepEqual([...also, ...((PASSAGES as readonly string[]).includes(name) ? ['transition'] : []), ...(guides().some((g) => g.name === name) ? ['guide'] : []), ...(PAGE_NOTES.some(([n]) => n === name) ? ['page'] : [])], [], name);
    assert.match(page(name)!, new RegExp(`"pixel": "${name}"`));
    assert.ok(lookUp('cycles').includes(`  ${name}  `), name);
  }
  assert.match(lookUp('pixels'), /big square pixels/, 'the effect of that name is still found');
  assert.match(lookUp('cycle'), /colour cycling[\s\S]*swell/);
});
