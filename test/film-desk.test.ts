import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Desk } from '../src/film/desk.ts';
import { newFilm, type Film } from '../src/film/format.ts';
import { equal } from '../src/film/history.ts';
import { readFilm } from '../src/film/project.ts';

const folder = () => mkdtempSync(join(tmpdir(), 'jatraa-desk-'));
const title = { add: { id: 'title', type: 'text', text: 'Hello', y: 40 } };

test('the person and agents change one film, and each step can be taken back', () => {
  const desk = Desk.create(folder(), newFilm('Test'));
  const agent = desk.join('Claude Code');
  const first = desk.edit(agent, [title], { what: 'Add the title' });
  assert.equal(first.step!.what, 'Add the title');
  desk.edit(null, [{ set: 'title', y: 80 }]);
  desk.edit(agent, [{ set: 'title', x: 10 }]);
  assert.deepEqual([desk.film.layers[0]!.x, desk.film.layers[0]!.y], [10, 80]);

  desk.undo(null); // the latest step, whoever made it
  assert.equal(desk.film.layers[0]!.x, undefined);
  desk.redo(null);
  assert.equal(desk.film.layers[0]!.x, 10);
  desk.undo(agent);
  assert.throws(() => desk.undo(agent, 2), /Step 2 is by the person/);
  assert.throws(() => desk.undo(agent, first.step!.id), /cannot be taken back: title\.y changed since|title/);
  desk.close();
});

test('taking back the step that made a layer keeps what the person changed in it', () => {
  const desk = Desk.create(folder(), newFilm('Test'));
  const { step } = desk.edit(desk.join('A'), [title, { add: { id: 'box', type: 'shape' } }]);
  desk.edit(null, [{ film: { background: '#ffffff' } }]);
  desk.undo(null, step!.id);
  assert.equal(desk.film.layers.length, 0);
  assert.equal(desk.film.background, '#ffffff');
  desk.close();
});

test('agents cannot change what the person has locked', () => {
  const desk = Desk.create(folder(), newFilm('Test', { values: { accent: '#ff0000' } }));
  const agent = desk.join('A');
  desk.edit(null, [{ add: { id: 'logo', type: 'group', locked: true, layers: [{ id: 'mark', type: 'shape' }] } }, title, { film: { brand: { locked: ['$accent', 'title.font'] } } }]);
  for (const edit of [{ set: 'logo', x: 1 }, { set: 'mark', x: 1 }, { remove: 'logo' }, { add: { type: 'shape' }, in: 'logo' }, { set: 'logo', locked: false }, { film: { values: { accent: '#00ff00' } } }, { set: 'title', font: 'Anton' }, { film: { brand: { locked: [] } } }, { set: 'title', locked: true }]) {
    assert.throws(() => desk.edit(agent, [edit]), /locked|lock/, JSON.stringify(edit));
  }
  desk.edit(agent, [{ set: 'title', size: 200 }]);
  desk.edit(null, [{ set: 'logo', locked: false }]);
  desk.edit(agent, [{ set: 'mark', x: 1 }]);
  desk.close();
});

test('a dragged slider is one step', () => {
  const desk = Desk.create(folder(), newFilm('Test'));
  desk.edit(null, [title]);
  for (const x of [5, 10, 15]) desk.edit(null, [{ set: 'title', x }], { key: 'title.x' });
  assert.equal(desk.log.filter((e) => e.kind === 'step').length, 2);
  desk.undo(null);
  assert.equal(desk.film.layers[0]!.x, undefined);
  desk.close();
});

test('everything is still there after closing, and versions can be brought back', () => {
  const dir = folder();
  let desk = Desk.create(dir, newFilm('Test'));
  desk.edit(null, [title]);
  desk.point(null, 'first idea');
  const { step } = desk.edit(desk.join('A'), [{ set: 'title', text: 'Changed' }]);
  desk.say(null, 'Make it warmer', { T: 1200, layers: ['title'] });
  desk.close();
  desk = Desk.open(dir);
  assert.equal(desk.film.layers[0]!.text, 'Changed');
  assert.deepEqual(desk.log.map((e) => e.kind), ['step', 'point', 'step', 'say']);
  assert.equal(desk.before(step!.id).layers[0]!.text, 'Hello');
  desk.undo(null, step!.id);
  assert.equal(desk.film.layers[0]!.text, 'Hello');
  desk.redo(null);
  desk.restore(null, 'first idea');
  assert.equal(desk.film.layers[0]!.text, 'Hello');
  desk.close();
});

test('what something uses cannot be taken away, by whoever and in whatever order', () => {
  const desk = Desk.create(folder(), newFilm('Test'));
  const { step } = desk.edit(null, [{ film: { values: { red: '#e2472b', size: 40 } } }]);
  desk.edit(null, [{ film: { background: '$red' } }, title, { set: 'title', size: '$size' }]);
  assert.throws(() => desk.edit(null, [{ film: { values: { red: null } } }]), /^Error: \$red is still used by the background\. Give it something else first/);
  assert.throws(() => desk.edit(null, [{ film: { values: { size: '#ffffff' } } }]), /title\.size needs a number, but \$size is "#ffffff"/);
  assert.throws(() => desk.undo(null, step!.id), /Step 1 cannot be taken back by itself: the background and title\.size would be left without something they use/);
  assert.equal(desk.film.values!.red, '#e2472b');
  desk.edit(null, [{ film: { values: { red: null }, background: '#101014' } }]); // both at once is fine
  desk.undo(null);
  desk.undo(null);
  desk.undo(null);
  assert.deepEqual([desk.film.values, desk.film.layers], [{}, []]);
  desk.close();
});

test('a film with something faulty in it opens without that, and the file is kept as it was', () => {
  const dir = folder();
  const desk = Desk.create(dir, newFilm('Test', { values: { red: '#e2472b' } }));
  desk.edit(null, [title, { set: 'title', fill: '$red' }, { add: { id: 'box', type: 'group', layers: [{ id: 'plate', type: 'shape', width: 300 }] } }, { mark: 'one', at: 500 }]);
  desk.close();
  const file = join(dir, 'film.json');
  const film = JSON.parse(readFileSync(file, 'utf8')) as Film;
  const spoilt = JSON.stringify({ ...film, values: {}, layers: [{ ...film.layers[0]!, sparkle: 3 }, { id: 'odd', type: 'texxt' }, { ...film.layers[1]!, layers: [{ ...film.layers[1]!.layers![0]!, width: 'wide' }] }], markers: [...film.markers!, { name: 'two' }], background: 'nonsense' });
  writeFileSync(file, spoilt);
  const again = Desk.open(dir);
  assert.match(again.trouble!, /^6 things in this film could not be used and are left out: the film’s background, the marker two, title\.fill, title\.sparkle, odd and plate\.width\./);
  assert.deepEqual(again.film.layers.map((l) => l.id), ['title', 'box']);
  assert.deepEqual([again.film.layers[0]!.text, again.film.layers[1]!.layers![0]!.id, again.film.markers!.length], ['Hello', 'plate', 1]);
  const kept = readdirSync(join(dir, '.jatraa')).find((f) => f.startsWith('film as it was'))!;
  assert.equal(readFileSync(join(dir, '.jatraa', kept), 'utf8'), spoilt);
  again.edit(null, [{ set: 'title', x: 5 }]);
  again.close();
  const last = Desk.open(dir);
  assert.equal(last.trouble, null);
  last.close();
});

test('agents hear what others did, once, and what was said before they came', async () => {
  const desk = Desk.create(folder(), newFilm('Test'));
  desk.say(null, 'Please begin');
  assert.ok(desk.unheard);
  const agent = desk.join('Codex');
  assert.deepEqual(desk.news(agent), ['The person wrote: Please begin']);
  assert.deepEqual(desk.news(agent), []);
  assert.ok(!desk.unheard);
  desk.edit(agent, [title]);
  assert.deepEqual(desk.news(agent), [], 'its own steps are no news');
  const waiting = desk.wait(agent, 5000);
  desk.say(null, 'Bigger', { layers: ['title'], T: 500 });
  await waiting;
  assert.deepEqual(desk.news(agent), ['The person wrote about title at 0.50 s (frame 15): Bigger']);
  const asked = desk.ask(agent, 'Which one?', ['A', 'B']);
  desk.answer(asked.id, 'B');
  assert.deepEqual(desk.news(agent), ['The person answered “Which one?”: B']);
  desk.close();
});

test('an edit of film.json by hand becomes a step', async () => {
  const dir = folder();
  const desk = Desk.create(dir, newFilm('Test'));
  desk.edit(null, [title]);
  desk.flush();
  const film = JSON.parse(readFileSync(join(dir, 'film.json'), 'utf8')) as Film;
  film.layers[0]!.text = 'By hand';
  const changed = new Promise((done) => desk.once('film', done));
  writeFileSync(join(dir, 'film.json'), JSON.stringify(film));
  await Promise.race([changed, sleep(3000)]);
  assert.equal(desk.film.layers[0]!.text, 'By hand');
  const told = new Promise<string>((done) => desk.once('notice', done));
  writeFileSync(join(dir, 'film.json'), JSON.stringify({ ...film, layers: [{ id: 'x', type: 'texxt' }] }));
  assert.match(await told, /Did you mean "text"/);
  assert.equal(desk.film.layers[0]!.text, 'By hand');
  desk.close();
});

test('a stored film reads back as the very same film', () => {
  const desk = Desk.create(folder(), newFilm('Test', { values: { accent: '#ff0000', speed: 2 } }));
  desk.edit(null, [
    { mark: 'drop', at: 1500, kind: 'beat' },
    { add: { id: 'rig', type: 'group', layers: [{ ...title.add, units: [{ by: 'glyph', from: { y: 'sin(i) * 40', opacity: 0 } }], effects: [{ type: 'glow', radius: [[0, 10], [500, 40]] }] }], x: { expr: 'sin(t * $speed) * 40' } } },
    { draw: 'bird', at: 0, svg: '<svg viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg>' },
    { draw: 'bird', at: '2f', svg: '<svg viewBox="0 0 10 10"><path d="M0 0L10 5"/></svg>' },
    { draw: 'bird', at: '4f', use: 0 },
  ]);
  assert.deepEqual((desk.film.layers[1]!.cels as Array<{ at: number; use?: number }>).map((c) => [Math.round(c.at), c.use]), [[0, undefined], [67, undefined], [133, 0]]);
  assert.ok(equal(readFilm(JSON.parse(JSON.stringify(desk.film))), desk.film));
  desk.edit(null, [{ undraw: 'bird', at: 0 }]); // the drawing that pointed at it keeps its picture
  assert.equal((desk.film.layers[1]!.cels as Array<{ svg?: string }>)[1]!.svg!.includes('L10 10'), true);
  desk.close();
});
