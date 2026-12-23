import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Desk, type Guest } from './desk.ts';
import { EditError } from './edit.ts';
import { exportFilm, type ExportOptions, type Report } from './export.ts';
import { newFilm, type Film } from './format.ts';
import { moments } from './outline.ts';
import { FILE, loadFilm, OWN } from './project.ts';
import { Rig } from './host/rig.ts';
import { SAMPLES } from './library/samples.ts';

/** A file being made. Making it goes on while the film changes: it shows the film as it was when it was asked for. */
export interface Job { id: number; title: string; who: string; state: 'waiting' | 'running' | 'done' | 'failed' | 'stopped'; done: number; total: number; text: string; file?: string; error?: string; report?: Report }

/** An open film with everything around it. */
export class Place extends EventEmitter<{ jobs: [] }> {
  readonly desk: Desk;
  readonly rig: Rig;
  readonly jobs: Job[] = [];
  #stops = new Map<number, AbortController>();
  #line: Promise<unknown> = Promise.resolve();
  #next = 1;
  #postered: Film | null = null;

  constructor(desk: Desk, rig: Rig) { super(); this.desk = desk; this.rig = rig; }
  get folder(): string { return this.desk.folder; }

  /** Makes a file, after those that were asked for earlier. */
  export(by: Guest | null, options: ExportOptions): { job: Job; finished: Promise<Report> } {
    const { film } = this.desk;
    const abort = new AbortController();
    const job: Job = { id: this.#next++, title: options.file ?? options.format ?? 'mp4', who: by?.name ?? 'You', state: 'waiting', done: 0, total: 1, text: 'Waiting for its turn' };
    this.jobs.push(job);
    if (this.jobs.length > 30) this.jobs.shift();
    this.#stops.set(job.id, abort);
    this.emit('jobs');
    let told = 0;
    const work = async () => {
      if (abort.signal.aborted) throw new Error('Stopped');
      job.state = 'running';
      const report = await exportFilm(this.rig, options, { film, signal: abort.signal, progress: (done, total, text) => { Object.assign(job, { done, total, text }); if (Date.now() - told > 120) { told = Date.now(); this.emit('jobs'); } } });
      Object.assign(job, { state: 'done', file: report.file, title: basename(report.file), report, done: job.total, text: '' });
      this.desk.made(by, `${report.width} by ${report.height}, ${report.seconds.toFixed(1)} s`, report.file);
      return report;
    };
    const finished = this.#line.then(work).catch((error: Error) => { Object.assign(job, { state: abort.signal.aborted ? 'stopped' : 'failed', error: error.message, text: '' }); throw error; }).finally(() => { this.#stops.delete(job.id); this.emit('jobs'); });
    this.#line = finished.catch(() => {});
    finished.catch(() => {}); // told by the job when nobody waits for it
    return { job, finished };
  }
  stop(id: number) { this.#stops.get(id)?.abort(); }
  get busy(): boolean { return this.#stops.size > 0; }

  get poster(): string { return join(this.folder, OWN, 'poster.webp'); }
  /** A small picture of the film for the start screen. */
  async drawPoster() {
    const { film } = this.desk;
    if (!film.layers.length || this.#postered === film) return;
    this.#postered = film;
    // The fullest moment is usually the one people know the film by.
    const { body } = await this.rig.shoot('image', { T: moments(film, film.length * 0.25, film.length * 0.85, 3).at(-1) ?? film.length / 2, width: 480, type: 'image/webp', quality: 0.8, samples: 1 });
    writeFileSync(this.poster, body);
  }

  async close() {
    for (const stop of this.#stops.values()) stop.abort();
    await this.#line;
    await this.drawPoster().catch(() => {}); // the start screen can do without
    this.desk.close();
    await this.rig.close();
    this.removeAllListeners();
  }
}

/** Someone who works here through tools. Each has one film at a time. */
export class Member {
  readonly name: string;
  /** Where it was started, for paths it gives. */
  readonly cwd: string;
  place: Place | null = null;
  guest: Guest | null = null;
  /** Told with its next answer, when it has no film to be told by. */
  readonly notices: string[] = [];
  constructor(name: string, cwd: string) { this.name = name; this.cwd = cwd; }
}

export interface Known { folder: string; name: string; width: number; height: number; length: number; changed: number; opened: number; poster: string | null; missing?: boolean }
export interface NewFilm { name: string; width?: number; height?: number; fps?: number; length?: number; background?: string; folder?: string }
interface Events { shown: []; films: []; members: []; notice: [text: string, folder?: string] }

/** Where Jatraa keeps what does not belong to one film. */
export function dataFolder(): string {
  if (process.env.JATRAA_DATA) return process.env.JATRAA_DATA;
  if (process.platform === 'darwin') return join(homedir(), 'Library/Application Support/Jatraa');
  if (process.platform === 'win32') return join(process.env.APPDATA ?? join(homedir(), 'AppData/Roaming'), 'Jatraa');
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'Jatraa');
}

/** Where new films go: next to the person's other videos. */
export function filmsFolder(): string {
  if (process.env.JATRAA_FILMS) return process.env.JATRAA_FILMS;
  let videos = join(homedir(), process.platform === 'darwin' ? 'Movies' : 'Videos');
  if (process.platform === 'linux') {
    try {
      const own = /^XDG_VIDEOS_DIR="(.+)"$/m.exec(readFileSync(join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'user-dirs.dirs'), 'utf8'))?.[1]?.replace('$HOME', homedir());
      if (own && isAbsolute(own)) videos = own;
    } catch { /* the usual name will do */ }
  }
  return join(videos, 'Jatraa');
}

const slug = (name: string) => name.normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'Film';

/** All open films, the one in the window, and the agents in them. */
export class Workshop extends EventEmitter<Events> {
  /** Whether a person has the window open. */
  readonly shared: boolean;
  readonly data: string;
  readonly home: string;
  readonly members: Member[] = [];
  shown: Place | null = null;
  #places = new Map<string, Promise<Place>>();
  #idle: NodeJS.Timeout;

  constructor({ shared = false, data = dataFolder(), home = filmsFolder() }: { shared?: boolean; data?: string; home?: string } = {}) {
    super();
    this.shared = shared;
    this.data = data;
    this.home = home;
    this.#idle = setInterval(() => void this.#tidy(), 60_000);
    this.#idle.unref();
  }

  // Films

  /** Opens a film, or gives the open one. */
  open(folder: string): Promise<Place> {
    const path = resolve(folder);
    let place = this.#places.get(path);
    if (!place) {
      place = (async () => { const desk = Desk.open(path); return new Place(desk, await Rig.open(desk)); })();
      this.#places.set(path, place);
      place.then(({ desk }) => { this.#remember(path); if (desk.trouble) this.emit('notice', desk.trouble); }, () => this.#places.delete(path));
    }
    return place;
  }

  async create({ name, folder, ...more }: NewFilm, cwd = this.home): Promise<Place> {
    if (!name?.trim()) throw new EditError('A film needs a name');
    const path = folder ? resolve(cwd, folder) : this.#free(name);
    const size = { width: more.width, height: more.height, fps: more.fps, length: more.length, background: more.background };
    const film = newFilm(name.trim(), Object.fromEntries(Object.entries(size).filter(([, v]) => v !== undefined)));
    mkdirSync(path, { recursive: true });
    Desk.create(path, film).close();
    return this.open(path);
  }

  /** A copy of a film that comes along, so that the original stays as it is. */
  sample(id: string): Promise<Place> {
    if (!SAMPLES.some((s) => s.id === id)) throw new EditError(`There is no sample "${id}". There are ${SAMPLES.map((s) => s.id).join(' and ')}`);
    const { film } = loadFilm(fileURLToPath(new URL(`../../samples/${id}`, import.meta.url)));
    const path = this.#free(film.name);
    mkdirSync(path, { recursive: true });
    Desk.create(path, film).close();
    return this.open(path);
  }

  /** A folder of that name that is not taken. */
  #free(name: string): string {
    let path = join(this.home, slug(name));
    for (let n = 2; existsSync(path); n++) path = join(this.home, `${slug(name)} ${n}`);
    return path;
  }

  /** A film by its folder, its file or its name. */
  find(target: string, cwd = process.cwd()): string {
    const path = resolve(cwd, basename(target) === FILE ? dirname(target) : target);
    if (existsSync(join(path, FILE))) return path;
    const own = join(this.home, target);
    if (existsSync(join(own, FILE))) return own;
    const known = this.films().filter((f) => !f.missing);
    const same = known.find((f) => f.name.toLowerCase() === target.toLowerCase());
    if (same) return same.folder;
    throw new EditError(`There is no film “${target}”.${known.length ? ` There are ${known.slice(0, 8).map((f) => `“${f.name}” in ${f.folder}`).join(', ')}` : ' None has been made yet'}`);
  }

  get #list(): string { return join(this.data, 'films.json'); }
  #recent(): Record<string, number> { try { return JSON.parse(readFileSync(this.#list, 'utf8')) as Record<string, number>; } catch { return {}; } }
  #write(recent: Record<string, number>) {
    mkdirSync(this.data, { recursive: true });
    writeFileSync(`${this.#list}.tmp`, JSON.stringify(recent, null, 1));
    renameSync(`${this.#list}.tmp`, this.#list);
    this.emit('films');
  }
  #remember(folder: string) { try { this.#write({ ...this.#recent(), [folder]: Date.now() }); } catch { /* only the list of recent films suffers */ } }
  /** Takes a film off the list. Its files stay. */
  forget(folder: string) { const { [folder]: _, ...rest } = this.#recent(); this.#write(rest); }

  /** Films that were open before or lie in the films folder, the latest first. */
  films(): Known[] {
    const recent = this.#recent();
    const folders = new Set(Object.keys(recent));
    try { for (const entry of readdirSync(this.home, { withFileTypes: true })) if (entry.isDirectory()) folders.add(join(this.home, entry.name)); } catch { /* no film has been made yet */ }
    return [...folders].flatMap((folder): Known[] => {
      const file = join(folder, FILE);
      const poster = join(folder, OWN, 'poster.webp');
      try {
        const { name, width, height, length } = JSON.parse(readFileSync(file, 'utf8')) as Film;
        return [{ folder, name, width, height, length, changed: statSync(file).mtimeMs, opened: recent[folder] ?? 0, poster: existsSync(poster) ? poster : null }];
      } catch { return recent[folder] ? [{ folder, name: basename(folder), width: 0, height: 0, length: 0, changed: 0, opened: recent[folder], poster: null, missing: true }] : []; }
    }).sort((a, b) => Math.max(b.opened, b.changed) - Math.max(a.opened, a.changed));
  }

  // The window

  /** Puts a film in the window. Agents stay where they are, and are told. */
  show(place: Place | null) {
    if (this.shown === place) return;
    // The start screen shows the film that is left as it is now.
    void this.shown?.drawPoster().then(() => this.emit('films'), () => {});
    this.shown = place;
    if (place) for (const member of this.members) if (member.place && member.place !== place) member.place.desk.tell(member.guest!, `The person now has another film open, “${place.desk.name}”. You are still in “${member.place.desk.name}”. To join them: film {"open": ${JSON.stringify(place.folder)}}`);
    this.emit('shown');
  }

  // Agents

  join(name: string, cwd = process.cwd()): Member {
    const member = new Member(name, cwd);
    this.members.push(member);
    if (this.shown) this.enter(member, this.shown);
    this.emit('members');
    return member;
  }
  enter(member: Member, place: Place) {
    if (member.place === place) return;
    if (member.place) member.place.desk.leave(member.guest!);
    member.place = place;
    member.guest = place.desk.join(member.name);
    this.emit('members');
  }
  leave(member: Member) {
    if (member.place) member.place.desk.leave(member.guest!);
    member.place = member.guest = null;
    const i = this.members.indexOf(member);
    if (i >= 0) this.members.splice(i, 1);
    this.emit('members');
  }

  /** The film an agent works on: its own, or the one the person has open. */
  placeOf(member: Member): Place {
    if (!member.place && this.shown) this.enter(member, this.shown);
    if (member.place) return member.place;
    const known = this.films().filter((f) => !f.missing).slice(0, 6);
    throw new EditError(`No film is open. Start one with film {"create": {"name": "…", "width": 1920, "height": 1080, "fps": 30, "length": 10000}}${known.length ? `, or open one with film {"open": "…"}: ${known.map((f) => `“${f.name}” in ${f.folder}`).join(', ')}` : ''}`);
  }

  /** What an agent has just made comes into the window when nothing else is there, and is offered otherwise. */
  present(member: Member, place: Place) {
    if (!this.shared || this.shown === place) return;
    if (!this.shown) this.show(place); else this.emit('notice', `${member.name} is working on “${place.desk.name}”`, place.folder);
  }

  /** Closes films nobody is using. */
  async #tidy() {
    for (const [path, opening] of this.#places) {
      const place = await opening.catch(() => null);
      if (!place || place === this.shown || place.busy || this.members.some((m) => m.place === place)) continue;
      this.#places.delete(path);
      await place.close();
      this.emit('films');
    }
  }

  async close() {
    clearInterval(this.#idle);
    for (const member of [...this.members]) this.leave(member);
    this.shown = null;
    const open = await Promise.all([...this.#places.values()].map((p) => p.catch(() => null)));
    this.#places.clear();
    await Promise.all(open.map((place) => place?.close()));
    this.removeAllListeners();
  }
}
