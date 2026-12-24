import { RATE, type Samples } from '../sound/samples.ts';

/** A WAV file with 32-bit floats. */
export const wav = (sound: Samples): Buffer => Buffer.concat([wavHead(sound.left.length), wavBody(sound)]);
/** What such a file begins with, when it is written bit by bit. */
export function wavHead(count: number): Buffer {
  const head = Buffer.alloc(44);
  const size = count * 8;
  head.write('RIFF', 0); head.writeUInt32LE(36 + size, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(3, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 8, 28); head.writeUInt16LE(8, 32); head.writeUInt16LE(32, 34);
  head.write('data', 36); head.writeUInt32LE(size, 40);
  return head;
}
export function wavBody({ left, right }: Samples): Buffer {
  const both = new Float32Array(left.length * 2);
  for (let i = 0; i < left.length; i++) { both[i * 2] = left[i]!; both[i * 2 + 1] = right[i]!; }
  return Buffer.from(both.buffer);
}
