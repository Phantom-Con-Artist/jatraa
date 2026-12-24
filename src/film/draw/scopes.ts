/**
 * Scopes: how much of a picture has which level and colour, whatever the screen and the eye make of
 * it. The window and the pictures for agents are drawn by the same code from the finished frame.
 */
export type ScopeKind = 'waveform' | 'parade' | 'vectors' | 'histogram';
export const SCOPES: Record<ScopeKind, { name: string; about: string }> = {
  waveform: { name: 'Waveform', about: 'brightness from left to right as in the picture: 0 is black, 100 white' },
  parade: { name: 'Parade', about: 'red, green and blue next to each other: greys stand equally high in all three' },
  vectors: { name: 'Vectorscope', about: 'which way colours lean, and how strongly: greys are in the middle, skin lies on the line' },
  histogram: { name: 'Histogram', about: 'how much of the picture has which level' },
};

const COLUMNS = 256;
export interface Scopes {
  /** Counts by channel (brightness, red, green, blue), column and level. */
  waves: Uint32Array;
  /** Counts by level, for the same channels. */
  steps: Uint32Array;
  /** Counts by the two ways a colour can lean, 256 by 256. */
  vectors: Uint32Array;
  /** How many columns are in use: a narrow picture has fewer. */
  columns: number;
  count: number; levels: Levels;
}
/** What the scopes show, in numbers. Levels run from 0 to 100. */
export interface Levels {
  /** Below which level a two-hundredth, a twentieth, half, nineteen twentieths and nearly all of the picture lies, by channel. */
  light: number[]; red: number[]; green: number[]; blue: number[];
  /** The share of the picture that has reached the end of a channel. */
  black: number; white: number;
  /** How the dark and the bright parts lean, as red, green and blue against their mean. */
  shadows: Rgb; lights: Rgb;
  /** Strength of the colours, on average and of the strongest. */
  strength: number; strongest: number;
  /** The share that has the colour of skin, and by how many degrees it lies off the line, towards red below 0. */
  skin: number; off: number;
}
type Rgb = [number, number, number];
const SHARES = [0.005, 0.05, 0.5, 0.95, 0.995];
/** The line on which skin lies, whoever it belongs to: only its strength and light differ. */
const SKIN = 123;
const lightOf = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Counts a finished picture, four bytes to a pixel. */
export function scopesOf(data: ArrayLike<number>, width: number, height: number): Scopes {
  const [waves, steps, vectors] = [new Uint32Array(4 * COLUMNS * 256), new Uint32Array(4 * 256), new Uint32Array(256 * 256)];
  /** By level: the sum of red, green and blue, and how many there are. */
  const sums = new Float64Array(4 * 256);
  let [black, white, strong, skin, off] = [0, 0, 0, 0, 0];
  const strengths = new Uint32Array(101);
  const columns = Math.min(COLUMNS, width);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const [l, column] = [Math.round(light), ((x * columns) / width) | 0];
    waves[column * 256 + l]!++; waves[(COLUMNS + column) * 256 + r]!++; waves[(2 * COLUMNS + column) * 256 + g]!++; waves[(3 * COLUMNS + column) * 256 + b]!++;
    steps[l]!++; steps[256 + r]!++; steps[512 + g]!++; steps[768 + b]!++;
    const u = (b - light) / 1.8556;
    const v = (r - light) / 1.5748;
    vectors[Math.round(127.5 - v) * 256 + Math.round(127.5 + u)]!++;
    sums[l * 4]! += r; sums[l * 4 + 1]! += g; sums[l * 4 + 2]! += b; sums[l * 4 + 3]!++;
    if (!r && !g && !b) black++;
    if (r === 255 || g === 255 || b === 255) white++;
    const strength = Math.sqrt(u * u + v * v) / 127.5;
    strong += strength;
    strengths[Math.min(100, Math.round(strength * 100))]!++;
    if (v > 0 && strength > 0.06 && strength < 0.55 && l > 40 && l < 235) { const angle = (Math.atan2(v, u) * 180) / Math.PI; if (Math.abs(angle - SKIN) < 22) { skin++; off += angle - SKIN; } }
  }
  const count = width * height;
  const level = (c: number) => SHARES.map((share) => { let sum = 0; for (let v = 0; v < 256; v++) { sum += steps[c * 256 + v]!; if (sum >= count * share) return round((v / 255) * 100); } return 100; });
  /** How the darkest or brightest sixth leans. */
  const side = (order: Iterable<number>): Rgb => {
    const all = [0, 0, 0, 0];
    for (const v of order) { for (let c = 0; c < 4; c++) all[c]! += sums[v * 4 + c]!; if (all[3]! > count / 6) break; }
    const mean = (all[0]! + all[1]! + all[2]!) / 3;
    return [0, 1, 2].map((c) => round(((all[c]! - mean) / Math.max(1, all[3]!) / 255) * 100)) as Rgb;
  };
  let [far, strongest] = [0, 100];
  for (let v = 0; v <= 100; v++) { far += strengths[v]!; if (far >= count * 0.99) { strongest = v; break; } }
  const up = Array.from({ length: 256 }, (_, i) => i);
  return { waves, steps, vectors, columns, count, levels: { light: level(0), red: level(1), green: level(2), blue: level(3), black: black / count, white: white / count, shadows: side(up), lights: side([...up].reverse()), strength: round((strong / count) * 100), strongest, skin: skin / count, off: skin ? round(off / skin) : 0 } };
}
const round = (n: number) => Number(n.toFixed(1));

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Area = [x: number, y: number, width: number, height: number];
const TRACE: Rgb[] = [[222, 226, 230], [255, 88, 78], [84, 224, 112], [92, 148, 255]];
const LINE = '#ffffff20';
const WORDS = '#a9a6a2';

/** Points that many pixels share are brighter, and a single one can still be seen. */
function cloud(width: number, height: number, at: (x: number, y: number) => number, color: (x: number, y: number) => Rgb, usual: number): OffscreenCanvas {
  const picture = new ImageData(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const n = at(x, y);
    if (!n) continue;
    const i = (y * width + x) * 4;
    const [r, g, b] = color(x, y);
    picture.data[i] = r; picture.data[i + 1] = g; picture.data[i + 2] = b;
    picture.data[i + 3] = 255 * Math.min(1, 0.16 + 0.84 * (1 - Math.exp(-n / usual)));
  }
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.putImageData(picture, 0, 0);
  return canvas;
}

/** Draws one scope into an area. `px` is how many pixels of the canvas make one of the screen. */
export function paintScope(ctx: Ctx, kind: ScopeKind, { waves, steps, vectors, columns, count }: Scopes, [x, y, w, h]: Area, px = 1, font = '10px sans-serif'): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.lineWidth = px;
  ctx.font = font;
  ctx.textBaseline = 'middle';
  const edge = 6 * px;
  if (kind === 'waveform' || kind === 'parade') {
    const [left, top, wide, high] = [x + 24 * px, y + edge, w - 24 * px - edge, h - 2 * edge];
    for (const level of [0, 25, 50, 75, 100]) {
      const at = Math.round(top + high * (1 - level / 100)) + 0.5;
      ctx.strokeStyle = level % 100 ? LINE : '#ffffff40';
      ctx.beginPath(); ctx.moveTo(left, at); ctx.lineTo(left + wide, at); ctx.stroke();
      ctx.fillStyle = WORDS; ctx.textAlign = 'right'; ctx.fillText(String(level), left - 4 * px, at);
    }
    const list = kind === 'waveform' ? [0] : [1, 2, 3];
    const gap = list.length > 1 ? 4 * px : 0;
    const each = (wide - gap * (list.length - 1)) / list.length;
    ctx.globalCompositeOperation = 'lighter';
    for (const [i, c] of list.entries()) ctx.drawImage(cloud(columns, 256, (u, v) => waves[(c * COLUMNS + u) * 256 + 255 - v]!, () => TRACE[c]!, Math.max(0.6, (count / columns / 256) * 5)), left + i * (each + gap), top - high / 510, each, high + high / 255);
  } else if (kind === 'vectors') {
    const [cx, cy, r] = [x + w / 2, y + h / 2, Math.min(w, h) / 2 - edge];
    ctx.strokeStyle = LINE;
    for (const share of [0.25, 0.5, 0.75, 1]) { ctx.beginPath(); ctx.arc(cx, cy, r * share, 0, 7); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r); ctx.stroke();
    ctx.strokeStyle = '#ffb68a90';
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos((SKIN * Math.PI) / 180) * r, cy - Math.sin((SKIN * Math.PI) / 180) * r); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    // A flat colour is a single point, so points are a little larger than one step.
    const near = (u: number, v: number) => { const i = v * 256 + u; return Math.max(vectors[i]!, 0.4 * Math.max(vectors[i - 1] ?? 0, vectors[i + 1] ?? 0, vectors[i - 256] ?? 0, vectors[i + 256] ?? 0)); };
    ctx.drawImage(cloud(256, 256, near, (u, v) => { const [b, d] = [(u - 127.5) * 1.8556, (127.5 - v) * 1.5748]; const l = 150; return [l + d, l - 0.1873 * (u - 127.5) - 0.4681 * (127.5 - v), l + b].map((n) => Math.max(40, Math.min(255, n))) as Rgb; }, Math.max(0.6, count / 6000)), cx - r, cy - r, 2 * r, 2 * r);
    ctx.globalCompositeOperation = 'source-over';
    ctx.textAlign = 'center';
    // The boxes are where the colours of a test card lie at three quarters of their strength.
    for (const [name, red, green, blue] of [['R', 1, 0, 0], ['Y', 1, 1, 0], ['G', 0, 1, 0], ['C', 0, 1, 1], ['B', 0, 0, 1], ['M', 1, 0, 1]] as const) {
      const l = lightOf(red, green, blue);
      const [u, v] = [((blue - l) / 1.8556) * 2, ((red - l) / 1.5748) * 2];
      ctx.strokeStyle = '#ffffff70';
      ctx.strokeRect(Math.round(cx + u * 0.75 * r - 3 * px) + 0.5, Math.round(cy - v * 0.75 * r - 3 * px) + 0.5, 6 * px, 6 * px);
      ctx.fillStyle = WORDS;
      ctx.fillText(name, cx + u * 0.9 * r, cy - v * 0.9 * r);
    }
  } else {
    const [left, top, wide, high] = [x + edge, y + edge, w - 2 * edge, h - 2 * edge];
    ctx.strokeStyle = LINE;
    for (const share of [0, 0.25, 0.5, 0.75, 1]) { const at = Math.round(left + wide * share) + 0.5; ctx.beginPath(); ctx.moveTo(at, top); ctx.lineTo(at, top + high); ctx.stroke(); }
    // Bars at the ends, where much of a graphic often lies, must not press down all the others.
    const inner = Array.from({ length: 4 * 256 }, (_, i) => (i % 256 > 1 && i % 256 < 254 ? steps[i]! : 0)).sort((a, b) => b - a);
    const most = Math.max(1, inner[8]!);
    ctx.globalCompositeOperation = 'lighter';
    for (const c of [1, 2, 3, 0]) {
      ctx.beginPath();
      ctx.moveTo(left, top + high);
      for (let v = 0; v < 256; v++) ctx.lineTo(left + (wide * v) / 255, top + high * (1 - Math.min(1, Math.sqrt(steps[c * 256 + v]! / most))));
      ctx.lineTo(left + wide, top + high);
      const color = TRACE[c]!.join(', ');
      if (c) { ctx.fillStyle = `rgba(${color}, 0.4)`; ctx.fill(); } else { ctx.strokeStyle = `rgba(${color}, 0.8)`; ctx.stroke(); }
    }
  }
  ctx.restore();
}

const WAYS: Array<[string, Rgb]> = [['red', [1, 0, 0]], ['orange', [1, 0.5, 0]], ['yellow', [1, 1, 0]], ['green', [0, 1, 0]], ['blue-green', [0, 1, 1]], ['blue', [0, 0.35, 1]], ['purple', [0.6, 0, 1]], ['magenta', [1, 0, 1]]];
const lean = (own: Rgb): string => {
  const size = Math.hypot(...own);
  if (size < 1.2) return 'neutral';
  const along = ([, way]: [string, Rgb]) => { const mean = (way[0] + way[1] + way[2]) / 3; const d = way.map((v) => v - mean); return own.reduce((sum, v, i) => sum + v * d[i]!, 0) / Math.hypot(...d); };
  return `leaning to ${WAYS.reduce((a, b) => (along(b) > along(a) ? b : a))[0]} (red ${signed(own[0])}, green ${signed(own[1])}, blue ${signed(own[2])})`;
};
const signed = (n: number) => `${n > 0 ? '+' : ''}${n}`;
const share = (n: number) => (n > 0 && n < 0.001 ? 'less than 0.1%' : `${Number((n * 100).toFixed(1))}%`);

/** The scopes in words. */
export function tellLevels(l: Levels): string[] {
  const row = ([low, dark, middle, bright, high]: number[]) => `${low} to ${high}, its middle at ${middle}, most of it from ${dark} to ${bright}`;
  return [
    `  brightness ${row(l.light)}   (0 black, 100 white, as on a waveform)`,
    `  red ${l.red[0]} to ${l.red[4]}, green ${l.green[0]} to ${l.green[4]}, blue ${l.blue[0]} to ${l.blue[4]}`,
    `  dark parts ${lean(l.shadows)}; bright parts ${lean(l.lights)}`,
    `  ${l.white ? `${share(l.white)} of the picture has a channel at its end, so nothing brighter shows there` : 'nothing is clipped at the top'}${l.black > 0.001 ? `; ${share(l.black)} is fully black` : ''}`,
    `  strength of the colours ${l.strength} of 100 on average, ${l.strongest} for the strongest`,
    ...(l.skin > 0.01 ? [`  ${share(l.skin)} has the colour of skin, ${Math.abs(l.off) < 3 ? 'on the line where skin belongs' : `${Math.abs(l.off)}° off its line, towards ${l.off < 0 ? 'red and pink' : 'yellow and green'}`}`] : []),
  ];
}
