/**
 * The motion timeline: Jatraa's own format, independent of any browser or renderer.
 * All times are integer microseconds.
 */
export const TIMELINE_VERSION = 1;

/**
 * How far a value can be trusted.
 * declared:  read from the animation's own definition (exact)
 * sampled:   measured from live values on every frame (values exact, timing fitted)
 * estimated: recovered from pixels (reserved for video sources)
 */
export type Precision = 'declared' | 'sampled' | 'estimated';

export interface ElementInfo {
  id: number;
  parent: number | null;
  selector: string;
  tag: string;
  text: string;
}

export interface Easing {
  name: string;
  /** Root mean square error of the fit, 0..1. Absent when declared. */
  error?: number;
  spring?: { stiffness: number; damping: number; dampingRatio: number };
  /** Progress at evenly spaced times, given when no known easing fits. */
  points?: number[];
}

export interface PropChange {
  prop: string;
  from: number | string;
  to: number | string;
}

export interface Move {
  element: number;
  precision: Precision;
  /** css-animation, css-transition, web-animation or script */
  source: string;
  /** Animation name, transition property or animation id, as a patch needs it. */
  name?: string;
  /** Set when the motion belongs to a pseudo-element, such as ::before. */
  pseudo?: string;
  changes: PropChange[];
  /** When motion begins, after any delay. */
  startUs: number;
  /** null when it repeats forever or was still going when recording stopped. */
  endUs: number | null;
  /** Length of one iteration. */
  durationUs: number;
  /** Wait before it starts. Only declared motion has one. */
  delayUs?: number;
  iterations: number | 'infinite';
  direction?: string;
  easing: Easing;
  /** Fraction past the target, e.g. 0.16 for 16%. */
  overshoot?: number;
  /** Set when the page cancelled the animation before its end. */
  interruptedUs?: number;
  /** Declared keyframes, only when there are more than two. */
  keyframes?: Array<{ offset: number; easing: string; values: Record<string, string> }>;
  /** Measured progress at even steps through one iteration, for drawing. Only when detail is asked for. */
  curve?: number[];
}

/** Where an element is on screen: [time, x, y, width, height], stored when it changes. */
export type BoxTrack = Array<[number, number, number, number, number]>;

export interface Stagger {
  /** Indexes into moves, in start order. */
  moves: number[];
  gapUs: number;
}

export interface TimelineEvent {
  atUs: number;
  type: 'action' | 'appear' | 'disappear' | 'text' | 'audio';
  element?: number;
  detail: string;
}

export interface Timeline {
  version: typeof TIMELINE_VERSION;
  source: string;
  viewport: { width: number; height: number };
  fps: number;
  fromUs: number;
  toUs: number;
  elements: ElementInfo[];
  moves: Move[];
  staggers: Stagger[];
  events: TimelineEvent[];
  /** Things present that this timeline cannot describe. */
  blindSpots: string[];
  /** Screen boxes of moving elements by element id. Only when detail is asked for. */
  boxes?: Record<number, BoxTrack>;
}

/** The selector a patch needs to reach this motion. */
export function targetOf(timeline: Timeline, move: Move): string {
  return (timeline.elements.find((e) => e.id === move.element)?.selector ?? '?') + (move.pseudo ?? '');
}

export const toUs = (ms: number): number => Math.round(ms * 1000);

export const formatMs = (us: number): string => `${Number((us / 1000).toFixed(3))}ms`;
