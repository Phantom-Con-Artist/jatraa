import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Turns what a person types into a page address: a file path, a full address, or just a host. */
export function pageAddress(input: string): string {
  const text = input.trim();
  if (!text) throw new Error('Type an address or choose a file');
  if (/^(https?|file):\/\//i.test(text)) return new URL(text).href;
  const path = text.startsWith('~/') ? join(homedir(), text.slice(2)) : text;
  if (existsSync(path)) return pathToFileURL(resolve(path)).href;
  if (isAbsolute(path) || /^\.{0,2}\/|\.html?$/i.test(path)) throw new Error(`There is no file at ${path}`);
  const local = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|[\w-]+:\d)/i.test(text);
  if (!local && !/^[\w-]+(\.[\w-]+)+([:/?#]|$)/.test(text)) throw new Error(`"${text}" is not an address or a file`);
  return new URL(`${local ? 'http' : 'https'}://${text}`).href;
}
