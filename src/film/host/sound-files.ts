import { run } from '../../programs.ts';
import { RATE, type Samples } from '../sound/samples.ts';

/** Reads any sound file, or the sound of a clip. */
export async function decode(path: string, signal?: AbortSignal): Promise<Samples> {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-nostdin', '-i', path, '-map', '0:a:0', '-vn', '-ac', '2', '-ar', String(RATE), '-f', 'f32le', '-'], { signal });
  const count = Math.floor(stdout.length / 8);
  const both = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + count * 8));
  const [left, right] = [new Float32Array(count), new Float32Array(count)];
  for (let i = 0; i < count; i++) { left[i] = both[i * 2]!; right[i] = both[i * 2 + 1]!; }
  return { left, right };
}

/** A WAV file with 32-bit floats. */
export function wav({ left, right }: Samples): Buffer {
  const head = Buffer.alloc(44);
  const size = left.length * 8;
  head.write('RIFF', 0); head.writeUInt32LE(36 + size, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(3, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 8, 28); head.writeUInt16LE(8, 32); head.writeUInt16LE(32, 34);
  head.write('data', 36); head.writeUInt32LE(size, 40);
  const both = new Float32Array(left.length * 2);
  for (let i = 0; i < left.length; i++) { both[i * 2] = left[i]!; both[i * 2 + 1] = right[i]!; }
  return Buffer.concat([head, Buffer.from(both.buffer)]);
}
