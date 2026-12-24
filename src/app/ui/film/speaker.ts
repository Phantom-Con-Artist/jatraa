/** Plays a sound that is fetched ten seconds at a time, so that long ones are heard at once and take little room. */

const RATE = 48_000;
/** Seconds: how long a piece is, and how much is lined up while it plays. */
const [PIECE, AHEAD] = [10, 3];
const KEPT = 8;

let context: AudioContext | null = null;
const desk = (): AudioContext => (context ??= new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }));
const whole = (seconds: number): number => Math.round(seconds * RATE) / RATE;

export class Speaker {
  /** Where a piece is found. */
  readonly #url: (n: number) => string;
  readonly #pieces = new Map<number, Promise<AudioBuffer | null>>();
  readonly #playing = new Set<AudioBufferSourceNode>();
  #volume: GainNode | null = null;
  #muted = false;
  #turn = 0;
  #timer = 0;

  constructor(url: (n: number) => string) { this.#url = url; }

  get muted(): boolean { return this.#muted; }
  set muted(muted: boolean) { this.#muted = muted; if (this.#volume) this.#volume.gain.value = muted ? 0 : 1; }

  #piece(n: number): Promise<AudioBuffer | null> {
    let piece = this.#pieces.get(n);
    this.#pieces.delete(n);
    piece ??= fetch(this.#url(n)).then(async (answer) => (answer.ok ? desk().decodeAudioData(await answer.arrayBuffer()) : null)).catch(() => null).then((sound) => { if (!sound) this.#pieces.delete(n); return sound; });
    this.#pieces.set(n, piece);
    while (this.#pieces.size > KEPT) this.#pieces.delete(this.#pieces.keys().next().value!);
    return piece;
  }
  /** Fetches what is heard at a time, in milliseconds, and soon after it. */
  async ready(T: number): Promise<void> {
    const n = Math.floor(T / 1000 / PIECE);
    if (T / 1000 - n * PIECE > PIECE - AHEAD) void this.#piece(n + 1);
    await this.#piece(n);
  }

  /** Plays from a time on. Tells how many milliseconds later it comes out of the speakers. */
  start(T: number, [from, to]: [number, number], loop: boolean, speed: number): number {
    this.stop();
    const turn = this.#turn;
    const audio = desk();
    if (!this.#volume) { this.#volume = audio.createGain(); this.#volume.gain.value = this.#muted ? 0 : 1; this.#volume.connect(audio.destination); }
    const volume = this.#volume;
    void audio.resume();
    const [first, last] = [whole(from / 1000), whole(to / 1000)];
    let [at, when] = [whole(T / 1000), Math.ceil((audio.currentTime + 0.02) * RATE) / RATE];
    const wait = (when - audio.currentTime + (audio.outputLatency || audio.baseLatency || 0)) * 1000;
    // Every piece begins on the very sample on which the one before ends.
    const line = async () => {
      while (when < audio.currentTime + AHEAD) {
        if (at >= last - 1 / RATE) { if (!loop || last - first < 0.01) return; at = first; }
        const n = Math.floor(at / PIECE + 1e-9);
        const end = Math.min(last, (n + 1) * PIECE);
        const sound = await this.#piece(n);
        if (turn !== this.#turn) return;
        // One that was not there in time joins in where the others would be by now.
        const late = Math.max(0, whole(audio.currentTime + 0.01 - when));
        const [offset, length] = [at - n * PIECE + late * speed, end - at - late * speed];
        if (sound && length > 0 && offset < sound.duration) {
          const source = audio.createBufferSource();
          source.buffer = sound;
          source.playbackRate.value = speed;
          source.connect(volume);
          source.start(when + late, offset, length);
          source.onended = () => { this.#playing.delete(source); source.disconnect(); };
          this.#playing.add(source);
        }
        when += (end - at) / speed;
        at = end;
      }
      this.#timer = window.setTimeout(() => void line(), 400);
    };
    void line();
    return wait;
  }
  stop() {
    this.#turn++;
    clearTimeout(this.#timer);
    for (const source of this.#playing) { source.onended = null; source.stop(); source.disconnect(); }
    this.#playing.clear();
  }
}
