import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, normalize, sep } from 'node:path';
import { attempt, readLayer, type Fault } from './check-value.ts';
import { Draft } from './draft.ts';
import { applyEdits, EditError } from './edit.ts';
import { FORMAT, newFilm, type Film, type Marker, type Media } from './format.ts';
import { settle } from './tracks.ts';

/**
 * A film is a folder: film.json, the files it uses in media/, code for web layers in code/,
 * finished files in renders/. What Jatraa keeps for itself is in .jatraa/.
 */
export const FILE = 'film.json';
export const OWN = '.jatraa';
const KINDS: Media['kind'][] = ['image', 'video', 'sound', 'font', 'lut'];

/** Whether a file named in a film stays within the film's folder. */
export const isInside = (file: string) => !isAbsolute(file) && !/^[A-Za-z]:|^[\\/]/.test(file) && !normalize(file).split(/[\\/]/).includes('..');
export const pathIn = (folder: string, file: string) => { if (!isInside(file)) throw new EditError(`"${file}" is outside the film’s folder`); return join(folder, normalize(file).split(sep).join(sep)); };

function readMedia(list: unknown): Media[] {
  if (!Array.isArray(list)) throw new EditError('media must be a list');
  return list.map((raw) => {
    const media = raw as Media;
    if (typeof media?.id !== 'string' || !media.id || typeof media.file !== 'string' || !KINDS.includes(media.kind)) throw new EditError(`Media needs an id, a file and a kind (${KINDS.join(', ')}), not ${JSON.stringify(raw)?.slice(0, 80)}`);
    if (!isInside(media.file)) throw new EditError(`Media "${media.id}" points outside the film’s folder: ${media.file}`);
    return media;
  });
}

/** Checks a film from a file, or from someone else, and writes it in the one form that everything else expects. */
export function readFilm(raw: unknown): Film {
  if (typeof raw !== 'object' || raw === null || !('jatraa' in raw)) throw new EditError('This is not a Jatraa film');
  const { jatraa, layers, media, markers, name, ...rest } = raw as Film;
  if (jatraa !== FORMAT) throw new EditError(`This film was made by ${Number(jatraa) > FORMAT ? 'a newer' : 'another'} version of Jatraa`);
  const base: Film = { ...newFilm(String(name ?? 'Untitled')), ...(media ? { media: readMedia(media) } : {}) };
  const { film } = applyEdits(base, [
    ...(Object.keys(rest).length ? [{ film: rest }] : []),
    ...((markers ?? []) as Marker[]).map(({ name: mark, ...more }) => ({ mark, ...more })),
    ...(Array.isArray(layers) && layers.length ? [{ add: layers, index: 0 }] : []), // with a place, so that tracks stay in the order they are in
    { film: {} },
  ]);
  return film;
}

/** Reads what can be read of a film, and tells what cannot be used. */
export function rescueFilm(raw: Film): { film: Film; faults: Fault[] } {
  const faults: Fault[] = [];
  const list = <T>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []);
  const { layers, markers, media, values, fps, jatraa: _, name, ...others } = raw;
  let film = newFilm(String(name ?? 'Untitled'));
  const files = list(media).flatMap((m) => attempt(`the file ${m?.id}`, faults, () => readMedia([m])) ?? []);
  if (files.length) film.media = files;
  const apply = (where: string, edit: object) => attempt(where, faults, () => { ({ film } = applyEdits(film, [edit])); });
  if (fps !== undefined) apply('the frame rate', { film: { fps } });
  for (const [key, value] of Object.entries(values ?? {})) apply(`$${key}`, { film: { values: { [key]: value } } });
  for (const [key, value] of Object.entries(others)) apply(`the film’s ${key}`, { film: { [key]: value } });
  for (const marker of list(markers)) { const { name: mark, ...more } = marker ?? {}; apply(`the marker ${mark}`, { mark, ...more }); }
  const taken = new Set<string>();
  film.layers = list(layers).flatMap((layer) => attempt(String(layer?.id ?? 'a layer'), faults, () => readLayer(layer, film, taken, faults)) ?? []);
  const draft = new Draft(film, newFilm(film.name));
  settle(draft, faults);
  return { film: draft.film, faults };
}

/** Opens the film in a folder. What cannot be used is left out and told, and the file is kept the way it was. */
export function loadFilm(folder: string): { film: Film; faults: Fault[]; kept?: string } {
  let text: string;
  try { text = readFileSync(join(folder, FILE), 'utf8'); } catch { throw new EditError(`There is no film in ${folder}`); }
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (error) { throw new EditError(`${join(folder, FILE)} is damaged: ${(error as Error).message}`); }
  try { return { film: readFilm(raw), faults: [] }; } catch (error) {
    if (!(error instanceof EditError) || (raw as Partial<Film> | null)?.jatraa !== FORMAT) throw error;
    const kept = join(OWN, `film as it was, ${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.json`);
    mkdirSync(join(folder, OWN), { recursive: true });
    writeFileSync(join(folder, kept), text);
    return { ...rescueFilm(raw as Film), kept };
  }
}

/** Written next to the old file first, so that a crash never leaves half a film. */
export function saveFilm(folder: string, film: Film) {
  mkdirSync(folder, { recursive: true });
  const file = join(folder, FILE);
  writeFileSync(`${file}.tmp`, `${JSON.stringify(film, null, 1)}\n`);
  renameSync(`${file}.tmp`, file);
}
