import { newHand, type Hand } from './hands.ts';
import type { Trail } from './links.ts';
import { newMemory, type Memory } from './memory.ts';
import type { Around, Lifted, PageSide } from './page.ts';
import type { Cell, FromStage, Got, Piece, Setup, Spot, ToStage, Traffic, Want } from './talk.ts';
import { OWN } from './talk.ts';

/**
 * Holds a live page, moves it through time and hands pictures of it to the film. The page is drawn
 * into a canvas as the browser itself would draw it, at any size, so it stays sharp however close
 * the film's camera comes.
 */

const MOST_SIDE = 8192;
/** Pages kept at different moments, so that going back does not always begin again. */
const MOST_RUNS = 3;
/** Empty pixels between two pictures on a sheet, so that neither shines into the other. */
const APART = 8;

type Drawable = CanvasRenderingContext2D & { drawElementImage(el: Element, x: number, y: number, width: number, height: number): void };
const canvas = document.querySelector('canvas') as HTMLCanvasElement & { requestPaint(): void };
const g = canvas.getContext('2d') as Drawable;
const path = new URLSearchParams(location.search).get('page') ?? '/';

let port: MessagePort | null = null;
const post = (message: FromStage, transfer: Transferable[] = []) => port?.postMessage(message, transfer);

let setup: Setup | null = null;
/** What its pages are waiting for. */
let traffic: Traffic = { open: 0, files: 0, early: 0, moves: 0 };
/** After somebody clicked, the page may well go where it only looked ahead before. */
const GOING = 3000;

/** One visit to the page. */
interface Run {
  frame: HTMLIFrameElement; side: PageSide;
  size: [width: number, height: number];
  used: number;
  /** Nothing has happened in it yet. */
  fresh: boolean;
  /** It runs ahead to see where things will be. */
  scout?: boolean;
  /** How far it had come when it was last asked. */
  at: number;
  /** What its pointer has done so far. */
  hand: Hand;
  memory: Memory; trail: Trail;
  /** Told when it goes to another page of its own accord. */
  moved: Promise<void>;
  dead?: boolean;
}
const runs: Run[] = [];
let turn = 0;
/** What it draws sets things in motion, so it has to be drawn at every frame on the way. */
let thorough = false;

function fit(frame: HTMLIFrameElement, size: [number, number], width: number, height: number): boolean {
  if (size[0] === width && size[1] === height) return false;
  [size[0], size[1]] = [width, height];
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  // Its own size has to be that of the largest page in it, or the browser leaves out what lies outside.
  const [w, h] = [Math.max(...runs.map((r) => r.size[0]), width), Math.max(...runs.map((r) => r.size[1]), height)];
  if (canvas.style.width !== `${w}px`) canvas.style.width = `${w}px`;
  if (canvas.style.height !== `${h}px`) canvas.style.height = `${h}px`;
  return true;
}

/** A page that is just being opened is not among the runs yet. */
let opening: Pick<Run, 'frame' | 'size' | 'at' | 'hand' | 'memory' | 'trail'> | null = null;
const runOf = (page: Window) => (opening?.frame.contentWindow === page ? opening : runs.find((run) => run.frame.contentWindow === page));
const around: Around = {
  get setup() { return setup; },
  startOf: (page) => runOf(page)?.at ?? 0,
  handOf: (page) => runOf(page)?.hand,
  visitOf: runOf,
  leaves: (page, t) => { const run = runOf(page); if (run) run.at = t; },
  fit: (page, width, height) => { const run = runOf(page); return !!run && fit(run.frame, run.size, width, height); },
};
Object.defineProperty(window, '__jatraaStage', { value: around });

async function visit(given: Setup): Promise<Run> {
  const frame = document.createElement('iframe');
  try { return await open(frame, given); } catch (error) { frame.remove(); throw error; } finally { opening = null; }
}
async function open(frame: HTMLIFrameElement, given: Setup): Promise<Run> {
  frame.setAttribute('drawable', '');
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
  frame.tabIndex = -1;
  // A page in a frame is light or dark as the frame is.
  frame.style.colorScheme = given.scheme;
  const size: Run['size'] = [0, 0];
  fit(frame, size, given.sizes[0]?.[1] ?? 1280, given.sizes[0]?.[2] ?? 720);
  frame.src = path;
  const loaded = () => new Promise<void>((done) => frame.addEventListener('load', () => done(), { once: true }));
  const first = loaded();
  const [hand, memory, trail]: [Hand, Memory, Trail] = [newHand(), newMemory(`visit ${turn}.${Date.now()}`), []];
  opening = { frame, size, at: 0, hand, memory, trail };
  canvas.append(frame);
  await Promise.race([first, new Promise((done) => setTimeout(done, 20_000))]);
  const meet = () => {
    const side = frame.contentWindow?.__jatraaPage;
    if (!side) throw new Error('it could not be opened');
    side.time.traffic = () => (traffic.early && side.time.now() - hand.did < GOING ? { ...traffic, open: traffic.open + traffic.early } : traffic);
    side.time.thorough = thorough;
    side.time.onRemark = (remark) => post({ remark });
    for (const remark of side.time.remarks) post({ remark });
    return side;
  };
  const run: Run = { frame, side: meet(), size, used: ++turn, fresh: true, at: opening.at, hand, memory, trail, moved: new Promise(() => {}) };
  opening = run;
  const watch = () => { run.moved = loaded().then(async () => { if (run.dead) return; run.side = meet(); watch(); await begin(); }); run.moved.catch(() => { run.dead = true; }); };
  /** It is ready once it no longer turns into another one while it loads. */
  const begin = async (): Promise<string> => { for (;;) { const { side, moved } = run; const title = await Promise.race([side.begin(setup ?? given), moved.then(() => null)]); if (title !== null) return title; } };
  watch();
  const title = await begin();
  runs.push(run);
  post({ ready: { title } });
  return run;
}
function leave(run: Run) { run.dead = true; run.frame.remove(); const i = runs.indexOf(run); if (i >= 0) runs.splice(i, 1); }
const oldest = (): Run => [...runs].sort((a, b) => a.used - b.used)[0]!;

/** The page at or before a moment, from where it can get there. Without one it is opened again. */
async function runFor(t: number): Promise<Run> {
  const able = runs.filter((run) => !run.dead && run.side.time.reaches(t)).sort((a, b) => b.side.time.now() - a.side.time.now());
  let run = able[0];
  if (!run) { while (runs.length >= MOST_RUNS) leave(oldest()); run = await visit(setup!); }
  run.used = ++turn;
  return run;
}

const paint = (draw: () => void) => new Promise<void>((done, fail) => {
  canvas.addEventListener('paint', () => { try { draw(); done(); } catch (error) { fail(error as Error); } }, { once: true });
  canvas.requestPaint();
});
const frameOf = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/** A picture that has to be drawn, how, and in which pass. */
interface Part { piece: Piece; kx: number; ky: number; x0: number; y0: number; fill?: string; pass: number }
interface Pass { only: Element[] | null; hidden: Element[]; part?: Cell['part'] }

/** What has to be drawn, in which passes, and where it goes on the sheets. */
function plan(want: Want, lifted: Lifted[], away: Element[]): { parts: Part[]; passes: Pass[]; sheets: Array<[number, number]> } {
  const parts: Part[] = [];
  const passes: Pass[] = [];
  const add = (cell: number, index: number, pass: number, area: readonly [number, number, number, number]) => {
    const { kx, ky, x0, y0, within, fill } = want.cells[cell]!;
    const [left, top] = [Math.max(within[0], Math.floor(area[0] * kx + x0 + 1e-3)), Math.max(within[1], Math.floor(area[1] * ky + y0 + 1e-3))];
    const [right, bottom] = [Math.min(within[2], Math.ceil(area[2] * kx + x0 - 1e-3)), Math.min(within[3], Math.ceil(area[3] * ky + y0 - 1e-3))];
    if (right <= left || bottom <= top) return false;
    parts.push({ piece: { cell, index, sheet: 0, at: [0, 0], x: left, y: top, width: Math.min(MOST_SIDE, right - left), height: Math.min(MOST_SIDE, bottom - top) }, kx, ky, x0, y0, fill, pass });
    return true;
  };
  const visible = lifted.filter(({ spot }) => spot.opacity > 1e-3);
  const hidden = [...new Set([...visible.map((l) => l.el), ...away])];
  const whole = want.cells.findIndex((c) => !c.id);
  if (whole >= 0 && add(whole, 0, 0, [0, 0, want.width, want.height])) passes.push({ only: null, hidden });
  // Elements that would cover each other, or lie in one another, are drawn one after the other.
  const apart = (a: Lifted, b: Lifted) => !a.el.contains(b.el) && !b.el.contains(a.el) && (a.spot.ink[2] < b.spot.ink[0] || b.spot.ink[2] < a.spot.ink[0] || a.spot.ink[3] < b.spot.ink[1] || b.spot.ink[3] < a.spot.ink[1]);
  for (const part of [undefined, 'box', 'text'] as const) {
    const cells = [...want.cells.entries()].filter(([, cell]) => cell.id && cell.part === part);
    const classes: Lifted[][] = [];
    for (const one of visible) {
      if (!cells.some(([, { id, index }]) => id === one.id && (index ?? one.index) === one.index)) continue;
      const free = classes.find((list) => list.every((other) => apart(one, other)));
      if (free) free.push(one); else classes.push([one]);
    }
    for (const list of classes) {
      const pass = passes.length;
      let any = false;
      for (const { id, index, spot } of list) for (const [n, cell] of cells) if (cell.id === id && (cell.index ?? index) === index && add(n, index, pass, spot.ink)) any = true;
      if (any) passes.push({ only: list.map((l) => l.el), hidden: hidden.filter((el) => list.some((l) => l.el !== el && l.el.contains(el))), part });
    }
  }
  // On shelves, the tallest first. The page itself is nearly always the largest.
  const sheets: Array<[number, number]> = [];
  let [x, y, tall] = [0, 0, 0];
  for (const { piece } of [...parts].sort((a, b) => b.piece.height - a.piece.height)) {
    if (!sheets.length || x + piece.width > MOST_SIDE) { y += tall; x = tall = 0; }
    if (!sheets.length || y + piece.height > MOST_SIDE) { sheets.push([0, 0]); [x, y, tall] = [0, 0, 0]; }
    const sheet = sheets.at(-1)!;
    piece.sheet = sheets.length - 1;
    piece.at = [x, y];
    sheet[0] = Math.max(sheet[0], x + piece.width);
    sheet[1] = Math.max(sheet[1], y + piece.height);
    x += piece.width + APART;
    tall = Math.max(tall, piece.height + APART);
    // A new shelf begins once this one is as wide as the widest thing.
    if (x >= Math.max(sheet[0], 2048)) { y += tall; x = tall = 0; }
  }
  return { parts, passes, sheets };
}

/** Until when nothing in the page changes, neither by itself nor by what the film tells it. */
function lasts(run: Run, t: number): number {
  let until = run.side.time.until();
  for (const list of [setup!.values, setup!.sizes]) for (const [at] of list) if (at > t + 1e-4) { until = Math.min(until, at); break; }
  return Math.max(t, until);
}

async function draw(run: Run, want: Want): Promise<void> {
  const { side, frame } = run;
  const { spots, lifted } = side.dress(want.inside, want.cells.flatMap((c) => c.id ?? []));
  const { parts, passes, sheets } = plan(want, lifted, want.hide.flatMap((id) => side.named(id)));
  const pictures: ImageBitmap[] = [];
  for (const [n, [width, height]] of sheets.entries()) {
    if (canvas.width < width || canvas.height < height || canvas.width * canvas.height > 4 * width * height + 1e6) [canvas.width, canvas.height] = [Math.ceil(width / 64) * 64, Math.ceil(height / 64) * 64];
    let clean = false;
    for (const [k, pass] of passes.entries()) {
      const own = parts.filter((part) => part.pass === k && part.piece.sheet === n);
      if (!own.length) continue;
      side.show(pass.only, pass.hidden, pass.part);
      const all = () => {
        if (!clean) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); }
        for (const { piece: { at: [ax, ay], x, y, width: w, height: h }, kx, ky, x0, y0, fill } of own) {
          g.save();
          g.beginPath();
          g.rect(ax, ay, w, h);
          g.clip();
          g.setTransform(kx, 0, 0, ky, ax - x + x0, ay - y + y0);
          if (fill) { g.fillStyle = fill; g.fillRect(0, 0, want.width, want.height); }
          g.drawElementImage(frame, 0, 0, want.width, want.height);
          g.restore();
        }
        // The browser takes a page to be where it was drawn last, and after two frames it stops painting one
        // that is out of sight, and frames in it as well. So it comes back to the corner at the end, as small
        // as the one dot that can be seen of it, and without leaving anything there.
        g.save();
        g.beginPath();
        g.rect(0, 0, 0, 0);
        g.clip();
        g.drawElementImage(frame, 0, 0, 1, 1);
        g.restore();
        clean = true;
      };
      // A page that has just come may not have been drawn yet.
      try { await paint(all); } catch { await frameOf(); await frameOf(); await paint(all); }
    }
    pictures.push(await createImageBitmap(canvas, 0, 0, width, height));
  }
  const got: Got = { n: want.n, t: want.t, sheets: pictures, pieces: parts.map((part) => part.piece), spots, room: side.room(), until: lasts(run, want.t) };
  post({ got }, pictures);
}

/** Brings a page to a moment, also when it turns into another page on the way. */
async function bring(run: Run, t: number, wanted: () => boolean): Promise<'there' | 'stopped' | 'again'> {
  run.side.undress();
  run.fresh = false;
  for (;;) {
    const { moved, side } = run;
    const end = await Promise.race([side.time.go(t, () => { run.at = side.time.now(); return wanted(); }), moved.then(() => null)]);
    if (end === null) continue;
    if (end === 'there') await Promise.race([side.time.arrive(), moved]);
    return end;
  }
}
/** A page that is at a moment, or none when nobody wants it any more. */
async function reach(t: number, wanted: () => boolean, from?: Run): Promise<Run | null> {
  for (let run = from ?? await runFor(t); ; run = await runFor(t)) {
    const end = await bring(run, t, wanted);
    if (end !== 'again') return end === 'there' ? run : null;
    thorough = true;
    for (const old of [...runs]) leave(old);
  }
}

/** Something the film asked for. */
type Order = Exclude<ToStage, { drop: unknown }>;
const queue: Order[] = [];
const dropped = new Set<number>();
let working = false;
const numberOf = (order: Order) => ('want' in order ? order.want.n : 'follow' in order ? order.follow.n : 'outline' in order ? order.outline.n : 0);

async function serve(order: Order) {
  if ('setup' in order) { change(order.setup); return; }
  const n = numberOf(order);
  const wanted = () => !dropped.has(n);
  if (!wanted()) return;
  if ('want' in order) {
    const { want } = order;
    const run = await reach(want.t, wanted);
    if (!run) return;
    await run.side.tell(want.values, want.width, want.height);
    await draw(run, want);
  } else if ('follow' in order) {
    const { looks } = order.follow;
    const [spots, until]: [Array<Record<string, Spot[]>>, number[]] = [[], []];
    // Many moments are looked at on a run of its own, so that whoever watches does not have to wait for the page to come back.
    const few = looks.length < 3;
    let run = few ? await runFor(looks[0]!.t) : runs.find((r) => r.side.time.reaches(looks[0]!.t) && (r.scout || r.fresh) && !r.dead) ?? await visit(setup!);
    for (const { t, width, height, values, inside } of looks) {
      if (!run.side.time.reaches(t)) { if (few) run = await runFor(t); else { leave(run); run = await visit(setup!); } }
      const there = await reach(t, wanted, run);
      if (!there) return;
      run = there;
      run.scout = !few;
      await run.side.tell(values, width, height);
      spots.push(run.side.dress(inside, []).spots);
      until.push(lasts(run, t));
    }
    if (!few) run.used = 0;
    post({ followed: { n, spots, until } });
  } else {
    const { look: { t, values, width, height }, within } = order.outline;
    const run = await reach(t, wanted);
    if (!run) return;
    await run.side.tell(values, width, height);
    post({ outlined: { n, outline: run.side.outline(within) } });
  }
}

async function work() {
  if (working) return;
  working = true;
  // As long as this is heard, the page has not got stuck in one of its scripts.
  const beat = setInterval(() => post({ busy: true }), 1000);
  for (let order = queue.shift(); order; order = queue.shift()) {
    try { await serve(order); } catch (error) { post({ failed: { n: numberOf(order), why: (error as Error).message } }); }
    dropped.delete(numberOf(order));
    // With nothing else to do, a page is made ready for going back.
    if (!queue.length && setup?.spare && runs.length && runs.length < MOST_RUNS && !runs.some((run) => run.fresh || run.side.time.reaches(0))) await visit(setup).catch(() => {});
  }
  clearInterval(beat);
  working = false;
}

/** Whether a page that is already open can go on with other instructions. */
function change(given: Setup) {
  const before = setup;
  setup = given;
  if (!before) return;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const again = before.fps !== given.fps || before.length !== given.length || before.scheme !== given.scheme || !same(before.pointer, given.pointer);
  const rhythm = before.steps.length !== given.steps.length || before.steps.some((t, i) => t !== given.steps[i]);
  /** From when on it is told something else than before. */
  const other = (a: Array<[number, ...unknown[]]>, b: Array<[number, ...unknown[]]>) => { const i = b.findIndex((entry, k) => !a[k] || !same(a[k], entry)); return i >= 0 ? b[i]![0] : a.length > b.length ? a[b.length]![0] : Infinity; };
  // The pointer sets off a while before it has to be there.
  const [old, next] = [before.acts, given.acts].map((acts) => acts.map((act): [number, unknown] => [act.at - 1500 / (given.pointer?.pace ?? 1), act]).sort(([a], [b]) => a - b)) as [Array<[number, unknown]>, Array<[number, unknown]>];
  const i = next.findIndex((one, k) => !same(one, old[k]));
  const done = i < 0 && old.length === next.length ? Infinity : Math.min(next[i < 0 ? next.length : i]?.[0] ?? Infinity, old[i < 0 ? next.length : i]?.[0] ?? Infinity);
  const from = Math.min(other(before.values, given.values), other(before.sizes, given.sizes), done);
  for (const run of [...runs]) {
    const { time } = run.side;
    // A page that lives only by what it is told takes the news as it is. Any other may have made something of the old values.
    // What is to be done before the moment where a page stands, only a new one can do.
    if (again || done <= time.now() || (!time.reaches(0) && (rhythm || from <= time.now()))) leave(run); else run.side.change(given);
  }
  post({ remarks: runs.flatMap((run) => run.side.time.remarks) });
}

function hear({ data }: MessageEvent<ToStage>) {
  if ('drop' in data) for (const n of data.drop) { const i = queue.findIndex((order) => numberOf(order) === n); if (i >= 0) queue.splice(i, 1); else if (working) dropped.add(n); }
  else { queue.push(data); void work(); }
}

async function keep() {
  await navigator.serviceWorker.register(`${OWN}keeper.js`, { scope: '/' });
  navigator.serviceWorker.addEventListener('message', ({ data }) => { traffic = data; });
  navigator.serviceWorker.startMessages();
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise<void>((done) => navigator.serviceWorker.addEventListener('controllerchange', () => done(), { once: true }));
}
const begun = keep();
addEventListener('message', async ({ source, ports, data }) => {
  if (source !== parent || port || data?.jatraa !== 'film') return;
  [port] = ports as [MessagePort];
  try { await begun; } catch (error) { post({ failed: { n: 0, why: (error as Error).message } }); return; }
  port.onmessage = hear;
  post({ hello: true });
});
parent.postMessage({ jatraa: 'stage' }, '*');
