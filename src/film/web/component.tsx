import { Children, createContext, createElement, isValidElement, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { mixColors, formatColor, parseColor } from '../color.ts';
import { bezierAt, canonicalEase, easeAt, springAt, type Ease } from '../ease.ts';
import { noise, rand, wiggle } from '../expr.ts';
import type { Asked, Jatraa } from './page.ts';

/**
 * What a component of a film can use: import { useTime, ease } from 'jatraa'.
 * The same things have the names that Remotion gave them, so that a component made for it can be
 * shown as a layer. This is Jatraa's own code; nothing of Remotion is in it.
 */

const film = (): Jatraa => window.jatraa;
/** Whether anything drawn so far depends on the time. A page where nothing does is drawn once. */
let timed = false;

interface Now { at: Asked; /** Frames that a sequence around it has shifted, and how long that sequence is. */ shift: number; length: number | null; frozen?: number }
const Here = createContext<Now | null>(null);
const useNow = (): Now => { const now = useContext(Here); if (!now) throw new Error('This can only be used inside of a component that the film draws'); return now; };

// --- Time and what the film hands over -----------------------------------------------------

/** The frame of the film that is being drawn, counted from where the layer, or the sequence around it, begins. */
export function useCurrentFrame(): number { timed = true; const { at, shift, frozen } = useNow(); return frozen ?? at.frame - shift; }
/** The same in seconds. */
export function useTime(): number { return useCurrentFrame() / useNow().at.fps; }
/** The values of the layer, as they are at this moment. */
export const useValues = <T extends object = Record<string, unknown>>(): T => useNow().at.values as T;
export function useVideoConfig(): { id: string; width: number; height: number; fps: number; durationInFrames: number; defaultProps: object; props: object } {
  const { at, length } = useNow();
  return { id: 'layer', width: chosen?.width ?? at.width, height: chosen?.height ?? at.height, fps: at.fps, durationInFrames: length ?? Math.max(1, Math.round((at.length * at.fps) / 1000)), defaultProps: chosen?.defaultProps ?? {}, props: at.values };
}
export const getInputProps = <T extends object = Record<string, unknown>>(): T => film().values as T;

// --- Curves ----------------------------------------------------------------------------------

/** Any ease of the film by its name, such as settle, spring(0.6) or [0.2, 0, 0, 1]. p goes from 0 to 1. */
export function ease(name: Ease, p: number, seconds = 1): number {
  const own = canonicalEase(name);
  if (own === null) throw new Error(`There is no ease "${String(name)}"`);
  return p <= 0 ? 0 : easeAt(own, p, seconds);
}
/** From one value to another: move(t, { at: 0.2, length: 0.6, from: 40, to: 0 }), in seconds. */
export function move(t: number, { at = 0, length = 0.6, from = 0, to = 1, ease: how = 'settle' }: { at?: number; length?: number; from?: number; to?: number; ease?: Ease }): number { return from + (to - from) * ease(how, (t - at) / Math.max(1e-6, length), length); }
export { noise, wiggle };

type Extrapolate = 'extend' | 'clamp' | 'identity' | 'wrap';
export function interpolate(input: number, range: readonly number[], output: readonly number[], { easing = (x: number) => x, extrapolateLeft = 'extend', extrapolateRight = 'extend' }: { easing?: (x: number) => number; extrapolateLeft?: Extrapolate; extrapolateRight?: Extrapolate } = {}): number {
  if (range.length !== output.length || range.length < 1) throw new Error(`interpolate needs as many output values as input values, not ${range.length} and ${output.length}`);
  if (range.some((v, i) => i > 0 && v <= range[i - 1]!)) throw new Error(`interpolate needs input values that go up, not [${range.join(', ')}]`);
  if (![input, ...range, ...output].every((v) => typeof v === 'number' && !Number.isNaN(v))) throw new Error('interpolate works with numbers only');
  if (range.length === 1) return output[0]!;
  let i = 1;
  while (i < range.length - 1 && input >= range[i]!) i++;
  const [a, b, from, to] = [range[i - 1]!, range[i]!, output[i - 1]!, output[i]!];
  let x = input;
  for (const [out, how] of [[x < a && i === 1, extrapolateLeft], [x > b, extrapolateRight]] as const) {
    if (!out || how === 'extend') continue;
    if (how === 'identity') return input;
    if (how === 'clamp') x = x < a ? a : b;
    else { const whole = b - a; x = ((((x - a) % whole) + whole) % whole) + a; }
  }
  if (from === to) return from;
  return from + easing((x - a) / (b - a)) * (to - from);
}
export function interpolateColors(input: number, range: readonly number[], colors: readonly string[], options: { easing?: (x: number) => number } = {}): string {
  const list = colors.map((c) => { const color = parseColor(c); if (!color) throw new Error(`"${c}" is not a colour`); return color; });
  let i = 1;
  while (i < range.length - 1 && input >= range[i]!) i++;
  const p = interpolate(input, [range[i - 1]!, range[i]!], [0, 1], { ...options, extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return formatColor(mixColors(list[i - 1]!, list[i]!, p));
}

export interface SpringConfig { damping?: number; mass?: number; stiffness?: number; overshootClamping?: boolean }
const springy = (frame: number, fps: number, { damping = 10, mass = 1, stiffness = 100, overshootClamping = false }: SpringConfig): number => {
  const value = springAt(frame / fps, Math.sqrt(stiffness / mass), Math.min(1, damping / (2 * Math.sqrt(stiffness * mass))));
  return overshootClamping ? Math.min(1, value) : value;
};
/** How many frames a spring needs until it stays within `threshold` of where it goes. */
export function measureSpring({ fps, config = {}, threshold = 0.005 }: { fps: number; config?: SpringConfig; threshold?: number }): number {
  if (threshold <= 0 || threshold >= 1) return threshold <= 0 ? Infinity : 0;
  let last = 0;
  for (let frame = 0; frame < fps * 120 && frame - last < fps * 2; frame++) if (Math.abs(springy(frame, fps, config) - 1) >= threshold) last = frame + 1;
  return last;
}
export function spring({ frame, fps, config = {}, from = 0, to = 1, durationInFrames, durationRestThreshold, delay = 0, reverse = false }: { frame: number; fps: number; config?: SpringConfig; from?: number; to?: number; durationInFrames?: number; durationRestThreshold?: number; delay?: number; reverse?: boolean }): number {
  const own = durationInFrames || reverse ? measureSpring({ fps, config, threshold: durationRestThreshold }) : 0;
  const length = durationInFrames ?? own;
  let at = reverse ? length - (frame - delay) : frame - delay;
  if (durationInFrames) at *= own / durationInFrames;
  const share = at <= 0 ? 0 : durationInFrames && at > own ? 1 : springy(at, fps, config);
  return from + (to - from) * share;
}

type Curve = (t: number) => number;
const bezier = (x1: number, y1: number, x2: number, y2: number): Curve => (t) => bezierAt([x1, y1, x2, y2], t);
export const Easing = {
  step0: (n: number) => (n > 0 ? 1 : 0), step1: (n: number) => (n >= 1 ? 1 : 0), linear: (t: number) => t, ease: bezier(0.42, 0, 1, 1),
  quad: (t: number) => t * t, cubic: (t: number) => t ** 3, poly: (n: number): Curve => (t) => t ** n, sin: (t: number) => 1 - Math.cos((t * Math.PI) / 2), circle: (t: number) => 1 - Math.sqrt(1 - t * t), exp: (t: number) => 2 ** (10 * (t - 1)),
  elastic: (bounciness = 1): Curve => { const p = bounciness * Math.PI; return (t) => 1 - Math.cos((t * Math.PI) / 2) ** 3 * Math.cos(t * p); },
  back: (s = 1.70158): Curve => (t) => t * t * ((s + 1) * t - s),
  bounce: (t: number) => { const u = 7.5625; if (t < 1 / 2.75) return u * t * t; if (t < 2 / 2.75) return u * (t - 1.5 / 2.75) ** 2 + 0.75; if (t < 2.5 / 2.75) return u * (t - 2.25 / 2.75) ** 2 + 0.9375; return u * (t - 2.625 / 2.75) ** 2 + 0.984375; },
  bezier, in: (curve: Curve): Curve => curve, out: (curve: Curve): Curve => (t) => 1 - curve(1 - t), inOut: (curve: Curve): Curve => (t) => (t < 0.5 ? curve(t * 2) / 2 : 1 - curve((1 - t) * 2) / 2),
};
/** Always the same number from 0 to 1 for the same seed. */
export function random(seed: number | string | null): number { if (seed === null) return Math.random(); let n = 0; for (const c of String(seed)) n = (Math.imul(n, 31) + c.codePointAt(0)!) | 0; return rand(n, typeof seed === 'number' ? 1 : 2); }

// --- Building blocks --------------------------------------------------------------------------

const FILL: CSSProperties = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%', display: 'flex', flexDirection: 'column' };
type Div = React.HTMLAttributes<HTMLDivElement> & { ref?: React.Ref<HTMLDivElement> };
export const AbsoluteFill = ({ style, ...rest }: Div): ReactElement => <div {...rest} style={{ ...FILL, ...style }} />;

export interface SequenceProps { from?: number; durationInFrames?: number; children?: ReactNode; layout?: 'absolute-fill' | 'none'; name?: string; style?: CSSProperties; className?: string; premountFor?: number; postmountFor?: number; showInTimeline?: boolean }
/** Shows something for a while, and lets it count from 0 there. */
export function Sequence({ from = 0, durationInFrames = Infinity, children, layout = 'absolute-fill', style, className }: SequenceProps): ReactElement | null {
  timed = true;
  const now = useNow();
  const frame = (now.frozen ?? now.at.frame - now.shift) - from;
  const whole = now.length ?? Infinity;
  const length = Math.min(durationInFrames, whole - from);
  if (frame < -1e-3 || frame >= length - 1e-3) return null;
  const inner = <Here.Provider value={{ ...now, shift: now.shift + from, length: Number.isFinite(length) ? length : null, ...(now.frozen === undefined ? {} : { frozen: frame }) }}>{children}</Here.Provider>;
  return layout === 'none' ? inner : <AbsoluteFill style={style} className={className}>{inner}</AbsoluteFill>;
}
interface InSeries { durationInFrames: number; offset?: number; children?: ReactNode; layout?: SequenceProps['layout']; name?: string; style?: CSSProperties; className?: string }
const SeriesSequence = (_: InSeries): null => null;
/** One after another. */
export const Series = Object.assign(({ children }: { children?: ReactNode }): ReactElement => {
  let from = 0;
  return <>{Children.toArray(children).filter(isValidElement).map((child, i) => { const { offset = 0, durationInFrames, ...rest } = child.props as InSeries; const start = from + offset; from = start + durationInFrames; return <Sequence key={i} from={start} durationInFrames={durationInFrames} {...rest} />; })}</>;
}, { Sequence: SeriesSequence });
export function Loop({ durationInFrames, times = Infinity, children, layout, style, name }: { durationInFrames: number; times?: number; children?: ReactNode; layout?: SequenceProps['layout']; style?: CSSProperties; name?: string }): ReactElement | null {
  const turn = Math.floor(useCurrentFrame() / durationInFrames + 1e-6);
  return turn < 0 || turn >= times ? null : <Sequence from={turn * durationInFrames} durationInFrames={durationInFrames} layout={layout} style={style} name={name}>{children}</Sequence>;
}
export function Freeze({ frame, active = true, children }: { frame: number; active?: boolean | ((frame: number) => boolean); children?: ReactNode }): ReactElement {
  const now = useNow();
  const own = useCurrentFrame();
  return <Here.Provider value={(typeof active === 'function' ? active(own) : active) ? { ...now, frozen: frame } : now}>{children}</Here.Provider>;
}

export const staticFile = (path: string): string => (/^(https?:|data:|blob:|\/)/.test(path) ? path : `/public/${path.split('/').map(encodeURIComponent).join('/')}`);
type Picture = React.ImgHTMLAttributes<HTMLImageElement> & { ref?: React.Ref<HTMLImageElement>; pauseWhenLoading?: boolean; maxRetries?: number; delayRenderRetries?: number; delayRenderTimeoutInMilliseconds?: number };
export const Img = ({ pauseWhenLoading: _a, maxRetries: _b, delayRenderRetries: _c, delayRenderTimeoutInMilliseconds: _d, ...rest }: Picture): ReactElement => <img {...rest} />;
export const AnimatedImage = Img;
export const IFrame = (props: React.IframeHTMLAttributes<HTMLIFrameElement>): ReactElement => <iframe {...props} />;

interface Clip extends Omit<React.VideoHTMLAttributes<HTMLVideoElement>, 'onError'> { startFrom?: number; endAt?: number; trimBefore?: number; trimAfter?: number; playbackRate?: number; volume?: unknown; transparent?: boolean; toneMapped?: boolean; pauseWhenBuffering?: boolean; onVideoFrame?: unknown; useWebAudioApi?: boolean; acceptableTimeShiftInSeconds?: number; allowAmplificationDuringRender?: boolean; loopVolumeCurveBehavior?: string; delayRenderTimeoutInMilliseconds?: number; delayRenderRetries?: number; toneFrequency?: number; audioStreamIndex?: number; showInTimeline?: boolean }
/** A video that shows the picture belonging to the frame. It has no sound: sounds belong on the film's timeline. */
export function Video({ startFrom, trimBefore = startFrom ?? 0, endAt: _1, trimAfter: _2, playbackRate = 1, volume: _3, transparent: _4, toneMapped: _5, pauseWhenBuffering: _6, onVideoFrame: _7, useWebAudioApi: _8, acceptableTimeShiftInSeconds: _9, allowAmplificationDuringRender: _10, loopVolumeCurveBehavior: _11, delayRenderTimeoutInMilliseconds: _12, delayRenderRetries: _13, toneFrequency: _14, audioStreamIndex: _15, showInTimeline: _16, muted: _17, loop, ...rest }: Clip): ReactElement {
  const own = useRef<HTMLVideoElement>(null);
  const at = (Math.max(0, useCurrentFrame()) * playbackRate + trimBefore) / useNow().at.fps;
  useLayoutEffect(() => {
    const el = own.current;
    if (!el) return;
    const hold = delayRender();
    const seek = () => {
      const want = loop && el.duration > 0 ? at % el.duration : Math.min(at, Number.isFinite(el.duration) ? Math.max(0, el.duration - 1e-3) : at);
      if (el.readyState >= 2 && Math.abs(el.currentTime - want) < 1e-3) { continueRender(hold); return; }
      el.addEventListener('seeked', () => continueRender(hold), { once: true });
      el.currentTime = want + 1e-4;
    };
    if (el.readyState >= 1) seek(); else { el.addEventListener('loadedmetadata', seek, { once: true }); el.addEventListener('error', () => continueRender(hold), { once: true }); }
    return () => continueRender(hold);
  }, [at, loop]);
  return <video {...rest} ref={own} muted preload="auto" playsInline />;
}
export const OffthreadVideo = Video;
export const Html5Video = Video;
export const Audio = ({ src }: { src?: string; [more: string]: unknown }): null => { useEffect(() => { window.__jatraaPage?.time.remark({ kind: 'note', text: 'has a sound, which is not heard in the film. Put its file on a sound layer', where: src?.split('/').pop() }); }, [src]); return null; };
export const Html5Audio = Audio;

// Waiting for something that is loaded.
let holds = 0;
const held = new Map<number, () => void>();
export function delayRender(_label?: string, _options?: object): number { const id = ++holds; window.__jatraaPage?.time.track(new Promise<void>((done) => held.set(id, done))); return id; }
export function continueRender(id: number): void { held.get(id)?.(); held.delete(id); }
export function cancelRender(error: unknown): never { throw error instanceof Error ? error : new Error(String(error)); }
export const useDelayRender = () => ({ delayRender, continueRender, cancelRender });
export const prefetch = (src: string) => { const ready = fetch(src).then((r) => r.blob()).then((b) => URL.createObjectURL(b)); return { free: () => {}, waitUntilDone: () => ready }; };
export const getRemotionEnvironment = () => ({ isStudio: false, isRendering: true, isPlayer: false, isReadOnlyStudio: false, isClientSideRendering: false });
export const useRemotionEnvironment = getRemotionEnvironment;
export const VERSION = '4.0.0';
export const Artifact = (): null => null;
export const Experimental = { Clipper: () => null, Null: () => null };
export const Internals = {};

// --- A whole Remotion project --------------------------------------------------------------------
interface Composed { id: string; component?: ComponentType<any>; lazyComponent?: () => Promise<{ default: ComponentType<any> }>; width?: number; height?: number; fps?: number; durationInFrames?: number; defaultProps?: object; calculateMetadata?: unknown; schema?: unknown }
const compositions: Composed[] = [];
let chosen: Composed | null = null;
let registered: ComponentType | null = null;
export const registerRoot = (root: ComponentType): void => { registered = root; };
export const Composition = (props: Composed): null => { if (!compositions.some((c) => c.id === props.id)) compositions.push(props); return null; };
export const Still = Composition;
export const Folder = ({ children }: { name?: string; children?: ReactNode }): ReactElement => <>{children}</>;

// --- Drawing it -------------------------------------------------------------------------------------
const MEANINGS: Record<string, string> = {
  31: 'an object was given where text or an element belongs (found: %s). Show its fields one by one', 130: 'an element has no usable type (%s). Is something imported that does not exist, or without { }?', 152: 'a component returned nothing', 185: 'the component changes its state again and again while it is drawn', 300: 'fewer hooks were used than before. Hooks may not come after an early return', 310: 'more hooks were used than before. Hooks may not be inside of a condition or after an early return', 321: 'a hook was used outside of a component, or there are two Reacts',
};
const plainly = (error: unknown): string => {
  const text = error instanceof Error ? error.message : String(error);
  const [, code, rest] = /Minified React error #(\d+)(.*)/s.exec(text) ?? [];
  return code ? (MEANINGS[code]?.replace('%s', decodeURIComponent(/args\[\]=([^&\s]*)/.exec(rest ?? '')?.[1] ?? '')) ?? `React error ${code}, see react.dev/errors/${code}`) : `${error instanceof Error && error.name !== 'Error' ? `${error.name}: ` : ''}${text}`;
};

const isComponent = (value: unknown): value is ComponentType<any> => typeof value === 'function' || (typeof value === 'object' && value !== null && '$$typeof' in value);
/** Shows what a file exports: its default, or the first component it has. */
export function mount(layer: Record<string, unknown>): void {
  const holder = document.getElementById('root') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }));
  let failed = '';
  const fail = (error: unknown, info?: { componentStack?: string }) => { const where = /\n\s+at (\w+)/.exec(info?.componentStack ?? '')?.[1]; const text = `${where && where !== 'Drawn' ? `${where}: ` : ''}${plainly(error)}`; if (text !== failed) window.__jatraaPage?.time.remark({ kind: 'error', text: (failed = text), where: whereOf(error), fatal: true }); };
  const whereOf = (error: unknown) => { const [, line, column] = /code\.js[^:]*:(\d+):(\d+)/.exec((error as Error)?.stack ?? '') ?? []; return line ? `code.js:${line}:${column}` : undefined; };
  let root: Root = createRoot(holder, { onUncaughtError: fail, onCaughtError: fail });
  if (registered) {
    const Registered = registered;
    try { flushSync(() => root.render(<Registered />)); } catch (error) { fail(error); }
    root.unmount();
    root = createRoot(holder, { onUncaughtError: fail, onCaughtError: fail });
    const wanted = new URLSearchParams(location.search).get('composition');
    chosen = compositions.find((c) => c.id === wanted) ?? compositions[0] ?? null;
    if (wanted && chosen?.id !== wanted) fail(new Error(`There is no composition "${wanted}". There are ${compositions.map((c) => c.id).join(', ')}`));
  }
  const Component = chosen?.component ?? (isComponent(layer.default) ? layer.default : (Object.entries(layer).find(([name, v]) => /^[A-Z]/.test(name) && isComponent(v))?.[1] as ComponentType<any> | undefined));
  if (!Component) { fail(new Error('Nothing to draw: export a component, as in export default function Card() { … }')); return; }
  const Drawn = ({ at }: { at: Asked }) => <Here.Provider value={{ at, shift: 0, length: null }}>{createElement(Component, { ...(chosen?.defaultProps ?? {}), ...at.values })}</Here.Provider>;
  let following: (() => void) | null = null;
  const draw = (at: Asked) => {
    try { flushSync(() => root.render(<Drawn at={at} />)); } catch (error) { fail(error); }
    // Only something that asks for the time has to be drawn at every frame.
    if (timed && !following) following = film().onFrame(draw);
  };
  film().onValues(() => { if (!following) draw(film().now); });
  draw(film().now);
}
export { useMemo, useState };
