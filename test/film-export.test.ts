import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import './own-cache.ts';
import { Desk } from '../src/film/desk.ts';
import { exportFilm } from '../src/film/export.ts';
import { newFilm } from '../src/film/format.ts';
import { bringIn, examine } from '../src/film/host/media.ts';
import { addAll } from '../src/film/host/toolbox.ts';
import { Rig } from '../src/film/host/rig.ts';
import { Sounds } from '../src/film/host/sounds.ts';
import { RATE } from '../src/film/sound/samples.ts';
import { run } from '../src/programs.ts';

let desk: Desk;
let rig: Rig;
const dir = mkdtempSync(join(tmpdir(), 'jatraa-export-'));
before(async () => { desk = Desk.create(join(dir, 'film'), newFilm('Clip', { width: 320, height: 180, fps: 30, length: 1500, background: '#000000' })); rig = await Rig.open(desk); });
after(async () => { await rig.close(); desk.close(); });

/** The brightness in the middle of a decoded picture. */
const grey = async (args: string[]) => { const { stdout } = await run('ffmpeg', ['-v', 'error', ...args, '-frames:v', '1', '-vf', 'crop=8:8,scale=1:1,format=gray', '-f', 'rawvideo', '-']); return stdout[0]!; };

test('files are examined and copied into the film, each once', async () => {
  const clip = join(dir, 'a clip.mp4');
  // Frame n has brightness 4n + 16, so that every frame can be told from its neighbours.
  await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=320x180:r=30:d=2', '-f', 'lavfi', '-i', 'sine=440:d=2', '-vf', "geq=lum='16+4*N':cb=128:cr=128", '-c:v', 'libx264', '-crf', '4', '-g', '30', '-bf', '3', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-shortest', clip]);
  const { film, media } = await bringIn(desk.folder, desk.film, clip);
  assert.deepEqual({ ...media, length: Math.round(media.length! / 100) }, { id: 'a-clip', kind: 'video', width: 320, height: 180, length: 20, fps: 30, sound: true, file: 'media/a-clip.mp4' });
  desk.change(null, 'Add a clip', film);
  assert.equal((await bringIn(desk.folder, desk.film, clip)).known, true);
  await run('magick', ['-size', '64x32', 'xc:red', join(dir, 'scan.tif')]);
  const { media: scan } = await bringIn(desk.folder, desk.film, join(dir, 'scan.tif'));
  assert.deepEqual([scan.kind, scan.width, scan.height, scan.file], ['image', 64, 32, 'media/scan.png']);
  writeFileSync(join(dir, 'mark.svg'), '<svg viewBox="0 0 40 20"><rect width="40" height="20"/></svg>');
  assert.deepEqual(await examine(join(dir, 'mark.svg')), { kind: 'image', width: 40, height: 20, alpha: true });
  await assert.rejects(bringIn(desk.folder, desk.film, join(dir, 'nothing.png')), /no file/);
  await assert.rejects(bringIn(desk.folder, desk.film, new URL(import.meta.url).pathname), /Invalid|neither|ffprobe/);
});

test('a folder brings all that a film can use, as one step, and what cannot be read is told', async () => {
  const [shoot, own] = [join(dir, 'shoot'), Desk.create(join(dir, 'folders'), newFilm('Folders'))];
  mkdirSync(join(shoot, 'day 2'), { recursive: true });
  mkdirSync(join(dir, 'empty'));
  for (const [name, fill] of [['shot 10.png', 'red'], ['shot 2.png', 'lime'], ['day 2/shot 1.png', 'blue'], ['.hidden.png', 'black']]) await run('magick', ['-size', '32x32', `xc:${fill}`, join(shoot, name!)]);
  writeFileSync(join(shoot, 'notes.txt'), 'Not for a film');
  writeFileSync(join(shoot, 'broken.png'), 'This is no picture');
  const heard: string[] = [];
  const first = await addAll(own, null, [shoot, join(dir, 'empty')], (done, of, name) => heard.push(`${done}/${of} ${name}`));
  assert.deepEqual(first.media.map((m) => m.id), ['shot-1', 'shot-2', 'shot-10'], 'in the order a person counts');
  assert.deepEqual(heard, ['0/4 broken.png', '1/4 shot 1.png', '2/4 shot 2.png', '3/4 shot 10.png']);
  assert.equal(first.failed.length, 2);
  assert.match(first.failed.join('\n'), /nothing in empty that a film can use\nbroken\.png cannot be read/);
  assert.equal(own.film.media!.length, 3);
  const again = await addAll(own, null, [join(shoot, 'shot 2.png'), join(shoot, 'shot 2.png')]);
  assert.deepEqual([again.media.map((m) => m.id), own.film.media!.length], [['shot-2'], 3], 'what is there already is not added again');
  own.undo(null); // one step for all
  assert.equal(own.film.media?.length ?? 0, 0);
  own.close();
});

test('every frame of a clip is the right one, in any order', async () => {
  for (const n of [0, 1, 2, 30, 31, 59, 7, 45, 44, 29]) {
    const answer = await fetch(`${rig.server.url}frame/a-clip/${n}`);
    assert.equal(answer.headers.get('content-type'), 'image/jpeg');
    const file = join(dir, 'frame.jpg');
    writeFileSync(file, Buffer.from(await answer.arrayBuffer()));
    const want = Math.min(255, Math.round((4 * n * 255) / 219));
    const got = await grey(['-i', file]);
    assert.ok(Math.abs(got - want) <= 2, `frame ${n}: ${got} instead of ${want}`);
  }
  assert.equal((await fetch(`${rig.server.url}frame/a-clip/500`)).status, 200, 'after the end the last picture stays');
  assert.equal((await fetch(`${rig.server.url}media/..%2Ffilm.json`)).status, 404);
  assert.equal((await fetch(`${rig.server.url}frame/nothing/3`)).status, 404);
  assert.equal((await fetch(`${rig.server.url}picture/nothing`)).status, 404);
  assert.equal((await fetch(rig.server.url.replace(/\/[^/]+\/$/, '/wrong/media/a-clip'))).status, 404);
});

test('a film with a clip and sound becomes a file that holds exactly that', async () => {
  desk.edit(null, [
    { add: { id: 'clip', type: 'video', src: 'a-clip', at: '3f', skip: '10f' } },
    { add: { id: 'tone', type: 'sound', src: 'a-clip', at: 500, length: 500 } },
  ]);
  const seen: number[] = [];
  const report = await exportFilm(rig, { format: 'mp4', quality: 'high' }, { progress: (done) => seen.push(done) });
  assert.deepEqual([report.width, report.height, report.frames, report.seconds], [320, 180, 45, 1.5]);
  assert.ok(Math.abs(report.sound!.lufs + 14) < 1, JSON.stringify(report.sound));
  assert.equal(seen.at(-1), 45);
  const file = join(desk.folder, report.file);
  // Frame 8 of the film shows frame 8 - 3 + 10 of the clip.
  for (const [n, want] of [[1, 0], [3, 40], [8, 60], [44, 204]] as const) {
    // Reading starts at the first picture after the time given, so half a frame before the wanted one.
    const got = await grey(['-ss', Math.max(0, (n - 0.5) / 30).toFixed(4), '-i', file]);
    assert.ok(Math.abs(got - Math.round((want * 255) / 219)) <= 3, `frame ${n}: ${got} instead of ${Math.round((want * 255) / 219)}`);
  }
  const { left } = await new Sounds().piece(file, 0, Infinity);
  const loud = (from: number, to: number) => Math.sqrt(left.slice(from * RATE, to * RATE).reduce((a, b) => a + b * b, 0) / ((to - from) * RATE));
  assert.ok(loud(0.1, 0.45) < 0.001 && loud(0.55, 0.95) > 0.05 && loud(1.05, 1.4) < 0.001, [loud(0.1, 0.45), loud(0.55, 0.95), loud(1.05, 1.4)].join(' '));
});

test('fast, slow and backwards, every frame of the file is the right one', async () => {
  // Frame n has brightness 10n + 16.
  const clip = join(dir, 'steps.mp4');
  await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=320x180:r=30:d=0.7', '-vf', "geq=lum='16+10*N':cb=128:cr=128", '-c:v', 'libx264', '-crf', '4', '-bf', '2', '-pix_fmt', 'yuv420p', '-color_range', 'tv', clip]);
  const before = desk.film;
  const { film } = await bringIn(desk.folder, { ...before, layers: [], length: 2000 }, clip);
  desk.change(null, 'Another film', film);
  desk.edit(null, [
    { add: { id: 'fast', type: 'video', src: 'steps', speed: 2, length: 300 } },
    { add: { id: 'back', type: 'video', src: 'steps', at: 400, skip: 700, speed: -1, length: 700 } },
    { add: { id: 'slow', type: 'video', src: 'steps', at: 1200, speed: 0.5, between: 'mix', length: 400 } },
    { add: { id: 'held', type: 'video', src: 'steps', at: 1600, skip: 300, speed: 0, length: 400 } },
  ]);
  const report = await exportFilm(rig, { format: 'mp4', quality: 'high' });
  const file = join(desk.folder, report.file);
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'crop=8:8,scale=1:1,format=gray', '-f', 'rawvideo', '-']);
  const due = (n: number): number | null => (n < 9 ? 2 * n : n < 12 ? null : n < 33 ? 20 - (n - 12) : n < 36 ? null : n < 48 ? (n - 36) / 2 : 9);
  assert.equal(stdout.length, 60);
  for (const [n, got] of stdout.entries()) { const want = Math.round(((due(n) ?? 0) * 10 * 255) / 219); assert.ok(Math.abs(got - want) <= 3, `frame ${n}: ${got} instead of ${want}`); }
  desk.change(null, 'The film before', before);
});

test('while one clip becomes the next, each shows its own frames beyond the cut', async () => {
  const before = desk.film;
  desk.change(null, 'Another film', { ...before, layers: [], length: 800 });
  // Frame n of the file has brightness 4n + 16. The cut is at frame 12, and the dissolve goes from frame 8 to 16.
  desk.edit(null, [{ clip: 'a-clip', from: '10f', to: '22f', as: 'one' }, { clip: 'a-clip', from: '40f', to: '52f', as: 'two' }, { transition: 'two', length: '8f' }]);
  const report = await exportFilm(rig, { format: 'mp4', quality: 'high' });
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', join(desk.folder, report.file), '-vf', 'crop=8:8,scale=1:1,format=gray', '-f', 'rawvideo', '-']);
  assert.equal(stdout.length, 24);
  const lamps = (n: number) => { const v = (4 * n) / 219; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const shown = (light: number) => 255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055);
  for (const [n, got] of stdout.entries()) {
    const share = Math.max(0, Math.min(1, (n - 8 + 0.5) / 8));
    const want = shown(lamps(10 + n) * (n < 8 ? 1 : 1 - share) + (n < 8 ? 0 : lamps(40 + n - 12) * share));
    assert.ok(Math.abs(got - want) <= 3, `frame ${n}: ${got} instead of ${want.toFixed(1)}`);
  }
  assert.ok(Math.abs(report.sound!.lufs + 14) < 1, JSON.stringify(report.sound));
  desk.change(null, 'The film before', before);
});

test('a clip with ten bits keeps its steps in a file with ten bits', async (t) => {
  // From left to right one step brighter in every column. With eight bits, four columns would look the same.
  await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=320x180:r=30:d=0.4,format=yuv420p10le,geq=lum=300+X:cb=512:cr=512', '-c:v', 'libx265', '-x265-params', 'lossless=1:log-level=none', '-color_range', 'tv', '-colorspace', 'bt709', '-color_trc', 'bt709', '-color_primaries', 'bt709', join(dir, 'ramp.mp4')]);
  const own = Desk.create(join(dir, 'fine'), newFilm('Fine', { width: 320, height: 180, fps: 30, length: 200, background: '#000000' }));
  const { film, media } = await bringIn(own.folder, own.film, join(dir, 'ramp.mp4'));
  own.change(null, 'Add it', { ...film, layers: [{ id: 'ramp', type: 'video', src: media.id, width: 320, height: 180 }] });
  const its = await Rig.open(own);
  t.after(async () => { await its.close(); own.close(); });
  const { file } = await exportFilm(its, { format: 'prores', quality: 'high' });
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', join(own.folder, file), '-frames:v', '1', '-vf', 'crop=320:1:0:90,format=gray16le', '-f', 'rawvideo', '-']);
  const row = Array.from({ length: 320 }, (_, x) => (stdout.readUInt16LE(x * 2) / 65535) * 1023);
  const [low, high] = [row[8]!, row[311]!];
  assert.ok(Math.abs(high - low - (303 / 876) * 1023) < 4, `from ${low} to ${high}`);
  // With eight bits, three or four columns are the same, and then comes a jump of 4.7. ProRes adds a little unevenness of its own.
  const steps = row.slice(9, 311).map((v, i) => v - row[i + 8]!);
  assert.ok(Math.max(...steps) < 3 && !steps.some((d, i) => d + (steps[i + 1] ?? 1) + (steps[i + 2] ?? 1) < 0.5) && new Set(row).size > 200, steps.map((d) => d.toFixed(1)).join(' '));
});

test('an export can be stopped, and says what it cannot do', async () => {
  const abort = new AbortController();
  const stopped = exportFilm(rig, { format: 'webm' }, { signal: abort.signal, progress: (done) => { if (done === 5) abort.abort(); } });
  await assert.rejects(stopped, /Stopped/);
  await assert.rejects(exportFilm(rig, { format: 'mp5' }), /mp4, hevc/);
  await assert.rejects(exportFilm(rig, { format: 'mp4', transparent: true }), /prores/);
  await assert.rejects(exportFilm(rig, { file: '../outside.mp4' }), /outside/);
  await assert.rejects(exportFilm(rig, { file: 'film.json/x.mp4', format: 'gif', from: 5000 }), /nothing between/);
});
