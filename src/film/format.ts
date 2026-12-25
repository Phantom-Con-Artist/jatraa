import type { Ease } from './ease.ts';
import { ACTS } from './web/acts.ts';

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

/** Values one glyph, word, line, child, copy or match differs by. Positions add, scale and opacity multiply. */
export interface Delta {
  x?: number | string; y?: number | string; z?: number | string;
  rotation?: number | string; rotationX?: number | string; rotationY?: number | string;
  scale?: number | string; scaleX?: number | string; scaleY?: number | string; skew?: number | string;
  opacity?: number | string; blur?: number | string; color?: string;
}

/** Moves the parts of a layer one after another. */
export interface Unit {
  by: 'glyph' | 'word' | 'line' | 'child' | 'copy' | 'match';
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
  /** How loud its sound is in a finished file, in LUFS. Null leaves it as it was mixed; without it, it is -14. */
  loudness?: number | null;
  /** Rules that edits and checks must respect. */
  brand?: { colors?: string[]; fonts?: string[]; locked?: string[]; notes?: string };
  /** The idea in words: brief, direction, storyboard. Agents keep it up to date. */
  plan?: Record<string, unknown>;
}

export type Kind = 'number' | 'color' | 'paint' | 'path' | 'text' | 'choice' | 'flag' | 'code' | 'media' | 'curve' | 'object';
export interface Spec {
  kind: Kind;
  /** The value when nothing is set. */
  rest: unknown;
  about: string;
  unit?: 'px' | '°' | '×' | 'ms' | 's' | 'em' | 'dB' | 'Hz' | 'oct' | ': 1' | '';
  min?: number; max?: number; step?: number;
  options?: readonly string[];
  /** Cannot change over time. */
  still?: boolean;
  /** Can have keys, but neither a rule nor a value of the film: something has to be worked out from all of it at once. */
  keyed?: boolean;
  /** Which part of the properties panel it belongs to. */
  group?: string;
  /** What 0 stands for, when it is not simply nothing. */
  zero?: string;
  /** Of a curve: what lies along its bottom. */
  over?: 'light' | 'level' | 'hue' | 'strength';
}

const number = (rest: number, unit: Spec['unit'], about: string, more: Partial<Spec> = {}): Spec => ({ kind: 'number', rest, unit, about, ...more });
const choice = (rest: string, options: readonly string[], about: string, more: Partial<Spec> = {}): Spec => ({ kind: 'choice', rest, options, about, still: true, ...more });
const share = (rest: number, about: string, more: Partial<Spec> = {}) => number(rest, '', about, { min: 0, max: 1, step: 0.01, ...more });
const decibels = (rest: number, about: string, min: number, max: number, more: Partial<Spec> = {}) => number(rest, 'dB', about, { min, max, step: 0.5, ...more });
const hertz = (rest: number, about: string, more: Partial<Spec> = {}) => number(rest, 'Hz', about, { min: 20, max: 20_000, step: 10, ...more });
const curve = (over: Spec['over'], min: number, max: number, about: string): Spec => ({ kind: 'curve', rest: null, over, min, max, about, still: true });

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
  along: { kind: 'path', rest: '', about: 'an SVG path to travel on, from its pin; measure "values" says at which progress its corners lie', group: 'place' },
  progress: share(0, 'how far along that path, by distance', { group: 'place' }),
  orient: { kind: 'flag', rest: false, about: 'points the layer in the direction of travel', still: true, group: 'place' },
  opacity: share(1, '0 hidden, 1 solid', { group: 'look' }),
  blur: number(0, 'px', 'softness', { min: 0, group: 'look' }),
  blend: choice('normal', BLENDS, 'how it mixes with what is behind', { group: 'look' }),
  pin: choice('center', PINS, 'this point of the layer sits on the same point of its parent; x and y move it from there. So at the right and the bottom, numbers below 0 bring it inwards', { group: 'place' }),
  clock: number(0, 'ms', 'time inside the layer; set keys to slow, stop or reverse its content', { group: 'time' }),
  hold: number(1, '', 'shows each drawing for this many frames; 2 is animation on twos', { min: 1, step: 1, still: true, group: 'time' }),
  motionBlur: { kind: 'flag', rest: true, about: 'blurs with speed', still: true, group: 'time' },
  matte: { kind: 'text', rest: '', about: 'id of a layer that decides where this one shows. That layer is then not drawn itself', still: true, group: 'look' },
  matteBy: choice('alpha', ['alpha', 'luma', 'alpha-inverted', 'luma-inverted'], 'what of the matte counts', { group: 'look' }),
  hidden: { kind: 'flag', rest: false, about: 'not drawn', still: true, group: 'layer' },
  locked: { kind: 'flag', rest: false, about: 'agents may not change it', still: true, group: 'layer' },
  note: { kind: 'text', rest: '', about: 'what it is for', still: true, group: 'layer' },
  link: { kind: 'text', rest: '', about: 'clips on tracks with the same word here belong together, such as a picture and its sound: they are moved, trimmed and split as one', still: true, group: 'layer' },
  transition: { kind: 'object', rest: null, about: 'of a clip on a track: how it takes over from the clip before it, or comes when there is none. See transition', still: true, group: 'transition' },
  ending: { kind: 'object', rest: null, about: 'the same for its end, where no other clip takes over', still: true, group: 'transition' },
  copies: { kind: 'object', rest: null, about: 'repeats the layer, see copies', still: true, group: 'copies' },
};

/** Ways in which one clip becomes the next. */
export const PASSAGES = ['dissolve', 'dip', 'flash', 'blur', 'wipe', 'iris', 'clock', 'ink', 'push', 'slide', 'reveal', 'zoom', 'whip', 'pixels', 'glitch'] as const;
export type Passage = (typeof PASSAGES)[number];
/** Fields of `transition` and `ending`. Sounds only have a length and a place. */
export const TRANSITION: Record<string, Spec> = {
  type: choice('dissolve', PASSAGES, 'how one picture becomes the other'),
  length: number(500, 'ms', 'how long it takes', { min: 1, still: true }),
  align: choice('center', ['center', 'before', 'after'], 'where it lies: around the cut, before it, or after it'),
  angle: number(0, '°', 'which way it goes: 0 to the right, 90 down', { still: true }),
  softness: number(60, 'px', 'of the edge', { min: 0, still: true }),
  color: { kind: 'color', rest: '#000000', about: 'what it goes through. A flash is white unless this is set', still: true },
  size: number(120, 'px', 'of the patches', { min: 2, still: true }),
  count: number(1, '', 'so many edges side by side, as with blinds', { min: 1, max: 100, step: 1, still: true }),
  x: number(0, 'px', 'its middle, from that of the picture', { still: true }), y: number(0, 'px', 'below the middle', { still: true }),
};
/** What each kind of transition is, and which of the fields say more about it. */
export const PASSAGE_NOTES: Record<Passage, { about: string; uses: string[] }> = {
  dissolve: { about: 'one fades into the other: time has passed, or a thought goes on', uses: [] },
  dip: { about: 'fades through a colour: the end of a chapter', uses: ['color'] },
  flash: { about: 'burns out in light and comes back', uses: ['color'] },
  blur: { about: 'out of focus and back', uses: ['size'] },
  wipe: { about: 'an edge uncovers the new picture', uses: ['angle', 'softness', 'count'] },
  iris: { about: 'a circle opens', uses: ['x', 'y', 'softness'] },
  clock: { about: 'an edge turns around like the hand of a clock', uses: ['x', 'y', 'softness'] },
  ink: { about: 'uncovers it in ragged patches, like ink that spreads', uses: ['size'] },
  push: { about: 'the new picture pushes the old one out', uses: ['angle'] },
  slide: { about: 'the new picture slides over the old one', uses: ['angle'] },
  reveal: { about: 'the old picture slides away from the new one', uses: ['angle'] },
  zoom: { about: 'flies through the old picture into the new one', uses: ['x', 'y'] },
  whip: { about: 'the camera is torn around from one to the other', uses: ['angle'] },
  pixels: { about: 'breaks into squares and comes together again', uses: ['size'] },
  glitch: { about: 'the picture tears for a moment, as with a bad signal', uses: [] },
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

const SKIP = (about: string, group = 'time') => number(0, 'ms', about, { min: 0, still: true, keyed: true, group });
const SPEED: Record<string, Spec> = { speed: number(1, '×', 'how fast it plays: 2 twice as fast, 0.5 slow motion, 0 stands still, -1 backwards. Keys make a ramp. The edit "speed" also fits the length and the sound', { min: -100, max: 100, step: 0.05, keyed: true, group: 'time' }) };
const SIZED = (width: number, height: number): Record<string, Spec> => ({
  width: number(width, 'px', 'width', { min: 0, group: 'shape', ...(!width && { zero: 'auto' }) }),
  height: number(height, 'px', 'height', { min: 0, group: 'shape', ...(!height && { zero: 'auto' }) }),
});

export const TYPES = {
  group: {
    ...SIZED(0, 0), clip: { kind: 'flag', rest: false, about: 'cuts off what leaves its width and height', still: true, group: 'shape' }, radius: number(0, 'px', 'of the corners it cuts to', { min: 0, group: 'shape' }), sort: choice('order', ['order', 'depth'], 'depth draws far layers first', { group: 'layer' }),
    skip: SKIP('starts this far into its content'), ...SPEED,
    track: choice('', ['', 'picture', 'sound'], 'makes the group a track: what is in it are clips, which follow one another on whole frames and never overlap', { group: 'layer' }),
    steady: { kind: 'flag', rest: false, about: 'of a track: it stays as it is when time is put in or taken out elsewhere, as music should', still: true, group: 'layer' },
    gain: number(0, 'dB', 'loudness of all that is heard in it', { min: -80, max: 24, group: 'sound' }),
    pan: number(0, '', 'of all that is heard in it: -1 left, 1 right', { min: -1, max: 1, step: 0.01, group: 'sound' }),
    duck: number(0, 'dB', 'voices and effects elsewhere push all that is heard in it down by up to this much', { min: 0, still: true, group: 'sound' }),
  },
  text: FONT,
  shape: {
    shape: choice('rect', ['rect', 'ellipse', 'polygon', 'star', 'path'], 'what it is', { group: 'shape' }),
    ...SIZED(400, 400),
    radius: number(0, 'px', 'of the corners', { min: 0, group: 'shape' }),
    points: number(5, '', 'corners of a polygon, tips of a star', { min: 3, max: 200, step: 1, group: 'shape' }),
    inner: share(0.5, 'how deep a star is cut', { group: 'shape' }),
    path: { kind: 'path', rest: '', about: 'an SVG path around 0,0; keys morph it. Its numbers can be rules: "M {a.cx} {a.cy} L {b.cx} {b.cy}" always joins a and b', group: 'shape' },
    morph: choice('straight', ['straight', 'bend'], 'how keys on path change into each other. bend turns and bends the line, so that it keeps its length while it curls up into a ring; straight moves its points the shortest way', { still: true, group: 'shape' }),
    fill: { kind: 'paint', rest: '#ffffff', about: 'colour, or a gradient: {gradient: "linear", "radial" or "conic", angle: 90, x: 0.5, y: 0.5, radius: 0.5, stops: [[0, "#fff"], [1, "#888"]]}', group: 'look' },
    stroke: { kind: 'paint', rest: '#00000000', about: 'line colour or gradient', group: 'look' },
    strokeWidth: number(0, 'px', 'line width', { min: 0, group: 'look' }),
    cap: choice('round', ['round', 'butt', 'square'], 'line ends', { group: 'look' }),
    join: choice('round', ['round', 'miter', 'bevel'], 'line corners', { group: 'look' }),
    dash: number(0, 'px', 'length of dashes; 0 draws a whole line', { min: 0, group: 'look' }),
    gap: number(0, 'px', 'between dashes; 0 is the same as the dash', { min: 0, group: 'look', zero: 'as dash' }),
    dashOffset: number(0, 'px', 'moves the dashes along', { group: 'look' }),
    trimStart: share(0, 'draws the line from here. 0 is the top of an ellipse, the top left corner of a rect and the first tip of a star, and the line runs clockwise', { group: 'draw' }),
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
    skip: SKIP('starts this far into the clip'), ...SPEED,
    between: choice('nearest', ['nearest', 'mix'], 'in slow motion: shows each picture until the next, or mixes the two', { group: 'time' }),
  },
  cels: {
    ...SIZED(1000, 1000),
    cels: { kind: 'object', rest: [], about: 'drawings, one after another: [{"at": 0, "svg": "<svg …>"}, {"at": "3f", "svg": …}, {"at": "6f", "use": 0}]; use shows one of this list again, by its number, and the first is 0', still: true, group: 'draw' },
    boil: number(0, 'px', 'redraws lines a little differently on every new drawing', { min: 0, group: 'draw' }),
  },
  shader: {
    ...SIZED(0, 0),
    code: { kind: 'code', rest: '', about: 'GLSL: vec4 paint(vec2 p, vec2 uv, float t) returning linear colour. p is in film pixels from the centre', still: true, group: 'shape' },
    values: { kind: 'object', rest: {}, about: 'numbers and colours the code reads as uniforms; they can be animated', still: true, group: 'shape' },
    skip: SKIP('its t begins this far in'), ...SPEED,
  },
  web: {
    width: number(0, 'px', 'of the page, in its own CSS pixels; 0 is as wide as the film. Keys change its layout as when a window is resized; use scale to make it larger', { min: 0, group: 'shape', zero: 'film' }),
    height: number(0, 'px', 'of the page', { min: 0, group: 'shape', zero: 'film' }),
    src: { kind: 'text', rest: '', about: 'instead of html and code, and before them: a file in the film’s folder such as code/card.tsx or code/site/index.html, or the address of a website', still: true, group: 'shape' },
    html: { kind: 'code', rest: '', about: 'the page: HTML with its CSS and scripts. All of it runs by the film’s time', still: true, group: 'shape' },
    code: { kind: 'code', rest: '', about: 'instead of html: a React component in TSX, export default function Card({ title }) { … }', still: true, group: 'shape' },
    css: { kind: 'code', rest: '', about: 'rules added to the page', still: true, group: 'shape' },
    fill: { kind: 'color', rest: '#00000000', about: 'behind the page. Websites have white here unless this is set', group: 'look' },
    radius: number(0, 'px', 'of the corners', { min: 0, group: 'shape' }),
    scheme: choice('light', ['light', 'dark'], 'for pages that have both: which of them it shows', { group: 'look' }),
    values: { kind: 'object', rest: {}, about: 'what the page is told: props of the component, jatraa.values in scripts, var(--name) in CSS. They can be animated', still: true, group: 'shape' },
    sort: choice('order', ['order', 'depth'], 'of the elements lifted out of it: depth draws far ones first', { group: 'layer' }),
    skip: SKIP('starts this far into its content'), ...SPEED,
  },
  element: {
    select: { kind: 'text', rest: '', about: 'which part of the page: CSS such as .card, or text=Get started for the smallest element with these words, or role=button[name=Save]. It can find several', still: true, group: 'shape' },
    text: { kind: 'text', rest: '', about: 'other words in it. {expression} is worked out, as in a text layer. The page lays itself out around them', group: 'text' },
    value: number(0, '', 'a number to count with: key it and write {round(value)} in the text', { group: 'text' }),
    style: { kind: 'object', rest: {}, about: 'CSS that is changed inside the page, such as {"width": {"keys": [[0, 240], [400, 64]]}}. Whatever is around it makes room', still: true, group: 'shape' },
    lift: { kind: 'flag', rest: true, about: 'once anything about it differs from the page it is drawn apart, with depth, motion blur, effects and blending. false keeps it in the page, under whatever covers it there', still: true, group: 'shape' },
    skip: SKIP('its own animations start this far in'), ...SPEED,
  },
  act: {
    do: choice('click', ACTS, 'what a person does there, as with a mouse and a keyboard. It happens at the layer’s start, and the pointer comes there before', { group: 'act' }),
    on: { kind: 'text', rest: '', about: 'where: an element by its id in the film, or a selector as in element: ".menu button", "text=Get started", "role=textbox[name=Email]". Without it: where the pointer is, or what has the focus', still: true, group: 'act' },
    x: number(0, 'px', 'right of the middle of that. Without on it counts from the middle of the page', { still: true, group: 'act' }), y: number(0, 'px', 'below it', { still: true, group: 'act' }),
    text: { kind: 'text', rest: '', about: 'for type: the words. A line break is Enter. length is how long it takes; without it as long as a person needs', still: true, group: 'act' },
    key: { kind: 'text', rest: '', about: 'for press: Enter, Escape, Tab, ArrowDown, Backspace, Meta+K, …', still: true, group: 'act' },
    to: { kind: 'text', rest: '', about: 'for scroll: an element, "end", "start", "600" from the top, "+400" or "-400" from here, "50%". For drag: an element, or "120,0" from where it begins. For choose: the entry of a list', still: true, group: 'act' },
    count: number(1, '', 'so many clicks, or strokes of the key', { min: 1, max: 20, step: 1, still: true, group: 'act' }),
    go: number(-1, 'ms', 'how long the pointer is on its way there. -1: as long as it needs for the distance', { min: -1, still: true, group: 'act' }),
    ease: { kind: 'text', rest: 'travel', about: 'of a scroll or a drag', still: true, group: 'act' },
  },
  pointer: {
    look: choice('auto', ['auto', 'arrow', 'hand', 'text', 'touch'], 'auto is a hand on links and a caret on text, as in a browser. touch is a finger, which is only seen while it touches', { group: 'shape' }),
    size: number(28, 'px', 'height of the arrow, in the page’s pixels', { min: 1, group: 'shape' }),
    color: { kind: 'color', rest: '#111111', about: 'colour', group: 'look' },
    edge: { kind: 'color', rest: '#ffffff', about: 'the line around it', group: 'look' },
    ring: { kind: 'color', rest: '#00000000', about: 'a ring of this colour spreads from every click', group: 'look' },
    startX: share(0.7, 'where in the page it is before the first act: 0 left, 1 right', { still: true, group: 'place' }), startY: share(0.8, '0 top, 1 bottom', { still: true, group: 'place' }),
    pace: number(1, '×', 'how quickly it goes from place to place', { min: 0.1, max: 10, step: 0.05, still: true, group: 'time' }),
    bend: number(0.06, '', 'how far its way bends to the side: 0 is straight', { min: -1, max: 1, step: 0.01, still: true, group: 'place' }),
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
    skip: SKIP('starts this far into the sound', 'sound'), ...SPEED,
    keepPitch: { kind: 'flag', rest: true, about: 'at another speed it stays as high as it was; false lets it rise and fall like a tape', still: true, group: 'sound' },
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

/** What decides the place of a pixel in the colours of a cycle, and what a cell of it is printed as. */
export const CYCLES = ['light', 'color', 'place', 'middle', 'turn', 'number'] as const;
export const MARKS = ['square', 'dot', 'diamond', 'line', 'ring', 'cross'] as const;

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
  cycle: {
    about: 'colour cycling: every pixel, or halftone dot, stays where it is while the colours run through it, as in the pixel art of early games',
    params: {
      colors: { kind: 'paint', rest: { gradient: 'linear', angle: 90, stops: [[0, '#0b1a3a'], [0.45, '#1f6fb5'], [0.8, '#8fe0ff'], [1, '#ffffff']] }, about: 'the colours that run, as a gradient; its angle does not count. See-through colours leave holes' },
      steps: number(16, '', 'how many colours that makes. 0 takes just the colours of the gradient, each once', { min: 0, max: 64, step: 1 }),
      speed: number(8, '', 'colours a second; below 0 they run backwards', { step: 0.5 }),
      shift: number(0, '', 'colours further on: keys on it, with speed 0, move them to a beat', { step: 0.5 }),
      back: { kind: 'flag', rest: false, about: 'runs there and back through the colours, so that the last never meets the first', still: true },
      blend: share(1, 'how colours change: 0 jumps, 1 fades all the time'),
      by: choice('light', CYCLES, 'what decides where in the colours a pixel begins. light: how bright it is. color: the one of the colours it has; others stay as they are. place: how far along angle it lies, for flat layers. middle: how far from the middle. turn: which way from the middle. number: for a drawing in GLSL that says it itself, as vec4(i, 0, 0, 1) with i from 0 to 1; what has green or blue in it stays as drawn'),
      repeat: number(1, '×', 'for light, number and turn: how often the colours follow each other from dark to light, or once around', { min: 0.1, max: 64, step: 0.5 }),
      angle: number(90, '°', 'for place: the way they run; 90 is down'), length: number(400, 'px', 'for place and middle: from one round of colours to the next', { min: 1 }),
      rough: share(0, 'for place, middle and turn: how ragged the bands are'),
      near: share(0.08, 'for color: how far a colour may be off and still count'),
      into: { kind: 'paint', rest: '#00000000', about: 'draws with these colours instead, such as those of the night; keys turn day into night. Not used while see-through' },
      size: number(6, 'px', 'of a pixel or halftone cell. 0 keeps the picture sharp', { min: 0 }),
      mark: choice('square', MARKS, 'what a cell is printed as. All but square are halftones: how large the mark is follows the light'),
      own: share(0, 'how much of the picture’s own colours stays'),
      screen: number(0, '°', 'turns the cells, as a printing screen; 15, 45 and 75 are usual'),
      swell: share(0, 'halftones: 1 lets the marks grow and shrink with the colours that pass, 0 leaves their size to the picture'),
      ink: { kind: 'flag', rest: false, about: 'halftones: large marks where it is dark, as ink on paper, instead of where it is light', still: true },
      paper: { kind: 'color', rest: '#00000000', about: 'halftones: between the marks' },
      dither: share(0, 'mixes neighbouring colours in a fixed pattern'),
    },
  },
  dots: { about: 'printed as dots', params: { size: number(12, 'px', 'between dots', { min: 2 }), angle: number(30, '°', 'of the screen'), color: { kind: 'color', rest: '#111111', about: 'of the ink' }, paper: { kind: 'color', rest: '#00000000', about: 'behind the dots' } } },
  sweep: { about: 'a bar of light crosses', params: { progress: share(0, 'where the bar is'), angle: number(20, '°', 'slant'), width: number(200, 'px', 'of the bar', { min: 1 }), strength: number(0.8, '', 'how bright', { min: 0, step: 0.05 }), color: { kind: 'color', rest: '#ffffff', about: 'of the light' } } },
  wipe: { about: 'uncovers the layer behind a soft edge', params: { progress: share(1, '0 hidden, 1 shown. The middle of the edge lies (progress - 0.5) × (width + softness) from the middle of the layer'), angle: number(0, '°', 'direction of travel'), softness: number(60, 'px', 'of the edge', { min: 0 }) } },
  dissolve: { about: 'uncovers the layer in ragged patches, like ink spreading', params: { progress: share(1, '0 hidden, 1 shown'), size: number(180, 'px', 'of the patches', { min: 2 }), softness: share(0.15, 'of the edge'), x: number(0, 'px', 'starts here when spread is above 0'), y: number(0, 'px', 'starts here'), spread: share(0, '1 grows from that point, 0 everywhere at once') } },
  sharpen: { about: 'crisper edges', params: { amount: number(0.5, '', 'how much', { min: 0, step: 0.05 }) } },
  grade: {
    about: 'colour grading: first correct, then create. Works in linear light',
    params: {
      exposure: number(0, '', 'in stops', { min: -5, max: 5, step: 0.05 }),
      temperature: number(0, '', 'above 0 is warmer; ±30 is much', { min: -200, max: 200 }), tint: number(0, '', 'above 0 is more magenta', { min: -200, max: 200 }),
      black: share(0, 'output level of black'), white: share(1, 'output level of white'),
      contrast: number(1, '', 'around middle grey', { min: 0.25, max: 4, step: 0.01 }),
      curve: curve('light', 0, 4, 'tone curve [[0,0],…,[1,1]] on linear brightness'),
      curveAll: curve('level', 0, 1, 'red, green and blue together, as levels on a scope: [[0,0],[0.25,0.18],[0.75,0.83],[1,1]] is an S'),
      curveRed: curve('level', 0, 1, 'red alone'), curveGreen: curve('level', 0, 1, 'green alone'), curveBlue: curve('level', 0, 1, 'blue alone'),
      curveHueHue: curve('hue', -180, 180, 'by hue: turns it by so many degrees. [[29,0],[55,8],[105,0]] turns only oranges; hues as in oklch()'),
      curveHueSat: curve('hue', 0, 4, 'by hue: strength, 1 as it is'), curveHueLight: curve('hue', -1, 1, 'by hue: added lightness'),
      curveLightSat: curve('light', 0, 4, 'by lightness: strength of the colours, 1 as it is'), curveSatSat: curve('strength', 0, 4, 'by strength: strength of the colours, 1 as it is'),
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

/** What every effect has besides its own settings: on which part of the picture it works, on which colours, and how much. */
export const PART: Record<string, Spec> = {
  mix: share(1, 'how much of the effect counts: 0 none, 1 all'),
  mask: choice('none', ['none', 'ellipse', 'rect', 'line', 'path'], 'works only inside this shape. line: above a straight line, as for a sky'),
  maskX: number(0, 'px', 'its middle, from that of the layer'), maskY: number(0, 'px', 'below the middle of the layer'),
  maskWidth: number(600, 'px', 'of an ellipse or rect', { min: 0 }), maskHeight: number(600, 'px', 'of an ellipse or rect', { min: 0 }),
  maskScale: number(1, '×', 'its size', { min: 0, step: 0.01 }), maskRotation: number(0, '°', 'clockwise'),
  maskPath: { kind: 'path', rest: '', about: 'for mask "path": an SVG path around its middle; keys morph it' },
  maskSoftness: number(80, 'px', 'how gradual its edge is', { min: 0 }),
  maskInvert: { kind: 'flag', rest: false, about: 'works outside the shape instead', still: true },
  pick: { kind: 'color', rest: '#00000000', about: 'works only on colours like this one, such as that of a sky or of skin' },
  pickHue: number(25, '°', 'how far a hue may be from it; 180 takes all', { min: 0, max: 180 }),
  pickSat: share(0.4, 'how far the strength of a colour may be from it; 1 takes all'),
  pickLight: share(1, 'how far the lightness may be from it; 1 takes all'),
  pickSoftness: share(0.4, 'how gradual these borders are'),
  pickBlur: number(0, 'px', 'softens the selection', { min: 0 }),
  pickInvert: { kind: 'flag', rest: false, about: 'works on all other colours instead', still: true },
};
/** Effects on a sound, or on all that is on a sound track. They too run in order. From the first reverb or echo on they hear it with its loudness and fades, and ring on past its end. */
export const SOUND_EFFECTS: Record<string, { about: string; params: Record<string, Spec> }> = {
  denoise: {
    about: 'takes away steady noise: hiss, a fan, traffic far off. It learns the noise from the quiet moments of the file, so it works on each clip by itself',
    params: { amount: decibels(12, 'how far the noise goes down. More than 20 can sound hollow', 0, 40), threshold: decibels(0, 'above 0 it takes more for noise, below 0 less', -12, 12) },
  },
  dehum: { about: 'takes away the hum of mains power and its overtones', params: { at: number(50, 'Hz', 'of the hum: 50 in most of the world, 60 in the Americas', { min: 40, max: 70, step: 0.1, still: true }), amount: decibels(30, 'how far it goes down', 0, 60), overtones: number(8, '', 'how many of them', { min: 1, max: 20, step: 1, still: true }) } },
  gate: { about: 'turns the sound down while nothing happens, such as breath and room between words', params: { threshold: decibels(-45, 'what is quieter is turned down', -90, 0), amount: decibels(18, 'by how much', 0, 80), attack: number(2, 'ms', 'how fast it opens', { min: 0.1, max: 200, step: 0.1 }), hold: number(120, 'ms', 'stays open that long', { min: 0, max: 2000, still: true }), release: number(200, 'ms', 'how slowly it closes', { min: 5, max: 3000 }) } },
  eq: {
    about: 'tone: louder or quieter low, middle and high parts',
    params: {
      cutLow: hertz(0, 'takes away all that is lower: 80 for a voice. 0 is off', { min: 0, max: 2000, zero: 'off' }),
      low: decibels(0, 'all low parts: weight', -24, 24), lowAt: hertz(110, 'below which they are', { max: 1000 }),
      lowMid: decibels(0, 'around one place: 250 to 400 Hz is mud and warmth', -24, 24), lowMidAt: hertz(300, 'where'), lowMidWidth: number(1, 'oct', 'how wide, in octaves', { min: 0.1, max: 4, step: 0.1 }),
      highMid: decibels(0, 'around another place: 2 to 5 kHz is clearness of speech', -24, 24), highMidAt: hertz(3000, 'where'), highMidWidth: number(1, 'oct', 'how wide, in octaves', { min: 0.1, max: 4, step: 0.1 }),
      high: decibels(0, 'all high parts: air', -24, 24), highAt: hertz(9000, 'above which they are', { min: 1000 }),
      cutHigh: hertz(0, 'takes away all that is higher. 0 is off', { min: 0, zero: 'off' }),
    },
  },
  deesser: { about: 'softens sharp s and sh', params: { amount: decibels(6, 'by how much at most', 0, 24), at: hertz(5500, 'above which they are', { min: 2000, max: 12_000 }) } },
  compressor: {
    about: 'evens out loud and quiet, so that every word is heard and a sound has more body',
    params: { threshold: decibels(-24, 'what is louder is held back', -70, 0), ratio: number(3, ': 1', 'how much: 3 lets through a third of what goes over', { min: 1, max: 30, step: 0.1 }), attack: number(8, 'ms', 'how fast. Slower lets beats through', { min: 0.1, max: 300, step: 0.1 }), release: number(140, 'ms', 'how slowly it lets go', { min: 5, max: 3000 }), knee: decibels(8, 'how gradually it begins', 0, 40), gain: decibels(0, 'added afterwards', -24, 36) },
  },
  drive: { about: 'overtones, as of an old amplifier: a little is warmth, much of it a broken speaker', params: { amount: decibels(8, 'how hard', 0, 40) } },
  stereo: { about: 'how far apart left and right are', params: { width: number(1, '×', '0 both the same, 1 as it is, 2 wide', { min: 0, max: 2, step: 0.05 }) } },
  echo: { about: 'repeats, quieter each time', params: { time: number(350, 'ms', 'from one to the next', { min: 1, max: 4000, still: true }), repeat: number(0.35, '', 'how loud each is against the one before', { min: 0, max: 0.95, step: 0.01, still: true }), amount: share(0.3, 'how loud the first is'), tone: share(0.5, '0 dull, 1 as clear as the sound itself', { still: true }), sides: { kind: 'flag', rest: false, about: 'they go from side to side', still: true } } },
  reverb: { about: 'the room around a sound', params: { seconds: number(1.4, 's', 'until it has died away: 0.4 a living room, 1.4 a hall, 5 a cathedral', { min: 0.1, max: 12, step: 0.1, still: true }), amount: share(0.2, 'how much of it is heard'), size: share(0.5, 'of the room', { still: true }), before: number(15, 'ms', 'until it answers. More keeps a voice in front', { min: 0, max: 300, still: true }), tone: share(0.5, '0 dark, 1 bright', { still: true }) } },
  limiter: { about: 'nothing gets louder than this', params: { ceiling: decibels(-1, 'the loudest it may be', -40, 0), gain: decibels(0, 'added before, to make it dense', -24, 36) } },
};
const MIX = { mix: share(1, 'how much of the effect counts: 0 none, 1 all. In between, the sound as it was is heard along with it') };
const whole = new Map<string, Record<string, Spec>>();
/** Everything an effect can be told. */
export function effectSpecs(type: string): Record<string, Spec> {
  let specs = whole.get(type);
  if (!specs) whole.set(type, (specs = type in SOUND_EFFECTS ? { ...SOUND_EFFECTS[type]!.params, ...MIX } : { ...EFFECTS[type]?.params, ...PART }));
  return specs;
}
/** What an effect of either kind is. */
export const effectNote = (type: string): string => (EFFECTS[type] ?? SOUND_EFFECTS[type])?.about ?? '';
/** The effects that a layer can have: those for sounds, or those for pictures. */
export const effectsFor = (layer: Layer): typeof EFFECTS => (isHeard(layer) ? SOUND_EFFECTS : EFFECTS);
/** Whether an effect leaves some of the picture as it is, by its place or by a colour near it. */
export const isLocal = (effect: Record<string, unknown>): boolean => (effect.mask ?? 'none') !== 'none' || Number(effect.pickBlur ?? 0) !== 0;

/** The properties a layer of this type can have. */
export function specsOf(type: LayerType): Record<string, Spec> {
  if (type === 'sound') return { ...pick('hidden', 'locked', 'note', 'link', 'transition', 'ending'), ...TYPES.sound };
  if (type === 'act') return { ...TYPES.act, ...pick('hidden', 'locked', 'note') };
  if (type === 'pointer') return { ...pick('x', 'y', 'z', 'scale', 'scaleX', 'scaleY', 'rotation', 'rotationX', 'rotationY', 'skew', 'opacity', 'blur', 'blend', 'motionBlur', 'matte', 'matteBy', 'hidden', 'locked', 'note'), ...TYPES.pointer };
  if (type === 'camera') return { ...pick('x', 'y', 'z', 'rotation', 'rotationX', 'rotationY', 'hidden', 'locked', 'note'), ...TYPES.camera };
  if (type === 'element') return whole.get('element') ?? (whole.set('element', { ...Object.fromEntries(Object.entries(COMMON).filter(([name]) => !['pin', 'link', 'transition', 'ending'].includes(name)).map(([name, spec]) => [name, name === 'x' || name === 'y' ? { ...spec, about: name === 'x' ? 'right of where the page has it' : 'below where the page has it' } : spec])), ...TYPES.element }), whole.get('element')!);
  if (type === 'adjust') return pick('opacity', 'matte', 'matteBy', 'hidden', 'locked', 'note', 'link', 'transition', 'ending');
  return { ...COMMON, ...TYPES[type] };
}
const pick = (...names: string[]) => Object.fromEntries(names.map((n) => [n, COMMON[n]!]));

/** Layers that others can lie in. In a page they are its named elements and whatever is laid on it; what lies in an element moves with it. */
export const holds = (layer: Pick<Layer, 'type'>): boolean => layer.type === 'group' || layer.type === 'web' || layer.type === 'element';

/** Structure rather than properties: handled by the editor itself. */
export const STRUCTURE = ['id', 'type', 'at', 'length', 'layers', 'effects', 'units'];
/** How loud a finished file is when nobody says. */
export const LOUDNESS = -14;

export const isAnimated = (value: unknown): value is { keys?: Key[]; expr?: string; value?: unknown } =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && (Array.isArray((value as { keys?: unknown }).keys) || typeof (value as { expr?: unknown }).expr === 'string');

/** A group whose layers are clips one after another. */
/** A page that somebody else has made. */
export const isWebsite = (layer: Layer | undefined): boolean => layer?.type === 'web' && /^https?:/.test(String(layer.src ?? ''));
export const isTrack = (layer: Layer | null | undefined): layer is Layer & { track: 'picture' | 'sound'; layers: Layer[] } => layer?.type === 'group' && (layer.track === 'picture' || layer.track === 'sound');
/** A sound, or a group with nothing but sounds in it. */
export const isHeard = (layer: Layer): boolean => layer.type === 'sound' || (layer.type === 'group' && (layer.track === 'sound' || (!!layer.layers?.length && layer.layers.every(isHeard))));
/** How far into its content a layer starts. */
export const skipOf = (layer: Layer | null | undefined): number => Number(layer?.skip ?? 0);

export function newFilm(name: string, more: Partial<Film> = {}): Film {
  return { jatraa: FORMAT, name, width: 1920, height: 1080, fps: 30, length: 10_000, background: '#101014', layers: [], ...more };
}

/** The layers that need a file: they show it, are written in it, or have an effect that uses it. */
export const usersOf = (film: Film, { id, kind, family, file }: Media): string[] => [...walk(film.layers)].filter(({ layer }) => {
  if (layer.type === 'web') { const text = ['html', 'code', 'css', 'values'].map((name) => (typeof layer[name] === 'object' ? JSON.stringify(layer[name]) : String(layer[name] ?? ''))).join('\n'); if (kind === 'font' ? !!family && text.includes(family) : text.includes(file) || text.includes(`media/${id}`)) return true; }
  return kind === 'font' ? layer.font === family : layer.src === id || layer.effects?.some((e) => e.src === id);
}).map(({ layer }) => layer.id);

/** Every layer with its parent, back to front. */
export function* walk(layers: Layer[], parent: Layer | null = null): Generator<{ layer: Layer; parent: Layer | null; index: number }> {
  for (const [index, layer] of layers.entries()) {
    yield { layer, parent, index };
    if (layer.layers) yield* walk(layer.layers, layer);
  }
}
