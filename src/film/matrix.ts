/** Four by four, column by column, as WebGL wants it. x right, y down, z towards the viewer. */
export type Mat4 = number[];
export const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!;
  return out;
}

export const translate = (x: number, y: number, z = 0): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const scale = (x: number, y: number, z = 1): Mat4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];

export interface Turn { rotation: number; rotationX: number; rotationY: number; skew: number; scaleX: number; scaleY: number }

/** Move to a place, turn and grow around a point: the way CSS combines them. Angles in degrees. */
export function place(x: number, y: number, z: number, { rotation, rotationX, rotationY, skew, scaleX, scaleY }: Turn, pivotX = 0, pivotY = 0): Mat4 {
  const rad = Math.PI / 180;
  const [cz, sz] = [Math.cos(rotation * rad), Math.sin(rotation * rad)];
  const k = Math.tan(Math.max(-89, Math.min(89, skew)) * rad);
  // In the plane: turn, slant, grow.
  let m: Mat4 = [cz * scaleX, sz * scaleX, 0, 0, (cz * k - sz) * scaleY, (sz * k + cz) * scaleY, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  if (rotationY) { const [c, s] = [Math.cos(rotationY * rad), Math.sin(rotationY * rad)]; m = multiply([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1], m); }
  if (rotationX) { const [c, s] = [Math.cos(rotationX * rad), Math.sin(rotationX * rad)]; m = multiply([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1], m); }
  m[12] = x - m[0]! * pivotX - m[4]! * pivotY;
  m[13] = y - m[1]! * pivotX - m[5]! * pivotY;
  m[14] = z - m[2]! * pivotX - m[6]! * pivotY;
  return m;
}

export function invert(m: Mat4): Mat4 | null {
  const [a, b, c, d, e, f, g, h, i, j, k, l, n, o, p, q] = m as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
  const [s0, s1, s2, s3, s4, s5] = [a * f - b * e, a * g - c * e, a * h - d * e, b * g - c * f, b * h - d * f, c * h - d * g];
  const [c5, c4, c3, c2, c1, c0] = [k * q - l * p, j * q - l * o, j * p - k * o, i * q - l * n, i * p - k * n, i * o - j * n];
  const det = s0 * c5 - s1 * c4 + s2 * c3 + s3 * c2 - s4 * c1 + s5 * c0;
  if (Math.abs(det) < 1e-12) return null;
  return [
    f * c5 - g * c4 + h * c3, -b * c5 + c * c4 - d * c3, o * s5 - p * s4 + q * s3, -j * s5 + k * s4 - l * s3,
    -e * c5 + g * c2 - h * c1, a * c5 - c * c2 + d * c1, -n * s5 + p * s2 - q * s1, i * s5 - k * s2 + l * s1,
    e * c4 - f * c2 + h * c0, -a * c4 + b * c2 - d * c0, n * s4 - o * s2 + q * s0, -i * s4 + j * s2 - l * s0,
    -e * c3 + f * c1 - g * c0, a * c3 - b * c1 + c * c0, -n * s3 + o * s1 - p * s0, i * s3 - j * s1 + k * s0,
  ].map((v) => v / det);
}

/** Where a point of a flat layer lands: x, y and the depth divisor, which is 0 or less behind the camera. */
export const project = (m: Mat4, x: number, y: number): [x: number, y: number, w: number] => {
  const w = m[3]! * x + m[7]! * y + m[15]!;
  const by = w > 1e-6 ? 1 / w : 0;
  return [(m[0]! * x + m[4]! * y + m[12]!) * by, (m[1]! * x + m[5]! * y + m[13]!) * by, w];
};

/** The plane z = 0 of a matrix as a 3 by 3, column by column, and back from the picture to the plane. */
export const plane = (m: Mat4): number[] => [m[0]!, m[1]!, m[3]!, m[4]!, m[5]!, m[7]!, m[12]!, m[13]!, m[15]!];
export function invertPlane(m: Mat4): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = plane(m) as [number, number, number, number, number, number, number, number, number];
  const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
  if (Math.abs(det) < 1e-12) return null;
  return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / det);
}

/** How many picture pixels one layer pixel covers around a point, along x and along y. */
export function scaleAt(m: Mat4, x = 0, y = 0): [number, number] {
  const [px, py, w] = project(m, x, y);
  if (w <= 1e-6) return [0, 0];
  return [Math.hypot(m[0]! - px * m[3]!, m[1]! - py * m[3]!) / w, Math.hypot(m[4]! - px * m[7]!, m[5]! - py * m[7]!) / w];
}
