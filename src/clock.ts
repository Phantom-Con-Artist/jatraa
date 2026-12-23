import type { Patch } from './capture.ts';

export interface RawAnimation {
  element: number;
  pseudo: string | null;
  kind: string;
  name: string;
  bornUs: number;
  delay: number;
  duration: number;
  iterations: number | 'infinite';
  direction: string;
  easing: string;
  rate: number;
  keyframes: Array<{ offset: number; easing: string; values: Record<string, string> }>;
  interruptedUs?: number;
}

export type RawValue = number | string;

export interface RawRecording {
  /** element id -> property -> [frame time, value], stored only when the value changes */
  tracks: Record<number, Record<string, Array<[number, RawValue]>>>;
  presence: Array<{ atUs: number; element: number; present: boolean }>;
  elements: Array<{ id: number; parent: number | null; selector: string; tag: string; text: string }>;
  animations: RawAnimation[];
  audio: Array<{ atUs: number; detail: string }>;
  blindSpots: string[];
  boxes: Record<number, Array<[number, number, number, number, number]>>;
  /** Something changed in a way that quick measuring does not notice at once, so times may be late. */
  missed: boolean;
}

export interface PatchReport { hits: number; error?: string }

export interface Picked {
  selector: string;
  text: string;
  box: { x: number; y: number; width: number; height: number };
  /** The elements around it, nearest first. */
  within: string[];
}

export interface PageClock {
  now(): number;
  advance(us: number): Promise<void>;
  /** Thorough measuring reads every element on every frame, which is slow on large pages. */
  startRecording(detail: boolean, thorough: boolean): void;
  stopRecording(): RawRecording;
  props(el: Element): Record<string, RawValue>;
  /** The topmost element at a point in the viewport. */
  pick(x: number, y: number): Picked | null;
  /** Per patch: how many animations it has changed so far, and why it could not. */
  patchReport(): PatchReport[];
}

/**
 * Runs inside the page before any of its scripts, so it must be self-contained.
 *
 * Script time (Date, performance.now, timers, requestAnimationFrame) is replaced
 * by a clock that only moves when advance() is called. CSS and Web Animations are
 * frozen from outside through DevTools and moved here by setting currentTime.
 * Scripts see frames only on the fps grid, as they would in a real browser.
 */
export function installClock(config: { fps: number; patches: Patch[] }): void {
  const w = window as any;
  if (w.__jatraa) return;

  // Every load is a first visit, or a page that remembers being seen would replay differently.
  try { sessionStorage.clear(); } catch { /* not allowed here, so nothing is stored either */ }

  const realRaf = w.requestAnimationFrame.bind(w) as typeof requestAnimationFrame;
  const realTimeout = w.setTimeout.bind(w) as (fn: () => void, ms: number) => number;
  const realNow = performance.now.bind(performance);
  const RealDate = Date;
  const EPOCH = RealDate.UTC(2026, 0, 1);
  const frameTime = (n: number) => Math.round((n * 1e6) / config.fps);

  let now = 0;
  let frame = -1;
  let started = false;

  const wrap = (owner: any, name: string, around: (real: (...args: any[]) => any) => (this: any, ...args: any[]) => any) => {
    if (typeof owner?.[name] === 'function') owner[name] = around(owner[name]);
  };

  // --- Real frames ---------------------------------------------------------
  // Drawing is slow, so the browser only draws a virtual frame when it may have something to
  // tell the page: animation events, observers, scrolling. Now and then it does so regardless.
  const DRAW_EVERY = 6;
  let drawAlways = false;
  let drawNext = true;
  for (const name of ['ResizeObserver', 'IntersectionObserver']) {
    if (w[name]) w[name] = new Proxy(w[name], { construct(target, args, newTarget) { drawAlways = true; return Reflect.construct(target, args, newTarget); } });
  }
  wrap(Document.prototype, 'startViewTransition', (real) => function (...args) { drawAlways = true; return real.apply(this, args); });
  for (const owner of [w, Element.prototype]) {
    for (const name of ['scroll', 'scrollTo', 'scrollBy', 'scrollIntoView']) {
      wrap(owner, name, (real) => function (...args) { drawNext = true; return real.apply(this, args); });
    }
  }
  for (const name of ['scrollTop', 'scrollLeft']) {
    const { get, set } = Object.getOwnPropertyDescriptor(Element.prototype, name)!;
    Object.defineProperty(Element.prototype, name, { configurable: true, enumerable: true, get, set(value) { drawNext = true; set!.call(this, value); } });
  }

  // --- Network -------------------------------------------------------------
  // Time stands still while the page waits for an answer, so it arrives at the same moment in every run.
  const PATIENCE_MS = 3000;
  let inFlight = 0;
  let givenUpOn = 0;
  const track = (promise: Promise<unknown>) => {
    inFlight++;
    const settle = () => { inFlight--; givenUpOn = Math.min(givenUpOn, inFlight); };
    promise.then(settle, settle);
    return promise;
  };
  wrap(w, 'fetch', (real) => function (...args) { return track(real.apply(w, args)); });
  for (const read of ['json', 'text', 'arrayBuffer', 'blob', 'bytes', 'formData']) {
    wrap(w.Response?.prototype, read, (real) => function (...args) { return track(real.apply(this, args)); });
  }
  wrap(XMLHttpRequest.prototype, 'send', (real) => function (...args) {
    void track(new Promise<void>((done) => this.addEventListener('loadend', () => done(), { once: true })));
    return real.apply(this, args);
  });
  const network = async () => {
    const since = realNow();
    while (inFlight > givenUpOn) {
      if (realNow() - since > PATIENCE_MS) { givenUpOn = inFlight; return; } // a stream, or a server that never answers
      await new Promise<void>((done) => realTimeout(done, 2));
      await yieldTask(); // reading the body counts as a new wait
    }
  };

  // Yields to the browser's task queue so promises and messages can run.
  const channel = new MessageChannel();
  const waiting: Array<() => void> = [];
  channel.port1.onmessage = () => waiting.shift()?.();
  const yieldTask = () => new Promise<void>((done) => { waiting.push(done); channel.port2.postMessage(0); });
  const realFrame = () => new Promise<void>((done) => realRaf(() => done()));

  const run = (fn: () => void) => {
    try { fn(); } catch (error) { w.reportError(error); }
  };

  // --- Script time ---------------------------------------------------------
  // Dates step 5ms at the first frame, as if the page took that long to show. GSAP skips a frame
  // that comes within about 4ms of its start, which would show its elements unstyled for one frame.
  const epoch = () => EPOCH + Math.floor(now / 1000) + (started ? 5 : 0);
  w.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [epoch()], newTarget),
    apply: () => new RealDate(epoch()).toString(),
    get: (target, key) => (key === 'now' ? epoch : Reflect.get(target, key)),
  });
  Performance.prototype.now = () => now / 1000;

  let seed = 0x2f6e2b1;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  interface Timer { due: number; every: number | null; fn: () => void }
  const timers = new Map<number, Timer>();
  let nextId = 1;
  let insideTimer = false;
  const addTimer = (handler: any, delay: any, args: any[], repeat: boolean) => {
    const fn = typeof handler === 'function' ? () => handler.apply(w, args) : () => (0, eval)(String(handler));
    // Timers started by timers wait at least 1ms, so a zero-delay chain cannot hang the clock.
    const wait = Math.max(Math.round((Number(delay) || 0) * 1000), insideTimer || repeat ? 1000 : 0);
    timers.set(nextId, { due: now + wait, every: repeat ? wait : null, fn });
    return nextId++;
  };
  w.setTimeout = (fn: any, delay?: any, ...args: any[]) => addTimer(fn, delay, args, false);
  w.setInterval = (fn: any, delay?: any, ...args: any[]) => addTimer(fn, delay, args, true);
  w.clearTimeout = w.clearInterval = (id: number) => { timers.delete(id); };
  w.requestIdleCallback = (fn: any) => addTimer(() => fn({ didTimeout: false, timeRemaining: () => 10 }), 1, [], false);
  w.cancelIdleCallback = w.clearTimeout;

  const runTimers = async (until: number) => {
    for (;;) {
      let id = 0;
      let next: Timer | undefined;
      for (const [key, timer] of timers) {
        if (timer.due <= until && (!next || timer.due < next.due)) { id = key; next = timer; }
      }
      if (!next) return;
      now = Math.max(now, next.due);
      if (next.every === null) timers.delete(id);
      else next.due += next.every;
      insideTimer = true;
      run(next.fn);
      insideTimer = false;
      await yieldTask();
    }
  };

  let frameCallbacks = new Map<number, FrameRequestCallback>();
  let runningCallbacks = new Map<number, FrameRequestCallback>();
  w.requestAnimationFrame = (fn: FrameRequestCallback) => { frameCallbacks.set(nextId, fn); return nextId++; };
  w.cancelAnimationFrame = (id: number) => { frameCallbacks.delete(id); runningCallbacks.delete(id); };
  const runFrameCallbacks = () => {
    runningCallbacks = frameCallbacks;
    frameCallbacks = new Map();
    for (const fn of runningCallbacks.values()) run(() => fn(now / 1000));
  };

  // --- Elements ------------------------------------------------------------
  const ids = new WeakMap<Element, number>();
  const infos: RawRecording['elements'] = [];
  const isUnique = (selector: string, el: Element) => {
    const found = document.querySelectorAll(selector);
    return found.length === 1 && found[0] === el;
  };
  const selectorOf = (el: Element): string => {
    if (el.id && isUnique(`#${CSS.escape(el.id)}`, el)) return `#${CSS.escape(el.id)}`;
    const tag = el.localName;
    if (!el.parentElement) return tag;
    const classes = [...el.classList].slice(0, 3).map((c) => `.${CSS.escape(c)}`).join('');
    if (classes && isUnique(classes, el)) return classes;
    if (isUnique(tag, el)) return tag;
    const twins = [...el.parentElement.children].filter((c) => c.localName === tag);
    const place = twins.length > 1 ? `:nth-of-type(${twins.indexOf(el) + 1})` : '';
    return `${selectorOf(el.parentElement)} > ${tag}${place}`;
  };
  const idOf = (el: Element): number => {
    let id = ids.get(el);
    if (id === undefined) {
      const parent = el.parentElement ? idOf(el.parentElement) : null;
      id = infos.length;
      ids.set(el, id);
      const text = (el.childElementCount ? '' : el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      infos.push({ id, parent, selector: selectorOf(el), tag: el.localName, text });
    }
    return id;
  };

  // --- What may have changed -------------------------------------------------
  // Reading the styles of a large page takes far longer than running it. Between full looks, only
  // elements that may differ are read: those that moved, are animated or were touched by a script.
  const INHERITED = /color|fill|stroke|font|letter|visibility|--/i;
  const touched = new Set<Element>();
  let lookAtAll = true;
  const touch = (el: Element | null | undefined, inside: boolean) => {
    if (!el) return;
    touched.add(el);
    if (inside) for (const child of el.querySelectorAll('*')) touched.add(child);
  };
  const noteMutations = (records: MutationRecord[]) => {
    for (const { type, target, attributeName, oldValue } of records) {
      const el = target instanceof Element ? target : target.parentElement;
      if (el?.closest('head, style')) lookAtAll = true;
      else if (attributeName === 'style') touch(el, INHERITED.test(`${oldValue} ${el?.getAttribute('style')}`));
      else if (type === 'attributes' && /^(class|id|hidden|open|data-|aria-)/.test(attributeName!)) touch(el?.parentElement ?? el, true); // may restyle its siblings too
      else touch(el, true);
    }
  };
  const mutations = new MutationObserver(noteMutations);
  // States such as :hover and :checked change without a trace in the document.
  for (const type of ['pointerover', 'pointerdown', 'pointerup', 'click', 'keydown', 'input', 'change', 'focusin', 'focusout', 'toggle', 'scroll']) {
    w.addEventListener(type, () => { lookAtAll = true; }, { capture: true, passive: true });
  }

  // --- CSS and Web Animations ----------------------------------------------
  /** base is currentTime at sinceUs; lastSet and syncedUs describe the latest update. */
  interface Live { raw: RawAnimation; target: Element; base: number; sinceUs: number; lastSet: number; syncedUs: number; rate: number; finished: boolean; stage: string }
  const live = new Map<Animation, Live>();
  const declared: RawAnimation[] = [];
  const reports: PatchReport[] = config.patches.map(() => ({ hits: 0 }));

  if (config.patches.some((p) => p.css)) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(config.patches.map((p) => p.css ?? '').join('\n'));
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }

  const nameOf = (a: any): string => a.animationName ?? a.transitionProperty ?? a.id ?? '';

  const applyPatches = (a: Animation, effect: KeyframeEffect) => {
    config.patches.forEach((patch, i) => {
      const [, selector, pseudo = null] = /^(.*?)(::[\w-]+)?$/s.exec(patch.selector ?? '')!;
      if (!selector || !effect.target?.matches(selector) || effect.pseudoElement !== pseudo) return;
      if (patch.name && patch.name !== nameOf(a)) return;
      const report = reports[i]!;
      try { applyPatch(a, effect, patch); report.hits++; } catch (error) { report.error = error instanceof Error ? error.message : String(error); }
    });
  };

  const applyPatch = (a: Animation, effect: KeyframeEffect, patch: Patch) => {
    const timing: OptionalEffectTiming = {};
    // Patches are in real time, so an animation playing at double speed needs double the value.
    const rate = Math.abs(a.playbackRate) || 1;
    if (patch.durationMs !== undefined) timing.duration = patch.durationMs * rate;
    if (patch.delayMs !== undefined) timing.delay = patch.delayMs * rate;
    if (patch.easing !== undefined && a.constructor.name === 'Animation') timing.easing = patch.easing;
    effect.updateTiming(timing);
    if (patch.keyframes) effect.setKeyframes(patch.keyframes as Keyframe[]);
    // CSS keeps its easing on each keyframe rather than on the whole animation.
    if (patch.easing !== undefined) {
      const own = a.constructor.name !== 'Animation';
      effect.setKeyframes(effect.getKeyframes().map(({ computedOffset, ...k }) => ({ ...k, easing: own ? patch.easing! : 'linear' })) as Keyframe[]);
    }
  };

  const register = (a: Animation) => {
    const effect = a.effect;
    if (!(effect instanceof KeyframeEffect) || !effect.target) return;
    applyPatches(a, effect);
    const timing = effect.getComputedTiming();
    const at = Number(a.currentTime ?? 0);
    const raw: RawAnimation = {
      element: idOf(effect.target),
      pseudo: effect.pseudoElement,
      kind: a.constructor.name,
      name: nameOf(a),
      bornUs: now - Math.round((at * 1000) / (a.playbackRate || 1)),
      delay: timing.delay ?? 0,
      duration: Number(timing.duration) || 0,
      iterations: timing.iterations === Infinity ? 'infinite' : timing.iterations ?? 1,
      direction: timing.direction ?? 'normal',
      easing: timing.easing ?? 'linear',
      rate: a.playbackRate,
      keyframes: effect.getKeyframes().map((k) => {
        const { offset, computedOffset, easing, composite, ...values } = k as any;
        return { offset: computedOffset, easing, values: Object.fromEntries(Object.entries(values).map(([p, v]) => [p, String(v)])) };
      }),
    };
    declared.push(raw);
    live.set(a, { raw, target: effect.target, base: at, sinceUs: now, lastSet: at, syncedUs: now, rate: a.playbackRate, finished: false, stage: '' });
    drawNext = true;
  };

  const syncAnimations = () => {
    // getAnimations() also flushes styles, which is what starts new transitions.
    for (const a of document.getAnimations()) {
      if (!(a.timeline instanceof DocumentTimeline)) continue; // scroll-driven: follows scroll, not time
      const state = live.get(a);
      if (!state || (state.finished && a.playState === 'running')) { register(a); continue; }
      const current = Number(a.currentTime ?? 0);
      // The page paused, resumed, seeked or changed speed: count again from the last update.
      if (a.playState !== 'running' || Math.abs(current - state.lastSet) > 0.01 || a.playbackRate !== state.rate) {
        state.base = current;
        state.sinceUs = a.playState === 'running' ? state.syncedUs : now;
        state.rate = a.playbackRate;
      }
      if (a.playState === 'running') a.currentTime = state.base + ((now - state.sinceUs) / 1000) * state.rate;
      state.lastSet = Number(a.currentTime ?? 0);
      state.syncedUs = now;
      const stage = `${a.playState} ${a.effect?.getComputedTiming().currentIteration}`;
      if (stage !== state.stage) { state.stage = stage; drawNext = true; } // it has events to send
    }
    for (const [a, state] of live) {
      if (!state.finished) touch(state.target, INHERITED.test(Object.keys(state.raw.keyframes[0]?.values ?? {}).join()));
      if (a.playState === 'finished') state.finished = true;
      else if (a.playState === 'idle') {
        if (!state.finished) state.raw.interruptedUs = now;
        live.delete(a);
        drawNext = true;
      }
    }
  };

  // --- Audio ---------------------------------------------------------------
  const audio: RawRecording['audio'] = [];
  const fileName = (src: string) => (src.startsWith('data:') ? 'inline audio' : src.split('/').pop() || 'media');
  const realPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    audio.push({ atUs: now, detail: `${this.localName} plays ${fileName(this.currentSrc || this.src)}` });
    return realPlay.call(this);
  };
  for (const type of [w.AudioBufferSourceNode, w.OscillatorNode]) {
    if (!type) continue;
    const start = type.prototype.start;
    type.prototype.start = function (when = 0, ...rest: any[]) {
      const wait = Math.max(0, when - this.context.currentTime);
      audio.push({ atUs: now + Math.round(wait * 1e6), detail: type === w.OscillatorNode ? 'tone starts' : 'sound starts' });
      return start.call(this, when, ...rest);
    };
  }

  // --- Measuring -----------------------------------------------------------
  const px = (value: string) => parseFloat(value) || 0;
  const DEG = 180 / Math.PI;

  /** Values local to the element, so a moving parent does not make its children "move". */
  const props = (el: Element, cs = getComputedStyle(el)): Record<string, RawValue> => {
    const out: Record<string, RawValue> = {};
    let x = 0, y = 0, width = 0, height = 0;
    if (el instanceof HTMLElement) {
      const free = cs.position === 'absolute' || cs.position === 'fixed';
      x = free && cs.left.endsWith('px') ? px(cs.left) + px(cs.marginLeft) : el.offsetLeft;
      y = free && cs.top.endsWith('px') ? px(cs.top) + px(cs.marginTop) : el.offsetTop;
      const border = cs.boxSizing === 'border-box';
      width = cs.width.endsWith('px') ? px(cs.width) + (border ? 0 : px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth)) : el.offsetWidth;
      height = cs.height.endsWith('px') ? px(cs.height) + (border ? 0 : px(cs.paddingTop) + px(cs.paddingBottom) + px(cs.borderTopWidth) + px(cs.borderBottomWidth)) : el.offsetHeight;
    } else if (el instanceof SVGGraphicsElement) {
      try { ({ x, y, width, height } = el.getBBox()); } catch { /* not rendered */ }
    }
    let m = new DOMMatrix(cs.transform === 'none' ? undefined : cs.transform);
    if (cs.scale && cs.scale !== 'none') {
      const [sx, sy = sx] = cs.scale.split(' ').map(Number);
      m = new DOMMatrix().scale(sx, sy).multiply(m);
    }
    if (cs.rotate && cs.rotate !== 'none' && cs.rotate.endsWith('deg') && !cs.rotate.includes(' ')) m = new DOMMatrix().rotate(px(cs.rotate)).multiply(m);
    if (cs.translate && cs.translate !== 'none') {
      const [tx = '0', ty = '0'] = cs.translate.split(' ');
      m = new DOMMatrix().translate(tx.endsWith('%') ? (px(tx) * width) / 100 : px(tx), ty.endsWith('%') ? (px(ty) * height) / 100 : px(ty)).multiply(m);
    }
    const scaleX = Math.hypot(m.m11, m.m12, m.m13);
    out.x = x + m.m41;
    out.y = y + m.m42;
    out.width = width;
    out.height = height;
    out.scaleX = scaleX;
    if (m.is2D) {
      out.scaleY = scaleX ? (m.a * m.d - m.b * m.c) / scaleX : Math.hypot(m.c, m.d);
      if (scaleX) out.rotate = Math.atan2(m.b, m.a) * DEG;
    } else {
      out.scaleY = Math.hypot(m.m21, m.m22, m.m23);
      out.z = m.m43;
      if (scaleX) {
        out.rotateY = Math.asin(Math.max(-1, Math.min(1, -m.m13 / scaleX))) * DEG;
        out.rotateX = Math.atan2(m.m23, m.m33) * DEG;
        out.rotate = Math.atan2(m.m12, m.m11) * DEG;
      }
    }
    out.opacity = Number(cs.opacity);
    out.blur = px(/blur\(([\d.]+)px/.exec(cs.filter)?.[1] ?? '0');
    out.radius = px(cs.borderTopLeftRadius);
    out.background = cs.backgroundColor;
    out.color = cs.color;
    if (el instanceof SVGElement) {
      out.fill = cs.fill;
      out.stroke = cs.stroke;
      out.dashOffset = px(cs.strokeDashoffset);
    }
    if (!el.childElementCount) out.text = (el.textContent ?? '').trim().slice(0, 60);
    return out;
  };

  let tracks: RawRecording['tracks'] | null = null;
  let boxes: RawRecording['boxes'] | null = null;
  let presence: RawRecording['presence'] = [];
  let present = new Set<number>();
  const last = new Map<number, Record<string, RawValue>>();
  let where = new WeakMap<Element, DOMRect>();
  let thorough = false;
  let missed = false;
  let framesSinceFull = 0;

  const sample = () => {
    if (!tracks) return;
    noteMutations(mutations.takeRecords());
    const first = last.size === 0;
    const trusted = !first && !thorough && !lookAtAll;
    const full = !trusted || ++framesSinceFull >= 8;
    if (full) framesSinceFull = 0;
    const seen = new Set<number>();
    /** Returns whether anything is different from before. */
    const note = (id: number, values: Record<string, RawValue>): boolean => {
      const before = last.get(id);
      const track = (tracks![id] ??= {});
      let changed = false;
      for (const key in values) {
        if (before && before[key] === values[key]) continue;
        (track[key] ??= []).push([now, values[key]!]);
        changed = true;
      }
      last.set(id, values);
      return changed;
    };
    note(idOf(document.documentElement), { scrollX: w.scrollX, scrollY: w.scrollY });
    for (const el of document.body?.querySelectorAll('*') ?? []) {
      if (/^(script|style|template|link|meta|title|defs|br)$/.test(el.localName)) continue;
      const { x, y, width, height } = el.getBoundingClientRect();
      const was = where.get(el);
      const expected = !was || touched.has(el) || was.x !== x || was.y !== y || was.width !== width || was.height !== height;
      if (expected) where.set(el, new DOMRect(x, y, width, height));
      if (!expected && !full) {
        if (present.has(ids.get(el)!)) seen.add(ids.get(el)!);
        continue;
      }
      const cs = getComputedStyle(el);
      const shown = cs.display !== 'none';
      const unexpected = trusted && !expected;
      if (unexpected && shown !== present.has(ids.get(el)!)) missed = true;
      if (!shown) continue;
      const id = idOf(el);
      seen.add(id);
      if (note(id, props(el, cs)) && unexpected) missed = true;
      if (boxes) {
        const box = [x, y, width, height].map((n) => Math.round(n * 100) / 100) as [number, number, number, number];
        const track = (boxes[id] ??= []);
        if (track.at(-1)?.slice(1).join() !== box.join()) track.push([now, ...box]);
      }
    }
    if (!first) {
      for (const id of seen) if (!present.has(id)) presence.push({ atUs: now, element: id, present: true });
      for (const id of present) if (!seen.has(id)) presence.push({ atUs: now, element: id, present: false });
    }
    present = seen;
    touched.clear();
    lookAtAll = false;
  };

  // --- Moving time ---------------------------------------------------------
  const gridFrame = async (n: number) => {
    started = true;
    await runTimers(frameTime(n));
    now = frameTime(n);
    frame = n;
    syncAnimations();
    runFrameCallbacks();
    syncAnimations();
    if (drawAlways || drawNext || n % DRAW_EVERY === 0) {
      drawNext = false;
      await realFrame();
    }
    // Frameworks spread their updates over a few tasks.
    for (let i = 0; i < 3; i++) await yieldTask();
    await network();
    sample();
  };

  const clock: PageClock = {
    now: () => now,
    async advance(us) {
      while (frameTime(frame + 1) <= us) await gridFrame(frame + 1);
      if (us > now) {
        // Between frames: CSS and Web Animations move exactly, scripts keep their last frame.
        await runTimers(us);
        now = us;
        syncAnimations();
        await realFrame();
      }
    },
    startRecording(detail, everything) {
      mutations.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeOldValue: true });
      thorough = everything;
      missed = false;
      where = new WeakMap();
      tracks = {};
      boxes = detail ? {} : null;
      presence = [];
      present = new Set();
      last.clear();
      sample();
    },
    stopRecording() {
      mutations.disconnect();
      const changed: RawRecording['tracks'] = {};
      for (const [id, track] of Object.entries(tracks ?? {})) {
        const kept = Object.entries(track).filter(([, points]) => points.length > 1);
        if (kept.length) changed[Number(id)] = Object.fromEntries(kept);
      }
      tracks = null;
      const moving = new Set([...Object.keys(changed).map(Number), ...declared.map((a) => a.element), ...presence.map((p) => p.element)]);
      const movingBoxes = Object.fromEntries(Object.entries(boxes ?? {}).filter(([id]) => moving.has(Number(id))));
      boxes = null;
      const blindSpots: string[] = [];
      const count = (selector: string, why: string) => {
        const n = document.querySelectorAll(selector).length;
        if (n) blindSpots.push(`${n} <${selector}>: ${why}`);
      };
      count('canvas', 'drawing inside it is not described, use a contact sheet');
      count('video', 'plays on the real clock, so its frames are not controlled');
      count('iframe', 'content inside it is neither controlled nor described');
      const shadows = [...document.querySelectorAll('*')].filter((el) => el.shadowRoot).length;
      if (shadows) blindSpots.push(`${shadows} shadow root(s): content inside is not described`);
      return { tracks: changed, presence, elements: infos, animations: declared, audio, blindSpots, boxes: movingBoxes, missed };
    },
    props: (el) => props(el),
    pick(x, y) {
      const el = document.elementsFromPoint(x, y).find((e) => e !== document.documentElement && e !== document.body);
      if (!el) return null;
      const { selector, text } = infos[idOf(el)]!;
      const box = el.getBoundingClientRect();
      const within: string[] = [];
      for (let up = el.parentElement; up && up !== document.body && up !== document.documentElement; up = up.parentElement) within.push(infos[idOf(up)]!.selector);
      return { selector, text, box: { x: box.x, y: box.y, width: box.width, height: box.height }, within };
    },
    patchReport: () => reports,
  };
  Object.defineProperty(w, '__jatraa', { value: clock, enumerable: false });
}
