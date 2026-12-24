import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { run, start } from '../../programs.ts';
import type { Media } from '../format.ts';
import { evenly, probe, type Stream } from './media.ts';

const AHEAD = 24;
const NEAR = 48;
const BUDGET = 300e6;
/** Readers of one file: how many may rest, and how many there may be when all of them are needed, as in a split screen. */
const [RESTING, MOST] = [3, 8];
/** A picture that needs no other one to be drawn: when it is shown and when it is read, in seconds. */
interface Whole { shown: number; read: number }
interface Waiting { resolve(frame: Buffer): void; reject(error: Error): void }
interface Clip { filter: string; /** How many seconds before a frame reading has to begin. */ early: number; wholes: Whole[]; readers: Reader[]; waiting: Map<number, Waiting[]>; /** The last frame, once it is known. */ end: number; /** How many seconds the picture lasts, if the file says so. */ seconds: number }

/** Reads one clip from some frame on, a little ahead of what is asked for. */
class Reader {
  next: number;
  used = 0;
  last: Buffer | null = null;
  ended = false;
  /** Up to which frame it was asked. */
  wanted: number;
  #child: ChildProcessWithoutNullStreams;
  #rest: Buffer = Buffer.alloc(0);
  #words = '';

  constructor(path: string, clip: Clip, { fps, alpha }: { fps: number; alpha: boolean }, from: number, onFrame: (n: number, frame: Buffer) => void, onEnd: (reader: Reader, error: string) => void) {
    this.next = this.wanted = from;
    this.#child = start('ffmpeg', ['-v', 'error', '-nostdin', ...input(path, clip, from, fps), '-vf', `${count(from, fps)},${clip.filter}`, ...codec(alpha), '-']);
    this.#child.stderr.setEncoding('utf8').on('data', (d: string) => { this.#words = (this.#words + d).slice(-2000); });
    this.#child.stdin.end();
    this.#child.stdout.on('data', (part: Buffer) => {
      this.#rest = this.#rest.length ? Buffer.concat([this.#rest, part]) : part;
      for (let end = frameEnd(this.#rest, alpha); end > 0; end = frameEnd(this.#rest, alpha)) {
        const frame = Buffer.from(this.#rest.subarray(0, end));
        this.#rest = this.#rest.subarray(end);
        this.last = frame;
        onFrame(this.next++, frame);
      }
      if (this.next > this.wanted + AHEAD) this.#child.stdout.pause();
    });
    this.#child.on('error', (error) => { this.ended = true; onEnd(this, error.message); });
    this.#child.on('close', () => { this.ended = true; onEnd(this, this.#words.trim().split('\n').at(-1) ?? ''); });
  }
  want(n: number) { this.used = Date.now(); this.wanted = Math.max(this.wanted, n); if (this.next <= this.wanted + AHEAD / 2) this.#child.stdout.resume(); }
  /** Whether this frame is on its way. */
  brings(n: number): boolean { return !this.ended && n >= this.next && n <= this.wanted; }
  /** Whether it was stopped before its end. */
  stopped = false;
  stop() { this.ended = this.stopped = true; this.#child.stdout.removeAllListeners('data'); this.#child.kill('SIGKILL'); }
}

/** Begins at the last whole picture before a frame, or earlier. What comes before the frame is left out by `count`. */
function input(path: string, { early, wholes }: Clip, n: number, fps: number): string[] {
  const shown = (n + 0.49) / fps;
  // Whole pictures are looked up by when they are read. When frames come unevenly, that can be long before they are shown.
  const next = wholes.find((w) => w.shown > shown);
  const from = Math.min(shown, next ? next.read - 0.002 : Infinity) - early;
  return ['-copyts', '-start_at_zero', ...(n > 0 && from > 0 ? ['-noaccurate_seek', '-ss', from.toFixed(6)] : []), '-i', path, '-map', '0:v:0', '-an', '-sn', '-fps_mode', 'cfr'];
}
/** Counts frames by the clock of the file, so that a frame is the same one wherever reading began, also when they come unevenly. */
const count = (n: number, fps: number): string => `fps=${fps}${n > 0 ? `,trim=start_pts=${n},setpts=PTS-${n}` : ''}`;
const codec = (alpha: boolean): string[] => [...(alpha ? ['-c:v', 'png', '-compression_level', '1'] : ['-c:v', 'mjpeg', '-q:v', '2']), '-f', 'image2pipe'];

/** How the picture of a file has to be read, so that a JPEG of it has the right shape and colours. `tame` is for footage brighter than a screen, `into` says how scale turns the colours over. */
export function readingOf(video: Stream): { square: string; tame: string; into: string; clear: boolean } {
  const matrix = /709/.test(video.color_space ?? '') ? 'bt709' : /2020/.test(video.color_space ?? '') ? 'bt2020' : /170|470|601/.test(video.color_space ?? '') ? 'bt601' : (video.height ?? 0) >= 720 ? 'bt709' : 'bt601';
  const bright = /2084|b67/.test(video.color_transfer ?? '');
  const kind = video.pix_fmt ?? '';
  return {
    square: video.sample_aspect_ratio && !['1:1', '0:1'].includes(video.sample_aspect_ratio) ? 'scale=iw*sar:ih,setsar=1,' : '',
    tame: bright ? 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=limited,format=yuv444p,' : '',
    into: `${/rgb|bgr|gbr|pal8|gray/.test(kind) ? '' : `in_color_matrix=${bright ? 'bt709' : matrix}:`}out_color_matrix=bt601:out_range=full`,
    clear: /a(?!y|rgb)|argb|rgba|bgra|ya8|pal8/.test(kind) && !/gray(?!a)/.test(kind),
  };
}

/** Where the first whole picture in these bytes ends, or 0 when more is needed. */
function frameEnd(bytes: Buffer, png: boolean): number {
  if (!png) { const end = bytes.indexOf('\xff\xd9', 0, 'latin1'); return end < 0 ? 0 : end + 2; }
  for (let at = 8; at + 12 <= bytes.length;) {
    const next = at + 12 + bytes.readUInt32BE(at);
    if (bytes.toString('latin1', at + 4, at + 8) === 'IEND') return next <= bytes.length ? next : 0;
    at = next;
  }
  return 0;
}

/** Where the whole pictures of a file are. */
async function findWholes(path: string): Promise<Whole[]> {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-nostdin', '-copyts', '-start_at_zero', '-i', path, '-map', '0:v:0', '-c', 'copy', '-bsf:v', 'noise=drop=not(key)', '-f', 'framecrc', '-'], { seconds: 300 });
  const lines = stdout.toString().split('\n');
  const [a, b] = (lines.find((l) => l.startsWith('#tb'))?.split(':')[1] ?? '0/1').split('/').map(Number);
  return lines.filter((l) => /^\d/.test(l)).map((l) => { const [, read, shown] = l.split(',').map(Number); return { shown: (shown! * a!) / b!, read: (read! * a!) / b! }; }).filter((w) => Number.isFinite(w.shown));
}

/** The frames of a film's clips. Playing asks for them in order, so a few readers run ahead. */
export class Clips {
  #frames = new Map<string, Buffer>();
  #bytes = 0;
  #clips = new Map<string, Promise<Clip>>();
  #sweeper = setInterval(() => this.#sweep(), 5000).unref();
  readonly #stop = new AbortController();

  #clip(path: string): Promise<Clip> {
    let clip = this.#clips.get(path);
    if (!clip) { this.#clips.set(path, (clip = this.#study(path))); clip.catch(() => this.#clips.delete(path)); }
    return clip;
  }
  #known(key: string): Buffer | undefined { const frame = this.#frames.get(key); if (frame) { this.#frames.delete(key); this.#frames.set(key, frame); } return frame; }

  async frame(path: string, media: Media, n: number): Promise<{ type: string; body: Buffer }> {
    const type = media.alpha ? 'image/png' : 'image/jpeg';
    const clip = await this.#clip(path);
    n = Math.max(0, Math.min(n, clip.end));
    const known = this.#known(`${path}:${n}`);
    if (known) { clip.readers.find((r) => !r.ended && n <= r.next && r.next - n < AHEAD)?.want(n); return { type, body: known }; }
    const body = await new Promise<Buffer>((resolve, reject) => {
      clip.waiting.set(n, [...(clip.waiting.get(n) ?? []), { resolve, reject }]);
      (clip.readers.find((r) => !r.ended && n >= r.next && n - r.next < NEAR) ?? this.#read(clip, path, media, n)).want(n);
    });
    return { type, body };
  }

  /** One picture by itself, for a small view or a playhead that is dragged. It starts no reader, and is no larger than needed. */
  async single(path: string, media: Media, n: number, high = 0): Promise<{ type: string; body: Buffer }> {
    const type = media.alpha ? 'image/png' : 'image/jpeg';
    const clip = await this.#clip(path);
    n = Math.max(0, Math.min(n, clip.end));
    const key = `${path}:${n}${high ? `:${high}` : ''}`;
    const known = this.#known(key) ?? this.#known(`${path}:${n}`);
    if (known) return { type, body: known };
    if (clip.readers.some((r) => !r.ended && n >= r.next && n - r.next < AHEAD)) return this.frame(path, media, n);
    const { stdout } = await run('ffmpeg', ['-v', 'error', '-nostdin', ...input(path, clip, n, media.fps ?? 30), '-frames:v', '1', '-vf', `${count(n, media.fps ?? 30)},${high ? `scale=-2:${high}:flags=area,` : ''}${clip.filter}`, ...codec(!!media.alpha), '-'], { signal: this.#stop.signal, seconds: 60 });
    if (!stdout.length) return this.frame(path, media, n); // past its end
    this.#keep(key, stdout);
    return { type, body: stdout };
  }

  #read(clip: Clip, path: string, media: Media, from: number): Reader {
    const fps = media.fps ?? 30;
    const waited = (r: Reader) => [...clip.waiting.keys()].some((k) => r.brings(k));
    const oldest = (readers: Reader[]) => readers.reduce<Reader | null>((a, b) => (a && a.used <= b.used ? a : b), null);
    const spare = clip.readers.length >= MOST ? oldest(clip.readers) : clip.readers.length >= RESTING ? oldest(clip.readers.filter((r) => Date.now() - r.used > 1500 && !waited(r))) : null;
    if (spare) { clip.readers.splice(clip.readers.indexOf(spare), 1); spare.stop(); }
    const reader = new Reader(path, clip, { fps, alpha: !!media.alpha }, from, (k, frame) => {
      this.#keep(`${path}:${k}`, frame);
      for (const w of clip.waiting.get(k) ?? []) w.resolve(frame);
      clip.waiting.delete(k);
    }, (ended, words) => {
      clip.readers = clip.readers.filter((r) => r !== ended);
      // Clips often end a frame earlier than their length says: the last picture stays.
      if (ended.last && !ended.stopped) clip.end = Math.min(clip.end, ended.next - 1);
      const lost = [...clip.waiting].filter(([k]) => !clip.readers.some((r) => r.brings(k)));
      if (!lost.length || this.#stop.signal.aborted) return;
      const latest = Math.max(...lost.map(([k]) => k));
      // It had to make room for another one while someone was still waiting.
      if (ended.stopped) { this.#read(clip, path, media, Math.min(...lost.map(([k]) => k))).want(latest); return; }
      // When its sound goes on for longer, the picture ended before this. The last frame is found by beginning earlier.
      if (!ended.last && !words && from > 0) { this.#read(clip, path, media, Math.max(0, Math.min(from - Math.max(fps, (latest - from) * 4 + fps), Math.floor(clip.seconds * fps) - 3) | 0)).want(latest); return; }
      for (const [k, list] of lost) {
        clip.waiting.delete(k);
        for (const w of list) if (ended.last && k >= ended.next) w.resolve(ended.last); else w.reject(new Error(`This clip cannot be read${words ? `: ${words}` : ''}`));
      }
    });
    clip.readers.push(reader);
    return reader;
  }

  /** How this clip's colours have to be read. */
  async #study(path: string): Promise<Clip> {
    const { streams, format } = await probe(path);
    const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
    if (!video) throw new Error('this file has no picture');
    const { square, tame, into, clear } = readingOf(video);
    const filter = `${square}${tame}scale=${into}:flags=accurate_rnd+full_chroma_int+lanczos,format=${clear ? 'rgba' : 'yuvj444p'}`;
    // Files made for tape and broadcast do not say where their whole pictures are.
    const early = /^(mpeg|h26|hevc|avs|m4v)/.test(format.format_name ?? '') ? 10 : 0;
    return { filter, early, wholes: evenly(video) || early ? [] : await findWholes(path), readers: [], waiting: new Map(), end: Infinity, seconds: Number(video.duration) || Infinity };
  }

  #keep(key: string, frame: Buffer) {
    this.#frames.set(key, frame);
    this.#bytes += frame.length;
    for (const [old, bytes] of this.#frames) { if (this.#bytes < BUDGET) break; this.#frames.delete(old); this.#bytes -= bytes.length; }
  }
  #sweep() { for (const clip of this.#clips.values()) void clip.then((c) => { for (const r of c.readers) if (Date.now() - r.used > 15_000) r.stop(); c.readers = c.readers.filter((r) => !r.ended); }, () => {}); }
  close() { this.#stop.abort(); clearInterval(this.#sweeper); for (const clip of this.#clips.values()) void clip.then((c) => c.readers.forEach((r) => r.stop()), () => {}); }
}
