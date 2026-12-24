import { EventEmitter } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, readFileSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import { basename, join } from 'node:path';
import { brokenBy, strayBy } from './check-value.ts';
import { applyEdits, EditError, someOf } from './edit.ts';
import { isTrack, walk, type Film } from './format.ts';
import { applyChanges, describe, differences, equal, reversed, type Change } from './history.ts';
import { FILE, loadFilm, OWN, readFilm, saveFilm } from './project.ts';
import { settled } from './tracks.ts';

/** A file of the film, or a part of it, in its own milliseconds. */
export interface Part { id: string; from?: number; to?: number; /** The moment that is seen. */ T?: number }
/** What a remark is about: a moment or a stretch of time, layers, files, a place in the picture. Film pixels from the centre. */
export interface About { T?: number; until?: number; layers?: string[]; files?: Part[]; /** x, y, width, height */ region?: [number, number, number, number]; /** A line someone drew, as an SVG path. */ path?: string }
interface Base { id: number; time: number; who: string; agent: boolean }
/** One change to the film that can be taken back by itself. */
export interface Step extends Base { kind: 'step'; what: string; lines: string[]; layers: string[]; changes: Change[]; undone?: boolean }
export interface Say extends Base {
  kind: 'say'; text: string; about?: About;
  /** Something the person wants done, who took it on, and the steps that did it. */
  task?: 'open' | 'doing' | 'done'; taken?: string; steps?: number[];
  /** The remark this one answers. */
  to?: number;
}
export interface Ask extends Base { kind: 'ask'; text: string; options: string[]; answer?: string }
/** Something an agent looked at. The picture is kept only while the film is open. */
export interface Look extends Base { kind: 'look'; text: string; picture?: string }
export interface Made extends Base { kind: 'file'; text: string; file: string }
/** The film as it was, under a name. */
export interface Point extends Base { kind: 'point'; name: string }
export type Entry = Step | Say | Ask | Look | Made | Point;

export interface Looking { from: number; to: number; layers?: string[] }
/** Where the person is: their moment, what they have selected, and which files they look through or have picked. */
export interface Focus { T: number; layers: string[]; files?: Part[] }

export class Guest {
  readonly id: number;
  readonly name: string;
  doing: string | null = null;
  looking: Looking | null = null;
  waiting = false;
  /** The news it has been told. */
  heard: number;
  constructor(id: number, name: string, heard: number) { this.id = id; this.name = name; this.heard = heard; }
}

export interface FilmEvent { changes: Change[]; revision: number; by: Guest | null; who: string; touched: string[]; step: number }
interface Events { film: [FilmEvent]; entry: [Entry]; guests: []; news: []; notice: [string] }
export interface EditOptions { /** One line that says what the step does. */ what?: string; /** The request of the person this is part of. */ task?: number; /** Steps with the same key in quick succession count as one. */ key?: string; dry?: boolean }
export interface Edited { step: Step | null; notes: string[]; touched: string[]; film: Film; lines: string[] }

const MERGE_MS = 1500;
const EVERYONE_ELSE = { person: 'The person', file: 'Someone who edited film.json' };

/** interview, from 2 s to 5.5 s of it. */
export function partInWords({ id, from, to }: Part): string {
  const s = (T: number) => `${Number((T / 1000).toFixed(3))} s`;
  if (from === undefined && to === undefined) return id;
  return `${id}, ${from === undefined ? `up to ${s(to!)} of it` : to === undefined ? `from ${s(from)} of it on` : `from ${s(from)} to ${s(to)} of it`}`;
}

/** One open film with everyone who works on it: what they change, say and look at. */
export class Desk extends EventEmitter<Events> {
  readonly folder: string;
  film: Film;
  revision = 0;
  log: Entry[] = [];
  readonly guests: Guest[] = [];
  focus: Focus = { T: 0, layers: [] };
  /** What went wrong when the film was opened. */
  trouble: string | null = null;
  #nextId = 1;
  #nextGuest = 1;
  /** Steps taken back, latest last, with who did that. */
  #undone: Array<{ id: number; by: Guest | null }> = [];
  #open: { key: string; by: Guest | null; id: number; before: Film; until: number } | null = null;
  #news: Array<{ seq: number; text: string; by: Guest | null; id: number; kind: Entry['kind'] | 'undo' | 'notice'; to?: Guest }> = [];
  #seq = 0;
  /** What at least one agent has been told, so that nothing the person says gets lost. */
  #told = 0;
  #unsaved = new Set<Entry>();
  #filmUnsaved = false;
  #written = '';
  #timer: NodeJS.Timeout | undefined;
  #watcher: FSWatcher | undefined;

  private constructor(folder: string, film: Film) {
    super();
    this.setMaxListeners(200);
    this.folder = folder;
    this.film = film;
    mkdirSync(join(folder, OWN), { recursive: true });
  }

  static open(folder: string): Desk {
    const { film, faults, kept } = loadFilm(folder);
    const desk = new Desk(folder, film);
    if (faults.length) desk.trouble = `${faults.length > 1 ? `${faults.length} things` : 'One thing'} in this film could not be used and ${faults.length > 1 ? 'are' : 'is'} left out: ${someOf(faults.map((f) => f.where))}. ${faults[0]!.why}. The film as it was is kept in ${kept}`;
    desk.#written = readFileSync(join(folder, FILE), 'utf8');
    desk.#remember();
    desk.#watch();
    return desk;
  }

  static create(folder: string, film: Film): Desk {
    if (existsSync(join(folder, FILE))) throw new EditError(`There is already a film in ${folder}`);
    saveFilm(folder, film);
    return Desk.open(folder);
  }

  get #logFile() { return join(this.folder, OWN, 'log.jsonl'); }

  /** Reads what happened before. A later line about the same entry replaces an earlier one. */
  #remember() {
    if (!existsSync(this.#logFile)) return;
    const entries = new Map<number, Entry>();
    for (const line of readFileSync(this.#logFile, 'utf8').split('\n')) {
      if (!line) continue;
      try { const entry = JSON.parse(line) as Entry; entries.set(entry.id, entry); } catch { /* cut off by a crash */ }
    }
    this.log = [...entries.values()].sort((a, b) => a.id - b.id);
    this.#nextId = (this.log.at(-1)?.id ?? 0) + 1;
  }

  /** The file may be edited by hand or by another program while the film is open. */
  #watch() {
    let timer: NodeJS.Timeout | undefined;
    const look = () => {
      let text: string;
      try { text = readFileSync(join(this.folder, FILE), 'utf8'); } catch { return; } // being replaced
      if (text === this.#written) return;
      this.#written = text;
      try {
        const film = readFilm(JSON.parse(text));
        const changes = differences(this.film, film);
        if (changes.length) this.#commit(null, 'Changed in film.json', changes, [], EVERYONE_ELSE.file);
      } catch (error) { this.emit('notice', `film.json was changed elsewhere, but cannot be used: ${(error as Error).message}`); }
    };
    try { this.#watcher = watch(this.folder, (_, file) => { if (file === FILE) { clearTimeout(timer); timer = setTimeout(look, 150); } }); this.#watcher.unref(); } catch { /* some network folders cannot be watched */ }
  }

  // Changing the film

  edit(by: Guest | null, edits: unknown, { what, key, dry, task }: EditOptions = {}): Edited {
    if (task !== undefined) this.#task(task);
    const outcome = applyEdits(this.film, edits);
    const changes = differences(this.film, outcome.film);
    this.#allowed(by, changes);
    const lines = describe(changes);
    if (dry || !changes.length) return { step: null, notes: outcome.notes, touched: outcome.touched, film: outcome.film, lines };
    const open = this.#open;
    if (key && open?.key === key && open.by === by && Date.now() < open.until && this.log.findLast((e) => e.kind === 'step')?.id === open.id) {
      // A dragged slider is one step, however often it reports.
      const step = this.log.find((e) => e.id === open.id) as Step;
      const whole = differences(open.before, outcome.film);
      Object.assign(step, { changes: whole, lines: describe(whole), what: what ?? step.what, time: Date.now() });
      open.until = Date.now() + MERGE_MS;
      this.#show(outcome.film, changes, by, step.who, outcome.touched, step.id);
      this.#keep(step);
      const news = this.#news.findLast((n) => n.id === step.id);
      if (news) news.text = this.#stepNews(step);
      return { step, notes: outcome.notes, touched: outcome.touched, film: this.film, lines };
    }
    const before = this.film;
    const step = this.#commit(by, what ?? title(lines), changes, outcome.touched, undefined, outcome.film);
    this.#open = key ? { key, by, id: step.id, before, until: Date.now() + MERGE_MS } : null;
    if (task !== undefined && by) this.take(by, task, step.id);
    return { step, notes: outcome.notes, touched: outcome.touched, film: this.film, lines };
  }

  /** Makes a change that did not come from the edit language, such as a file that was added. */
  change(by: Guest | null, what: string, film: Film, touched: string[] = []): Step | null {
    const changes = differences(this.film, film);
    this.#allowed(by, changes);
    return changes.length ? this.#commit(by, what, changes, touched, undefined, film) : null;
  }

  #commit(by: Guest | null, what: string, changes: Change[], touched: string[], who = by?.name ?? 'You', film = applyChanges(this.film, changes).film): Step {
    this.#open = null;
    this.#undone = this.#undone.filter((u) => u.by !== by);
    const step: Step = { ...this.#entry(by, who), kind: 'step', what, lines: describe(changes), layers: touched, changes };
    this.#show(film, changes, by, who, touched, step.id);
    this.#add(step, this.#stepNews(step), by);
    return step;
  }

  #show(film: Film, changes: Change[], by: Guest | null, who: string, touched: string[], step: number) {
    this.film = film;
    this.revision++;
    this.#filmUnsaved = true;
    this.#saveSoon();
    this.emit('film', { changes, revision: this.revision, by, who, touched, step });
  }

  /** Agents leave alone what is locked, and what the brand has fixed. Nobody cuts on a locked track, not even the person, who can unlock it. */
  #allowed(by: Guest | null, changes: Change[]) {
    const { film } = this;
    if (!by && changes.some((c) => c.kind === 'film' && c.name === 'fps')) return; // clips stay on whole frames, wherever they are
    const fixed = new Set(by ? film.brand?.locked ?? [] : []);
    /** What is locked, and the layer whose lock it is. */
    const locked = new Map<string, string>();
    for (const { layer, parent } of walk(film.layers)) {
      const up = parent ? locked.get(parent.id) : undefined;
      if (up !== undefined) locked.set(layer.id, up); else if (fixed.has(layer.id) || (layer.locked && (by || isTrack(layer)))) locked.set(layer.id, layer.id);
    }
    const no = (what: string): never => { throw new EditError(by ? `${what} is locked, and only the person can unlock it. Ask them if it has to change. Nothing was changed` : `The track ${locked.get(what)} is locked. Unlock it to change what is on it`); };
    for (const c of changes) {
      if (c.kind === 'film') {
        if (fixed.has(c.name) || (fixed.has('size') && ['width', 'height'].includes(c.name))) no(`The film’s ${c.name}`);
        const lockList = (brand: unknown) => JSON.stringify((brand as { locked?: string[] } | undefined)?.locked ?? []);
        if (by && c.name === 'brand' && lockList(c.from) !== lockList(c.to)) throw new EditError('Only the person decides what the brand locks. Nothing was changed');
      } else if (c.kind === 'set') {
        if (by && c.name === 'locked' && !locked.has(c.id)) throw new EditError('Only the person can lock and unlock layers. Nothing was changed');
        // The track itself can be muted, named and unlocked by the person.
        if (locked.has(c.id) && (by || locked.get(c.id) !== c.id)) no(c.id);
        if (fixed.has(`${c.id}.${c.name}`)) no(`${c.id}.${c.name}`);
      } else if (c.kind === 'remove') { if (locked.has(c.id)) no(c.id); } else if (c.parent && locked.has(c.parent)) no(c.parent);
    }
  }

  // Taking steps back

  /** Takes back a step. Without a number: the latest one, of anyone for the person, of its own for an agent. */
  undo(by: Guest | null, id?: number): { step: Step; clashes: string[] } {
    const mine = (step: Step) => !by || step.who === by.name;
    const step = id === undefined ? this.log.findLast((e): e is Step => e.kind === 'step' && !e.undone && mine(e)) : this.#step(id);
    if (!step) throw new EditError(by ? 'You have no step left to take back' : 'There is nothing to undo');
    if (!mine(step)) throw new EditError(`Step ${step.id} is by ${step.agent ? step.who : 'the person'}. Take back only your own steps, or change the film with a new one`);
    if (step.undone) throw new EditError(`Step ${step.id} has been taken back already`);
    return this.#turn(by, step, true);
  }

  redo(by: Guest | null, id?: number): { step: Step; clashes: string[] } {
    const step = id === undefined ? this.#undone.findLast((u) => u.by === by)?.id : id;
    if (step === undefined) throw new EditError('There is nothing to do again');
    const found = this.#step(step);
    if (!found.undone) throw new EditError(`Step ${step} has not been taken back`);
    return this.#turn(by, found, false);
  }

  #turn(by: Guest | null, step: Step, undone: boolean): { step: Step; clashes: string[] } {
    const wanted = undone ? reversed(step.changes) : step.changes;
    // An agent never throws away a layer that someone has worked on since. The person may, and can undo it.
    if (by) for (const { layer } of walk(this.film.layers)) {
      const gone = wanted.find((c) => c.kind === 'remove' && c.id === layer.id) as (Change & { kind: 'remove' }) | undefined;
      if (gone && !equal({ ...layer, layers: undefined }, { ...gone.layer, layers: undefined })) throw new EditError(`${layer.id} has been changed since step ${step.id}, so the step stays. If the layer has to go, remove it with an edit`);
    }
    const { film: turned, clashes } = applyChanges(this.film, wanted);
    const { film, faults } = settled(turned, this.film);
    if (faults.length) throw new EditError(`Step ${step.id} cannot be ${undone ? 'taken back' : 'done again'} by itself, as the clips have been changed since: ${faults[0]!.why.split(', and a track')[0]}`);
    const changes = differences(this.film, film);
    if (by) this.#allowed(by, changes);
    if (!changes.length && clashes.length) throw new EditError(`Step ${step.id} cannot be ${undone ? 'taken back' : 'done again'}: ${clashes.join(', ')} changed since`);
    const broken = changes.some((c) => c.kind === 'film') ? brokenBy(this.film, film) : strayBy(this.film, film);
    if (broken.length) throw new EditError(`Step ${step.id} cannot be ${undone ? 'taken back' : 'done again'} by itself: ${someOf(broken.map((f) => f.where))} would be left without something ${broken.length > 1 ? 'they use' : 'it uses'}. Change that first`);
    this.#open = null;
    step.undone = undone || undefined;
    this.#undone = this.#undone.filter((u) => u.id !== step.id);
    if (undone) this.#undone.push({ id: step.id, by });
    this.#show(film, changes, by, by?.name ?? 'You', step.layers, step.id);
    this.#keep(step);
    this.#tell(`${by?.name ?? EVERYONE_ELSE.person} ${undone ? 'took back' : 'did again'} step ${step.id}${step.who === (by?.name ?? 'You') ? '' : ` by ${step.agent ? step.who : 'the person'}`}: ${step.what}`, by, step.id, 'undo');
    return { step, clashes };
  }

  #step(id: number): Step {
    const step = this.log.find((e) => e.id === id);
    if (step?.kind !== 'step') throw new EditError(`There is no step ${id}`);
    return step;
  }

  get canUndo(): Step | null { return this.log.findLast((e): e is Step => e.kind === 'step' && !e.undone) ?? null; }
  get canRedo(): Step | null { const last = this.#undone.findLast((u) => u.by === null); return last ? this.#step(last.id) : null; }

  /** The film without a step and everything after it. */
  before(id: number): Film {
    this.#step(id);
    let { film } = this;
    for (const e of this.log.filter((s): s is Step => s.kind === 'step' && s.id >= id && !s.undone).reverse()) ({ film } = applyChanges(film, reversed(e.changes)));
    return film;
  }

  /** Keeps the film as it is now under a name. */
  point(by: Guest | null, name: string): Point {
    const point: Point = { ...this.#entry(by), kind: 'point', name };
    mkdirSync(join(this.folder, OWN, 'points'), { recursive: true });
    writeFileSync(join(this.folder, OWN, 'points', `${point.id}.json`), JSON.stringify(this.film));
    this.#add(point, `${by?.name ?? EVERYONE_ELSE.person} kept this version as “${name}”`, by);
    return point;
  }
  at(point: string | number): Film {
    const found = this.log.findLast((e): e is Point => e.kind === 'point' && (e.id === point || e.name === point));
    if (!found) throw new EditError(`There is no version “${point}”. ${this.points.length ? `There are ${this.points.map((p) => p.name).join(', ')}` : 'None has been kept yet'}`);
    return readFilm(JSON.parse(readFileSync(join(this.folder, OWN, 'points', `${found.id}.json`), 'utf8')));
  }
  get points(): Point[] { return this.log.filter((e): e is Point => e.kind === 'point'); }
  restore(by: Guest | null, point: string | number): Step | null {
    const film = this.at(point);
    const name = this.points.findLast((p) => p.id === point || p.name === point)!.name;
    return this.change(by, `Back to “${name}”`, film);
  }

  // Talking

  #entry(by: Guest | null, who = by?.name ?? 'You'): Base { return { id: this.#nextId++, time: Date.now(), who, agent: by !== null }; }

  #add(entry: Entry, news: string | null, by: Guest | null) {
    this.log.push(entry);
    this.#keep(entry);
    if (news) this.#tell(news, by, entry.id, entry.kind);
  }
  #keep(entry: Entry) { this.#unsaved.add(entry); this.#saveSoon(); this.emit('entry', entry); }

  say(by: Guest | null, text: string, about?: About): Say {
    const entry: Say = { ...this.#entry(by), kind: 'say', text, ...(about && Object.keys(about).length ? { about } : {}) };
    const place = this.whereabouts(about);
    this.#add(entry, `${by?.name ?? EVERYONE_ELSE.person} wrote${place ? ` ${place}` : ''}: ${text}`, by);
    return entry;
  }

  /** Where a remark points to, in words. */
  whereabouts(about: About | undefined): string {
    if (!about) return '';
    const s = (T: number) => `${(T / 1000).toFixed(2)} s (frame ${Math.round((T * this.film.fps) / 1000)})`;
    return [
      about.layers?.length ? `about ${about.layers.join(', ')}` : '',
      about.files?.length ? `about the ${about.files.length > 1 ? 'files' : 'file'} ${about.files.map(partInWords).join(' and ')}` : '',
      about.T === undefined ? '' : about.until === undefined ? `at ${s(about.T)}` : `from ${s(about.T)} to ${s(about.until)}`,
      about.region ? `in the area ${about.region.map(Math.round).join(', ')} (x, y, width, height)` : '',
      about.path ? `along the line they drew: ${about.path}` : '',
    ].filter(Boolean).join(' ');
  }

  /** The person points at something and says what they want there. It stays open until an agent has done it. */
  request(text: string, about?: About): Say {
    const entry: Say = { ...this.#entry(null), kind: 'say', text, ...(about && Object.keys(about).length ? { about } : {}), task: 'open' };
    this.#add(entry, this.#asked(entry), null);
    return entry;
  }
  #asked(entry: Say): string { const place = this.whereabouts(entry.about); return `REQUEST ${entry.id} of the person${place ? `, ${place}` : ''}: ${entry.text}`; }
  #task(id: number): Say {
    const entry = this.log.find((e) => e.id === id);
    if (entry?.kind !== 'say' || !entry.task) throw new EditError(`There is no request ${id}.${this.requests.length ? ` Open are ${this.requests.map((r) => r.id).join(', ')}` : ' None is open'}`);
    return entry;
  }
  /** What the person still wants. */
  get requests(): Say[] { return this.log.filter((e): e is Say => e.kind === 'say' && !!e.task && e.task !== 'done'); }

  /** An agent takes on a request, or adds a step to it. */
  take(by: Guest, id: number, step?: number) {
    const entry = this.#task(id);
    if (entry.task === 'doing' && entry.taken !== by.name && this.guests.some((g) => g.name === entry.taken) && step === undefined) throw new EditError(`${entry.taken} is already doing request ${id}`);
    entry.task = 'doing';
    entry.taken = by.name;
    if (step !== undefined) entry.steps = [...(entry.steps ?? []), step];
    this.#keep(entry);
  }
  /** A request is dealt with, or, when the person is not content, open again. */
  finish(by: Guest | null, id: number, text?: string): Say | null {
    const entry = this.#task(id);
    entry.task = 'done';
    if (by) entry.taken = by.name;
    this.#keep(entry);
    if (!text) return null;
    const reply: Say = { ...this.#entry(by), kind: 'say', text, to: id };
    this.#add(reply, by ? `${by.name} finished request ${id}: ${text}` : null, by);
    if (by) this.emit('notice', `${by.name}: ${text}`);
    return reply;
  }
  reopen(id: number, text?: string) {
    const entry = this.#task(id);
    entry.task = 'open';
    this.#keep(entry);
    if (text) this.#add({ ...this.#entry(null), kind: 'say', text, to: id }, null, null);
    this.#tell(`${this.#asked(entry)}\n    The person is not content with it yet${text ? `: ${text}` : ''}`, null, id, 'say');
  }
  /** The person no longer wants it. */
  withdraw(id: number) {
    const entry = this.#task(id);
    entry.task = 'done';
    this.#keep(entry);
    this.#tell(`The person took back request ${id}`, null, id, 'notice');
  }
  /** Something only one agent has to know. */
  tell(guest: Guest, text: string) { this.#news.push({ seq: ++this.#seq, text, by: null, id: 0, kind: 'notice', to: guest }); this.emit('news'); }

  ask(by: Guest, text: string, options: string[]): Ask {
    const entry: Ask = { ...this.#entry(by), kind: 'ask', text, options };
    this.#add(entry, null, by);
    this.emit('notice', `${by.name} asks: ${text}`);
    return entry;
  }
  answer(id: number, answer: string) {
    const entry = this.log.find((e) => e.id === id);
    if (entry?.kind !== 'ask') throw new EditError('There is no such question');
    entry.answer = answer;
    this.#keep(entry);
    this.#tell(`${EVERYONE_ELSE.person} answered “${entry.text}”: ${answer}`, null, entry.id, 'ask');
  }

  looked(by: Guest, text: string, picture?: string): Look { const entry: Look = { ...this.#entry(by), kind: 'look', text, ...(picture ? { picture } : {}) }; this.#add(entry, null, by); return entry; }
  made(by: Guest | null, text: string, file: string): Made { const entry: Made = { ...this.#entry(by), kind: 'file', text, file }; this.#add(entry, `${by?.name ?? EVERYONE_ELSE.person} made ${file}`, by); return entry; }

  // Agents

  join(name: string): Guest {
    // Two agents of the same kind are told apart, because undo goes by name.
    let own = name;
    for (let n = 2; this.guests.some((g) => g.name === own); n++) own = `${name} ${n}`;
    const guest = new Guest(this.#nextGuest++, own, this.#told);
    this.guests.push(guest);
    this.emit('guests');
    return guest;
  }
  leave(guest: Guest) { const i = this.guests.indexOf(guest); if (i >= 0) { this.guests.splice(i, 1); this.emit('guests'); } }

  /** Shows what an agent is doing while it does it. */
  async during<T>(guest: Guest, doing: string, looking: Looking | null, work: () => T | Promise<T>): Promise<T> {
    guest.doing = doing;
    guest.looking = looking;
    this.emit('guests');
    try { return await work(); } finally { guest.doing = null; this.emit('guests'); }
  }

  #stepNews(step: Step): string {
    const who = step.agent || step.who !== 'You' ? step.who : EVERYONE_ELSE.person;
    return `${who}, step ${step.id}: ${step.lines.slice(0, 6).join('; ')}`;
  }
  #tell(text: string, by: Guest | null, id: number, kind: Entry['kind'] | 'undo' | 'notice') {
    this.#news.push({ seq: ++this.#seq, text, by, id, kind });
    if (this.#news.length > 400) this.#news.splice(0, 100);
    this.emit('news');
  }

  /** What others did since this agent last heard. */
  news(guest: Guest, { peek = false } = {}): string[] { return this.fresh(guest, { peek }).texts; }
  /** The same, with the requests among it. */
  fresh(guest: Guest, { peek = false } = {}): { texts: string[]; requests: Say[] } {
    const fresh = this.#news.filter((n) => n.seq > guest.heard && n.by !== guest && (!n.to || n.to === guest));
    if (!peek) { guest.heard = this.#seq; this.#told = Math.max(this.#told, this.#seq); }
    const steps = fresh.filter((n) => n.kind === 'step');
    const skip = new Set(steps.slice(0, Math.max(0, steps.length - 8)));
    const requests = fresh.filter((n) => n.kind === 'say' && n.by === null).flatMap((n) => this.log.find((e): e is Say => e.id === n.id && e.kind === 'say' && !!e.task && e.task !== 'done') ?? []);
    return { texts: [...(skip.size ? [`${skip.size} earlier steps by others; see history`] : []), ...fresh.filter((n) => !skip.has(n)).map((n) => n.text)], requests: [...new Set(requests)] };
  }

  /** Whether the person said something no agent has been told yet. */
  get unheard(): boolean { return this.#news.some((n) => n.seq > this.#told && n.by === null && (n.kind === 'say' || n.kind === 'ask')); }

  /** Waits until someone else does something, or the time is up. */
  async wait(guest: Guest, ms: number, signal?: AbortSignal): Promise<void> {
    if (this.news(guest, { peek: true }).length || ms <= 0 || signal?.aborted) return;
    guest.waiting = true;
    this.emit('guests');
    await new Promise<void>((resolve) => {
      const done = () => { clearTimeout(timer); this.off('news', check); signal?.removeEventListener('abort', done); resolve(); };
      const check = () => { if (this.news(guest, { peek: true }).length) done(); };
      const timer = setTimeout(done, ms);
      signal?.addEventListener('abort', done, { once: true });
      this.on('news', check);
    });
    guest.waiting = false;
    this.emit('guests');
  }

  // Saving

  #saveSoon() { this.#timer ??= setTimeout(() => this.flush(), 400); }
  flush() {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#filmUnsaved) {
      this.#filmUnsaved = false;
      this.#written = `${JSON.stringify(this.film, null, 1)}\n`;
      saveFilm(this.folder, this.film);
    }
    if (this.#unsaved.size) {
      const lines = [...this.#unsaved].map((entry) => JSON.stringify(entry.kind === 'look' ? { ...entry, picture: undefined } : entry));
      this.#unsaved.clear();
      appendFileSync(this.#logFile, `${lines.join('\n')}\n`);
    }
  }
  close() { this.flush(); this.#watcher?.close(); this.removeAllListeners(); }

  get name(): string { return this.film.name || basename(this.folder); }
}

/** A short name for a step nobody has named. */
function title(lines: string[]): string {
  const [first = 'Changed the film'] = lines;
  const text = first[0]!.toUpperCase() + first.slice(1);
  return `${text.length > 70 ? `${text.slice(0, 68)}…` : text}${lines.length > 1 ? ` and ${lines.length - 1} more` : ''}`;
}
