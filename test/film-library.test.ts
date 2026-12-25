import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseColor, contrast } from '../src/film/color.ts';
import { applyEdits } from '../src/film/edit.ts';
import { EFFECTS, newFilm, TYPES, walk, type Film } from '../src/film/format.ts';
import { LOOKS } from '../src/film/library/looks.ts';
import { MOVES } from '../src/film/library/moves.ts';
import { page, words } from '../src/film/library/reference.ts';
import { SAMPLES } from '../src/film/library/samples.ts';
import { combination, combinationsNear, contents, deal, guide, guides, lookUp, nameOf, search } from '../src/film/library/shelf.ts';
import { equal } from '../src/film/history.ts';
import { assignRoles } from '../src/film/palette.ts';
import { loadFilm, readFilm } from '../src/film/project.ts';

const OWN = ['start', 'procedure', 'cutting', 'storyboard', 'brand-kit', 'drawing', 'rigs', 'person', 'checking', 'web-pages', 'pixel-motion'];
/** The files that the guides speak of. */
const media: Film['media'] = [
  { id: 'interview', kind: 'video', file: 'media/a.mp4', width: 1920, height: 1080, length: 60_000, fps: 30, sound: true }, { id: 'street', kind: 'video', file: 'media/b.mp4', width: 3840, height: 2160, length: 12_345, fps: 25, sound: true },
  { id: 'hands', kind: 'video', file: 'media/c.mp4', width: 1920, height: 1080, length: 8000, fps: 30, sound: false }, { id: 'photo', kind: 'image', file: 'media/d.jpg', width: 4000, height: 3000 }, { id: 'song', kind: 'sound', file: 'media/f.mp3', length: 95_000 },
];
/** The examples of a guide, one edit on each line. */
function examples(name: string): Array<{ edit: unknown; line: string }> {
  return [...guide(name)!.matchAll(/```json\n([\s\S]*?)```/g)].flatMap(([, block]) => block!.trim().split('\n').map((line) => { const text = line.replace(/\s+\/\/ .*$/, ''); return { edit: JSON.parse(text) as unknown, line: text }; }));
}

test('every example in our own guides works, one after another', () => {
  const faults: string[] = [];
  for (const name of OWN) {
    let film: Film = newFilm('guide', { length: 12_000, media });
    // The moves guide the reader to things of their own; "drop" is a marker the guides speak of.
    ({ film } = applyEdits(film, [{ mark: 'pause', at: 11_000 }]));
    for (const { edit, line } of examples(name)) {
      try { ({ film } = applyEdits(film, [edit])); } catch (error) { faults.push(`${name}: ${line.slice(0, 90)}: ${(error as Error).message}`); }
    }
    if (['start', 'cutting', 'drawing', 'rigs'].includes(name)) assert.ok([...walk(film.layers)].length > 3, `${name} builds something`);
    try { assert.ok(equal(readFilm(JSON.parse(JSON.stringify(film))), film), `${name}: another film after opening it again`); } catch (error) { faults.push(`${name}, opened again: ${(error as Error).message}`); }
  }
  assert.deepEqual(faults, []);
});

test('a rule about "value" stands on what was there before', () => {
  const base = applyEdits(newFilm('rules'), [{ add: [{ id: 'a', type: 'shape', x: 40 }, { id: 'b', type: 'shape', x: [[0, 0], [500, 90]] }] }]).film;
  const [a, b] = applyEdits(base, [{ set: ['a', 'b'], x: { expr: 'value + sin(t) * 4' } }]).film.layers;
  assert.deepEqual(a!.x, { value: 40, expr: 'value + sin(t) * 4' });
  assert.equal((b!.x as { keys: unknown[] }).keys.length, 2);
  const [c] = applyEdits(base, [{ set: 'a', x: { expr: 'sin(t) * 4' } }]).film.layers;
  assert.deepEqual(c!.x, { expr: 'sin(t) * 4' }, 'any other rule takes its place');
});

test('there is a page for everything the tools can do', () => {
  for (const name of [...Object.keys(TYPES), ...Object.keys(EFFECTS), ...Object.keys(MOVES), ...Object.keys(LOOKS)]) assert.ok(page(name), name);
  for (const [word] of words()) assert.ok(lookUp(word).length > 20, word);
  for (const { name, about } of guides()) { assert.ok(about.length > 10, `${name} says what it is about`); assert.ok(lookUp(name).length < 24_000, `${name} fits into one answer`); }
  assert.ok(contents().length < 12_000);
  assert.throws(() => lookUp('zzyzx'), /Without a word it lists/);
  assert.throws(() => lookUp('procedrue'), /Did you mean “procedure”/);
});

test('guides name only what is there', () => {
  const known = new Set([...words().map(([w]) => w), ...guides().map((g) => g.name), 'directions', 'joins', 'camera', 'lights', 'physics', 'sound', 'name']);
  const faults: string[] = [];
  for (const { name } of guides()) {
    const text = guide(name)!;
    for (const [, word] of text.matchAll(/library "([\w -]+)"/g)) if (!known.has(word!)) faults.push(`${name} points to library "${word}"`);
    for (const [found] of text.matchAll(/tools\/[\w.-]+|\b[\w-]+\.(?:mjs|py|tsx|json|md)\b|`\/[a-z]+`|\bstep \d|\brecipes?\b|Remotion|HyperFrames/g)) if (!OWN.includes(name) || !found.startsWith('step')) faults.push(`${name} names ${found}`);
  }
  assert.deepEqual(faults, []);
});

test('collections are whole, and searching finds them', () => {
  const folder = new URL('../src/film/library/data/', import.meta.url);
  for (const file of readdirSync(folder).filter((f) => !['wada.json', 'names.json'].includes(f))) for (const { id } of JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as Array<{ id: string }>) assert.match(lookUp(id), new RegExp(id), id);
  assert.match(search('push in slowly').join('\n'), /push-in/);
  assert.match(search('film grain').join('\n'), /grain/);
  assert.deepEqual(search('of'), []);
  const [one, two] = [deal({ seed: 7 }), deal({ seed: 7 })];
  assert.equal(one, two, 'the same seed deals the same');
  assert.notEqual(one, deal({ seed: 8 }));
  assert.match(deal({ fits: 'nonsense', seed: 7 }), /no kind “nonsense” \(there are .*brand-launch.*\), so these come from all/);
  for (const [said, meant] of [['social', 'social-ad'], ['data', 'data-story'], ['a product demo', 'physical-product']] as const) assert.equal(deal({ fits: said, seed: 7 }), deal({ fits: meant, seed: 7 }), `${said} is ${meant}`);
  // Whatever word somebody comes with, there is something to read.
  for (const [word, says] of [['path', /Of shape layers[\s\S]*SVG path/], ['trimend', /trimEnd/], ['pixel', /^Pixel motion/], ['value', /drives them all|\$accent/], ['anchorX', /every layer/]] as const) assert.match(lookUp(word), says, word);
  assert.match(search('count up number chart data bars').slice(0, 4).join('\n'), / count  move/);
  assert.match(search('shared animated number')[0]!, / values /);
});

test('colours by others can be looked up and put to use', () => {
  assert.equal(combinationsNear(combination(1)[0]!.hex)[0]!.off, 0);
  assert.throws(() => combination(349), /1 to 348/);
  assert.equal(nameOf('#e50000'), 'red');
  for (let n = 1; n <= 348; n += 13) for (const ground of ['dark', 'light'] as const) {
    const { roles } = assignRoles(combination(n).map((c) => c.hex), ground);
    assert.ok(contrast(parseColor(roles.text!)!, parseColor(roles.bg!)!) >= 6.9, `text can be read in combination ${n}`);
    assert.ok(contrast(parseColor(roles.accent!)!, parseColor(roles.bg!)!) >= 2.9, `the accent shows in combination ${n}`);
  }
});

test('a look is one adjust layer on top that can be changed, swapped and taken off', () => {
  let { film } = applyEdits(newFilm('looks'), [{ add: { id: 'a', type: 'shape' } }, { look: 'warm print', amount: 0.5 }, { add: { id: 'b', type: 'text', text: 'Later' } }]);
  assert.deepEqual(film.layers.map((l) => l.id), ['a', 'b', 'look'], 'what comes later goes below the finish');
  assert.equal(film.layers[2]!.opacity, 0.5);
  ({ film } = applyEdits(film, [{ look: 'noir' }, { set: 'look', 'grade.contrast': 1.2 }]));
  assert.equal(film.layers.length, 3);
  assert.equal(film.layers[2]!.effects![0]!.contrast, 1.2);
  ({ film } = applyEdits(film, [{ look: null }]));
  assert.deepEqual(film.layers.map((l) => l.id), ['a', 'b']);
  assert.throws(() => applyEdits(film, [{ look: 'warm prnt' }]), /Did you mean "warm print"/);
  for (const name of Object.keys(LOOKS)) { const worn = applyEdits(film, [{ look: name }]).film; assert.ok(equal(readFilm(JSON.parse(JSON.stringify(worn))), worn), name); }
});

test('the films that come along are whole', () => {
  for (const { id, name } of SAMPLES) {
    const { film, faults } = loadFilm(fileURLToPath(new URL(`../samples/${id}`, import.meta.url)));
    assert.deepEqual([film.name, faults], [name, []]);
  }
});
