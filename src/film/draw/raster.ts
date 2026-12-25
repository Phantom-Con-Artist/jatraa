import type { Box, Geometry, Props, TextPart } from '../scene.ts';
import type { Path, Stretch } from '../path.ts';
import type { Loaded } from './assets.ts';
import type { Gl } from './gl.ts';

/** Text and outlines drawn once as masks: red is how much of a texel the fill covers, green the line. */
export interface Cell { rect: Box; uv: [ox: number, oy: number, sx: number, sy: number]; /** The type size the rect belongs to. */ size: number }
export interface Mask { texture: WebGLTexture; cells: Cell[] }

const REF = 200;
/** Scripts whose letters change shape next to each other move word by word. */
const JOINED = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Mongolian}\p{Script=Nko}]/u;
const RIGHT_TO_LEFT = /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}]/u;
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const STRETCH: Array<[number, string]> = [[50, 'ultra-condensed'], [62.5, 'extra-condensed'], [75, 'condensed'], [87.5, 'semi-condensed'], [100, 'normal'], [112.5, 'semi-expanded'], [125, 'expanded'], [150, 'extra-expanded'], [200, 'ultra-expanded']];
export const FALLBACK = '"Noto Sans Bengali", "Noto Sans Devanagari", "Noto Sans Arabic", sans-serif';
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

const canvas = new OffscreenCanvas(16, 16);
const pen = canvas.getContext('2d', { willReadFrequently: true })!;

export const fontOf = (props: Props, px: number) => `${props.italic ? 'italic ' : ''}${Math.round(props.weight)} ${px}px "${String(props.font).replace(/"/g, '')}", ${FALLBACK}`;
function dress(ctx: OffscreenCanvasRenderingContext2D, props: Props, px: number) {
  ctx.font = fontOf(props, px);
  ctx.fontStretch = STRETCH.reduce((best, one) => (Math.abs(one[0] - props.stretch) < Math.abs(best[0] - props.stretch) ? one : best))[1] as CanvasFontStretch;
  ctx.fontKerning = 'normal';
  ctx.textRendering = 'geometricPrecision';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}

/** In units of the type size, from the middle of the block. */
interface Layout { box: Box; ink: Box; rows: Array<{ text: string; x: number; y: number; right: boolean }>; glyphs: Array<{ text: string; box: Box; x: number; y: number; word: number; line: number }>; words: Array<{ text: string; box: Box; x: number; y: number; line: number }>; lines: Box[] }
const layouts = new Map<string, Layout>();
/** A font has arrived that some text was measured without. */
export const forgetText = () => layouts.clear();
const layoutKey = (p: Props) => [p.text, p.font, Math.round(p.weight), p.stretch, p.italic, p.tracking.toFixed(4), p.leading.toFixed(3), p.width ? (p.width / p.size).toFixed(3) : 0, p.align].join('\u0001');

function layout(props: Props, key: string, keep: boolean): Layout {
  const known = layouts.get(key);
  if (known) return known;
  dress(pen, props, REF);
  pen.letterSpacing = '0px';
  const widths = new Map<string, number>();
  const measure = (text: string) => { let w = widths.get(text); if (w === undefined) widths.set(text, (w = pen.measureText(text).width / REF)); return w; };
  const units = (text: string) => { const list = [...graphemes.segment(text)].map((s) => s.segment); return JOINED.test(text) ? text.match(/\s+|\S+/g) ?? [] : list; };
  const width = (text: string) => (text ? measure(text) + props.tracking * Math.max(0, units(text).length - 1) : 0);
  const room = props.width > 0 ? props.width / props.size : Infinity;
  const rows: string[] = [];
  for (const paragraph of String(props.text).split('\n')) {
    let row = '';
    for (const word of paragraph.match(NO_SPACES.test(paragraph) ? /\s+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]+/gu : /\s+|\S+/g) ?? []) {
      if (row.trim() && !/^\s/.test(word) && width((row + word).trimEnd()) > room) { rows.push(row.trimEnd()); row = word; } else row += word;
    }
    rows.push(row.trimEnd());
  }
  const face = pen.measureText('Hg');
  const [ascent, descent] = [face.fontBoundingBoxAscent / REF, face.fontBoundingBoxDescent / REF];
  // From the top of the capitals to the last baseline, so that text sits where it looks like it sits.
  const caps = pen.measureText(/[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\d]/u.test(rows[0] ?? '') ? 'H' : rows[0]?.trim() || 'H').actualBoundingBoxAscent / REF;
  const wide = Math.max(0, ...rows.map(width));
  const tall = caps + (rows.length - 1) * props.leading;
  const across = room === Infinity ? wide : room;
  const box: Box = { left: -across / 2, right: across / 2, top: -tall / 2, bottom: tall / 2 };
  const made: Layout = { box, ink: { left: box.left - 0.3, right: box.right + 0.3, top: -tall / 2 + caps - ascent - 0.12, bottom: tall / 2 + descent + 0.12 }, rows: [], glyphs: [], words: [], lines: [] };
  for (const [line, text] of rows.entries()) {
    const w = width(text);
    const y = -tall / 2 + caps + line * props.leading;
    const x = props.align === 'left' ? box.left : props.align === 'right' ? box.right - w : -w / 2;
    const right = RIGHT_TO_LEFT.test(text);
    const [top, bottom] = [y - ascent, y + descent];
    made.rows.push({ text, x, y, right });
    made.lines.push({ left: x, right: x + w, top, bottom });
    let done = '';
    let word = -1;
    let open = false;
    for (const [i, unit] of units(text).entries()) {
      // Kerning belongs to the pair, so a glyph starts where the text up to it ends, less its own width.
      const own = measure(unit);
      const start = measure(done + unit) - own + i * props.tracking;
      done += unit;
      if (/^\s+$/.test(unit)) { open = false; continue; }
      const left = right ? x + w - start - own : x + start;
      const cell: Box = { left, right: left + own, top, bottom };
      if (!open) { made.words.push({ text: '', box: { ...cell }, x: left, y, line }); word = made.words.length - 1; open = true; }
      const whole = made.words[word]!;
      whole.text += unit;
      whole.x = whole.box.left = Math.min(whole.box.left, left);
      whole.box.right = Math.max(whole.box.right, left + own);
      made.glyphs.push({ text: unit, box: cell, x: left, y, word, line });
    }
  }
  if (keep) { if (layouts.size > 400) layouts.clear(); layouts.set(key, made); }
  return made;
}

const grow = (b: Box, by: number): Box => ({ left: b.left * by, top: b.top * by, right: b.right * by, bottom: b.bottom * by });
export interface TextGeometry extends Geometry { text: Layout; ink: Box; ready: boolean }

/** Where every glyph of a text goes. `ready` is false while its font is still loading. */
export function measureText(props: Props, ready: boolean): TextGeometry {
  const text = layout(props, layoutKey(props), ready);
  const { size } = props;
  const part = (p: { box: Box; word?: number; line: number }): TextPart => ({ box: grow(p.box, size), word: p.word ?? 0, line: p.line });
  return { text, ready, box: grow(text.box, size), ink: grow(text.ink, size), glyphs: text.glyphs.map(part), words: text.words.map((w, i) => part({ ...w, word: i })), lines: text.lines.map((box, line) => part({ box, line })) };
}

function sized(width: number, height: number): [OffscreenCanvas, OffscreenCanvasRenderingContext2D] {
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; } else { pen.setTransform(1, 0, 0, 1, 0, 0); pen.globalCompositeOperation = 'source-over'; pen.setLineDash([]); pen.clearRect(0, 0, width, height); }
  return [canvas, pen];
}

export type Parts = 'whole' | 'glyph' | 'word' | 'line';
/** The key of a text mask, so that it is drawn once however often it is shown. */
export const textKey = (props: Props, parts: Parts, px: number, pad: number) => [layoutKey(props), props.strokeWidth ? (props.strokeWidth / props.size).toFixed(4) : 0, parts, px.toFixed(2), pad.toFixed(3)].join('\u0001');

/** Draws text at a pixel size of the type. `pad` in type sizes is room around each part, for blur. */
export function textMask(gl: Gl, geometry: TextGeometry, props: Props, parts: Parts, px: number, pad: number): Mask & Loaded {
  const { text } = geometry;
  const line = props.strokeWidth / props.size;
  const extra = line / 2 + pad;
  const runs = parts === 'whole' ? null : parts === 'line' ? text.rows.map((r, i) => ({ text: r.text, box: text.lines[i]!, x: r.x, y: r.y })) : parts === 'word' ? text.words : text.glyphs;
  const boxes = (runs ?? [null]).map((run) => (run ? { left: run.box.left - 0.28 - extra, right: run.box.right + 0.28 + extra, top: run.box.top - 0.12 - extra, bottom: run.box.bottom + 0.12 + extra } : { left: text.ink.left - extra, right: text.ink.right + extra, top: text.ink.top - extra, bottom: text.ink.bottom + extra }));
  let scale = px;
  let places: Array<[number, number]> = [];
  let [width, height] = [0, 0];
  for (;;) {
    // Shelves: parts side by side until the row is full.
    const area = boxes.reduce((sum, b) => sum + (b.right - b.left) * (b.bottom - b.top), 0) * scale * scale;
    const row = Math.min(gl.maxSize, Math.max(256, Math.ceil(Math.sqrt(area) * 1.3), ...boxes.map((b) => Math.ceil((b.right - b.left) * scale) + 2)));
    let [x, y, tall] = [0, 0, 0];
    places = [];
    width = 0;
    for (const b of boxes) {
      const [w, h] = [Math.ceil((b.right - b.left) * scale) + 2, Math.ceil((b.bottom - b.top) * scale) + 2];
      if (x + w > row && x > 0) { x = 0; y += tall; tall = 0; }
      places.push([x, y]);
      x += w;
      width = Math.max(width, x);
      tall = Math.max(tall, h);
    }
    height = y + tall;
    if ((width <= gl.maxSize && height <= gl.maxSize && width * height <= 24e6) || scale < 4) break;
    scale *= 0.8;
  }
  const [surface, ctx] = sized(Math.max(1, width), Math.max(1, height));
  dress(ctx, props, scale);
  ctx.letterSpacing = `${props.tracking * scale}px`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = line * scale;
  const cells = boxes.map((b, i): Cell => {
    const [ox, oy] = [places[i]![0] + 1 - b.left * scale, places[i]![1] + 1 - b.top * scale];
    const list = runs ? [runs[i]!] : text.rows;
    for (const run of list) {
      const right = !runs && (run as { right?: boolean }).right;
      ctx.direction = right ? 'rtl' : 'ltr';
      const at = [ox + run.x * scale, oy + run.y * scale] as const;
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#f00';
      ctx.fillText(run.text, ...at);
      if (line > 0) { ctx.strokeStyle = '#0f0'; ctx.strokeText(run.text, ...at); }
    }
    const by = scale / props.size;
    return { rect: grow(b, props.size), uv: [ox / width, oy / height, by / width, by / height], size: props.size };
  });
  return { texture: gl.upload(surface, width, height, line > 0 ? 'mask' : 'fill'), depth: line > 0 ? 2 : 1, cells, width, height };
}

export interface Drawing { fill: Path; line: Path; width: number; cap: CanvasLineCap; join: CanvasLineJoin; dash: number[]; dashOffset: number; rule: CanvasFillRule }

function trace(ctx: OffscreenCanvasRenderingContext2D, path: Path) {
  ctx.beginPath();
  for (const { pts, closed } of path) {
    ctx.moveTo(pts[0]!, pts[1]!);
    for (let i = 2; i < pts.length; i += 6) ctx.bezierCurveTo(pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!, pts[i + 4]!, pts[i + 5]!);
    if (closed) ctx.closePath();
  }
}

/** Draws an outline into a mask that covers `rect` of the layer, at `scale` texels for each of its pixels. */
/** The mask of an outline: how many of its pixels go on one of the shape's, where the shape's 0,0 lies, and which stretches of the line are in it. */
export interface PathMask extends Mask, Loaded { by: number; at: [x: number, y: number]; parts?: Stretch[] }

export function pathMask(gl: Gl, drawing: Drawing, rect: Box, scale: number): PathMask {
  const [w, h] = [rect.right - rect.left, rect.bottom - rect.top];
  const by = Math.min(scale, (gl.maxSize - 2) / w, (gl.maxSize - 2) / h, Math.sqrt(24e6 / (w * h)));
  const [width, height] = [Math.max(1, Math.ceil(w * by) + 2), Math.max(1, Math.ceil(h * by) + 2)];
  const [surface, ctx] = sized(width, height);
  const [ox, oy] = [1 - rect.left * by, 1 - rect.top * by];
  ctx.setTransform(by, 0, 0, by, ox, oy);
  ink(ctx, drawing);
  const lined = drawing.width > 0;
  return { texture: gl.upload(surface, width, height, lined ? 'mask' : 'fill'), depth: lined ? 2 : 1, cells: [{ rect, uv: [ox / width, oy / height, by / width, by / height], size: 1 }], width, height, by, at: [ox, oy] };
}

/** Paints a few places of a mask again, after its line has grown a little. */
export function touchUp(gl: Gl, { texture, width, height, by, at: [ox, oy], depth }: PathMask, drawing: Drawing, places: Box[]) {
  gl.patch(texture, (function* () {
    for (const { left, top, right, bottom } of places) {
      const [x, y] = [Math.max(0, Math.floor(left * by + ox) - 1), Math.max(0, Math.floor(top * by + oy) - 1)];
      const [w, h] = [Math.min(width, Math.ceil(right * by + ox) + 1) - x, Math.min(height, Math.ceil(bottom * by + oy) + 1) - y];
      if (w <= 0 || h <= 0) continue;
      const [source, ctx] = sized(w, h);
      ctx.setTransform(by, 0, 0, by, ox - x, oy - y);
      ink(ctx, drawing);
      yield { source, x, y };
    }
  })(), depth === 2 ? 'mask' : 'fill');
}

/** The area in red, the line in green. */
function ink(ctx: OffscreenCanvasRenderingContext2D, drawing: Drawing) {
  ctx.globalCompositeOperation = 'lighter';
  if (drawing.fill.length) { trace(ctx, drawing.fill); ctx.fillStyle = '#f00'; ctx.fill(drawing.rule); }
  if (drawing.width > 0 && drawing.line.length) {
    trace(ctx, drawing.line);
    ctx.strokeStyle = '#0f0';
    ctx.lineWidth = drawing.width;
    ctx.lineCap = drawing.cap;
    ctx.lineJoin = drawing.join;
    ctx.miterLimit = 8;
    ctx.setLineDash(drawing.dash);
    ctx.lineDashOffset = drawing.dashOffset;
    ctx.stroke();
  }
}
