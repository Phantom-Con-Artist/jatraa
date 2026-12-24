import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { copyFile, link, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { run } from '../../programs.ts';
import { svgSize } from '../draw/assets.ts';
import { EditError } from '../edit.ts';
import { exactRate, type Film, type Media } from '../format.ts';
import { readCube, writeCube } from '../cube.ts';
import { convertLut, developPicture, OTHER_LUTS } from './colour.ts';
import { fontInfo } from './font-info.ts';

/** What browsers draw by themselves. Other pictures are turned into PNG when they are added. */
const PICTURES = ['.png', '.jpg', '.jpeg', '.webp', '.avif', '.bmp'];
const OTHER_PICTURES = ['.tif', '.tiff', '.psd', '.heic', '.heif', '.exr', '.hdr', '.tga', '.dds', '.jxl', '.jp2', '.ico', '.dng', '.cr2', '.nef', '.arw', '.xcf', '.pcx', '.ppm', '.pgm'];
const LINEAR = ['.exr', '.hdr'];
const FONTS = ['.ttf', '.otf', '.ttc', '.woff', '.woff2'];
const MOVING = ['.mp4', '.mov', '.m4v', '.mkv', '.webm', '.avi', '.mts', '.m2ts', '.ts', '.mpg', '.mpeg', '.mxf', '.wmv', '.flv', '.ogv', '.3gp', '.gif', '.apng', '.y4m'];
const HEARD = ['.wav', '.mp3', '.flac', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.aif', '.aiff', '.wma', '.caf'];
/** Whether a film can use a file of this name. */
export const isUsable = (name: string): boolean => { const kind = extname(name).toLowerCase(); return [...PICTURES, '.svg', ...OTHER_PICTURES, ...FONTS, ...MOVING, ...HEARD, '.cube', ...OTHER_LUTS].includes(kind); };

export interface Stream { codec_type: string; codec_name: string; /** How many pictures are read before the first of them is shown. */ has_b_frames?: number; width?: number; height?: number; pix_fmt?: string; avg_frame_rate?: string; r_frame_rate?: string; duration?: string; nb_frames?: string; sample_aspect_ratio?: string; color_space?: string; color_transfer?: string; color_range?: string; disposition?: { attached_pic?: number }; side_data_list?: Array<{ rotation?: number }>; channels?: number; sample_rate?: string }
export interface Probe { streams: Stream[]; format: { duration?: string; format_name?: string; size?: string; bit_rate?: string } }
export const probe = async (path: string): Promise<Probe> => JSON.parse((await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path], { seconds: 60 })).stdout.toString()) as Probe;

const rate = (text: string | undefined) => { const [a, b = 1] = (text ?? '').split('/').map(Number); return a && b ? a / b : 0; };
/** Whether the frames of a clip all last equally long. Phones, screen recorders and browsers drop some, or wait for something to change. */
export const evenly = ({ avg_frame_rate, r_frame_rate }: Stream): boolean => { const [mean, least] = [rate(avg_frame_rate), rate(r_frame_rate)]; return mean > 0 && mean <= 300 && Math.abs(mean - least) < 0.02 * Math.max(1, mean / 30); };
/** The rate at which most frames of an uneven clip come. */
async function usualRate(path: string, mean: number): Promise<number> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-read_intervals', '%+30', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', path], { seconds: 120 });
  const times = stdout.toString().split('\n').map(parseFloat).filter(Number.isFinite).sort((a, b) => a - b);
  const gaps = times.slice(1).map((t, i) => t - times[i]!).filter((g) => g > 0.0005).sort((a, b) => a - b);
  const middle = gaps[gaps.length >> 1];
  if (!middle) return mean > 0 && mean <= 300 ? mean : 30;
  // Times are often rounded to thousandths, so the mean of the usual gaps says more than any one of them.
  const usual = gaps.filter((g) => Math.abs(g - middle) < middle * 0.35);
  return Math.min(1000, usual.length / usual.reduce((n, g) => n + g, 0));
}

/** Finds out what a file is and how large or long. */
export async function examine(path: string): Promise<Omit<Media, 'id' | 'file'>> {
  const kind = extname(path).toLowerCase();
  if (kind === '.svg') { const [width, height] = svgSize(await readFile(path, 'utf8')); return { kind: 'image', width, height, alpha: true }; }
  if (kind === '.cube') { readCube(await readFile(path, 'utf8')); return { kind: 'lut' }; }
  if (FONTS.includes(kind)) return { kind: 'font', ...fontInfo(await readFile(path)) };
  const { streams, format } = await probe(path);
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = streams.find((s) => s.codec_type === 'audio');
  const seconds = Number(format.duration ?? video?.duration ?? audio?.duration ?? 0);
  if (!video && !audio) throw new EditError(`${basename(path)} is neither a picture, a clip, a sound, a font nor a .cube file`);
  if (!video) return { kind: 'sound', length: Math.round(seconds * 1000) };
  if (!video.width || !video.height) throw new EditError(`${basename(path)} cannot be read: it is damaged, or not what its name says`);
  const [sw, sh] = (video.sample_aspect_ratio ?? '1:1').split(':').map(Number);
  let [width, height] = [Math.round(video.width! * (sw && sh ? sw / sh : 1)), video.height!];
  if (Math.abs(video.side_data_list?.find((d) => d.rotation)?.rotation ?? 0) % 180 === 90) [width, height] = [height, width];
  const alpha = /a(?!y|rgb)|argb|rgba|bgra|ya8|pal8/.test(video.pix_fmt ?? '') && !/gray(?!a)/.test(video.pix_fmt ?? '');
  const still = PICTURES.includes(kind) && !(Number(video.nb_frames ?? 1) > 1);
  if (still) {
    // Cameras note how they were held instead of turning the picture.
    if (kind.startsWith('.jp')) { const { stdout } = await run('magick', ['identify', '-format', '%[orientation]', `${path}[0]`], { seconds: 30 }).catch(() => ({ stdout: Buffer.from('') })); if (/^(Left|Right)/.test(stdout.toString())) [width, height] = [height, width]; }
    return { kind: 'image', width, height, ...(alpha ? { alpha } : {}) };
  }
  return { kind: 'video', width, height, length: Math.round(seconds * 1000), fps: exactRate(evenly(video) ? rate(video.avg_frame_rate) : await usualRate(path, rate(video.avg_frame_rate))), ...(audio ? { sound: true } : {}), ...(alpha ? { alpha } : {}) };
}

const slug = (name: string) => name.normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 60) || 'file';
const fingerprint = (path: string) => new Promise<string>((done, fail) => { const hash = createHash('sha256'); createReadStream(path).on('data', (d) => hash.update(d)).on('end', () => done(hash.digest('hex'))).on('error', fail); });

/** Copies a file into the film's folder and describes it. The film itself is not changed yet. */
export async function bringIn(folder: string, film: Film, source: string, { id, name, note }: { id?: string; name?: string; note?: string } = {}): Promise<{ film: Film; media: Media; known: boolean }> {
  const path = resolve(source);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw new EditError(`There is no file ${source}`);
  if (id !== undefined && !/^[A-Za-z][\w-]*$/.test(id)) throw new EditError(`"${id}" cannot be an id: start with a letter, then letters, digits, _ or -`);
  if (id !== undefined && film.media?.some((m) => m.id === id)) throw new EditError(`There is already media "${id}"`);
  const kind = extname(path).toLowerCase();
  const inside = relative(folder, path);
  let file = !inside.startsWith('..') && resolve(folder, inside) === path && !inside.startsWith('.jatraa') ? inside.split(sep).join('/') : '';
  if (OTHER_PICTURES.includes(kind)) {
    file = `media/${await free(folder, slug(basename(path, extname(path))), '.png')}`;
    // Linear light may be brighter than a screen can show. Without OpenImageIO it is cut off at white.
    if (!LINEAR.includes(kind) || !(await developPicture(path, join(folder, file)).then(() => true, () => false))) await run('magick', [`${path}[0]`, '-auto-orient', '-colorspace', 'sRGB', join(folder, file)], { seconds: 120 });
  } else if (OTHER_LUTS.includes(kind)) {
    const cube = await convertLut(path);
    file = `media/${await free(folder, slug(basename(path, extname(path))), '.cube')}`;
    await writeFile(join(folder, file), writeCube(cube, basename(path, extname(path))));
  } else if (!file) {
    // The same file twice is kept once.
    for (const m of film.media ?? []) { const own = await stat(join(folder, m.file)).catch(() => null); if (own?.size === info.size && (id === undefined || id === m.id) && ((own.ino === info.ino && own.dev === info.dev) || (await fingerprint(join(folder, m.file))) === (await fingerprint(path)))) return { film, media: m, known: true }; }
    file = `media/${await free(folder, slug(basename(path, extname(path))), kind)}`;
    await take(path, join(folder, file), info.size);
  } else { const same = film.media?.find((m) => m.file === file); if (same && id === undefined) return { film, media: same, known: true }; }
  const found = await examine(join(folder, file));
  const taken = new Set((film.media ?? []).map((m) => m.id));
  const base = slug(name ?? basename(path, extname(path))).replace(/^[\d_-]+/, '') || found.kind;
  let own = id ?? base;
  for (let n = 2; id === undefined && taken.has(own); n++) own = `${base}-${n}`;
  const media: Media = { id: own, ...found, file, ...(name ? { name } : {}), ...(note ? { source: note } : {}) };
  return { film: { ...film, media: [...(film.media ?? []), media] }, media, known: false };
}

/** Brings a file into the film's folder. A large one on the same disk is linked: that takes neither time nor room, and it stays when the other one is deleted. */
async function take(from: string, to: string, size: number) {
  if (size > 32e6) try { await link(await realpath(from), to); return; } catch { /* another disk, or one without links */ }
  await copyFile(from, to, constants.COPYFILE_FICLONE);
}

async function free(folder: string, base: string, ending: string): Promise<string> {
  await mkdir(join(folder, 'media'), { recursive: true });
  for (let n = 1; ; n++) { const name = `${base}${n > 1 ? `-${n}` : ''}${ending}`; if (!(await stat(join(folder, 'media', name)).catch(() => null))) return name; }
}
