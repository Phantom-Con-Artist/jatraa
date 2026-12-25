import type { Layer } from '../format.ts';
import { contentEnd } from '../pace.ts';
import type { Place, Scene } from '../scene.ts';
import type { Cell, FromStage, Got, Look, Named, Outline, Piece, Remark, Setup, Spot, ToStage, Want } from '../web/talk.ts';
import type { Gl } from './gl.ts';

/** One moment of a page, as large as the film needs it, with what the film changes in it. */
export interface Sight extends Look { cells: Cell[]; /** Elements that are left out of the page. */ hide: string[] }
/** A picture of that. */
export interface Shot {
  t: number;
  /** It stays the same until here. */
  until: number;
  width: number; height: number;
  sheets: Array<{ texture: WebGLTexture; width: number; height: number }>;
  pieces: Piece[]; cells: Cell[];
  spots: Record<string, Spot[]>;
  room: [width: number, height: number];
  used: number; bytes: number;
}

const BUDGET = 320e6;
/** Pages that are open at the same time. */
const MOST = 8;
/** How long a page may say nothing while it is asked for something. */
const PATIENCE = 10_000;
const HAIR = 1e-3;

interface Asked { key: string; sight: Sight; clock: number; soon: boolean; /** What the page had been told when this was asked for. */ era?: number; turn?: number }
/** Moments at which only the whereabouts of elements are wanted. */
interface Sought { key: string; look: Look; clock: number }
/** Where the elements are from one moment until another. */
interface Known { t: number; until: number; spots: Record<string, Spot[]> }
/** So many moments are asked for at once. In between, a page can be drawn. */
const AT_ONCE = 60;
const MOST_KNOWN = 20_000;

/** Where a page comes from. Another source is another page. */
const sourceOf = ({ html, code, src, css }: Layer) => JSON.stringify({ html: html || undefined, code: code || undefined, src: src || undefined, css: css || undefined });
const keyOf = ({ width, height, values, inside, cells, hide }: Sight): string => JSON.stringify([width, height, values, inside, cells, hide]);
/** Where elements are does not depend on how they are moved from there. */
const lookKey = ({ width, height, values, inside }: Look): string => JSON.stringify([width, height, values, inside.flatMap(({ id, text, style }) => (text === undefined && !style ? [] : [{ id, text, style }]))]);

/** Whether a page is told the same, whatever its elements are called. */
const alike = (a: Setup, b: Setup): boolean => a.steps.length === b.steps.length && a.steps.every((t, i) => t === b.steps[i]) && JSON.stringify({ ...a, steps: 0, named: a.named.filter((n) => n.time) }) === JSON.stringify({ ...b, steps: 0, named: b.named.filter((n) => n.time) });

/** A page of the film that is open somewhere behind the picture. */
class Stage {
  readonly id: string;
  readonly source: string;
  label = '';
  /** From which film its instructions are. */
  scene: Scene | null = null;
  setup: Setup | null = null;
  frame: HTMLIFrameElement | null = null;
  port: MessagePort | null = null;
  /** It is on its way. */
  opening = false;
  woken = false;
  /** Why it cannot be shown. */
  problem = '';
  /** Asked for, but not yet passed on. */
  readonly asked = new Map<string, Asked>();
  readonly flying = new Map<number, Asked>();
  readonly shots = new Map<string, Shot[]>();
  readonly sought = new Map<string, Sought>();
  readonly seeking = new Map<number, { era: number; list: Sought[] }>();
  /** Goes up whenever the page is told something else, and whenever its pictures may be other ones because of that. */
  era = 0; turn = 0;
  /** Who wants to know what is in it. */
  readonly telling = new Map<number, (outline: Outline | Error) => void>();
  /** Where its elements are, by what it is told and how large it is. */
  readonly known = new Map<string, Known[]>();
  count = 0;
  remarks: Remark[] = [];
  used = 0;
  heard = 0;
  constructor(id: string, source: string) { this.id = id; this.source = source; }
  get busy(): boolean { return this.opening || this.asked.size > 0 || this.flying.size > 0 || this.sought.size > 0 || this.seeking.size > 0 || this.telling.size > 0; }
}

/**
 * The live pages of a film. Each runs apart from the rest of the program, on a stage of its own,
 * and is asked for pictures of the moments that the film shows.
 */
export class Live {
  readonly #gl: Gl;
  /** Where the film's things are served. */
  base = '';
  onArrive: () => void = () => {};
  /** Whether the present drawing has to do without a picture that is on its way. */
  missed = false;
  /** Asks for one picture at a time, the newest, as someone is dragging the playhead. */
  patient = false;
  /** Keeps a second page ready for going back in time. */
  spare = false;
  readonly #stages = new Map<string, Stage>();
  /** What was last shown of each layer. */
  readonly #last = new Map<string, Shot>();
  #scene: Scene | null = null;
  #holder: HTMLElement | null = null;
  #clock = 0;
  #count = 0;
  #bytes = 0;
  #watch = 0;
  #waiting: Array<() => void> = [];

  constructor(gl: Gl) { this.#gl = gl; }

  load(scene: Scene, base: string) {
    if (base !== this.base) { this.close(); this.base = base; }
    this.#scene = scene;
    for (const stage of this.#stages.values()) if (stage.problem) this.#drop(stage);
  }

  /** Starts a new drawing. */
  begin() { this.missed = false; this.#clock++; this.#trim(); }
  /** How many bytes the pictures of its pages take. */
  get bytes(): number { return this.#bytes; }
  get pending(): boolean { return [...this.#stages.values()].some((s) => s.busy); }
  /** Waits until everything is here that is needed now, but not for what is only needed soon. */
  async wait() { while ([...this.#stages.values()].some((s) => s.opening || s.sought.size || s.seeking.size || [...s.asked.values(), ...s.flying.values()].some((one) => !one.soon))) await new Promise<void>((done) => { this.#waiting.push(done); }); }
  /** Waits until nothing is on its way any more. */
  async settle() { while (this.pending) await new Promise<void>((done) => { this.#waiting.push(done); }); }
  #arrived() { for (const done of this.#waiting.splice(0)) done(); this.onArrive(); }

  /** What cannot be shown, by layer. */
  get problems(): Map<string, string> { return new Map([...this.#present()].flatMap((s) => (s.problem ? [[s.id, s.problem] as const] : []))); }
  /** What went wrong in pages that can be shown. */
  get remarks(): Map<string, Remark[]> {
    // Of an act that has been taken away nothing counts any more.
    const now = (s: Stage) => s.remarks.filter(({ kind, where }) => kind !== 'act' || !where || !!this.#scene?.places.has(where));
    return new Map([...this.#present()].flatMap((s) => { const list = now(s); return list.length ? [[s.id, list] as const] : []; }));
  }
  *#present(): Generator<Stage> { for (const stage of this.#stages.values()) { const place = this.#scene?.places.get(stage.id); if (place && sourceOf(place.layer) === stage.source) yield stage; } }

  /** The page of a layer. It is opened when it is not. */
  #stageOf(place: Place): Stage {
    const source = sourceOf(place.layer);
    const key = `${place.id}\u0001${source}`;
    let stage = this.#stages.get(key);
    if (!stage) this.#stages.set(key, (stage = new Stage(place.id, source)));
    stage.used = this.#clock;
    if (stage.scene !== this.#scene) {
      stage.scene = this.#scene;
      const setup = this.#setupOf(place);
      const same = stage.setup && JSON.stringify([...stage.setup.steps]) === JSON.stringify([...setup.steps]) && JSON.stringify({ ...stage.setup, steps: 0 }) === JSON.stringify({ ...setup, steps: 0 });
      if (!same) {
        // Pictures of a page that remembers what it was told may be other ones now. More names change nothing in them.
        // What is still on its way was made before the page heard of this.
        stage.era++;
        if (stage.setup) { stage.known.clear(); stage.count = 0; if (!alike(stage.setup, setup)) { stage.turn++; this.#forget(stage); } }
        stage.setup = setup;
        this.#post(stage, { setup });
      }
    }
    return stage;
  }

  #setupOf(place: Place): Setup {
    const scene = this.#scene!;
    const rhythm = scene.rhythmOf(place).sort((a, b) => a.t - b.t);
    const [steps, values, sizes]: [number[], Setup['values'], Setup['sizes']] = [[], [], []];
    let told = '';
    for (const { t, values: v, width, height } of rhythm) {
      if (!steps.length || t > steps.at(-1)! + 1e-4) steps.push(t);
      const text = JSON.stringify(v);
      if (text !== told) { values.push([values.length ? t : 0, v]); told = text; }
      const size = sizes.at(-1);
      if (!size || size[1] !== width || size[2] !== height) sizes.push([size ? t : 0, width, height]);
    }
    const named: Named[] = [];
    const visit = (children: readonly Place[]) => {
      for (const { layer, children: inner } of children) {
        if (layer.type === 'group') visit(inner);
        if (layer.type !== 'element' || !layer.select) continue;
        const time = scene.timesOf(scene.places.get(layer.id)!, steps);
        named.push({ id: layer.id, select: String(layer.select), ...(layer.units?.some((u) => ['glyph', 'word', 'line'].includes(u.by)) && { split: true }), ...(time && { time }) });
      }
    };
    visit(place.children);
    return { fps: scene.film.fps, steps: Float64Array.from(steps), length: contentEnd(place.layer, scene.lengthOf(place)), named, ...scene.actsOf(place), scheme: String(place.plan.still.scheme ?? 'light'), values, sizes, spare: this.spare };
  }

  /** Where the elements of a page are, or null while that is on its way. */
  readonly spots = (place: Place, look: Look): Record<string, Spot[]> | null => {
    const stage = this.#stageOf(place);
    if (stage.problem) return {};
    const key = lookKey(look);
    const found = stage.known.get(key)?.find((one) => Math.abs(one.t - look.t) < HAIR || (look.t > one.t && look.t < one.until - HAIR));
    if (found) return found.spots;
    this.missed = true;
    const name = `${key}@${look.t.toFixed(3)}`;
    const before = stage.sought.get(name);
    if (before) before.clock = this.#clock; else if (![...stage.seeking.values()].some(({ era, list }) => era === stage.era && list.some((one) => one.key === key && Math.abs(one.look.t - look.t) < HAIR))) stage.sought.set(name, { key, look, clock: this.#clock });
    this.#wake(stage);
    return null;
  };
  #learn(stage: Stage, key: string, known: Known) {
    if (++stage.count > MOST_KNOWN) { stage.known.clear(); stage.count = 1; }
    const list = stage.known.get(key);
    if (list) list.push(known); else stage.known.set(key, [known]);
  }

  /** What is in a page at a moment. The page has to have been drawn. */
  async outline(place: Place, look: Look, within?: string): Promise<Outline> {
    const stage = this.#stageOf(place);
    if (stage.problem) throw new Error(stage.problem);
    if (!stage.port) { void this.#wake(stage); while (stage.opening || !(stage.port || stage.problem)) await new Promise<void>((done) => { this.#waiting.push(done); }); }
    if (stage.problem) throw new Error(stage.problem);
    const { t, width, height, values } = look;
    const n = ++this.#count;
    if (!stage.flying.size && !stage.seeking.size) stage.heard = performance.now();
    const answer = new Promise<Outline | Error>((done) => { stage.telling.set(n, done); });
    this.#post(stage, { outline: { n, look: { t, width, height, values, inside: [] }, within } });
    this.#guard();
    const outline = await answer;
    if (outline instanceof Error) throw outline;
    return outline;
  }

  /** The picture of a page at a moment. While it is on its way, the one that was there before. */
  shot(place: Place, sight: Sight): Shot | null {
    const stage = this.#stageOf(place);
    if (stage.problem) return null;
    const key = keyOf(sight);
    const known = this.#find(stage, key, sight.t);
    if (known) { known.used = this.#clock; this.#last.set(place.id, known); return known; }
    this.missed = true;
    this.#ask(stage, key, sight, false);
    return this.#last.get(place.id) ?? null;
  }
  /** Asks for a picture that will be needed soon. */
  soon(place: Place, sight: Sight) {
    const stage = this.#stageOf(place);
    const key = keyOf(sight);
    if (!stage.problem && !this.#find(stage, key, sight.t)) this.#ask(stage, key, sight, true);
  }

  /** The same for moments that follow in the film, counted in frames from here. */
  ahead(place: Place, sight: Sight, frames: readonly number[]) {
    if (!frames.length) return;
    const { setup } = this.#stageOf(place);
    if (!setup) return;
    const at = setup.steps.findIndex((t) => t > sight.t - HAIR);
    if (at < 0) return;
    const lately = <T extends [number, ...unknown[]]>(list: T[], t: number) => list.findLast(([from]) => from <= t + HAIR);
    for (const n of frames) {
      const t = setup.steps[at + n];
      if (t === undefined) return;
      const [, width, height] = lately(setup.sizes, t) ?? [0, sight.width, sight.height];
      this.soon(place, { ...sight, t, width, height, values: setup.values.length > 1 ? lately(setup.values, t)![1] : sight.values });
    }
  }

  #find(stage: Stage, key: string, t: number): Shot | undefined { return stage.shots.get(key)?.find((shot) => Math.abs(shot.t - t) < HAIR || (t > shot.t && t < shot.until - HAIR)); }

  #ask(stage: Stage, key: string, sight: Sight, soon: boolean) {
    const name = `${key}@${sight.t.toFixed(3)}`;
    for (const one of stage.flying.values()) if (one.turn === stage.turn && one.key === key && Math.abs(one.sight.t - sight.t) < HAIR) { one.clock = this.#clock; one.soon &&= soon; return; }
    const before = stage.asked.get(name);
    if (before) { before.clock = this.#clock; before.soon &&= soon; } else stage.asked.set(name, { key, sight, clock: this.#clock, soon });
    this.#wake(stage);
  }
  /** Once the drawing has said all that it needs, the most urgent goes first. */
  #wake(stage: Stage) {
    if (!stage.frame && !stage.opening) void this.#open(stage);
    if (stage.woken) return;
    stage.woken = true;
    queueMicrotask(() => { stage.woken = false; this.#send(stage); });
  }

  #send(stage: Stage) {
    if (!stage.port) return;
    // What nobody has asked for lately, nobody waits for.
    for (const [name, one] of stage.asked) if (one.clock < this.#clock - 1) stage.asked.delete(name);
    if (this.patient) { const old = [...stage.flying].filter(([, one]) => one.clock < this.#clock - 1).map(([n]) => n); if (old.length && stage.asked.size) { for (const n of old) stage.flying.delete(n); this.#post(stage, { drop: old }); } }
    while (stage.flying.size < (this.patient ? 1 : 2) && stage.asked.size) {
      const [name, next] = [...stage.asked].sort(([, a], [, b]) => Number(a.soon) - Number(b.soon) || a.sight.t - b.sight.t)[0]!;
      stage.asked.delete(name);
      const n = ++this.#count;
      if (!stage.flying.size) stage.heard = performance.now();
      stage.flying.set(n, { ...next, era: stage.era, turn: stage.turn });
      this.#post(stage, { want: { n, ...next.sight } satisfies Want });
    }
    // A picture brings along where everything is, so nobody has to ask for that by itself.
    for (const [name, one] of stage.sought) {
      const comes = [...stage.flying.values(), ...stage.asked.values()].some(({ sight, era = stage.era }) => era === stage.era && Math.abs(sight.t - one.look.t) < HAIR && lookKey(sight) === one.key);
      if (one.clock < this.#clock - 1 || comes) stage.sought.delete(name);
    }
    while (stage.sought.size && stage.seeking.size < 2) {
      const list = [...stage.sought.values()].sort((a, b) => a.look.t - b.look.t).slice(0, AT_ONCE);
      for (const one of list) stage.sought.delete(`${one.key}@${one.look.t.toFixed(3)}`);
      const n = ++this.#count;
      if (!stage.flying.size && !stage.seeking.size) stage.heard = performance.now();
      stage.seeking.set(n, { era: stage.era, list });
      this.#post(stage, { follow: { n, looks: list.map((one) => one.look) } });
    }
    this.#guard();
  }
  #post(stage: Stage, message: ToStage) { stage.port?.postMessage(message); }

  async #open(stage: Stage) {
    stage.opening = true;
    const others = [...this.#stages.values()].filter((s) => s !== stage && s.frame && !s.busy).sort((a, b) => a.used - b.used);
    while (others.length >= MOST) this.#shut(others.shift()!);
    try {
      const answer = await fetch(`${this.base}page`, { method: 'POST', body: stage.source });
      if (!answer.ok) throw new Error((await answer.text()).slice(0, 2000) || `the page cannot be opened (${answer.status})`);
      const { url, label, error } = (await answer.json()) as { url: string; label: string; error?: string };
      stage.label = label;
      if (error) throw new Error(error);
      await this.#meet(stage, url);
    } catch (error) { this.#fail(stage, (error as Error).message); }
    stage.opening = false;
    this.#send(stage);
    this.#arrived();
  }

  /** Puts the stage into the window, where nobody sees it, and waits until it answers. */
  async #meet(stage: Stage, url: string) {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:absolute;left:0;top:0;border:0;width:8192px;height:8192px;transform-origin:0 0;transform:scale(calc(1/8192))';
    frame.title = 'A page of the film';
    frame.tabIndex = -1;
    frame.src = url;
    stage.frame = frame;
    let timer = 0;
    try {
      await new Promise<void>((done, fail) => {
        timer = window.setTimeout(() => fail(new Error('its page does not come up')), 20_000);
        const meet = ({ source, data }: MessageEvent) => {
          if (source !== frame.contentWindow || data?.jatraa !== 'stage') return;
          removeEventListener('message', meet);
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = ({ data: said }: MessageEvent<FromStage>) => {
            // A page is told first what film it is in, and only then asked for anything.
            if ('hello' in said && stage.frame === frame) { stage.port = port1; if (stage.setup) this.#post(stage, { setup: stage.setup }); done(); }
            this.#hear(stage, said);
          };
          frame.contentWindow!.postMessage({ jatraa: 'film' }, '*', [port2]);
        };
        addEventListener('message', meet);
        this.#house().append(frame);
      });
    } finally { clearTimeout(timer); }
  }
  /**
   * The browser leaves out what cannot be seen, and slows down what is only see-through. So the
   * pages stand in a corner of the window, each as a whole but as small as one dot.
   */
  #house(): HTMLElement {
    if (this.#holder?.isConnected) return this.#holder;
    const holder = (this.#holder = document.createElement('div'));
    holder.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;z-index:99;pointer-events:none';
    holder.inert = true;
    holder.setAttribute('aria-hidden', 'true');
    document.body.append(holder);
    return holder;
  }

  #hear(stage: Stage, said: FromStage) {
    stage.heard = performance.now();
    if ('got' in said) this.#take(stage, said.got);
    else if ('followed' in said) {
      const { n, spots, until } = said.followed;
      const sought = stage.seeking.get(n);
      if (sought?.era === stage.era) for (const [i, { key, look }] of sought.list.entries()) this.#learn(stage, key, { t: look.t, until: until[i]!, spots: spots[i]! });
      stage.seeking.delete(n);
      this.#send(stage);
      this.#arrived();
    } else if ('outlined' in said) {
      const { n, outline } = said.outlined;
      stage.telling.get(n)?.(outline);
      stage.telling.delete(n);
      this.#arrived();
    } else if ('failed' in said) { stage.flying.delete(said.failed.n); this.#fail(stage, said.failed.why); } else if ('remarks' in said) { stage.remarks = []; for (const one of said.remarks) this.#note(stage, one); } else if ('remark' in said) this.#note(stage, said.remark);
  }
  #note(stage: Stage, { fatal, ...remark }: Remark) {
    if (fatal) this.#fail(stage, `${remark.where ? `${remark.where}: ` : ''}${remark.text}`);
    else if (stage.remarks.length < 40 && !stage.remarks.some((r) => r.kind === remark.kind && r.text === remark.text && r.where === remark.where)) stage.remarks.push(remark);
  }

  #take(stage: Stage, { n, t, until, sheets, pieces, spots, room }: Got) {
    const one = stage.flying.get(n);
    stage.flying.delete(n);
    if (!one) { for (const sheet of sheets) sheet.close(); this.#send(stage); return; } // nobody wants it any more
    const shot: Shot = { t, until, width: one.sight.width, height: one.sight.height, cells: one.sight.cells, pieces, spots, room, used: this.#clock, bytes: 0, sheets: sheets.map((sheet) => { const { width, height } = sheet; const texture = this.#gl.sheet(sheet, width, height); sheet.close(); return { texture, width, height }; }) };
    for (const { width, height } of shot.sheets) shot.bytes += width * height * 4 * 1.33;
    this.#bytes += shot.bytes;
    const list = stage.shots.get(one.key);
    // Made before the page heard of a change: good enough to look at until the next one, but for nothing else.
    if (one.turn !== stage.turn) { this.#last.set(stage.id, shot); this.#kept.add(shot); } else if (list) list.push(shot); else stage.shots.set(one.key, [shot]);
    if (one.era === stage.era && (stage.setup?.named.length || stage.setup?.pointer)) this.#learn(stage, lookKey(one.sight), { t, until, spots });
    this.#send(stage);
    this.#arrived();
  }

  #fail(stage: Stage, why: string) {
    if (stage.problem) return;
    stage.problem = why;
    this.#shut(stage);
    this.#last.delete(stage.id);
    this.#arrived();
  }

  /** Sees to it that a page that got stuck does not hold up everything. */
  #guard() {
    if (this.#watch) return;
    this.#watch = window.setInterval(() => {
      let any = false;
      for (const stage of this.#stages.values()) {
        if (!stage.flying.size && !stage.seeking.size && !stage.telling.size) continue;
        any = true;
        if (performance.now() - stage.heard > PATIENCE) this.#fail(stage, 'the page does not answer. Is there a loop in its script that never ends?');
      }
      if (!any) { clearInterval(this.#watch); this.#watch = 0; }
    }, 1000);
  }

  /** Closes the page itself. Its pictures stay. */
  #shut(stage: Stage) {
    stage.port?.close();
    stage.frame?.remove();
    stage.port = stage.frame = null;
    for (const tell of stage.telling.values()) tell(new Error(stage.problem || 'the page was closed'));
    for (const list of [stage.asked, stage.flying, stage.sought, stage.seeking, stage.telling]) list.clear();
  }
  #forget(stage: Stage) { for (const list of stage.shots.values()) for (const shot of list) this.#free(stage, shot); stage.shots.clear(); }
  #free(stage: Stage, shot: Shot) {
    // What was shown last stays until there is something newer.
    if (this.#last.get(stage.id) === shot) { shot.used = -1; this.#kept.add(shot); return; }
    this.#bytes -= shot.bytes;
    for (const { texture } of shot.sheets) this.#gl.gl.deleteTexture(texture);
  }
  /** Pictures that belong to no page any more, but may still be on the screen. */
  readonly #kept = new Set<Shot>();
  #drop(stage: Stage) { this.#shut(stage); this.#forget(stage); for (const [key, one] of this.#stages) if (one === stage) this.#stages.delete(key); }

  #trim() {
    for (const shot of this.#kept) if (![...this.#last.values()].includes(shot)) { this.#kept.delete(shot); this.#bytes -= shot.bytes; for (const { texture } of shot.sheets) this.#gl.gl.deleteTexture(texture); }
    if (this.#bytes < BUDGET) return;
    const all = [...this.#stages.values()].flatMap((stage) => [...stage.shots].flatMap(([key, list]) => list.map((shot) => ({ stage, key, list, shot })))).sort((a, b) => a.shot.used - b.shot.used);
    for (const { stage, key, list, shot } of all) {
      if (this.#bytes < BUDGET * 0.7 || shot.used >= this.#clock - 2) break;
      if (this.#last.get(stage.id) === shot) continue;
      list.splice(list.indexOf(shot), 1);
      if (!list.length) stage.shots.delete(key);
      this.#free(stage, shot);
    }
  }

  /** Lets go of all pictures. The pages stay open. */
  rest() { for (const stage of this.#stages.values()) this.#forget(stage); this.#last.clear(); this.#trim(); }

  /** Opens again those whose files were changed since. */
  async refresh(): Promise<boolean> {
    const stages = [...this.#stages.values()].filter((s) => s.label);
    if (!stages.length) return false;
    const answer = await fetch(`${this.base}page/stale`, { method: 'POST', body: JSON.stringify(stages.map((s) => s.label)) }).catch(() => null);
    if (!answer?.ok) return false;
    const stale = new Set((await answer.json()) as string[]);
    const old = stages.filter((s) => stale.has(s.label));
    for (const stage of old) this.#drop(stage);
    if (old.length) this.#arrived();
    return old.length > 0;
  }

  close() { for (const stage of [...this.#stages.values()]) this.#drop(stage); this.#last.clear(); this.#trim(); clearInterval(this.#watch); this.#watch = 0; }
}
