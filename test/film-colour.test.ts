import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import './own-cache.ts';
import { readCube, throughCube } from '../src/film/cube.ts';
import { Desk } from '../src/film/desk.ts';
import { newFilm, walk, type Film } from '../src/film/format.ts';
import { matchTo, saveCube, setRecorded, setView } from '../src/film/host/colour.ts';
import { bringIn } from '../src/film/host/media.ts';
import { Rig } from '../src/film/host/rig.ts';
import { likeness, matching } from '../src/film/match.ts';
import { findProgram, run } from '../src/programs.ts';

/** OpenColorIO and OpenImageIO are fetched with "npm run tools"; without them these tests have nothing to try. */
const skip = (() => { try { findProgram('ociobakelut'); findProgram('oiiotool'); return false; } catch (error) { return (error as Error).message; } })();
let desk: Desk;
let rig: Rig;
const dir = mkdtempSync(join(tmpdir(), 'jatraa-colour-test-'));
const GREY = 0.18, WHITE = 0.9;
const encode = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** Sony's own formula. */
const slog3 = (v: number) => (v >= 0.01125 ? (420 + Math.log10((v + 0.01) / 0.19) * 261.5) / 1023 : (v * (171.2102946929 - 95) / 0.01125 + 95) / 1023);
/** Three grey fields next to each other, as a 16 bit PNG. */
const fields = async (file: string, values: number[]) => { const px = Buffer.alloc(values.length * 32 * 32 * 6); for (let y = 0; y < 32; y++) for (let x = 0; x < values.length * 32; x++) for (let c = 0; c < 3; c++) px.writeUInt16BE(Math.round(values[Math.floor(x / 32)]! * 65535), (y * values.length * 32 + x) * 6 + c * 2); await run('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb48be', '-s', `${values.length * 32}x32`, '-i', '-', join(dir, file)], { input: px }); return join(dir, file); };
/** The colours at some places of the film, 0 to 1. */
const shown = async (places: Array<[number, number]>, film: Film = desk.film): Promise<number[][]> => { const { body } = await rig.shoot('frame', { T: 0, scale: 1, samples: 1, pixels: 'rgba', bare: false }, { film }); return places.map(([x, y]) => { const at = (Math.round(y + film.height / 2) * film.width + Math.round(x + film.width / 2)) * 4; return [body[at]! / 255, body[at + 1]! / 255, body[at + 2]! / 255]; }); };
const near = (a: number, b: number, within: number, what: string) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a.toFixed(3)} is not ${b.toFixed(3)}`);

before(async () => { if (skip) return; desk = Desk.create(join(dir, 'film'), newFilm('Colour', { width: 384, height: 216, fps: 30, length: 1000, background: '#000000' })); rig = await Rig.open(desk); });
after(async () => { if (skip) return; await rig.close(); desk.close(); });

test('a clip recorded in log shows what was in front of the camera', { skip }, async () => {
  const { film, media } = await bringIn(desk.folder, desk.film, await fields('log.png', [slog3(0.02), slog3(GREY), slog3(WHITE)]));
  desk.change(null, 'Add it', { ...film, layers: [{ id: 'shot', type: 'image', src: media.id, width: 384, height: 128, fit: 'fill' }] });
  const at: Array<[number, number]> = [[-128, 0], [0, 0], [128, 0]];
  const { lines } = await setRecorded(desk, null, ['shot'], 's-log3', 'plain');
  assert.match(lines[0]!, /shot is now read as S-Log3/);
  for (const [i, light] of [0.02, GREY, WHITE].entries()) for (const c of [0, 1, 2]) near((await shown(at))[i]![c]!, encode(light), 0.012, `field ${i}`);
  await setRecorded(desk, null, ['shot'], 'S-Log3');
  const [dark, grey, white] = await shown(at) as [number[], number[], number[]];
  for (const one of [dark, grey, white]) near(Math.max(...one), Math.min(...one), 0.012, 'grey stays grey through the film-like view');
  assert.ok(dark[0]! < grey[0]! && grey[0]! < white[0]! && white[0]! < 0.95, 'white leaves room for what is brighter');
  const { step } = await setRecorded(desk, null, ['shot'], null);
  assert.equal(desk.film.layers[0]!.effects, undefined);
  desk.undo(null, step!.id);
  assert.equal([...walk(desk.film.layers)][0]!.layer.effects?.[0]?.id, 'recorded');
  await assert.rejects(setRecorded(desk, null, ['shot'], 'S-Log4'), /Did you mean "S-Log3"/);
});

test('light above white rolls off in the film-like view instead of clipping', { skip }, async () => {
  const lamp: Film = { ...newFilm('Lamp', { width: 384, height: 216, fps: 30, length: 1000, background: '#000000' }), layers: [{ id: 'ramp', type: 'shader', width: 384, height: 216, code: 'vec4 paint(vec2 p, vec2 uv, float t) { return vec4(vec3(1.0, 0.6, 0.3) * exp2(uv.x * 6.0 - 2.0), 1.0); }' }] };
  desk.change(null, 'A lamp', lamp);
  const at: Array<[number, number]> = [[40, 0], [80, 0], [120, 0], [180, 0]];
  const clipped = await shown(at);
  assert.equal(clipped[2]![0], 1, 'it clips without the view');
  await setView(desk, null, 'film');
  const rolled = await shown(at);
  for (let i = 1; i < rolled.length; i++) assert.ok(rolled[i]![1]! > rolled[i - 1]![1]!, 'every step brighter');
  assert.ok(rolled[2]![0]! < 1);
  assert.equal(desk.film.layers.at(-1)!.id, 'view');
  desk.undo(null);
  assert.equal(desk.film.layers.length, 1, 'one step back takes the layer and its LUT off');
  assert.equal(desk.film.media?.length ?? 0, 0);
});

test('colours come closer to those of another picture, and stay whole', () => {
  const noise = (seed: number) => { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; };
  const picture = (tone: (v: number, r: () => number) => number[]) => { const r = noise(7); const px = new Uint8Array(4000 * 4); for (let i = 0; i < 4000; i++) px.set([...tone(r(), r).map((c) => Math.max(0, Math.min(255, Math.round(c * 255)))), 255], i * 4); return px; };
  const flat = picture((v, r) => [0.3 + v * 0.35 + r() * 0.05, 0.32 + v * 0.35 + r() * 0.05, 0.36 + v * 0.35 + r() * 0.05]);
  const warm = picture((v, r) => [0.1 + v * 0.88 + r() * 0.02, 0.07 + v * 0.7 + r() * 0.02, 0.06 + v * 0.45 + r() * 0.02]);
  const [mine, theirs] = [likeness([flat]), likeness([warm])];
  const change = matching(mine, theirs);
  const mean = (px: Uint8Array, through: (c: [number, number, number]) => ArrayLike<number> = (c) => c) => { const sum = [0, 0, 0]; for (let i = 0; i < px.length; i += 4) { const c = through([px[i]! / 255, px[i + 1]! / 255, px[i + 2]! / 255]); for (let k = 0; k < 3; k++) sum[k] = sum[k]! + c[k]! / (px.length / 4); } return sum; };
  const [before, now, goal] = [mean(flat), mean(flat, change), mean(warm)];
  const off = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]!));
  assert.ok(off(now, goal) < off(before, goal) * 0.4, `${now.map((v) => v.toFixed(2))} towards ${goal.map((v) => v.toFixed(2))} from ${before.map((v) => v.toFixed(2))}`);
  let last = -1;
  for (let v = 0; v <= 1.0001; v += 0.05) { const [r, g, b] = Array.from(change([v, v, v])) as [number, number, number]; const light = 0.2126 * r + 0.7152 * g + 0.0722 * b; assert.ok(light >= last - 0.004, 'brighter stays brighter'); assert.ok(Math.min(r, g, b) >= -1e-6 && Math.max(r, g, b) <= 1 + 1e-6); last = light; }
});

test('a film takes on the colours of a picture, and its look can leave as a LUT', { skip }, async () => {
  await run('magick', ['-size', '320x200', 'gradient:#ffb060-#2a1008', join(dir, 'dusk.png')]);
  desk.change(null, 'Begin again', newFilm('Match', { width: 384, height: 216, fps: 30, length: 1000, background: '#000000' }));
  const { film, media } = await bringIn(desk.folder, desk.film, join(dir, 'dusk.png'));
  desk.change(null, 'Cool fields', { ...film, layers: [0, 1, 2, 3].map((i) => ({ id: `f${i}`, type: 'shape' as const, width: 96, height: 216, x: -144 + i * 96, fill: ['#1c2a3a', '#40566e', '#7f98b0', '#c9d6e2'][i]! })) });
  const at: Array<[number, number]> = [[-144, 0], [-48, 0], [48, 0], [144, 0]];
  const cool = await shown(at);
  const { lines } = await matchTo(rig, null, { like: media.id });
  assert.equal(lines.length, 3);
  const warm = await shown(at);
  for (const i of [1, 2]) assert.ok(warm[i]![0]! - warm[i]![2]! > cool[i]![0]! - cool[i]![2]! + 0.1, `field ${i} got warmer`);
  desk.edit(null, [{ set: 'match', grade: { contrast: 1.15, saturation: 0.9 } }]);
  const graded = await shown(at);
  const { file, left } = await saveCube(rig, 'match', undefined, 33);
  assert.deepEqual([file, left], ['renders/Match match.cube', []]);
  const cube = readCube(readFileSync(join(desk.folder, file), 'utf8'));
  for (const [i, c] of cool.entries()) for (const [k, v] of Array.from(throughCube(cube, c as [number, number, number])).entries()) near(v, graded[i]![k]!, 0.016, `field ${i} through the saved LUT`);
  await assert.rejects(saveCube(rig, 'f0'), /has no effect that a LUT can hold/);

  // What works only on a part of the picture is no matter of colour alone. Curves are.
  desk.edit(null, [{ set: 'f3', effects: [{ type: 'grade', curveAll: [[0, 0], [0.8, 0.4], [1, 1]] }, { type: 'grade', id: 'sky', exposure: -2, mask: 'ellipse' }, { type: 'blur' }] }]);
  const part = await saveCube(rig, 'f3', 'renders/part');
  assert.deepEqual([part.file, part.left], ['renders/part.cube', ['sky (works only on a part of the picture)', 'blur']]);
  for (const c of throughCube(readCube(readFileSync(join(desk.folder, part.file), 'utf8')), [0.8, 0.8, 0.8])) near(c, 0.4, 0.004, 'the curve is in it');
});

test('looks of other programs and pictures in linear light can be added', { skip }, async () => {
  writeFileSync(join(dir, 'night.cc'), '<ColorCorrection id="night"><SOPNode><Slope>0.5 0.5 1</Slope><Offset>0 0 0</Offset><Power>1 1 1</Power></SOPNode><SatNode><Saturation>1</Saturation></SatNode></ColorCorrection>');
  const { media: look } = await bringIn(desk.folder, desk.film, join(dir, 'night.cc'));
  assert.deepEqual([look.kind, look.file], ['lut', 'media/night.cube']);
  const [r, g, b] = Array.from(throughCube(readCube(readFileSync(join(desk.folder, look.file), 'utf8')), [0.6, 0.6, 0.6])) as [number, number, number];
  near(r, 0.3, 0.005, 'red'); near(g, 0.3, 0.005, 'green'); near(b, 0.6, 0.005, 'blue');
  for (const [name, light, expected] of [['grey', 0.18, encode(0.18)], ['bright', 6, null]] as const) {
    await run('oiiotool', ['--pattern', `constant:color=${light},${light},${light}`, '32x32', '3', '-d', 'half', '-o', join(dir, `${name}.exr`)]);
    const { media } = await bringIn(desk.folder, desk.film, join(dir, `${name}.exr`));
    const { stdout } = await run('magick', [join(desk.folder, media.file), '-format', '%[fx:p{8,8}.r] %[fx:p{8,8}.b]', 'info:']);
    const [red, blue] = stdout.toString().split(' ').map(Number) as [number, number];
    near(red, blue, 0.01, 'neutral');
    if (expected === null) assert.ok(red > 0.8 && red < 1, `light of 6 rolls off to ${red}`); else near(red, expected, 0.006, 'grey');
  }
  writeFileSync(join(dir, 'broken.3dl'), 'not a lut');
  await assert.rejects(bringIn(desk.folder, desk.film, join(dir, 'broken.3dl')), /OpenColorIO cannot read this file/);
});
