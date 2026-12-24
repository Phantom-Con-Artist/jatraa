import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { cache } from './own-cache.ts';
import { newFilm, type Media } from '../src/film/format.ts';
import { Cache } from '../src/film/host/cache.ts';
import { Clips } from '../src/film/host/clips.ts';
import { bringIn, examine } from '../src/film/host/media.ts';
import { Sheets } from '../src/film/host/sheets.ts';
import { Sounds } from '../src/film/host/sounds.ts';
import { PER_SHEET, SHEET_COLUMNS, SHEET_HEIGHT } from '../src/film/sheets.ts';
import { RATE } from '../src/film/sound/samples.ts';
import { run } from '../src/programs.ts';

const dir = mkdtempSync(join(tmpdir(), 'jatraa-footage-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const at = (file: string) => join(dir, file);
const make = (file: string, ...args: string[]) => run('ffmpeg', ['-v', 'error', '-y', ...args, at(file)]);

/** Frame n has brightness 20 + n, up to 200 and then from the start again. */
const counted = (frames: number, fps = 30) => ['-f', 'lavfi', '-i', `color=black:s=64x64:r=${fps}:d=${(frames / fps).toFixed(4)},format=yuv420p,geq=lum=20+mod(N\\,200):cb=128:cr=128`];
const h264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-qp', '1', '-g', '40', '-pix_fmt', 'yuv420p'];
/** As most H.265 files are: pictures just before a whole one are read after it, but cannot be drawn from it alone. */
const h265 = ['-c:v', 'libx265', '-preset', 'veryfast', '-x265-params', 'lossless=1:keyint=40:open-gop=1:log-level=none', '-pix_fmt', 'yuv420p'];
const tone = (seconds: number) => ['-f', 'lavfi', '-i', `sine=f=300:d=${seconds}:r=${RATE}`];
/** The numbers of the frames in these pictures. */
const numbers = async (pictures: Buffer[]) => [...(await run('ffmpeg', ['-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', '-', '-vf', 'crop=32:32,scale=1:1:flags=area,format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], { input: Buffer.concat(pictures) })).stdout].map((v) => Math.round((v * 219) / 255 + 16 - 20));

const FILES: Array<{ file: string; about: string; fps: number; made: string[]; /** Which frame is seen at a number. */ seen(n: number): number }> = [
  { file: 'usual.mp4', about: 'an ordinary clip', fps: 30, made: [...counted(130), ...h264], seen: (n) => n },
  { file: 'open.mp4', about: 'a clip whose parts lean on each other', fps: 30, made: [...counted(130), ...h265], seen: (n) => n },
  { file: 'late.mkv', about: 'its picture begins half a second after its sound', fps: 30, made: ['-itsoffset', '0.5', ...counted(130), ...tone(5), '-map', '0:v', '-map', '1:a', ...h264, '-c:a', 'pcm_s16le'], seen: (n) => Math.max(0, n - 15) },
  { file: 'camera.ts', about: 'a camcorder file, which does not say where its whole pictures are', fps: 30, made: [...counted(600), ...h264], seen: (n) => n % 200 },
  { file: 'phone.mp4', about: 'a phone that drops every ninth frame', fps: 30, made: [...counted(130), '-vf', "select='gt(mod(n,9),0)+eq(n,0)'", '-fps_mode', 'vfr', ...h264], seen: (n) => (n % 9 || !n ? n : n - 1) },
  { file: 'screen.mp4', about: 'a screen recording in which nothing happens for two seconds, then everything changes', fps: 60, made: [...counted(200, 60), '-vf', "select='lt(n,30)+gt(n,150)'", '-fps_mode', 'vfr', ...h264, '-force_key_frames', 'expr:gte(n,30)*lt(n,31)'], seen: (n) => (n > 29 && n < 151 ? 29 : n) },
];

test('a frame of a clip is the same one wherever reading begins', async (t) => {
  await Promise.all(FILES.map(({ file, about, fps, made, seen }) => t.test(`${file}: ${about}`, async () => {
    await make(file, ...made);
    const media = { id: 'x', file, ...(await examine(at(file))) } as Media;
    assert.equal(media.fps, fps);
    const starts = file === 'camera.ts' ? [0, 7, 119, 120, 433, 590] : [0, 1, 7, 29, 36, 39, 40, 79, 110];
    const [pictures, expected]: [Buffer[], number[]] = [[], []];
    for (const start of starts) {
      const clips = new Clips(); // knows nothing yet, so it begins there
      for (let n = start; n < start + 6; n++) { pictures.push((await clips.frame(at(file), media, n)).body); expected.push(seen(n)); }
      clips.close();
    }
    const alone = new Clips();
    for (const n of starts) { pictures.push((await alone.single(at(file), media, n)).body); expected.push(seen(n)); }
    alone.close();
    const got = await numbers(pictures);
    assert.deepEqual(got.map((v, i) => (Math.abs(v - expected[i]!) <= 1 ? expected[i] : v)), expected);
    // One brighter or darker is within what JPEG does to a picture, so on the whole they have to agree.
    assert.ok(Math.abs(got.reduce((sum, v, i) => sum + v - expected[i]!, 0) / got.length) < 0.6, got.join(' '));
  })));
});

test('many places at once are all answered, and after the last frame the picture stays', async () => {
  await make('both.mp4', ...counted(150), ...tone(8), ...h264, '-c:a', 'aac');
  const media = { id: 'x', file: 'both.mp4', ...(await examine(at('both.mp4'))) } as Media;
  assert.ok(media.length! > 7900, 'its sound goes on for three more seconds');
  const clips = new Clips();
  const wanted = [140, 3, 90, 60, 20, 110, 75, 130, 45, 33, 100, 12];
  assert.deepEqual((await numbers(await Promise.all(wanted.map(async (n) => (await clips.frame(at('both.mp4'), media, n)).body)))).map((v, i) => (Math.abs(v - wanted[i]!) <= 1 ? wanted[i] : v)), wanted);
  const fresh = new Clips();
  const ends = await numbers([(await fresh.single(at('both.mp4'), media, 235)).body, (await clips.frame(at('both.mp4'), media, 160)).body, (await clips.frame(at('both.mp4'), media, 230)).body]);
  assert.ok(ends.every((v) => Math.abs(v - 149) <= 1), ends.join(' '));
  writeFileSync(at('broken.mp4'), 'not a clip');
  await assert.rejects(clips.frame(at('broken.mp4'), media, 3));
  clips.close(); fresh.close();
});

test('a clip can be read backwards, and in steps, without beginning again for every picture', async () => {
  await make('ways.mp4', ...counted(190), ...h264);
  const media = { id: 'x', file: 'ways.mp4', ...(await examine(at('ways.mp4'))) } as Media;
  const asked: Array<[way: { step?: number; back?: boolean }, frames: number[]]> = [
    [{ back: true }, Array.from({ length: 150 }, (_, i) => 185 - i)],
    [{ step: 7 }, Array.from({ length: 27 }, (_, i) => 3 + i * 7)],
    [{ step: 3, back: true }, Array.from({ length: 60 }, (_, i) => 188 - i * 3)],
    // Beyond its end the last picture stays, also when only every so many are read.
    [{ step: 8 }, [168, 176, 184, 192, 200]],
  ];
  await Promise.all(asked.map(async ([way, frames]) => {
    const clips = new Clips();
    const pictures: Buffer[] = [];
    for (const n of frames) pictures.push((await clips.frame(at('ways.mp4'), media, n, way)).body);
    const due = frames.map((n) => Math.min(189, n));
    assert.deepEqual((await numbers(pictures)).map((v, i) => (Math.abs(v - due[i]!) <= (way.step === 8 && frames[i]! > 189 ? 6 : 1) ? due[i] : v)), due, JSON.stringify(way));
    assert.ok(clips.begun <= 5, `${JSON.stringify(way)} began ${clips.begun} times`);
    clips.close();
  }));
});

test('small pictures on a sheet show the moments they stand for', async () => {
  await make('long.mp4', ...counted(300), ...h264);
  const media = { id: 'x', file: 'long.mp4', ...(await examine(at('long.mp4'))) } as Media;
  const sheets = new Sheets();
  const [fine, coarse] = await Promise.all([sheets.sheet(at('long.mp4'), media, 0, 1), sheets.sheet(at('long.mp4'), media, 2, 0)]);
  // Measured in the middle of each picture.
  const cells = async (sheet: Buffer) => {
    const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', '-', '-vf', 'format=gray', '-f', 'rawvideo', '-'], { input: sheet });
    return Array.from({ length: PER_SHEET }, (_, i) => stdout[(Math.floor(i / SHEET_COLUMNS) + 0.5) * SHEET_HEIGHT * SHEET_COLUMNS * SHEET_HEIGHT + ((i % SHEET_COLUMNS) + 0.5) * SHEET_HEIGHT]!).map((v) => (v * 219) / 255 + 16 - 20);
  };
  // The second sheet begins after 32 pictures that are 125 ms apart.
  for (const [i, v] of (await cells(fine)).slice(0, 30).entries()) { const n = ((32 + i) * 125 * 30) / 1000; assert.ok(Math.abs(v - (n % 200)) <= 2, `picture ${i}: ${v} instead of ${n}`); }
  for (const [i, v] of (await cells(coarse)).slice(0, 19).entries()) assert.ok(Math.abs(v - ((i * 15) % 200)) <= 2, `coarse picture ${i}: ${v}`);
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', '-'], { input: fine });
  assert.equal(stdout.toString().trim(), `${SHEET_HEIGHT * SHEET_COLUMNS},${(SHEET_HEIGHT * PER_SHEET) / SHEET_COLUMNS}`);
  sheets.close();
  await new Promise((go) => setTimeout(go, 50));
  assert.equal(readdirSync(join(cache, 'sheets')).filter((f) => f.endsWith('.jpg')).length, 2);
});

test('short clips have small pictures at every distance', async () => {
  // They have a single whole picture, or two, and no second one far away.
  await Promise.all([make('one.mp4', ...counted(1), ...h264), make('blink.mp4', ...counted(12), ...h264), make('second.mp4', ...counted(30), ...h264), make('some.mp4', ...counted(75), ...h264)]);
  const sheets = new Sheets();
  await Promise.all(['one.mp4', 'blink.mp4', 'second.mp4', 'some.mp4'].flatMap((file) => [0, 3, 4].map(async (level) => {
    const media = { id: 'x', file, ...(await examine(at(file))) } as Media;
    const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', '-', '-vf', 'format=gray,crop=20:20:35:35,scale=1:1:flags=area', '-f', 'rawvideo', '-'], { input: await sheets.sheet(at(file), media, level, 0) });
    assert.ok(Math.abs((stdout[0]! * 219) / 255 + 16 - 20) <= 2, `${file} at level ${level} begins with ${stdout[0]}`);
  })));
  sheets.close();
});

test('small pictures have the colours of the large ones', async () => {
  // Bars in the colours of high definition and of older video, which have to be read in different ways.
  await Promise.all([['new.mp4', '1280:720', 'bt709', 'bt709'], ['old.mp4', '640:360', 'bt601', 'smpte170m']].map(([file, size, matrix, name]) => make(file!, '-f', 'lavfi', '-i', 'smptehdbars=s=1280x720:r=30:d=0.5', '-vf', `scale=${size}:out_color_matrix=${matrix}:out_range=tv,format=yuv420p`, '-colorspace', name!, '-c:v', 'libx264')));
  const [sheets, clips] = [new Sheets(), new Clips()];
  const means = async (input: Buffer, crop: string) => [...(await run('ffmpeg', ['-v', 'error', '-i', '-', '-vf', `${crop},format=gbrp,scale=16:1:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { input })).stdout];
  for (const file of ['new.mp4', 'old.mp4']) {
    const media = { id: 'x', file, ...(await examine(at(file))) } as Media;
    const [small, large] = [await means(await sheets.sheet(at(file), media, 0, 0), 'crop=160:40:0:5'), await means((await clips.single(at(file), media, 0)).body, 'crop=iw:ih*40/90:0:ih*5/90')];
    const apart = small.map((v, i) => Math.abs(v - large[i]!));
    assert.ok(Math.max(...apart) <= 8 && apart.reduce((a, b) => a + b) / apart.length <= 3, `${file}: ${small.join(' ')} and ${large.join(' ')}`);
  }
  sheets.close(); clips.close();
});

const loud = (x: Float32Array, from = 0, to = x.length) => { let most = 0; for (let i = from; i < to; i++) most = Math.max(most, Math.abs(x[i]!)); return most; };

test('any part of a sound is there, in step with its picture and at the right level', async () => {
  // Every second has a tone of its own loudness, so that the place can be told from it.
  const steps = "aevalsrc='(0.1+0.02*floor(t))*sin(2*PI*600*t)':s=48000:d=30";
  await Promise.all([
    make('mono.wav', '-f', 'lavfi', '-i', steps, '-c:a', 'pcm_f32le'),
    make('sides.wav', '-f', 'lavfi', '-i', "aevalsrc='0.5*sin(2*PI*600*t)|0.25*sin(2*PI*600*t)':s=44100:d=3", '-c:a', 'pcm_f32le'),
    make('later.mkv', ...counted(120), '-itsoffset', '0.75', ...tone(2), ...h264, '-c:a', 'pcm_s16le'),
    make('silent.mp4', ...counted(30), ...h264),
  ]);
  const sounds = new Sounds();
  const [early, middle] = await Promise.all([sounds.piece(at('mono.wav'), 0, RATE), sounds.piece(at('mono.wav'), 20 * RATE + 100, 21 * RATE)]);
  // One side becomes two that are together as loud.
  assert.ok(Math.abs(loud(early.left) - 0.1 * Math.SQRT1_2) < 1e-3 && Math.abs(loud(middle.right) - 0.5 * Math.SQRT1_2) < 1e-3, `${loud(early.left)} ${loud(middle.right)}`);
  assert.deepEqual([middle.from, middle.left.length], [20 * RATE + 100, RATE - 100]);
  const end = await sounds.piece(at('mono.wav'), 29.5 * RATE, 40 * RATE);
  assert.equal(end.left.length, 0.5 * RATE, 'there is nothing after the end');
  const sides = await sounds.piece(at('sides.wav'), 0, Infinity);
  assert.ok(Math.abs(sides.left.length - 3 * RATE) <= 2 && Math.abs(loud(sides.left, RATE, 2 * RATE) - 0.5) < 0.01 && Math.abs(loud(sides.right, RATE, 2 * RATE) - 0.25) < 0.01);
  const later = await sounds.piece(at('later.mkv'), 0, Infinity);
  assert.ok(Math.abs(later.left.findIndex((v) => Math.abs(v) > 0.01) / RATE - 0.75) < 0.003);
  await assert.rejects(sounds.piece(at('silent.mp4'), 0, 10), /no sound/);

  const wave = new Int8Array(await sounds.wave(at('mono.wav')));
  assert.equal(wave.length, 30 * 100 * 2);
  assert.ok(Math.abs(wave[2 * 2050 + 1]! / 127 - 0.5 * Math.SQRT1_2) < 0.02 && Math.abs(wave[2 * 2050]! / 127 + 0.5 * Math.SQRT1_2) < 0.02);

  // The next time it is only looked up.
  const kept = () => readdirSync(join(cache, 'sound')).filter((f) => !f.endsWith('.part')).map((f) => `${f} ${statSync(join(cache, 'sound', f)).ino}`).sort();
  const before = kept();
  const again = new Sounds();
  assert.deepEqual((await again.piece(at('mono.wav'), 20 * RATE + 100, 21 * RATE)).left, middle.left);
  assert.deepEqual(new Int8Array(await again.wave(at('mono.wav'))), wave);
  assert.deepEqual(kept(), before);
  // Thrown away to make room while the film is open, it is made again.
  for (const f of readdirSync(join(cache, 'sound'))) rmSync(join(cache, 'sound', f));
  assert.deepEqual((await again.piece(at('mono.wav'), 20 * RATE + 100, 21 * RATE)).left, middle.left);
  sounds.close(); again.close();
});

test('the cache forgets what was not used for longest, and never keeps half a file', async () => {
  const store = new Cache('trial', 1000);
  mkdirSync(store.folder, { recursive: true });
  for (const [i, name] of ['a', 'b', 'c', 'd'].entries()) { const path = join(store.folder, name); writeFileSync(path, Buffer.alloc(240)); utimesSync(path, 1000 + i, 1000 + i); }
  await store.find('a'); // used again
  await store.trim();
  assert.deepEqual(readdirSync(store.folder).sort(), ['a', 'c', 'd']);
  await assert.rejects(store.make('half', async (path) => { writeFileSync(path, 'half'); throw new Error('the disk is full'); }), /full/);
  assert.equal(await store.find('half'), null);
  assert.ok(!readdirSync(store.folder).some((f) => f.includes('half')));
  writeFileSync(at('one.txt'), 'one');
  const first = await store.nameFor(at('one.txt'));
  assert.equal(await store.nameFor(at('one.txt')), first);
  writeFileSync(at('one.txt'), 'another');
  assert.notEqual(await store.nameFor(at('one.txt')), first);
});

test('a large file on the same disk is linked, not copied, and is known when it comes again', async () => {
  await make('recording.wav', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '200', '-c:a', 'pcm_s16le');
  const folder = join(dir, 'film');
  const { film, media } = await bringIn(folder, newFilm('Links', {}), at('recording.wav'));
  assert.equal(statSync(join(folder, media.file)).ino, statSync(at('recording.wav')).ino);
  assert.equal((await bringIn(folder, film, at('recording.wav'))).known, true);
  rmSync(at('recording.wav'));
  assert.equal(statSync(join(folder, media.file)).size > 38e6, true, 'it stays when the other one is deleted');
});

test('footage with ten bits comes with all its steps, the same frame in any order', async () => {
  // Frame n is as bright as 100 + n of 1023, and from left to right each column is one step brighter.
  const counting = ['-f', 'lavfi', '-i', 'color=black:s=64x32:r=30:d=4,format=yuv444p10le,geq=lum=100+N+X:cb=512:cr=512'];
  const told = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_trc', 'bt709', '-color_primaries', 'bt709'];
  await Promise.all([make('ten.mp4', ...counting, '-c:v', 'libx265', '-x265-params', 'lossless=1:log-level=none:keyint=25', ...told), make('clear.mov', '-f', 'lavfi', '-i', 'color=black:s=64x32:r=30:d=1,format=yuva444p10le,geq=lum=100+N+X:cb=512:cr=512:a=512', '-c:v', 'prores_ks', '-profile:v', '4444', '-alpha_bits', '16', ...told), make('eight.mp4', ...counted(30), ...h264)]);
  const media = async (file: string) => ({ id: 'x', file, ...(await examine(at(file))) }) as Media;
  const full = (video: number) => ((video - 64) / 876) * 1023;
  const ten = await media('ten.mp4');
  const [first, ...rest] = await Promise.all([[0, 1, 2, 3, 60, 61, 24, 25, 119, 500], Array.from({ length: 100 }, (_, i) => 110 - i), [3, 10, 17, 24, 31]].map(async (frames, way) => {
    const clips = new Clips();
    for (const n of frames) {
      const { body, pixels } = await clips.frame(at('ten.mp4'), ten, n, { deep: true, ...(way === 1 ? { back: true } : way === 2 ? { step: 7 } : {}) });
      assert.deepEqual([pixels, body.length], [{ kind: 'rgb10', width: 64, height: 32 }, 64 * 32 * 4]);
      for (const x of [0, 1, 2, 30, 63]) { const v = body.readUInt32LE((16 * 64 + x) * 4); for (const c of [v & 1023, (v >> 10) & 1023, (v >> 20) & 1023]) assert.ok(Math.abs(c - full(100 + Math.min(n, 119) + x)) <= 2, `frame ${n}, column ${x}: ${c} and not ${full(100 + n + x)}`); }
    }
    clips.close();
    return clips.begun;
  }));
  assert.ok(first! <= 6 && rest.every((n) => n <= 4), `reading began ${first} and ${rest} times`);
  const clips = new Clips();
  const { body, pixels } = await clips.frame(at('clear.mov'), await media('clear.mov'), 5, { deep: true });
  assert.deepEqual([pixels?.kind, body.length], ['rgba16', 64 * 32 * 8]);
  const [r, , , a] = [0, 1, 2, 3].map((c) => body.readUInt16LE((16 * 64 + 20) * 8 + c * 2) / 65535);
  assert.ok(Math.abs(a! - 0.5) < 0.004 && Math.abs(r! - full(125) / 1023) < 0.006, `${r} with alpha ${a}`);
  assert.equal((await clips.frame(at('eight.mp4'), await media('eight.mp4'), 5, { deep: true })).type, 'image/jpeg', 'what has no more steps comes as a picture');
  clips.close();
});
