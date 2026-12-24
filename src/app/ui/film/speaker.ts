/** Plays the sound of a film or of a file. It is fetched ten seconds at a time, so that long ones are heard at once and take little room. Every track of a film comes by itself, so that a fader acts at once. */

export const RATE = 48_000;
/** Seconds: how long a piece is, and how much is lined up while it plays. */
export const PIECE = 10;
const AHEAD = 3;
const KEPT = 6;
/** Seconds in which one sound takes over from another. */
const FADE = 0.012;
/** Milliseconds: how long a moment is heard while the playhead is moved by hand, and how soon the next may follow. */
const [MOMENT, NEXT] = [90, 55];

/** Ten seconds of sound, every track by itself. */
export type Piece = ReadonlyMap<string, AudioBuffer>;
export interface Tape {
  /** The same as long as a piece sounds the same. Empty where there is silence. */
  keyOf(n: number): string;
  load(n: number): Promise<Piece | null>;
  /** How much louder a track is than in its pieces, on the left and on the right. */
  turn?(id: string): readonly [left: number, right: number];
}

let context: AudioContext | null = null;
export const desk = (): AudioContext => (context ??= new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }));
const whole = (seconds: number): number => Math.round(seconds * RATE) / RATE;
/** The next sample after a while. */
const soon = (audio: AudioContext, seconds: number): number => Math.ceil((audio.currentTime + seconds) * RATE) / RATE;
const latencyOf = (audio: AudioContext): number => audio.outputLatency || audio.baseLatency || 0;

/** Listens to what passes by, to show how loud it is. */
export class Ear {
  readonly node: ChannelSplitterNode;
  readonly #sides: AnalyserNode[];
  readonly #room: Float32Array<ArrayBuffer>;
  #tones: Float32Array<ArrayBuffer> | null = null;
  constructor(audio: AudioContext, size = 2048) {
    this.node = audio.createChannelSplitter(2);
    this.#room = new Float32Array(size);
    this.#sides = [0, 1].map((side) => { const ear = audio.createAnalyser(); ear.fftSize = size; this.node.connect(ear, side); return ear; });
  }
  /** The loudest sample of the last moment on each side. */
  peak(): [number, number] { return this.#sides.map((ear) => { ear.getFloatTimeDomainData(this.#room); let most = 0; for (const v of this.#room) if (v > most) most = v; else if (-v > most) most = -v; return most; }) as [number, number]; }
  /** How strong the last moment was between two pitches, in dB. */
  tones(): (from: number, to: number) => number {
    const [ear] = this.#sides as [AnalyserNode];
    const strong = (this.#tones ??= new Float32Array(ear.frequencyBinCount));
    ear.getFloatFrequencyData(strong);
    const wide = RATE / ear.fftSize;
    return (from, to) => { let most = -200; for (let k = Math.max(1, Math.round(from / wide)); k <= Math.max(1, Math.round(from / wide), Math.floor(to / wide)) && k < strong.length; k++) if (strong[k]! > most) most = strong[k]!; return most; };
  }
  /** How strong the last samples were, both sides together. */
  energy(count: number): number { return this.#sides.reduce((all, ear) => { ear.getFloatTimeDomainData(this.#room); let sum = 0; for (let i = this.#room.length - count; i < this.#room.length; i++) sum += this.#room[i]! ** 2; return all + sum / count; }, 0); }
}

/** One sound as it plays. Its tracks are turned up and down one by one, and it comes and goes as a whole. */
class Run {
  readonly #speaker: Speaker;
  readonly #channels = new Map<string, { input: GainNode; sides: [GainNode, GainNode]; out: ChannelMergerNode }>();
  readonly #voices = new Set<AudioBufferSourceNode>();
  readonly #begins: number;
  constructor(speaker: Speaker, begins: number) { this.#speaker = speaker; this.#begins = begins; }

  #channel(id: string) {
    let channel = this.#channels.get(id);
    if (channel) return channel;
    const audio = desk();
    const [input, split, out] = [audio.createGain(), audio.createChannelSplitter(2), audio.createChannelMerger(2)];
    // A sound with one side is heard on both.
    input.channelCount = 2;
    input.channelCountMode = 'explicit';
    input.connect(split);
    const sides = this.#speaker.turnOf(id).map((loud, side) => { const gain = audio.createGain(); gain.gain.value = loud; split.connect(gain, side); gain.connect(out, 0, side); return gain; }) as [GainNode, GainNode];
    input.gain.setValueAtTime(0, this.#begins);
    input.gain.linearRampToValueAtTime(1, this.#begins + FADE);
    out.connect(this.#speaker.ear(id).node);
    out.connect(this.#speaker.out);
    this.#channels.set(id, (channel = { input, sides, out }));
    return channel;
  }
  play(sound: Piece, when: number, offset: number, length: number, speed: number) {
    for (const [id, buffer] of sound) {
      if (offset >= buffer.duration) continue;
      const voice = desk().createBufferSource();
      voice.buffer = buffer;
      voice.playbackRate.value = speed;
      voice.connect(this.#channel(id).input);
      voice.start(when, offset, length);
      voice.onended = () => { this.#voices.delete(voice); voice.disconnect(); };
      this.#voices.add(voice);
    }
  }
  /** Takes up the loudness of its tracks. */
  tune() { const now = desk().currentTime; for (const [id, { sides }] of this.#channels) for (const [side, loud] of this.#speaker.turnOf(id).entries()) sides[side]!.gain.setTargetAtTime(loud, now, 0.008); }
  end(when: number) {
    for (const { input } of this.#channels.values()) { input.gain.cancelScheduledValues(when); input.gain.setValueAtTime(when < this.#begins + FADE ? Math.max(0, (when - this.#begins) / FADE) : 1, when); input.gain.linearRampToValueAtTime(0, when + FADE); }
    for (const voice of this.#voices) voice.stop(when + FADE + 0.002);
    setTimeout(() => { for (const { out } of this.#channels.values()) out.disconnect(); }, (when - desk().currentTime + 0.1) * 1000);
  }
}

export class Speaker {
  #tape: Tape | null = null;
  #coming: Tape | null = null;
  #run: Run | null = null;
  readonly #pieces = new Map<string, Promise<Piece | null>>();
  readonly #ears = new Map<string, Ear>();
  #out: GainNode | null = null;
  #muted = false;
  /** While it plays: which moment of the sound, in seconds, is heard at which time of the audio clock. */
  #clock: { when: number; at: number; from: number; to: number; loop: boolean; speed: number } | null = null;
  /** The pieces that are lined up, and when each of them is over. */
  #lined: Array<{ n: number; until: number }> = [];
  #turn = 0;
  #timer = 0;

  get muted(): boolean { return this.#muted; }
  set muted(muted: boolean) { this.#muted = muted; if (this.#out) this.#out.gain.setTargetAtTime(muted ? 0 : 1, desk().currentTime, 0.004); }
  /** Whether there is anything to hear. */
  get loaded(): boolean { return this.#tape !== null; }
  /** Where everything comes together on its way to the loudspeakers. */
  get out(): GainNode { if (!this.#out) { this.#out = desk().createGain(); this.#out.gain.value = this.#muted ? 0 : 1; this.#out.connect(desk().destination); this.#out.connect(this.ear('*').node); } return this.#out; }
  turnOf(id: string): readonly [number, number] { return this.#tape?.turn?.(id) ?? [1, 1]; }
  /** What listens to a track, or under * to all of them. */
  ear(id: string): Ear { let ear = this.#ears.get(id); if (!ear) this.#ears.set(id, (ear = new Ear(desk()))); return ear; }
  /** Whether anything has been played yet, so that there is something to listen to. */
  get woken(): boolean { return this.#out !== null; }
  /** Takes up the loudness of its tracks. */
  tune() { this.#run?.tune(); }

  #piece(tape: Tape, n: number): Promise<Piece | null> {
    const key = tape.keyOf(n);
    if (!key) return Promise.resolve(new Map());
    let piece = this.#pieces.get(key);
    this.#pieces.delete(key);
    piece ??= tape.load(n).catch(() => null).then((sound) => { if (!sound) this.#pieces.delete(key); return sound; });
    this.#pieces.set(key, piece);
    while (this.#pieces.size > KEPT) this.#pieces.delete(this.#pieces.keys().next().value!);
    return piece;
  }
  /** Fetches what is heard at a moment, in seconds, and soon after it. */
  async #ready(tape: Tape, at: number): Promise<Piece | null> {
    const n = Math.floor(at / PIECE);
    if (at - n * PIECE > PIECE - AHEAD) void this.#piece(tape, n + 1);
    return this.#piece(tape, n);
  }
  /** The same for a time in milliseconds. */
  async ready(T: number): Promise<void> { if (this.#tape) await this.#ready(this.#tape, T / 1000); }

  /** Which moment is heard at a time of the audio clock. */
  #position(when: number): number {
    const { when: began, at, from, to, loop, speed } = this.#clock!;
    const now = at + Math.max(0, when - began) * speed;
    return loop && now >= to ? from + ((now - from) % (to - from)) : now;
  }
  /** Seconds that have been heard since it began to play. Null while nothing says so. */
  get heard(): number | null { if (!this.#clock || !this.#tape || context?.state !== 'running') return null; return context.currentTime - latencyOf(context) - this.#clock.when; }

  /** Takes up another sound, or none. The one before is heard until the new one is there, and it goes on from the same moment. */
  async change(tape: Tape | null, T: number): Promise<void> {
    this.#coming = tape;
    if (!tape) { this.stop(); this.#tape = null; return; }
    const there = await this.#ready(tape, this.#clock ? this.#position(desk().currentTime + 0.1) : T / 1000);
    if (this.#coming !== tape) return;
    if (!there && this.#tape) return; // it sounds different by now, and the next one is about to come
    const before = this.#tape;
    this.#tape = tape;
    if (!before || !this.#clock) return;
    const audio = desk();
    this.#lined = this.#lined.filter((l) => l.until > audio.currentTime);
    // An edit somewhere else changes nothing of what is heard now.
    if (this.#lined.every(({ n }) => tape.keyOf(n) === before.keyOf(n))) { this.tune(); return; }
    const when = soon(audio, 0.03);
    this.#run?.end(when);
    this.#play(this.#position(when), when);
  }

  /** Plays from a time on. Tells how many milliseconds later it comes out of the loudspeakers. */
  start(T: number, [from, to]: [number, number], loop: boolean, speed: number): number {
    this.stop();
    if (!this.#tape) return 0;
    const audio = desk();
    void audio.resume();
    const [at, when] = [whole(T / 1000), soon(audio, 0.02)];
    this.#clock = { when, at, from: whole(from / 1000), to: whole(to / 1000), loop: loop && to - from >= 10, speed };
    this.#play(at, when);
    return (when - audio.currentTime + latencyOf(audio)) * 1000;
  }
  #play(at: number, when: number) {
    this.#lined = [];
    clearTimeout(this.#timer);
    this.#run = new Run(this, when);
    void this.#line(this.#run, ++this.#turn, at, when);
  }
  /** Lines up pieces. Each begins on the very sample on which the one before ends. */
  async #line(run: Run, turn: number, at: number, when: number) {
    const audio = desk();
    const { from, to, loop, speed } = this.#clock!;
    while (when < audio.currentTime + AHEAD) {
      if (at >= to - 1 / RATE) { if (!loop) return; at = from; }
      const n = Math.floor(at / PIECE + 1e-9);
      const end = Math.min(to, (n + 1) * PIECE);
      const tape = this.#tape!;
      const sound = await this.#piece(tape, n);
      if (turn !== this.#turn) return;
      if (tape !== this.#tape && tape.keyOf(n) !== this.#tape!.keyOf(n)) continue;
      // One that was not there in time joins in where the others would be by now.
      const late = Math.max(0, whole(audio.currentTime + 0.01 - when));
      const [offset, length] = [at - n * PIECE + late * speed, end - at - late * speed];
      if (sound && length > 0) run.play(sound, when + late, offset, length, speed);
      when += (end - at) / speed;
      this.#lined.push({ n, until: when });
      at = end;
    }
    this.#timer = window.setTimeout(() => void this.#line(run, turn, at, when), 400);
  }
  stop() {
    this.#turn++;
    clearTimeout(this.#timer);
    if (this.#run) this.#run.end(desk().currentTime);
    this.#run = this.#clock = null;
    this.#lined = [];
  }

  #touched = { run: null as Run | null, at: 0, next: null as number | null };
  /** Lets a moment be heard while the playhead is moved by hand. In quick succession the last one counts. */
  async touch(T: number) {
    const tape = this.#tape;
    if (!tape || this.#muted || this.#clock) return;
    const wait = this.#touched.at + NEXT - performance.now();
    if (wait > 0) { if (this.#touched.next === null) setTimeout(() => { const { next } = this.#touched; this.#touched.next = null; if (next !== null) void this.touch(next); }, wait); this.#touched.next = T; return; }
    this.#touched.at = performance.now();
    const n = Math.floor(T / 1000 / PIECE);
    const sound = await this.#piece(tape, n);
    if (!sound || this.#clock || this.#touched.at + 400 < performance.now()) return;
    const audio = desk();
    void audio.resume();
    const when = soon(audio, 0.004);
    this.#touched.run?.end(when);
    const run = (this.#touched.run = new Run(this, when));
    run.play(sound, when, T / 1000 - n * PIECE, MOMENT / 1000 + FADE, 1);
    run.end(when + MOMENT / 1000);
  }
}

/** Reads ten seconds as the engine sends them: the names of the tracks and how many sides each has, then their samples. */
export function readPiece(bytes: ArrayBuffer): Piece {
  const long = new DataView(bytes).getUint32(0, true);
  const names = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, long))) as Array<[id: string, sides: 1 | 2]>;
  let at = 4 + long;
  return new Map(names.map(([id, sides]) => {
    const buffer = new AudioBuffer({ numberOfChannels: sides, length: PIECE * RATE, sampleRate: RATE });
    for (let side = 0; side < sides; side++, at += PIECE * RATE * 4) buffer.copyToChannel(new Float32Array(bytes, at, PIECE * RATE), side);
    return [id, buffer];
  }));
}
/** A file by itself, whose pieces come as WAV. */
export const fileTape = (url: string): Tape => ({ keyOf: (n) => `${url}${n}`, load: async (n) => { const answer = await fetch(`${url}${n}`); if (!answer.ok) return null; const bytes = await answer.arrayBuffer(); return new Map(bytes.byteLength > 44 ? [['', await desk().decodeAudioData(bytes)]] : []); } });
