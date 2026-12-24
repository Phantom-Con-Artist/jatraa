/**
 * What is said between a film's drawing and the stage that holds a live page.
 * The stage has an address of its own, so the page in it cannot reach the program around it.
 * Moments are milliseconds of the page's own time, lengths are its CSS pixels.
 */

export type Values = Record<string, unknown>;

/** Something done in the page, as by a person. */
export interface Act {
  id: string;
  at: number; length: number;
  do: string;
  /** Where: an element, and how far from its middle, or a point counted from the middle of the page. */
  on?: string; x?: number; y?: number;
  text?: string; key?: string; to?: string | number; count?: number;
  /** How long the pointer is on its way there. */
  go?: number;
  ease?: unknown;
}
/** How the pointer goes about it. */
export interface Pointer { startX: number; startY: number; pace: number; bend: number; touch: boolean }
/** The pointer’s name among the elements. */
export const POINTER = '>pointer';
/** What the pointer does at a moment. */
export interface Pointing {
  /** How far the button is down, from 0 to 1. */
  press: number;
  shape: string;
  /** A finger can only be seen when it touches: 0 far, 1 there. */
  near: number;
  /** How fast it goes, in pixels a millisecond. */
  speed: [x: number, y: number];
  /** Where it was pressed lately, how long ago, and on what. */
  clicks: Array<{ x: number; y: number; ago: number; on: Riding }>;
  on: Riding;
}
/** The named elements that it belongs to, and how much: while it is on its way it leaves one and comes to another. */
export type Riding = Array<[id: string, index: number, share: number]>;

/** An element of the page that the film knows by a name of its own. */
export interface Named {
  id: string; select: string;
  /** The film wants to know where each letter of its text is. */
  split?: boolean;
  /** Its animations and those of what is in it run by a time of their own: moments of the page, and which moment they show then. */
  time?: Array<[at: number, shows: number]>;
}

export interface Setup {
  fps: number;
  /** The moments of the page at which the film's frames look at it, in order. The page is given frames at these, and more in between. */
  steps: Float64Array;
  /** How long the page is seen. */
  length: number;
  named: Named[];
  acts: Act[];
  pointer: Pointer | null;
  /** Light or dark, for pages that have both. */
  scheme: string;
  /** What the film hands to the page, and from which moment on. */
  values: Array<[at: number, values: Values]>;
  /** How large the page is, and from which moment on. */
  sizes: Array<[at: number, width: number, height: number]>;
  /** Keeps a second page ready at the beginning, for going back in time. */
  spare: boolean;
}

/** How the film changes an element inside the page, at one moment. */
export interface Inside { id: string; text?: string; style?: Record<string, string>; /** For each that the selector finds, or the same for all: how it is moved from where the page has it. */ moves?: Move[] }
export interface Move { x: number; y: number; rotation: number; scaleX: number; scaleY: number; skew: number; anchorX: number; anchorY: number; opacity: number; blur: number }

/** The page at one moment: how large it is, what it is told, and what the film changes in it. */
export interface Look { t: number; width: number; height: number; values: Values; inside: Inside[] }

/** Something to be drawn: the page without what was lifted out of it, or a lifted element. */
export interface Cell {
  id?: string;
  /** Only this one of the elements that the selector finds. */
  index?: number;
  /** Only its background, edge and shadow, or only what is in it. */
  part?: 'box' | 'text';
  /** From the page's pixels to those of the picture: x · kx + x0. */
  kx: number; ky: number; x0: number; y0: number;
  /** What of the picture can be seen at most. */
  within: [left: number, top: number, right: number, bottom: number];
  /** A colour behind the page. */
  fill?: string;
}

export interface Want extends Look { n: number; cells: Cell[]; /** Elements that are not to be seen where the page has them. */ hide: string[] }

/** Where an element is in the page. */
export interface Spot {
  x: number; y: number; width: number; height: number;
  /** All that it paints, with shadows. */
  ink: [left: number, top: number, right: number, bottom: number];
  /** 0 when nobody can see it. */
  opacity: number;
  text?: string;
  /** The nearest named element that it lies in. */
  in?: [id: string, index: number];
  /** Of an element whose text is split: left, top, right and bottom of each letter, and which word and which line it belongs to. */
  glyphs?: number[];
  /** It also has a background, an edge or a shadow of its own. */
  boxed?: boolean;
  /** Of the pointer. */
  pointing?: Pointing;
}
/** A piece of a picture: where it lies on the sheet, and which part of the cell it shows. */
export interface Piece { cell: number; /** Which of the elements that the selector finds. */ index: number; sheet: number; at: [x: number, y: number]; x: number; y: number; width: number; height: number }

export interface Got {
  n: number; t: number;
  sheets: ImageBitmap[];
  pieces: Piece[];
  /** Every named element, by the film's name for it. */
  spots: Record<string, Spot[]>;
  /** The page's size with all that can be scrolled to. */
  room: [width: number, height: number];
  /** Nothing in the page changes by itself before this moment. */
  until: number;
}

/** What a page is waiting for, as its keeper sees it. */
export interface Traffic {
  /** Requests that are open, and how many of them are pictures, fonts, styles or scripts. Those always end. */
  open: number; files: number;
  /** What a page only asks for because somebody might go there. */
  early: number;
  /** Goes up with everything that begins or ends. */
  moves: number;
}

/** Something that went wrong in a page although it can be shown. */
export interface Remark { kind: 'error' | 'missing' | 'blocked' | 'act' | 'note'; text: string; where?: string; /** Nothing sensible can be seen because of it. */ fatal?: boolean }

/** Something in a page that the film can take hold of, or that a person could use. In the page's pixels, from its top left corner. */
export interface Item {
  select: string;
  /** button, link, heading, text, picture, box, section … */
  kind: string;
  /** Its words, or what a screen reader would call it. */
  name: string;
  x: number; y: number; width: number; height: number;
  /** In how many of the others it lies. */
  deep: number;
  does?: 'click' | 'type' | 'choose' | 'scroll';
  /** Only to be seen after scrolling. */
  away?: boolean;
  /** Something cuts it off or hides it. */
  covered?: boolean;
  /** The film's own name for it. */
  known?: string;
  /** What finds all that are like it, and how many there are. */
  all?: [select: string, count: number];
}
export interface Outline {
  title: string;
  /** The page's size with all that can be scrolled to, and how far it is scrolled. */
  room: [width: number, height: number]; scrolled: [x: number, y: number];
  items: Item[];
  /** So many more were left out, and so many cannot be seen at this moment. */
  left: number; hidden: number;
  /** The selector that found nothing. */
  lost?: string;
}

export type ToStage =
  | { setup: Setup }
  | { want: Want }
  /** Nobody waits for these any more. */
  | { drop: number[] }
  /** Where elements are at many moments, without drawing. */
  | { follow: { n: number; looks: Look[] } }
  /** Tells what is in the page. */
  | { outline: { n: number; look: Look; within?: string } };

export type FromStage =
  | { hello: true }
  | { ready: { title: string } }
  | { got: Got }
  | { followed: { n: number; spots: Array<Record<string, Spot[]>>; until: number[] } }
  | { outlined: { n: number; outline: Outline } }
  | { failed: { n: number; why: string } }
  /** It is still at work. */
  | { busy: true }
  /** Something went wrong in the page, or is missing. It may still look right. */
  | { remark: Remark }
  /** All that still counts after its instructions have changed. */
  | { remarks: Remark[] };

/** Files that a browser does not understand as they are, and the mark of a request that wants them as a script. */
export const SOURCES = /\.(tsx?|jsx)$/i;
export const AS_SCRIPT = 'as-script';
/** Where the parts that Jatraa adds to a page are served, next to the page's own files. */
export const OWN = '/.jatraa/';
