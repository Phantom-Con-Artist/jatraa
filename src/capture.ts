import type { Timeline } from './timeline.ts';

export type Action =
  | { type: 'click' | 'hover'; selector: string }
  | { type: 'type'; selector: string; text: string }
  | { type: 'press'; key: string }
  | { type: 'scroll'; y: number };

/** A change to try out. It survives seeking, but never touches the source files. */
export interface Patch {
  /** Elements whose animations to change. Required unless only css is given. */
  selector?: string;
  /** Limit to one CSS animation name, transition property or animation id. */
  name?: string;
  durationMs?: number;
  delayMs?: number;
  easing?: string;
  keyframes?: Array<Record<string, string | number>>;
  /** Extra stylesheet, applied after the page's own styles. */
  css?: string;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Inspection {
  atUs: number;
  selector: string;
  box: Box;
  props: Record<string, number | string>;
  animations: Array<{ kind: string; name: string; state: string; progress: number | null }>;
}

/**
 * What a motion source must provide. The browser is the first adapter;
 * Blender or video files can be added without changing anything above this line.
 */
export interface Capture {
  readonly nowUs: number;
  seek(us: number): Promise<void>;
  record(fromUs: number, toUs: number): Promise<Timeline>;
  inspect(selector: string): Promise<Inspection[]>;
  screenshot(clip?: Box, scale?: number): Promise<Buffer>;
  act(action: Action, atUs: number): Promise<void>;
  patch(patch: Patch): Promise<void>;
  close(): Promise<void>;
}
