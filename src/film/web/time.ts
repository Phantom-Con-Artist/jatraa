import type { Remark, Traffic } from './talk.ts';

/**
 * Takes over a page's time before any of its own scripts run. From then on nothing in the page
 * moves unless the film says so: dates, timers, frames, CSS and Web Animations, SVG animations,
 * videos and smooth scrolling all follow one clock, and random numbers come out the same every time.
 *
 * A page is run from its beginning through the same moments every time, so one moment always looks
 * the same, whichever way the film got there.
 */

/** Moments closer than this are the same. */
const HAIR = 1e-4;
const FRAME = 1000 / 60;
/** How long a stuck request, picture or video may hold up the page, in real milliseconds. */
const PATIENCE = 4000;
/** Clocks begin here. */
const EPOCH = Date.UTC(2026, 0, 1, 12);

export interface PageTime {
  now(): number;
  /** The moments at which scripts are given a frame. */
  setSteps(steps: ArrayLike<number>): void;
  /** A page in a frame of this one goes by the same clock from now on. */
  adopt(page: PageTime, there: () => boolean): void;
  /** Waits until all that the page begins with is there. */
  ready(): Promise<void>;
  /**
   * Moves to a moment. Asks before each step whether anybody still wants that. The way counts when a
   * drawing set something in motion that would have begun earlier: then it has to go again, frame by frame.
   */
  go(t: number, wanted?: () => boolean): Promise<'there' | 'stopped' | 'again'>;
  /** Draws at every frame of the film on the way, and not only where it is looked at. */
  thorough: boolean;
  /** Whether it can go straight back to a moment, because nothing has happened since that cannot be undone. */
  reaches(t: number): boolean;
  /** Nothing changes by itself before this moment. */
  until(): number;
  /** Waits for fonts, pictures and videos that the present moment needs. */
  arrive(): Promise<void>;
  /** Does something at a moment. With the number it gives back, it can be called off. */
  at(t: number, what: () => void): number;
  drop(id: number): void;
  /** From when on something moves that is not the page's own doing. Every frame counts from there. */
  next: (t: number) => number;
  /** Called when there is something new in the page. */
  onGrown: () => void;
  /** Called at every step at which something in the page scrolls. */
  onScroll: () => void;
  /** Called at the film's frames. What it draws may only depend on the moment, so the page can still go back. */
  onFrame(draw: (t: number) => void): () => void;
  /** Called at the beginning of every step, before anything in the page moves. */
  before: (t: number) => void;
  /** Something happened that cannot be undone. */
  deed(): void;
  /** Something changed that the browser only tells the page about while it draws, such as its size. */
  stir(): void;
  /** Brings everything up to date after the page was told something, without moving on. */
  refresh(): Promise<void>;
  /** Waits for a frame that the browser really draws. */
  frame(): Promise<void>;
  /** Lets the page's own tasks run. */
  tasks(): Promise<void>;
  /** Elements whose animations, and those of what is in them, run by a time of their own. */
  bends: Bend[];
  /** Animations that are the film's and not the page's. */
  readonly own: WeakSet<Animation>;
  scroll(target: Element | Window, to: { left?: number; top?: number }, length: number, ease?: (p: number) => number): void;
  /** A page that another one turned into goes on where that was. */
  startAt(t: number): void;
  /** The page turns into another one. Until that is there, time stands still. */
  leave(): void;
  onLeave: (t: number) => void;
  /** Whether something is still on its way that the page did not ask for by a script. */
  traffic: () => Traffic;
  /** Time stands still until this is done. */
  track<T>(wait: Promise<T>): Promise<T>;
  remark(one: Remark): void;
  remarks: Remark[];
  onRemark: (remark: Remark) => void;
}

export interface Bend { of: () => Element[]; /** Which moment is shown at a moment. */ shows: (t: number) => number }

export function takeTime(): PageTime {
  const w = window as any;
  const realRaf = w.requestAnimationFrame.bind(w) as typeof requestAnimationFrame;
  const realTimeout = w.setTimeout.bind(w) as (fn: () => void, ms: number) => number;
  const realNow = performance.now.bind(performance);
  const realFetch = w.fetch.bind(w) as typeof fetch;
  const readText = Response.prototype.text;
  const RealDate = Date;

  let now = 0;
  let started = false;
  /** The last moment at which the page did something that cannot be undone. */
  let deed = 0;

  const remarks: Remark[] = [];
  const told = new Set<string>();
  const remark = (one: Remark) => {
    const key = `${one.kind} ${one.text}`;
    if (told.has(key) || remarks.length >= 40) return;
    told.add(key);
    const tell = (where: string | undefined) => { const whole = { ...one, where }; remarks.push(whole); time.onRemark(whole); };
    // A component was turned into one script. Whoever wrote it wants to know the place in their own file.
    const [, line, column] = /^code\.js:(\d+)(?::(\d+))?$/.exec(one.where ?? '') ?? [];
    if (!line) { tell(one.where); return; }
    void track(realFetch(`/.jatraa/where?line=${line}&column=${column ?? 1}`).then((answer) => (answer.ok ? readText.call(answer) : '')).then((place) => tell(place || undefined), () => tell(undefined)));
  };

  const define = (owner: any, name: string, how: PropertyDescriptor) => { try { Object.defineProperty(owner, name, { configurable: true, enumerable: true, ...how }); } catch { /* it stays as it is */ } };
  const descriptor = (owner: any, name: string): PropertyDescriptor => Object.getOwnPropertyDescriptor(owner, name) ?? {};
  const wrap = (owner: any, name: string, around: (real: (...args: any[]) => any) => (this: any, ...args: any[]) => any) => { if (typeof owner?.[name] === 'function') define(owner, name, { value: around(owner[name]), writable: true }); };

  // --- Tasks and real frames -------------------------------------------------
  const channel = new MessageChannel();
  const waiting: Array<() => void> = [];
  channel.port1.onmessage = () => waiting.shift()?.();
  const task = () => new Promise<void>((done) => { waiting.push(done); channel.port2.postMessage(0); });
  const tasks = async (n = 3) => { for (let i = 0; i < n; i++) await task(); };
  const frame = () => new Promise<void>((done) => realRaf(() => done()));
  /** The browser has something to tell the page that it only tells while drawing: events of animations, scrolling, new sizes. */
  let news = false;
  const atMost = <T>(ms: number, wait: Promise<T>): Promise<T | undefined> => Promise.race([wait, new Promise<undefined>((done) => { realTimeout(() => done(undefined), ms); })]);
  const run = (fn: () => void) => { try { fn(); } catch (error) { w.reportError(error); } };

  // --- What the page waits for -------------------------------------------------
  // Time stands still meanwhile, so an answer arrives at the same moment in every run.
  let open = 0;
  let givenUp = 0;
  const track = <T>(promise: Promise<T>): Promise<T> => {
    open++;
    const settle = () => { open--; givenUp = Math.min(givenUp, open); };
    promise.then(settle, settle);
    return promise;
  };
  /** A page that somebody might go to does not hold up the one that is there. */
  const isEarly = (what: unknown, how?: RequestInit) => { const headers = new Headers(how?.headers ?? (what instanceof Request ? what.headers : undefined)); return headers.has('next-router-prefetch') || /prefetch/.test(`${headers.get('purpose')}`); };
  wrap(w, 'fetch', (real) => function (...args) { const answer = real.apply(w, args); return isEarly(args[0], args[1]) ? answer : track(answer); });
  const early = (rel: string) => rel.replace(/\b(prefetch|prerender)\b/gi, 'later');
  const { set: setRel, ...rel } = descriptor(HTMLLinkElement.prototype, 'rel');
  define(HTMLLinkElement.prototype, 'rel', { ...rel, set(this: HTMLLinkElement, value: string) { setRel!.call(this, early(String(value))); } });
  wrap(HTMLLinkElement.prototype, 'setAttribute', (real) => function (name: string, value: string) { real.call(this, name, /^rel$/i.test(name) ? early(String(value)) : value); });
  for (const read of ['json', 'text', 'arrayBuffer', 'blob', 'bytes', 'formData']) wrap(w.Response?.prototype, read, (real) => function (...args) { return track(real.apply(this, args)); });
  wrap(XMLHttpRequest.prototype, 'send', (real) => function (...args) {
    void track(new Promise<void>((done) => this.addEventListener('loadend', () => done(), { once: true })));
    return real.apply(this, args);
  });
  const imageSource = descriptor(HTMLImageElement.prototype, 'src');
  define(HTMLImageElement.prototype, 'src', { ...imageSource, set(this: HTMLImageElement, value: string) {
    this.loading = 'eager';
    imageSource.set!.call(this, value);
    if (!this.complete) void track(new Promise<void>((done) => { this.addEventListener('load', () => done(), { once: true }); this.addEventListener('error', () => done(), { once: true }); }));
  } });
  wrap(HTMLImageElement.prototype, 'decode', (real) => function (...args) { return track(real.apply(this, args)); });
  wrap(w, 'createImageBitmap', (real) => function (...args) { return track(real.apply(w, args)); });
  wrap(w.FontFace?.prototype, 'load', (real) => function (...args) { return track(real.apply(this, args)); });
  if (w.WebAssembly) for (const name of ['compile', 'compileStreaming', 'instantiate', 'instantiateStreaming']) wrap(w.WebAssembly, name, (real) => function (...args) { return track(real.apply(w.WebAssembly, args)); });
  /** It is about to turn into another page. */
  let leaving = false;
  /** The same for requests that only the keeper sees, such as those of a style sheet. */
  let letGo = 0;
  /** It asks for something again and again without an end. */
  let restless = false;
  const waits = (): boolean => { const { open: there } = time.traffic(); letGo = Math.min(letGo, there); return open > givenUp || leaving || there > letGo; };
  const answers = async () => {
    const begun = realNow();
    let [since, seen] = [begun, -1];
    while (waits()) {
      const { files, moves } = time.traffic();
      if (seen !== moves) [since, seen] = [realNow(), moves];
      // As long as things arrive, others may follow. What never ends is a stream, or a server that keeps its answer to itself.
      const patience = files > 0 || leaving ? 6 * PATIENCE : PATIENCE;
      if (realNow() - since > patience || realNow() - begun > (restless ? PATIENCE / 8 : 15 * PATIENCE)) {
        restless ||= realNow() - begun > 15 * PATIENCE;
        [givenUp, letGo, leaving] = [open, time.traffic().open, false];
        return;
      }
      await new Promise<void>((done) => realTimeout(done, 1));
      await task(); // reading the body counts as a new wait
    }
  };
  /** Waits for things that load, and as long as there is progress a little longer. */
  const arrives = async (coming: Promise<unknown>) => {
    let done = false;
    const end = coming.then(() => { done = true; }, () => { done = true; });
    let [since, seen] = [realNow(), -1];
    while (!done) {
      const { files, moves } = time.traffic();
      if (seen !== moves) [since, seen] = [realNow(), moves];
      if (realNow() - since > (files > 0 ? 6 * PATIENCE : PATIENCE)) return;
      await atMost(50, end);
    }
  };

  // --- Dates, timers and frames ------------------------------------------------
  // Dates step 5 ms at the first frame, as if the page took that long to show. GSAP skips a frame
  // that comes within about 4 ms of its start, which would show its elements unstyled for one frame.
  let asked = 0;
  /** Code that waits by asking for the time again and again must come to an end. */
  const patience = () => (++asked > 20_000 ? (asked - 20_000) / 1000 : 0);
  const epoch = () => EPOCH + Math.floor(now + 1e-6 + patience()) + (started ? 5 : 0);
  w.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [epoch()], newTarget),
    apply: () => new RealDate(epoch()).toString(),
    get: (target, key) => (key === 'now' ? epoch : Reflect.get(target, key)),
  });
  define(Performance.prototype, 'now', { value: () => now + patience(), writable: true });
  define(Performance.prototype, 'timeOrigin', { get: () => EPOCH });
  define(Event.prototype, 'timeStamp', { get: () => now });
  if (w.Temporal?.Now) {
    const { Instant, Now } = w.Temporal;
    const zone = () => Now.timeZoneId();
    const at = () => Instant.fromEpochMilliseconds(epoch());
    define(Now, 'instant', { value: at });
    for (const [name, to] of [['zonedDateTimeISO', ''], ['plainDateTimeISO', 'toPlainDateTime'], ['plainDateISO', 'toPlainDate'], ['plainTimeISO', 'toPlainTime']] as const) define(Now, name, { value: (own = zone()) => { const z = at().toZonedDateTimeISO(own); return to ? z[to]() : z; } });
  }

  let seed = 0x2f6e2b1;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  Math.random = random;
  if (w.crypto) {
    define(Crypto.prototype, 'getRandomValues', { value: (list: ArrayBufferView) => { const bytes = new Uint8Array(list.buffer, list.byteOffset, list.byteLength); for (let i = 0; i < bytes.length; i++) bytes[i] = random() * 256; return list; } });
    define(Crypto.prototype, 'randomUUID', { value: () => { const hex = Array.from({ length: 32 }, (_, i) => (i === 12 ? 4 : i === 16 ? 8 + Math.floor(random() * 4) : Math.floor(random() * 16)).toString(16)).join(''); return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'); } });
  }

  interface Timer { due: number; every: number | null; fn: () => void }
  const timers = new Map<number, Timer>();
  let nextId = 1;
  let insideTimer = false;
  const addTimer = (handler: any, delay: any, args: any[], repeat: boolean) => {
    const fn = typeof handler === 'function' ? () => handler.apply(w, args) : () => (0, eval)(String(handler));
    // Timers started by timers wait at least 1 ms, so a chain without delay cannot hang the clock.
    const wait = Math.max(Number(delay) || 0, insideTimer || repeat ? 1 : 0);
    timers.set(nextId, { due: now + wait, every: repeat ? wait : null, fn });
    return nextId++;
  };
  w.setTimeout = (fn: any, delay?: any, ...args: any[]) => addTimer(fn, delay, args, false);
  w.setInterval = (fn: any, delay?: any, ...args: any[]) => addTimer(fn, delay, args, true);
  w.clearTimeout = w.clearInterval = (id: number) => { timers.delete(id); };
  w.requestIdleCallback = (fn: any) => addTimer(() => fn({ didTimeout: false, timeRemaining: () => 10 }), 1, [], false);
  w.cancelIdleCallback = w.clearTimeout;
  wrap(w.scheduler, 'postTask', (real) => function (fn: () => unknown, options?: { delay?: number }) { return options?.delay ? new Promise((done, fail) => { addTimer(() => { try { done(fn()); } catch (error) { fail(error); } }, options.delay, [], false); }) : real.call(w.scheduler, fn, options); });

  const nextTimer = (): number => { let due = Infinity; for (const timer of timers.values()) due = Math.min(due, timer.due); return due; };
  const runTimers = async (until: number) => {
    for (;;) {
      let id = 0;
      let next: Timer | undefined;
      for (const [key, timer] of timers) if (timer.due <= until + HAIR && (!next || timer.due < next.due - HAIR)) { id = key; next = timer; }
      if (!next) return;
      now = Math.max(now, next.due);
      if (next.every === null) timers.delete(id); else next.due += next.every;
      insideTimer = true;
      run(next.fn);
      insideTimer = false;
      deed = now;
      await task();
    }
  };

  let callbacks = new Map<number, FrameRequestCallback>();
  let running = new Map<number, FrameRequestCallback>();
  w.requestAnimationFrame = (fn: FrameRequestCallback) => { callbacks.set(nextId, fn); return nextId++; };
  w.cancelAnimationFrame = (id: number) => { callbacks.delete(id); running.delete(id); };
  const runCallbacks = () => {
    if (!callbacks.size) return;
    running = callbacks;
    callbacks = new Map();
    for (const fn of running.values()) run(() => fn(now));
    deed = now;
  };

  // --- CSS and Web Animations ----------------------------------------------------
  // The browser's own animations are always paused, and are put where the clock says. To the page they look as if they were running.
  interface Live { start: number | null; hold: number | null; idle: boolean; ended: boolean; /** The style sheet decides whether it runs. */ styled: boolean; phase: string; born: number; put: number }
  const A = Animation.prototype;
  const native = {
    time: descriptor(A, 'currentTime'), start: descriptor(A, 'startTime'), rate: descriptor(A, 'playbackRate'), state: descriptor(A, 'playState'),
    play: A.play, pause: A.pause, finish: A.finish, cancel: A.cancel, reverse: A.reverse, update: A.updatePlaybackRate,
  };
  const own = new WeakSet<Animation>();
  const lives = new WeakMap<Animation, Live>();
  const alive = new Set<Animation>();
  const timed = (a: Animation) => a.timeline instanceof DocumentTimeline && !own.has(a);
  const rateOf = (a: Animation) => native.rate.get!.call(a) as number;
  const endOf = (a: Animation) => { const end = Number(a.effect?.getComputedTiming().endTime ?? 0); return Number.isNaN(end) ? 0 : end; };
  const put = (a: Animation, live: Live, t: number) => { if (live.put === t && native.state.get!.call(a) === 'paused') return; if (native.state.get!.call(a) !== 'paused') native.pause.call(a); native.time.set!.call(a, t); live.put = t; };
  const moment = (a: Animation, live: Live): number | null => (live.idle ? null : live.hold !== null ? live.hold : (now - live.start!) * rateOf(a));
  const meet = (a: Animation): Live => {
    let live = lives.get(a);
    if (live) return live;
    const state = native.state.get!.call(a) as string;
    const at = state === 'idle' ? 0 : state === 'paused' || state === 'finished' ? Number(native.time.get!.call(a) ?? 0) : 0;
    live = { start: state === 'running' ? now : null, hold: state === 'running' ? null : at, idle: state === 'idle', ended: state === 'finished', styled: a instanceof CSSAnimation && state === 'paused', phase: '', born: now, put: NaN };
    lives.set(a, live);
    if (state !== 'idle') { alive.add(a); if (state === 'running') put(a, live, at); }
    return live;
  };
  define(A, 'currentTime', { get(this: Animation) { return timed(this) ? moment(this, meet(this)) : native.time.get!.call(this); }, set(this: Animation, t: any) {
    if (!timed(this)) { native.time.set!.call(this, t); return; }
    const live = meet(this);
    if (t === null || t === undefined) return;
    const at = Number(t);
    if (live.idle) { live.idle = false; live.hold = at; } else if (live.hold !== null && !live.ended) live.hold = at; else { live.hold = null; live.start = now - at / (rateOf(this) || 1); }
    live.ended = false;
    alive.add(this);
    put(this, live, at);
    settle(this, live);
  } });
  define(A, 'startTime', { get(this: Animation) { if (!timed(this)) return native.start.get!.call(this); const live = meet(this); return live.idle || (live.hold !== null && !live.ended) ? null : live.start; }, set(this: Animation, t: any) {
    if (!timed(this)) { native.start.set!.call(this, t); return; }
    const live = meet(this);
    if (t === null || t === undefined) { live.hold = moment(this, live) ?? 0; live.start = null; } else { live.start = Number(t); live.hold = null; live.idle = live.ended = false; alive.add(this); put(this, live, moment(this, live)!); }
  } });
  define(A, 'playbackRate', { get(this: Animation) { return rateOf(this); }, set(this: Animation, rate: number) {
    const live = timed(this) ? meet(this) : null;
    const at = live && moment(this, live);
    native.rate.set!.call(this, rate);
    if (live && at !== null && live.hold === null && rate) live.start = now - at / rate; else if (live && at !== null && !rate) { live.hold = at; live.start = null; }
    if (live && at !== null) { live.put = NaN; put(this, live, at); }
  } });
  define(A, 'playState', { get(this: Animation) { if (!timed(this)) return native.state.get!.call(this); const live = meet(this); return live.idle ? 'idle' : live.ended ? 'finished' : live.hold !== null ? 'paused' : 'running'; } });
  define(A, 'pending', { get: () => false });
  const play = function (this: Animation) {
    if (!timed(this)) { native.play.call(this); return; }
    const live = meet(this);
    const [rate, end] = [rateOf(this) || 1, endOf(this)];
    let at = moment(this, live) ?? (rate < 0 ? end : 0);
    if (rate > 0 && (at < 0 || at >= end)) at = 0; else if (rate < 0 && (at <= 0 || at > end)) at = end;
    Object.assign(live, { hold: null, start: now - at / rate, idle: false, ended: false, styled: false, put: NaN });
    alive.add(this);
    native.play.call(this);
    put(this, live, at);
    settle(this, live);
  };
  define(A, 'play', { value: play, writable: true });
  define(A, 'pause', { writable: true, value(this: Animation) { if (!timed(this)) { native.pause.call(this); return; } const live = meet(this); if (live.idle) native.pause.call(this); Object.assign(live, { hold: moment(this, live) ?? 0, start: null, idle: false, ended: false, styled: false }); alive.add(this); put(this, live, live.hold!); } });
  define(A, 'reverse', { writable: true, value(this: Animation) { if (!timed(this)) { native.reverse.call(this); return; } this.playbackRate = -rateOf(this); play.call(this); } });
  define(A, 'updatePlaybackRate', { writable: true, value(this: Animation, rate: number) { if (timed(this)) this.playbackRate = rate; else native.update.call(this, rate); } });
  define(A, 'finish', { writable: true, value(this: Animation) { const live = timed(this) ? meet(this) : null; native.finish.call(this); if (live) { Object.assign(live, { hold: rateOf(this) < 0 ? 0 : endOf(this), start: null, idle: false, ended: true, put: NaN }); alive.add(this); news = true; } } });
  define(A, 'cancel', { writable: true, value(this: Animation) { const live = timed(this) ? meet(this) : null; native.cancel.call(this); if (live) { Object.assign(live, { idle: true, hold: null, start: null, ended: false }); alive.delete(this); news = true; } } });
  const timelineTime = descriptor(AnimationTimeline.prototype, 'currentTime');
  define(AnimationTimeline.prototype, 'currentTime', { get(this: AnimationTimeline) { return this instanceof DocumentTimeline ? now : timelineTime.get!.call(this); } });
  for (const owner of [Document.prototype, ShadowRoot.prototype, Element.prototype]) wrap(owner, 'getAnimations', (real) => function (...args) { return (real.apply(this, args) as Animation[]).filter((a) => !own.has(a)); });

  /** An animation that has come to its end says so, and then stays there. */
  const settle = (a: Animation, live: Live) => {
    if (live.hold !== null || live.idle) return;
    const at = moment(a, live)!;
    const [rate, end] = [rateOf(a), endOf(a)];
    if (rate > 0 ? at < end - HAIR : rate < 0 ? at > HAIR : true) return;
    if (!Number.isFinite(end)) return;
    native.finish.call(a);
    Object.assign(live, { ended: true, hold: rate < 0 ? 0 : end, put: NaN });
    news = true;
  };

  /** Whether anybody in the page listens to animations. Nobody has to be told of their events otherwise. */
  let listens = false;
  const EVENTS = /^(animation|transition)(start|end|iteration|cancel|run)$/;
  wrap(EventTarget.prototype, 'addEventListener', (real) => function (type: string, ...rest) { if (EVENTS.test(type)) listens = true; return real.call(this, type, ...rest); });
  for (const owner of [HTMLElement.prototype, SVGElement.prototype, Document.prototype, w]) for (const name of ['animationstart', 'animationend', 'animationiteration', 'transitionrun', 'transitionstart', 'transitionend']) {
    const how = descriptor(owner, `on${name}`);
    if (how.set) define(owner, `on${name}`, { get: how.get, set(this: any, fn: unknown) { if (fn) listens = true; how.set!.call(this, fn); } });
  }

  /** How many animations have begun so far. */
  let begun = 0;
  const shadows = new Set<ShadowRoot>();
  wrap(Element.prototype, 'attachShadow', (real) => function (...args) { const root = real.apply(this, args) as ShadowRoot; shadows.add(root); return root; });

  /** Which moment an animation shows when its element has a time of its own, or null when it has none. */
  const bentTo = (a: Animation, live: Live, bends: Array<{ els: Element[]; shows: Bend['shows'] }>): number | null => {
    if (!bends.length || live.start === null) return null;
    const target = (a.effect as KeyframeEffect | null)?.target;
    const bend = target && bends.find(({ els }) => els.some((el) => el.contains(target)));
    // What was there from the beginning may start far into its time. What comes later begins when it comes.
    return bend ? (bend.shows(now) - (live.start <= HAIR ? 0 : bend.shows(live.start))) * rateOf(a) : null;
  };

  /** Puts every animation where it is at this moment, and meets those that are new. */
  const sync = () => {
    // Asking for them also works out the styles, which is what begins new transitions.
    for (const root of [document, ...shadows]) for (const a of root.getAnimations()) if (!lives.has(a) && timed(a)) { meet(a); deed = now; begun++; }
    const bends = alive.size ? time.bends.map(({ of, shows }) => ({ els: of(), shows })) : [];
    for (const a of alive) {
      const live = lives.get(a)!;
      if (native.state.get!.call(a) === 'idle') { alive.delete(a); live.idle = true; news = true; deed = now; continue; }
      if (live.styled || pausing) followStyle(a, live);
      const end = endMoment(a, live);
      if (live.ended && live.start !== null && now < end - HAIR) { live.ended = false; live.hold = null; native.pause.call(a); live.put = NaN; }
      if (live.hold !== null) { if (live.ended && end < deed - HAIR) alive.delete(a); continue; } // the page can no longer go back to where it ran
      const other = bentTo(a, live, bends);
      put(a, live, other ?? moment(a, live)!);
      if (listens) {
        const { progress, currentIteration, delay = 0 } = a.effect?.getComputedTiming() ?? {};
        const phase = `${progress === null} ${currentIteration} ${(other ?? moment(a, live)!) >= Number(delay)}`;
        if (phase !== live.phase) { live.phase = phase; news = true; }
      }
      if (other === null) settle(a, live);
    }
  };
  /** When, by the clock, an animation came to its end. */
  const endMoment = (a: Animation, live: Live) => (live.start === null ? -Infinity : live.start + endOf(a) / (rateOf(a) || 1));
  /** Style sheets can stop and start their animations. */
  let pausing = false;
  const followStyle = (a: Animation, live: Live) => {
    const { target, pseudoElement } = (a.effect ?? {}) as KeyframeEffect;
    if (!(a instanceof CSSAnimation) || !target) return;
    const style = getComputedStyle(target, pseudoElement);
    const states = style.animationPlayState.split(', ');
    const state = states[Math.max(0, style.animationName.split(', ').indexOf(a.animationName)) % states.length];
    if (state === 'paused' && live.hold === null) { live.hold = moment(a, live)!; live.start = null; live.styled = true; } else if (state === 'running' && live.styled && live.hold !== null && !live.ended) { live.start = now - live.hold / (rateOf(a) || 1); live.hold = null; }
  };
  /** The next moment at which an animation begins, repeats or ends. */
  const nextTurn = (): number => {
    let next = time.bends.length ? now : Infinity;
    for (const a of alive) {
      const live = lives.get(a)!;
      if (live.hold !== null || live.start === null) continue;
      const { delay = 0, duration, iterations = 1, activeDuration = 0 } = (a.effect?.getComputedTiming() ?? {}) as ComputedEffectTiming;
      const at = moment(a, live)!;
      const each = Number(duration) || 0;
      const turns = [delay, delay + Number(activeDuration), endOf(a), ...(iterations > 1 && each && at >= delay ? [delay + (Math.floor((at - delay + HAIR) / each) + 1) * each] : [])];
      for (const turn of turns) if (turn > at + HAIR) next = Math.min(next, live.start + turn / (rateOf(a) || 1));
    }
    return next;
  };
  /** From when on an animation changes something: at once, or after its delay. */
  const nextMove = (): number => {
    let next = Infinity;
    for (const a of alive) {
      const live = lives.get(a)!;
      if (live.hold !== null || live.idle || live.start === null) continue;
      const wait = Number(a.effect?.getComputedTiming().delay ?? 0) - moment(a, live)!;
      next = Math.min(next, wait > HAIR && !time.bends.length && rateOf(a) > 0 ? now + wait / rateOf(a) : now);
    }
    return next;
  };

  // --- Scrolling -------------------------------------------------------------------
  // The browser would scroll smoothly by its own clock.
  interface Ride { from: [number, number]; to: [number, number]; start: number; length: number; ease: (p: number) => number }
  const rides = new Map<Element, Ride>();
  const scrollers = { top: descriptor(Element.prototype, 'scrollTop'), left: descriptor(Element.prototype, 'scrollLeft') };
  const realScrolls = { element: Element.prototype.scrollTo, into: Element.prototype.scrollIntoView };
  const rootScroller = () => document.scrollingElement ?? document.documentElement;
  const where = (el: Element): [number, number] => [scrollers.left.get!.call(el), scrollers.top.get!.call(el)];
  const jump = (el: Element, x: number, y: number) => { (realScrolls.element as (to: ScrollToOptions) => void).call(el, { left: x, top: y, behavior: 'instant' }); news = true; };
  const easy = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
  const ride = (el: Element, x: number, y: number, length?: number, ease = easy) => {
    const from = where(el);
    jump(el, x, y); // as far as it goes
    const to = where(el);
    jump(el, ...from);
    const far = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (far < 0.5) return;
    rides.set(el, { from, to, start: now, length: length ?? Math.min(700, 250 + far * 0.3), ease });
  };
  const isSmooth = (el: Element, behavior?: string) => behavior === 'smooth' || (behavior !== 'instant' && getComputedStyle(el).scrollBehavior === 'smooth');
  const move = (el: Element, x: number, y: number, behavior?: string) => { rides.delete(el); if (isSmooth(el, behavior)) ride(el, x, y); else jump(el, x, y); };
  const target = (el: Element, args: any[], by: boolean): [number, number, string | undefined] => {
    const [x, y] = where(el);
    const o = typeof args[0] === 'object' && args[0] !== null ? args[0] : { left: args[0], top: args[1] };
    const [left, top] = [Number(o.left), Number(o.top)];
    return [Number.isFinite(left) ? (by ? x : 0) + left : x, Number.isFinite(top) ? (by ? y : 0) + top : y, o.behavior];
  };
  for (const [name, by] of [['scrollTo', false], ['scroll', false], ['scrollBy', true]] as const) {
    define(Element.prototype, name, { writable: true, value(this: Element, ...args: any[]) { move(this, ...target(this, args, by)); } });
    w[name] = (...args: any[]) => { move(rootScroller(), ...target(rootScroller(), args, by)); };
  }
  for (const [name, i] of [['scrollLeft', 0], ['scrollTop', 1]] as const) define(Element.prototype, name, { get(this: Element) { return where(this)[i]; }, set(this: Element, value: number) { const at = where(this); at[i] = Number(value) || 0; move(this, ...at); } });
  define(Element.prototype, 'scrollIntoView', { writable: true, value(this: Element, how?: any) {
    const holders: Array<[Element, [number, number]]> = [];
    for (let el = this.parentElement; el; el = el.parentElement) if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) holders.push([el, where(el)]);
    realScrolls.into.call(this, typeof how === 'object' && how !== null ? { ...how, behavior: 'instant' } : how);
    news = true;
    for (const [el, from] of holders) { const to = where(el); if ((to[0] !== from[0] || to[1] !== from[1]) && isSmooth(el, how?.behavior)) { jump(el, ...from); ride(el, ...to); } }
  } });
  const scrollOn = (): boolean => {
    const any = rides.size > 0;
    for (const [el, { from, to, start, length, ease }] of rides) {
      const p = length <= 0 ? 1 : Math.max(0, Math.min(1, (now - start) / length));
      const k = ease(p);
      jump(el, from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k);
      if (p >= 1) { rides.delete(el); el.dispatchEvent(new Event('scrollend', { bubbles: el === rootScroller() })); }
      deed = now;
    }
    return any;
  };

  // --- What comes into view ------------------------------------------------------------
  // The browser measures against the window that people see, where this page is only a dot.
  const watchers = new Set<Watcher>();
  interface Sight { index: number; hit: boolean }
  class Watcher {
    readonly root: Element | Document | null;
    readonly rootMargin: string;
    readonly scrollMargin: string;
    readonly thresholds: readonly number[];
    readonly delay = 0;
    readonly trackVisibility = false;
    #call: (entries: any[], watcher: any) => void;
    #seen = new Map<Element, Sight | null>();
    #queue: any[] = [];
    #margin: Array<[number, boolean]>;
    constructor(call: (entries: any[], watcher: any) => void, { root = null, rootMargin = '0px', scrollMargin = '0px', threshold = 0 }: any = {}) {
      this.#call = call;
      this.root = root;
      const parts = String(rootMargin || '0px').trim().split(/\s+/).map((p): [number, boolean] => [parseFloat(p) || 0, p.endsWith('%')]);
      this.#margin = [parts[0]!, parts[1] ?? parts[0]!, parts[2] ?? parts[0]!, parts[3] ?? parts[1] ?? parts[0]!];
      this.rootMargin = this.#margin.map(([n, share]) => `${n}${share ? '%' : 'px'}`).join(' ');
      this.scrollMargin = scrollMargin;
      this.thresholds = [threshold].flat().map(Number).sort((a, b) => a - b);
    }
    observe(el: Element) { if (!this.#seen.has(el)) this.#seen.set(el, null); watchers.add(this); }
    unobserve(el: Element) { this.#seen.delete(el); }
    disconnect() { this.#seen.clear(); this.#queue = []; watchers.delete(this); }
    takeRecords() { const queue = this.#queue; this.#queue = []; return queue; }
    look(): boolean {
      const base = this.root instanceof Element ? this.root.getBoundingClientRect() : new DOMRect(0, 0, document.documentElement.clientWidth || innerWidth, innerHeight);
      const [top, right, bottom, left] = this.#margin.map(([n, share], i) => (share ? (n / 100) * (i % 2 ? base.width : base.height) : n)) as [number, number, number, number];
      const area = { left: base.left - left, top: base.top - top, right: base.right + right, bottom: base.bottom + bottom };
      const rootBounds = new DOMRect(area.left, area.top, area.right - area.left, area.bottom - area.top);
      for (const [el, before] of this.#seen) {
        const box = el.getBoundingClientRect();
        let { left: l, top: t, right: r, bottom: b } = box;
        const there = el.isConnected && getComputedStyle(el).display !== 'none' && (!(this.root instanceof Element) || this.root.contains(el));
        for (let up = el.parentElement; up && up !== this.root && up !== document.documentElement && up !== document.body; up = up.parentElement) {
          const { overflowX, overflowY } = getComputedStyle(up);
          if (overflowX === 'visible' && overflowY === 'visible') continue;
          const clip = up.getBoundingClientRect();
          if (overflowX !== 'visible') [l, r] = [Math.max(l, clip.left), Math.min(r, clip.right)];
          if (overflowY !== 'visible') [t, b] = [Math.max(t, clip.top), Math.min(b, clip.bottom)];
        }
        [l, t, r, b] = [Math.max(l, area.left), Math.max(t, area.top), Math.min(r, area.right), Math.min(b, area.bottom)];
        const hit = there && r >= l && b >= t;
        const whole = box.width * box.height;
        const ratio = !hit ? 0 : whole > 0 ? Math.min(1, ((r - l) * (b - t)) / whole) : 1;
        const index = !hit ? 0 : this.thresholds.findIndex((limit) => limit > ratio) + 1 || this.thresholds.length + 1;
        if (before && before.index === index && before.hit === hit) continue;
        this.#seen.set(el, { index, hit });
        this.#queue.push({ time: now, target: el, rootBounds, boundingClientRect: box, intersectionRect: hit ? new DOMRect(l, t, r - l, b - t) : new DOMRect(), isIntersecting: hit, intersectionRatio: ratio, isVisible: false });
      }
      if (!this.#queue.length) return false;
      const entries = this.takeRecords();
      run(() => this.#call.call(this, entries, this));
      return true;
    }
  }
  w.IntersectionObserver = Watcher;
  const lookAround = async () => { let any = false; for (const watcher of [...watchers]) if (watcher.look()) any = true; if (any) { deed = now; await tasks(2); } };

  // The browser says by itself when a size changed, but only while it draws.
  const sized = new Map<Element, string>();
  if (w.ResizeObserver) {
    const real = w.ResizeObserver;
    wrap(real.prototype, 'observe', (observe) => function (el: Element, ...rest) { sized.set(el, ''); news = true; return observe.call(this, el, ...rest); });
  }
  const resized = () => { for (const [el, before] of sized) { if (!el.isConnected) { sized.delete(el); continue; } const size = `${(el as HTMLElement).offsetWidth ?? 0} ${(el as HTMLElement).offsetHeight ?? 0}`; if (size !== before) { sized.set(el, size); news = true; } } };

  // --- Pages that turn into others, and what the browser draws by itself -----------------
  wrap(Document.prototype, 'startViewTransition', (real) => function (...args) { const transition = real.apply(this, args); void track(transition.ready.catch(() => {})); news = true; return transition; });

  // --- Sound and video ----------------------------------------------------------------------
  // A page is seen and not heard: sound belongs on the film's timeline, where it can be mixed.
  interface Playing { start: number; from: number }
  const videos = new Map<HTMLMediaElement, Playing | null>();
  const M = HTMLMediaElement.prototype;
  const media = { time: descriptor(M, 'currentTime'), pause: M.pause, play: M.play, muted: descriptor(M, 'muted'), paused: descriptor(M, 'paused'), ended: descriptor(M, 'ended') };
  const mediaTime = (el: HTMLMediaElement): number => {
    const playing = videos.get(el);
    if (!playing) return media.time.get!.call(el);
    const at = playing.from + ((now - playing.start) / 1000) * el.playbackRate;
    const length = el.duration;
    return Number.isFinite(length) && length > 0 ? (el.loop ? at % length : Math.min(at, length)) : at;
  };
  define(M, 'play', { writable: true, value(this: HTMLMediaElement) {
    media.muted.set!.call(this, true);
    media.pause.call(this);
    const from = mediaTime(this);
    videos.set(this, { start: now, from: Number.isFinite(this.duration) && from >= this.duration - 1e-3 && !this.loop ? 0 : from });
    addTimer(() => { for (const name of ['play', 'playing']) this.dispatchEvent(new Event(name)); }, 0, [], false);
    if (this instanceof HTMLAudioElement) remark({ kind: 'note', text: 'plays a sound, which is not heard in the film. Put its file on a sound layer', where: nameOf(this.currentSrc || this.src) });
    return Promise.resolve();
  } });
  define(M, 'pause', { writable: true, value(this: HTMLMediaElement) { const at = mediaTime(this); if (videos.get(this)) { videos.set(this, null); media.time.set!.call(this, at); addTimer(() => this.dispatchEvent(new Event('pause')), 0, [], false); } } });
  define(M, 'paused', { get(this: HTMLMediaElement) { return !videos.get(this) || (!this.loop && Number.isFinite(this.duration) && mediaTime(this) >= this.duration); } });
  define(M, 'ended', { get(this: HTMLMediaElement) { return !this.loop && Number.isFinite(this.duration) && mediaTime(this) >= this.duration; } });
  define(M, 'currentTime', { get(this: HTMLMediaElement) { return mediaTime(this); }, set(this: HTMLMediaElement, t: number) { if (videos.get(this)) videos.set(this, { start: now, from: Number(t) || 0 }); media.time.set!.call(this, t); } });
  const nameOf = (src: string) => (src.startsWith('data:') ? 'inline' : src.split(/[?#]/)[0]!.split('/').pop() || src);
  const meetVideos = () => { for (const el of document.querySelectorAll('video, audio') as NodeListOf<HTMLMediaElement>) if (!videos.has(el)) { media.pause.call(el); media.muted.set!.call(el, true); videos.set(el, el.autoplay ? { start: now, from: 0 } : null); } };
  /** Those that have come to their end say so. */
  const endVideos = () => { for (const [el, playing] of videos) if (playing && !el.loop && Number.isFinite(el.duration) && mediaTime(el) >= el.duration) { videos.set(el, null); media.time.set!.call(el, el.duration); run(() => { for (const name of ['pause', 'ended']) el.dispatchEvent(new Event(name)); }); deed = now; } };
  const showVideos = async () => {
    const waits: Promise<unknown>[] = [];
    for (const el of videos.keys()) {
      if (!(el instanceof HTMLVideoElement) || !videos.get(el)) continue;
      const want = mediaTime(el);
      if (el.readyState < 1) await atMost(PATIENCE, new Promise<void>((done) => { el.preload = 'auto'; el.addEventListener('loadedmetadata', () => done(), { once: true }); el.addEventListener('error', () => done(), { once: true }); }));
      if (Math.abs((media.time.get!.call(el) as number) - want) < 1e-3 && el.readyState >= 2) continue;
      waits.push(atMost(PATIENCE, new Promise<void>((done) => { el.addEventListener('seeked', () => done(), { once: true }); media.time.set!.call(el, want); })));
    }
    if (waits.length) { await Promise.all(waits); await frame(); }
  };
  for (const name of ['AudioContext', 'webkitAudioContext']) if (w[name]) w[name] = new Proxy(w[name], { construct(target, args, newTarget) { const context = Reflect.construct(target, args, newTarget); void context.suspend().catch(() => {}); return context; } });
  if (w.BaseAudioContext) { define(w.BaseAudioContext.prototype, 'currentTime', { get: () => now / 1000 }); define(w.AudioContext.prototype, 'resume', { value: () => Promise.resolve(), writable: true }); define(w.BaseAudioContext.prototype, 'state', { get: () => 'running' }); }
  if (w.speechSynthesis) wrap(Object.getPrototypeOf(w.speechSynthesis), 'speak', () => () => {});

  // --- Pages that ask what they are in ---------------------------------------------------------
  // A page's own worker would take the place of the one that keeps its files.
  if (w.ServiceWorkerContainer) wrap(ServiceWorkerContainer.prototype, 'register', () => () => new Promise(() => {}));
  define(Document.prototype, 'hidden', { get: () => false });
  define(Document.prototype, 'visibilityState', { get: () => 'visible' });
  define(Document.prototype, 'hasFocus', { value: () => true, writable: true });
  define(w, 'devicePixelRatio', { get: () => 2, set() {} });

  // --- What goes wrong ---------------------------------------------------------------------------
  const short = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 300);
  // What Jatraa put in front of the page's own text is not counted.
  const [leadLine = 0, lead = 0] = ((document.currentScript as HTMLScriptElement | null)?.dataset.lead ?? '').split(' ').map(Number);
  const whereOf = (file?: string, line?: number, column = 0) => {
    if (!file) return undefined;
    const name = decodeURIComponent(file.replace(location.origin, '').replace(/[?#].*$/, '').replace(/^\/(\.jatraa\/)?/, ''));
    const own = file.replace(/[?#].*$/, '') === location.href.replace(/[?#].*$/, '');
    return `${name || 'html'}${line ? `:${line}${column ? `:${Math.max(1, own && line === leadLine ? column - lead : column)}` : ''}` : ''}`;
  };
  w.addEventListener('error', (event: ErrorEvent) => {
    const el = event.target as (HTMLElement & { src?: string; href?: string }) | Window;
    if (el instanceof Element) { const file = el.src || el.href; if (file) remark({ kind: 'missing', text: `${el.localName} ${file.replace(location.origin, '').slice(0, 200)} could not be loaded` }); return; }
    remark({ kind: 'error', text: short(event.message.replace(/^Uncaught /, '')), where: whereOf(event.filename, event.lineno, event.colno) });
  }, true);
  w.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => { const { reason } = event; remark({ kind: 'error', text: short(reason?.message ? `${reason.name ?? 'Error'}: ${reason.message}` : String(reason)) }); });
  document.addEventListener('securitypolicyviolation', (event) => remark({ kind: 'blocked', text: `${event.blockedURI.slice(0, 200)} was not let in (${event.effectiveDirective})` }));
  wrap(console, 'error', (real) => function (...args) { remark({ kind: 'error', text: short(args.map((a) => (a instanceof Error ? a.message : typeof a === 'object' ? (() => { try { return JSON.stringify(a); } catch { return String(a); } })() : String(a))).join(' ').replace(/%[sdifoOc]/g, '')) }); return real.apply(this, args); });

  // --- What is new in the page ----------------------------------------------------------------------
  let grown = true;
  const eager = (root: ParentNode) => { for (const img of root.querySelectorAll<HTMLImageElement>('img[loading="lazy"], iframe[loading="lazy"]')) img.loading = 'eager'; };
  new MutationObserver((records) => { for (const { addedNodes } of records) for (const node of addedNodes) if (node.parentNode instanceof HTMLStyleElement) grown = true; else if (node instanceof Element) { grown = true; if (node.matches('img[loading="lazy"], iframe[loading="lazy"]')) (node as HTMLImageElement).loading = 'eager'; else if (node.firstElementChild) eager(node); } }).observe(document, { childList: true, subtree: true });

  // --- Moving time -----------------------------------------------------------------------------------
  let steps: ArrayLike<number> = [];
  /** The first moment after `t` at which scripts are given a frame. Between two frames of the film there are as many as a screen would show. */
  const stepAfter = (t: number): number => {
    const n = steps.length;
    const last = n ? steps[n - 1]! : 0;
    if (!n || t >= last - HAIR) return last + (Math.floor((t - last + HAIR) / FRAME) + 1) * FRAME;
    let [low, high] = [0, n - 1];
    while (low < high) { const mid = (low + high) >> 1; if (steps[mid]! > t + HAIR) high = mid; else low = mid + 1; }
    const [a, b] = [low ? steps[low - 1]! : 0, steps[low]!];
    const parts = Math.max(1, Math.round((b - a) / FRAME));
    const each = (b - a) / parts;
    const i = Math.floor((t - a + HAIR) / each) + 1;
    return i >= parts ? b : a + i * each;
  };
  /** The first frame of the film after a moment. */
  const frameAfter = (t: number): number => { let [low, high] = [0, steps.length]; while (low < high) { const mid = (low + high) >> 1; if (steps[mid]! > t + HAIR) high = mid; else low = mid + 1; } return steps[low] ?? Infinity; };
  const drawings = new Set<(t: number) => void>();
  let first = true;
  let bent: Bend[] = [];
  let drawn = -1;
  let astray = false;
  /** Lets the page draw this moment, if the film has a frame here or is looking. */
  const redraw = async (seen: boolean) => {
    if (!drawings.size || !(seen || Math.abs(frameAfter(now - 2 * HAIR) - now) < HAIR)) return;
    const missed = now < drawn - HAIR || frameAfter(drawn) < now - HAIR;
    const [was, before] = [begun, nextId];
    for (const draw of drawings) run(() => draw(now));
    await task();
    sync();
    // A transition or a timer that began just now would have begun at one of the frames in between.
    if (missed && (begun > was || nextId > before)) astray = true;
    if (time.thorough) deed = now;
    drawn = now;
  };
  /** One step: timers that are due, then animations, then the frame the page asked for. */
  const step = async (t: number, scripts: boolean, seen = true) => {
    started = true;
    asked = 0;
    await runTimers(t);
    now = t;
    run(() => time.before(t));
    if (scrollOn()) run(() => time.onScroll());
    if (videos.size) endVideos();
    sync();
    if (scripts) runCallbacks();
    for (const page of inners()) await page.go(t);
    await follow(seen);
  };
  /** Everything that follows from what has just happened. */
  const follow = async (seen = true) => {
    await redraw(seen);
    sync();
    resized();
    for (let i = 0; i < 6; i++) {
      if (news) { news = false; await frame(); }
      await tasks();
      if (watchers.size) await lookAround();
      if (grown) await newcomers();
      if (waits()) await answers();
      // What the page has made of that may have set something else in motion, and that begins now.
      sync();
      resized();
      if (!news) return;
    }
  };

  // --- Pages in this page ----------------------------------------------------------------------------
  const inner = new Map<PageTime, () => boolean>();
  const inners = (): PageTime[] => { for (const [page, there] of inner) if (!there()) inner.delete(page); return [...inner.keys()]; };
  /** A page of another site cannot follow the film's clock, and would show an error of the browser. */
  const strangers = () => {
    for (const el of document.querySelectorAll<HTMLIFrameElement>('iframe[src]')) {
      const to = URL.parse(el.src);
      if (!to || !/^https?:$/.test(to.protocol) || to.origin === location.origin) continue;
      el.removeAttribute('src');
      el.src = 'about:blank';
      remark({ kind: 'blocked', text: `a frame from ${to.hostname} stays empty, because it could not follow the film’s clock` });
    }
  };

  const met = new WeakSet<HTMLIFrameElement>();
  /** Frames that have just come, and are not yet what they are going to be. */
  const comingFrames = () => [...document.querySelectorAll('iframe')].filter((el) => {
    if (met.has(el)) return false;
    met.add(el);
    try { return (el.srcdoc || (el.src && el.src !== 'about:blank')) && el.contentWindow?.location.href === 'about:blank'; } catch { return false; }
  });

  const loading = (): HTMLImageElement[] => [...document.images].filter((img) => !img.complete && (img.src || img.srcset));
  const decoded = new WeakMap<HTMLImageElement, string>();
  /** Waits for what has come into the page since it was last looked at. */
  const newcomers = async () => {
    grown = false;
    run(() => time.onGrown());
    meetVideos();
    strangers();
    const frames = comingFrames();
    if (frames.length) await arrives(Promise.all(frames.map((el) => new Promise((done) => { el.addEventListener('load', done, { once: true }); }))));
    const missing = loading();
    if (missing.length) await arrives(Promise.all(missing.map((img) => new Promise<void>((done) => { img.addEventListener('load', () => done(), { once: true }); img.addEventListener('error', () => done(), { once: true }); }))));
    const fresh = [...document.images].filter((img) => img.complete && img.naturalWidth && decoded.get(img) !== img.currentSrc);
    for (const img of fresh) decoded.set(img, img.currentSrc);
    if (fresh.length) await atMost(PATIENCE, Promise.all(fresh.map((img) => img.decode().catch(() => {}))));
  };
  const arrive = async () => {
    if (grown) await newcomers();
    document.body?.offsetWidth; // text that has just come asks for its fonts now
    if (document.fonts.status === 'loading') await arrives(document.fonts.ready);
    for (const svg of document.querySelectorAll('svg')) if (!svg.ownerSVGElement && svg.querySelector('animate, animateTransform, animateMotion, set')) { svg.pauseAnimations(); svg.setCurrentTime(now / 1000); }
    if (videos.size) await showVideos();
  };

  const time: PageTime = {
    now: () => now,
    setSteps(list) { steps = list; for (const page of inners()) page.setSteps(list); },
    adopt(page, there) { inner.set(page, there); page.setSteps(steps); if (now) page.startAt(now); page.onRemark = (one) => remark(one); deed = now; },
    async ready() {
      if (document.readyState !== 'complete') await arrives(new Promise<void>((done) => w.addEventListener('load', () => done(), { once: true })));
      for (const el of document.querySelectorAll('*')) if (el.shadowRoot) shadows.add(el.shadowRoot);
      eager(document);
      strangers();
      for (const page of inners()) await page.ready();
      for (let i = 0; i < 2; i++) { await tasks(); await answers(); }
      grown = true;
      await arrive();
      pausing = [...document.styleSheets].some((sheet) => { try { return [...sheet.cssRules].some((rule) => rule.cssText.includes('paused')); } catch { return false; } });
      // Whatever moved while it loaded goes back to its beginning.
      sync();
    },
    async go(t, wanted = () => true) {
      if (first) { first = false; await step(now, true); } else if (bent !== time.bends) { sync(); await follow(); }
      bent = time.bends;
      if (t < now - HAIR) { now = t; run(() => time.before(t)); for (const page of inners()) await page.go(t); sync(); await follow(); return astray ? 'again' : 'there'; }
      while (now < t - HAIR) {
        if (!wanted()) return 'stopped';
        // When nobody asked for a frame, it goes straight to where something happens.
        const soon = callbacks.size || rides.size || inners().some((page) => page.until() <= now) || (time.thorough && drawings.size) ? now : Math.min(nextTimer(), ...inners().map((page) => page.until()), Math.max(now, time.next(now)), listens || watchers.size ? nextTurn() : Infinity);
        const next = soon > now + HAIR ? (soon > t ? Infinity : stepAfter(soon - 2 * HAIR)) : stepAfter(now);
        if (next > t + HAIR) await step(t, false); else await step(next, true, next > t - HAIR);
        if (astray) return 'again';
      }
      return 'there';
    },
    reaches: (t) => (t >= now - HAIR || t >= deed - HAIR) && inners().every((page) => page.reaches(t)),
    until() {
      if (callbacks.size || rides.size || drawings.size || document.querySelector('svg animate, svg animateTransform, svg animateMotion, svg set') || [...videos.values()].some(Boolean)) return now;
      return Math.max(now, Math.min(nextTimer(), nextMove(), time.next(now), ...inners().map((page) => page.until())));
    },
    arrive,
    at(t, what) { timers.set(nextId, { due: t, every: null, fn: what }); return nextId++; },
    drop(id) { timers.delete(id); },
    next: () => Infinity,
    onGrown: () => {},
    onScroll: () => {},
    onFrame(draw) { drawings.add(draw); return () => { drawings.delete(draw); }; },
    before: () => {},
    deed() { deed = now; },
    stir() { news = true; },
    refresh: async () => { sync(); await follow(); },
    frame, tasks,
    bends: [],
    own,
    scroll(el, { left, top }, length, ease) { const one = el instanceof Window ? rootScroller() : el; const [x, y] = where(one); ride(one, left ?? x, top ?? y, length, ease); },
    startAt(t) { now = deed = t; },
    traffic: () => ({ open: 0, files: 0, early: 0, moves: 0 }),
    thorough: false,
    track, remark, remarks,
    onRemark: () => {},
    leave() { leaving = true; time.onLeave(now); },
    onLeave: () => {},
  };
  return time;
}
