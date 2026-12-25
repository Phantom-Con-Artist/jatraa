import { formatColor, mixColors, toOklab, type Rgba } from '../color.ts';
import { CYCLES, EFFECTS, HAIR, MARKS, type Film, type Layer, type Media } from '../format.ts';
import { STEPS, type Curves } from '../curve.ts';
import { readGrade, MAX_CURVE } from '../grade.ts';
import { IDENTITY, invertPlane, multiply, place as placed, plane, project, scaleAt, type Mat4 } from '../matrix.ts';
import { changeBetween, ellipsePath, isWhole, pathBounds, pathName, polygonPath, rectPath, rulerOf, stretchesOf, trimPath, wobblePath, type Path } from '../path.ts';
import { boxOf, cover, join, Scene, shapeGeometry, type Box, type Drawn, type DrawnEffect, type Geometry, type Measure, type Moment, type Props, type Sounds, type TextPart } from '../scene.ts';
import { standsStill, type Gradient, type Paint } from '../track.ts';
import { Assets, svgSize, type Loaded } from './assets.ts';
import { Gl, type Surface, type Uniform } from './gl.ts';
import { HeardSounds } from './heard.ts';
import type { Cell, Item, Outline } from '../web/talk.ts';
import { Live, type Shot, type Sight } from './live.ts';
import { fontOf, forgetText, measureText, pathMask, textKey, textMask, touchUp, type Drawing, type Mask, type PathMask, type Parts, type TextGeometry } from './raster.ts';
import { ADD, BELL, BOX, COMPOSITE, EFFECT_CODE, GROW, HALF, INSTANCE, LAYOUT, LEAF, LEAF_VERTEX, MASKS, MAX_STOPS, MOST_COLORS, OUTPUT, PARTLY, PASSAGE_CODE, PICK, RECODE, shaderLayer, TRANSITION, VIDEO } from './shaders.ts';

/** A picture being drawn, and where its corner lies in the frame. `coded` is a page: on it colours are mixed as a browser does it, and not as light. */
interface Target { surface: Surface; x: number; y: number; coded?: boolean }
type Area = [x: number, y: number, width: number, height: number];
/** The pictures of a file that a clip shows now and next. `how` tells the host in which way they are read. */
interface Footage { media: Media; n: number; part: number; later: number[]; how: string; path(n: number): string }
/** What is in a page at a moment, with places in the frame. */
export interface PageThen extends Omit<Outline, 'items'> { id: string; t: number; width: number; height: number; items: Array<Item & { box: Box }> }

export interface RenderOptions {
  /** The moment in milliseconds. */
  T: number;
  /** Picture pixels for each film pixel. */
  scale: number;
  /** Moments looked at while the shutter is open. Left out, it depends on how fast things move. */
  samples?: number;
  /** The most moments when it depends on speed. */
  most?: number;
  /** Only these layers, with everything inside them. */
  only?: ReadonlySet<string> | null;
  /** Leaves the film's background out. */
  bare?: boolean;
  /** Shows on which part of the picture an effect works, such as "sky.grade": the rest is grey. */
  reveal?: string;
  /** Which frames after this one are drawn next, so that pages can get ready for them meanwhile. */
  next?: number[];
}
/** How something of a page lies in the picture. */
interface Use { matrix: Mat4; still: boolean; more: number; target: Target }
/** A page in the picture, and those of its elements that are drawn apart from it. */
interface View { node: Drawn; uses: Use[]; elements: Array<Use & { node: Drawn; apart: boolean; seen: boolean }> }

const MODES = ['normal', 'add', 'screen', 'multiply', 'overlay', 'soft-light', 'hard-light', 'lighten', 'darken', 'difference', 'color', 'luminosity'];
const MATTES = ['', 'alpha', 'luma', 'alpha-inverted', 'luma-inverted'];
const REDRAWS = new Set(['text', 'weight', 'stretch', 'tracking', 'leading', 'width', 'height', 'radius', 'points', 'inner', 'path', 'strokeWidth', 'dash', 'gap', 'dashOffset', 'trimStart', 'trimEnd', 'trimOffset', 'wobble', 'value']);
const step = (x: number) => 2 ** (Math.ceil(Math.log2(Math.max(1e-3, x)) * 2 - 1e-6) / 2);

/** Text needs its fonts, so sizes come from here rather than from the scene. */
export class Projector {
  readonly gl: Gl;
  readonly assets: Assets;
  readonly live: Live;
  readonly sounds = new HeardSounds();
  /** What went wrong while drawing, by layer. */
  readonly problems = new Map<string, string>();
  scene: Scene | null = null;
  #vertices: WebGLVertexArrayObject;
  #buffer: WebGLBuffer;
  #fonts = new Map<string, Promise<unknown> | true>();
  #waitingFonts = new Set<Promise<unknown>>();
  /** Fonts that came with the film, by file. */
  #faces = new Map<string, FontFace>();
  #out: Surface | null = null;
  #moment: Moment = { T: 0, F: 0 };
  /** For how many ms it had to wait for the graphics card. */
  waited = 0;
  /** From how many moments the latest frame was put together. */
  moments = 1;
  get #blurred(): boolean { return this.moments > 1; }
  /** How many bytes it holds on the graphics card between two drawings. */
  get held(): number { return this.gl.spare + this.assets.bytes + this.live.bytes; }
  #reveal: string | undefined;
  /** Which earlier frame of a clip to show while the right one is on its way. */
  #lastFrame = new Map<string, string>();
  /** What the present drawing needs of each page. */
  #sights = new Map<string, Sight>();
  /** The pictures of the pages in the present drawing. */
  #shots = new WeakMap<Drawn, Shot | null>();
  #hasPages = false;
  #hasElements = false;
  #scale = 1;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.gl = new Gl(canvas);
    this.assets = new Assets(this.gl);
    this.live = new Live(this.gl);
    this.live.onArrive = () => this.assets.onArrive();
    const { gl } = this.gl;
    this.#vertices = gl.createVertexArray()!;
    this.#buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.#vertices);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    let offset = 0;
    for (const [location, size] of LAYOUT) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, INSTANCE * 4, offset * 4);
      gl.vertexAttribDivisor(location, 1);
      offset += size;
    }
    gl.bindVertexArray(null);
  }

  load(film: Film, sounds?: Sounds): Scene {
    this.assets.forgive();
    this.problems.clear();
    this.#loadFonts(film);
    this.scene = new Scene(film, this.measure, sounds ?? this.sounds, this.live.spots);
    this.#hasPages = [...this.scene.places.values()].some((p) => p.layer.type === 'web');
    this.#hasElements = [...this.scene.places.values()].some((p) => p.layer.type === 'element' || p.layer.type === 'pointer');
    this.live.load(this.scene, this.assets.base);
    this.sounds.base = this.assets.base;
    this.sounds.onArrive = () => this.assets.onArrive();
    this.sounds.listenTo(this.scene);
    return this.scene;
  }

  #loadFonts(film: Film) {
    let fresh = false;
    for (const m of film.media ?? []) {
      if (m.kind !== 'font' || !m.family || this.#faces.has(m.file)) continue;
      const face = new FontFace(m.family, `url("${this.assets.base}media/${encodeURIComponent(m.id)}")`, { weight: m.weight ?? '400', style: m.style ?? 'normal', display: 'block' });
      document.fonts.add(face);
      this.#faces.set(m.file, face);
      fresh = true;
    }
    if (fresh) { this.#fonts.clear(); forgetText(); this.assets.drop('text'); }
  }

  /** Gives back what it holds on the graphics card, when there will be nothing to draw for a while. What is needed again is made again. */
  rest() {
    this.assets.rest();
    this.live.rest();
    this.gl.rest();
    if (this.#out) { this.gl.gl.deleteTexture(this.#out.texture); this.gl.gl.deleteFramebuffer(this.#out.frame); this.#out = null; }
  }

  /** Waits until everything the last drawing was missing has arrived. */
  async settle() { while (this.pending) { await Promise.all(this.#waitingFonts); await this.assets.settle(); await this.live.settle(); await this.sounds.settle(); } }
  /** Whether anything at all is still on its way, needed or not. */
  get pending(): boolean { return this.assets.pending || this.live.pending || this.#waitingFonts.size > 0 || this.sounds.pending; }
  /** Whether the latest drawing lacked something that is still on its way. */
  get lacks(): boolean { return this.assets.missed || this.live.missed || this.sounds.pending; }
  /** Whether it has a hole for that reason: a picture of which nothing is there yet. */
  hole = false;
  /** How pictures of clips are fetched: along with those that follow, each by itself, or by itself and no larger than needed. */
  clips: 'ahead' | 'single' | 'small' = 'ahead';
  /** Footage with more steps than a screen comes with all of them. That takes longer, so it is for what is kept. */
  deep = false;
  /** While a clip that plays fast is watched, a picture next to the right one will do. */
  hurry = false;
  /** Asks for one picture of a layer at a time. While someone drags the playhead, most of them would be out of date before they arrive. */
  patient = false;
  #asked = new Map<string, string>();
  /** Where a small picture of a clip can be had at once, for while the right one is on its way. `t` says of which moment of the file it is. */
  rough: ((media: Media, t: number) => { key: string; t: number; width: number; height: number; draw(): TexImageSource } | null) | null = null;
  /** Of which moment of its file the last picture of a clip was. */
  #lastAt = new Map<string, number>();

  #fontReady(props: Props): boolean {
    const text = String(props.text);
    const key = `${props.italic ? 'i' : ''}${Math.round(props.weight / 100)}|${props.font}|${[...new Set(text)].sort().join('')}`;
    const known = this.#fonts.get(key);
    if (known === true) return true;
    // A clock that runs has other letters in every frame. Most of the time their font has been here for long.
    if (!known && document.fonts.check(fontOf(props, 100), text || 'H')) { this.#fonts.set(key, true); return true; }
    if (!known) {
      const loading = document.fonts.load(fontOf(props, 100), text || 'H').catch(() => {}).then(() => { this.#fonts.set(key, true); this.#waitingFonts.delete(loading); this.assets.onArrive(); });
      this.#fonts.set(key, loading);
      this.#waitingFonts.add(loading);
    }
    this.assets.missed = true;
    return false;
  }

  readonly measure: Measure = (layer: Layer, props: Props, film: Film): Geometry => {
    switch (layer.type) {
      case 'text': return measureText(props, this.#fontReady(props));
      case 'shape': return shapeGeometry(layer, props);
      case 'image': case 'video': {
        const media = film.media?.find((m) => m.id === props.src);
        const [w, h] = props.svg ? svgSize(props.svg) : [media?.width ?? 0, media?.height ?? 0];
        const [width, height] = [props.width || (props.height && h ? (props.height * w) / h : w) || 400, props.height || (props.width && w ? (props.width * h) / w : h) || 400];
        return { box: boxOf(width, height) };
      }
      case 'shader': case 'web': return { box: boxOf(props.width || film.width, props.height || film.height) };
      case 'adjust': return { box: boxOf(film.width, film.height) };
      default: return { box: boxOf(props.width || 0, props.height || 0) };
    }
  };

  /** The length of a frame, and when its shutter opens and closes, in milliseconds. */
  #shutter(F: number): [number, number] {
    const { fps, shutter } = this.scene!.film;
    const frame = 1000 / fps;
    const angle = shutter?.angle ?? 180;
    const open = F + (frame * (shutter?.phase ?? -angle / 2)) / 360;
    return [open, open + (frame * angle) / 360];
  }

  /**
   * How much happens while the shutter is open: the farthest that anything one sees travels, in film pixels,
   * and how many layers at the back do not change at all.
   */
  motion(F: number): { travel: number; still: number } {
    const [open, close] = this.#shutter(F);
    if (close - open < 1e-6) return { travel: 0, still: 0 };
    const [a, b] = [this.scene!.frame({ T: open, F }), this.scene!.frame({ T: close, F })];
    let still = 0;
    while (still < a.length && b[still] && same(a[still]!, b[still]!)) still++;
    const { width, height } = this.scene!.film;
    const frame = boxOf(width, height);
    const travel = (x: Drawn[], y: Drawn[]): number => {
      let most = 0;
      for (const [i, m] of x.entries()) {
        const n = y[i];
        if (!n || n.id !== m.id || (m.opacity <= 1e-4 && n.opacity <= 1e-4)) continue;
        if (m.children) most = Math.max(most, travel(m.children, n.children!));
        // A picture that is pushed out moves although its layer does not. Others smear by themselves.
        if (m.passing && n.passing && ['push', 'slide', 'reveal'].includes(m.passing.how.type as string)) { const turn = (Number(m.passing.how.angle) * Math.PI) / 180; most = Math.max(most, Math.abs(n.passing.share - m.passing.share) * Math.max(Math.abs(Math.cos(turn)) * m.passing.frame[0], Math.abs(Math.sin(turn)) * m.passing.frame[1])); }
        const [p, q] = [m.geometry.box, n.geometry.box];
        if (m.layer.type === 'group' && !m.picture && !m.props.width) continue;
        most = Math.max(most, travelSeen(m.matrix, p, n.matrix, q, frame));
        for (const [k, part] of (m.parts ?? []).entries()) {
          const other = n.parts?.[k];
          if (!other?.matrix || !part.matrix) continue;
          if (part.opacity <= 1e-4 && other.opacity <= 1e-4) continue;
          const { box } = m.geometry[`${part.kind}s`]![part.index]!;
          most = Math.max(most, travelSeen(multiply(m.matrix, part.matrix), box, multiply(n.matrix, other.matrix), box, frame));
        }
        if (m.layer.type === 'shape' && m.props.path !== n.props.path && m.props.path?.length === n.props.path?.length) {
          const [u, v] = [m.props.path as Path, n.props.path as Path];
          for (const [k, sub] of u.entries()) for (let j = 0; j < sub.pts.length; j += 2) most = Math.max(most, Math.hypot(sub.pts[j]! - (v[k]!.pts[j] ?? 0), sub.pts[j + 1]! - (v[k]!.pts[j + 1] ?? 0)));
        }
      }
      return most;
    };
    return { travel: travel(a, b), still };
  }

  /** Draws a moment in linear light. Give the picture back with gl.release. */
  render(options: RenderOptions): Surface {
    const scene = this.scene!;
    const { film } = scene;
    const { T: F, scale } = options;
    this.assets.begin();
    this.hole = false;
    this.#reveal = options.reveal;
    const [width, height] = [Math.round(film.width * scale), Math.round(film.height * scale)];
    this.gl.expect(width, height);
    if (this.#hasPages) this.#lookAtPages(options, width, height);
    const { travel, still } = options.samples === undefined || options.samples > 1 ? this.motion(F) : { travel: 0, still: 0 };
    const samples = options.samples ?? (travel * scale < 0.4 ? 1 : Math.min(options.most ?? 32, Math.max(2, Math.ceil((travel * scale) / 1.25))));
    this.moments = samples;
    if (samples <= 1) return this.#still({ T: F, F }, options, this.#blank(F, options, width, height));
    const [open, close] = this.#shutter(F);
    const sum = this.gl.surface(width, height, true, true);
    // What stands still behind the first moving layer is drawn once and copied.
    const base = this.#blank(F, options, width, height);
    if (still) this.#still({ T: F, F }, options, base, 0, still);
    for (let i = 0; i < samples; i++) {
      if (i) this.assets.next();
      const one = this.gl.surface(width, height, false);
      this.gl.copy(base, 0, 0, one, 0, 0, width, height);
      this.#still({ T: open + ((close - open) * (i + 0.5)) / samples, F }, options, one, still);
      this.gl.blend('add');
      this.gl.pass(ADD, { uSrc: one, uWeight: 1 / samples }, sum);
      this.gl.release(one);
    }
    this.gl.release(base);
    return sum;
  }

  #blank(F: number, options: RenderOptions, width: number, height: number): Surface {
    const surface = this.gl.surface(width, height, false);
    const c = options.bare ? [0, 0, 0, 0] : this.scene!.background(F);
    this.gl.clear(surface, [c[0]! * c[3]!, c[1]! * c[3]!, c[2]! * c[3]!, c[3]!]);
    return surface;
  }

  #still(moment: Moment, options: RenderOptions, surface: Surface, from = 0, to?: number): Surface {
    const { film } = this.scene!;
    this.#moment = moment;
    const { scale } = options;
    const toFrame: Mat4 = [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, 1, 0, (film.width * scale) / 2, (film.height * scale) / 2, 0, 1];
    this.#nodes(this.scene!.frame(moment).slice(from, to), { surface, x: 0, y: 0 }, toFrame, options.only ?? null);
    return surface;
  }

  #nodes(nodes: Drawn[], target: Target, toFrame: Mat4, only: ReadonlySet<string> | null) {
    for (const node of nodes) {
      if (only && !only.has(node.id)) { if (node.children && holds(node, only)) this.#node(node, target, toFrame, only); continue; }
      this.#node(node, target, toFrame, null);
    }
  }

  #node(node: Drawn, target: Target, toFrame: Mat4, only: ReadonlySet<string> | null) {
    if (node.opacity <= 1e-4) return;
    const { props, layer } = node;
    const matrix = multiply(toFrame, node.matrix);
    const mode = Math.max(0, MODES.indexOf(props.blend ?? 'normal'));
    const matte = this.scene!.matteOf(node, this.#moment);
    if (layer.type === 'adjust') { this.#adjust(node, target, toFrame, matte); return; }
    const group = !!node.children && !node.picture;
    if (layer.type === 'element' && !group && !this.#shotOf(node.page!)?.cells.some((c) => c.id === node.id)) return; // it is seen in the page
    const alone = node.effects.length > 0 || !!matte || mode > 1 || node.blur > 0.02 || (group && (node.opacity < 0.9999 || mode > 0 || props.clip || node.tint > 0));
    if (!alone) {
      this.gl.blend(mode === 1 ? 'add' : 'over');
      if (group) this.#inside(node, target, toFrame, only); else this.#leaf(node, target, matrix, node.opacity, only);
      return;
    }
    const size = Math.max(...scaleAt(matrix, 0, 0)) || toFrame[0]!;
    const pad = this.#room(node, size);
    const room: Box = { left: target.x - pad, top: target.y - pad, right: target.x + target.surface.width + pad, bottom: target.y + target.surface.height + pad };
    const area = areaOf(this.#bounds(node, toFrame, room), pad, room);
    if (!area) return;
    let own = this.gl.surface(area[2], area[3]);
    const inner: Target = { surface: own, x: area[0], y: area[1] };
    this.gl.blend('over');
    if (group) this.#inside(node, inner, toFrame, only); else this.#leaf(node, inner, matrix, 1, only);
    const box = group ? this.#groupBox(node) : node.geometry.box;
    if (group && props.clip && props.width && props.height) own = this.#replace(own, BOX, { uArea: area, uBox: list(node.geometry.box), uInv: invertPlane(matrix) ?? undefined, uRadius: props.radius } as Record<string, Uniform>);
    if (node.blur > 0.02) { const soft = this.#soft(own, (node.blur * size) / 2); this.gl.release(own); own = soft; }
    own = this.#effects(own, area, node.effects, { matrix, box, size, seconds: node.t / 1000, now: node.now / 1000, full: fillsBox(node), id: node.id });
    this.#onto(own, area, target, node.opacity, mode, { tint: group && node.tint > 0 ? [node.color![0], node.color![1], node.color![2], node.tint] : null, matte: matte ? { nodes: matte, by: MATTES.indexOf(props.matteBy), toFrame } : null });
    this.gl.release(own);
  }

  /** What is in a group. On a track where one clip becomes the next, each is drawn by itself, and then the two are put together. */
  #inside(node: Drawn, target: Target, toFrame: Mat4, only: ReadonlySet<string> | null) {
    const { passing, children = [] } = node;
    if (node.layer.type === 'web') { this.#sheet(node, target, toFrame, only); return; }
    if (node.layer.type === 'element' && !only) this.#self(node, target, toFrame);
    if (!passing) { this.#nodes(children, target, toFrame, only); return; }
    if (target.coded) {
      const own = this.gl.surface(target.surface.width, target.surface.height);
      this.#inside(node, { ...target, surface: own, coded: false }, toFrame, only);
      this.#onto(own, [target.x, target.y, own.width, own.height], target, 1, 0, {});
      this.gl.release(own);
      return;
    }
    const { how, share, rush, sides, frame } = passing;
    const { surface, x, y } = target;
    const { width, height } = surface;
    const parts = [children.filter((c) => c.side === 0), children.filter((c) => c.side === 1)] as const;
    const mode = Math.max(...parts.flat().map((c) => MODES.indexOf(c.props.blend ?? 'normal')), 0);
    // A layer that changes what is behind it cannot be drawn by itself. Then the whole picture passes from one to the other.
    const whole = parts.flat().some((c) => c.layer.type === 'adjust');
    const type = !whole || ['wipe', 'iris', 'clock', 'ink'].includes(how.type as string) ? how.type as string : ['push', 'slide', 'reveal'].includes(how.type as string) ? 'wipe' : 'dissolve';
    const [a, b] = parts.map((nodes) => {
      let own = this.gl.surface(width, height, !whole);
      if (whole) this.gl.copy(surface, 0, 0, own, 0, 0, width, height);
      this.#nodes(nodes, { surface: own, x, y }, toFrame, only);
      if (type === 'blur') { const soft = this.#soft(own, Math.max(0.05, ((how.size as number) / 3) * (sides === 'both' ? Math.sin(Math.PI * Math.min(1, share)) : sides === 'goes' ? share : 1 - share) * toFrame[0]!)); this.gl.release(own); own = soft; }
      return own;
    }) as [Surface, Surface];
    const matrix = multiply(toFrame, node.matrix);
    const all = boxOf(...frame);
    const seen = whole ? null : this.#boxIn(node, IDENTITY);
    const box = seen ? { left: Math.max(all.left, seen.left), top: Math.max(all.top, seen.top), right: Math.min(all.right, seen.right), bottom: Math.min(all.bottom, seen.bottom) } : all;
    const inverse = invertPlane(matrix);
    if (inverse && box.right > box.left && box.bottom > box.top) {
      const uniforms: Record<string, Uniform> = { ...how, uSrc: a, uNext: b, uType: PASSAGE_CODE.indexOf(type), uSides: ['both', 'goes', 'comes'].indexOf(sides), uShare: share, uRush: rush, uArea: [x, y, width, height], uFwd: plane(matrix), uInv: inverse, uBox: list(box), uScale: Math.max(...scaleAt(matrix, 0, 0)) || toFrame[0]!, uFrame: Math.round((this.#moment.F * this.scene!.film.fps) / 1000) };
      if (whole || mode === 0) { this.gl.blend(whole ? 'none' : 'over'); this.gl.pass(TRANSITION, uniforms, surface); } else for (const [i, nodes] of parts.entries()) {
        // Each of them mixes with what is behind in its own way.
        const own = this.gl.surface(width, height);
        this.gl.blend('none');
        this.gl.pass(TRANSITION, { ...uniforms, uOnly: i + 1 }, own);
        this.#onto(own, [x, y, width, height], target, 1, Math.max(0, MODES.indexOf(nodes[0]?.props.blend ?? 'normal')), {});
        this.gl.release(own);
      }
    }
    this.gl.release(a, b);
  }

  /** What a layer that others lie in shows itself. */
  #self(node: Drawn, target: Target, toFrame: Mat4) {
    const matrix = multiply(toFrame, node.matrix);
    const alone = { ...node, tint: 0, color: null };
    this.gl.blend('over');
    if (!node.unsharp) { this.#leaf(alone, target, matrix, 1, null); return; }
    const size = Math.max(...scaleAt(matrix, 0, 0)) || toFrame[0]!;
    const pad = Math.ceil(node.unsharp * size * 1.6) + 2;
    const room: Box = { left: target.x - pad, top: target.y - pad, right: target.x + target.surface.width + pad, bottom: target.y + target.surface.height + pad };
    const area = areaOf(cover(matrix, this.inkOf(node), room), pad, room);
    if (!area) return;
    const own = this.gl.surface(area[2], area[3]);
    this.#leaf(alone, { surface: own, x: area[0], y: area[1] }, matrix, 1, null);
    const soft = this.#soft(own, (node.unsharp * size) / 2);
    this.#onto(soft, area, target, 1, 0, {});
    this.gl.release(own, soft);
  }

  /** A page and what was lifted out of it or laid on it. They are put together as a browser would, so that nothing jumps when an element comes back to its place. */
  #sheet(node: Drawn, target: Target, toFrame: Mat4, only: ReadonlySet<string> | null) {
    const shot = this.#shotOf(node);
    const lies = (nodes: Drawn[]): boolean => nodes.some((n) => n.opacity > 1e-4 && (n.layer.type !== 'element' || !!shot?.cells.some((c) => c.id === n.id) || (!!n.children && lies(n.children))));
    const alone = !lies(node.children!);
    if (alone || target.coded) {
      if (!only) this.#self(node, target, toFrame);
      if (!alone) this.#nodes(node.children!, target, toFrame, only);
      return;
    }
    const room: Box = { left: target.x, top: target.y, right: target.x + target.surface.width, bottom: target.y + target.surface.height };
    const area = areaOf(this.#bounds(node, toFrame, room), 2, room);
    if (!area) return;
    const paper = this.gl.surface(area[2], area[3]);
    const inner: Target = { surface: paper, x: area[0], y: area[1], coded: true };
    if (!only) this.#self(node, inner, toFrame);
    this.#nodes(node.children!, inner, toFrame, only);
    this.gl.blend('over');
    this.gl.pass(RECODE, { uSrc: paper }, target.surface, [area[0] - target.x, area[1] - target.y, area[2], area[3]]);
    this.gl.release(paper);
  }

  #onto(own: Surface, area: Area, target: Target, opacity: number, mode: number, { tint, matte, replace }: { tint?: number[] | null; matte?: { nodes: Drawn[]; by: number; toFrame: Mat4 } | null; replace?: Surface }) {
    let back: Surface | null = replace ?? null;
    let cover: Surface | null = null;
    if (matte) { cover = this.gl.surface(area[2], area[3]); const moment = this.#moment; this.#nodes(matte.nodes, { surface: cover, x: area[0], y: area[1] }, matte.toFrame, null); this.#moment = moment; }
    if (mode > 1 && !replace) { back = this.gl.surface(area[2], area[3]); this.gl.copy(target.surface, area[0] - target.x, area[1] - target.y, back, 0, 0, area[2], area[3]); }
    this.gl.blend(replace || mode > 1 ? 'none' : mode === 1 ? 'add' : 'over');
    this.gl.pass(COMPOSITE, { uSrc: own, uBack: back, uMatte: cover, uOpacity: opacity, uMode: mode, uMatteBy: matte ? Math.max(1, matte.by) : 0, uTint: tint ?? [0, 0, 0, 0], uReplace: !!replace, uCoded: !!target.coded }, target.surface, [area[0] - target.x, area[1] - target.y, area[2], area[3]]);
    this.gl.release(cover, replace ? null : back);
  }

  /** Changes everything drawn so far. */
  #adjust(node: Drawn, target: Target, toFrame: Mat4, matte: Drawn[] | null) {
    const { surface } = target;
    const before = this.gl.surface(surface.width, surface.height, false);
    this.gl.copy(surface, 0, 0, before, 0, 0, surface.width, surface.height);
    const work = this.gl.surface(surface.width, surface.height, false);
    this.gl.blend('none');
    if (target.coded) this.gl.pass(RECODE, { uSrc: surface }, work); else this.gl.copy(surface, 0, 0, work, 0, 0, surface.width, surface.height);
    const { film } = this.scene!;
    const area: Area = [target.x, target.y, surface.width, surface.height];
    const after = this.#effects(work, area, node.effects, { matrix: toFrame, box: boxOf(film.width, film.height), size: toFrame[0]!, seconds: node.t / 1000, now: node.now / 1000, full: true, id: node.id });
    this.#onto(after, area, target, node.opacity, 0, { replace: before, matte: matte ? { nodes: matte, by: MATTES.indexOf(node.props.matteBy ?? 'alpha'), toFrame } : null });
    this.gl.release(before, after);
  }

  /** How far effects reach beyond what is drawn, in frame pixels. */
  #room(node: Drawn, size: number): number {
    let room = node.blur * 1.6;
    for (const { type, params: p } of node.effects) {
      switch (type) {
        case 'blur': room += p.radius * 1.6; break;
        case 'glow': room += p.radius * 3; break;
        case 'shadow': room += Math.max(Math.abs(p.x), Math.abs(p.y)) + p.blur * 1.6; break;
        case 'outline': room += p.width; break;
        case 'streak': room += p.length / 2; break;
        case 'warp': case 'wave': case 'split': room += Math.abs(p.amount); break;
        case 'rush': room += p.amount * 1200; break;
        case 'pixels': case 'dots': case 'cycle': room += p.size; break;
        case 'lens': room += Math.abs(p.amount) * 600;
      }
    }
    return Math.min(1400, Math.ceil(room * size) + 2);
  }

  /** What a layer covers in the frame, without its effects. */
  #bounds(node: Drawn, toFrame: Mat4, all: Box): Box | null {
    const matrix = multiply(toFrame, node.matrix);
    if (node.children && !node.picture) {
      let sum: Box | null = node.layer.type === 'group' ? null : this.#bounds({ ...node, children: undefined }, toFrame, all);
      if (sum && node.unsharp) { const more = node.unsharp * 1.6 * Math.max(...scaleAt(matrix, 0, 0)); sum = { left: sum.left - more, top: sum.top - more, right: sum.right + more, bottom: sum.bottom + more }; }
      for (const child of node.children) {
        if (child.layer.type === 'adjust') continue;
        const box = this.#bounds(child, toFrame, all);
        if (!box) continue;
        const more = child.effects.length || child.blur ? this.#room(child, Math.max(...scaleAt(multiply(toFrame, child.matrix)))) : 0;
        sum = join(sum, { left: box.left - more, top: box.top - more, right: box.right + more, bottom: box.bottom + more });
      }
      return sum;
    }
    const drawn = this.inkOf(node);
    if (!node.parts) return cover(matrix, drawn, all);
    let sum: Box | null = node.spot?.boxed ? cover(matrix, drawn, all) : null;
    for (const part of node.parts) {
      if (part.opacity <= 1e-4) continue;
      const { box } = node.geometry[`${part.kind}s`]![part.index]!;
      const more = (node.spot ? 0.4 * (box.bottom - box.top) : 0.3 * (node.props.size ?? 0) + (node.props.strokeWidth ?? 0)) + part.blur * 1.6;
      sum = join(sum, cover(part.matrix ? multiply(matrix, part.matrix) : matrix, { left: box.left - more, top: box.top - more, right: box.right + more, bottom: box.bottom + more }, all));
    }
    return sum;
  }

  /** The area a layer can put colour on, in its own pixels. */
  inkOf(node: Drawn): Box {
    const { layer, props, geometry } = node;
    let { box } = geometry;
    let more = 0;
    if (layer.type === 'element') for (const { rect } of this.#pieces(node)) box = join(box, rect)!;
    if (layer.type === 'text') { box = (geometry as TextGeometry).ink ?? box; more = props.strokeWidth / 2; }
    if (layer.type === 'shape') more = (props.strokeWidth * (props.join === 'miter' ? 2 : 1)) / 2 + (props.wobble ?? 0) + (props.cap === 'square' ? props.strokeWidth : 0);
    return more ? { left: box.left - more, top: box.top - more, right: box.right + more, bottom: box.bottom + more } : box;
  }

  #groupBox(node: Drawn): Box {
    if (node.layer.type !== 'group' || (node.props.width && node.props.height)) return node.geometry.box;
    const back = this.#boxIn(node, IDENTITY);
    return back ?? boxOf(1, 1);
  }
  /** The extent of a group in its own pixels, from its children's. */
  #boxIn(group: Drawn, _: Mat4): Box | null {
    const inverse = invertPlane(group.matrix);
    if (!inverse) return null;
    const all: Box = { left: -1e5, top: -1e5, right: 1e5, bottom: 1e5 };
    const box = this.#bounds(group, IDENTITY, all);
    if (!box) return null;
    let sum: Box | null = null;
    for (const [x, y] of [[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]] as const) {
      const w = inverse[2]! * x + inverse[5]! * y + inverse[8]!;
      const [px, py] = [(inverse[0]! * x + inverse[3]! * y + inverse[6]!) / w, (inverse[1]! * x + inverse[4]! * y + inverse[7]!) / w];
      sum = join(sum, { left: px, top: py, right: px, bottom: py });
    }
    return sum;
  }

  #replace(own: Surface, code: string, uniforms: Record<string, Uniform>): Surface {
    const next = this.gl.surface(own.width, own.height, false);
    this.gl.blend('none');
    this.gl.pass(code, { ...uniforms, uSrc: own }, next);
    this.gl.release(own);
    return next;
  }

  /** A blurred copy. */
  #soft(source: Surface, sigma: number): Surface {
    const { gl } = this;
    gl.blend('none');
    let [small, factor] = [source, 1];
    while (sigma > 3.4 && Math.min(small.width, small.height) > 2) {
      const next = gl.surface(small.width / 2, small.height / 2, false);
      gl.pass(HALF, { uSrc: small }, next);
      if (small !== source) gl.release(small);
      [small, factor, sigma] = [next, factor * 2, Math.sqrt(Math.max(0.25, sigma * sigma - 0.25)) / 2];
    }
    const [a, b] = [gl.surface(small.width, small.height, false), gl.surface(small.width, small.height, false)];
    gl.pass(BELL, { uSrc: small, uStep: [1, 0], uSigma: Math.max(0.05, sigma) }, a);
    gl.pass(BELL, { uSrc: a, uStep: [0, 1], uSigma: Math.max(0.05, sigma) }, b);
    gl.release(a, small !== source ? small : null);
    if (factor === 1) return b;
    const full = gl.surface(source.width, source.height, false);
    gl.pass(GROW, { uSrc: b, uFactor: factor }, full);
    gl.release(b);
    return full;
  }

  #effects(own: Surface, area: Area, effects: DrawnEffect[], at: { matrix: Mat4; box: Box; size: number; seconds: number; /** The same at the frame itself, wherever in it the shutter is. */ now: number; full: boolean; id: string }): Surface {
    if (!effects.length) return own;
    const inverse = invertPlane(at.matrix);
    if (!inverse) return own;
    const frame = Math.round((this.#moment.F * this.scene!.film.fps) / 1000);
    const common: Record<string, Uniform> = { uArea: area, uFwd: plane(at.matrix), uInv: inverse, uBox: list(at.box), uScale: at.size, uTime: at.seconds, uFrame: frame };
    for (const { type, id, params } of effects) {
      const uniforms: Record<string, Uniform> = { ...common, ...params, length_: params.length };
      const shown = this.#reveal === `${at.id}.${id}`;
      const partly = shown || params.mask !== 'none' || params.pick[3] > 0 || params.mix < 1;
      if (params.mix <= 0 && !shown) continue;
      const before = partly ? this.gl.surface(own.width, own.height, false) : null;
      if (before) this.gl.copy(own, 0, 0, before, 0, 0, own.width, own.height);
      switch (type) {
        case 'blur': { if (params.radius > 0.05) { const soft = this.#soft(own, (params.radius * at.size) / 2); this.gl.release(own); own = soft; } break; }
        case 'streak': case 'rush': { const amount = type === 'streak' ? params.length : params.amount; if (Math.abs(amount) > 1e-4) for (const pass of [0, 1]) own = this.#replace(own, EFFECT_CODE[type]!, { ...uniforms, uPass: pass }); break; }
        case 'glow': {
          if (params.strength <= 0) break;
          const bright = this.gl.surface(own.width, own.height, false);
          this.gl.blend('none');
          this.gl.pass(EFFECT_CODE.bright!, { ...uniforms, uSrc: own }, bright);
          const [soft, wide] = [this.#soft(bright, (params.radius * at.size) / 3), this.#soft(bright, params.radius * at.size)];
          own = this.#replace(own, EFFECT_CODE.glow!, { ...uniforms, uSoft: soft, uWide: wide });
          this.gl.release(bright, soft, wide);
          break;
        }
        case 'shadow': { const soft = this.#soft(own, Math.max(0.3, (params.blur * at.size) / 2)); own = this.#replace(own, EFFECT_CODE.shadow!, { ...uniforms, uSoft: soft }); this.gl.release(soft); break; }
        case 'grade': {
          const g = readGrade(params);
          const curve = new Float32Array(MAX_CURVE * 2);
          for (const [i, [x, y]] of g.curve.entries()) curve.set([x, y], i * 2);
          own = this.#replace(own, EFFECT_CODE.grade!, { ...common, uGains: g.gains, uBlack: g.black, uWhite: g.white, uContrast: g.contrast, uCurve: curve, uCurveCount: g.curve.length, uShadows: g.shadows, uMidtones: g.midtones, uHighlights: g.highlights, uOverall: g.overall, uBalance: g.balance, uBlend: g.blend, uBands: new Float32Array(g.bands.flat()), uUseBands: g.bands.some(([a, b, c]) => a || b !== 1 || c), uSaturation: g.saturation, uLevels: !!g.curves?.levels, uColours: !!g.curves?.colours, uCurves: g.curves && this.#curves(g.curves) });
          break;
        }
        case 'cycle': {
          const count = colorsIn(params.colors, params.steps);
          const ramp = rampOf(params.colors, params.steps, count);
          const from = new Float32Array(MOST_COLORS * 3);
          if (params.by === 'color') for (let i = 0; i < count; i++) from.set(toOklab(ramp.subarray(i * 4, i * 4 + 3)), i * 3);
          own = this.#replace(own, EFFECT_CODE.cycle!, { ...common, uFrom: from, uInto: visible(params.into) ? rampOf(params.into, params.steps, count) : ramp, uCount: count, uBy: CYCLES.indexOf(params.by), uMark: MARKS.indexOf(params.mark), uBack: params.back, uInk: params.ink, uFull: at.full, uPhase: params.shift + params.speed * at.now, uFade: params.blend, uRepeat: params.repeat, uAngle: params.angle, uLength: params.length, uRough: params.rough, uNear: params.near, uSize: params.size, uOwn: params.own, uScreen: params.screen, uSwell: params.swell, uDither: params.dither, uPaper: params.paper });
          break;
        }
        case 'lut': {
          const cube = params.src ? this.assets.cube(params.src) : null;
          if (cube?.cube) own = this.#replace(own, EFFECT_CODE.lut!, { ...common, uCube: cube.texture, uSize: cube.cube.size, uLow: cube.cube.low, uHigh: cube.cube.high, uLog: params.takes === 'ACEScct', amount: params.amount });
          break;
        }
        default: if (EFFECT_CODE[type] && EFFECTS[type]) own = this.#replace(own, EFFECT_CODE[type], uniforms);
      }
      if (!before) continue;
      own = this.#partly(before, own, area, params, common, at, shown);
      if (shown) break;
    }
    return own;
  }

  /** Leaves what an effect made only where it is to work, and puts the picture before it back everywhere else. */
  #partly(before: Surface, after: Surface, area: Area, params: Props, common: Record<string, Uniform>, { matrix, size }: { matrix: Mat4; size: number }, shown: boolean): Surface {
    let [picked, shape]: [Surface | null, Surface | null] = [null, null];
    this.gl.blend('none');
    if (params.pick[3] > 0) {
      picked = this.gl.surface(before.width, before.height, false);
      this.gl.pass(PICK, { ...common, ...params, uSrc: before }, picked);
      if (params.pickBlur > 0.05) { const soft = this.#soft(picked, (params.pickBlur * size) / 2); this.gl.release(picked); picked = soft; }
    }
    if (params.mask === 'path') {
      shape = this.gl.surface(area[2], area[3]);
      const path = params.maskPath as Path;
      if (path?.length) {
        const own = multiply(matrix, placed(params.maskX, params.maskY, 0, { rotation: params.maskRotation, rotationX: 0, rotationY: 0, skew: 0, scaleX: Math.max(1e-4, params.maskScale), scaleY: Math.max(1e-4, params.maskScale) }, 0, 0));
        const [l, t, r, b] = pathBounds(path);
        const rect: Box = { left: l - 1, top: t - 1, right: r + 1, bottom: b + 1 };
        const scale = Math.min(step(Math.max(...scaleAt(own))) * 1.4, 4000 / Math.max(1, rect.right - rect.left, rect.bottom - rect.top));
        const mask = this.#mask(`path\u0001${scale}\u0001mask${pathName(path)}`, () => pathMask(this.gl, { fill: path, line: [], width: 0, cap: 'round', join: 'round', dash: [], dashOffset: 0, rule: 'nonzero' }, rect, scale));
        this.gl.blend('over');
        this.#draw({ surface: shape, x: area[0], y: area[1] }, mask.cells.map((cell) => instance(cell.rect, cell.uv, plane(own), [1, 0, 0, 0], null)), { uKind: 0, uTex: mask.texture, uBox: list(rect), uFillOnTop: false, uLine: 0, ...paint('uFill', [1, 1, 1, 1]), ...paint('uLine', [0, 0, 0, 0]) });
        if (params.maskSoftness * params.maskScale * size > 1) { const soft = this.#soft(shape, (params.maskSoftness * params.maskScale * size) / 4); this.gl.release(shape); shape = soft; }
      }
    }
    const next = this.gl.surface(before.width, before.height, false);
    this.gl.blend('none');
    this.gl.pass(PARTLY, { ...common, ...params, uSrc: before, uAfter: after, uPicked: picked, uShape: shape, uPick: !!picked, uMask: MASKS.indexOf(params.mask), uMix: params.mix, uShow: shown }, next);
    this.gl.release(before, after, picked, shape);
    return next;
  }

  #curves({ key, rows }: Curves): WebGLTexture {
    return this.assets.now(`curves\u0001${key}`, () => ({ texture: this.gl.table(rows, STEPS, rows.length / 4 / STEPS), width: STEPS, height: 3 })).texture;
  }

  /** How a group with a camera of its own is filmed: from its pixels to those of its picture, and how many of these there are for each. */
  #filmed(node: Drawn, matrix: Mat4): [Mat4, number, [width: number, height: number]] {
    const { box } = node.geometry;
    const { width, height } = node.picture!;
    const by = Math.min(4, Math.max(0.1, ...[[0, 0], [box.left, box.top], [box.right, box.bottom]].map(([x, y]) => Math.max(...scaleAt(matrix, x, y)))), this.gl.maxSize / Math.max(width, height));
    return [[by, 0, 0, 0, 0, by, 0, 0, 0, 0, 1, 0, (width * by) / 2, (height * by) / 2, 0, 1], by, [width, height]];
  }

  #leaf(node: Drawn, target: Target, matrix: Mat4, opacity: number, only: ReadonlySet<string> | null) {
    const { layer, props, geometry } = node;
    const { box } = geometry;
    switch (layer.type) {
      case 'group': {
        // Filmed by its own camera, then shown as a flat picture.
        const [inner, by, [width, height]] = this.#filmed(node, matrix);
        const picture = this.gl.surface(width * by, height * by);
        this.#nodes(node.children!, { surface: picture, x: 0, y: 0 }, inner, only);
        this.gl.blend(props.blend === 'add' && opacity === node.opacity ? 'add' : 'over');
        this.#picture(target, matrix, box, picture.texture, [0.5, 0.5, by / picture.width, by / picture.height], opacity, props.clip ? props.radius : 0, node);
        this.gl.release(picture);
        return;
      }
      case 'text': this.#text(node, target, matrix, opacity); return;
      case 'shape': this.#shape(node, target, matrix, opacity); return;
      case 'image': case 'video': {
        const loaded: (Loaded & { next?: Loaded; part?: number }) | null = layer.type === 'video' ? this.#clip(node, box, Math.max(...scaleAt(matrix))) : this.#pictureOf(node, matrix);
        if (loaded) this.#picture(target, matrix, box, loaded.texture, fit(props.fit, box, loaded.width, loaded.height), opacity, props.radius, node, props.fit === 'contain' ? containBox(box, loaded.width / loaded.height) : undefined, undefined, loaded.next && { uNext: loaded.next.texture, uMix: loaded.part! });
        else if (this.assets.missed) this.hole = true;
        return;
      }
      case 'cels': {
        const cels = (props.cels ?? []) as Array<{ at: number; svg?: string; use?: number }>;
        let i = -1;
        while (i + 1 < cels.length && cels[i + 1]!.at <= node.inner + HAIR) i++;
        if (i < 0) return;
        const cel = cels[i]!.svg === undefined && cels[i]!.use !== undefined ? cels[cels[i]!.use!] : cels[i];
        if (!cel?.svg) return;
        const loaded = this.assets.svg(cel.svg, step(Math.max(...scaleAt(matrix)) * 1.4));
        if (loaded) this.#picture(target, matrix, box, loaded.texture, fit('contain', box, loaded.width, loaded.height), opacity, 0, node, containBox(box, loaded.width / loaded.height), [props.boil, 60, i + 1]);
        return;
      }
      case 'web': {
        const shot = this.#shotOf(node);
        if (shot) this.#page(target, matrix, node, shot, opacity); else if (this.live.missed) this.hole = true;
        return;
      }
      case 'element': this.#element(node, target, matrix, opacity); return;
      case 'shader': this.#shader(node, target, matrix, opacity);
    }
  }

  // Pages

  /**
   * Works out what is needed of every page before anything is drawn: how close it is and how much of it is seen.
   * A page that lies flat and stands still is drawn right for the pixels it falls on, so that its text is as
   * sharp as in a browser. One that moves is drawn larger than it is seen and then follows every movement smoothly.
   */
  #views({ T: F, scale, only }: Pick<RenderOptions, 'T' | 'scale' | 'only'>, width: number, height: number): Map<string, View> {
    const scene = this.scene!;
    const { film } = scene;
    const views = new Map<string, View>();
    // At the frame itself, and when the shutter opens and closes.
    const moments = [F, ...this.#shutter(F)].map((T): Moment => ({ T, F }));
    const visit = (all: Array<Drawn[] | null | undefined>, toFrame: Mat4, only: ReadonlySet<string> | null, target: Target, flat: boolean, more: number, page: View | null, cuts = false) => {
      for (const [i, node] of (all[0] ?? []).entries()) {
        const inside = !only || only.has(node.id);
        // At its first and last frame a layer is not there yet, or no more, a little earlier or later. The others then have another place in the list.
        const twins = all.map((list) => (list?.[i]?.id === node.id && list[i]!.copy === node.copy && list[i]!.match === node.match ? list[i]! : list?.find((other) => other.id === node.id && other.copy === node.copy && other.match === node.match) ?? null));
        const matrix = multiply(toFrame, node.matrix);
        const reach = more + this.#room(node, Math.max(...scaleAt(matrix, 0, 0)) || scale);
        const still = flat && twins.every((twin) => !twin || twin.matrix.every((v, k) => Math.abs(v - node.matrix[k]!) < 1e-5));
        const use: Use = { matrix, still, more: reach, target };
        if (page && node.layer.type === 'element') page.elements.push({ ...use, node, apart: cuts || !!only?.has(node.id) || twins.some((twin) => twin && !twin.rest), seen: inside && node.opacity > 1e-4 });
        if (node.opacity <= 1e-4 || (!inside && !(node.children && holds(node, only!)))) continue;
        const mattes = twins.map((twin, k) => twin && scene.matteOf(twin, moments[k]!));
        if (mattes[0]) visit(mattes, toFrame, null, target, flat, more, page, true);
        let own = page;
        if (node.layer.type === 'web') {
          const key = viewKey(node);
          const view = views.get(key);
          if (view) view.uses.push(use); else views.set(key, { node, uses: [use], elements: [] });
          own = views.get(key)!;
        }
        if (!node.children) continue;
        if (node.picture) { const [matrixIn, by, size] = this.#filmed(node, matrix); visit(twins.map((twin) => twin?.children), matrixIn, inside ? null : only, { ...target, x: 0, y: 0, surface: { ...target.surface, width: size[0] * by, height: size[1] * by } }, false, reach, own); } else visit(twins.map((twin) => twin?.children), toFrame, inside ? null : only, target, flat, reach, own);
      }
    };
    const toFrame: Mat4 = [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, 1, 0, (film.width * scale) / 2, (film.height * scale) / 2, 0, 1];
    visit(moments.map((moment) => scene.frame(moment)), toFrame, only ?? null, { surface: { width, height } as Surface, x: 0, y: 0 }, true, 0, null);
    return views;
  }

  /** What to ask of a page for the ways in which it is seen. Null when it is outside of the picture. */
  #sightOf({ node, uses, elements }: View): Sight | null {
    const { props, geometry: { box }, layer } = node;
    const [W, H] = [box.right - box.left, box.bottom - box.top];
    if (W < 0.5 || H < 0.5) return null;
    const { width, height } = node.look!;
    const fill = layer.fill === undefined && /^https?:/i.test(String(props.src)) ? '#ffffff' : (props.fill as Rgba)[3] > 0 ? formatColor(props.fill as Rgba) : undefined;
    const apart = new Set(elements.filter((one) => one.apart).map((one) => one.node.id));
    const sight: Sight = { ...node.look!, cells: this.#cellsOf(uses, box, [W / width, H / height], fill), hide: [...new Set([...apart, ...(node.away ?? [])])].sort() };
    for (const id of apart) {
      const all = elements.filter((one) => one.node.id === id && one.seen);
      if (!all.length) continue;
      const parts = all.some((one) => one.node.parts?.length) ? (['box', 'text'] as const).filter((part) => part === 'text' || all.some((one) => one.node.spot!.boxed)) : [undefined];
      const middle = ({ spot }: Drawn) => [spot!.x + spot!.width / 2, spot!.y + spot!.height / 2] as const;
      // Each by itself, right for its pixels, if none of them moves.
      const exact = uses.length === 1 && all.length <= 24 && new Set(all.map((one) => one.node.match)).size === all.length && all.every((one) => one.node.spot!.width > 0 && one.still && lies(one.matrix) && !one.node.parts?.length);
      if (exact) for (const { node: one, matrix: m, more, target: { surface } } of all) {
        const [cx, cy] = middle(one);
        const edge = Math.min(1400, 32 * Math.ceil(more / 32));
        const [kx, ky, x0, y0] = [m[0]!, m[5]!, m[12]! - m[0]! * cx, m[13]! - m[5]! * cy].map((v) => Number(v.toFixed(5))) as [number, number, number, number];
        sight.cells.push({ id, index: one.match!, kx, ky, x0, y0, within: [-edge, -edge, surface.width + edge, surface.height + edge] });
      } else {
        const close = Math.min(64, Math.max(...all.map(({ node: one, matrix }) => closeness(matrix, one.geometry.box))));
        let by = Math.max(0.05, step(close * (this.hurry ? 1 : 1.4)));
        let within: Cell['within'] = [-1e5, -1e5, 1e5, 1e5];
        const most = Math.max(...all.flatMap(({ node: { spot } }) => [spot!.width, spot!.height])) + 100;
        if (most * by > 4096) {
          // Only what is seen of them.
          let part: Box | null = null;
          for (const { node: one, matrix, more, target } of all) {
            const [cx, cy] = middle(one);
            const b = one.geometry.box;
            const seen = seenPart(matrix, { left: b.left - 200, top: b.top - 200, right: b.right + 200, bottom: b.bottom + 200 }, wider(target, more));
            if (seen) part = join(part, { left: seen.left + cx, top: seen.top + cy, right: seen.right + cx, bottom: seen.bottom + cy });
          }
          if (!part) continue;
          while (Math.max(part.right - part.left, part.bottom - part.top) * by > 6000) by /= Math.SQRT2;
          within = [Math.floor((part.left * by - 64) / 256) * 256, Math.floor((part.top * by - 64) / 256) * 256, Math.ceil((part.right * by + 64) / 256) * 256, Math.ceil((part.bottom * by + 64) / 256) * 256];
        }
        for (const part of parts) sight.cells.push({ id, ...(part && { part }), kx: by, ky: by, x0: 0, y0: 0, within });
      }
    }
    // Without anything to be seen, nobody has to ask for a picture.
    return sight.cells.length ? sight : null;
  }

  /** How the page itself is drawn for the ways in which it is seen. */
  #cellsOf(uses: Use[], box: Box, by: [x: number, y: number], fill: string | undefined): Cell[] {
    const [{ matrix: m, still, more, target }] = uses as [Use];
    const [W, H] = [box.right - box.left, box.bottom - box.top];
    const { surface } = target;
    if (uses.length === 1 && still && lies(m)) {
      const edge = Math.min(1400, 32 * Math.ceil(more / 32));
      const [kx, ky, x0, y0] = [m[0]! * by[0], m[5]! * by[1], m[12]! - (m[0]! * W) / 2, m[13]! - (m[5]! * H) / 2].map((v) => Number(v.toFixed(5))) as [number, number, number, number];
      if (x0 + m[0]! * W < -edge || y0 + m[5]! * H < -edge || x0 > surface.width + edge || y0 > surface.height + edge) return [];
      if (Math.max(surface.width, surface.height) + 2 * edge <= this.gl.maxSize) return [{ kx, ky, x0, y0, within: [-edge, -edge, surface.width + edge, surface.height + edge], ...(fill && { fill }) }];
    }
    const close = Math.min(64, Math.max(...uses.map(({ matrix }) => closeness(matrix, box))));
    let part: Box | null = null;
    for (const use of uses) part = join(part, seenPart(use.matrix, box, wider(use.target, use.more)));
    if (!part) return [];
    for (let size = Math.max(0.05, step(close * (this.hurry ? 1 : 1.4))); ; size /= Math.SQRT2) {
      const [kx, ky] = [size * by[0], size * by[1]];
      const whole: Cell['within'] = [0, 0, Math.ceil(W * size), Math.ceil(H * size)];
      let within = whole;
      if (Math.max(whole[2], whole[3]) > 4096) {
        // Only what is seen, in large steps, so that it lasts for a while when the camera moves.
        const [left, top, right, bottom] = [(part.left - box.left) * size, (part.top - box.top) * size, (part.right - box.left) * size, (part.bottom - box.top) * size];
        const [mx, my] = [64 + (right - left) * 0.1, 64 + (bottom - top) * 0.1];
        within = [Math.max(0, Math.floor((left - mx) / 256) * 256), Math.max(0, Math.floor((top - my) / 256) * 256), Math.min(whole[2], Math.ceil((right + mx) / 256) * 256), Math.min(whole[3], Math.ceil((bottom + my) / 256) * 256)];
      }
      if (Math.max(within[2] - within[0], within[3] - within[1]) > this.gl.maxSize) continue;
      return [{ kx, ky, x0: 0, y0: 0, within, ...(fill && { fill }) }];
    }
  }

  /** The picture of a page in the present drawing. */
  #shotOf(page: Drawn): Shot | null {
    let shot = this.#shots.get(page);
    if (shot === undefined) {
      const sight = this.#sights.get(viewKey(page));
      shot = sight ? this.live.shot(page.place, sight) : null;
      this.#shots.set(page, shot);
    }
    return shot;
  }

  #lookAtPages({ T, scale, only, next }: RenderOptions, width: number, height: number) {
    this.live.begin();
    this.live.patient = this.patient;
    this.#scale = scale;
    this.#sights.clear();
    this.#shots = new WeakMap();
    for (const [key, view] of this.#views({ T, scale, only }, width, height)) {
      const sight = this.#sightOf(view);
      if (!sight) continue;
      this.#sights.set(key, sight);
      this.live.shot(view.node.place, sight);
      this.live.ahead(view.node.place, sight, next ?? (this.clips === 'ahead' && this.hurry ? [1, 2, 3] : []));
    }
  }

  /** What is in a page at a moment, in film pixels, or null when the page is not in the film then. */
  async pageAt(T: number, id: string, within?: string): Promise<PageThen | null> {
    const find = (nodes: Drawn[], outer: Mat4): { node: Drawn; matrix: Mat4 } | null => {
      for (const node of nodes) {
        const matrix = multiply(outer, node.matrix);
        if (node.id === id && node.look) return { node, matrix };
        const inner = node.children && find(node.children, node.picture ? matrix : outer);
        if (inner) return inner;
      }
      return null;
    };
    const found = find(this.scene!.frame({ T, F: T }), IDENTITY);
    if (!found) return null;
    const { node: { look, place, geometry: { box } }, matrix } = found;
    const outline = await this.live.outline(place, look!, within);
    return { id, t: look!.t, width: look!.width, height: look!.height, ...outline, items: outline.items.map((item) => {
      const [x, y] = [box.left + item.x, box.top + item.y];
      return { ...item, box: cover(matrix, { left: x, top: y, right: x + item.width, bottom: y + item.height }, { left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 }) };
    }) };
  }

  /** Finds out where the elements of pages are at many moments, before somebody asks what is where. */
  async scout(times: Iterable<number>): Promise<void> {
    if (!this.#hasElements) return;
    const list = [...times];
    for (let turn = 0; turn < 8; turn++) {
      this.live.begin();
      for (const T of list) this.scene!.frame({ T, F: T });
      if (!this.live.missed) return;
      await this.live.wait();
    }
  }

  /** The pictures there are of an element, and where they lie in its own pixels. */
  *#pieces(node: Drawn): Generator<{ rect: Box; uv: number[]; edge: number[]; cell: Cell; texture: WebGLTexture }> {
    const shot = node.page && this.#shotOf(node.page);
    if (!shot || !node.spot) return;
    const { x, y, width, height } = node.spot;
    const [cx, cy] = [x + width / 2, y + height / 2];
    for (const piece of shot.pieces) {
      const cell = shot.cells[piece.cell]!;
      const sheet = shot.sheets[piece.sheet];
      if (cell.id !== node.id || piece.index !== node.match || !sheet) continue;
      const { kx, ky, x0, y0 } = cell;
      const [ox, oy] = [piece.at[0] - piece.x + x0, piece.at[1] - piece.y + y0];
      yield {
        cell, texture: sheet.texture,
        rect: { left: (piece.x - x0) / kx - cx, top: (piece.y - y0) / ky - cy, right: (piece.x + piece.width - x0) / kx - cx, bottom: (piece.y + piece.height - y0) / ky - cy },
        uv: [(cx * kx + ox) / sheet.width, (cy * ky + oy) / sheet.height, kx / sheet.width, ky / sheet.height],
        edge: [(piece.at[0] + 0.5) / sheet.width, (piece.at[1] + 0.5) / sheet.height, (piece.at[0] + piece.width - 0.5) / sheet.width, (piece.at[1] + piece.height - 0.5) / sheet.height],
      };
    }
  }

  /** An element that was lifted out of its page: one picture, or its letters, words or lines, each by itself. */
  #element(node: Drawn, target: Target, matrix: Mat4, opacity: number) {
    if (this.live.missed && !this.#shotOf(node.page!)) this.hole = true;
    for (const { rect, uv, edge, cell, texture } of this.#pieces(node)) {
      if (cell.part !== 'text' || !node.parts) {
        this.#draw(target, [instance(aPixelMore(rect, matrix), uv, plane(matrix), [opacity, 0, node.tint, 0], node.color)], { uKind: 1, uTex: texture, uBox: list(rect), uHalf: [(rect.right - rect.left) / 2, (rect.bottom - rect.top) / 2], uRadius: 0, uBoil: [0, 1, 0], uEdge: edge });
        continue;
      }
      const instances = node.parts.flatMap((part) => {
        if (part.opacity <= 1e-4) return [];
        const own = roomOf(node.geometry, part.kind, part.index);
        const soft = part.blur * 1.6;
        const wide = { left: own.left - soft, top: own.top - soft, right: own.right + soft, bottom: own.bottom + soft };
        // What lies beside it on the sheet must not shine into a soft part.
        const only = soft ? { left: uv[0]! + own.left * uv[2]!, top: uv[1]! + own.top * uv[3]!, right: uv[0]! + own.right * uv[2]!, bottom: uv[1]! + own.bottom * uv[3]! } : null;
        return [instance(wide, uv, plane(part.matrix ? multiply(matrix, part.matrix) : matrix), [opacity * part.opacity, (part.blur / 2) * cell.kx, part.color ? part.tint : node.tint, part.clip ? 1 : 0], part.color ?? node.color, part.clip ? plane(part.matrix ?? IDENTITY) : null, part.clip ?? only)];
      });
      this.#draw(target, instances, { uKind: 1, uTex: texture, uBox: [-1e5, -1e5, 1e5, 1e5], uHalf: [1e5, 1e5], uRadius: 0, uBoil: [0, 1, 0], uEdge: edge });
    }
  }

  /** Draws a page where its layer is. */
  #page(target: Target, matrix: Mat4, node: Drawn, shot: Shot, opacity: number) {
    const { box } = node.geometry;
    const [bx, by] = [shot.width / (box.right - box.left), shot.height / (box.bottom - box.top)];
    for (const piece of shot.pieces) {
      const { kx, ky, x0, y0, id } = shot.cells[piece.cell]!;
      const sheet = shot.sheets[piece.sheet];
      if (id || !sheet) continue;
      const [ox, oy] = [piece.at[0] - piece.x, piece.at[1] - piece.y];
      // The last pixels at the edges of the page are only half covered. The layer has a soft edge of its own.
      const [left, top] = [Math.max(piece.x, Math.ceil(x0 - 1e-3)) + 0.5, Math.max(piece.y, Math.ceil(y0 - 1e-3)) + 0.5];
      const [right, bottom] = [Math.min(piece.x + piece.width, Math.floor(x0 + shot.width * kx + 1e-3)) - 0.5, Math.min(piece.y + piece.height, Math.floor(y0 + shot.height * ky + 1e-3)) - 0.5];
      const uv = [(-box.left * bx * kx + x0 + ox) / sheet.width, (-box.top * by * ky + y0 + oy) / sheet.height, (bx * kx) / sheet.width, (by * ky) / sheet.height];
      this.#draw(target, [instance(aPixelMore(box, matrix), uv, plane(matrix), [opacity, 0, node.tint, 0], node.color)], { uKind: 1, uTex: sheet.texture, uBox: list(box), uHalf: [(box.right - box.left) / 2, (box.bottom - box.top) / 2], uRadius: Math.max(0, node.props.radius ?? 0), uBoil: [0, 1, 0], uEdge: [(left + ox) / sheet.width, (top + oy) / sheet.height, (Math.max(left, right) + ox) / sheet.width, (Math.max(top, bottom) + oy) / sheet.height] });
    }
  }

  #moving(id: string, path: string, how = ''): Loaded | null {
    const last = () => { const shown = this.#lastFrame.get(id); return shown === undefined ? null : this.assets.still(shown); };
    const before = this.#asked.get(id);
    if (this.patient && before !== undefined && before !== path && this.assets.whereIs(before) === 'coming' && this.assets.whereIs(path) === null) { this.assets.missed = true; return last(); }
    this.#asked.set(id, path);
    const loaded = this.assets.frame(path, how);
    if (loaded) this.#lastFrame.set(id, path);
    return loaded ?? last();
  }

  #pictureOf({ props }: Drawn, matrix: Mat4): Loaded | null {
    return props.svg ? this.assets.svg(props.svg, step(Math.max(...scaleAt(matrix)) * 1.4)) : props.src ? this.assets.media(props.src, this.scene!.film.media?.find((m) => m.id === props.src)?.file) : null;
  }

  /** The frame of its file that a clip shows, how much of the next one is mixed with it, and which ones the film's next frames show. */
  #frameOf(node: Drawn, F: number): Footage | null {
    const scene = this.scene!;
    const media = scene.film.media?.find((m) => m.id === node.props.src);
    if (!media) return null;
    const fps = media.fps || scene.film.fps;
    const last = media.length ? Math.max(0, Math.ceil((media.length * fps) / 1000) - 1) : Infinity;
    const place = (content: number) => Math.max(0, Math.min(last, (content * fps) / 1000 + 1e-3));
    const [now, ...next] = [0, 1, 2, 3].map((k) => scene.contentAt(node.place, F + (k * 1000) / scene.film.fps)) as [number, number, number, number];
    const where = place(node.inner);
    // How many pictures of the file go by in a frame of the film, and whether that stays so.
    const pace = (Math.abs(next[2] - now) * fps) / 3000;
    const even = Math.abs(next[0] - now - (next[2] - next[1])) < 1e-6 && Math.abs(pace - Math.round(pace)) < 1e-6;
    // When every so many are seen, nobody has to read those in between. Someone who watches does not notice when it is the one just before.
    const step = Math.max(1, even ? Math.round(pace) : this.hurry ? 2 ** Math.floor(Math.log2(Math.max(1, pace + 1e-6))) : 1);
    const pick = (at: number) => { const n = Math.floor(at); return even ? n : n - (n % step); };
    const n = pick(where);
    const part = step === 1 && node.props.between === 'mix' && n < last && where - n > 0.02 ? where - n : 0;
    return { media, n, part, later: next.map((content) => pick(place(node.inner + content - now))), how: `${step > 1 ? `&step=${step}` : ''}${next[0] < now ? '&back' : ''}${this.deep ? '&deep' : ''}`.replace('&', '?'), path: (k) => `frame/${encodeURIComponent(media.id)}/${k}` };
  }
  #clip(node: Drawn, box: Box, scale: number): (Loaded & { next?: Loaded; part?: number }) | null {
    const own = this.#frameOf(node, this.#moment.F);
    if (!own) return null;
    const id = `${node.id} ${own.media.id}`; // with another file, the last picture of the one before is of no use
    const path = own.path(own.n);
    if (this.clips === 'ahead') {
      this.#ahead(own);
      const loaded = this.#moving(id, path, own.how);
      if (this.assets.whereIs(path) === 'here') this.#lastAt.set(id, node.inner);
      return this.#mixed(loaded, own, own.how);
    }
    const [wide, tall] = [own.media.width || 1, own.media.height || 1];
    const needed = scale * Math.max(box.bottom - box.top, ((box.right - box.left) * tall) / wide);
    const high = this.clips === 'small' ? [90, 180, 360, 720].find((h) => h >= needed && h < tall) : undefined;
    const how = `?single${high ? `&high=${high}` : ''}`;
    const loaded = this.#moving(id, path, how);
    if (this.assets.whereIs(path) === 'here') { this.#lastAt.set(id, node.inner); return this.#mixed(loaded, own, how); }
    // The picture before is sharp, but of another moment. When that is far away, a rough one of this moment says more.
    const away = Math.abs(node.inner - (this.#lastAt.get(id) ?? Infinity));
    const rough = away > 400 ? this.rough?.(own.media, node.inner) : null;
    if (!rough || Math.abs(rough.t - node.inner) >= away) return loaded;
    return this.assets.now(`rough:${rough.key}`, () => ({ texture: this.gl.upload(rough.draw(), rough.width, rough.height, 'picture'), width: rough.width, height: rough.height }));
  }
  /** Adds the picture after this one when the two are mixed. */
  #mixed(loaded: Loaded | null, own: Footage, how: string): (Loaded & { next?: Loaded; part?: number }) | null {
    if (!loaded || !own.part || this.assets.whereIs(own.path(own.n)) !== 'here') return loaded;
    const next = this.assets.frame(own.path(own.n + 1), how);
    return next ? { ...loaded, next, part: own.part } : loaded;
  }
  #ahead({ n, part, later, path, how }: Footage, now = false) { this.assets.soon(() => { for (const k of new Set([...(now ? [n] : []), ...(part ? [n + 1] : []), ...later.flatMap((k) => (part ? [k, k + 1] : [k]))])) this.assets.frame(path(k), how); }); }
  /** Fetches the pictures seen at a moment, and the frames that follow, so that playing can begin or go on there at once. */
  prepare(T: number): void {
    const visit = (nodes: Drawn[]) => {
      for (const node of nodes) {
        if (node.layer.type === 'image' && node.props.src) this.assets.soon(() => this.#pictureOf(node, node.matrix));
        const own = node.layer.type === 'video' && this.#frameOf(node, T);
        if (own) this.#ahead(own, true);
        if (node.children) visit(node.children);
      }
    };
    visit(this.scene!.frame({ T, F: T }));
    if (!this.#hasPages) return;
    const { film } = this.scene!;
    for (const view of this.#views({ T, scale: this.#scale }, Math.round(film.width * this.#scale), Math.round(film.height * this.#scale)).values()) {
      const sight = this.#sightOf(view);
      if (sight) { this.live.soon(view.node.place, sight); this.live.ahead(view.node.place, sight, [1, 2]); }
    }
  }

  #shader(node: Drawn, target: Target, matrix: Mat4, opacity: number) {
    const values = (node.props.values ?? {}) as Record<string, unknown>;
    const usable = Object.entries(values).filter(([name, v]) => /^[A-Za-z_]\w*$/.test(name) && !['p', 'uv', 't'].includes(name) && (typeof v === 'number' || typeof v === 'boolean' || Array.isArray(v)));
    const inverse = invertPlane(matrix);
    if (!node.props.code || !inverse) return;
    const all: Box = { left: target.x, top: target.y, right: target.x + target.surface.width, bottom: target.y + target.surface.height };
    const area = areaOf(cover(matrix, node.geometry.box, all), 1, all);
    if (!area) return;
    if (target.coded) {
      const own = this.gl.surface(area[2], area[3]);
      this.#shader(node, { surface: own, x: area[0], y: area[1] }, matrix, opacity);
      this.gl.blend('over');
      this.#onto(own, area, target, 1, 0, {});
      this.gl.release(own);
      return;
    }
    try {
      this.gl.pass(shaderLayer(node.props.code, Object.fromEntries(usable.map(([name, v]) => [name, Array.isArray(v) ? 'vec3' : 'float']))), { ...Object.fromEntries(usable.map(([name, v]) => [name, Array.isArray(v) ? v.slice(0, 3) : Number(v)])), uArea: area, uFwd: plane(matrix), uInv: inverse, uBox: list(node.geometry.box), uScale: Math.max(...scaleAt(matrix)), uTime: node.inner / 1000, uFrame: Math.round((this.#moment.F * this.scene!.film.fps) / 1000), uOpacity: opacity }, target.surface, [area[0] - target.x, area[1] - target.y, area[2], area[3]]);
    } catch (error) { this.problems.set(`${node.id}.code`, (error as Error).message); }
  }

  #picture(target: Target, matrix: Mat4, box: Box, texture: WebGLTexture, uv: number[], opacity: number, radius: number, node: Drawn, shown: Box = box, boil: number[] = [0, 1, 0], next?: Record<string, Uniform>) {
    const rect = aPixelMore(shown, matrix);
    this.#draw(target, [instance(rect, uv, plane(matrix), [opacity, 0, node.tint, 0], node.color)], { uKind: 1, uTex: texture, uBox: list(shown), uHalf: [(shown.right - shown.left) / 2, (shown.bottom - shown.top) / 2], uRadius: Math.max(0, radius ?? 0), uBoil: boil, ...next });
  }

  #draw(target: Target, instances: number[][], uniforms: Record<string, Uniform>) {
    if (!instances.length) return;
    const { gl } = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.surface.frame);
    gl.viewport(0, 0, target.surface.width, target.surface.height);
    this.gl.use(this.gl.program(LEAF, LEAF_VERTEX), { ...uniforms, uCoded: !!target.coded, uView: [target.x, target.y, target.surface.width, target.surface.height] });
    gl.bindVertexArray(this.#vertices);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(instances.flat()), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, instances.length);
  }

  /** Text and outlines that keep changing are drawn at a plain density; those that stay get twice as many texels as pixels. */
  #density(node: Drawn, matrix: Mat4): number {
    const { box } = node.geometry;
    const size = Math.min(64, Math.max(...[[0, 0], [box.left, box.top], [box.right, box.top], [box.left, box.bottom], [box.right, box.bottom]].map(([x, y]) => Math.max(...scaleAt(matrix, x, y)))));
    const changes = node.place.plan.moving.some(([name, track]) => REDRAWS.has(name) && !standsStill(track, node.t));
    return changes ? step(size) * 1.1 : step(size) * 2;
  }

  #mask<M extends Mask & Loaded>(key: string, make: () => M): M { return this.assets.now(key, make) as M; }

  #text(node: Drawn, target: Target, matrix: Mat4, opacity: number) {
    const { props } = node;
    const geometry = node.geometry as TextGeometry;
    if (!geometry.ready || !String(props.text).trim() || props.size <= 0) return;
    const parts: Parts = node.parts?.[0]?.kind ?? 'whole';
    const blurs = node.parts ? Math.max(0, ...node.place.plan.units.flatMap(({ from, to, add }) => [from, to, add]).flatMap((list) => list ?? []).filter(([name]) => name === 'blur').map(([, v]) => (typeof v === 'number' ? v : 40))) : 0;
    const pad = blurs ? Math.min(1.5, (blurs * 1.6) / props.size) : 0;
    // Fonts with an optical size look different when small, so short texts are always drawn large.
    const px = Math.max(String(props.text).length < 400 ? 150 : 48, step(this.#density(node, matrix) * props.size));
    const mask = this.#mask(`text\u0001${textKey(props, parts, px, pad)}`, () => textMask(this.gl, geometry, props, parts, px, pad));
    // The mask was measured in type sizes, which may have changed since.
    const instances = mask.cells.flatMap((cell, i) => {
      const part = node.parts?.[i];
      if (part && part.opacity <= 1e-4) return [];
      const k = props.size / cell.size;
      const rect = k === 1 ? cell.rect : { left: cell.rect.left * k, top: cell.rect.top * k, right: cell.rect.right * k, bottom: cell.rect.bottom * k };
      const uv = k === 1 ? cell.uv : [cell.uv[0], cell.uv[1], cell.uv[2] / k, cell.uv[3] / k];
      const h = plane(part?.matrix ? multiply(matrix, part.matrix) : matrix);
      const texels = uv[2]! * mask.width;
      return [instance(rect, uv, h, [opacity * (part?.opacity ?? 1), part ? (part.blur / 2) * texels : 0, part?.color ? part.tint : node.tint, part?.clip ? 1 : 0], part?.color ?? node.color, part?.clip ? plane(part.matrix ?? IDENTITY) : null, part?.clip)];
    });
    this.#draw(target, instances, { uKind: 0, uTex: mask.texture, uBox: list(geometry.box), uFillOnTop: true, uLine: props.strokeWidth, ...paint('uFill', props.fill), ...paint('uLine', props.stroke) });
  }

  #shape(node: Drawn, target: Target, matrix: Mat4, opacity: number) {
    const { props, geometry } = node;
    const { box } = geometry;
    const line = props.strokeWidth > 0 && visible(props.stroke) ? (props.strokeWidth as number) : 0;
    const paints = { ...paint('uFill', props.fill), ...paint('uLine', props.stroke) };
    const kind = props.shape as string;
    const trimmed = props.trimStart > 0 || props.trimEnd < 1;
    const [w, h] = [props.width as number, props.height as number];
    const simple = (kind === 'rect' || kind === 'ellipse') && !(line && (trimmed || props.dash > 0 || (props.join !== 'round' && kind === 'rect' && props.radius <= 0))) && !props.wobble;
    if (simple) {
      if (w <= 0 || h <= 0) return;
      const rect = aPixelMore(box, matrix, line / 2);
      this.#draw(target, [instance(rect, [0, 0, 0, 0], plane(matrix), [opacity, 0, node.tint, 0], node.color)], { uKind: kind === 'rect' ? 2 : 3, uBox: list(box), uHalf: [w / 2, h / 2], uRadius: Math.min(props.radius, w / 2, h / 2), uLine: line, ...paints });
      return;
    }
    let path: Path = kind === 'path' ? props.path : kind === 'rect' ? rectPath(w, h, props.radius) : kind === 'ellipse' ? ellipsePath(w, h) : polygonPath(props.points, w, h, props.radius, kind === 'star' ? props.inner : undefined);
    if (!path.length) return;
    if (props.wobble > 0) path = this.#wobbly(path, props.wobble, Math.floor(node.t / 83.4) + 1);
    const fill = visible(props.fill);
    const inked = line > 0 && !(trimmed && props.trimEnd <= props.trimStart);
    if (!fill && !inked) return;
    const [l, t, r, b] = kind === 'path' || props.wobble > 0 ? pathBounds(path) : [box.left, box.top, box.right, box.bottom];
    const more = (line ? step(line * (props.join === 'miter' ? 2.5 : 0.75)) : 0) + 1;
    const rect: Box = { left: l - more, top: t - more, right: r + more, bottom: b + more };
    const scale = this.#density(node, matrix);
    // Far larger than the frame: only the part that is seen is painted, and a little around it.
    let part = rect;
    if ((rect.right - rect.left) * scale > 5000 || (rect.bottom - rect.top) * scale > 5000) {
      const seen = seenPart(matrix, rect, target);
      if (!seen) return;
      part = onGrid(seen, rect);
    }
    const pen = inked ? { width: line, cap: props.cap, join: props.join, dash: props.dash > 0 ? [props.dash, props.gap || props.dash] : [], dashOffset: 0, trim: null as number[] | null } : null;
    if (pen) {
      // Moments between which a line changes by less than one would see use the same picture.
      const grain = 1 / (scale * (this.#blurred ? 2 : 8));
      pen.width = Math.max(grain / 8, Math.round((line * 8) / grain) * (grain / 8));
      const long = Math.max(grain, trimmed ? rulerOf(path).length : 0);
      const near = (share: number) => (share <= 0 ? 0 : share >= 1 ? 1 : (Math.round((share * long) / grain) * grain) / long);
      if (trimmed) pen.trim = [near(props.trimStart), near(props.trimEnd), near(((props.trimOffset % 1) + 1) % 1)];
      if (pen.dash.length) pen.dashOffset = Math.round(-props.dashOffset / grain) * grain;
    }
    const rule = props.rule as CanvasFillRule;
    const drawing = (): Drawing => ({ width: 0, cap: 'round', join: 'round', dash: [], dashOffset: 0, ...pen, rule, fill: fill ? path : [], line: !pen ? [] : pen.trim ? trimPath(path, pen.trim[0]!, pen.trim[1]!, pen.trim[2]) : path });
    const density = part === rect ? scale : scale / 1.6;
    const name = `path\u0001${scale}\u0001${list(part).join()}\u0001${pathName(path)}\u0001${fill ? rule : ''}\u0001`;
    let mask: PathMask;
    if (pen?.trim && !pen.dash.length) {
      // A line that grows keeps its picture. Only where it has changed since the last moment is it painted again.
      const { trim, ...rest } = pen;
      const parts = stretchesOf(trim[0]!, trim[1]!, trim[2]);
      mask = this.#mask(`${name}${JSON.stringify(rest)}\u0001${node.id}\u0001${node.copy}`, () => ({ ...pathMask(this.gl, drawing(), part, density), parts }));
      const changed = changeBetween(mask.parts!, parts);
      if (changed.length) {
        const places = changed.map(([from, to]): Box => { const [l, t, r, b] = pathBounds(trimPath(path, from, to)); return { left: l - more, top: t - more, right: r + more, bottom: b + more }; });
        const sizeOf = (one: Box) => (one.right - one.left) * (one.bottom - one.top);
        const much = isWhole(mask.parts!) !== isWhole(parts) || places.reduce((sum, one) => sum + sizeOf(one), 0) > sizeOf(part) * 0.6;
        touchUp(this.gl, mask, drawing(), much ? [part] : places);
        mask.parts = parts;
      }
    } else mask = this.#mask(`${name}${JSON.stringify(pen)}`, () => pathMask(this.gl, drawing(), part, density));
    this.#draw(target, mask.cells.map((cell) => instance(cell.rect, cell.uv, plane(matrix), [opacity, 0, node.tint, 0], node.color)), { uKind: 0, uTex: mask.texture, uBox: list(box), uFillOnTop: false, uLine: line, ...paints });
  }

  /** A hand-drawn line stays the same for a twelfth of a second. */
  #wobbly(path: Path, by: number, turn: number): Path {
    const last = this.#wobbled.get(path);
    if (last && last.by === by && last.turn === turn) return last.path;
    const made = wobblePath(path, by, turn);
    this.#wobbled.set(path, { by, turn, path: made });
    return made;
  }
  readonly #wobbled = new WeakMap<Path, { by: number; turn: number; path: Path }>();

  /** Shows a finished picture on the canvas. */
  present(picture: Surface) {
    this.gl.blend('none');
    this.gl.pass(OUTPUT, { uSrc: picture, uFlip: true, uAlpha: false, uLevels: 255, uDeep: 0 }, null);
  }

  #bytes(width: number, height: number, code: string, uniforms: Record<string, Uniform>): Uint8Array {
    const { gl } = this.gl;
    if (!this.#out || this.#out.width !== width || this.#out.height !== height) {
      if (this.#out) { gl.deleteTexture(this.#out.texture); gl.deleteFramebuffer(this.#out.frame); }
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
      const frame = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      this.#out = { frame, texture, width, height };
    }
    this.gl.blend('none');
    this.gl.pass(code, uniforms, this.#out);
    const bytes = new Uint8Array(width * height * 4);
    const began = performance.now();
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes); // only now it shows how long the card needs
    this.waited += performance.now() - began;
    return bytes;
  }

  /** The finished picture as bytes, top row first: 8 bits for each channel, or 16 with the low byte first. */
  read(picture: Surface, { deep = false, alpha = false } = {}): Uint8Array {
    return this.#bytes(picture.width * (deep ? 2 : 1), picture.height, OUTPUT, { uSrc: picture, uFlip: false, uAlpha: alpha, uLevels: 255, uDeep: deep ? 1 : 0 });
  }

  /** The finished picture as yuv420p, or yuv420p10le. Its sides must be even. */
  readVideo(picture: Surface, ten = false): Uint8Array {
    const size = (picture.width * picture.height * 3) / 2 * (ten ? 2 : 1);
    const row = 2048;
    return this.#bytes(row, Math.ceil(size / 4 / row), VIDEO, { uSrc: picture, uTen: ten, uRow: row }).subarray(0, size);
  }

  /** Draws, waits for what was missing, and draws again until nothing is. */
  async exact(options: RenderOptions): Promise<Surface> {
    for (let turn = 0; ; turn++) {
      if (this.#hasPages) {
        // The pages come first, so that the picture has to be put together only once.
        const { width, height } = this.scene!.film;
        for (let i = 0; i < 4; i++) {
          this.#lookAtPages(options, Math.round(width * options.scale), Math.round(height * options.scale));
          if (!this.live.missed) break;
          await this.live.wait();
        }
      }
      const picture = this.render(options);
      if (!this.lacks || (turn > 20 && !this.live.missed)) return picture;
      this.gl.release(picture);
      if (turn > 20) throw new Error(`a page could not be drawn at ${(options.T / 1000).toFixed(3)} s: it changes again and again`);
      await this.settle();
    }
  }
}

/**
 * How far the part of a flat thing that is in the frame travels from one moment to another. What lies outside may race along:
 * the corners of a map that the camera goes into are far away, and nobody sees them.
 */
function travelSeen(m: Mat4, p: Box, n: Mat4, q: Box, frame: Box): number {
  const cornersOf = ({ left, top, right, bottom }: Box) => [[left, top], [right, top], [right, bottom], [left, bottom]] as const;
  const within = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
  const share = (v: number, low: number, high: number) => (high > low ? (v - low) / (high - low) : 0);
  const later = (x: number, y: number) => project(n, q.left + share(x, p.left, p.right) * (q.right - q.left), q.top + share(y, p.top, p.bottom) * (q.bottom - q.top));
  const [before, after] = [cornersOf(p).map(([x, y]) => project(m, x, y)), cornersOf(p).map(([x, y]) => later(x, y))];
  const all = [...before, ...after];
  if (all.every(([, , w]) => w > 1e-6) && (all.every(([x]) => x <= frame.left) || all.every(([x]) => x >= frame.right) || all.every(([, y]) => y <= frame.top) || all.every(([, y]) => y >= frame.bottom))) return 0;
  const inverse = invertPlane(m);
  /** Which point of it is seen there. */
  const under = (x: number, y: number): [number, number] | null => {
    const w = inverse ? inverse[2]! * x + inverse[5]! * y + inverse[8]! : 0;
    return Math.abs(w) < 1e-9 ? null : [(inverse![0]! * x + inverse![3]! * y + inverse![6]!) / w, (inverse![1]! * x + inverse![4]! * y + inverse![7]!) / w];
  };
  const edges = cornersOf(frame);
  const points: Array<readonly [number, number]> = [];
  for (const [i, corner] of cornersOf(p).entries()) {
    const [x, y, w] = before[i]!;
    // A corner outside counts as the point of the layer that is nearest to where it leaves the frame.
    const [sx, sy] = w > 1e-6 ? [within(x, frame.left, frame.right), within(y, frame.top, frame.bottom)] : edges[i]!;
    const there = sx === x && sy === y ? null : under(sx, sy);
    points.push(there ? [within(there[0], p.left, p.right), within(there[1], p.top, p.bottom)] : corner);
    const covered = under(...edges[i]!);
    if (covered && covered[0] > p.left && covered[0] < p.right && covered[1] > p.top && covered[1] < p.bottom) points.push(covered);
  }
  let most = 0;
  for (const [x, y] of points) { const [ax, ay, aw] = project(m, x, y); const [bx, by, bw] = later(x, y); if (aw > 1e-6 && bw > 1e-6) most = Math.max(most, Math.hypot(ax - bx, ay - by)); }
  return most;
}

/** Whether two moments of a layer look the same. */
function same(a: Drawn, b: Drawn): boolean {
  if (a.id !== b.id || a.copy !== b.copy || a.layer.matte || a.passing) return false;
  if (['shader', 'video', 'web', 'cels'].includes(a.layer.type) && Math.abs(a.inner - b.inner) > 1e-6) return false;
  const like = (x: unknown, y: unknown): boolean => x === y || (typeof x === 'number' && typeof y === 'number' ? Math.abs(x - y) < 1e-7 : Array.isArray(x) && Array.isArray(y) ? x.length === y.length && x.every((v, i) => like(v, y[i])) : typeof x === 'object' && typeof y === 'object' && x !== null && y !== null ? Object.keys(x).every((k) => like((x as Props)[k], (y as Props)[k])) : false);
  if (!like(a.matrix, b.matrix) || !like(a.opacity, b.opacity) || !like(a.blur, b.blur) || !like(a.tint, b.tint)) return false;
  if (a.props !== b.props && !Object.keys(a.props).every((k) => like(a.props[k], b.props[k]))) return false;
  if (a.effects.some((e, i) => ['warp', 'wave'].includes(e.type) || (e.params !== b.effects[i]!.params && !like(e.params, b.effects[i]!.params)))) return false;
  if (a.parts && !a.parts.every((p, i) => { const q = b.parts?.[i]; return !!q && like(p.matrix, q.matrix) && like(p.opacity, q.opacity) && like(p.blur, q.blur) && like(p.tint, q.tint); })) return false;
  return !a.children || (a.children.length === b.children!.length && a.children.every((c, i) => same(c, b.children![i]!)));
}

const list = (b: Box): number[] => [b.left, b.top, b.right, b.bottom];
const visible = (paint: Paint): boolean => (Array.isArray(paint) ? paint[3] > 0 : paint.stops.some(([, c]) => c[3] > 0));
const holds = (node: Drawn, only: ReadonlySet<string>): boolean => !!node.children?.some((c) => only.has(c.id) || holds(c, only));
/** The same page at the same moment, told the same, is drawn once, however often it is seen. */
const viewKey = ({ id, inner, props }: Drawn): string => `${id} ${inner.toFixed(3)} ${JSON.stringify(props.values)}`;

/** Whether something lies flat, straight and upright in the picture. What depth would do does not matter to a flat thing. */
const lies = (m: Mat4): boolean => [1, 3, 4, 7].every((i) => Math.abs(m[i]!) < 1e-6) && Math.abs(m[15]! - 1) < 1e-6 && m[0]! > 0 && m[5]! > 0;
/** How large a pixel of it is seen at most. */
const closeness = (matrix: Mat4, box: Box): number => Math.max(...[[0, 0], [box.left, box.top], [box.right, box.top], [box.left, box.bottom], [box.right, box.bottom]].map(([x, y]) => Math.max(...scaleAt(matrix, x, y))));
const wider = ({ surface, x, y }: Target, more: number): Target => ({ surface: { ...surface, width: surface.width + 2 * more, height: surface.height + 2 * more }, x: x - more, y: y - more });

/** What of the picture of a text belongs to a letter, a word or a line of it: as far as the middle between it and its neighbours. */
function roomOf({ glyphs, words, lines }: Geometry, kind: 'glyph' | 'word' | 'line', i: number): Box {
  const all = { glyph: glyphs, word: words, line: lines }[kind]!;
  const { box, line } = all[i]!;
  const row = lines![line]!.box;
  const high = row.bottom - row.top;
  const [before, after] = [all[i - 1], all[i + 1]];
  const [above, below] = [lines![line - 1]?.box, lines![line + 1]?.box];
  const beside = (one: TextPart | undefined) => (one && one.line === line && kind !== 'line' ? one.box : null);
  return {
    left: beside(before) ? (beside(before)!.right + box.left) / 2 : box.left - high * 0.35, right: beside(after) ? (beside(after)!.left + box.right) / 2 : box.right + high * 0.35,
    top: above && above.top < row.top && Math.abs(row.top - above.bottom) < high ? (above.bottom + row.top) / 2 : row.top - high * 0.35, bottom: below && below.top > row.top && Math.abs(below.top - row.bottom) < high ? (below.top + row.bottom) / 2 : row.bottom + high * 0.35,
  };
}

/** A box with room for the soft edge of the last pixel, on each side by that side's own scale. */
function aPixelMore(b: Box, matrix: Mat4, more = 0): Box {
  const [x, y] = scaleAt(matrix).map((s) => more + 1.5 / Math.max(1e-4, s)) as [number, number];
  return { left: b.left - x, top: b.top - y, right: b.right + x, bottom: b.bottom + y };
}

function areaOf(box: Box | null, pad: number, within: Box): Area | null {
  if (!box) return null;
  const [x, y] = [Math.floor(Math.max(within.left, box.left - pad)), Math.floor(Math.max(within.top, box.top - pad))];
  const [r, b] = [Math.ceil(Math.min(within.right, box.right + pad)), Math.ceil(Math.min(within.bottom, box.bottom + pad))];
  if (r <= x || b <= y) return null;
  // Rounded up, so that moving layers can use the same pictures again.
  const even = (n: number) => Math.ceil(n / 32) * 32;
  return [x, y, even(r - x), even(b - y)];
}

function seenPart(m: Mat4, rect: Box, target: Target): Box | null {
  const back = invertPlane(m);
  if (!back) return null;
  let sum: Box | null = null;
  for (const [x, y] of [[target.x, target.y], [target.x + target.surface.width, target.y], [target.x + target.surface.width, target.y + target.surface.height], [target.x, target.y + target.surface.height]] as const) {
    const w = back[2]! * x + back[5]! * y + back[8]!;
    if (Math.abs(w) < 1e-9) return rect;
    const [px, py] = [(back[0]! * x + back[3]! * y + back[6]!) / w, (back[1]! * x + back[4]! * y + back[7]!) / w];
    sum = join(sum, { left: px, top: py, right: px, bottom: py });
  }
  const edge = 4 / Math.max(1e-3, ...scaleAt(m, (sum!.left + sum!.right) / 2, (sum!.top + sum!.bottom) / 2));
  const box = { left: Math.max(rect.left, sum!.left - edge), top: Math.max(rect.top, sum!.top - edge), right: Math.min(rect.right, sum!.right + edge), bottom: Math.min(rect.bottom, sum!.bottom + edge) };
  return box.right > box.left && box.bottom > box.top ? box : null;
}

/** A larger part with its borders on a coarse grid, so that a layer that moves or grows can use the same picture for many moments. */
function onGrid(part: Box, all: Box): Box {
  const cell = step(Math.max(part.right - part.left, part.bottom - part.top) / 8);
  const [down, up] = [(v: number) => Math.floor(v / cell) * cell, (v: number) => Math.ceil(v / cell) * cell];
  return { left: Math.max(all.left, down(part.left)), top: Math.max(all.top, down(part.top)), right: Math.min(all.right, up(part.right)), bottom: Math.min(all.bottom, up(part.bottom)) };
}

const NO_MATRIX = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const instance = (rect: Box, uv: number[], h: number[], look: number[], tint: Rgba | null, inner: number[] | null = null, clip: Box | null | undefined = null): number[] => [rect.left, rect.top, rect.right, rect.bottom, uv[0]!, uv[1]!, uv[2]!, uv[3]!, ...h, look[0]!, look[1]!, look[2]!, look[3]!, tint?.[0] ?? 0, tint?.[1] ?? 0, tint?.[2] ?? 0, ...(inner ?? NO_MATRIX), clip?.left ?? 0, clip?.top ?? 0, clip?.right ?? 0, clip?.bottom ?? 0];

/** Whether a layer is drawn up to the border of its box and never beyond it. */
const fillsBox = ({ layer: { type }, props, children }: Drawn): boolean => ['image', 'video', 'cels', 'shader'].includes(type) || (type === 'web' && !children?.length) || (type === 'shape' && props.shape === 'rect' && !props.wobble && !(props.strokeWidth > 0 && visible(props.stroke)));
/** How many colours a cycle has. */
const colorsIn = (paint: Paint, steps: number): number => Math.max(1, Math.min(MOST_COLORS, Math.round(steps) || (Array.isArray(paint) ? 1 : paint.stops.length)));
/** The colours of a cycle: taken from a gradient at even distances, or just those it is made of. */
function rampOf(paint: Paint, steps: number, count: number): Float32Array {
  const ramp = new Float32Array(MOST_COLORS * 4);
  const stops = Array.isArray(paint) ? [[0, paint] as [number, Rgba]] : paint.stops;
  for (let i = 0; i < count; i++) {
    if (!Math.round(steps) && stops.length === count) { ramp.set(stops[i]![1], i * 4); continue; }
    const at = count > 1 ? i / (count - 1) : 0;
    const next = stops.findIndex(([t]) => t >= at);
    const [a, b] = next < 0 ? [stops.at(-1)!, stops.at(-1)!] : [stops[Math.max(0, next - 1)]!, stops[next]!];
    ramp.set(b[0] - a[0] < 1e-6 || at >= b[0] ? b[1] : mixColors(a[1], b[1], (at - a[0]) / (b[0] - a[0])), i * 4);
  }
  return ramp;
}

function paint(name: 'uFill' | 'uLine', value: Paint): Record<string, Uniform> {
  const flat = name === 'uFill' ? 'uFill' : 'uStroke';
  if (Array.isArray(value)) return { [`${name}Kind`]: 0, [flat]: value };
  const g = value as Gradient;
  const [at, colors] = [new Float32Array(MAX_STOPS), new Float32Array(MAX_STOPS * 4)];
  const stops = g.stops.slice(0, MAX_STOPS);
  for (const [i, [t, c]] of stops.entries()) { at[i] = t; colors.set([...toOklab(c), c[3]], i * 4); }
  return { [`${name}Kind`]: ['', 'linear', 'radial', 'conic'].indexOf(g.gradient), [`${name}Count`]: stops.length, [`${name}Geom`]: [(g.angle * Math.PI) / 180, g.x, g.y, g.radius], [`${name}At`]: at, [`${name}Stops`]: colors };
}

const containBox = (box: Box, ratio: number): Box => {
  const [w, h] = [box.right - box.left, box.bottom - box.top];
  return w / h > ratio ? boxOf(h * ratio, h) : boxOf(w, w / ratio);
};
/** Where the layer's pixels lie in a picture that fills, or fits into, its box. */
function fit(how: string, box: Box, width: number, height: number): number[] {
  const [w, h] = [box.right - box.left, box.bottom - box.top];
  const by = how === 'fill' ? null : how === 'contain' ? Math.min(w / width, h / height) : Math.max(w / width, h / height);
  return [0.5, 0.5, 1 / (by ? width * by : w), 1 / (by ? height * by : h)];
}
