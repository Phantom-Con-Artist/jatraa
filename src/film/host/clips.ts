import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { run, start } from '../../programs.ts';
import type { Media } from '../format.ts';
import { evenly, probe, type Stream } from './media.ts';

/** How many pictures are read ahead, how many are waited for before reading begins elsewhere, and how many are read at a time when a clip plays backwards. Fewer when they are very large. */
const [AHEAD, NEAR, BLOCK] = [24, 48, 48];
/** How pictures are asked for when a clip does not simply play: only every so many, or from the last to the first. With `deep`, footage that is finer than a screen comes as it is. */
export interface Way { step?: number; back?: boolean; deep?: boolean }
/** A picture of a clip. Those that no picture format holds come as bare numbers: ten bits for red, green and blue, or sixteen with alpha. */
export interface Frame { type: string; body: Buffer; pixels?: { kind: Pixels; width: number; height: number } }
export type Pixels = 'rgb10' | 'rgba16';
/** Readers of one file: how many may rest, and how many there may be when all of them are needed, as in a split screen. */
const [RESTING, MOST] = [3, 8];
/** A picture that needs no other one to be drawn: when it is shown and when it is read, in seconds. */
interface Whole { shown: number; read: number }
interface Waiting { resolve(frame: Buffer): void; reject(error: Error): void }
interface Clip {
  path: string; filter: string; codec: string[]; type: string;
  /** What every picture ends with, or how long each is. */
  by: Buffer | number;
  pixels?: Frame['pixels'];
  ahead: number; block: number;
  /** Where its pictures are kept. */
  shelf: Shelf;
  /** How many seconds before a frame reading has to begin. */
  early: number; wholes: Whole[]; readers: Reader[]; waiting: Map<number, Waiting[]>;
  /** The last frame, once it is known. */
  end: number;
  /** How many seconds the picture lasts, if the file says so. */
  seconds: number;
}

/** Pictures, kept while there is room for them. */
class Shelf {
  readonly #most: number;
  #frames = new Map<string, Buffer>();
  #bytes = 0;
  constructor(most: number) { this.#most = most; }
  has(key: string): boolean { return this.#frames.has(key); }
  get(key: string): Buffer | undefined { const frame = this.#frames.get(key); if (frame) { this.#frames.delete(key); this.#frames.set(key, frame); } return frame; }
  drop(key: string) { const frame = this.#frames.get(key); if (frame && this.#frames.delete(key)) this.#bytes -= frame.length; }
  keep(key: string, frame: Buffer) {
    this.drop(key);
    this.#frames.set(key, frame);
    this.#bytes += frame.length;
    for (const old of this.#frames.keys()) { if (this.#bytes < this.#most) break; this.drop(old); }
  }
}

/** Cuts a stream into pictures. */
function cutter(by: Buffer | number, onPicture: (picture: Buffer) => void): (part: Buffer) => void {
  if (typeof by === 'number') {
    let [picture, filled]: [Buffer | null, number] = [null, 0];
    return (part) => {
      for (let at = 0; at < part.length;) {
        picture ??= Buffer.allocUnsafeSlow(by);
        const n = part.copy(picture, filled, at);
        [at, filled] = [at + n, filled + n];
        if (filled === by) { const whole = picture; [picture, filled] = [null, 0]; onPicture(whole); }
      }
    };
  }
  let parts: Buffer[] = [];
  let tail: Buffer = Buffer.alloc(0);
  return (part) => {
    while (part.length) {
      // The mark may lie across the border between two parts.
      const seam = Buffer.concat([tail, part.subarray(0, by.length - 1)]).indexOf(by);
      const inside = seam < 0 ? part.indexOf(by) : -1;
      if (seam < 0 && inside < 0) { parts.push(part); tail = Buffer.concat([tail, part.subarray(-by.length)]).subarray(1 - by.length); return; }
      const end = seam < 0 ? inside + by.length : seam + by.length - tail.length;
      const whole = Buffer.concat([...parts, part.subarray(0, end)]);
      [parts, tail, part] = [[], Buffer.alloc(0), part.subarray(end)];
      onPicture(whole);
    }
  };
}

/** Reads one clip from some frame on, a little ahead of what is asked for. */
class Reader {
  next: number;
  /** It brings only every so many frames. */
  readonly step: number;
  /** Where it was told to stop, if anywhere. */
  readonly until: number;
  used = 0;
  last: Buffer | null = null;
  ended = false;
  /** Up to which frame it was asked. */
  wanted: number;
  readonly #ahead: number;
  #child: ChildProcessWithoutNullStreams;
  #words = '';

  constructor(clip: Clip, { fps, step = 1, most = Infinity }: { fps: number; step?: number; most?: number }, from: number, onFrame: (n: number, frame: Buffer) => void, onEnd: (reader: Reader, error: string) => void) {
    this.next = this.wanted = from;
    this.step = step;
    this.until = from + most * step;
    this.#ahead = clip.ahead;
    this.#child = start('ffmpeg', ['-v', 'error', '-nostdin', ...input(clip, from, fps), '-vf', `${count(from, fps)},${step > 1 ? `select='not(mod(n\\,${step}))',setpts=N,` : ''}${clip.filter}`, ...(most < Infinity ? ['-frames:v', String(most)] : []), ...clip.codec, '-']);
    this.#child.stderr.setEncoding('utf8').on('data', (d: string) => { this.#words = (this.#words + d).slice(-2000); });
    this.#child.stdin.end();
    const cut = cutter(clip.by, (frame) => { this.last = frame; this.next += step; onFrame(this.next - step, frame); });
    this.#child.stdout.on('data', (part: Buffer) => { cut(part); if (this.next > this.wanted + this.#ahead * step) this.#child.stdout.pause(); });
    this.#child.on('error', (error) => { this.ended = true; onEnd(this, error.message); });
    this.#child.on('close', () => { this.ended = true; onEnd(this, this.#words.trim().split('\n').at(-1) ?? ''); });
  }
  want(n: number) { this.used = Date.now(); this.wanted = Math.max(this.wanted, n); if (this.next <= this.wanted + (this.#ahead / 2) * this.step) this.#child.stdout.resume(); }
  /** After how many more pictures it brings this frame. Below 0 when it has brought it, and nothing when it never does. */
  away(n: number): number { const k = (n - this.next) / this.step; return this.ended || k % 1 || n >= this.until ? NaN : k; }
  /** Whether this frame is on its way. */
  brings(n: number): boolean { return n <= this.wanted && this.away(n) >= 0; }
  /** Whether it was stopped before its end. */
  stopped = false;
  stop() { this.ended = this.stopped = true; this.#child.stdout.removeAllListeners('data'); this.#child.kill('SIGKILL'); }
}

/** Begins at the last whole picture before a frame, or earlier. What comes before the frame is left out by `count`. */
function input({ path, early, wholes }: Clip, n: number, fps: number): string[] {
  const shown = (n + 0.49) / fps;
  // Whole pictures are looked up by when they are read. When frames come unevenly, that can be long before they are shown.
  const next = wholes.find((w) => w.shown > shown);
  const from = Math.min(shown, next ? next.read - 0.002 : Infinity) - early;
  return ['-copyts', '-start_at_zero', ...(n > 0 && from > 0 ? ['-noaccurate_seek', '-ss', from.toFixed(6)] : []), '-i', path, '-map', '0:v:0', '-an', '-sn', '-fps_mode', 'cfr'];
}
/** Counts frames by the clock of the file, so that a frame is the same one wherever reading began, also when they come unevenly. */
const count = (n: number, fps: number): string => `fps=${fps}${n > 0 ? `,trim=start_pts=${n},setpts=PTS-${n}` : ''}`;
/** What a JPEG and a PNG end with. In both it can stand nowhere else. */
const [JPEG_END, PNG_END] = [Buffer.from('\xff\xd9', 'latin1'), Buffer.from('IEND\xaeB`\x82', 'latin1')];

/** How the picture of a file has to be read, so that a JPEG of it has the right shape and colours. `tame` is for footage brighter than a screen, `into` says how scale turns the colours over. */
export function readingOf(video: Stream): { square: string; tame: string; into: string; clear: boolean; matrix: string } {
  const matrix = /709/.test(video.color_space ?? '') ? 'bt709' : /2020/.test(video.color_space ?? '') ? 'bt2020' : /170|470|601/.test(video.color_space ?? '') ? 'bt601' : (video.height ?? 0) >= 720 ? 'bt709' : 'bt601';
  const bright = /2084|b67/.test(video.color_transfer ?? '');
  const kind = video.pix_fmt ?? '';
  return {
    square: video.sample_aspect_ratio && !['1:1', '0:1'].includes(video.sample_aspect_ratio) ? 'scale=iw*sar:ih,setsar=1,' : '',
    tame: bright ? 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=limited,format=yuv444p,' : '',
    into: `${/rgb|bgr|gbr|pal8|gray/.test(kind) ? '' : `in_color_matrix=${bright ? 'bt709' : matrix}:`}out_color_matrix=bt601:out_range=full`,
    clear: /a(?!y|rgb)|argb|rgba|bgra|ya8|pal8/.test(kind) && !/gray(?!a)/.test(kind),
    matrix: /rgb|bgr|gbr|pal8/.test(kind) ? 'gbr' : bright ? 'bt709' : matrix,
  };
}

/** Whether there is more in a picture than the 256 steps of a screen: ten bits and up. */
const isDeep = (video: Stream) => /(?:9|10|12|14|16|32|48|64)(?:le|be)$/.test(video.pix_fmt ?? '');
let zscale: Promise<boolean> | undefined;
/** Whether ffmpeg has the filter that changes colours most exactly. */
const hasZscale = () => (zscale ??= run('ffmpeg', ['-v', 'error', '-filters'], { seconds: 20 }).then(({ stdout }) => /\bzscale\b/.test(stdout.toString()), () => false));
/** Turns every step of a fine picture into numbers for red, green and blue. */
async function finely({ tame, matrix, clear }: ReturnType<typeof readingOf>, width: number, height: number): Promise<string> {
  const into = clear ? 'rgba64le' : 'x2bgr10le';
  const before = tame.replace('format=yuv444p,', 'format=yuv444p12le,');
  if (width % 2 || height % 2 || clear || !(await hasZscale())) return `${before}scale=w=${width}:h=${height}:${matrix === 'gbr' ? '' : `in_color_matrix=${matrix}:`}out_range=full:flags=accurate_rnd+full_chroma_int+lanczos,format=${into}`;
  return `${before}zscale=w=${width}:h=${height}:matrixin=${{ bt709: '709', bt2020: '2020_ncl', bt601: '170m' }[matrix] ?? 'gbr'}:matrix=gbr:range=full:filter=spline36,format=gbrp10le,format=${into}`;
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
  readonly #usual = new Shelf(300e6);
  /** Fine pictures are let go of once they were used. Until then they stay, as reading them again would take far longer. */
  readonly #fine = new Shelf(900e6);
  #clips = new Map<string, Promise<Clip>>();
  #sweeper = setInterval(() => this.#sweep(), 5000).unref();
  readonly #stop = new AbortController();
  /** How often reading a file was begun. Each time takes a while. */
  begun = 0;

  #studied = new Map<string, Promise<{ video: Stream; early: number; wholes: Whole[] }>>();

  #clip(path: string, media: Media, deep = false): Promise<Clip> {
    const key = `${path}${deep ? ' deep' : ''}`;
    let clip = this.#clips.get(key);
    if (!clip) { this.#clips.set(key, (clip = this.#study(path, media, deep))); clip.catch(() => this.#clips.delete(key)); }
    return clip;
  }

  async frame(path: string, media: Media, n: number, { step = 1, back = false, deep = false }: Way = {}): Promise<Frame> {
    const clip = await this.#clip(path, media, deep);
    const { type, pixels, ahead, shelf } = clip;
    n = Math.max(0, Math.min(n, clip.end));
    const key = `${path}:${n}`;
    const known = shelf.get(key);
    if (known && !back) clip.readers.find((r) => r.step === step && r.away(n) < 0 && r.away(n) > -ahead)?.want(n);
    if (back) this.#backwards(clip, media, n, step);
    const body = known ?? (await new Promise<Buffer>((resolve, reject) => {
      clip.waiting.set(n, [...(clip.waiting.get(n) ?? []), { resolve, reject }]);
      (clip.readers.find((r) => r.brings(n)) ?? clip.readers.find((r) => (r.step === step || step === 1) && r.away(n) >= 0 && r.away(n) < Math.max(clip.ahead, NEAR)) ?? this.#read(clip, media, n, { step })).want(n);
    }));
    if (pixels) shelf.drop(key); // whoever draws with it keeps it
    return { type, body, pixels };
  }

  /** A file can only be read forwards. So the frames that lead up to this one are read together, and those before them in time. */
  #backwards(clip: Clip, media: Media, n: number, step: number) {
    const { block: many } = clip;
    const place = Math.floor(n / step);
    const block = Math.floor(place / many);
    for (const b of place % many < many - Math.min(12, many / 4) ? [block, block - 1] : [block]) {
      if (b < 0) continue;
      const frames = Array.from({ length: many }, (_, i) => (n % step) + (b * many + i) * step).filter((k) => k <= clip.end && (b < block || k <= n));
      const first = frames.findIndex((k) => !clip.shelf.has(`${clip.path}:${k}`) && !clip.readers.some((r) => r.brings(k)));
      if (first >= 0) this.#read(clip, media, frames[first]!, { step, most: frames.length - first }).want(frames.at(-1)!);
    }
  }

  /** One picture by itself, for a small view or a playhead that is dragged. It starts no reader, and is no larger than needed. */
  async single(path: string, media: Media, n: number, high = 0): Promise<Frame> {
    const clip = await this.#clip(path, media);
    const { type, shelf } = clip;
    n = Math.max(0, Math.min(n, clip.end));
    const key = `${path}:${n}${high ? `:${high}` : ''}`;
    const known = shelf.get(key) ?? shelf.get(`${path}:${n}`);
    if (known) return { type, body: known };
    if (clip.readers.some((r) => r.away(n) >= 0 && r.away(n) < AHEAD)) return this.frame(path, media, n);
    const { stdout } = await run('ffmpeg', ['-v', 'error', '-nostdin', ...input(clip, n, media.fps ?? 30), '-frames:v', '1', '-vf', `${count(n, media.fps ?? 30)},${high ? `scale=-2:${high}:flags=area,` : ''}${clip.filter}`, ...clip.codec, '-'], { signal: this.#stop.signal, seconds: 60 });
    if (!stdout.length) return this.frame(path, media, n); // past its end
    shelf.keep(key, stdout);
    return { type, body: stdout };
  }

  #read(clip: Clip, media: Media, from: number, { step = 1, most }: { step?: number; most?: number } = {}): Reader {
    const fps = media.fps ?? 30;
    const waited = (r: Reader) => [...clip.waiting.keys()].some((k) => r.brings(k));
    const oldest = (readers: Reader[]) => readers.reduce<Reader | null>((a, b) => (a && a.used <= b.used ? a : b), null);
    const spare = clip.readers.length >= MOST ? oldest(clip.readers) : clip.readers.length >= RESTING ? oldest(clip.readers.filter((r) => Date.now() - r.used > 1500 && !waited(r))) : null;
    if (spare) { clip.readers.splice(clip.readers.indexOf(spare), 1); spare.stop(); }
    const reader = new Reader(clip, { fps, step, most }, from, (k, frame) => {
      clip.shelf.keep(`${clip.path}:${k}`, frame);
      for (const w of clip.waiting.get(k) ?? []) w.resolve(frame);
      clip.waiting.delete(k);
    }, (ended, words) => {
      clip.readers = clip.readers.filter((r) => r !== ended);
      // Clips often end a frame earlier than their length says: the last picture stays.
      if (ended.last && !ended.stopped && ended.next < ended.until && step === 1) clip.end = Math.min(clip.end, ended.next - 1);
      const lost = [...clip.waiting].filter(([k]) => !clip.readers.some((r) => r.brings(k)));
      if (!lost.length || this.#stop.signal.aborted) return;
      const latest = Math.max(...lost.map(([k]) => k));
      // It had to make room for another one while someone was still waiting.
      if (ended.stopped) { this.#read(clip, media, Math.min(...lost.map(([k]) => k))).want(latest); return; }
      // When its sound goes on for longer, the picture ended before this. The last frame is found by beginning earlier.
      if (!ended.last && !words && from > 0) { this.#read(clip, media, Math.max(0, Math.min(from - Math.max(fps, (latest - from) * 4 + fps), Math.floor(clip.seconds * fps) - 3) | 0)).want(latest); return; }
      for (const [k, list] of lost) {
        clip.waiting.delete(k);
        for (const w of list) if (ended.last && k >= ended.next) w.resolve(ended.last); else w.reject(new Error(`This clip cannot be read${words ? `: ${words}` : ''}`));
      }
    });
    clip.readers.push(reader);
    this.begun++;
    return reader;
  }

  /** What a file is like, and where reading can begin. */
  #look(path: string) {
    let known = this.#studied.get(path);
    if (!known) {
      this.#studied.set(path, (known = probe(path).then(async ({ streams, format }) => {
        const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
        if (!video) throw new Error('this file has no picture');
        // Files made for tape and broadcast do not say where their whole pictures are.
        if (/^(mpeg|h26|hevc|avs|m4v)/.test(format.format_name ?? '')) return { video, early: 10, wholes: [] };
        // Some pictures are read after a whole one and shown before it, but still need those from further back. So reading must not begin there.
        const [frames, seconds] = (video.avg_frame_rate ?? '').split('/').map(Number);
        const early = video.has_b_frames ? (video.has_b_frames + 1) / (frames! / (seconds || 1) || 30) : 0;
        return { video, early, wholes: evenly(video) ? [] : await findWholes(path) };
      })));
      known.catch(() => this.#studied.delete(path));
    }
    return known;
  }

  /** How this clip's colours have to be read. */
  async #study(path: string, media: Media, deep: boolean): Promise<Clip> {
    const { video, early, wholes } = await this.#look(path);
    const reading = readingOf(video);
    const { square, tame, into, clear } = reading;
    const same = { path, early, wholes, readers: [], waiting: new Map(), end: Infinity, seconds: Number(video.duration) || Infinity };
    if (deep && isDeep(video) && media.width && media.height) {
      const [{ width, height }, kind]: [Media, Pixels] = [media, clear ? 'rgba16' : 'rgb10'];
      const size = width! * height! * (clear ? 8 : 4);
      return { ...same, shelf: this.#fine, filter: await finely(reading, width!, height!), codec: ['-f', 'rawvideo'], type: 'application/octet-stream', by: size, pixels: { kind, width: width!, height: height! }, ahead: Math.max(4, Math.min(AHEAD, Math.floor(120e6 / size))), block: Math.max(8, Math.min(BLOCK, Math.floor(200e6 / size))) };
    }
    const filter = `${square}${tame}scale=${into}:flags=accurate_rnd+full_chroma_int+lanczos,format=${clear ? 'rgba' : 'yuvj444p'}`;
    return { ...same, shelf: this.#usual, filter, codec: [...(clear ? ['-c:v', 'png', '-compression_level', '1'] : ['-c:v', 'mjpeg', '-q:v', '2']), '-f', 'image2pipe'], type: clear ? 'image/png' : 'image/jpeg', by: clear ? PNG_END : JPEG_END, ahead: AHEAD, block: BLOCK };
  }

  #sweep() { for (const clip of this.#clips.values()) void clip.then((c) => { for (const r of c.readers) if (Date.now() - r.used > 15_000) r.stop(); c.readers = c.readers.filter((r) => !r.ended); }, () => {}); }
  close() { this.#stop.abort(); clearInterval(this.#sweeper); for (const clip of this.#clips.values()) void clip.then((c) => c.readers.forEach((r) => r.stop()), () => {}); }
}
