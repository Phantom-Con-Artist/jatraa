/** Turns a stretch of numbers into the waves it is made of, and back. The size is a power of two. */
export class Fourier {
  readonly size: number;
  readonly #cos: Float64Array;
  readonly #sin: Float64Array;
  readonly #flip: Uint32Array;

  constructor(size: number) {
    this.size = size;
    this.#cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size));
    this.#sin = Float64Array.from({ length: size / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / size));
    this.#flip = Uint32Array.from({ length: size }, (_, i) => { let r = 0; for (let b = 1, v = i; b < size; b <<= 1, v >>= 1) r = (r << 1) | (v & 1); return r; });
  }

  /** In place. Backwards it gives the numbers again, each multiplied by the size. */
  run(re: Float64Array, im: Float64Array, back = false) {
    const { size } = this;
    const [cos, sin, flip] = [this.#cos, this.#sin, this.#flip];
    for (let i = 0; i < size; i++) { const j = flip[i]!; if (j > i) { let v = re[i]!; re[i] = re[j]!; re[j] = v; v = im[i]!; im[i] = im[j]!; im[j] = v; } }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half);
      for (let k = 0, w = 0; k < half; k++, w += step) {
        const c = cos[w]!;
        const s = back ? sin[w]! : -sin[w]!;
        for (let i = k; i < size; i += half * 2) {
          const j = i + half;
          const r = re[j]! * c - im[j]! * s;
          const m = re[j]! * s + im[j]! * c;
          re[j] = re[i]! - r; im[j] = im[i]! - m;
          re[i]! += r; im[i]! += m;
        }
      }
    }
  }
}
