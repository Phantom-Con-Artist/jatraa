import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Item, SceneAction } from './feed.ts';
import type { PageSettings } from './studio.ts';

export interface Saved {
  version: 1;
  page: PageSettings;
  range: { fromUs: number; toUs: number };
  nextId: number;
  items: Item[];
  actions: SceneAction[];
}

/** Keeps each page's notes, changes and actions, so closing the app loses nothing. */
export class Store {
  #dir: string;

  constructor(dir: string) {
    this.#dir = join(dir, 'pages');
    mkdirSync(this.#dir, { recursive: true });
  }

  #file(url: string) {
    return join(this.#dir, `${createHash('sha256').update(url).digest('hex').slice(0, 24)}.json`);
  }

  #read(file: string): Saved | null {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8')) as Saved;
      return saved.version === 1 ? saved : null;
    } catch {
      return null; // missing, or damaged beyond use
    }
  }

  load(url: string): Saved | null {
    return this.#read(this.#file(url));
  }

  save(saved: Saved): void {
    const file = this.#file(saved.page.url);
    writeFileSync(`${file}.tmp`, JSON.stringify(saved));
    renameSync(`${file}.tmp`, file); // never leaves a half-written file behind
  }

  /** Pages worked on before, latest first. */
  recent(limit = 8): PageSettings[] {
    return readdirSync(this.#dir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => join(this.#dir, name))
      .map((file) => ({ file, at: statSync(file).mtimeMs }))
      .sort((a, b) => b.at - a.at)
      .slice(0, limit)
      .flatMap(({ file }) => this.#read(file)?.page ?? []);
  }
}
