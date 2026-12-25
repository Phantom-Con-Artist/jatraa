import { seenAt, trackOf, type Seen } from './measure.ts';
import type { Projector, RenderOptions } from './projector.ts';
import type { Box } from '../scene.ts';
import { paintScope, SCOPES, scopesOf, type ScopeKind } from './scopes.ts';

type Ctx = OffscreenCanvasRenderingContext2D;
export type Region = [x: number, y: number, width: number, height: number];
export interface LookParams {
  mode: 'frames' | 'onion' | 'trail' | 'slice' | 'scopes';
  times: number[];
  /** The width of the whole picture. */
  width?: number;
  columns?: number;
  only?: string[];
  layers?: string[];
  /** Part of the frame, in film pixels from the centre. */
  region?: Region;
  /** Follow a layer: the region is around it at each moment. */
  around?: string;
  boxes?: boolean; safe?: boolean; grid?: boolean; bare?: boolean;
  /** Numbers for what is in the pages at that moment. */
  tags?: Array<{ n: number; box: Box }>;
  /** Something a person pointed at: an area, or a line they drew. */
  mark?: { region?: Region; path?: string };
  /** For slice: a line in film pixels. */
  line?: [x1: number, y1: number, x2: number, y2: number];
  /** Not worked out: motion blur makes stills harder to judge. */
  blur?: boolean;
  type?: string;
  /** Shows on which part of the picture an effect works, such as "sky.grade". */
  reveal?: string;
}

const INK = '#e8e6e3';
const PAPER = '#161618';
const FONT = '"IBM Plex Mono", ui-monospace, monospace';
const COLORS = ['#ff5d5d', '#4fc3ff', '#ffd24f', '#7dff8a', '#d59bff', '#ff9d4f', '#4fffe0', '#ff7ad1'];

export async function drawn(projector: Projector, T: number, width: number, options: Partial<RenderOptions> = {}, alpha = !!options.bare): Promise<OffscreenCanvas> {
  const { film } = projector.scene!;
  const picture = await projector.exact({ T, scale: width / film.width, ...options });
  const bytes = projector.read(picture, { alpha });
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer as ArrayBuffer), picture.width, picture.height), 0, 0);
  projector.gl.release(picture);
  return canvas;
}

/** The same for looking at: squares show where nothing covers what will lie behind the film. */
export async function shown(projector: Projector, T: number, width: number, options: Partial<RenderOptions> = {}): Promise<OffscreenCanvas> {
  if (!options.bare && projector.scene!.background(T)[3] > 0.99) return drawn(projector, T, width, options);
  const picture = await drawn(projector, T, width, options, true);
  const board = new OffscreenCanvas(picture.width, picture.height);
  const ctx = board.getContext('2d')!;
  for (let y = 0; y < board.height; y += 12) for (let x = 0; x < board.width; x += 12) { ctx.fillStyle = ((x + y) / 12) % 2 ? '#75757b' : '#66666c'; ctx.fillRect(x, y, 12, 12); }
  ctx.drawImage(picture, 0, 0);
  return board;
}

const clock = (T: number, fps: number) => `${(T / 1000).toFixed(3)} s  f${Math.round((T * fps) / 1000)}`;

/** Draws on a frame in film pixels from the centre. */
function overFilm(ctx: Ctx, projector: Projector, scale: number, draw: (px: number) => void) {
  const { film } = projector.scene!;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(film.width / 2, film.height / 2);
  draw(1 / scale);
  ctx.restore();
}

/** The frame around a layer. A group has its name below, where it does not cover that of its first layer. */
function outline(ctx: Ctx, seen: Seen, color: string, px: number, label = true) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5 * px;
  ctx.beginPath();
  for (const [i, [x, y]] of seen.corners.entries()) if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  ctx.closePath();
  ctx.stroke();
  if (!label) return;
  const text = seen.copy ? `${seen.id} #${seen.copy}` : seen.id;
  ctx.font = `${12 * px}px ${FONT}`;
  const [x, y] = [Math.min(...seen.corners.map((c) => c[0])), seen.type === 'group' ? Math.max(...seen.corners.map((c) => c[1])) + 15 * px : Math.min(...seen.corners.map((c) => c[1]))];
  const w = ctx.measureText(text).width + 6 * px;
  ctx.fillStyle = color;
  ctx.fillRect(x, y - 15 * px, w, 15 * px);
  ctx.fillStyle = '#000';
  ctx.fillText(text, x + 3 * px, y - 4 * px);
}

function marks(ctx: Ctx, projector: Projector, T: number, scale: number, { boxes, safe, grid, mark, tags }: LookParams) {
  const { film } = projector.scene!;
  overFilm(ctx, projector, scale, (px) => {
    const [w, h] = [film.width, film.height];
    if (grid) {
      ctx.strokeStyle = '#ffffff50'; ctx.fillStyle = '#ffffffb0'; ctx.lineWidth = px; ctx.font = `${11 * px}px ${FONT}`;
      const step = film.width > 2500 ? 500 : 200;
      for (let x = -Math.floor(w / 2 / step) * step; x <= w / 2; x += step) { ctx.beginPath(); ctx.moveTo(x, -h / 2); ctx.lineTo(x, h / 2); ctx.stroke(); ctx.fillText(String(x), x + 3 * px, -h / 2 + 12 * px); }
      for (let y = -Math.floor(h / 2 / step) * step; y <= h / 2; y += step) { ctx.beginPath(); ctx.moveTo(-w / 2, y); ctx.lineTo(w / 2, y); ctx.stroke(); ctx.fillText(String(y), -w / 2 + 3 * px, y - 3 * px); }
    }
    if (safe) {
      ctx.lineWidth = px;
      for (const [edge, color] of [[0.035, '#ffd24f'], [0.05, '#4fc3ff']] as const) { ctx.strokeStyle = color; ctx.strokeRect(-w / 2 + w * edge, -h / 2 + h * edge, w * (1 - 2 * edge), h * (1 - 2 * edge)); }
    }
    if (mark) {
      for (const [color, width] of [['#000000a0', 7], ['#ff3d8b', 3.5]] as const) {
        ctx.strokeStyle = color; ctx.lineWidth = width * px; ctx.lineJoin = ctx.lineCap = 'round';
        if (mark.region) ctx.strokeRect(...mark.region);
        if (mark.path) ctx.stroke(new Path2D(mark.path));
      }
    }
    if (boxes) for (const [i, seen] of seenAt(projector, T).entries()) if (seen.opacity > 0.01 && seen.box.right - seen.box.left < w * 1.5 && seen.type !== 'adjust' && seen.box.right > seen.box.left) outline(ctx, seen, COLORS[i % COLORS.length]!, px, seen.copy === 0);
    if (tags) {
      ctx.font = `bold ${12 * px}px ${FONT}`;
      for (const [i, { n, box: { left, top, right, bottom } }] of tags.entries()) {
        const color = COLORS[i % COLORS.length]!;
        ctx.strokeStyle = color; ctx.lineWidth = 1.25 * px;
        ctx.strokeRect(left, top, right - left, bottom - top);
        const w = ctx.measureText(String(n)).width + 6 * px;
        // Small things keep their number beside them, where it hides nothing.
        const small = bottom - top < 30 * px || right - left < w * 2;
        const x = small ? Math.max(-film.width / 2, left - w) : left;
        ctx.fillStyle = color; ctx.fillRect(x, top, w, 15 * px);
        ctx.fillStyle = '#000'; ctx.fillText(String(n), x + 3 * px, top + 11.5 * px);
      }
    }
  });
}

/** The part of the frame to show, in film pixels from the centre. */
function windowAt(projector: Projector, T: number, { region, around }: LookParams): Region {
  const { film } = projector.scene!;
  if (around) {
    const seen = seenAt(projector, T).filter((s) => s.id === around);
    if (seen.length) {
      const b = { left: Math.min(...seen.map((s) => s.ink.left)), top: Math.min(...seen.map((s) => s.ink.top)), right: Math.max(...seen.map((s) => s.ink.right)), bottom: Math.max(...seen.map((s) => s.ink.bottom)) };
      const more = Math.max(40, (b.right - b.left) * 0.12, (b.bottom - b.top) * 0.12);
      return [b.left - more, b.top - more, b.right - b.left + 2 * more, b.bottom - b.top + 2 * more];
    }
  }
  return region ?? [-film.width / 2, -film.height / 2, film.width, film.height];
}

/** Moments side by side, each with its time. */
async function frames(projector: Projector, params: LookParams): Promise<OffscreenCanvas> {
  const { film } = projector.scene!;
  const { times } = params;
  await projector.scout(times);
  const windows = times.map((T) => windowAt(projector, T, params));
  // Every cell shows the same amount of film, so that sizes can be compared.
  const [w, h] = [Math.max(...windows.map((r) => r[2])), Math.max(...windows.map((r) => r[3]))];
  const columns = Math.min(times.length, params.columns ?? (times.length <= 1 ? 1 : times.length <= 4 ? 2 : w > h * 1.2 ? (times.length <= 9 ? 3 : 4) : Math.min(6, times.length)));
  const rows = Math.ceil(times.length / columns);
  const gap = times.length === 1 ? 0 : 8;
  const asked = params.width ?? (times.length === 1 ? 1280 : 1560);
  // So narrow that nothing could be made out: then each of them was meant.
  const width = times.length > 1 && asked / columns < 200 ? Math.min(2400, asked * columns + gap * (columns - 1)) : asked;
  const cell = Math.floor((width - gap * (columns - 1)) / columns);
  const tall = Math.round((cell * h) / w);
  const label = 20;
  const sheet = new OffscreenCanvas(width, rows * (tall + label) + gap * (rows - 1));
  const ctx = sheet.getContext('2d')!;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  const scale = Math.min(cell / w, projector.gl.maxSize / film.width);
  for (const [i, T] of times.entries()) {
    const picture = await shown(projector, T, film.width * scale, { samples: params.blur ? undefined : 1, most: 12, only: params.only ? new Set(params.only) : null, bare: params.bare, reveal: params.reveal });
    const inner = picture.getContext('2d')!;
    marks(inner, projector, T, scale, params);
    const [x, y] = [(i % columns) * (cell + gap), Math.floor(i / columns) * (tall + label + gap)];
    const [rx, ry] = windows[i]!;
    const [cx, cy] = [rx + windows[i]![2] / 2, ry + windows[i]![3] / 2];
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y + label, cell, tall);
    ctx.clip();
    ctx.drawImage(picture, x + cell / 2 - (cx + film.width / 2) * scale, y + label + tall / 2 - (cy + film.height / 2) * scale);
    ctx.restore();
    ctx.fillStyle = INK;
    ctx.font = `13px ${FONT}`;
    ctx.fillText(clock(T, film.fps), x + 4, y + 14);
  }
  return sheet;
}

/** Several moments in one frame: what is gone in blue, what is still to come in red. */
async function onion(projector: Projector, params: LookParams): Promise<OffscreenCanvas> {
  const width = params.width ?? 1280;
  const { times } = params;
  const middle = Math.floor(times.length / 2);
  const sheet = await shown(projector, times[middle]!, width, { samples: 1 });
  const ctx = sheet.getContext('2d')!;
  const only = params.only ?? params.layers;
  for (const [i, T] of times.entries()) {
    if (i === middle) continue;
    const ghost = await drawn(projector, T, width, { samples: 1, bare: true, only: only ? new Set(only) : null });
    const g = ghost.getContext('2d')!;
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = i < middle ? '#20a8ffb8' : '#ff3d8bb8';
    g.fillRect(0, 0, ghost.width, ghost.height);
    ctx.globalAlpha = 0.5 / (1 + Math.abs(i - middle) * 0.45);
    ctx.drawImage(ghost, 0, 0);
    ctx.globalAlpha = 1;
  }
  const line = times.map((T, i) => (i === middle ? `[${Math.round(T)}]` : Math.round(T))).join('  ');
  ctx.font = `13px ${FONT}`;
  ctx.fillStyle = '#000000b0';
  ctx.fillRect(0, 0, ctx.measureText(`${line} ms   blue before, red after`).width + 12, 21);
  ctx.fillStyle = INK;
  ctx.fillText(`${line} ms   blue before, red after`, 6, 15);
  return sheet;
}

/** The way layers travel, with a dot for each frame: close dots are slow, wide gaps are fast. */
async function trail(projector: Projector, params: LookParams): Promise<OffscreenCanvas> {
  const { film } = projector.scene!;
  const { times } = params;
  const width = params.width ?? 1280;
  const sheet = await shown(projector, times[Math.floor(times.length / 2)]!, width, { samples: 1 });
  const ctx = sheet.getContext('2d')!;
  ctx.fillStyle = '#00000060';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  await projector.scout(times);
  const tracks = trackOf(projector, params.layers ?? [], times);
  overFilm(ctx, projector, width / film.width, (px) => {
    for (const [k, track] of tracks.entries()) {
      const color = COLORS[k % COLORS.length]!;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5 * px;
      ctx.beginPath();
      for (let i = 0; i < track.at.length; i++) if (i) ctx.lineTo(track.x[i]!, track.y[i]!); else ctx.moveTo(track.x[i]!, track.y[i]!);
      ctx.stroke();
      ctx.font = `${11 * px}px ${FONT}`;
      let [lx, ly] = [Infinity, Infinity];
      for (let i = 0; i < track.at.length; i++) {
        const frame = Math.round((track.at[i]! * film.fps) / 1000);
        const big = frame % 5 === 0;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(track.x[i]!, track.y[i]!, (big ? 4.5 : 2.5) * px, 0, 7);
        ctx.fill();
        if ((big || i === 0 || i === track.at.length - 1) && Math.hypot(track.x[i]! - lx, track.y[i]! - ly) > 34 * px) { ctx.fillText(`f${frame}`, track.x[i]! + 6 * px, track.y[i]! - 6 * px); [lx, ly] = [track.x[i]!, track.y[i]!]; }
      }
      ctx.fillText(track.copy ? `${track.id} #${track.copy}` : track.id, track.x.at(-1)! + 8 * px, track.y.at(-1)! + 14 * px);
    }
  });
  ctx.font = `13px ${FONT}`;
  ctx.fillStyle = INK;
  ctx.fillText(`${clock(times[0]!, film.fps)}  to  ${clock(times.at(-1)!, film.fps)}   one dot per frame, a larger one every fifth`, 6, 15);
  return sheet;
}

/** One line of the picture, frame below frame: a moving edge draws its own easing curve. */
async function slice(projector: Projector, params: LookParams): Promise<OffscreenCanvas> {
  const { film } = projector.scene!;
  const [x1, y1, x2, y2] = params.line ?? [-film.width / 2, 0, film.width / 2, 0];
  const { times } = params;
  const width = Math.min(params.width ?? 1280, 1600);
  const row = Math.max(2, Math.min(10, Math.floor(900 / times.length)));
  const left = 64;
  const sheet = new OffscreenCanvas(width, times.length * row + 24);
  const ctx = sheet.getContext('2d')!;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  const scale = Math.min(1, 1280 / film.width);
  const length = Math.hypot(x2 - x1, y2 - y1) * scale;
  const angle = Math.atan2(y2 - y1, x2 - x1);
  for (const [i, T] of times.entries()) {
    const picture = await shown(projector, T, film.width * scale, { samples: 1, only: params.only ? new Set(params.only) : null });
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, 24 + i * row, width - left, row);
    ctx.clip();
    ctx.translate(left, 24 + i * row + row / 2);
    ctx.scale((width - left) / length, 1);
    ctx.rotate(-angle);
    ctx.drawImage(picture, -(x1 + film.width / 2) * scale, -(y1 + film.height / 2) * scale);
    ctx.restore();
    if (i % Math.ceil(24 / row) === 0) { ctx.fillStyle = INK; ctx.font = `11px ${FONT}`; ctx.fillText(`${Math.round(T)} ms`, 4, 24 + i * row + 10); }
  }
  ctx.fillStyle = INK;
  ctx.font = `13px ${FONT}`;
  ctx.fillText(`the line from ${x1}, ${y1} to ${x2}, ${y2}; time runs down`, left, 15);
  return sheet;
}

/** The picture with its scopes. Several moments stand next to each other, so that shots can be matched. */
async function scopes(projector: Projector, params: LookParams): Promise<OffscreenCanvas> {
  const { film } = projector.scene!;
  const { times } = params;
  const [gap, label, one] = [8, 20, times.length === 1];
  const width = params.width ?? (one ? 1280 : Math.min(1800, times.length * 560));
  const cell = Math.floor((width - gap * (one ? 1 : times.length - 1)) / (one ? 2 : times.length));
  const tall = Math.round(Math.min(cell, (cell * film.height) / film.width));
  const wave = Math.round(cell * 0.5);
  const sheet = new OffscreenCanvas(width, one ? label * 2 + tall + wave + gap : label * 3 + tall + 2 * wave + 2 * gap);
  const ctx = sheet.getContext('2d')!;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  const title = (text: string, x: number, y: number) => { ctx.fillStyle = INK; ctx.font = `13px ${FONT}`; ctx.fillText(text, x + 4, y + 14); };
  for (const [i, T] of times.entries()) {
    const picture = await drawn(projector, T, Math.min(film.width, 960), { samples: 1, only: params.only ? new Set(params.only) : null, reveal: params.reveal });
    const [rx, ry, rw, rh] = windowAt(projector, T, params);
    const k = picture.width / film.width;
    const cut = [(rx + film.width / 2) * k, (ry + film.height / 2) * k, rw * k, rh * k].map(Math.round) as Region;
    const [px, py] = [Math.max(0, cut[0]), Math.max(0, cut[1])];
    const [pw, ph] = [Math.max(1, Math.min(picture.width - px, cut[2])), Math.max(1, Math.min(picture.height - py, cut[3]))];
    const seen = scopesOf(picture.getContext('2d')!.getImageData(px, py, pw, ph).data, pw, ph);
    const show = (kind: ScopeKind, x: number, y: number, w: number, h: number) => { title(SCOPES[kind].name.toLowerCase(), x, y); ctx.fillStyle = '#0c0c0e'; ctx.fillRect(x, y + label, w, h); paintScope(ctx, kind, seen, [x, y + label, w, h], 1.3, `12px ${FONT}`); };
    const x = i * (cell + gap);
    title(`${clock(T, film.fps)}${params.around ? `  around ${params.around}` : params.region ? '  the part asked for' : ''}`, x, 0);
    const fit = Math.min(cell / pw, tall / ph);
    ctx.drawImage(picture, px, py, pw, ph, x + (cell - pw * fit) / 2, label + (tall - ph * fit) / 2, pw * fit, ph * fit);
    if (one) {
      const [right, half] = [cell + gap, Math.floor((cell - gap) * 0.52)];
      show('vectors', right, 0, half, tall);
      show('histogram', right + half + gap, 0, cell - half - gap, tall);
      show('waveform', 0, label + tall + gap, cell, wave);
      show('parade', right, label + tall + gap, cell, wave);
    } else {
      show('parade', x, label + tall + gap, cell, wave);
      show('vectors', x, 2 * (label + gap) + tall + wave, cell, wave);
    }
  }
  return sheet;
}

export async function look(projector: Projector, params: LookParams): Promise<OffscreenCanvas> {
  await document.fonts.load(`13px "IBM Plex Mono"`).catch(() => {});
  return { frames, onion, trail, slice, scopes }[params.mode](projector, params);
}

/** Two pictures of the same moment, and where they differ. */
export function compared(before: OffscreenCanvas, after: OffscreenCanvas, titles: [string, string]): { canvas: OffscreenCanvas; share: number } {
  const [w, h] = [after.width, after.height];
  const [a, b] = [before, after].map((c) => c.getContext('2d')!.getImageData(0, 0, w, h)) as [ImageData, ImageData];
  const difference = new ImageData(w, h);
  let changed = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let most = 0;
    for (let c = 0; c < 3; c++) { const d = Math.abs(a.data[i + c]! - b.data[i + c]!); most = Math.max(most, d); difference.data[i + c] = Math.min(255, d * 8); }
    difference.data[i + 3] = 255;
    if (most > 3) changed++;
  }
  const canvas = new OffscreenCanvas(w * 3 + 16, h + 20);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const own = new OffscreenCanvas(w, h);
  own.getContext('2d')!.putImageData(difference, 0, 0);
  ctx.font = `13px ${FONT}`;
  for (const [i, [picture, title]] of ([[before, titles[0]], [after, titles[1]], [own, 'difference, eight times as strong']] as const).entries()) {
    ctx.drawImage(picture, i * (w + 8), 20);
    ctx.fillStyle = INK;
    ctx.fillText(title, i * (w + 8) + 4, 14);
  }
  return { canvas, share: changed / (w * h) };
}
