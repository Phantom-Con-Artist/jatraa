import { once } from 'node:events';
import { mkdir, mkdtemp, open, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, relative } from 'node:path';
import { findProgram, start } from '../programs.ts';
import { EditError } from './edit.ts';
import { LOUDNESS, type Film } from './format.ts';
import type { Camera } from './host/camera.ts';
import { probe } from './host/media.ts';
import { hasSound, type Rig } from './host/rig.ts';
import { OWN, pathIn } from './project.ts';
import { PIECE } from './host/mixer.ts';
import { wavBody, wavHead } from './host/sound-files.ts';
import { CEILING, gainFor, loudIn, loudnessOf, type Loud } from './sound/loudness.ts';
import { RATE } from './sound/samples.ts';

type Pixels = 'yuv420p' | 'yuv420p10le' | 'rgba' | 'rgba64le';
interface Format { ending: string; about: string; pixels: Pixels; sound: boolean; alpha: boolean; video(quality: Quality): string[]; audio?: string[]; mux?: string[] }
export type Quality = 'draft' | 'high' | 'best';

const tags = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'];
const toVideo = (format: string) => ['-vf', `scale=out_color_matrix=bt709:out_range=limited:flags=accurate_rnd+full_chroma_int,format=${format}`];
const pick = <T>(quality: Quality, draft: T, high: T, best: T): T => ({ draft, high, best })[quality];

// Slower presets of x264 were measured on drawn and on grainy films: no better, no smaller, but up to four times the work.
export const FORMATS: Record<string, Format> = {
  mp4: { ending: '.mp4', about: 'H.264, plays everywhere', pixels: 'yuv420p', sound: true, alpha: false, video: (q) => ['-c:v', 'libx264', '-preset', pick(q, 'veryfast', 'medium', 'medium'), '-crf', pick(q, '23', '16', '13'), '-profile:v', 'high', '-pix_fmt', 'yuv420p', ...tags], audio: ['-c:a', 'aac', '-b:a', '256k'], mux: ['-movflags', '+faststart'] },
  hevc: { ending: '.mp4', about: 'H.265 with 10 bits: smoother gradients, half the size', pixels: 'yuv420p10le', sound: true, alpha: false, video: (q) => ['-c:v', 'libx265', '-preset', pick(q, 'veryfast', 'medium', 'slow'), '-crf', pick(q, '25', '19', '15'), '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1', '-x265-params', 'log-level=error', ...tags], audio: ['-c:a', 'aac', '-b:a', '256k'], mux: ['-movflags', '+faststart'] },
  av1: { ending: '.mp4', about: 'AV1 with 10 bits, the smallest files for the web', pixels: 'yuv420p10le', sound: true, alpha: false, video: (q) => ['-c:v', 'libsvtav1', '-preset', pick(q, '10', '6', '4'), '-crf', pick(q, '35', '24', '18'), '-pix_fmt', 'yuv420p10le', ...tags], audio: ['-c:a', 'aac', '-b:a', '256k'], mux: ['-movflags', '+faststart'] },
  prores: { ending: '.mov', about: 'ProRes 4444 with transparency, for other editing programs', pixels: 'rgba64le', sound: true, alpha: true, video: () => [...toVideo('yuva444p10le'), '-c:v', 'prores_ks', '-profile:v', '4', '-alpha_bits', '16', '-vendor', 'apl0', ...tags], audio: ['-c:a', 'pcm_s24le'] },
  webm: { ending: '.webm', about: 'VP9 with transparency, for web pages', pixels: 'rgba', sound: true, alpha: true, video: (q) => [...toVideo('yuva420p'), '-c:v', 'libvpx-vp9', '-crf', pick(q, '32', '20', '14'), '-b:v', '0', '-row-mt', '1', '-cpu-used', pick(q, '6', '3', '1'), '-auto-alt-ref', '0', '-metadata:s:v:0', 'alpha_mode=1', ...tags], audio: ['-c:a', 'libopus', '-b:a', '192k'] },
  gif: { ending: '.gif', about: 'without sound, 256 colours', pixels: 'rgba', sound: false, alpha: true, video: () => ['-filter_complex', '[0:v]split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle', '-loop', '0'] },
  webp: { ending: '.webp', about: 'animated WebP: a better GIF', pixels: 'rgba', sound: false, alpha: true, video: (q) => ['-c:v', 'libwebp_anim', '-quality', pick(q, '70', '85', '95'), '-loop', '0'] },
  png: { ending: '', about: 'a folder of numbered PNG pictures', pixels: 'rgba', sound: false, alpha: true, video: () => ['-c:v', 'png', '-start_number', '0'] },
  wav: { ending: '.wav', about: 'only the sound', pixels: 'rgba', sound: true, alpha: false, video: () => [], audio: ['-c:a', 'pcm_s24le'] },
};

export interface ExportOptions {
  format?: string;
  /** Within the film's folder. Left out, it goes into renders/ under the film's name. */
  file?: string;
  /** Width of the picture; the height follows. */
  width?: number;
  from?: number; to?: number;
  quality?: Quality;
  /** Loudness in LUFS, or null to leave the mix as it is. Left out, it is what the film says. */
  loudness?: number | null;
  /** Leaves out the background, for formats that can. */
  transparent?: boolean;
  /** Only for GIF and WebP; other formats use the film's own. */
  fps?: number;
}
export interface Report { file: string; width: number; height: number; fps: number; frames: number; seconds: number; bytes: number; sound: { lufs: number; peak: number } | null; took: number; notes: string[] }
export type Progress = (done: number, total: number, text: string) => void;

/** A frame rate the way ffmpeg keeps it: 30000/1001 rather than a long decimal number. */
const rateText = (fps: number): string => { const whole = Math.round(fps * 1.001); return Number.isInteger(fps) || Math.abs((whole * 1000) / 1001 - fps) > 1e-6 ? String(fps) : `${whole * 1000}/1001`; };
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Turns a film into a file. */
export async function exportFilm(rig: Rig, options: ExportOptions = {}, { film = rig.desk.film, progress = () => {}, signal }: { film?: Film; progress?: Progress; signal?: AbortSignal } = {}): Promise<Report> {
  const began = Date.now();
  const name = options.format ?? 'mp4';
  const format = FORMATS[name];
  if (!format) throw new EditError(`There is no format "${name}". There are ${Object.keys(FORMATS).join(', ')}`);
  const quality = options.quality ?? 'high';
  if (!['draft', 'high', 'best'].includes(quality)) throw new EditError('quality is draft, high or best');
  findProgram('ffmpeg');
  const moving = name === 'gif' || name === 'webp';
  const fps = moving ? Math.min(50, options.fps ?? Math.min(25, film.fps)) : film.fps;
  const from = Math.max(0, options.from ?? 0);
  const to = Math.min(film.length, options.to ?? film.length);
  if (!(to > from)) throw new EditError(`There is nothing between ${from} and ${to} ms: the film is ${film.length} ms long`);
  const total = Math.max(1, Math.round(((to - from) * fps) / 1000));
  const width = even(options.width ?? (moving ? Math.min(960, film.width) : film.width));
  if (width < 16 || width > 7680) throw new EditError('width must be from 16 to 7680');
  const height = even((width * film.height) / film.width);
  const scale = width / film.width;
  const transparent = !!options.transparent;
  if (transparent && !format.alpha) throw new EditError(`${name} cannot be transparent. Use prores, webm, webp, gif or png`);
  const notes: string[] = [];

  let file = options.file ?? `renders/${film.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'film'}${width === film.width ? '' : ` ${width}`}${transparent ? ' transparent' : ''}${name === 'hevc' || name === 'av1' ? ` ${name}` : ''}`;
  if (format.ending && extname(file).toLowerCase() !== format.ending) file += format.ending;
  let path = pathIn(rig.desk.folder, file);
  if (options.file === undefined) for (let n = 2; await stat(path).catch(() => null); n++) path = pathIn(rig.desk.folder, format.ending ? file.replace(/(\.\w+)$/, ` ${n}$1`) : `${file} ${n}`);
  if (!format.ending && await stat(path).catch(() => null)) throw new EditError(`${file} is already there. Name another folder for the pictures`);
  if (path === join(rig.desk.folder, 'film.json') || relative(rig.desk.folder, path).startsWith(OWN) || relative(rig.desk.folder, path).startsWith('media')) throw new EditError('Exports go into renders/ or another folder of their own');
  await mkdir(dirname(path), { recursive: true });
  await mkdir(join(rig.desk.folder, OWN, 'work'), { recursive: true });
  const work = await mkdtemp(join(rig.desk.folder, OWN, 'work', 'export-'));

  try {
    // Sound first: it is quick, and the encoder needs it from the start.
    let sound: Report['sound'] = null;
    const track = join(work, 'sound.wav');
    if (format.sound && hasSound(film)) {
      const made = await soundtrack(rig, film, track, { from, to, target: options.loudness, signal, progress: (done, what) => progress(Math.round(done * total), total, what) });
      if (made) { sound = { lufs: Number(made.lufs.toFixed(1)), peak: Number(made.peak.toFixed(1)) }; if (made.target !== null && Math.abs(made.lufs - made.target) > 0.7) notes.push(`It is ${made.lufs.toFixed(1)} LUFS and not ${made.target}: ${made.lufs < made.target ? 'its loudest hits leave no more room. More sound between them would bring it closer' : 'it is too quiet in most places to be measured well'}`); else if (made.held < -6) notes.push(`The loudest moments were held back by ${Math.abs(made.held).toFixed(0)} dB to reach ${made.target} LUFS. A quieter target, or softer hits, would sound more open`); } else notes.push('The film has sound layers, but nothing can be heard');
    } else if (name === 'wav') throw new EditError('The film has no sound');

    const out = format.ending ? join(work, `film${format.ending}`) : join(work, 'frames');
    if (!format.ending) await mkdir(out);
    if (name === 'wav') await encode(['-i', track, ...format.audio!, out], null, signal);
    else {
      const input = ['-f', 'rawvideo', '-pixel_format', format.pixels, '-video_size', `${width}x${height}`, '-framerate', rateText(fps), ...(format.pixels.startsWith('yuv') ? tags : []), '-i', 'pipe:0'];
      const args = [...input, ...(sound ? ['-i', track] : []), ...(moving ? [] : ['-map', '0:v:0', ...(sound ? ['-map', '1:a:0', ...format.audio!] : [])]), ...format.video(quality), ...(format.mux ?? []), format.ending ? out : join(out, '%05d.png')];
      await encode(args, (write) => drawAll(rig, film, { count: total, time: (n) => from + (n * 1000) / fps, scale, pixels: format.pixels, bare: transparent, most: pick(quality, 6, 24, 48), signal, progress }, write), signal);
    }
    progress(total, total, 'Finishing');
    await rename(out, path);
    const report: Report = { file: relative(rig.desk.folder, path), width, height, fps, frames: total, seconds: total / fps, bytes: await sizeOf(path, !format.ending), sound, took: (Date.now() - began) / 1000, notes };
    await verify(path, name, report);
    return report;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Writes the finished sound of a stretch of the film, piece by piece, so that a long film takes no more room than a short one. Null when nothing is heard. */
async function soundtrack(rig: Rig, film: Film, path: string, { from, to, target, signal, progress }: { from: number; to: number; target?: number | null; signal?: AbortSignal; progress: (share: number, what: string) => void }): Promise<{ lufs: number; peak: number; held: number; target: number | null } | null> {
  const mix = rig.sound(film);
  const stop = () => mix.drop();
  signal?.addEventListener('abort', stop, { once: true });
  progress(0, 'Mixing the sound');
  try {
    const { lufs } = await mix.loudness((share) => progress(share * 0.02, 'Mixing the sound'));
    if (!Number.isFinite(lufs)) return null;
    const goal = target === undefined ? film.loudness === undefined ? LOUDNESS : film.loudness : target;
    const [gain, most] = goal === null ? [1, 0.99] : [10 ** (gainFor(lufs, goal) / 20), 10 ** (CEILING / 20)];
    const [first, last] = [Math.round((from * RATE) / 1000), Math.round((to * RATE) / 1000)];
    const file = await open(path, 'w');
    const parts: Loud[] = [];
    let held = 1;
    try {
      await file.write(wavHead(last - first));
      for (let n = Math.floor(first / PIECE); n * PIECE < last; n++) {
        if (signal?.aborted) throw new Error('Stopped');
        const piece = await mix.whole(n, gain, most);
        const [a, b] = [Math.max(0, first - n * PIECE), Math.min(PIECE, last - n * PIECE)];
        const part = { left: piece.left.subarray(a, b), right: piece.right.subarray(a, b) };
        await file.write(wavBody(part));
        parts.push(b - a === PIECE ? piece.loud : loudIn(part));
        held = Math.min(held, piece.held);
      }
    } finally { await file.close(); }
    return { ...loudnessOf(parts), held: 20 * Math.log10(held), target: goal };
  } finally { signal?.removeEventListener('abort', stop); }
}

const sizeOf = async (path: string, folder: boolean): Promise<number> => (folder ? 0 : (await stat(path)).size);

/** The finished file is opened again, to be sure that it holds what it should. */
async function verify(path: string, name: string, report: Report) {
  if (name === 'png' || name === 'wav' || name === 'webp') return;
  const { streams, format } = await probe(path);
  const video = streams.find((s) => s.codec_type === 'video');
  if (!video || video.width !== report.width || video.height !== report.height) throw new Error(`${basename(path)} did not come out as ${report.width} by ${report.height}`);
  const seconds = Number(format.duration ?? 0);
  if (Math.abs(seconds - report.seconds) > 0.15) throw new Error(`${basename(path)} is ${seconds.toFixed(2)} s long instead of ${report.seconds.toFixed(2)} s`);
  if (report.sound && !streams.some((s) => s.codec_type === 'audio')) throw new Error(`${basename(path)} has no sound`);
}

async function encode(args: string[], feed: ((write: (bytes: Buffer) => Promise<void>) => Promise<void>) | null, signal?: AbortSignal) {
  const child = start('ffmpeg', ['-v', 'error', '-y', ...(feed ? [] : ['-nostdin']), ...args], { patient: true });
  let words = '';
  child.stderr.setEncoding('utf8').on('data', (d: string) => { words = (words + d).slice(-4000); });
  child.stdout.resume();
  child.stdin.on('error', () => {}); // told by its exit
  const ended = new Promise<number | null>((done, fail) => { child.on('error', fail); child.on('close', done); });
  let over = false;
  void ended.then(() => { over = true; }, () => { over = true; });
  const stop = () => child.kill('SIGKILL');
  signal?.addEventListener('abort', stop, { once: true });
  try {
    if (feed) await feed(async (bytes) => { if (over) throw new Error('The encoder stopped'); if (!child.stdin.write(bytes)) await Promise.race([once(child.stdin, 'drain'), ended]); }).catch((error: Error) => { if (!over) { stop(); throw error; } });
    child.stdin.end();
    const code = await ended;
    if (signal?.aborted) throw new Error('Stopped');
    if (code !== 0) throw new Error(`The file could not be written: ${words.trim().split('\n').slice(-3).join(' ') || `ffmpeg stopped with ${code}`}`);
  } finally { signal?.removeEventListener('abort', stop); }
}

interface Shoot { count: number; time(n: number): number; scale: number; pixels: Pixels; bare: boolean; most: number; signal?: AbortSignal; progress: Progress }

/** After so many frames it is known whether a second page would help, if there are enough left for it. */
const [TRIAL, ENOUGH] = [6, 20];

/**
 * Draws the frames and hands them on in order. Two pages at once are quicker as long as the graphics card has time to spare.
 * When it is what everything waits for, a second page would only take the same memory once more.
 */
async function drawAll(rig: Rig, film: Film, { count, time, scale, pixels, bare, most, signal, progress }: Shoot, write: (bytes: Buffer) => Promise<void>) {
  const main = await rig.camera();
  const first = await main.another();
  const cameras: Camera[] = [first];
  /** How many frames each of them still has to draw. */
  const due = new Map([[first, 0]]);
  let second: Promise<void> | null = null;
  const help = async () => {
    const { waits, held } = await first.json<{ waits: number; held: number }>('about');
    if (waits > 0.42 || held > 400) return;
    const one = await main.another();
    try { await one.load(film); } catch { await one.close().catch(() => {}); return; }
    due.set(one, 0);
    cameras.push(one);
  };
  try {
    await first.load(film);
    const coming: Array<Promise<Buffer>> = [];
    let asked = 0;
    const next = () => {
      const n = asked++;
      const camera = cameras.reduce((a, b) => (due.get(b)! < due.get(a)! ? b : a));
      due.set(camera, due.get(camera)! + 1);
      const frame = camera.ask('frame', { T: time(n), scale, most, pixels, bare, next: [cameras.length] }, signal).then(({ body }) => body).finally(() => { due.set(camera, due.get(camera)! - 1); });
      frame.catch(() => {});
      coming.push(frame);
    };
    const fill = () => { while (asked < count && coming.length < cameras.length * 3) next(); };
    fill();
    const faultless = async () => { const { problems } = await cameras[0]!.json<{ problems: Record<string, string> }>('problems'); const first = Object.entries(problems)[0]; if (first) throw new EditError(`${first[0]}: ${first[1]}`); };
    for (let n = 0; n < count; n++) {
      if (signal?.aborted) throw new Error('Stopped');
      const bytes = await coming.shift()!;
      if (n % 60 === 0) await faultless(); // a long export must not end with a fault from its first second
      if (n === TRIAL && count - n > ENOUGH) second = help().catch(() => {}); // without it, it goes on with one
      fill();
      await write(bytes);
      progress(n + 1, count, 'Drawing');
    }
    await faultless();
    progress(count, count, 'Every frame is drawn, the file is being written');
  } finally { await second; await Promise.all(cameras.map((camera) => camera.close().catch(() => {}))); }
}
