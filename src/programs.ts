import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Separate programs that Jatraa runs. */
export type Program = 'ffmpeg' | 'ffprobe' | 'magick';

const OWN = fileURLToPath(new URL('../vendor/bin/', import.meta.url));
const known = new Map<Program, string>();
const usable = (path: string) => { try { accessSync(path, constants.X_OK); return true; } catch { return false; } };

/** Named by an environment variable such as JATRAA_FFMPEG, lying in vendor/bin, or installed on the computer. */
export function findProgram(name: Program): string {
  const cached = known.get(name);
  if (cached) return cached;
  const file = process.platform === 'win32' ? `${name}.exe` : name;
  const places = [process.env[`JATRAA_${name.toUpperCase()}`], join(OWN, file), ...(process.env.PATH ?? '').split(delimiter).map((dir) => join(dir, file))];
  const path = places.find((p): p is string => !!p && usable(p));
  if (!path) {
    const [linux, mac, windows] = name === 'magick' ? ['imagemagick', 'imagemagick', 'ImageMagick.ImageMagick'] : ['ffmpeg', 'ffmpeg', 'Gyan.FFmpeg'];
    const how = process.platform === 'darwin' ? `brew install ${mac}` : process.platform === 'win32' ? `winget install ${windows}` : `sudo apt install ${linux}`;
    throw new Error(`${name === 'magick' ? 'ImageMagick' : name} is missing. Install it with "${how}", then start Jatraa again. If it is somewhere unusual, name it in JATRAA_${name.toUpperCase()}`);
  }
  known.set(name, path);
  return path;
}

export class ProgramError extends Error {}

/** The lines of a program's messages that say what went wrong. */
const reason = (stderr: string) => {
  const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const telling = lines.filter((l) => /error|invalid|no such|not found|unable|unknown|cannot|denied|failed|unrecognized|not allowed/i.test(l));
  return (telling.length ? telling : lines).slice(-4).join('\n').slice(-900);
};

interface RunOptions { input?: Buffer | string; cwd?: string; signal?: AbortSignal; env?: NodeJS.ProcessEnv; /** Bytes of output to accept. */ most?: number; seconds?: number }

export function start(name: Program, args: string[], { cwd, env }: Pick<RunOptions, 'cwd' | 'env'> = {}): ChildProcessWithoutNullStreams {
  return spawn(findProgram(name), args, { cwd, env: { ...process.env, ...env }, stdio: 'pipe', windowsHide: true });
}

/** Runs a program to its end. */
export function run(name: Program, args: string[], { input, signal, most = 1 << 30, seconds, ...rest }: RunOptions = {}): Promise<{ stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('Stopped')); return; }
    const child = start(name, args, rest);
    const parts: Buffer[] = [];
    let size = 0;
    let stderr = '';
    let trouble: Error | null = null;
    const stop = (error: Error) => { trouble ??= error; child.kill('SIGKILL'); };
    const abort = () => stop(new Error('Stopped'));
    signal?.addEventListener('abort', abort, { once: true });
    const timer = seconds ? setTimeout(() => stop(new ProgramError(`${name} did not finish within ${seconds} seconds`)), seconds * 1000) : undefined;
    child.stdout.on('data', (part: Buffer) => { size += part.length; if (size > most) stop(new ProgramError(`${name} wrote more than expected`)); else parts.push(part); });
    child.stderr.setEncoding('utf8').on('data', (part: string) => { stderr = (stderr + part).slice(-200_000); });
    child.stdin.on('error', () => {}); // it may stop reading early
    child.on('error', (error) => { trouble ??= error; });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (trouble) reject(trouble);
      else if (code !== 0) reject(new ProgramError(`${name}: ${reason(stderr) || `stopped with ${code}`}`));
      else resolve({ stdout: Buffer.concat(parts, size), stderr });
    });
    child.stdin.end(input);
  });
}
