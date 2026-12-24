import { createHash } from 'node:crypto';
import { mkdir, readdir, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Where Jatraa keeps what it can make again at any time. */
export function cacheFolder(): string {
  if (process.env.JATRAA_CACHE) return process.env.JATRAA_CACHE;
  if (process.env.JATRAA_DATA) return join(process.env.JATRAA_DATA, 'media-cache'); // the browser has a Cache of its own there
  if (process.platform === 'darwin') return join(homedir(), 'Library/Caches/Jatraa');
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData/Local'), 'Jatraa', 'Cache');
  return join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'jatraa');
}

/** One kind of file that can be made again. What was not used for longest goes first when it takes too much room. */
export class Cache {
  readonly folder: string;
  readonly #most: number;
  #written = 0;
  constructor(kind: string, most: number) { this.folder = join(cacheFolder(), kind); this.#most = most; }

  /** A name that changes when the file at the path does. */
  async nameFor(path: string, ...more: Array<string | number>): Promise<string> { const { size, mtimeMs } = await stat(path); return createHash('sha1').update([path, size, mtimeMs, ...more].join('\n')).digest('hex').slice(0, 24); }

  /** Where a file lies, if it has been made. */
  async find(name: string): Promise<string | null> {
    const path = join(this.folder, name);
    const found = await stat(path).catch(() => null);
    if (!found?.size) return null;
    const now = new Date();
    if (now.getTime() - found.mtimeMs > 3600_000) await utimes(path, now, now).catch(() => {});
    return path;
  }
  /** Room for a new file, which counts only once it is whole. */
  async make(name: string, write: (path: string) => Promise<void>): Promise<string> {
    await mkdir(this.folder, { recursive: true });
    const path = join(this.folder, name);
    const part = `${path}.${process.pid}-${Math.random().toString(36).slice(2, 8)}.part`;
    try { await write(part); await rename(part, path); } catch (error) { await unlink(part).catch(() => {}); throw error; }
    this.#written += (await stat(path)).size;
    if (this.#written > this.#most / 10) { this.#written = 0; void this.trim(); }
    return path;
  }
  keep(name: string, bytes: Buffer): Promise<string> { return this.make(name, (path) => writeFile(path, bytes)); }

  async trim() {
    const names = await readdir(this.folder).catch(() => []);
    const files = (await Promise.all(names.map(async (name) => { const path = join(this.folder, name); const info = await stat(path).catch(() => null); return info && { path, size: info.size, used: info.mtimeMs }; }))).filter((f) => f !== null).sort((a, b) => a.used - b.used);
    let bytes = files.reduce((n, f) => n + f.size, 0);
    for (const f of files) { if (bytes < this.#most * 0.8) break; bytes -= f.size; await unlink(f.path).catch(() => {}); }
  }
}
