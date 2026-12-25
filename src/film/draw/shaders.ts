import { FULL, STEPS } from '../curve.ts';

/** What runs on the graphics card. Colours are linear light with premultiplied alpha; row 0 is the top. */
export const MAX_STOPS = 8;
/** Colours that a cycle can have. */
export const MOST_COLORS = 64;

const COLOR = `
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
vec3 encode(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 decode(vec3 c) { c = max(c, 0.0); return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 cbrt3(vec3 v) { return sign(v) * pow(abs(v), vec3(1.0 / 3.0)); }
vec3 toLab(vec3 c) {
  vec3 l = cbrt3(vec3(dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)), dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)), dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005))));
  return vec3(dot(l, vec3(0.2104542553, 0.7936177850, -0.0040720468)), dot(l, vec3(1.9779984951, -2.4285922050, 0.4505937099)), dot(l, vec3(0.0259040371, 0.7827717662, -0.8086757660)));
}
vec3 fromLab(vec3 c) {
  vec3 l = vec3(c.x + 0.3963377774 * c.y + 0.2158037573 * c.z, c.x - 0.1055613458 * c.y - 0.0638541728 * c.z, c.x - 0.0894841775 * c.y - 1.2914855480 * c.z);
  l = l * l * l;
  return vec3(dot(l, vec3(4.0767416621, -3.3077115913, 0.2309699292)), dot(l, vec3(-1.2684380046, 2.6097574011, -0.3413193965)), dot(l, vec3(-0.0041960863, -0.7034186147, 1.7076147010)));
}
`;

export const NOISE = `
uint hash1(uvec3 p) { p = p * uvec3(1597334673u, 3812015801u, 2798796415u); uint h = p.x ^ p.y ^ p.z; h ^= h >> 15; h *= 2246822519u; h ^= h >> 13; h *= 3266489917u; return h ^ (h >> 16); }
float rand(vec3 p) { return float(hash1(uvec3(ivec3(floor(p)) + 1000000))) / 4294967295.0; }
float noise(vec3 p) {
  vec3 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(mix(rand(i), rand(i + vec3(1, 0, 0)), u.x), mix(rand(i + vec3(0, 1, 0)), rand(i + vec3(1, 1, 0)), u.x), u.y),
    mix(mix(rand(i + vec3(0, 0, 1)), rand(i + vec3(1, 0, 1)), u.x), mix(rand(i + vec3(0, 1, 1)), rand(i + vec3(1, 1, 1)), u.x), u.y), u.z);
}
float fbm(vec3 p, int octaves) { float sum = 0.0, size = 0.5, all = 0.0; for (int i = 0; i < 6; i++) { if (i >= octaves) break; sum += noise(p) * size; all += size; size *= 0.5; p = p * 2.03 + 17.1; } return sum / all; }
`;

/** Every flat thing: text and paths from masks, pictures, exact rectangles and ellipses. One instance for each part. */
export const LEAF_VERTEX = `
layout(location = 0) in vec4 aRect;
layout(location = 1) in vec4 aUv;
layout(location = 2) in vec3 aH0;
layout(location = 3) in vec3 aH1;
layout(location = 4) in vec3 aH2;
layout(location = 5) in vec4 aLook;
layout(location = 6) in vec3 aTint;
layout(location = 7) in vec3 aC0;
layout(location = 8) in vec3 aC1;
layout(location = 9) in vec3 aC2;
layout(location = 10) in vec4 aClip;
uniform vec4 uView;
out vec2 vP;
out vec2 vUv;
out vec3 vIn;
flat out vec4 vLook;
flat out vec3 vTint;
flat out vec4 vClip;
void main() {
  vec2 p = mix(aRect.xy, aRect.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  vec3 q = aH0 * p.x + aH1 * p.y + aH2;
  vP = p;
  vUv = aUv.xy + p * aUv.zw;
  vIn = aC0 * p.x + aC1 * p.y + aC2;
  vLook = aLook;
  vTint = aTint;
  vClip = aClip;
  gl_Position = vec4((q.xy - uView.xy * q.z) * 2.0 / uView.zw - q.z, 0.0, q.z);
}`;
export const INSTANCE = 37;
export const LAYOUT: Array<[location: number, size: number]> = [[0, 4], [1, 4], [2, 3], [3, 3], [4, 3], [5, 4], [6, 3], [7, 3], [8, 3], [9, 3], [10, 4]];

export const LEAF = `
in vec2 vP;
in vec2 vUv;
in vec3 vIn;
flat in vec4 vLook; // opacity, blur in texels, tint, clipped
flat in vec3 vTint;
flat in vec4 vClip;
out vec4 o;
uniform int uKind; // 0 mask, 1 picture, 2 rectangle, 3 ellipse
uniform sampler2D uTex, uNext;
uniform float uMix; // how much of the picture after this one
uniform vec4 uBox;
uniform vec2 uHalf;
uniform float uRadius;
uniform float uLine;
uniform bool uFillOnTop;
uniform int uFillKind, uFillCount, uLineKind, uLineCount;
uniform vec4 uFill, uFillGeom, uStroke, uLineGeom;
uniform float uFillAt[${MAX_STOPS}], uLineAt[${MAX_STOPS}];
uniform vec4 uFillStops[${MAX_STOPS}], uLineStops[${MAX_STOPS}];
uniform vec3 uBoil; // amount, size, seed
uniform vec4 uEdge; // what of the picture may be read, when it lies beside others
uniform bool uCoded; // it is drawn on a page, where colours are mixed as a browser does it
${COLOR}${NOISE}
vec4 stops(float t, int count, float at[${MAX_STOPS}], vec4 color[${MAX_STOPS}]) {
  vec4 c = color[0];
  for (int i = 1; i < ${MAX_STOPS}; i++) { if (i >= count) break; c = mix(c, color[i], clamp((t - at[i - 1]) / max(at[i] - at[i - 1], 1e-5), 0.0, 1.0)); }
  return vec4(max(fromLab(c.rgb), 0.0), c.a);
}
float along(int kind, vec4 geom) {
  vec2 size = uBox.zw - uBox.xy, d = vP - (uBox.xy + size * geom.yz);
  if (kind == 1) { vec2 way = vec2(cos(geom.x), sin(geom.x)); return dot(d, way) / max(dot(abs(way), size), 1e-5) + 0.5; }
  if (kind == 2) return length(d) / max(geom.w * max(size.x, size.y), 1e-5);
  return fract((atan(d.y, d.x) - geom.x) / 6.28318530718);
}
vec4 fill() { vec4 c = uFillKind == 0 ? uFill : stops(along(uFillKind, uFillGeom), uFillCount, uFillAt, uFillStops); return vec4(c.rgb * c.a, c.a); }
vec4 stroke() { vec4 c = uLineKind == 0 ? uStroke : stops(along(uLineKind, uLineGeom), uLineCount, uLineAt, uLineStops); return vec4(c.rgb * c.a, c.a); }

vec2 mask(vec2 uv) {
  if (vLook.y > 0.05) {
    // Soft parts read a wide bell of the mask, from a smaller version of it when the bell is large.
    // The bell is never smaller than the pixel, or thin strokes would fall between the points it reads.
    vec2 size = vec2(textureSize(uTex, 0)), texel = 1.0 / size;
    float foot = 0.35 * max(length(dFdx(uv) * size), length(dFdy(uv) * size)), soft = sqrt(vLook.y * vLook.y + foot * foot);
    float level = max(0.0, log2(soft * 0.55));
    vec2 sum = vec2(0.0); float all = 0.0;
    for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) { vec2 d = vec2(x, y) * 0.8; float w = exp(-0.5 * dot(d, d)); sum += w * textureLod(uTex, uv + d * soft * texel, level).rg; all += w; }
    return sum / all;
  }
  vec2 a = dFdx(uv), b = dFdy(uv);
  vec2 sum = texture(uTex, uv + a * 0.125 + b * 0.375, -1.5).rg + texture(uTex, uv - a * 0.125 - b * 0.375, -1.5).rg + texture(uTex, uv + a * 0.375 - b * 0.125, -1.5).rg + texture(uTex, uv - a * 0.375 + b * 0.125, -1.5).rg;
  return sum * 0.25;
}
/** A soft part of a picture. Of what lies around it nothing may shine in. */
vec4 softly(vec2 uv) {
  vec2 size = vec2(textureSize(uTex, 0)), texel = 1.0 / size;
  float foot = 0.35 * max(length(dFdx(uv) * size), length(dFdy(uv) * size)), soft = sqrt(vLook.y * vLook.y + foot * foot);
  float level = max(0.0, log2(soft * 0.55));
  bool bound = vLook.w < 0.5 && vClip.z > vClip.x;
  vec4 sum = vec4(0.0); float all = 0.0;
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
    vec2 d = vec2(x, y) * 0.8, at = uv + d * soft * texel;
    float w = exp(-0.5 * dot(d, d));
    all += w;
    if (bound && (at.x < vClip.x || at.y < vClip.y || at.x > vClip.z || at.y > vClip.w)) continue;
    sum += w * textureLod(uTex, uEdge.z > uEdge.x ? clamp(at, uEdge.xy, uEdge.zw) : at, level);
  }
  return sum / all;
}
float edge(float d) { float w = length(vec2(dFdx(d), dFdy(d))); return clamp(0.5 - d / max(w, 1e-6), 0.0, 1.0); }
float roundBox(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r; }
/** How much of a pixel a sharp rectangle covers, right even when it is thinner than the pixel. */
float sharpBox(vec2 p, vec2 h) {
  vec2 w = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), 1e-6);
  vec2 c = clamp((min(p + w * 0.5, h) - max(p - w * 0.5, -h)) / w, 0.0, 1.0);
  return c.x * c.y;
}
float ellipse(vec2 p, vec2 r) { float a = length(p / r), b = length(p / (r * r)); return b > 0.0 ? a * (a - 1.0) / b : -min(r.x, r.y); }

void main() {
  vec4 c;
  if (uKind == 1) {
    vec2 uv = vUv;
    if (uBoil.x > 0.0) uv += (vec2(fbm(vec3(vP / uBoil.y, uBoil.z), 2), fbm(vec3(vP / uBoil.y + 40.0, uBoil.z), 2)) - 0.5) * 2.0 * uBoil.x / (uBox.zw - uBox.xy);
    if (uEdge.z > uEdge.x) uv = clamp(uv, uEdge.xy, uEdge.zw);
    c = vLook.y > 0.05 ? softly(uv) : texture(uTex, uv, -0.5);
    if (uMix > 0.0) c = mix(c, texture(uNext, uv, -0.5), uMix);
    vec2 mid = (uBox.xy + uBox.zw) * 0.5;
    c *= uRadius > 0.0 ? min(edge(roundBox(vP - mid, uHalf, uRadius)), sharpBox(vP - mid, uHalf)) : sharpBox(vP - mid, uHalf);
  } else {
    float inside, line = 0.0;
    if (uKind == 0) { vec2 m = mask(vUv); inside = m.r; line = m.g; }
    else {
      // The straight box around it keeps shapes that are squeezed to nothing from smearing over the frame.
      float d = uKind == 2 ? roundBox(vP, uHalf, uRadius) : ellipse(vP, uHalf), box = sharpBox(vP, uHalf);
      inside = uKind == 2 && uRadius <= 0.0 ? box : min(edge(d), box);
      if (uLine > 0.0) line = min(edge(abs(d) - uLine * 0.5), sharpBox(vP, uHalf + uLine * 0.5));
    }
    vec4 f = fill() * inside, s = line > 0.0 ? stroke() * line : vec4(0.0);
    c = uFillOnTop ? f + s * (1.0 - f.a) : s + f * (1.0 - s.a);
  }
  if (vLook.z > 0.0) c.rgb = mix(c.rgb, vTint * c.a, vLook.z);
  if (vLook.w > 0.5) { vec2 q = vIn.xy / vIn.z, mid = (vClip.xy + vClip.zw) * 0.5; c *= sharpBox(q - mid, (vClip.zw - vClip.xy) * 0.5); }
  o = c * vLook.x;
  if (uCoded && o.a > 0.0) o.rgb = encode(o.rgb / o.a) * o.a;
}`;

/** From the colours of a page, mixed as a browser does it, back to light. And the other way. */
export const RECODE = `in vec2 v; out vec4 o; uniform sampler2D uSrc; uniform bool uCode;
${COLOR}
/** A page's colours have 256 levels. What lost a hair on the way there and back gets it again. */
vec3 level(vec3 c) { vec3 n = c * 255.0, whole = floor(n + 0.5); return mix(n, whole, step(abs(n - whole), vec3(0.2))) / 255.0; }
void main() { o = texelFetch(uSrc, ivec2(v * vec2(textureSize(uSrc, 0))), 0); if (o.a > 0.0) o.rgb = (uCode ? encode(o.rgb / o.a) : decode(level(o.rgb / o.a))) * o.a; }`;

/** Puts one picture on another. Modes that need to see what is behind get it as uBack. */
export const COMPOSITE = `
in vec2 v;
out vec4 o;
uniform sampler2D uSrc, uBack, uMatte;
uniform float uOpacity;
uniform int uMode, uMatteBy;
uniform vec4 uTint;
uniform bool uReplace;
uniform bool uCoded; // what is behind is a page
${COLOR}
vec4 coded(vec4 c) { return c.a > 0.0 ? vec4(encode(c.rgb / c.a) * c.a, c.a) : c; }
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 clipColor(vec3 c) { float l = lum(c), n = min(c.r, min(c.g, c.b)), x = max(c.r, max(c.g, c.b)); if (n < 0.0) c = l + (c - l) * l / max(l - n, 1e-5); if (x > 1.0) c = l + (c - l) * (1.0 - l) / max(x - l, 1e-5); return c; }
vec3 setLum(vec3 c, float l) { return clipColor(c + l - lum(c)); }
vec3 hard(vec3 b, vec3 s) { return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, s)); }
vec3 mixed(vec3 b, vec3 s) {
  if (uMode == 3) return b * s;
  b = clamp(encode(b), 0.0, 1.0); s = clamp(encode(s), 0.0, 1.0);
  vec3 r = s;
  if (uMode == 2) r = 1.0 - (1.0 - b) * (1.0 - s);
  else if (uMode == 4) r = hard(s, b);
  else if (uMode == 5) { vec3 d = mix(((16.0 * b - 12.0) * b + 4.0) * b, sqrt(b), step(0.25, b)); r = mix(b - (1.0 - 2.0 * s) * b * (1.0 - b), b + (2.0 * s - 1.0) * (d - b), step(0.5, s)); }
  else if (uMode == 6) r = hard(b, s);
  else if (uMode == 7) r = max(b, s);
  else if (uMode == 8) r = min(b, s);
  else if (uMode == 9) r = abs(b - s);
  else if (uMode == 10) r = setLum(s, lum(b));
  else if (uMode == 11) r = setLum(b, lum(s));
  return decode(r);
}
void main() {
  vec4 s = texture(uSrc, v);
  if (uTint.a > 0.0) s.rgb = mix(s.rgb, uTint.rgb * s.a, uTint.a);
  float k = uOpacity;
  if (uMatteBy > 0) {
    vec4 m = texture(uMatte, v);
    float a = uMatteBy == 1 || uMatteBy == 3 ? m.a : dot(encode(m.rgb), LUMA);
    k *= clamp(uMatteBy > 2 ? 1.0 - a : a, 0.0, 1.0);
  }
  if (uReplace) { vec4 b = texture(uBack, v); o = mix(b, uCoded ? coded(s) : s, k); return; }
  s *= k;
  if (uMode < 2) { o = uCoded ? coded(s) : s; return; }
  vec4 b = texture(uBack, v);
  if (uCoded && b.a > 0.0) b.rgb = decode(b.rgb / b.a) * b.a;
  vec3 cs = s.a > 0.0 ? s.rgb / s.a : vec3(0.0), cb = b.a > 0.0 ? b.rgb / b.a : vec3(0.0);
  o = vec4(s.a * (1.0 - b.a) * cs + s.a * b.a * mixed(cb, cs) + (1.0 - s.a) * b.rgb, s.a + b.a * (1.0 - s.a));
  if (uCoded) o = coded(o);
}`;

/** Keeps what lies inside the layer's box, with rounded corners. */
export const BOX = `
in vec2 v; out vec4 o;
uniform sampler2D uSrc; uniform vec4 uArea, uBox; uniform mat3 uInv; uniform float uRadius;
void main() {
  vec3 q = uInv * vec3(uArea.xy + v * uArea.zw, 1.0);
  vec2 h = (uBox.zw - uBox.xy) * 0.5, d2 = abs(q.xy / q.z - (uBox.xy + uBox.zw) * 0.5) - h + uRadius;
  float d = min(max(d2.x, d2.y), 0.0) + length(max(d2, 0.0)) - uRadius;
  o = texture(uSrc, v) * clamp(0.5 - d / max(length(vec2(dFdx(d), dFdy(d))), 1e-6), 0.0, 1.0);
}`;

/** Half the size, each pixel the mean of four. */
export const HALF = 'in vec2 v; out vec4 o; uniform sampler2D uSrc; void main() { o = texture(uSrc, gl_FragCoord.xy * 2.0 / vec2(textureSize(uSrc, 0))); }';

export const BELL = `
in vec2 v; out vec4 o;
uniform sampler2D uSrc; uniform vec2 uStep; uniform float uSigma;
void main() {
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(uSrc, 0)), px = uStep / vec2(textureSize(uSrc, 0));
  vec4 sum = texture(uSrc, uv); float all = 1.0;
  int reach = int(ceil(uSigma * 3.0));
  for (int i = 1; i <= reach; i += 2) {
    float a = exp(-0.5 * float(i * i) / (uSigma * uSigma)), b = exp(-0.5 * float((i + 1) * (i + 1)) / (uSigma * uSigma)), w = a + b, at = float(i) + b / w;
    sum += (texture(uSrc, uv + px * at) + texture(uSrc, uv - px * at)) * w; all += 2.0 * w;
  }
  o = sum / all;
}`;

/** Back to full size with soft steps, so that a strong blur shows no squares. */
export const GROW = `
in vec2 v; out vec4 o;
uniform sampler2D uSrc; uniform float uFactor;
void main() {
  vec2 size = vec2(textureSize(uSrc, 0)), p = gl_FragCoord.xy / uFactor - 0.5, f = fract(p); p -= f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3, h0 = (p - 0.5 + w1 / g0) / size, h1 = (p + 1.5 + w3 / g1) / size;
  o = g0.y * (g0.x * texture(uSrc, h0) + g1.x * texture(uSrc, vec2(h1.x, h0.y))) + g1.y * (g0.x * texture(uSrc, vec2(h0.x, h1.y)) + g1.x * texture(uSrc, h1));
}`;

/** What every effect can use: the drawn layer, and where each pixel lies in the layer. */
const EFFECT = `
in vec2 v; out vec4 o;
uniform sampler2D uSrc;
uniform vec4 uArea; // x, y, width and height of this picture in the frame
uniform mat3 uFwd, uInv; // layer to frame, and back
uniform vec4 uBox;
uniform float uScale, uTime, uFrame;
vec2 here() { return uArea.xy + v * uArea.zw; }
vec2 local() { vec3 q = uInv * vec3(here(), 1.0); return q.xy / q.z; }
vec4 at(vec2 p) { vec3 q = uFwd * vec3(p, 1.0); return texture(uSrc, (q.xy / q.z - uArea.xy) / uArea.zw); }
vec2 way(float degrees) { float a = radians(degrees); return vec2(cos(a), sin(a)); }
${COLOR}${NOISE}`;

export const EFFECT_CODE: Record<string, string> = {
  streak: `${EFFECT}uniform float length_, angle, uPass; void main() { vec2 p = local(), d = way(angle) * length_ * (uPass < 0.5 ? 1.0 : 0.0625); vec4 sum = vec4(0.0); float all = 0.0; for (int i = 0; i < 16; i++) { float u = (float(i) + 0.5) / 16.0 - 0.5, w = uPass < 0.5 ? smoothstep(0.56, 0.2, abs(u)) : 1.0; sum += at(p + d * u) * w; all += w; } o = sum / all; }`,
  rush: `${EFFECT}uniform float amount, x, y, uPass; void main() { vec2 p = local(), c = vec2(x, y); float k = amount * (uPass < 0.5 ? 1.0 : 0.0625); vec4 sum = vec4(0.0); for (int i = 0; i < 16; i++) sum += at(mix(p, c, k * (float(i) + 0.5) / 16.0)); o = sum / 16.0; }`,
  bright: `${EFFECT}uniform float threshold; void main() { vec4 c = texture(uSrc, v); float l = dot(encode(c.a > 0.0 ? c.rgb / c.a : vec3(0.0)), LUMA); o = c * (threshold <= 0.0 ? 1.0 : smoothstep(threshold, min(1.0, threshold + 0.15), l)); }`,
  glow: `${EFFECT}uniform sampler2D uSoft, uWide; uniform float strength; uniform vec3 color; void main() { vec4 c = texture(uSrc, v); o = c + vec4((texture(uSoft, v).rgb * 0.6 + texture(uWide, v).rgb * 0.4) * color * strength, 0.0); }`,
  shadow: `${EFFECT}uniform sampler2D uSoft; uniform float x, y, opacity; uniform vec3 color; void main() { vec2 p = local() - vec2(x, y); vec3 q = uFwd * vec3(p, 1.0); vec4 c = texture(uSrc, v); float a = texture(uSoft, (q.xy / q.z - uArea.xy) / uArea.zw).a * opacity; o = c + vec4(color * a, a) * (1.0 - c.a); }`,
  outline: `${EFFECT}uniform float width; uniform vec3 color; void main() { vec4 c = texture(uSrc, v); vec2 px = width * uScale / uArea.zw; float a = c.a; for (int r = 1; r <= 3; r++) for (int i = 0; i < 48; i++) { float t = (float(i) + float(r) * 0.33) * 0.1308996939; a = max(a, texture(uSrc, v + vec2(cos(t), sin(t)) * px * (float(r) / 3.0)).a); } o = c + vec4(color * a, a) * (1.0 - c.a); }`,
  fill: `${EFFECT}uniform vec3 color; uniform float amount; void main() { vec4 c = texture(uSrc, v); o = vec4(mix(c.rgb, color * c.a, amount), c.a); }`,
  duotone: `${EFFECT}uniform vec3 dark, light; uniform float amount; void main() { vec4 c = texture(uSrc, v); float l = c.a > 0.0 ? clamp(toLab(c.rgb / c.a).x, 0.0, 1.0) : 0.0; o = vec4(mix(c.rgb, max(fromLab(mix(toLab(dark), toLab(light), l)), 0.0) * c.a, amount), c.a); }`,
  grain: `${EFFECT}uniform float amount, size, color;
    vec3 speck(vec2 p) { vec3 n = vec3(0.0); for (int i = 0; i < 3; i++) n[i] = (noise(vec3(p, uFrame * 1.7 + float(i) * 57.0)) + noise(vec3(p * 1.93 + 31.0, uFrame * 2.3 + float(i) * 91.0)) - 1.0) * 1.6; return n; }
    void main() { vec4 c = texture(uSrc, v); vec3 e = encode(c.a > 0.0 ? c.rgb / c.a : vec3(0.0)); vec3 n = speck(here() / max(size * uScale, 0.35)); n = mix(vec3(n.x), n, color); float l = dot(e, LUMA); float w = 0.35 + 0.65 * smoothstep(0.0, 0.35, l) * (1.0 - 0.6 * smoothstep(0.6, 1.0, l)); o = vec4(decode(e + n * amount * w) * c.a, c.a); }`,
  vignette: `${EFFECT}uniform float amount, size, softness; void main() { vec4 c = texture(uSrc, v); vec2 h = (uBox.zw - uBox.xy) * 0.5; float r = length((local() - (uBox.xy + uBox.zw) * 0.5) / h) / 1.41421356; float f = 1.0 - amount * smoothstep(size - softness * 0.5, size + softness * 0.5 + 1e-3, r); o = vec4(c.rgb * f * f, c.a); }`,
  warp: `${EFFECT}uniform float amount, size, speed, detail; void main() { vec2 p = local(); vec3 q = vec3(p / size, uTime * speed); vec2 d = vec2(fbm(q, int(detail)), fbm(q + vec3(43.7, 17.3, 9.1), int(detail))) - 0.5; o = at(p + d * 2.0 * amount); }`,
  wave: `${EFFECT}uniform float amount, length_, speed, angle; void main() { vec2 p = local(), d = way(angle); o = at(p + vec2(-d.y, d.x) * sin((dot(p, d) / length_ - uTime * speed) * 6.28318530718) * amount); }`,
  split: `${EFFECT}uniform float amount, angle; void main() { vec2 p = local(), d = way(angle) * amount; vec4 a = at(p - d), b = at(p), c = at(p + d); o = vec4(a.r, b.g, c.b, max(b.a, max(a.a, c.a))); }`,
  lens: `${EFFECT}uniform float amount; void main() { vec2 c = (uBox.xy + uBox.zw) * 0.5, h = (uBox.zw - uBox.xy) * 0.5, p = local() - c; float r = length(p) / length(h); o = at(c + p * (amount >= 0.0 ? mix(1.0 - amount * 0.5, 1.0, r * r) : 1.0 - amount * r * r) ); }`,
  pixels: `${EFFECT}uniform float size; void main() { vec2 p = (floor(local() / size) + 0.5) * size; vec4 sum = vec4(0.0); for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) sum += at(p + (vec2(x, y) - 1.5) * size * 0.25); o = sum / 16.0; }`,
  cycle: `${EFFECT}uniform vec3 uFrom[${MOST_COLORS}]; uniform vec4 uInto[${MOST_COLORS}], uPaper; uniform int uCount, uBy, uMark; uniform bool uBack, uInk, uFull; uniform float uPhase, uFade, uRepeat, uAngle, uLength, uRough, uNear, uSize, uOwn, uScreen, uSwell, uDither;
    float bayer(ivec2 c) { int x = c.x ^ c.y; return (float((x & 1) << 3 | (c.y & 1) << 2 | (x & 2) | (c.y & 2) >> 1) + 0.5) / 16.0; }
    int slot(float i) { int all = uBack ? max(2 * uCount - 2, 1) : uCount, k = int(mod(i, float(all))); return k < uCount ? k : (all - k) % uCount; }
    float high(int k) { float s = float(k) / float(max(uCount - 1, 1)); return uCount < 2 ? 1.0 : uBack ? s : 1.0 - abs(2.0 * s - 1.0); }
    vec3 between(vec3 a, vec3 b, float t) { return max(fromLab(mix(toLab(a), toLab(b), t)), 0.0); }
    vec4 pixel(vec2 p) { vec3 q = uFwd * vec3(p, 1.0); return texelFetch(uSrc, clamp(ivec2(floor(q.xy / q.z - uArea.xy)), ivec2(0), textureSize(uSrc, 0) - 1), 0); }
    bool cells, printed; mat2 turned; vec2 mid, reach;
    /** What one cell is printed with: its colour, how large its mark is, and whether there is anything in it. */
    void cellAt(vec2 id, out vec4 ink, out float grow, out float a) {
      vec4 here_ = texture(uSrc, v), c = here_; vec2 p = local(); ivec2 cell = ivec2(cells ? id : floor(here()));
      if (cells) {
        // A layer that fills its box is not empty beyond it, so the cells along its border are whole.
        vec2 inside = uFull ? max(reach - 0.5 / uScale, 0.0) : vec2(1e9);
        p = turned * ((id + 0.5) * uSize);
        if (uBy == 1 || uBy == 5) c = pixel(mid + clamp(p - mid, -inside, inside));
        else { c = vec4(0.0); for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) c += at(mid + clamp(p + turned * ((vec2(x, y) - 1.5) * uSize * 0.25) - mid, -inside, inside)); c /= 16.0; }
      }
      float even = bayer(cell & 3), n = float(uCount);
      a = !cells ? c.a : printed && uPaper.a > 0.0 ? here_.a : step(mix(0.5, even, uDither), c.a);
      if (c.a < 1e-3) c = here_;
      vec3 own = c.a > 0.0 ? c.rgb / c.a : vec3(0.0), lab = toLab(own); float light = clamp(lab.x, 0.0, 1.0), off = (even - 0.5) * uDither, pos = 0.0; bool still_ = false;
      if (uBy == 0) pos = clamp(floor(light * uRepeat * n + off), 0.0, max(ceil(uRepeat * n) - 1.0, 0.0));
      else if (uBy == 1) { float best = 1e9; for (int i = 0; i < uCount; i++) { float d = distance(lab, uFrom[i]); if (d < best) { best = d; pos = float(i); } } still_ = best > uNear + 0.004; }
      else if (uBy == 5) { still_ = own.g + own.b > 1e-4; pos = floor(own.r * uRepeat * n); }
      else {
        vec2 m = p - mid; float along = uBy == 2 ? dot(m, way(uAngle)) / uLength : uBy == 3 ? length(m) / uLength : atan(m.y, m.x) / 6.28318530718 * max(1.0, floor(uRepeat + 0.5));
        pos = floor((along + (fbm(vec3(m / uLength * 2.0, 7.0), 4) - 0.5) * 3.0 * uRough) * n + off);
      }
      float turns = floor(uPhase), f = uFade > 0.0 ? clamp((uPhase - turns - 1.0 + uFade) / uFade, 0.0, 1.0) : 0.0; int k = slot(pos - turns), next = slot(pos - turns - 1.0);
      ink = vec4(own, 1.0);
      if (!still_) {
        ink = uInto[k]; vec4 b = uInto[next];
        // What fades in from nothing has its own colour from the start.
        if (f > 0.0 && k != next) ink = vec4(between(ink.a > 0.0 ? ink.rgb : b.rgb, b.a > 0.0 ? b.rgb : ink.rgb, f), mix(ink.a, b.a, f));
        if (uOwn > 0.0 && uBy != 5) ink.rgb = between(ink.rgb, own, uOwn);
      }
      if (still_ || uBy == 5) light = clamp(toLab(ink.rgb).x, 0.0, 1.0);
      grow = mix(uInk ? 1.0 - light : light, mix(high(k), high(next), f), still_ ? 0.0 : uSwell);
    }
    /** How far a point lies outside a mark, in cells. */
    float outside(vec2 q, float grow) {
      vec2 e = abs(q); if (grow <= 0.004) return 1.0;
      if (uMark == 1) return length(q) - sqrt(grow) * 0.72;
      if (uMark == 2) return (e.x + e.y - sqrt(grow)) * 0.70710678;
      if (uMark == 3) return e.y - grow * 0.5;
      if (uMark == 4) return abs(length(q) - 0.3) - grow * 0.2;
      return min(max(e.x - 0.46, e.y - grow * 0.4), max(e.y - 0.46, e.x - grow * 0.4));
    }
    vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }
    vec4 marked(vec4 ink, float grow, float a, vec2 q) { return vec4(ink.rgb, 1.0) * ink.a * a * clamp(0.5 - outside(q, grow) * uSize * uScale, 0.0, 1.0); }
    void main() {
      cells = uSize > 0.0; printed = cells && uMark > 0; mid = (uBox.xy + uBox.zw) * 0.5; reach = (uBox.zw - uBox.xy) * 0.5;
      vec2 w = way(uScreen), p = local(), id = vec2(0.0), q = vec2(0.0); turned = mat2(w.x, w.y, -w.y, w.x);
      float edge = 1.0, grow, a; vec4 ink;
      if (cells) { vec2 g = p * turned / uSize, cut = clamp((reach - abs(p - mid)) * uScale + 0.5, 0.0, 1.0); id = floor(g); q = g - id - 0.5; if (uFull) edge = cut.x * cut.y; }
      if (edge <= 0.0) { o = vec4(0.0); return; }
      cellAt(id, ink, grow, a);
      if (!printed) { o = vec4(ink.rgb, 1.0) * ink.a * a * edge; return; }
      // Large marks reach into the cells beside them, and a line goes on into the next cell without a step.
      vec2 to = vec2(q.x < 0.0 ? -1.0 : 1.0, q.y < 0.0 ? -1.0 : 1.0); vec4 ink2; float grow2, a2; vec4 more = vec4(0.0);
      if (uMark == 3) { cellAt(id + vec2(to.x, 0.0), ink2, grow2, a2); if (a2 > 0.0) grow = mix(grow, grow2, abs(q.x)); }
      else if (uMark < 3) {
        if (abs(q.x) > 0.27) { cellAt(id + vec2(to.x, 0.0), ink2, grow2, a2); more = marked(ink2, grow2, a2, q - vec2(to.x, 0.0)); }
        if (abs(q.y) > 0.27) { cellAt(id + vec2(0.0, to.y), ink2, grow2, a2); more = over(more, marked(ink2, grow2, a2, q - vec2(0.0, to.y))); }
      }
      o = over(marked(ink, grow, a, q), more);
      if (uPaper.a > 0.0) o = over(o, vec4(uPaper.rgb, 1.0) * uPaper.a * texture(uSrc, v).a);
      o *= edge;
    }`,
  dots: `${EFFECT}uniform float size, angle; uniform vec3 color; uniform vec4 paper; void main() { vec2 p = local(), a = way(angle); mat2 turn = mat2(a.x, a.y, -a.y, a.x); vec2 g = p * turn / size, cell = floor(g) + 0.5; float ink = 0.0, soft = 0.7 / (size * uScale); vec4 here_ = texture(uSrc, v); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 mid = cell + vec2(x, y); vec4 c = at(turn * (mid * size)); float l = c.a > 0.0 ? dot(encode(c.rgb / c.a), LUMA) : 1.0; float r = sqrt(clamp(1.0 - l, 0.0, 1.0)) * 0.72 * c.a; ink = max(ink, r <= 0.0 ? 0.0 : 1.0 - smoothstep(r - soft, r + soft, length(g - mid))); } vec4 back = vec4(paper.rgb * paper.a, paper.a) * here_.a; o = vec4(color * ink, ink) + back * (1.0 - ink); }`,
  sweep: `${EFFECT}uniform float progress, angle, width, strength; uniform vec3 color; void main() { vec4 c = texture(uSrc, v); vec2 h = (uBox.zw - uBox.xy) * 0.5, d = way(angle); float reach = dot(abs(d), h) + width, x = dot(local() - (uBox.xy + uBox.zw) * 0.5, d) - mix(-reach, reach, progress); float k = exp(-pow(x / (width * 0.42), 2.0) * 2.0); o = vec4(c.rgb + color * k * strength * c.a, c.a); }`,
  wipe: `${EFFECT}uniform float progress, angle, softness; void main() { vec2 h = (uBox.zw - uBox.xy) * 0.5, d = way(angle); float reach = dot(abs(d), h), x = dot(local() - (uBox.xy + uBox.zw) * 0.5, d), soft = max(softness, 0.75 / uScale); float front = mix(-reach - soft, reach, progress); o = texture(uSrc, v) * (1.0 - smoothstep(front, front + soft, x)); }`,
  dissolve: `${EFFECT}uniform float progress, size, softness, x, y, spread; void main() { vec2 p = local(); vec2 h = (uBox.zw - uBox.xy) * 0.5, c = (uBox.xy + uBox.zw) * 0.5; float n = clamp((fbm(vec3(p / size, 3.0), 4) - 0.22) / 0.56, 0.0, 1.0), far = length(abs(vec2(x, y) - c) + h), r = length(p - vec2(x, y)) / far; float level = mix(n, r * 0.8 + n * 0.2, spread), soft = max(softness, 0.01); float front = mix(-soft, 1.0 + 1e-3, progress); o = texture(uSrc, v) * (1.0 - smoothstep(front, front + soft, level)); }`,
  sharpen: `${EFFECT}uniform float amount; void main() { vec2 px = 1.0 / uArea.zw; vec4 c = texture(uSrc, v), n = (texture(uSrc, v + vec2(px.x, 0)) + texture(uSrc, v - vec2(px.x, 0)) + texture(uSrc, v + vec2(0, px.y)) + texture(uSrc, v - vec2(0, px.y))) * 0.25; o = vec4(clamp(c.rgb + (c.rgb - n.rgb) * amount, vec3(0.0), max(vec3(c.a), c.rgb)), c.a); }`,
  grade: `${EFFECT}uniform vec3 uGains, uShadows, uMidtones, uHighlights, uOverall; uniform float uBlack, uWhite, uContrast, uBalance, uBlend, uSaturation; uniform vec2 uCurve[16]; uniform int uCurveCount; uniform vec3 uBands[8]; uniform bool uUseBands, uLevels, uColours; uniform sampler2D uCurves;
    const float CENTRE[8] = float[8](29.0, 55.0, 105.0, 145.0, 195.0, 264.0, 300.0, 330.0);
    vec4 table(float x, int row) { float p = clamp(x, 0.0, 1.0) * ${STEPS - 1}.0, i = min(floor(p), ${STEPS - 2}.0); return mix(texelFetch(uCurves, ivec2(int(i), row), 0), texelFetch(uCurves, ivec2(int(i) + 1, row), 0), p - i); }
    vec4 circle(float x, int row) { float p = fract(x) * ${STEPS}.0, i = floor(p); return mix(texelFetch(uCurves, ivec2(int(i) % ${STEPS}, row), 0), texelFetch(uCurves, ivec2((int(i) + 1) % ${STEPS}, row), 0), p - i); }
    vec3 graded(vec3 c) {
      c = c * uGains * (uWhite - uBlack) + uBlack;
      float luma = dot(c, LUMA), bent = uContrast == 1.0 ? luma : sign(luma) * 0.18 * pow(abs(luma) / 0.18, uContrast), inside = clamp(bent, 0.0, 1.0), mapped = uCurve[uCurveCount - 1].y;
      for (int i = 1; i < uCurveCount; i++) if (inside <= uCurve[i].x) { mapped = mix(uCurve[i - 1].y, uCurve[i].y, clamp((inside - uCurve[i - 1].x) / max(uCurve[i].x - uCurve[i - 1].x, 1e-6), 0.0, 1.0)); break; }
      mapped += bent - inside;
      c += mapped - luma;
      float w = 0.05 + 0.2 * uBlend, shift = 0.125 * uBalance, mid = smoothstep(0.25 + shift - w, 0.25 + shift + w, mapped), high = smoothstep(0.75 + shift - w, 0.75 + shift + w, mapped);
      c += uOverall + (1.0 - mid) * uShadows + (mid - high) * uMidtones + high * uHighlights;
      if (uLevels) { vec3 e = encode(c), n = min(e, 1.0); c = decode(vec3(table(table(n.r, 0).r, 0).a, table(table(n.g, 0).g, 0).a, table(table(n.b, 0).b, 0).a) + e - n); }
      if (uUseBands || uColours) {
        vec3 lab = toLab(c); float chroma = length(lab.yz), hue = degrees(atan(lab.z, lab.y)), counts = smoothstep(1e-6, 0.01, chroma); vec3 sum = vec3(0.0);
        for (int i = 0; i < 8; i++) { float d = mod(hue - CENTRE[i] + 180.0, 360.0) - 180.0, room = d < 0.0 ? mod(CENTRE[i] - CENTRE[(i + 7) % 8], 360.0) : mod(CENTRE[(i + 1) % 8] - CENTRE[i], 360.0); sum += smoothstep(0.0, 1.0, 1.0 - abs(d) / room) * counts * (uBands[i] - vec3(0.0, 1.0, 0.0)); }
        float strength = 1.0 + sum.y;
        if (uColours) { vec4 by = circle(hue / 360.0, 1); sum.x += by.x * counts; strength *= (1.0 + (by.y - 1.0) * counts) * table(lab.x, 2).x * table(chroma / ${FULL}, 2).y; sum.z += by.z * counts; }
        float a = radians(hue + sum.x); chroma *= strength; c = fromLab(vec3(lab.x + sum.z, chroma * cos(a), chroma * sin(a)));
      }
      return mix(vec3(dot(c, LUMA)), c, uSaturation);
    }
    void main() { vec4 c = texture(uSrc, v); o = vec4(max(graded(c.a > 0.0 ? c.rgb / c.a : vec3(0.0)), 0.0) * c.a, c.a); }`,
  lut: `${EFFECT}uniform sampler3D uCube; uniform float uSize, amount; uniform vec3 uLow, uHigh; uniform bool uLog;
    const mat3 AP1 = mat3(0.6130974024, 0.0701937225, 0.0206155929, 0.3395231462, 0.9163538791, 0.1095697729, 0.0473794514, 0.0134523985, 0.8698146342);
    vec3 cct(vec3 c) { c = AP1 * c; return mix(10.5402377416545 * c + 0.0729055341958355, (log2(max(c, 1e-10)) + 9.72) / 17.52, vec3(greaterThan(c, vec3(0.0078125)))); }
    vec3 cube(ivec3 i) { return texelFetch(uCube, i, 0).rgb; }
    void main() { vec4 c = texture(uSrc, v); vec3 l = c.a > 0.0 ? c.rgb / c.a : vec3(0.0), e = uLog ? cct(l) : encode(l), p = clamp((e - uLow) / (uHigh - uLow), 0.0, 1.0) * (uSize - 1.0); ivec3 i = ivec3(min(floor(p), uSize - 2.0)); vec3 f = p - vec3(i);
      // Four corners of the cell are enough, and keep greys grey.
      ivec3 a = f.r >= f.g ? (f.r >= f.b ? ivec3(1, 0, 0) : ivec3(0, 0, 1)) : (f.g >= f.b ? ivec3(0, 1, 0) : ivec3(0, 0, 1)), b = f.r >= f.g ? (f.g >= f.b ? ivec3(1, 1, 0) : ivec3(1, 0, 1)) : (f.r >= f.b ? ivec3(1, 1, 0) : ivec3(0, 1, 1));
      float x = max(f.r, max(f.g, f.b)), z = min(f.r, min(f.g, f.b)), y = f.r + f.g + f.b - x - z;
      vec3 r = cube(i) * (1.0 - x) + cube(i + a) * (x - y) + cube(i + b) * (y - z) + cube(i + 1) * z;
      o = vec4(mix(c.rgb, decode(r) * c.a, amount), c.a); }`,
};

/** Which pixels have a colour like the one that was picked, in OKLab, where equal steps look equal. */
export const PICK = `${EFFECT}
uniform vec4 pick; uniform float pickHue, pickSat, pickLight, pickSoftness;
float within(float d, float room) { return 1.0 - smoothstep(room * (1.0 - pickSoftness * 0.5), room * (1.0 + pickSoftness) + 1e-3, d); }
void main() {
  vec4 c = texture(uSrc, v); vec3 lab = toLab(c.a > 0.0 ? min(c.rgb / c.a, 1.0) : vec3(0.0)), goal = toLab(pick.rgb);
  float chroma = length(lab.yz), want = length(goal.yz), k = 1.0;
  if (pickHue < 180.0 && want > 0.02) k *= within(abs(mod(degrees(atan(lab.z, lab.y) - atan(goal.z, goal.y)) + 180.0, 360.0) - 180.0), pickHue) * smoothstep(0.004, 0.03, chroma);
  if (pickSat < 1.0) k *= within(abs(chroma - want) / ${FULL}, pickSat);
  if (pickLight < 1.0) k *= within(abs(lab.x - goal.x), pickLight);
  o = vec4(k);
}`;
export const MASKS = ['none', 'ellipse', 'rect', 'line', 'path'];
/** Puts a changed picture and the one before it together again: changed only inside a shape, and only where the colour was picked. */
export const PARTLY = `${EFFECT}
uniform sampler2D uAfter, uPicked, uShape;
uniform int uMask; uniform bool uPick, maskInvert, pickInvert, uShow;
uniform float uMix, maskX, maskY, maskWidth, maskHeight, maskScale, maskRotation, maskSoftness;
void main() {
  vec4 a = texture(uSrc, v), b = texture(uAfter, v); float k = 1.0;
  if (uMask == 4) k = texture(uShape, v).a;
  else if (uMask > 0) {
    float size = max(maskScale, 1e-4), soft = max(maskSoftness, 1.0 / (uScale * size)), d; vec2 x = way(maskRotation), p = local() - vec2(maskX, maskY), q = vec2(dot(p, x), dot(p, vec2(-x.y, x.x))) / size, h = max(vec2(maskWidth, maskHeight) * 0.5, 1e-3);
    if (uMask == 1) { float m = length(q / h), n = length(q / (h * h)); d = n > 0.0 ? m * (m - 1.0) / n : -min(h.x, h.y); }
    else if (uMask == 2) { vec2 e = abs(q) - h; d = min(max(e.x, e.y), 0.0) + length(max(e, 0.0)); }
    else d = q.y;
    k = 1.0 - smoothstep(-soft * 0.5, soft * 0.5, d);
  }
  if (maskInvert && uMask > 0) k = 1.0 - k;
  if (uPick) { float m = clamp(texture(uPicked, v).r, 0.0, 1.0); k *= pickInvert ? 1.0 - m : m; }
  o = uShow ? vec4(mix(vec3(0.18) * a.a, a.rgb, k), a.a) : mix(a, b, k * uMix);
}`;

/** The kinds of transitions, by the number the shader knows them by. */
export const PASSAGE_CODE = ['dissolve', 'dip', 'flash', 'blur', 'wipe', 'iris', 'clock', 'ink', 'push', 'slide', 'reveal', 'zoom', 'whip', 'pixels', 'glitch'];
/**
 * One clip becomes the next. uSrc is the one that goes and uNext the one that comes, each drawn by itself.
 * What they have in common is their box: in it the transition runs, and around it, where only shadows and
 * light spill over, one fades into the other.
 */
export const TRANSITION = `${EFFECT}
uniform sampler2D uNext;
uniform int uType, uSides, uOnly; // uSides: 0 both, 1 only the one that goes, 2 only the one that comes. uOnly: 1 or 2 for the part of one of them
uniform float uShare, uRush, angle, softness, size, count, x, y;
uniform vec3 color;
const float TAU = 6.28318530718;
vec4 old(vec2 p) { return at(p); }
vec4 fresh(vec2 p) { vec3 q = uFwd * vec3(p, 1.0); return texture(uNext, (q.xy / q.z - uArea.xy) / uArea.zw); }
float inside(vec2 p) { vec2 d = clamp(min(p - uBox.xy, uBox.zw - p) * uScale + 0.5, 0.0, 1.0); return d.x * d.y; }
/** Beyond the box its picture goes on as in a mirror. */
vec2 mirror(vec2 p) { vec2 s = uBox.zw - uBox.xy, h = min(vec2(0.75 / uScale), s * 0.5); return clamp(uBox.zw - abs(mod(p - uBox.xy, 2.0 * s) - s), uBox.xy + h, uBox.zw - h); }
float speckle() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 p = local(), s = uBox.zw - uBox.xy, mid = (uBox.xy + uBox.zw) * 0.5, c = mid + vec2(x, y);
  float k = uShare, near = clamp(k, 0.0, 1.0), bump = uSides == 1 ? near : uSides == 2 ? 1.0 - near : 1.0 - abs(2.0 * near - 1.0);
  vec4 a = texture(uSrc, v), b = texture(uNext, v), goes = a * (1.0 - near), comes = b * near;
  vec4 around_a = goes, around_b = comes;
  if (uType == 1) { // dip
    float t = near * 2.0;
    if (uSides == 1) { goes = mix(a, vec4(color * a.a, a.a), near); }
    else if (uSides == 2) { comes = mix(vec4(color * b.a, b.a), b, near); }
    else { goes = t < 1.0 ? mix(a, vec4(color * a.a, a.a), t) : vec4(0.0); comes = t < 1.0 ? vec4(0.0) : mix(vec4(color * b.a, b.a), b, t - 1.0); }
  } else if (uType == 2) { // flash
    float m = uSides == 0 ? smoothstep(0.4, 0.6, near) : uSides == 1 ? smoothstep(0.7, 1.0, near) : smoothstep(0.0, 0.3, near), burn = 1.0 + 7.0 * bump * bump * bump, light = bump * bump * bump;
    goes = vec4(a.rgb * mix(vec3(1.0), color * burn, bump) + color * a.a * light, a.a) * (1.0 - m);
    comes = vec4(b.rgb * mix(vec3(1.0), color * burn, bump) + color * b.a * light, b.a) * m;
  } else if (uType == 3) { // blur: both have been made soft already
    float m = uSides == 0 ? smoothstep(0.2, 0.8, near) : near;
    goes = a * (1.0 - m); comes = b * m;
  } else if (uType == 4) { // wipe
    vec2 d = way(angle); float reach = dot(abs(d), s) * 0.5, u = dot(p - mid, d), many = max(1.0, floor(count + 0.5)), part = 2.0 * reach / many;
    if (many > 1.5) u = mod(u + reach, part) - part * 0.5;
    float soft = clamp(softness, 0.75 / uScale, max(part, 0.75 / uScale)), front = mix(-part * 0.5 - soft, part * 0.5, near), m = 1.0 - smoothstep(front, front + soft, u);
    goes = a * (1.0 - m); comes = b * m;
  } else if (uType == 5) { // iris
    float far = length(abs(c - mid) + s * 0.5), soft = max(softness, 0.75 / uScale), front = mix(-soft, far, near), m = 1.0 - smoothstep(front, front + soft, length(p - c));
    goes = a * (1.0 - m); comes = b * m;
  } else if (uType == 6) { // clock
    vec2 q = p - c; float turn = mod(atan(q.x, -q.y), TAU), soft = min(1.5, max(softness, 1.5 / uScale) / max(length(q), 1e-3)), m = smoothstep(0.0, soft, near * (TAU + soft) - turn);
    goes = a * (1.0 - m); comes = b * m;
  } else if (uType == 7) { // ink
    float n = clamp((fbm(vec3(p / size, 3.0), 4) - 0.22) / 0.56, 0.0, 1.0), front = mix(-0.16, 1.001, near), m = 1.0 - smoothstep(front, front + 0.16, n);
    goes = a * (1.0 - m); comes = b * m;
  } else if (uType >= 8 && uType <= 10) { // push, slide, reveal
    vec2 d = way(angle);
    if (uType == 8) d = abs(d.x) >= abs(d.y) ? vec2(sign(d.x), 0.0) : vec2(0.0, sign(d.y));
    vec2 far = d * min(abs(d.x) > 1e-4 ? s.x / abs(d.x) : 1e9, abs(d.y) > 1e-4 ? s.y / abs(d.y) : 1e9), pa = p - far * k, pb = p - far * (k - 1.0);
    if (uType == 9) { float m = uSides == 0 && k > 1.0 ? 1.0 : inside(pb); goes = a * (1.0 - m); comes = fresh(uSides == 0 ? mirror(pb) : pb) * m; }
    else { float m = inside(pa); goes = old(pa) * m; comes = uType == 10 ? b * (1.0 - m) : uSides == 0 ? fresh(mirror(pb)) * (1.0 - m) : fresh(pb) * inside(pb); }
  } else if (uType == 11 || uType == 12) { // zoom, whip
    vec4 sum_a = vec4(0.0), sum_b = vec4(0.0); float jitter = speckle();
    vec2 d = way(angle);
    d = abs(d.x) >= abs(d.y) ? vec2(sign(d.x) * s.x, 0.0) : vec2(0.0, sign(d.y) * s.y);
    for (int i = 0; i < 24; i++) {
      float at_ = k + uRush * (uType == 11 ? 2.0 : 1.0) * ((float(i) + jitter) / 24.0 - 0.5);
      vec2 pa = uType == 11 ? c + (p - c) * exp(-1.6 * at_) : p - d * 2.0 * at_, pb = uType == 11 ? c + (p - c) * exp(-1.6 * (at_ - 1.0)) : p - d * 2.0 * (at_ - 1.0);
      sum_a += old(mirror(pa)); sum_b += fresh(mirror(pb));
    }
    float m = uSides == 0 ? smoothstep(0.35, 0.65, near) : near;
    goes = sum_a / 24.0 * (1.0 - m); comes = sum_b / 24.0 * m;
  } else if (uType == 13) { // pixels
    float cell = max(1.0 / uScale, size * (0.5 - 0.5 * cos(3.14159265 * bump))); vec2 id = floor((p - c) / cell), q = c + (id + 0.5) * cell;
    vec4 sum_a = vec4(0.0), sum_b = vec4(0.0);
    for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) { vec2 r = mirror(q + (vec2(i, j) - 1.5) * cell * 0.25); sum_a += old(r); sum_b += fresh(r); }
    float m = step(rand(vec3(id, 5.0)) * 0.98 + 0.01, uSides == 0 ? smoothstep(0.3, 0.7, near) : near);
    goes = sum_a / 16.0 * (1.0 - m); comes = sum_b / 16.0 * m;
  } else if (uType == 14) { // glitch
    float beat = floor(uFrame * 0.5), high = s.y / (7.0 + 18.0 * rand(vec3(beat, 1.0, 1.0))), row = floor((p.y - uBox.y) / high), torn = step(0.45, rand(vec3(row, beat, 2.0))), off = (rand(vec3(row, beat, 3.0)) - 0.5) * s.x * 0.32 * bump * torn, apart = s.x * 0.014 * bump * (0.4 + rand(vec3(beat, 4.0, 1.0)));
    float m = step(rand(vec3(row, beat, 5.0)) * 0.98 + 0.01, uSides == 0 ? smoothstep(0.25, 0.75, near) : near);
    vec2 q = p + vec2(off, 0.0), e = vec2(apart, 0.0);
    vec4 a0 = old(mirror(q - e)), a1 = old(mirror(q)), a2 = old(mirror(q + e)), b0 = fresh(mirror(q - e)), b1 = fresh(mirror(q)), b2 = fresh(mirror(q + e));
    goes = vec4(a0.r, a1.g, a2.b, max(a1.a, max(a0.a, a2.a))) * (1.0 - m); comes = vec4(b0.r, b1.g, b2.b, max(b1.a, max(b0.a, b2.a))) * m;
  }
  float own = inside(p);
  goes = mix(around_a, goes, own); comes = mix(around_b, comes, own);
  o = uOnly == 1 ? goes : uOnly == 2 ? comes : goes + comes;
}`;

/** Help for layers written in GLSL. */
export const shaderLayer = (code: string, values: Record<string, 'float' | 'vec3'>) => `${EFFECT}
uniform float uOpacity;
${Object.entries(values).map(([name, type]) => `uniform ${type} ${name};`).join('\n')}
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec3 mixColor(vec3 a, vec3 b, float t) { return max(fromLab(mix(toLab(a), toLab(b), t)), 0.0); }
float edge(float d) { return clamp(0.5 - d * uScale, 0.0, 1.0); }
float rand(vec2 p) { return rand(vec3(p, 0.0)); }
float noise(vec2 p) { return noise(vec3(p, 0.0)); }
float fbm(vec2 p) { return fbm(vec3(p, 0.0), 4); }
float fbm(vec3 p) { return fbm(p, 4); }
#line 1
${code}
void main() {
  vec2 p = local(), size = uBox.zw - uBox.xy, uv = (p - uBox.xy) / size;
  vec2 in2 = clamp((size * 0.5 - abs(p - (uBox.xy + uBox.zw) * 0.5)) * uScale + 0.5, 0.0, 1.0);
  vec4 c = paint(p, uv, uTime);
  c.a = clamp(c.a, 0.0, 1.0);
  o = vec4(max(c.rgb, 0.0) * c.a, c.a) * in2.x * in2.y * uOpacity;
  if (any(isnan(o)) || any(isinf(o))) o = vec4(0.0);
}`;

/** One moment of an open shutter, added to the others. */
export const ADD = 'in vec2 v; out vec4 o; uniform sampler2D uSrc; uniform float uWeight; void main() { o = texelFetch(uSrc, ivec2(gl_FragCoord.xy), 0) * uWeight; }';

/** From linear light to the screen or a file. A little ordered noise hides the steps between levels. */
export const OUTPUT = `
in vec2 v; out vec4 o;
uniform sampler2D uSrc; uniform bool uFlip, uAlpha; uniform float uLevels; uniform int uDeep;
${COLOR}
float bayer(ivec2 p) { int x = p.x ^ p.y, r = 0; for (int i = 0; i < 3; i++) r = (r << 2) | (((x >> i) & 1) << 1) | ((p.y >> i) & 1); return (float(r) + 0.5) / 64.0 - 0.5; }
void main() {
  ivec2 size = textureSize(uSrc, 0), p = ivec2(gl_FragCoord.xy);
  int part = 0;
  if (uDeep == 1) { part = p.x & 1; p.x >>= 1; }
  if (uFlip) p.y = size.y - 1 - p.y;
  vec4 c = clamp(texelFetch(uSrc, p, 0), 0.0, 65504.0);
  c.a = min(c.a, 1.0);
  vec3 e = clamp(encode(uAlpha && c.a > 0.0 ? c.rgb / c.a : c.rgb), 0.0, 1.0);
  if (uDeep == 1) { // 16 bits in two bytes, low byte first
    vec2 half_ = part == 0 ? e.rg : vec2(e.b, uAlpha ? c.a : 1.0);
    uvec2 n = uvec2(half_ * 65535.0 + 0.5);
    o = vec4(n.x & 255u, n.x >> 8, n.y & 255u, n.y >> 8) / 255.0;
    return;
  }
  e += bayer(p) * 0.76 / uLevels; // a flat colour that has a level of its own stays flat
  o = vec4(floor(e * uLevels + 0.5) / uLevels, uAlpha ? c.a : 1.0);
}`;

/**
 * The picture as an encoder wants it: brightness in full, colour at half size, in the narrow range
 * of BT.709 video, with 8 bits or 10. The bytes run on without gaps, four to a pixel.
 */
export const VIDEO = `
in vec2 v; out vec4 o;
uniform sampler2D uSrc; uniform bool uTen; uniform int uRow;
${COLOR}
float bayer(ivec2 p) { int x = p.x ^ p.y, r = 0; for (int i = 0; i < 3; i++) r = (r << 2) | (((x >> i) & 1) << 1) | ((p.y >> i) & 1); return ((float(r) + 0.5) / 64.0 - 0.5) * 0.76; }
vec3 rgb(ivec2 p, ivec2 size) { return clamp(encode(texelFetch(uSrc, clamp(p, ivec2(0), size - 1), 0).rgb), 0.0, 1.0); }
/** One brightness or colour value, as a whole number. */
int value(int i) {
  ivec2 size = textureSize(uSrc, 0), p;
  int all = size.x * size.y;
  float level;
  if (i < all) { p = ivec2(i % size.x, i / size.x); level = 16.0 + 219.0 * dot(rgb(p, size), LUMA); }
  else {
    i -= all;
    ivec2 half_ = size / 2;
    bool red = i >= half_.x * half_.y;
    if (red) i -= half_.x * half_.y;
    p = ivec2(i % half_.x, i / half_.x);
    vec3 c = vec3(0.0);
    for (int y = 0; y < 2; y++) c += rgb(p * 2 + ivec2(-1, y), size) + 2.0 * rgb(p * 2 + ivec2(0, y), size) + rgb(p * 2 + ivec2(1, y), size);
    c /= 8.0;
    level = 128.0 + 224.0 * (red ? (c.r - dot(c, LUMA)) / 1.5748 : (c.b - dot(c, LUMA)) / 1.8556);
  }
  return int(floor(level * (uTen ? 4.0 : 1.0) + bayer(p) + 0.5));
}
void main() {
  int at = (int(gl_FragCoord.y) * uRow + int(gl_FragCoord.x)) * 4;
  ivec4 n;
  if (uTen) { int a = value(at / 2), b = value(at / 2 + 1); n = ivec4(a & 255, a >> 8, b & 255, b >> 8); }
  else n = ivec4(value(at), value(at + 1), value(at + 2), value(at + 3));
  o = vec4(n) / 255.0;
}`;
