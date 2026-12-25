import { MARKS, type Effect } from '../format.ts';

/**
 * Pictures that move only because their colours do. Every pixel, or halftone dot, keeps its place
 * in a row of colours, and the row runs, as in the colour-cycled scenes of early computer games.
 * Each one is an ordinary `cycle` effect. A scene also brings a drawing by numbers, which never
 * moves: it says which colour each pixel begins with.
 */
export interface Pixel {
  about: string;
  /** What it suits. */
  for: string;
  kind: 'nature' | 'signs' | 'surface' | 'halftone';
  /** GLSL for a scene of its own. Without it, it can go on any layer. */
  code?: string;
  /** Colours of the parts of a scene that stand still. */
  still?: Record<string, string>;
  /** Leaves parts of the frame open, so it lies over other things. */
  open?: boolean;
  /** What it fills the frame with when it is on no layer. */
  fill?: unknown;
  cycle: Record<string, unknown>;
}

const row = (...colors: string[]) => ({ gradient: 'linear', angle: 90, stops: colors.map((c, i) => [Number((i / (colors.length - 1)).toFixed(4)), c]) });
const NONE = '#00000000';

/**
 * What all drawings share. Distances in q are such that the shorter side of the film is 1080; id counts pixels of the picture,
 * both from the middle. `number` is the place in the row of colours and may be any number: only what lies behind the point counts.
 */
const scene = (body: string) => `vec4 number(float i, float a) { return vec4(fract(i), 0.0, 0.0, a); }
vec4 still(vec3 c, float a) { return vec4(c.r, max(c.g, 0.001), c.b, a); }
float dots(float a, vec2 id) { ivec2 c = ivec2(id) & 3; int x = c.x ^ c.y; return step((float((x & 1) << 3 | (c.y & 1) << 2 | (x & 2) | (c.y & 2) >> 1) + 0.5) / 16.0, a); }
vec4 paint(vec2 p, vec2 uv, float t) {
  vec2 id = floor(p / cell), q = (id + 0.5) * cell / unit, s = (uBox.zw - uBox.xy) / unit;
  float c = cell / unit, down = q.y + s.y * 0.5;
${body.trim().split('\n').map((line) => `  ${line.trim()}`).join('\n')}
}`;

export const PIXELS: Record<string, Pixel> = {
  waterfall: {
    about: 'water falling in threads', for: 'nature, freshness, calm power', kind: 'nature',
    cycle: { colors: row('#10395c', '#1d5f8c', '#2b7fb0', '#4aa3cf', '#bfe9f8', '#ffffff', '#7fd0ea', '#2b7fb0', '#1d5f8c', '#10395c'), steps: 24, speed: 22 },
    code: scene(`
      float thread = noise(vec2(q.x / 24.0, 3.0)) * 1.5 + rand(vec2(id.x, 1.0)) * 0.3 + noise(vec2(q.x / 170.0, 9.0)) * 0.8;
      return number(down / 760.0 + thread + fbm(vec2(q.x / 40.0, down / 700.0)) * 0.5, 1.0);`),
  },
  sea: {
    about: 'light glittering on water, up to the horizon', for: 'evenings, travel, endings', kind: 'nature',
    cycle: { colors: row('#0a1f3d', '#12406b', '#1f6f9c', '#ffd9a0', '#1f6f9c', '#12406b', '#0a1f3d'), steps: 24, speed: 9 },
    code: scene(`
      float h = down / s.y;
      vec2 wave = vec2(q.x / (46.0 + 230.0 * h), down / (9.0 + 20.0 * h));
      return number(fbm(vec3(wave + vec2(noise(wave * vec2(0.6, 0.23)) * 2.5, 0.0), 1.0), 3) * 2.8 + h * 1.6, 1.0);`),
  },
  rain: {
    about: 'slanting streaks. Lies over a scene', for: 'mood, waiting, cities', kind: 'nature', open: true,
    cycle: { colors: row(NONE, NONE, NONE, NONE, NONE, '#9cc4e860', '#d8ecffd0', NONE), steps: 32, speed: 54, blend: 0 },
    code: scene(`
      float line = floor((q.x + q.y * 0.14) / c), r = rand(vec2(line, 3.0));
      return number(down / (380.0 + 420.0 * r) + rand(vec2(line, 8.0)), step(0.62, r));`),
  },
  snow: {
    about: 'flakes that sway as they fall. Lies over a scene', for: 'winter, quiet, gifts', kind: 'nature', open: true,
    cycle: { colors: row('#ffffff', ...Array<string>(31).fill(NONE)), steps: 0, speed: 11, blend: 0 },
    code: scene(`
      float line = floor(id.x / 7.0), r = rand(vec2(line, 5.0)), x = floor(3.5 + sin(id.y / (15.0 + 15.0 * r) + r * 40.0) * 2.6);
      return number((id.y + 0.5 + floor(rand(vec2(line, 9.0)) * 32.0)) / 32.0, step(abs(id.x - line * 7.0 - x), 0.5));`),
  },
  fire: {
    about: 'flames licking up from the lower edge', for: 'heat, energy, danger', kind: 'nature', open: true,
    cycle: { colors: row('#ffe98a', '#ffb52e', '#f26a1b', '#b3261a', '#5c1020', '#b3261a', '#f26a1b', '#ffe98a'), steps: 24, speed: 22 },
    code: scene(`
      float up = s.y * 0.5 - q.y, tongue = 90.0 + 640.0 * fbm(vec2(q.x / 130.0, up / 520.0));
      return number(up / 420.0 + fbm(vec2(q.x / 80.0, up / 190.0)) * 1.8, dots((tongue - up) / 130.0 + 0.5, id));`),
  },
  clouds: {
    about: 'clouds drifting by', for: 'skies, dreams, room for words', kind: 'nature',
    cycle: { colors: row('#4f8fcf', '#6aa6dd', '#a8cdec', '#f4f8fc', '#d7e6f4', '#8dbbe4', '#4f8fcf'), steps: 48, speed: 6 },
    code: scene('return number(q.x / 1500.0 + fbm(q / vec2(420.0, 130.0)) * 1.5, 1.0);'),
  },
  aurora: {
    about: 'curtains of light in the night. Lies over a sky', for: 'wonder, the north, sleep', kind: 'nature', open: true,
    cycle: { colors: row('#0d3b4a', '#1fae8a', '#a6ffcb', '#1fae8a', '#5a3fb0', '#0d3b4a'), steps: 48, speed: 9 },
    code: scene(`
      float h = down / s.y, low = 0.42 + 0.34 * fbm(vec2(q.x / 330.0, 4.0));
      return number(q.x / 420.0 + fbm(vec2(q.x / 90.0, q.y / 900.0)) * 1.4, dots(smoothstep(low - 0.42, low, h) * (1.0 - smoothstep(low, low + 0.06, h)), id));`),
  },
  stars: {
    about: 'stars that twinkle, each in its own time. Lies over a sky', for: 'nights, space, silence', kind: 'nature', open: true,
    cycle: { colors: row('#ffffff10', '#8fb4ff60', '#ffffff', '#ffe9c0a0', '#ffffff10'), steps: 32, speed: 10 },
    code: scene('return number(rand(vec2(id.x, id.y + 700.0)), step(0.9955, rand(id)));'),
  },
  lava: {
    about: 'slow glowing rock', for: 'weight, depth, power', kind: 'nature',
    cycle: { colors: row('#1a0508', '#5c0f12', '#c4320f', '#ff8a1f', '#ffe07a', '#c4320f', '#3a0a0e', '#1a0508'), steps: 48, speed: 8 },
    code: scene('return number(fbm(q / 230.0) * 3.4, 1.0);'),
  },

  tunnel: {
    about: 'a spiral that flies towards the viewer', for: 'openings, games, music', kind: 'signs',
    cycle: { colors: row('#0b0420', '#4a1a8c', '#e0338f', '#ffb347', '#e0338f', '#0b0420'), steps: 32, speed: 26 },
    code: scene('return number(log(length(q) + c) * 1.1 + atan(q.y, q.x) / 6.28318530718 * 2.0, 1.0);'),
  },
  road: {
    about: 'a floor of squares running towards the viewer, up to a hazy horizon', for: 'the eighties, games, drive', kind: 'signs', still: { haze: '#ff8ac6' },
    cycle: { colors: { gradient: 'linear', angle: 90, stops: [[0, '#1a0b3a'], [0.49, '#2a1160'], [0.5, '#ff3fa4'], [1, '#ff6fbd']] }, steps: 64, speed: 48, blend: 0 },
    code: scene(`
      float far = 1000.0 / (down + 24.0);
      if (dots((far - 5.0) / 12.0, id) > 0.5) return still(haze, 1.0);
      return number(-far * 0.5 + 0.5 * mod(floor(q.x * far / 420.0), 2.0), 1.0);`),
  },
  marquee: {
    about: 'bulbs that run around the frame. Lies over anything', for: 'shows, offers, celebrations', kind: 'signs', open: true,
    cycle: { colors: row('#fff4c2', '#ffc93d', '#8a4b10', '#5c2c0c', '#5c2c0c', '#8a4b10'), steps: 0, speed: 9, blend: 0.4 },
    code: scene(`
      vec2 all = floor(s / c + 0.5), n = max(floor(all / 9.0), 2.0), g = id + floor(all * 0.5) - floor((all - n * 9.0) * 0.5), k = floor(g / 9.0), last = n - 1.0;
      if (min(k.x, k.y) < 0.0 || k.x > last.x || k.y > last.y) return vec4(0.0);
      float along = k.y == 0.0 ? k.x : k.x == last.x ? last.x + k.y : k.y == last.y ? last.x * 2.0 + last.y - k.x : k.x == 0.0 ? 2.0 * (last.x + last.y) - k.y : -1.0;
      return number((along + 0.5) / 6.0, along < 0.0 ? 0.0 : step(length(mod(g, 9.0) - 4.0), 3.3));`),
  },
  city: {
    about: 'a skyline whose windows go on and off. Lies over a sky', for: 'nights in town, companies, news', kind: 'signs', open: true, still: { near: '#141a30', back: '#2a3358' },
    cycle: { colors: row('#2b3456', '#2b3456', '#2b3456', '#2b3456', '#ffd98a', '#ffe9b8', '#ffd98a', '#2b3456'), steps: 0, speed: 0.8, blend: 0 },
    code: scene(`
      for (int i = 0; i < 2; i++) {
        float wide = i == 0 ? 26.0 : 19.0, seed = float(i) * 37.0, street = floor((id.x + seed) / wide), r = rand(vec2(street, 4.0 + seed)), at_ = mod(id.x + seed, wide);
        float roof = floor((i == 0 ? 0.72 - 0.42 * r : 0.5 - 0.38 * r) * s.y / c);
        float line = floor(down / c) - roof;
        if (line < 0.0) continue;
        vec2 f = vec2(mod(at_ - 2.0, 4.0), mod(line - 3.0, 6.0));
        bool pane = i == 0 && at_ >= 2.0 && at_ < wide - 2.0 && line >= 3.0 && f.x < 2.0 && f.y < 3.0;
        return pane ? number(rand(vec2(street * 31.0 + floor(at_ / 4.0), floor(line / 6.0))), 1.0) : still(i == 0 ? near : back, 1.0);
      }
      return vec4(0.0);`),
  },

  molten: { about: 'glowing metal running down', for: 'titles, logos, sport', kind: 'surface', cycle: { colors: row('#5c0f12', '#c4320f', '#ff8a1f', '#fff0a8', '#ff8a1f', '#c4320f', '#5c0f12'), steps: 24, speed: 14, by: 'place', length: 360, rough: 0.45, size: 4 } },
  chrome: { about: 'a bright horizon sliding over metal', for: 'logos, cars, the eighties', kind: 'surface', cycle: { colors: row('#20283a', '#7f93b8', '#ffffff', '#5a4a3a', '#c9a878', '#fff6e0', '#20283a'), steps: 32, speed: 13, by: 'place', length: 520, size: 4 } },
  'neon tube': { about: 'colours chasing each other through a tube of light', for: 'music, clubs, signs', kind: 'surface', cycle: { colors: row('#ff2f92', '#ff9ad0', '#7a4bff', '#28d7ff', '#7a4bff', '#ff2f92'), steps: 32, speed: 20, by: 'place', angle: 0, length: 640, size: 4 } },
  ice: { about: 'cold light creeping through', for: 'freshness, drinks, winter', kind: 'surface', cycle: { colors: row('#1b4f7a', '#5fb4d8', '#d8f4ff', '#ffffff', '#9fdcf0', '#1b4f7a'), steps: 32, speed: 8, by: 'place', angle: 60, length: 460, rough: 0.6, size: 4 } },
  thermal: { about: 'the picture’s own lights and darks glow in turn, as in a heat camera: for photographs, footage and drawings with shading', for: 'portraits, music, science', kind: 'surface', fill: { gradient: 'radial', radius: 0.6, stops: [[0, '#ffffff'], [1, '#000000']] }, cycle: { colors: row('#140a2e', '#4a1a6c', '#c0356a', '#ff9a56', '#fff2c0'), steps: 16, speed: 8, by: 'light', back: true, size: 6, dither: 0.6 } },

  'halftone print': { about: 'printed dots whose ink runs from colour to colour, while the picture stays', for: 'photographs, posters, portraits', kind: 'halftone', fill: { gradient: 'linear', angle: 90, stops: [[0, '#e8e8e8'], [1, '#101010']] }, cycle: { colors: row('#e8364f', '#ff9a3d', '#1f9e8f', '#2747b8', '#e8364f'), steps: 24, speed: 6, by: 'place', angle: 45, length: 900, size: 14, mark: 'dot', screen: 45, ink: true, paper: '#f6efe0' } },
  'halftone photo': { about: 'dots in the picture’s own colours, with a swell that passes through them', for: 'photographs, footage, music', kind: 'halftone', fill: { gradient: 'linear', angle: 60, stops: [[0, '#ff5a3c'], [0.5, '#ffd23f'], [1, '#28b8c8']] }, cycle: { colors: row('#ffffff', '#ffffff'), steps: 32, speed: 18, by: 'place', angle: 20, length: 1200, size: 14, mark: 'dot', screen: 30, own: 1, swell: 0.45, paper: '#0c0d14' } },
  'halftone pulse': { about: 'dots that swell outwards in rings', for: 'music, openings, backgrounds', kind: 'halftone', cycle: { colors: row('#ff4f3a', '#ff4f3a', '#ffd23f'), steps: 32, speed: 20, by: 'middle', length: 520, size: 28, mark: 'dot', swell: 1, paper: '#1c1440' } },
  'halftone waves': { about: 'ragged swells rolling through a screen of dots', for: 'backgrounds, brands, data', kind: 'halftone', cycle: { colors: row('#1746d1', '#1746d1'), steps: 32, speed: 12, by: 'place', angle: 20, length: 700, rough: 0.5, size: 24, mark: 'dot', screen: 45, swell: 1, paper: '#f3efe6' } },
  'halftone rays': { about: 'comic rays of dots turning around the middle', for: 'comics, offers, surprise', kind: 'halftone', cycle: { colors: row('#e2231a', '#e2231a'), steps: 32, speed: 18, by: 'turn', repeat: 10, size: 20, mark: 'dot', screen: 45, swell: 1, paper: '#ffd23f' } },
  'halftone lines': { about: 'engraved lines that thicken and thin as a wave passes', for: 'banknotes, news, technology', kind: 'halftone', cycle: { colors: row('#12343b', '#12343b'), steps: 32, speed: 10, by: 'place', angle: 0, length: 800, rough: 0.6, size: 16, mark: 'line', screen: 15, swell: 1, paper: '#efe9dc' } },
  'halftone diamonds': { about: 'diamonds that open and close across the frame', for: 'fashion, patterns, changes of scene', kind: 'halftone', cycle: { colors: row('#111111', '#111111'), steps: 32, speed: 16, by: 'place', angle: 45, length: 1100, size: 48, mark: 'diamond', swell: 1, paper: '#f5f5f0' } },
};
export const PIXEL_KINDS: Array<[Pixel['kind'], string]> = [['nature', 'Nature'], ['signs', 'Signs and places'], ['surface', 'Surfaces'], ['halftone', 'Halftones']];

export interface Own { size?: number; speed?: number; colors?: unknown; /** Prints it as a halftone of these, or as squares. */ mark?: (typeof MARKS)[number] }
/** The effect for a film whose shorter side has so many pixels. Cells and bands are written down for 1080. */
export function cycleOf(name: string, short: number, own: Own = {}): Effect {
  const { cycle, code, kind, open } = PIXELS[name]!;
  const by = short / 1080;
  const colors = own.colors ?? cycle.colors;
  // A halftone needs room for its marks. Those of a scene are as large as its picture is light; elsewhere the colours that pass decide.
  const printed = own.mark !== undefined && own.mark !== 'square' && kind !== 'halftone';
  const first = (colors as { stops?: Array<[number, string]> }).stops?.[0]?.[1];
  // What stands alone, such as a flake, fills one cell exactly, so there the cells are not turned.
  const print = !printed ? {} : { screen: open ? 0 : 45, ...(code || cycle.by === 'light' ? {} : { swell: 1 }), ...(code && !open && typeof first === 'string' ? { paper: first } : {}) };
  return {
    type: 'cycle', ...structuredClone(cycle), ...(code ? { by: 'number' } : {}),
    size: own.size ?? Math.max(1, Math.round((printed ? Math.max(18, Number(cycle.size ?? 6)) : Number(cycle.size ?? 6)) * by)),
    ...(typeof cycle.length === 'number' ? { length: Math.max(1, Math.round(cycle.length * by)) } : {}),
    ...(own.mark === undefined ? {} : { mark: own.mark }), ...print,
    ...(own.speed === undefined ? {} : { speed: own.speed }), ...(own.colors === undefined ? {} : { colors: own.colors }),
  };
}

/** The layer for a scene, or for a style that fills the frame. */
export function layerOf(name: string, { width, height }: { width: number; height: number }, own: Own = {}): Record<string, unknown> {
  const { code, still, fill } = PIXELS[name]!;
  const cycle = cycleOf(name, Math.min(width, height), own);
  return {
    ...(code
      // The drawing goes by the pixels of its colours, and by the size of the film, whatever becomes of them. Its pixels jump, so they are not blurred.
      ? { type: 'shader', code, motionBlur: false, values: { cell: { expr: 'max(1, self.cycle.size)', value: cycle.size }, unit: { expr: 'min(film.width, film.height) / 1080', value: 1 }, ...still } }
      : { type: 'shape', shape: 'rect', width, height, fill: fill ?? '#808080' }),
    note: name, effects: [cycle],
  };
}
