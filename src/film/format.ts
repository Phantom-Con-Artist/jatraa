import type { Ease } from './ease.ts';

/**
 * What a film is made of. Times are milliseconds and may have decimals. A layer's keys count
 * from the layer's own start, so moving a layer moves its motion with it. Positions are film
 * pixels from the centre, x to the right and y down.
 */
export const FORMAT = 1;

/** Times are written to a thousandth of a millisecond, so a border can lie a hair beside the frame it means. Closer than this counts as on it. */
export const HAIR = 0.01;

/** The usual frame rates exactly: 29.97 stands for 30000/1001. */
export const exactRate = (fps: number): number => [24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60, 120000 / 1001, 120].find((usual) => Math.abs(usual - fps) < 0.02) ?? Number(fps.toFixed(3));

export interface Key<T = unknown> {
  t: number;
  v: T;
  /** How the value gets here from the key before. */
  ease?: Ease;
}

/** A plain value, or one that changes: keys, an expression, or keys with an expression on top. */
export type Animated<T = unknown> = T | { keys?: Array<Key<T>>; expr?: string; value?: T };

export interface Effect { type: string; id?: string; off?: boolean; [param: string]: unknown }

/** Values one glyph, word, line, child or copy differs by. Positions add, scale and opacity multiply. */
export interface Delta {
  x?: number | string; y?: number | string; z?: number | string;
  rotation?: number | string; rotationX?: number | string; rotationY?: number | string;
  scale?: number | string; scaleX?: number | string; scaleY?: number | string; skew?: number | string;
  opacity?: number | string; blur?: number | string; color?: string;
}

/** Moves the parts of a layer one after another. */
export interface Unit {
  by: 'glyph' | 'word' | 'line' | 'child' | 'copy';
  order?: 'forward' | 'backward' | 'center' | 'edges' | 'random';
  seed?: number;
  /** When the first part starts, how long after it the next one follows, and how long each takes. */
  at?: number; step?: number; length?: number;
  /** Instead of step: all parts have started within this time. */
  within?: number;
  ease?: Ease;
  /** Parts arrive from here. */
  from?: Delta;
  /** Parts leave towards here. */
  to?: Delta;
  /** Parts differ by this for as long as they are in range. Texts are expressions; i and n are the part's number and the count. */
  add?: Delta;
  range?: { start?: Animated<number>; end?: Animated<number>; feather?: Animated<number> };
  /** Only these parts, counted from 0. */
  only?: number[];
  /** Hides what is outside the line, so parts can rise from an unseen edge. */
  clip?: boolean;
}

export interface Layer {
  id: string;
  type: LayerType;
  /** Start and length within the parent. */
  at?: number; length?: number;
  layers?: Layer[];
  effects?: Effect[];
  units?: Unit[];
  [property: string]: unknown;
}

export interface Media {
  id: string;
  kind: 'image' | 'video' | 'sound' | 'font' | 'lut';
  /** Within the film's folder. */
  file: string;
  /** What people call it, and what can be seen or heard in it. */
  name?: string;
  about?: string;
  width?: number; height?: number; length?: number; fps?: number;
  /** For videos: whether they have sound, and whether parts are see-through. */
  sound?: boolean; alpha?: boolean;
  /** For fonts: the family name to use. */
  family?: string;
  weight?: string;
  style?: string;
  /** Where it comes from, and its licence. */
  source?: string;
}

export interface Marker { at: number; name: string; kind?: 'scene' | 'beat' | 'cue' | 'hold'; length?: number }

export interface Film {
  jatraa: typeof FORMAT;
  name: string;
  width: number; height: number; fps: number;
  length: number;
  background: Animated<string>;
  /** Back to front: later layers cover earlier ones. */
  layers: Layer[];
  media?: Media[];
  markers?: Marker[];
  /** Named values used as $name, such as brand colours. Numbers may be animated: use them to drive a rig. */
  values?: Record<string, Animated>;
  /** Motion blur, as on a film camera: the share of a turn the shutter is open, and when it opens. */
  shutter?: { angle?: number; phase?: number };
  /** Rules that edits and checks must respect. */
  brand?: { colors?: string[]; fonts?: string[]; locked?: string[]; notes?: string };
  /** The idea in words: brief, direction, storyboard. Agents keep it up to date. */
  plan?: Record<string, unknown>;
}

export type Kind = 'number' | 'color' | 'paint' | 'path' | 'text' | 'choice' | 'flag' | 'code' | 'media' | 'object';
export interface Spec {
  kind: Kind;
  /** The value when nothing is set. */
  rest: unknown;
  about: string;
  unit?: 'px' | '°' | '×' | 'ms' | 'em' | 'dB' | 'Hz' | '';
  min?: number; max?: number; step?: number;
  options?: readonly string[];
  /** Cannot change over time. */
  still?: boolean;
  /** Which part of the properties panel it belongs to. */
  group?: string;
  /** What 0 stands for, when it is not simply nothing. */
  zero?: string;
}

const number = (rest: number, unit: Spec['unit'], about: string, more: Partial<Spec> = {}): Spec => ({ kind: 'number', rest, unit, about, ...more });
const choice = (rest: string, options: readonly string[], about: string, more: Partial<Spec> = {}): Spec => ({ kind: 'choice', rest, options, about, still: true, ...more });
const share = (rest: number, about: string, more: Partial<Spec> = {}) => number(rest, '', about, { min: 0, max: 1, step: 0.01, ...more });

export const PINS = ['center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export const BLENDS = ['normal', 'add', 'screen', 'multiply', 'overlay', 'soft-light', 'hard-light', 'lighten', 'darken', 'difference', 'color', 'luminosity'] as const;

/** Every layer that can be seen has these. */
export const COMMON: Record<string, Spec> = {
  x: number(0, 'px', 'right of its pin', { group: 'place' }),
  y: number(0, 'px', 'below its pin', { group: 'place' }),
  z: number(0, 'px', 'towards the viewer; the camera sees depth', { group: 'place' }),
  scale: number(1, '×', 'size', { step: 0.01, group: 'place' }),
  scaleX: number(1, '×', 'width only', { step: 0.01, group: 'place' }),
  scaleY: number(1, '×', 'height only', { step: 0.01, group: 'place' }),
  rotation: number(0, '°', 'clockwise', { group: 'place' }),
  rotationX: number(0, '°', 'tips the top away', { group: 'place' }),
  rotationY: number(0, '°', 'turns the right side away', { group: 'place' }),
  skew: number(0, '°', 'slants sideways', { group: 'place' }),
  anchorX: number(0.5, '', 'point it turns and grows around: 0 left, 1 right. A drawn path turns around its own 0,0 unless this is set', { step: 0.01, group: 'place' }),
  anchorY: number(0.5, '', '0 top, 1 bottom', { step: 0.01, group: 'place' }),
  along: { kind: 'path', rest: '', about: 'an SVG path to travel on, from its pin', group: 'place' },
  progress: share(0, 'how far along that path, by distance', { group: 'place' }),
  orient: { kind: 'flag', rest: false, about: 'points the layer in the direction of travel', still: true, group: 'place' },
  opacity: share(1, '0 hidden, 1 solid', { group: 'look' }),
  blur: number(0, 'px', 'softness', { min: 0, group: 'look' }),
  blend: choice('normal', BLENDS, 'how it mixes with what is behind', { group: 'look' }),
  pin: choice('center', PINS, 'this point of the layer sits on the same point of its parent; x and y move it from there', { group: 'place' }),
  clock: number(0, 'ms', 'time inside the layer; set keys to slow, stop or reverse its content', { group: 'time' }),
  hold: number(1, '', 'shows each drawing for this many frames; 2 is animation on twos', { min: 1, step: 1, still: true, group: 'time' }),
  motionBlur: { kind: 'flag', rest: true, about: 'blurs with speed', still: true, group: 'time' },
  matte: { kind: 'text', rest: '', about: 'id of a layer that decides where this one shows. That layer is then not drawn itself', still: true, group: 'look' },
  matteBy: choice('alpha', ['alpha', 'luma', 'alpha-inverted', 'luma-inverted'], 'what of the matte counts', { group: 'look' }),
  hidden: { kind: 'flag', rest: false, about: 'not drawn', still: true, group: 'layer' },
  locked: { kind: 'flag', rest: false, about: 'agents may not change it', still: true, group: 'layer' },
  note: { kind: 'text', rest: '', about: 'what it is for', still: true, group: 'layer' },
  link: { kind: 'text', rest: '', about: 'clips on tracks with the same word here belong together, such as a picture and its sound: they are moved, trimmed and split as one', still: true, group: 'layer' },
  copies: { kind: 'object', rest: null, about: 'repeats the layer, see copies', still: true, group: 'copies' },
};

/** Fields of `copies`. Every number can be animated. */
export const COPIES: Record<string, Spec> = {
  count: number(1, '', 'how many', { min: 0, max: 400, step: 1 }),
  arrange: choice('line', ['line', 'ring', 'grid'], 'how they are laid out'),
  x: number(0, 'px', 'step to the right, or column width'), y: number(0, 'px', 'step down, or row height'), z: number(0, 'px', 'step in depth'),
  columns: number(4, '', 'of a grid', { min: 1, step: 1 }),
  radius: number(300, 'px', 'of a ring'), sweep: number(360, '°', 'how much of a ring'), turn: { kind: 'flag', rest: true, about: 'copies on a ring face outwards', still: true },
  rotation: number(0, '°', 'more turn with each copy'), scale: number(1, '×', 'size against the copy before', { step: 0.01 }),
  fade: share(1, 'opacity of the last copy'), delay: number(0, 'ms', 'each copy runs this much later'),
  from: choice('center', ['center', 'start'], 'where copy 0 is: the set is centred, or grows away from the layer'),
};

const FONT: Record<string, Spec> = {
  text: { kind: 'text', rest: '', about: 'the words. {expression} is worked out, as in {comma(value)} people. A line break starts a new line', group: 'text' },
  value: number(0, '', 'a number to count with: key it and write {round(value)} in the text', { group: 'text' }),
  font: { kind: 'text', rest: 'Archivo', about: 'family', still: true, group: 'text' },
  weight: number(600, '', '100 to 900; variable fonts can animate it', { min: 1, max: 1000, step: 10, group: 'text' }),
  stretch: number(100, '', 'width in percent, for fonts that have it: 62, 75, 87, 100, 112, 125', { min: 50, max: 200, group: 'text' }),
  italic: { kind: 'flag', rest: false, about: 'slanted', still: true, group: 'text' },
  size: number(120, 'px', 'type size', { min: 1, group: 'text' }),
  tracking: number(0, 'em', 'space between letters', { step: 0.005, group: 'text' }),
  leading: number(1.1, '', 'line height against the size', { step: 0.01, group: 'text' }),
  width: number(0, 'px', 'wraps lines at this width; 0 never wraps', { min: 0, group: 'text', zero: 'no wrap' }),
  align: choice('center', ['left', 'center', 'right'], 'of the lines', { group: 'text' }),
  fill: { kind: 'paint', rest: '#ffffff', about: 'colour, or a gradient: {gradient: "linear", angle: 90, stops: [[0, "#fff"], [1, "#888"]]}', group: 'look' },
  stroke: { kind: 'paint', rest: '#00000000', about: 'outline colour or gradient', group: 'look' },
  strokeWidth: number(0, 'px', 'outline width', { min: 0, group: 'look' }),
};

const SKIP = (about: string, group = 'time') => number(0, 'ms', about, { min: 0, still: true, group });
const SIZED = (width: number, height: number): Record<string, Spec> => ({
  width: number(width, 'px', 'width', { min: 0, group: 'shape', ...(!width && { zero: 'auto' }) }),
  height: number(height, 'px', 'height', { min: 0, group: 'shape', ...(!height && { zero: 'auto' }) }),
});

export const TYPES = {
  group: {
    ...SIZED(0, 0), clip: { kind: 'flag', rest: false, about: 'cuts off what leaves its width and height', still: true, group: 'shape' }, radius: number(0, 'px', 'of the corners it cuts to', { min: 0, group: 'shape' }), sort: choice('order', ['order', 'depth'], 'depth draws far layers first', { group: 'layer' }),
    skip: SKIP('starts this far into its content'),
    track: choice('', ['', 'picture', 'sound'], 'makes the group a track: what is in it are clips, which follow one another on whole frames and never overlap', { group: 'layer' }),
    steady: { kind: 'flag', rest: false, about: 'of a track: it stays as it is when time is put in or taken out elsewhere, as music should', still: true, group: 'layer' },
  },
  text: FONT,
  shape: {
    shape: choice('rect', ['rect', 'ellipse', 'polygon', 'star', 'path'], 'what it is', { group: 'shape' }),
    ...SIZED(400, 400),
    radius: number(0, 'px', 'of the corners', { min: 0, group: 'shape' }),
    points: number(5, '', 'corners of a polygon, tips of a star', { min: 3, max: 200, step: 1, group: 'shape' }),
    inner: share(0.5, 'how deep a star is cut', { group: 'shape' }),
    path: { kind: 'path', rest: '', about: 'an SVG path around 0,0; keys morph it', group: 'shape' },
    fill: { kind: 'paint', rest: '#ffffff', about: 'colour, or a gradient: {gradient: "linear", "radial" or "conic", angle: 90, x: 0.5, y: 0.5, radius: 0.5, stops: [[0, "#fff"], [1, "#888"]]}', group: 'look' },
    stroke: { kind: 'paint', rest: '#00000000', about: 'line colour or gradient', group: 'look' },
    strokeWidth: number(0, 'px', 'line width', { min: 0, group: 'look' }),
    cap: choice('round', ['round', 'butt', 'square'], 'line ends', { group: 'look' }),
    join: choice('round', ['round', 'miter', 'bevel'], 'line corners', { group: 'look' }),
    dash: number(0, 'px', 'length of dashes; 0 draws a whole line', { min: 0, group: 'look' }),
    gap: number(0, 'px', 'between dashes; 0 is the same as the dash', { min: 0, group: 'look', zero: 'as dash' }),
    dashOffset: number(0, 'px', 'moves the dashes along', { group: 'look' }),
    trimStart: share(0, 'draws the line from here', { group: 'draw' }),
    trimEnd: share(1, 'to here: key it from 0 to 1 to draw the line', { group: 'draw' }),
    trimOffset: number(0, '', 'moves the drawn part along; 1 is once around', { step: 0.01, group: 'draw' }),
    wobble: number(0, 'px', 'a hand-drawn line that never sits still', { min: 0, group: 'draw' }),
    rule: choice('nonzero', ['nonzero', 'evenodd'], 'which parts of a path that crosses itself are inside', { group: 'draw' }),
  },
  image: {
    src: { kind: 'media', rest: '', about: 'media id', still: true, group: 'shape' },
    svg: { kind: 'code', rest: '', about: 'instead of src: an SVG picture. To animate its parts, add it with split: true', still: true, group: 'shape' },
    ...SIZED(0, 0), fit: choice('cover', ['cover', 'contain', 'fill'], 'how the picture fills its width and height', { group: 'shape' }), radius: number(0, 'px', 'of the corners', { min: 0, group: 'shape' }),
  },
  video: {
    src: { kind: 'media', rest: '', about: 'media id', still: true, group: 'shape' },
    ...SIZED(0, 0), fit: choice('cover', ['cover', 'contain', 'fill'], 'how the picture fills its width and height', { group: 'shape' }), radius: number(0, 'px', 'of the corners', { min: 0, group: 'shape' }),
    skip: SKIP('starts this far into the clip'),
  },
  cels: {
    ...SIZED(1000, 1000),
    cels: { kind: 'object', rest: [], about: 'drawings, one after another: [{at, svg}] or [{at, use}] to show an earlier one again', still: true, group: 'draw' },
    boil: number(0, 'px', 'redraws lines a little differently on every new drawing', { min: 0, group: 'draw' }),
  },
  shader: {
    ...SIZED(0, 0),
    code: { kind: 'code', rest: '', about: 'GLSL: vec4 paint(vec2 p, vec2 uv, float t) returning linear colour. p is in film pixels from the centre', still: true, group: 'shape' },
    values: { kind: 'object', rest: {}, about: 'numbers and colours the code reads as uniforms; they can be animated', still: true, group: 'shape' },
    skip: SKIP('its t begins this far in'),
  },
  web: {
    ...SIZED(0, 0),
    html: { kind: 'code', rest: '', about: 'HTML and CSS. CSS animations follow the film’s time', still: true, group: 'shape' },
    component: { kind: 'text', rest: '', about: 'instead of html: a .tsx or .ts file in the film’s code folder, React or Remotion', still: true, group: 'shape' },
    values: { kind: 'object', rest: {}, about: 'props for the component; they can be animated', still: true, group: 'shape' },
    skip: SKIP('starts this far into its animation'),
  },
  adjust: {},
  camera: {
    zoom: number(1, '×', 'the lens; 2 is twice as close', { min: 0.01, step: 0.01, group: 'camera' }),
    fov: number(40, '°', 'how strongly depth shows', { min: 1, max: 160, group: 'camera' }),
    focus: number(0, 'px', 'the z that is sharp', { group: 'camera' }),
    aperture: number(0, 'px', 'blur of a layer 1000 px out of focus', { min: 0, group: 'camera' }),
    shake: number(0, 'px', 'hand-held movement', { min: 0, group: 'camera' }),
  },
  sound: {
    src: { kind: 'media', rest: '', about: 'media id', still: true, group: 'sound' },
    make: choice('', ['', 'whoosh', 'riser', 'impact', 'click', 'tick', 'swell', 'drone'], 'instead of src: a sound made here, no samples to license', { group: 'sound' }),
    lands: number(-1, 'ms', 'when the made sound is loudest, within the parent. Sets the start for you', { still: true, group: 'sound' }),
    weight: share(0.5, 'of a made sound: 0 light, 1 heavy', { still: true, group: 'sound' }),
    pitch: number(0, 'Hz', 'of a swell or drone; 0 is its usual one', { min: 0, still: true, group: 'sound', zero: 'usual' }),
    gain: number(0, 'dB', 'loudness', { min: -80, max: 24, group: 'sound' }),
    pan: number(0, '', '-1 left, 1 right', { min: -1, max: 1, step: 0.01, group: 'sound' }),
    skip: SKIP('starts this far into the sound', 'sound'),
    fadeIn: number(0, 'ms', 'rises from silence', { min: 0, still: true, group: 'sound' }),
    fadeOut: number(0, 'ms', 'falls to silence', { min: 0, still: true, group: 'sound' }),
    duck: number(0, 'dB', 'other sounds of role voice or effect push this one down by up to this much', { min: 0, still: true, group: 'sound' }),
    role: choice('effect', ['music', 'voice', 'effect', 'room'], 'what it does in the mix', { group: 'sound' }),
  },
} satisfies Record<string, Record<string, Spec>>;

export type LayerType = keyof typeof TYPES;

const WHEEL = (about: string): Record<string, Spec> => ({
  [`${about}Hue`]: number(0, '°', `colour pushed into the ${about}`, { min: 0, max: 360 }),
  [`${about}Color`]: share(0, `how much of it`),
  [`${about}Lift`]: number(0, '', `brightness of the ${about}`, { min: -1, max: 1, step: 0.01 }),
});
export const HUES = { red: 29, orange: 55, yellow: 105, green: 145, aqua: 195, blue: 264, purple: 300, magenta: 330 } as const;

/** Effects run in order on the drawn layer, in film pixels. On an adjust layer they change everything behind it. */
export const EFFECTS: Record<string, { about: string; params: Record<string, Spec> }> = {
  blur: { about: 'soft focus', params: { radius: number(12, 'px', 'how soft', { min: 0 }) } },
  streak: { about: 'blur in one direction', params: { length: number(80, 'px', 'how long', { min: 0 }), angle: number(0, '°', 'direction') } },
  rush: { about: 'blur towards a point, as in a fast push', params: { amount: share(0.15, 'how strong'), x: number(0, 'px', 'centre'), y: number(0, 'px', 'centre') } },
  glow: { about: 'light that spills over', params: { radius: number(40, 'px', 'how far', { min: 0 }), strength: number(0.6, '', 'how bright', { min: 0, step: 0.01 }), threshold: share(0, 'only parts brighter than this'), color: { kind: 'color', rest: '#ffffff', about: 'tint of the light' } } },
  shadow: { about: 'a cast shadow', params: { x: number(0, 'px', 'offset'), y: number(18, 'px', 'offset'), blur: number(30, 'px', 'softness', { min: 0 }), color: { kind: 'color', rest: '#000000', about: 'colour' }, opacity: share(0.4, 'strength') } },
  outline: { about: 'a line around the layer', params: { width: number(6, 'px', 'thickness', { min: 0, max: 60 }), color: { kind: 'color', rest: '#ffffff', about: 'colour' } } },
  fill: { about: 'one flat colour in the layer’s shape', params: { color: { kind: 'color', rest: '#ffffff', about: 'colour' }, amount: share(1, 'how much') } },
  duotone: { about: 'dark parts one colour, light parts another', params: { dark: { kind: 'color', rest: '#141432', about: 'for the shadows' }, light: { kind: 'color', rest: '#ffd9a0', about: 'for the lights' }, amount: share(1, 'how much') } },
  grain: { about: 'film grain, new on every frame; also hides banding', params: { amount: number(0.04, '', 'how strong', { min: 0, max: 1, step: 0.005 }), size: number(1.5, 'px', 'grain size', { min: 0.5, max: 20, step: 0.1 }), color: share(0.15, 'coloured grain') } },
  vignette: { about: 'darker corners', params: { amount: share(0.35, 'how dark'), size: share(0.75, 'where it starts'), softness: share(0.6, 'how gradual') } },
  warp: { about: 'pushes the picture around like water or heat', params: { amount: number(30, 'px', 'how far'), size: number(240, 'px', 'of the waves', { min: 1 }), speed: number(0.4, '', 'how fast it flows', { step: 0.05 }), detail: number(2, '', 'fine structure', { min: 1, max: 5, step: 1 }) } },
  wave: { about: 'bends the picture in even waves', params: { amount: number(20, 'px', 'height'), length: number(300, 'px', 'from crest to crest', { min: 1 }), speed: number(0.5, '', 'crests per second', { step: 0.05 }), angle: number(0, '°', 'direction the waves run') } },
  split: { about: 'red and blue slide apart, as on a cheap lens', params: { amount: number(8, 'px', 'how far'), angle: number(0, '°', 'direction') } },
  lens: { about: 'bulges or pinches the picture', params: { amount: number(0.15, '', 'above 0 bulges, below 0 pinches', { min: -1, max: 1, step: 0.01 }) } },
  pixels: { about: 'big square pixels', params: { size: number(24, 'px', 'of a pixel', { min: 1 }) } },
  dots: { about: 'printed as dots', params: { size: number(12, 'px', 'between dots', { min: 2 }), angle: number(30, '°', 'of the screen'), color: { kind: 'color', rest: '#111111', about: 'of the ink' }, paper: { kind: 'color', rest: '#00000000', about: 'behind the dots' } } },
  sweep: { about: 'a bar of light crosses', params: { progress: share(0, 'where the bar is'), angle: number(20, '°', 'slant'), width: number(200, 'px', 'of the bar', { min: 1 }), strength: number(0.8, '', 'how bright', { min: 0, step: 0.05 }), color: { kind: 'color', rest: '#ffffff', about: 'of the light' } } },
  wipe: { about: 'uncovers the layer behind a soft edge', params: { progress: share(1, '0 hidden, 1 shown'), angle: number(0, '°', 'direction of travel'), softness: number(60, 'px', 'of the edge', { min: 0 }) } },
  dissolve: { about: 'uncovers the layer in ragged patches, like ink spreading', params: { progress: share(1, '0 hidden, 1 shown'), size: number(180, 'px', 'of the patches', { min: 2 }), softness: share(0.15, 'of the edge'), x: number(0, 'px', 'starts here when spread is above 0'), y: number(0, 'px', 'starts here'), spread: share(0, '1 grows from that point, 0 everywhere at once') } },
  sharpen: { about: 'crisper edges', params: { amount: number(0.5, '', 'how much', { min: 0, step: 0.05 }) } },
  grade: {
    about: 'colour grading: first correct, then create. Works in linear light',
    params: {
      exposure: number(0, '', 'in stops', { min: -5, max: 5, step: 0.05 }),
      temperature: number(0, '', 'above 0 is warmer', { min: -100, max: 100 }), tint: number(0, '', 'above 0 is more magenta', { min: -100, max: 100 }),
      black: share(0, 'output level of black'), white: share(1, 'output level of white'),
      contrast: number(1, '', 'around middle grey', { min: 0.25, max: 4, step: 0.01 }),
      curve: { kind: 'object', rest: null, about: 'tone curve [[0,0],…,[1,1]] on linear brightness', still: true },
      ...WHEEL('shadows'), ...WHEEL('midtones'), ...WHEEL('highlights'), ...WHEEL('overall'),
      balance: number(0, '', 'moves the borders between shadows, midtones and highlights', { min: -1, max: 1, step: 0.01 }), blend: share(0.5, 'softens those borders'),
      ...Object.fromEntries(Object.keys(HUES).flatMap((hue) => [
        [`${hue}Shift`, number(0, '°', `turns the ${hue}s to another hue`, { min: -180, max: 180 })],
        [`${hue}Sat`, number(1, '×', `strength of the ${hue}s`, { min: 0, max: 2, step: 0.01 })],
        [`${hue}Light`, number(0, '', `brightness of the ${hue}s`, { min: -1, max: 1, step: 0.01 })],
      ])),
      saturation: number(1, '×', 'strength of all colours', { min: 0, max: 2, step: 0.01 }),
    },
  },
  lut: { about: 'a look from a .cube file', params: { src: { kind: 'media', rest: '', about: 'media id of the file', still: true }, amount: share(1, 'how much'), takes: choice('sRGB', ['sRGB', 'ACEScct'], 'what the file was made for: sRGB, or ACEScct, which also holds light brighter than white', { still: true }) } },
};

/** The properties a layer of this type can have. */
export function specsOf(type: LayerType): Record<string, Spec> {
  if (type === 'sound') return { ...pick('hidden', 'locked', 'note', 'link'), ...TYPES.sound };
  if (type === 'camera') return { ...pick('x', 'y', 'z', 'rotation', 'rotationX', 'rotationY', 'hidden', 'locked', 'note'), ...TYPES.camera };
  if (type === 'adjust') return pick('opacity', 'matte', 'matteBy', 'hidden', 'locked', 'note', 'link');
  return { ...COMMON, ...TYPES[type] };
}
const pick = (...names: string[]) => Object.fromEntries(names.map((n) => [n, COMMON[n]!]));

/** Structure rather than properties: handled by the editor itself. */
export const STRUCTURE = ['id', 'type', 'at', 'length', 'layers', 'effects', 'units'];

export const isAnimated = (value: unknown): value is { keys?: Key[]; expr?: string; value?: unknown } =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && (Array.isArray((value as { keys?: unknown }).keys) || typeof (value as { expr?: unknown }).expr === 'string');

/** A group whose layers are clips one after another. */
export const isTrack = (layer: Layer | null | undefined): layer is Layer & { track: 'picture' | 'sound'; layers: Layer[] } => layer?.type === 'group' && (layer.track === 'picture' || layer.track === 'sound');
/** A sound, or a group with nothing but sounds in it. */
export const isHeard = (layer: Layer): boolean => layer.type === 'sound' || (layer.type === 'group' && (layer.track === 'sound' || (!!layer.layers?.length && layer.layers.every(isHeard))));
/** How far into its content a layer starts. */
export const skipOf = (layer: Layer | null | undefined): number => Number(layer?.skip ?? 0);

export function newFilm(name: string, more: Partial<Film> = {}): Film {
  return { jatraa: FORMAT, name, width: 1920, height: 1080, fps: 30, length: 10_000, background: '#101014', layers: [], ...more };
}

/** The layers that need a file: they show it, are written in it, or have an effect that uses it. */
export const usersOf = (film: Film, { id, kind, family }: Media): string[] => [...walk(film.layers)].filter(({ layer }) => (kind === 'font' ? layer.font === family : layer.src === id || layer.effects?.some((e) => e.src === id))).map(({ layer }) => layer.id);

/** Every layer with its parent, back to front. */
export function* walk(layers: Layer[], parent: Layer | null = null): Generator<{ layer: Layer; parent: Layer | null; index: number }> {
  for (const [index, layer] of layers.entries()) {
    yield { layer, parent, index };
    if (layer.layers) yield* walk(layer.layers, layer);
  }
}
