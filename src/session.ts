import { EventEmitter } from 'node:events';
import { statSync, watch, type FSWatcher } from 'node:fs';
import { basename, dirname } from 'node:path';
import type { Browser } from 'puppeteer-core';
import { BrowserCapture, launchBrowser } from './browser.ts';
import type { Action, Inspection, Patch, Scene } from './capture.ts';
import type { Picked } from './clock.ts';
import { diffTimelines } from './diff.ts';
import { describeItem, describePatch, describePin, describeTimedAction, type Activity, type Change, type Item, type Note, type Pin, type Question, type SceneAction, type Who } from './feed.ts';
import { contactSheet, keyTimes, type SheetOptions } from './sheet.ts';
import type { Store } from './store.ts';
import { makeShot, Studio, type PageSettings, type Shot } from './studio.ts';
import { formatMs, type Timeline } from './timeline.ts';

/** What an agent has its eyes on. */
export interface Looking { fromUs: number; toUs: number; timesUs?: number[]; selector?: string }

export interface AgentState { id: number; name: string; doing: string | null; waiting: boolean; looking: Looking | null }

export type View = 'current' | 'proposed' | 'previous';

/** Everything the window shows, apart from timelines and frames. */
export interface SessionState {
  page: PageSettings | null;
  busy: string | null;
  error: string | null;
  range: { fromUs: number; toUs: number };
  actions: SceneAction[];
  items: Item[];
  agents: AgentState[];
  /** Keys of the takes to show: as accepted, with pending proposals, and before the latest change. */
  shots: Record<View, string | null>;
  undo: string | null;
  redo: string | null;
}

export interface Focus { atUs: number; selector?: string; view: View }

export class Agent {
  readonly id: number;
  readonly name: string;
  doing: string | null = null;
  waiting = false;
  looking: Looking | null = null;
  /** How far in the news this agent has read. */
  cursor: number;

  constructor(id: number, name: string, cursor: number) {
    this.id = id;
    this.name = name;
    this.cursor = cursor;
  }
}

interface Step { label: string; redo(): void; undo(): void }

const DEFAULT_RANGE = { fromUs: 0, toUs: 3_000_000 };
const LONGEST_US = 600_000_000;
const KEEP_ACTIVITY = 60;
const KEEP_SHEETS = 12;

/**
 * One page that a person and their agents work on together. When shared, an agent's patches
 * are proposals until the person accepts them; an agent working alone has nobody to ask.
 */
export class Session extends EventEmitter<{ state: []; notify: [{ title: string; body: string }] }> {
  readonly shared: boolean;
  readonly studio: Studio | null;
  readonly sheets = new Map<number, Buffer>();
  focus: Focus = { atUs: 0, view: 'current' };

  #store: Store | undefined;
  #browser: Promise<Browser> | undefined;
  /** The page used for exact questions, by both sides, one at a time. */
  #work: BrowserCapture | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  #version = 0;
  #nextId = 1;
  #page: PageSettings | null = null;
  #busy: string | null = null;
  #error: string | null = null;
  #range = DEFAULT_RANGE;
  #actions: SceneAction[] = [];
  #items: Item[] = [];
  #agents: Agent[] = [];
  #shots: Record<View, Shot | null> = { current: null, proposed: null, previous: null };
  /** Timelines recorded for agents, by shot key. */
  #known = new Map<string, Timeline>();
  /** What agents should hear about, in order. */
  #news: Array<{ seq: number; text: string; item?: number }> = [];
  #seq = 0;
  /** The latest news any agent has heard. */
  #heard = 0;
  #agentCount = 0;
  #waiters = new Set<() => void>();
  #done: Step[] = [];
  #undone: Step[] = [];
  #watchers: FSWatcher[] = [];
  #watched = new Map<string, string>();
  #reloadTimer: NodeJS.Timeout | undefined;
  #announced = false;
  #saveTimer: NodeJS.Timeout | undefined;
  #stillTicket = 0;
  #closed = false;

  constructor({ shared = false, store, cameras }: { shared?: boolean; store?: Store; cameras?: number } = {}) {
    super();
    this.shared = shared;
    this.#store = store;
    this.studio = shared ? new Studio(() => this.#launch(), cameras) : null;
    this.studio?.on('end', (take) => {
      if (take.key === this.#shots.current?.key && take.error) { this.#error = take.error; this.#changed(); }
    });
  }

  get state(): SessionState {
    const { current, proposed, previous } = this.#shots;
    return {
      page: this.#page, busy: this.#busy, error: this.#error, range: this.#range,
      actions: this.#actions, items: this.#items,
      agents: this.#agents.map(({ id, name, doing, waiting, looking }) => ({ id, name, doing, waiting, looking })),
      shots: { current: current?.key ?? null, proposed: proposed?.key ?? null, previous: previous?.key ?? null },
      undo: this.#done.at(-1)?.label ?? null, redo: this.#undone.at(-1)?.label ?? null,
    };
  }

  // --- Page ------------------------------------------------------------------

  async open(by: Who, page: PageSettings, name = 'The human'): Promise<void> {
    if (JSON.stringify(page) === JSON.stringify(this.#page)) { await this.reload(by); return; }
    this.#busy = `Opening ${page.url}`;
    this.#changed();
    try {
      await this.#enqueue(async () => {
        // The page on screen stays until the new one has opened.
        const work = await BrowserCapture.open(page.url, page, await this.#launch());
        await this.#work?.close();
        this.#save();
        this.#work = work;
        const sameAddress = this.#page?.url === page.url;
        this.#page = page;
        this.#error = null;
        this.#version++;
        this.#done = [];
        this.#undone = [];
        this.#shots = { current: null, proposed: null, previous: null };
        this.focus = { atUs: 0, view: 'current' };
        if (!sameAddress) {
          const saved = this.#store?.load(page.url);
          this.#range = saved?.range ?? DEFAULT_RANGE;
          this.#items = saved?.items ?? [];
          this.#actions = saved?.actions ?? [];
          this.#nextId = Math.max(this.#nextId, saved?.nextId ?? 1);
        }
        this.#watch(work.files);
      });
      if (by === 'human') this.#tell(`${name} opened ${page.url}`);
      this.#refresh();
      this.#preview();
    } finally {
      this.#busy = null;
      this.#changed();
    }
  }

  /**
   * Loads the source again and says how the motion differs, or null when there is nothing to compare with.
   * For accepted changes said to be in the source now, it instead compares the source with what was
   * approved. When they match, the patches are dropped; when they do not, the changes stay open.
   */
  async reload(by: Who | 'page', applied: number[] = []): Promise<string[] | null> {
    const changes = applied.map((id) => {
      const change = this.#items.find((i) => i.id === id);
      if (change?.type !== 'change' || change.status !== 'accepted') throw new Error(`#${id} is not an accepted change`);
      return change;
    });
    const { fromUs, toUs } = this.#range;
    let before = changes.length ? null : this.#timelineOf(this.#scene());
    this.#version++;
    this.#known.clear();
    let after: Timeline;
    try {
      after = await this.#turn(async (work) => {
        if (changes.length) {
          await work.reload(this.#scene());
          before = await work.record(fromUs, toUs);
        }
        const scene = this.#scene({ without: changes });
        await work.reload(scene);
        this.#watch(work.files);
        return this.#remember(scene, await work.record(fromUs, toUs));
      });
      this.#error = null;
    } catch (error) {
      this.#error = message(error);
      this.#refresh();
      throw error;
    }
    const difference = before && diffTimelines(before, after);
    const details = difference ?? [];
    const summary = details.length ? `:\n${details.map((d) => `    ${d}`).join('\n')}` : '';
    if (changes.length) {
      const numbers = changes.map((c) => `#${c.id}`).join(', ');
      if (!details.length) for (const c of changes) c.status = 'applied';
      this.#log(by, details.length ? `The source does not match ${numbers} yet` : `Put ${numbers} in the source`, { details });
      if (by === 'human') this.#tell(details.length ? `The human checked ${numbers}, but the source does not match yet${summary}` : `The human put ${numbers} in the source`);
    } else {
      if (by === 'page') this.#tell(`The source changed on disk, so the page was loaded again${summary || '. The motion is the same'}`);
      if (by === 'human') this.#tell(`The human loaded the page again${summary}`);
      if (details.length || by !== 'page') this.#log(by, by === 'page' ? 'The source changed' : 'Loaded the page again', { details });
    }
    this.#refresh();
    return difference;
  }

  setRange(fromUs: number, toUs: number): void {
    if (!(fromUs >= 0 && toUs > fromUs && toUs <= LONGEST_US)) throw new Error('The range must end after it starts, within 10 minutes');
    this.#range = { fromUs: Math.round(fromUs), toUs: Math.round(toUs) };
    this.#refresh();
  }

  /** Tries an action at once, so one that cannot work is never kept. */
  async act(by: Who, action: Action, atUs: number): Promise<SceneAction> {
    const entry = await this.#turn(async (work): Promise<SceneAction> => {
      await work.configure(this.#scene());
      await work.act(action, atUs);
      return { id: this.#nextId++, by, atUs: work.snap(atUs), action };
    });
    const step = {
      label: describeTimedAction(entry),
      redo: () => { this.#actions = [...this.#actions, entry].sort((a, b) => a.atUs - b.atUs); },
      undo: () => { this.#actions = this.#actions.filter((a) => a !== entry); },
    };
    if (by === 'human') this.#take(step, `added an action: ${step.label}`);
    else { step.redo(); this.#refresh(); }
    return entry;
  }

  removeAction(id: number): void {
    const entry = this.#actions.find((a) => a.id === id);
    if (!entry) return;
    const label = describeTimedAction(entry);
    this.#take({
      label: `remove ${label}`,
      redo: () => { this.#actions = this.#actions.filter((a) => a !== entry); },
      undo: () => { this.#actions = [...this.#actions, entry].sort((a, b) => a.atUs - b.atUs); },
    }, `removed the action ${label}`);
  }

  // --- What the human does -----------------------------------------------------

  /** A change made directly. Later changes to the same motion replace the earlier values. */
  change(patch: Patch): void {
    const active = this.#items.filter((i): i is Change => i.type === 'change' && (i.status === 'accepted' || i.status === 'pending'));
    const latest = active.findLastIndex((c) => c.by === 'human' && c.patch.selector === patch.selector && c.patch.name === patch.name);
    // Later changes win, so an earlier entry can only be updated while no agent's change comes after it.
    const same = active.slice(latest + 1).some((c) => c.by === 'ai') ? undefined : active[latest];
    if (same) {
      const before = same.patch;
      const after = { ...before, ...patch };
      this.#take({ label: describePatch(patch), redo: () => { same.patch = after; }, undo: () => { same.patch = before; } }, `changed ${describePatch(patch)} (#${same.id}, not in the source yet)`, same);
      return;
    }
    const item: Change = { ...this.#entry('human'), type: 'change', patch, status: 'accepted', effect: [] };
    this.#take({ label: describePatch(patch), ...this.#adding(item) }, `changed ${describePatch(patch)} (#${item.id}, not in the source yet)`, item);
  }

  /** Asks for something only a source edit can do. Asking again for the same motion replaces the request. */
  wish({ selector, atUs, text, ...wish }: { selector: string; atUs: number; text: string } & NonNullable<Note['wish']>): void {
    const same = this.#items.find((i): i is Note => i.type === 'note' && !i.done && !!i.wish && i.selector === selector && i.wish.props === wish.props);
    if (same) {
      const before = { text: same.text, wish: same.wish, atUs: same.atUs };
      const after = { text, wish, atUs };
      this.#take({ label: text, redo: () => { Object.assign(same, after); }, undo: () => { Object.assign(same, before); } }, describeItem({ ...same, ...after }), same);
      return;
    }
    const item: Note = { ...this.#entry('human'), type: 'note', text, selector, atUs, done: false, wish };
    this.#take({ label: text, ...this.#adding(item) }, `${describeItem(item)}. A script runs this motion, so it needs an edit in the source`, item);
  }

  decide(id: number, accept: boolean, reason?: string): void {
    const change = this.#items.find((i) => i.id === id);
    if (change?.type !== 'change' || change.status !== 'pending') throw new Error('That change is no longer waiting');
    this.#take({
      label: `${accept ? 'accept' : 'reject'} #${id}`,
      redo: () => { change.status = accept ? 'accepted' : 'rejected'; change.reason = reason; },
      undo: () => { change.status = 'pending'; change.reason = undefined; },
    }, `${accept ? 'accepted' : 'rejected'} #${id}, ${describePatch(change.patch)}${reason ? `: ${reason}` : ''}`, change);
  }

  /** Takes back one of the human's own entries, or drops an accepted change. */
  remove(id: number): void {
    const item = this.#items.find((i) => i.id === id);
    if (!item || (item.type !== 'change' && item.by !== 'human')) return;
    const index = this.#items.indexOf(item);
    this.#take({
      label: `remove #${id}`,
      redo: () => { this.#items = this.#items.filter((i) => i !== item); },
      undo: () => { this.#items = this.#items.toSpliced(index, 0, item); },
    }, `removed #${id}, ${item.type === 'change' ? describePatch(item.patch) : describeItem(item)}`);
  }

  answer(id: number, text: string): void {
    const question = this.#items.find((i) => i.id === id);
    if (question?.type !== 'question') throw new Error('That question is gone');
    question.answer = text;
    this.#tell(`The human answered #${id} "${question.text}": ${text}`, question);
    this.#changed();
  }

  carryOn(): void {
    this.#tell('The human says: carry on');
    this.#changed();
  }

  undo(): void {
    const step = this.#done.pop();
    if (!step) return;
    step.undo();
    this.#undone.push(step);
    this.#tell(`The human undid: ${step.label}`);
    this.#refresh();
  }

  redo(): void {
    const step = this.#undone.pop();
    if (!step) return;
    step.redo();
    this.#done.push(step);
    this.#tell(`The human redid: ${step.label}`);
    this.#refresh();
  }

  /** An image of one exact moment, or null when a newer request has taken over. */
  async still(atUs: number, view: 'current' | 'proposed', scale: number): Promise<Buffer | null> {
    const ticket = ++this.#stillTicket;
    return this.#turn(async (work) => {
      if (ticket !== this.#stillTicket) return null;
      await work.configure(this.#scene({ pending: view === 'proposed' }));
      await work.seek(atUs);
      return work.screenshot(undefined, scale);
    });
  }

  /** Exact images of several moments, for a closer look than the film gives. */
  async stills(timesUs: number[], view: 'current' | 'proposed', scale: number): Promise<Buffer[]> {
    return this.#turn(async (work) => {
      await work.configure(this.#scene({ pending: view === 'proposed' }));
      const images: Buffer[] = [];
      for (const us of timesUs) {
        await work.seek(us);
        images.push(await work.screenshot(undefined, scale));
      }
      return images;
    });
  }

  async pick(x: number, y: number, atUs: number, view: 'current' | 'proposed'): Promise<Picked | null> {
    return this.#turn(async (work) => {
      await work.configure(this.#scene({ pending: view === 'proposed' }));
      await work.seek(atUs);
      return work.pick(x, y);
    });
  }

  // --- What both can do ----------------------------------------------------------

  note(by: Who, { text, atUs, selector, replyTo }: Pin & { text: string; replyTo?: number }): Note {
    if (replyTo !== undefined && !this.#items.some((i) => i.id === replyTo)) throw new Error(`There is no #${replyTo}`);
    const item: Note = { ...this.#entry(by), type: 'note', text, done: false, ...(atUs !== undefined && { atUs }), ...(selector && { selector }), ...(replyTo !== undefined && { replyTo }) };
    this.#items.push(item);
    if (by === 'human') this.#tell(`The human wrote #${item.id}${describePin(item)}${replyTo ? `, replying to #${replyTo}` : ''}: ${text}`, item);
    this.#changed();
    return item;
  }

  setDone(by: Who, id: number, done: boolean): void {
    const note = this.#items.find((i) => i.id === id);
    if (note?.type !== 'note') throw new Error(`#${id} is not a note`);
    note.done = done;
    if (by === 'human') this.#tell(`The human marked #${id} as ${done ? 'done' : 'not done'}`);
    this.#changed();
  }

  // --- What agents do --------------------------------------------------------------

  join(name: string): Agent {
    // News nobody has heard yet goes to whoever arrives first.
    const agent = new Agent(++this.#agentCount, name, this.#heard);
    this.#agents.push(agent);
    this.#changed();
    return agent;
  }

  leave(agent: Agent): void {
    this.#agents = this.#agents.filter((a) => a !== agent);
    this.#changed();
  }

  /** Shows what an agent is doing while it does it, and for a moment after. */
  async watchAgent<T>(agent: Agent, doing: string, looking: Looking | null, work: () => Promise<T>): Promise<T> {
    agent.doing = doing;
    agent.looking = looking;
    this.#changed();
    try {
      return await work();
    } finally {
      if (agent.doing === doing) agent.doing = null;
      setTimeout(() => { if (agent.looking === looking) { agent.looking = null; this.#changed(); } }, 4000).unref();
      this.#changed();
    }
  }

  /** What has happened since this agent last heard. Peeking does not count as hearing. */
  news(agent: Agent, { peek = false } = {}): string[] {
    const fresh = this.#news.filter((n) => n.seq > agent.cursor);
    if (peek || !fresh.length) return fresh.map((n) => n.text);
    agent.cursor = fresh.at(-1)!.seq;
    this.#heard = Math.max(this.#heard, agent.cursor);
    const told = new Set(fresh.map((n) => n.item));
    for (const item of this.#items) if (told.has(item.id)) item.seen = true;
    this.#changed();
    return fresh.map((n) => n.text);
  }

  /** Resolves when there is news, or when the time is up. */
  async wait(agent: Agent, ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted || (this.#news.at(-1)?.seq ?? 0) > agent.cursor) return;
    agent.waiting = true;
    this.#changed();
    this.emit('notify', { title: `${agent.name} is waiting for you`, body: 'Reply, decide on a change, or let it carry on.' });
    await new Promise<void>((resolve) => {
      const finish = () => { clearTimeout(timer); this.#waiters.delete(wake); signal?.removeEventListener('abort', finish); resolve(); };
      // People often do two things in a row, such as rejecting a change and saying why.
      const wake = () => { clearTimeout(timer); timer = setTimeout(finish, 700); };
      let timer = setTimeout(finish, ms);
      this.#waiters.add(wake);
      signal?.addEventListener('abort', finish);
    });
    agent.waiting = false;
    this.#changed();
  }

  ask(agent: Agent, text: string, options: string[]): Question {
    const item: Question = { ...this.#entry('ai'), type: 'question', text, options };
    this.#items.push(item);
    this.emit('notify', { title: `${agent.name} asks`, body: text });
    this.#changed();
    return item;
  }

  async describe(fromUs: number, toUs: number): Promise<Timeline> {
    const scene = this.#scene();
    if (!this.shared) this.#range = { fromUs, toUs }; // nobody else is viewing, so the agent sets the range
    return this.#turn(async (work) => {
      await work.configure(scene);
      const timeline = await work.record(fromUs, toUs);
      return fromUs === this.#range.fromUs && toUs === this.#range.toUs ? this.#remember(scene, timeline) : timeline;
    });
  }

  async sheet(timesUs: number[] | null, fromUs: number, toUs: number, options: SheetOptions): Promise<{ timesUs: number[]; image: Buffer }> {
    return this.#turn(async (work) => {
      await work.configure(this.#scene());
      const times = timesUs ?? keyTimes(await work.record(fromUs, toUs));
      return { timesUs: times, image: await contactSheet(work, times, options) };
    });
  }

  async inspect(selector: string, atUs: number): Promise<Inspection[]> {
    return this.#turn(async (work) => {
      await work.configure(this.#scene());
      await work.seek(atUs);
      return work.inspect(selector);
    });
  }

  /** Tries a patch and keeps it if it does something. Returns null when it matched nothing. */
  async propose(agent: Agent, patch: Patch, { why, replaces, untilUs }: { why?: string; replaces?: number; untilUs?: number } = {}): Promise<Change | null> {
    if (!patch.selector && !patch.css) throw new Error('A patch needs a selector or css');
    const old = replaces === undefined ? undefined : this.#items.find((i): i is Change => i.id === replaces && i.type === 'change' && i.by === 'ai' && (i.status === 'pending' || (!this.shared && i.status === 'accepted')));
    if (replaces !== undefined && !old) throw new Error(`#${replaces} is not a change of yours that is still open`);
    const base = this.#scene({ without: old ? [old] : [] });
    const { fromUs } = this.#range;
    const toUs = Math.max(this.#range.toUs, untilUs ?? 0);
    const outcome = await this.#turn(async (work) => {
      let before = this.#timelineOf(base);
      if (!before || before.toUs < toUs) {
        await work.configure(base);
        before = await work.record(fromUs, toUs);
      }
      const scene = { ...base, patches: [...base.patches, patch] };
      try {
        await work.configure(scene);
        const after = await work.record(fromUs, toUs, { detail: this.shared });
        const report = (await work.patchReport()).at(-1)!;
        if (report.error) throw new Error(`That patch is not valid: ${report.error}`);
        if (patch.selector && !report.hits) { await work.configure(this.#scene()); return null; }
        if (toUs === this.#range.toUs) this.#remember(scene, after);
        return { effect: diffTimelines(before, after) };
      } catch (error) {
        await work.configure(this.#scene()).catch(() => {});
        throw error;
      }
    });
    if (!outcome) return null;
    if (old) old.status = 'withdrawn';
    const item: Change = { ...this.#entry('ai'), type: 'change', patch, status: this.shared ? 'pending' : 'accepted', effect: outcome.effect, ...(why && { why }) };
    this.#items.push(item);
    if (this.shared) this.emit('notify', { title: `${agent.name} proposes a change`, body: why ?? describePatch(patch) });
    this.#refresh();
    return item;
  }

  /** Takes back an agent's open proposals; alone, removes every patch. */
  withdraw(): number {
    const open = this.#items.filter((i): i is Change => i.type === 'change' && (this.shared ? i.by === 'ai' && i.status === 'pending' : i.status === 'accepted'));
    for (const change of open) change.status = 'withdrawn';
    this.#refresh();
    return open.length;
  }

  /** Adds to the feed what an agent did or what happened to the page. */
  #log(by: Activity['by'], text: string, { details, image }: { details?: string[]; image?: Buffer } = {}): void {
    if (!this.shared) return;
    const item: Activity = { id: this.#nextId++, at: Date.now(), by, type: 'activity', text, ...(details?.length && { details }), ...(image && { sheet: true }) };
    if (image) {
      this.sheets.set(item.id, image);
      for (const id of [...this.sheets.keys()].slice(0, -KEEP_SHEETS)) this.sheets.delete(id);
    }
    this.#items.push(item);
    const activity = this.#items.filter((i) => i.type === 'activity');
    const extra = new Set(activity.slice(0, -KEEP_ACTIVITY));
    if (extra.size) this.#items = this.#items.filter((i) => !extra.has(i as Activity));
    this.#changed();
  }

  logAgent(text: string, image?: Buffer): void {
    this.#log('ai', text, { image });
  }

  /** Where things stand, as an agent reads it. */
  report(): string {
    const page = this.#page;
    if (!page) return 'No page is open';
    const range = this.#range;
    const items = this.#items;
    const lines = [`${page.url}  ${page.width}x${page.height}, ${page.fps} fps`];
    if (this.#error) lines.push(`PROBLEM: ${this.#error}`);
    if (this.shared) {
      lines.push(`The human is viewing ${formatMs(range.fromUs)} to ${formatMs(range.toUs)}, stopped at ${formatMs(this.focus.atUs)}${this.focus.selector ? ` with ${this.focus.selector} selected` : ''}`);
    }
    const section = (title: string, entries: string[]) => { if (entries.length) lines.push('', title, ...entries.map((e) => `  ${e}`)); };
    section('ACTIONS', this.#actions.map(describeTimedAction));
    const changes = items.filter((i): i is Change => i.type === 'change');
    section('ACCEPTED, NOT IN THE SOURCE YET', changes.filter((c) => c.status === 'accepted').map(describeItem));
    section('WAITING FOR THE HUMAN', [...changes.filter((c) => c.status === 'pending'), ...items.filter((i) => i.type === 'question' && i.answer === undefined)].map(describeItem));
    section('REJECTED', changes.filter((c) => c.status === 'rejected').slice(-5).map(describeItem));
    section('OPEN NOTES', items.filter((i) => i.type === 'note' && !i.done).map(describeItem));
    return lines.join('\n');
  }

  /** Numbers of the proposals still waiting for a decision. */
  get pending(): number[] {
    return this.#items.filter((i) => i.type === 'change' && i.status === 'pending').map((i) => i.id);
  }

  get range() { return this.#range; }

  // --- Inside ------------------------------------------------------------------------

  #entry(by: Who) { return { id: this.#nextId++, by, at: Date.now() }; }

  #adding(item: Item) {
    return { redo: () => { this.#items = [...this.#items, item]; }, undo: () => { this.#items = this.#items.filter((i) => i !== item); } };
  }

  /** Does something the human can undo, and lets agents know. */
  #take(step: Step, news: string, item?: Item): void {
    step.redo();
    this.#done.push(step);
    this.#undone = [];
    if (item) item.seen = false;
    this.#tell(news.startsWith('#') ? `The human asks: ${news}` : `The human ${news}`, item);
    this.#refresh();
  }

  #tell(text: string, item?: Item): void {
    if (!this.shared) return;
    // Only the latest word on something nobody has heard about yet matters.
    if (item && !item.seen) this.#news = this.#news.filter((n) => n.item !== item.id || n.seq <= this.#heard);
    this.#news.push({ seq: ++this.#seq, text, ...(item && { item: item.id }) });
    this.#news = this.#news.slice(-200);
    for (const wake of this.#waiters) wake();
  }

  #scene({ pending = true, without = [] }: { pending?: boolean; without?: Change[] } = {}): Scene {
    const active = this.#items.filter((i): i is Change => i.type === 'change' && !without.includes(i) && (i.status === 'accepted' || (pending && i.status === 'pending')));
    return { patches: active.map((c) => c.patch), actions: this.#actions.map(({ atUs, action }) => ({ atUs, action })) };
  }

  #shot(scene: Scene): Shot {
    return makeShot({ page: this.#page!, version: this.#version, scene, ...this.#range });
  }

  #timelineOf(scene: Scene): Timeline | null {
    if (!this.#page) return null;
    const { key } = this.#shot(scene);
    return this.#known.get(key) ?? this.studio?.takes.get(key)?.timeline ?? null;
  }

  #remember(scene: Scene, timeline: Timeline): Timeline {
    this.#known.set(this.#shot(scene).key, timeline);
    for (const key of [...this.#known.keys()].slice(0, -12)) this.#known.delete(key);
    return timeline;
  }

  /** Films whatever the window should now be able to show. */
  #refresh(): void {
    if (this.#page && this.studio) {
      const current = this.#shot(this.#scene({ pending: false }));
      const proposed = this.pending.length ? this.#shot(this.#scene()) : null;
      let { current: old, previous } = this.#shots;
      if (old && old.key !== current.key && this.studio.takes.get(old.key)?.done) previous = old;
      if (previous?.key === current.key || (previous && (previous.fromUs !== current.fromUs || previous.toUs !== current.toUs))) previous = null;
      if (old?.key !== current.key) this.#error = null;
      this.#shots = { current, proposed, previous };
      const shots = [current, proposed, previous].filter((s) => s !== null);
      for (const shot of shots) {
        const known = this.#known.get(shot.key);
        if (known?.boxes) this.studio.offer(shot, known); // the window needs the detail, which agents do without
      }
      this.studio.want(shots);
    }
    this.#changed();
  }

  /** The page that was just opened can tell its motion while the studio is still opening its own. */
  #preview(): void {
    const shot = this.#shots.current;
    if (!shot || !this.studio || this.studio.takes.get(shot.key)?.timeline) return;
    this.studio.expect(shot, this.#turn(async (work) => {
      if (this.#shots.current?.key !== shot.key) throw new Error('Something else is wanted by now');
      await work.configure(shot.scene);
      return work.record(shot.fromUs, shot.toUs, { detail: true });
    }));
  }

  #changed(): void {
    if (this.#store && this.#page) {
      clearTimeout(this.#saveTimer);
      this.#saveTimer = setTimeout(() => this.#save(), 400);
    }
    if (this.#announced) return;
    this.#announced = true;
    queueMicrotask(() => { this.#announced = false; this.emit('state'); });
  }

  #save(): void {
    clearTimeout(this.#saveTimer);
    if (!this.#store || !this.#page || this.#closed) return;
    this.#store.save({ version: 1, page: this.#page, range: this.#range, nextId: this.#nextId, actions: this.#actions, items: this.#items.filter((i) => i.type !== 'activity') });
  }

  async #launch(): Promise<Browser> {
    this.#browser ??= launchBrowser((fraction) => {
      this.#busy = `Downloading Chrome for the first time, ${Math.round(fraction * 100)}%`;
      this.#changed();
    });
    try {
      const browser = await this.#browser;
      if (browser.connected) return browser;
    } catch (error) {
      this.#browser = undefined;
      throw error;
    }
    this.#browser = undefined; // it crashed or was closed, so start another
    return this.#launch();
  }

  #enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(job);
    this.#queue = result.catch(() => {});
    return result;
  }

  #turn<T>(job: (work: BrowserCapture) => Promise<T>): Promise<T> {
    return this.#enqueue(async () => {
      if (!this.#page) throw new Error('Open a page first');
      if (!this.#work?.browser.connected) this.#work = await BrowserCapture.open(this.#page.url, this.#page, await this.#launch());
      try {
        return await job(this.#work);
      } catch (error) {
        if (/(target|session|connection) closed|detached/i.test(message(error))) {
          await this.#work.close();
          this.#work = undefined; // the page crashed; the next job gets a new one
        }
        throw error;
      }
    });
  }

  /** Reloads when a local file the page uses is saved. */
  #watch(files: Set<string>): void {
    if (!this.shared || this.#closed) return;
    const stamp = (file: string) => { try { const s = statSync(file); return `${s.mtimeMs}:${s.size}`; } catch { return ''; } };
    for (const w of this.#watchers.splice(0)) w.close();
    this.#watched = new Map([...files].map((file) => [file, stamp(file)]));
    for (const dir of new Set([...files].map(dirname))) {
      const names = new Set([...files].filter((f) => dirname(f) === dir).map((f) => basename(f)));
      const watcher = watch(dir, (_, name) => {
        if (name && !names.has(name)) return;
        clearTimeout(this.#reloadTimer);
        this.#reloadTimer = setTimeout(() => {
          const changed = [...this.#watched].some(([file, old]) => { const now = stamp(file); return now && now !== old; });
          if (changed && !this.#closed) this.reload('page').catch(() => {}); // the error is shown in the window
        }, 150);
      });
      watcher.on('error', () => watcher.close());
      this.#watchers.push(watcher);
    }
  }

  async close(): Promise<void> {
    this.#save();
    this.#closed = true;
    clearTimeout(this.#reloadTimer);
    for (const w of this.#watchers) w.close();
    for (const wake of this.#waiters) wake();
    await this.studio?.close();
    await this.#queue;
    await (await this.#browser?.catch(() => undefined))?.close().catch(() => {});
  }
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
