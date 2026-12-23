import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { start } from '../../programs.ts';
import type { Media } from '../format.ts';
import { probe } from './media.ts';

const AHEAD = 24;
const NEAR = 48;
const BUDGET = 300e6;
interface Waiting { resolve(frame: Buffer): void; reject(error: Error): void }

/** Reads one clip from some frame on, a little ahead of what is asked for. */
class Reader {
  next: number;
  used = 0;
  last: Buffer | null = null;
  ended = false;
  #child: ChildProcessWithoutNullStreams;
  #rest: Buffer = Buffer.alloc(0);
  #wanted: number;
  #words = '';

  constructor(path: string, filter: string, { fps, alpha }: { fps: number; alpha: boolean }, from: number, onFrame: (n: number, frame: Buffer) => void, onEnd: (reader: Reader, error: string) => void) {
    this.next = this.#wanted = from;
    // Landing just before the frame keeps rounding from ever skipping it.
    const seek = from > 0 ? ['-ss', ((from - 0.25) / fps).toFixed(6)] : [];
    this.#child = start('ffmpeg', ['-v', 'error', '-nostdin', ...seek, '-i', path, '-map', '0:v:0', '-an', '-sn', '-vf', `fps=${fps},${filter}`, ...(alpha ? ['-c:v', 'png', '-compression_level', '1'] : ['-c:v', 'mjpeg', '-q:v', '2']), '-f', 'image2pipe', '-']);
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
      if (this.next > this.#wanted + AHEAD) this.#child.stdout.pause();
    });
    this.#child.on('error', (error) => { this.ended = true; onEnd(this, error.message); });
    this.#child.on('close', () => { this.ended = true; onEnd(this, this.#words.trim().split('\n').at(-1) ?? ''); });
  }
  want(n: number) { this.used = Date.now(); this.#wanted = Math.max(this.#wanted, n); if (this.next <= this.#wanted + AHEAD / 2) this.#child.stdout.resume(); }
  stop() { this.ended = true; this.#child.stdout.removeAllListeners('data'); this.#child.kill('SIGKILL'); }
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

/** Single frames of a film's clips. Playing asks for them in order, so a few readers run ahead. */
export class Clips {
  #frames = new Map<string, Buffer>();
  #bytes = 0;
  #clips = new Map<string, Promise<{ filter: string; readers: Reader[]; waiting: Map<number, Waiting[]>; end: number }>>();
  #sweeper = setInterval(() => this.#sweep(), 5000).unref();

  async frame(path: string, media: Media, n: number): Promise<{ type: string; body: Buffer }> {
    const type = media.alpha ? 'image/png' : 'image/jpeg';
    const fps = media.fps ?? 30;
    this.#clips.set(path, this.#clips.get(path) ?? this.#study(path));
    const clip = await this.#clips.get(path)!;
    n = Math.max(0, Math.min(n, clip.end));
    const known = this.#frames.get(`${path}:${n}`);
    if (known) { this.#frames.delete(`${path}:${n}`); this.#frames.set(`${path}:${n}`, known); clip.readers.find((r) => !r.ended && n <= r.next && r.next - n < AHEAD)?.want(n); return { type, body: known }; }
    const body = await new Promise<Buffer>((resolve, reject) => {
      clip.waiting.set(n, [...(clip.waiting.get(n) ?? []), { resolve, reject }]);
      let reader = clip.readers.find((r) => !r.ended && n >= r.next && n - r.next < NEAR);
      if (!reader) {
        while (clip.readers.length >= 3) { const oldest = clip.readers.reduce((a, b) => (a.used < b.used ? a : b)); clip.readers.splice(clip.readers.indexOf(oldest), 1); oldest.stop(); }
        reader = new Reader(path, clip.filter, { fps, alpha: !!media.alpha }, n, (k, frame) => {
          this.#keep(`${path}:${k}`, frame);
          for (const w of clip.waiting.get(k) ?? []) w.resolve(frame);
          clip.waiting.delete(k);
        }, (ended, words) => {
          clip.readers = clip.readers.filter((r) => r !== ended);
          // Clips often end a frame earlier than their length says: the last picture stays.
          if (ended.last) clip.end = Math.min(clip.end, ended.next - 1);
          for (const [k, list] of clip.waiting) {
            if (clip.readers.some((r) => k >= r.next && k - r.next < NEAR)) continue;
            clip.waiting.delete(k);
            for (const w of list) if (ended.last && k >= ended.next) w.resolve(ended.last); else w.reject(new Error(`This clip cannot be read${words ? `: ${words}` : ''}`));
          }
        });
        clip.readers.push(reader);
      }
      reader.want(n);
    });
    return { type, body };
  }

  /** How this clip's colours have to be read. */
  async #study(path: string) {
    const { streams } = await probe(path);
    const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
    if (!video) throw new Error('this file has no picture');
    const matrix = /709/.test(video.color_space ?? '') ? 'bt709' : /2020/.test(video.color_space ?? '') ? 'bt2020' : /170|470|601/.test(video.color_space ?? '') ? 'bt601' : (video.height ?? 0) >= 720 ? 'bt709' : 'bt601';
    const bright = /2084|b67/.test(video.color_transfer ?? '');
    const square = video.sample_aspect_ratio && !['1:1', '0:1'].includes(video.sample_aspect_ratio) ? 'scale=iw*sar:ih,setsar=1,' : '';
    const rgb = /rgb|bgr|gbr|pal8|gray/.test(video.pix_fmt ?? '');
    const tame = bright ? 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=limited,format=yuv444p,' : '';
    const filter = `${square}${tame}scale=${rgb ? '' : `in_color_matrix=${bright ? 'bt709' : matrix}:`}out_color_matrix=bt601:out_range=full:flags=accurate_rnd+full_chroma_int+lanczos,format=${/a(?!y|rgb)|argb|rgba|bgra|ya8|pal8/.test(video.pix_fmt ?? '') && !/gray(?!a)/.test(video.pix_fmt ?? '') ? 'rgba' : 'yuvj444p'}`;
    return { filter, readers: [] as Reader[], waiting: new Map<number, Waiting[]>(), end: Infinity };
  }

  #keep(key: string, frame: Buffer) {
    this.#frames.set(key, frame);
    this.#bytes += frame.length;
    for (const [old, bytes] of this.#frames) { if (this.#bytes < BUDGET) break; this.#frames.delete(old); this.#bytes -= bytes.length; }
  }
  #sweep() { for (const clip of this.#clips.values()) void clip.then((c) => { for (const r of c.readers) if (Date.now() - r.used > 15_000) r.stop(); c.readers = c.readers.filter((r) => !r.ended); }, () => {}); }
  close() { clearInterval(this.#sweeper); for (const clip of this.#clips.values()) void clip.then((c) => c.readers.forEach((r) => r.stop()), () => {}); }
}
