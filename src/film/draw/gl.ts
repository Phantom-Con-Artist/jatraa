/** A thin layer over WebGL 2: programs, a pool of float pictures, and full-area passes. */
export interface Surface { texture: WebGLTexture; frame: WebGLFramebuffer; width: number; height: number; exact?: boolean }
export type Uniform = number | boolean | ArrayLike<number> | WebGLTexture | Surface | null;

const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp sampler3D;\n';
/** Covers a surface. v runs from 0 at the top row to 1 at the bottom, like every picture here. */
const COVER = `${HEAD}out vec2 v;\nvoid main() { v = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(v * 2.0 - 1.0, 0.0, 1.0); }`;

/** Spare pictures are kept for as many frames as this, but never less than so many bytes. */
const SPARE_FRAMES = 16;
const LEAST_ROOM = 96e6;
const bytesOf = ({ width, height, exact }: Surface): number => width * height * (exact ? 16 : 8);

export interface Program { program: WebGLProgram; uniforms: Map<string, { at: WebGLUniformLocation; type: number; size: number }> }

export class Gl {
  readonly gl: WebGL2RenderingContext;
  readonly maxSize: number;
  readonly #precise: boolean;
  #programs = new Map<string, Program>();
  /** Pictures that nobody uses at the moment. What was given back last is at the end. */
  #spare: Surface[] = [];
  #spareBytes = 0;
  /** How many bytes of them are kept. */
  #room = LEAST_ROOM;
  #none: WebGLTexture;
  #empty: WebGLVertexArrayObject;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('This computer has no WebGL 2, which drawing needs');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This graphics driver cannot draw into float pictures');
    this.#precise = !!gl.getExtension('EXT_color_buffer_float') && !!gl.getExtension('EXT_float_blend');
    gl.getExtension('OES_texture_float_linear');
    this.gl = gl;
    this.maxSize = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
    this.#none = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.#none);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.#empty = gl.createVertexArray()!;
    gl.disable(gl.DITHER); // the output shader does this itself
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
  }

  program(fragment: string, vertex = COVER): Program {
    const known = this.#programs.get(vertex + fragment);
    if (known) return known;
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex.startsWith('#version') ? vertex : HEAD + vertex], [gl.FRAGMENT_SHADER, HEAD + fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`The shader does not compile: ${gl.getShaderInfoLog(shader)?.trim()}`);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`The shader does not link: ${gl.getProgramInfoLog(program)}`);
    const uniforms: Program['uniforms'] = new Map();
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) { const info = gl.getActiveUniform(program, i)!; const at = gl.getUniformLocation(program, info.name); if (at) uniforms.set(info.name.replace(/\[0\]$/, ''), { at, type: info.type, size: info.size }); }
    const made = { program, uniforms };
    this.#programs.set(vertex + fragment, made);
    return made;
  }

  use({ program, uniforms }: Program, values: Record<string, Uniform>) {
    const { gl } = this;
    gl.useProgram(program);
    let unit = 0;
    for (const [name, { at, type, size }] of uniforms) {
      const value = values[name];
      if (size > 1 && !value) continue; // an unused list
      switch (type) {
        case gl.SAMPLER_2D: case gl.SAMPLER_3D: case gl.UNSIGNED_INT_SAMPLER_2D: {
          gl.activeTexture(gl.TEXTURE0 + unit);
          const texture = value && typeof value === 'object' && 'texture' in value ? value.texture : (value as WebGLTexture | null | undefined);
          gl.bindTexture(type === gl.SAMPLER_3D ? gl.TEXTURE_3D : gl.TEXTURE_2D, texture ?? (type === gl.SAMPLER_3D ? null : this.#none));
          gl.uniform1i(at, unit++);
          break;
        }
        case gl.INT: case gl.BOOL: gl.uniform1i(at, Number(value ?? 0)); break;
        case gl.FLOAT: if (size > 1 || (value && typeof value === 'object')) gl.uniform1fv(at, value as number[]); else gl.uniform1f(at, Number(value ?? 0)); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(at, (value as number[]) ?? [0, 0]); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(at, value ? (size === 1 ? [(value as number[])[0]!, (value as number[])[1]!, (value as number[])[2]!] : (value as number[])) : [0, 0, 0]); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(at, (value as number[]) ?? [0, 0, 0, 0]); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(at, false, (value as number[]) ?? [1, 0, 0, 0, 1, 0, 0, 0, 1]); break;
      }
    }
  }

  /** A float picture to draw into, cleared. Give it back with release. */
  surface(width: number, height: number, clear = true, sum = false): Surface {
    [width, height] = [Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height))];
    const { gl } = this;
    const exact = sum && this.#precise; // adding many moments needs more digits
    const known = this.#spare.findLastIndex((s) => s.width === width && s.height === height && !!s.exact === exact);
    let surface = known < 0 ? undefined : this.#spare.splice(known, 1)[0]!;
    if (surface) this.#spareBytes -= bytesOf(surface);
    else {
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, exact ? gl.RGBA32F : gl.RGBA16F, width, height);
      this.#sampling(false);
      const frame = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      surface = { texture, frame, width, height, exact };
    }
    if (clear) this.clear(surface);
    return surface;
  }

  release(...surfaces: Array<Surface | null | undefined>) {
    for (const surface of surfaces) if (surface) { this.#spare.push(surface); this.#spareBytes += bytesOf(surface); }
    this.#thin();
  }

  /** Says how large the pictures are that are drawn now. That decides how much is kept for the next one. */
  expect(width: number, height: number) { this.#room = Math.max(LEAST_ROOM, SPARE_FRAMES * width * height * 8); this.#thin(); }
  /** Moving layers leave a trail of odd sizes. Those that were not wanted for the longest time go first. */
  #thin(room = this.#room) {
    while (this.#spareBytes > room && this.#spare.length) {
      const old = this.#spare.shift()!;
      this.#spareBytes -= bytesOf(old);
      this.gl.deleteTexture(old.texture);
      this.gl.deleteFramebuffer(old.frame);
    }
  }
  /** Gives back everything that nobody uses. */
  rest() { this.#thin(0); }
  /** How many bytes are kept in spare pictures. */
  get spare(): number { return this.#spareBytes; }

  clear(surface: Surface, color: ArrayLike<number> = [0, 0, 0, 0]) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, surface.frame);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(color[0]!, color[1]!, color[2]!, color[3]!);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  #sampling(mips: boolean, repeat = false) {
    const { gl } = this;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  }

  /** A texture from a canvas or picture. Masks keep red and green as coverage, and only red when they have no outline; pictures become premultiplied linear light. */
  upload(source: TexImageSource, width: number, height: number, kind: 'fill' | 'mask' | 'picture'): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (kind !== 'picture') {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      if (kind === 'fill') gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, source); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, source);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      this.#sampling(true);
      return texture;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.#sampling(false);
    // Multiply by alpha in linear light before any smoothing, so that edges keep their colour.
    const ready = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, ready);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.SRGB8_ALPHA8, width, height);
    const frame = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ready, 0);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, width, height);
    this.#cover('in vec2 v; out vec4 o; uniform sampler2D uTex; void main() { vec4 c = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0); o = vec4(c.rgb * c.a, c.a); }', { uTex: texture });
    gl.deleteFramebuffer(frame);
    gl.deleteTexture(texture);
    gl.bindTexture(gl.TEXTURE_2D, ready);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.#sampling(true);
    return ready;
  }

  /** Puts something else into a few places of a mask. */
  patch(texture: WebGLTexture, places: Iterable<{ source: TexImageSource; x: number; y: number }>, kind: 'fill' | 'mask') {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (const { source, x, y } of places) gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, kind === 'fill' ? gl.RED : gl.RG, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** The same for a page as a browser draws it: its colours are already multiplied by alpha, but not as light. */
  sheet(source: ImageBitmap, width: number, height: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.#sampling(false);
    const ready = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, ready);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.SRGB8_ALPHA8, width, height);
    const frame = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ready, 0);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, width, height);
    this.#cover(`out vec4 o; uniform sampler2D uTex;
void main() {
  vec4 c = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0);
  vec3 ink = c.a > 0.0 ? min(c.rgb / c.a, 1.0) : vec3(0.0);
  o = vec4(mix(ink / 12.92, pow((ink + 0.055) / 1.055, vec3(2.4)), step(0.04045, ink)) * c.a, c.a);
}`, { uTex: texture });
    gl.deleteFramebuffer(frame);
    gl.deleteTexture(texture);
    gl.bindTexture(gl.TEXTURE_2D, ready);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.#sampling(true);
    return ready;
  }

  /** The same for a picture with more steps than a screen has: ten bits a colour, or sixteen with alpha. It keeps them all. */
  fine(bytes: ArrayBuffer, width: number, height: number, alpha: boolean): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (alpha) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16UI, width, height, 0, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, new Uint16Array(bytes));
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB10_A2, width, height, 0, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, new Uint32Array(bytes));
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
    const ready = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, ready);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.RGBA16F, width, height);
    const frame = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ready, 0);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, width, height);
    this.#cover(`out vec4 o; uniform highp ${alpha ? 'u' : ''}sampler2D uTex;
void main() {
  vec4 c = vec4(texelFetch(uTex, ivec2(gl_FragCoord.xy), 0))${alpha ? ' / 65535.0' : ''};
  vec3 light = mix(c.rgb / 12.92, pow((c.rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, c.rgb));
  o = ${alpha ? 'vec4(light * c.a, c.a)' : 'vec4(light, 1.0)'};
}`, { uTex: texture });
    gl.deleteFramebuffer(frame);
    gl.deleteTexture(texture);
    gl.bindTexture(gl.TEXTURE_2D, ready);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.#sampling(true);
    return ready;
  }

  /** Numbers for a shader to look up, four to a texel. */
  table(numbers: Float32Array, width: number, height: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, numbers);
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    return texture;
  }

  #cover(fragment: string, uniforms: Record<string, Uniform>) {
    const { gl } = this;
    this.use(this.program(fragment), uniforms);
    gl.bindVertexArray(this.#empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Runs a fragment shader over a whole surface, or over the canvas when it is null. */
  pass(fragment: string, uniforms: Record<string, Uniform>, onto: Surface | null, area?: [x: number, y: number, width: number, height: number]) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, onto?.frame ?? null);
    const [x, y, width, height] = area ?? [0, 0, onto?.width ?? gl.drawingBufferWidth, onto?.height ?? gl.drawingBufferHeight];
    gl.viewport(x, y, width, height);
    this.#cover(fragment, uniforms);
  }

  blend(mode: 'none' | 'over' | 'add') {
    const { gl } = this;
    if (mode === 'none') { gl.disable(gl.BLEND); return; }
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    if (mode === 'over') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.ONE, gl.ONE);
  }

  /** Copies an area of one surface into another at the same scale. */
  copy(from: Surface, fromX: number, fromY: number, onto: Surface, toX: number, toY: number, width: number, height: number) {
    const { gl } = this;
    const [x0, y0] = [Math.max(0, -fromX, -toX), Math.max(0, -fromY, -toY)];
    const [w, h] = [Math.min(width, from.width - fromX, onto.width - toX), Math.min(height, from.height - fromY, onto.height - toY)];
    if (w <= x0 || h <= y0) return;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.frame);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, onto.frame);
    gl.blitFramebuffer(fromX + x0, fromY + y0, fromX + w, fromY + h, toX + x0, toY + y0, toX + w, toY + h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
}
