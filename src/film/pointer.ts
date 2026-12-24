import type { Rgba } from './color.ts';
import { specsOf } from './format.ts';
import { multiply, place as placed, type Mat4 } from './matrix.ts';
import { parsePath, pathBounds, type Path } from './path.ts';
import type { Drawn, Props } from './scene.ts';
import { readProperty } from './track.ts';
import type { Pointing } from './web/talk.ts';

/**
 * What the pointer looks like. Everything is drawn around the point where it clicks, and is as large
 * as if the arrow were 28 pixels high.
 */

const HIGH = 28;
const ARROW = 'M0 0 L0 23.2 L5.4 18.2 L9 26.9 L13 25.2 L9.4 16.7 L16.7 16.7 Z';
const HAND = 'M-2.5 2.4 C-2.5 -0.8 2.5 -0.8 2.5 2.4 L2.5 10.6 C3.2 8.4 7.2 8.6 7.4 11.6 C8.4 9.7 12 10 12.1 13.1 C13.1 11.7 16.4 12.1 16.4 15.4 L16.4 21.6 C16.4 27 12.8 30.6 7.4 30.6 L4.6 30.6 C1.6 30.6 -0.6 29.4 -2.4 27 L-8.4 18.8 C-9.6 17.1 -9.2 15.2 -7.8 14.3 C-6.3 13.3 -4.6 13.7 -3.5 15.1 L-2.5 16.4 Z';
const FINGERS = 'M2.5 11 L2.5 16.6 M7.4 12 L7.4 16.8 M12.1 13.4 L12.1 17.4';
const GRAB = 'M-7.4 1.6 L-7.4 -7.8 C-7.4 -10.8 -3 -10.8 -3 -7.8 L-3 -10.4 C-3 -13.4 1.6 -13.4 1.6 -10.4 L1.6 -9.4 C1.6 -12.4 6.2 -12.4 6.2 -9.4 L6.2 -5.4 C6.2 -8.2 10.4 -8.2 10.4 -5.4 L10.4 3.6 C10.4 10.2 6.6 14 0.8 14 C-3.8 14 -6.8 12.2 -9 8.6 L-13.2 1.6 C-14.8 -1 -11.4 -3.4 -9.4 -1 Z';
const FIST = 'M-7.6 0.4 L-7.6 -3.4 C-7.6 -6.4 -3.2 -6.4 -3.2 -3.8 C-3 -6.8 1.4 -6.8 1.6 -4 C2 -6.6 6.2 -6.4 6.2 -3.4 C6.8 -5.4 10.4 -5 10.4 -2 L10.4 4.4 C10.4 10.2 6.8 13.6 1.2 13.6 C-3.4 13.6 -6.4 12 -8.4 8.6 L-10.4 5 C-11.8 2.4 -9.6 -0.6 -7.6 0.4 Z';
const BEAM = 'M-3.6 -11.5 C-1.4 -11.5 0 -10.7 0 -8.8 L0 8.8 C0 10.7 -1.4 11.5 -3.6 11.5 M3.6 -11.5 C1.4 -11.5 0 -10.7 0 -8.8 M0 8.8 C0 10.7 1.4 11.5 3.6 11.5';
const PULL = 'M-13 0 L-7 -6 L-7 -1.8 L7 -1.8 L7 -6 L13 0 L7 6 L7 1.8 L-7 1.8 L-7 6 Z';

interface Look { fill?: Path; line?: Path; turn?: number }
const read = (text: string): Path => parsePath(text)!;
const LOOKS: Record<string, Look> = {
  arrow: { fill: read(ARROW) }, hand: { fill: read(HAND), line: read(FINGERS) }, grab: { fill: read(GRAB) }, grabbing: { fill: read(FIST) }, text: { line: read(BEAM) }, pull: { fill: read(PULL) },
};
/** Which way things can be pulled, by the names that CSS has for it. */
const PULLS: Record<string, number> = { 'ew-resize': 0, 'col-resize': 0, 'e-resize': 0, 'w-resize': 0, 'ns-resize': 90, 'row-resize': 90, 'n-resize': 90, 's-resize': 90, 'nwse-resize': 45, 'nw-resize': 45, 'se-resize': 45, 'nesw-resize': -45, 'ne-resize': -45, 'sw-resize': -45 };

let plain: Props | null = null;
/** A shape as it is when nothing is said about it. */
const shape = (props: Props): Props => ({ ...(plain ??= Object.fromEntries(Object.entries(specsOf('shape')).map(([name, spec]) => [name, (readProperty(spec, undefined, undefined) as { still: unknown }).still]))), ...props });
const clear: Rgba = [0, 0, 0, 0];
const faint = ([r, g, b, a]: Rgba, much: number): Rgba => [r, g, b, a * much];

/** What a pointer consists of at a moment, back to front, and how large it is drawn. */
export function pointerParts(node: Drawn, { press, shape: seen, near }: Pointing): Drawn[] {
  const { props } = node;
  const how = props.look === 'auto' ? seen : (props.look as string);
  const [color, edge] = [props.color as Rgba, props.edge as Rgba];
  const size = (props.size as number) / HIGH;
  const parts: Drawn[] = [];
  const add = (name: string, by: Mat4, own: Props, more: Partial<Drawn> = {}) => {
    const all = shape(own);
    const [left, top, right, bottom] = all.shape === 'path' ? pathBounds(all.path as Path) : [-all.width / 2, -all.height / 2, all.width / 2, all.height / 2];
    parts.push({ ...node, id: `${node.id}>${name}`, layer: { id: `${node.id}>${name}`, type: 'shape' }, props: all, geometry: { box: { left, top, right, bottom } }, matrix: multiply(node.matrix, by), opacity: 1, blur: 0, color: null, tint: 0, effects: [], ...more });
  };
  const scaled = (scale: number, turn = 0, y = 0): Mat4 => placed(0, y, 0, { rotation: turn, rotationX: 0, rotationY: 0, skew: 0, scaleX: scale, scaleY: scale });
  if (how === 'touch') {
    // A finger comes closer, touches, and goes away again.
    if (near < 1e-3) return parts;
    const by = size * (1.5 - 0.5 * near - 0.14 * press);
    add('touch', scaled(by), { shape: 'ellipse', width: 46, height: 46, fill: faint(color, 0.3), stroke: faint(edge, 0.9), strokeWidth: 2.4 }, { opacity: near });
    return parts;
  }
  const pull = PULLS[how];
  const look = LOOKS[pull === undefined ? how : 'pull'] ?? LOOKS.arrow!;
  const by = size * (1 - 0.12 * press);
  const wide = 3.4;
  const under: Props = { shape: 'path', path: look.fill ?? look.line, fill: look.fill ? edge : clear, stroke: edge, strokeWidth: look.fill ? wide : wide + 2.2 };
  add('shade', scaled(by, pull, 1.6 * size), { ...under, fill: look.fill ? [0, 0, 0, 1] : clear, stroke: [0, 0, 0, 1] }, { opacity: 0.26, blur: 3.2 * size });
  add('edge', scaled(by, pull), under);
  if (look.fill) add('body', scaled(by, pull), { shape: 'path', path: look.fill, fill: color });
  if (look.line) add('lines', scaled(by, pull), { shape: 'path', path: look.line, fill: clear, stroke: look.fill ? edge : color, strokeWidth: look.fill ? 1.5 : 2.2 });
  return parts;
}

/** The ring that spreads from where it was clicked. */
export function ringAt(node: Drawn, matrix: Mat4, ago: number, nth: number): Drawn | null {
  const { props } = node;
  const p = ago / 620;
  if (p < 0 || p >= 1 || (props.ring as Rgba)[3] <= 0) return null;
  const out = 1 - (1 - p) ** 3;
  const wide = 2 * (6 + 30 * out) * ((props.size as number) / HIGH);
  const own = shape({ shape: 'ellipse', width: wide, height: wide, fill: faint(props.ring as Rgba, 0.22 * (1 - p)), stroke: props.ring, strokeWidth: (3.2 * (1 - p) + 0.6) * ((props.size as number) / HIGH) });
  return { ...node, layer: { id: node.id, type: 'shape' }, copy: nth + 1, props: own, geometry: { box: { left: -wide / 2, top: -wide / 2, right: wide / 2, bottom: wide / 2 } }, matrix, opacity: node.opacity * (1 - p) ** 0.8, effects: [], children: undefined };
}
