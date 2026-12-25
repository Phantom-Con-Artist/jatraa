import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, type Program } from '../../programs.ts';
import type { Desk, Guest } from '../desk.ts';
import { EditError } from '../edit.ts';
import type { Media } from '../format.ts';
import { FILE, OWN } from '../project.ts';
import { bringIn, isUsable } from './media.ts';

/** Programs an agent may run itself, with what they are for. */
export const TOOLBOX = {
  magick: 'ImageMagick: change pictures',
  ffmpeg: 'cut, convert, filter and measure clips and sounds',
  ffprobe: 'what is in a file',
} satisfies Partial<Record<Program, string>>;

const POLICY = fileURLToPath(new URL('./magick/', import.meta.url));

/**
 * Keeps programs to the files of the film: no other folders, addresses, scripts, screens or
 * microphones. It is there for mistakes and for agents that have no other tools.
 */
const OUTSIDE = /(^|[\s='"|:,;[(])(~|\/[\w.~]|[A-Za-z]:[\\/]|\\\\)/;
const UPWARDS = /(^|[\\/\s='":,|])\.\.([\\/]|$)/;
const ADDRESS = /(^|[^\w.-])(?:https?|s?ftps?|scp|smb|tcp|udp(?:lite)?|d?tls|rtmp\w*|rtsp|s?rtp|srt|gopher\w*|file|concat\w*|subfile|crypto|async|cache|data|pipe|fd|unix|ip[fn]s|hls|mms[ht]|icecast|sctp|rist|zmq):/i;
/** What ImageMagick takes for more than a file. In ffmpeg, print: is only an option of a filter. */
const MAGIC = /(^|[^\w.-])(?:ephemeral|msl|url|show|win|x|print|screenshot|clipboard):/i;
const DEVICES = ['alsa', 'pulse', 'jack', 'oss', 'sndio', 'openal', 'x11grab', 'xcbgrab', 'kmsgrab', 'fbdev', 'v4l2', 'video4linux2', 'dshow', 'gdigrab', 'vfwcap', 'avfoundation', 'decklink', 'android_camera', 'xv', 'sdl', 'sdl2', 'opengl', 'caca', 'audiotoolbox'];
const REFUSED: Partial<Record<keyof typeof TOOLBOX, string[]>> = { magick: ['import', 'display', 'animate', 'conjure', 'mogrify', '-script', '-process', '-display'], ffmpeg: ['-safe', '-protocol_whitelist', '-filter_script', '-filter_complex_script'], ffprobe: ['-protocol_whitelist'] };

export function vet(program: keyof typeof TOOLBOX, args: string[], used: string[] = []) {
  const no = (arg: string, why: string) => { throw new EditError(`${program} may not run with “${arg.slice(0, 80)}”: ${why}`); };
  for (const [i, arg] of args.entries()) {
    const name = arg.replace(/^\.\//, '');
    if (REFUSED[program]?.includes(arg.toLowerCase())) no(arg, 'this is not allowed here');
    if (args[i - 1] === '-f' && DEVICES.includes(arg.toLowerCase())) no(arg, 'it reaches a screen, camera or microphone');
    if (OUTSIDE.test(arg) || UPWARDS.test(arg)) no(arg, 'it only works on files in the film’s folder, named from there, such as media/photo.jpg. Add other files first');
    if (ADDRESS.test(arg) || (program === 'magick' && MAGIC.test(arg))) no(arg, 'it only works on files in the film’s folder, not on addresses');
    if (/(^|[:'"])@|^\s*\|/.test(arg)) no(arg, 'it cannot take its orders from a file or another program');
    if (name.startsWith(OWN) || name === FILE) no(arg, 'this belongs to Jatraa. Change the film with edit');
  }
  const last = args.at(-1)?.replace(/^\.\//, '') ?? '';
  if (program !== 'ffprobe' && args.length > 1 && used.includes(last)) throw new EditError(`${last} is used by the film. Write to a new file, so that earlier steps still find it`);
}

/** Every file of the film with its size and age. The film itself may be saved at any time, by whoever works on it. */
function files(folder: string, inside = '', found = new Map<string, string>()): Map<string, string> {
  for (const entry of readdirSync(join(folder, inside), { withFileTypes: true })) {
    if (entry.name === OWN || (!inside && entry.name === FILE) || found.size > 20_000) continue;
    const path = inside ? `${inside}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files(folder, path, found); else if (entry.isFile()) { const { size, mtimeMs } = statSync(join(folder, path)); found.set(path, `${size} ${mtimeMs}`); }
  }
  return found;
}
const size = (bytes: number) => (bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);

/** Runs a program in the film's folder and tells what it said and made. */
export async function runTool({ folder, film }: Desk, program: keyof typeof TOOLBOX, args: string[], signal?: AbortSignal): Promise<string> {
  vet(program, args, (film.media ?? []).map((m) => m.file));
  // The folder that the last file goes into may not be there yet.
  const into = dirname(args.at(-1) ?? '');
  if (program !== 'ffprobe' && args.length > 1 && into !== '.' && !args.at(-1)!.startsWith('-')) mkdirSync(join(folder, into), { recursive: true });
  const before = files(folder);
  const lead = program === 'ffmpeg' ? ['-hide_banner', '-nostdin', '-nostats'] : program === 'ffprobe' ? ['-hide_banner'] : [];
  const { stdout, stderr } = await run(program, [...lead, ...args], { cwd: folder, signal, seconds: 540, most: 1 << 26, patient: true, env: program === 'magick' ? { MAGICK_CONFIGURE_PATH: POLICY } : {} });
  const made = [...files(folder)].filter(([path, state]) => before.get(path) !== state).map(([path, state]) => `${path} (${size(Number(state.split(' ')[0]))})`);
  const words = [stdout.includes(0) ? '' : stdout.toString().trim(), stderr.trim()].filter(Boolean).join('\n');
  // ffmpeg describes every input at length; what its filters measured stands at the end.
  const kept = made.length && !/\[Parsed_|\[(silence|black|crop|scene)/.test(words) ? words.slice(-600) : words.slice(-6000);
  return [made.length ? `Made ${made.slice(0, 20).join(', ')}${made.length > 20 ? ` and ${made.length - 20} more` : ''}` : `${program} is done and made no file`, program === 'ffmpeg' && made.length && kept === words.slice(-600) ? '' : kept].filter(Boolean).join('\n');
}

/** Adds a file to a film that others may be changing meanwhile. */
export async function addMedia(desk: Desk, by: Guest | null, source: string, { id, name, note, cwd = desk.folder }: { id?: string; name?: string; note?: string; cwd?: string } = {}): Promise<{ media: Media; known: boolean }> {
  const inside = resolve(desk.folder, source);
  const path = exists(inside) ? inside : resolve(cwd, source);
  const { media, known } = await bringIn(desk.folder, desk.film, path, { id, name, note });
  return known ? { media, known } : { media: enter(desk, by, [media])[0]!, known };
}
/** Copying takes time, and the film may have moved on: names that were taken meanwhile get a number. */
function enter(desk: Desk, by: Guest | null, found: Media[]): Media[] {
  const { film } = desk;
  const taken = new Set((film.media ?? []).map((m) => m.id));
  const added = found.map((media): Media => { let id = media.id; for (let n = 2; taken.has(id); n++) id = `${media.id}-${n}`; taken.add(id); return { ...media, id }; });
  desk.change(by, `Added ${added.length > 3 ? `${added.length} files` : added.map((m) => (m.kind === 'font' ? `the font ${m.family}` : m.id)).join(', ')}`, { ...film, media: [...(film.media ?? []), ...added] });
  return added;
}

const MANY = 400;
/** Adds several files as one step. A folder stands for all in it that a film can use. What cannot be read is left out, and told. */
export async function addAll(desk: Desk, by: Guest | null, sources: string[], onNext: (done: number, of: number, name: string) => void = () => {}): Promise<{ media: Media[]; failed: string[] }> {
  const [paths, failed, media, fresh] = [[] as string[], [] as string[], [] as Media[], [] as Media[]];
  for (const source of sources) {
    if (!statSync(source, { throwIfNoEntry: false })?.isDirectory()) { paths.push(source); continue; }
    const inside = readdirSync(source, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.name.startsWith('.') && isUsable(f.name)).map((f) => join(f.parentPath, f.name)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (!inside.length) failed.push(`There is nothing in ${basename(source)} that a film can use`);
    paths.push(...inside);
  }
  if (paths.length > MANY) throw new EditError(`These are ${paths.length} files. Add at most ${MANY} at a time`);
  let { film } = desk;
  for (const [i, path] of paths.entries()) {
    onNext(i, paths.length, basename(path));
    try {
      const one = await bringIn(desk.folder, film, path);
      ({ film } = one);
      if (!media.some((m) => m.id === one.media.id)) media.push(one.media);
      if (!one.known) fresh.push(one.media);
    } catch (error) { failed.push((error as Error).message.split('\n')[0]!); }
  }
  if (!fresh.length) return { media, failed };
  const names = new Map(enter(desk, by, fresh).map((m, i) => [fresh[i]!.id, m]));
  return { media: media.map((m) => names.get(m.id) ?? m), failed };
}
const exists = (path: string) => { try { return statSync(path).isFile(); } catch { return false; } };
