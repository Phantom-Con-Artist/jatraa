import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import './own-cache.ts';
import { Desk } from '../src/film/desk.ts';
import { exportFilm } from '../src/film/export.ts';
import { newFilm } from '../src/film/format.ts';
import { bringIn, examine } from '../src/film/host/media.ts';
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

test('an export can be stopped, and says what it cannot do', async () => {
  const abort = new AbortController();
  const stopped = exportFilm(rig, { format: 'webm' }, { signal: abort.signal, progress: (done) => { if (done === 5) abort.abort(); } });
  await assert.rejects(stopped, /Stopped/);
  await assert.rejects(exportFilm(rig, { format: 'mp5' }), /mp4, hevc/);
  await assert.rejects(exportFilm(rig, { format: 'mp4', transparent: true }), /prores/);
  await assert.rejects(exportFilm(rig, { file: '../outside.mp4' }), /outside/);
  await assert.rejects(exportFilm(rig, { file: 'film.json/x.mp4', format: 'gif', from: 5000 }), /nothing between/);
});
