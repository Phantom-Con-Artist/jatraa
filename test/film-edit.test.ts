import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyEdits, EditError } from '../src/film/edit.ts';
import { newFilm, walk, type Film, type Key, type Layer } from '../src/film/format.ts';
import { applyChanges, describe, differences, equal, reversed } from '../src/film/history.ts';
import { readFilm } from '../src/film/project.ts';
import { Scene } from '../src/film/scene.ts';

const start = (): Film => applyEdits(newFilm('test'), [
  { film: { values: { red: '#e2472b', size: 40 } } },
  { add: { id: 'bg', type: 'shape', width: 1920, height: 1080, fill: '#101014' } },
  { add: { id: 'card', type: 'group', x: 100, at: 500, layers: [{ id: 'plate', type: 'shape', fill: '$red' }, { id: 'title', type: 'text', text: 'Hello', y: [[0, 80], [500, 0, 'settle']] }] } },
]).film;
const fromFile = (film: Film) => readFilm(JSON.parse(JSON.stringify(film)));
const layer = (film: Film, id: string): Layer => [...walk(film.layers)].find(({ layer }) => layer.id === id)!.layer;
const fails = (edits: unknown, message: RegExp) => assert.throws(() => applyEdits(start(), edits), (error: Error) => { assert.ok(error instanceof EditError, String(error)); assert.match(error.message, message); return true; });

test('layers are added with short spellings and stored in one form', () => {
  const film = start();
  assert.deepEqual(layer(film, 'title').y, { keys: [{ t: 0, v: 80 }, { t: 500, v: 0, ease: 'settle' }] });
  assert.deepEqual(applyEdits(film, [{ add: { type: 'text', text: 'Good day, all!' }, in: 'card' }]).touched, ['good_day_all']);
});

test('mistakes are explained in words that help', () => {
  fails([{ set: 'titel', x: 1 }], /no layer "titel"\. Did you mean "title"\?/);
  fails([{ set: 'title', color: '#fff' }], /Here it is called "fill"/);
  fails([{ set: 'title', opacity: 1.5 }], /from 0 to 1, not 1\.5/);
  fails([{ set: 'title', x: 'sin(t)' }], /\{"expr": "sin\(t\)"\}/);
  fails([{ set: 'title', x: { expr: 'sin(' } }], /ends too early/);
  fails([{ set: 'title', fill: '$rad' }], /no value \$rad\. Did you mean "red"\?/);
  fails([{ key: 'title.x', at: 100, v: 4, ease: 'setle' }], /Did you mean "settle"\?/);
  fails([{ set: 'title', font: 'Anton' }, { set: 'nobody', x: 1 }], /^Edit 2 of 2: .*Nothing was changed$/);
  fails([{ add: { id: 'title', type: 'text' } }], /already a layer "title"/);
  fails([{ set: 'title', 'glow.radias': 3 }], /glow has no "radias"\. Did you mean "radius"\?/);
  fails([{ paint: 'title' }], /no known verb/);
  fails([{ set: 'title', pin: [[0, 'top'], [100, 'left']] }], /cannot change over time/);
});

test('keys are added, changed and removed one at a time', () => {
  let { film } = applyEdits(start(), [{ key: 'title.x', at: 300, v: 50, ease: 'expo.out' }]);
  assert.deepEqual(layer(film, 'title').x, { keys: [{ t: 0, v: 0 }, { t: 300, v: 50, ease: 'expo.out' }] });
  ({ film } = applyEdits(film, [{ key: 'title.x', T: 1000, v: 70 }, { key: 'title.x', at: 300, ease: 'hold' }])); // the title starts at 500 in the film
  assert.deepEqual((layer(film, 'title').x as { keys: Key[] }).keys, [{ t: 0, v: 0 }, { t: 300, v: 50, ease: 'hold' }, { t: 500, v: 70 }]);
  ({ film } = applyEdits(film, [{ unkey: 'title.x', from: 200 }]));
  assert.equal(layer(film, 'title').x, 0);
});

test('effects come with their first setting and leave when told', () => {
  let { film } = applyEdits(start(), [{ set: 'title', 'glow.radius': 60 }, { key: 'title.glow.strength', keys: [[0, 0], [400, 1]] }]);
  assert.deepEqual(layer(film, 'title').effects, [{ type: 'glow', radius: 60, strength: { keys: [{ t: 0, v: 0 }, { t: 400, v: 1 }] } }]);
  ({ film } = applyEdits(film, [{ set: 'title', glow: null }]));
  assert.deepEqual(layer(film, 'title').effects, []);
});

test('times can be seconds, frames and markers', () => {
  const { film } = applyEdits(start(), [{ mark: 'drop', at: '2s' }, { set: 'title', at: 'drop+200', length: '15f' }]);
  assert.deepEqual([layer(film, 'title').at, layer(film, 'title').length], [2200, 500]);
});

test('renaming follows through rules, and copies keep to themselves', () => {
  let { film } = applyEdits(start(), [{ set: 'plate', x: { expr: 'title.x + 4' } }, { rename: 'title', to: 'headline' }]);
  assert.deepEqual(layer(film, 'plate').x, { expr: 'headline.x + 4' });
  ({ film } = applyEdits(film, [{ copy: 'card', as: 'card_b', x: 400 }]));
  const copy = layer(film, 'card_b');
  assert.equal(copy.layers!.length, 2);
  assert.deepEqual(copy.layers![0]!.x, { expr: `${copy.layers![1]!.id}.x + 4` });
});

test('a split layer plays on as if nothing had happened', () => {
  const film = applyEdits(newFilm('t'), [{ add: { id: 'a', type: 'shape', length: 2000, x: [[0, 0], [1000, 100, 'settle'], [2000, 40, [0.7, 0, 0.2, 1]]] } }]).film;
  const cut = applyEdits(film, [{ split: 'a', at: 640, as: 'b' }]).film;
  const [whole, first, second] = [new Scene(film), new Scene(cut), new Scene(cut)];
  for (let T = 0; T < 2000; T += 40) {
    const want = whole.valueAt(whole.places.get('a')!, 'x', T) as number;
    const got = T < 640 ? first.valueAt(first.places.get('a')!, 'x', T) : second.valueAt(second.places.get('b')!, 'x', T);
    assert.ok(Math.abs(want - (got as number)) < 0.15, `${T} ms: ${want} became ${got}`);
  }
});

test('layers keep their place when they go into a group', () => {
  const film = applyEdits(start(), [{ set: 'card', rotation: 30, scale: 2, y: 50 }, { add: { id: 'dot', type: 'shape', x: 300, y: 20, rotation: 10 } }]).film;
  const moved = applyEdits(film, [{ order: 'dot', in: 'card' }]).film;
  const at = (f: Film) => { const s = new Scene(f); const find = (nodes: ReturnType<Scene['frame']>): number[] | undefined => { for (const n of nodes) { if (n.id === 'dot') return n.matrix; const inside = n.children && find(n.children); if (inside) return inside; } return undefined; }; return find(s.frame({ T: 600, F: 600 }))!; };
  at(film).forEach((v, i) => assert.ok(Math.abs(v - at(moved)[i]!) < 0.001 * Math.max(1, Math.abs(v)) + 0.01, `${i}: ${v} became ${at(moved)[i]}`));
});

test('an SVG arrives as named parts that can move', () => {
  const svg = '<svg viewBox="0 0 200 100"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs><g id="face" transform="translate(100 50)"><circle r="40" fill="url(#g)"/><ellipse id="left-eye" cx="-15" cy="-5" rx="6" ry="9"/><path id="mouth" d="M-15 15q15 12 30 0" fill="none" stroke="#000" stroke-width="3"/></g></svg>';
  const { film } = applyEdits(newFilm('t'), [{ add: { id: 'man', type: 'image', svg, split: true, width: 400 } }]);
  const face = layer(film, 'face');
  assert.deepEqual(face.layers!.map((l) => l.id), ['man_circle', 'left-eye', 'mouth']);
  const twice = applyEdits(film, [{ add: { id: 'other', type: 'image', svg, split: true, width: 400 } }]).film;
  assert.deepEqual(layer(twice, 'other_face').layers!.map((l) => l.id), ['other_circle', 'other_left-eye', 'other_mouth']);
  assert.deepEqual([face.layers![1]!.x, face.layers![1]!.y, face.layers![2]!.strokeWidth], [-30, -10, 6]);
  assert.equal((face.layers![0]!.fill as { gradient: string }).gradient, 'linear');
});

test('any step can be taken back later, unless the same thing has changed since', () => {
  const a = start();
  const b = applyEdits(a, [{ set: 'title', x: 10, fill: '#ffffff' }, { remove: 'bg' }, { add: { id: 'new', type: 'shape' }, in: 'card' }]).film;
  const c = applyEdits(b, [{ set: 'plate', y: 5 }, { set: 'title', x: 20 }]).film;
  const back = applyChanges(c, reversed(differences(a, b)));
  assert.deepEqual(back.clashes, ['title.x']);
  assert.equal(layer(back.film, 'plate').y, 5);
  assert.deepEqual(back.film.layers.map((l) => l.id), ['bg', 'card']);
  assert.ok(!('fill' in layer(back.film, 'title')));
  assert.match(describe(differences(a, b)).join('\n'), /removed bg\n.*added new|added new/);
});

test('what a film says about itself can stand in any order', () => {
  const { film } = applyEdits(newFilm('order'), [{ film: { background: '$page', length: '90f', fps: 60, values: { page: '#fbf0dc' } } }, { mark: 'one', at: '30f' }]);
  assert.equal(film.length, 1500);
  assert.ok(equal(fromFile(film), film));
  assert.throws(() => applyEdits(film, [{ film: { values: { page: null } } }]), /page/);
});

test('random edits can always be undone and redone exactly', () => {
  let seed = 7;
  const rand = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  let film = start();
  for (let i = 0; i < 300; i++) {
    const ids = [...walk(film.layers)].map(({ layer }) => layer);
    const some = ids[rand(ids.length)]!;
    const groups = ids.filter((l) => l.type === 'group').map((l) => l.id);
    const choices: object[] = [
      { set: some.id, at: rand(900) }, { add: { id: `n${i}`, type: rand(4) ? 'shape' : 'group' }, in: rand(2) && groups.length ? groups[rand(groups.length)] : null, index: rand(4) },
      { order: some.id, index: rand(5), in: rand(2) && groups.length ? groups[rand(groups.length)] : null }, { copy: some.id }, { film: { length: 5000 + rand(5000) } }, { group: [some.id] },
      ...(ids.length > 6 ? [{ remove: some.id }] : []), ...(some.type === 'group' ? [{ ungroup: some.id }] : [{ set: some.id, x: rand(500), y: [[0, rand(9)], [rand(900) + 1, 3]] }]),
    ];
    let next: Film;
    try { next = applyEdits(film, [choices[rand(choices.length)]!]).film; } catch (error) { assert.ok(error instanceof EditError, String(error)); continue; }
    const changes = differences(film, next);
    const [undone, redone] = [applyChanges(next, reversed(changes)), applyChanges(film, changes)];
    assert.deepEqual([undone.clashes, redone.clashes], [[], []]);
    assert.ok(equal(undone.film, film), `step ${i} could not be undone: ${describe(changes)}`);
    assert.ok(equal(redone.film, next), `step ${i} could not be done again: ${describe(changes)}`);
    if (i % 10 === 0) assert.ok(equal(fromFile(next), next), `the film after step ${i} is another one when it is opened again`);
    film = next;
  }
});

test('trimming a layer leaves its motion where it was in the film', () => {
  const film = applyEdits(newFilm('t', { length: 6000 }), [
    { add: { id: 'a', type: 'shape', at: 1000, x: [[0, 0], [2000, 200, 'linear']] } },
    { add: { id: 'g', type: 'group', at: 500, layers: [{ id: 'kid', type: 'text', text: 'Hi', at: 100, units: [{ by: 'glyph', from: { y: 9 } }, { by: 'glyph', to: { y: 9 } }] }] } },
    { add: { id: 'bird', type: 'cels', cels: [{ at: 0, svg: '<svg/>' }, { at: 200, svg: '<svg viewBox="0 0 1 1"/>' }, { at: 400, use: 0 }] } },
    { add: { id: 'boom', type: 'sound', make: 'impact', lands: 2000 } },
  ]).film;
  const cut = applyEdits(film, [{ trim: 'a', from: 1500, to: 3500 }, { trim: 'g', from: 700 }, { trim: 'bird', from: 300 }, { shift: 'boom', by: 250 }]).film;
  const xAt = (f: Film, T: number) => { const scene = new Scene(f); return scene.valueAt(scene.places.get('a')!, 'x', T); };
  for (const T of [1500, 2100, 2999]) assert.ok(Math.abs((xAt(film, T) as number) - (xAt(cut, T) as number)) < 1e-6);
  assert.deepEqual([layer(cut, 'a').at, layer(cut, 'a').length], [1500, 2000]);
  assert.deepEqual([layer(cut, 'g').at, layer(cut, 'kid').at, layer(cut, 'g').length], [700, -100, undefined], 'what is inside stays, and an open end stays open');
  assert.deepEqual((layer(cut, 'bird').cels as Array<{ at: number }>).map((c) => c.at), [0, 100]);
  assert.equal(layer(cut, 'boom').lands, 2250);
  assert.throws(() => applyEdits(film, [{ trim: 'a', from: 3000, to: 2000 }]), /would have no length/);
});

test('a shape that gets a path becomes one', () => {
  const start = applyEdits(newFilm('Paths', {}), [{ add: { id: 'line', type: 'shape', path: 'M0 0 L100 0' } }, { add: { id: 'box', type: 'shape' } }, { add: { id: 'dot', type: 'shape', shape: 'ellipse' } }, { add: { id: 'keyed', type: 'shape' } }]).film;
  assert.equal(start.layers[0]!.shape, 'path');
  const { film } = applyEdits(start, [{ set: 'box', path: 'M0 0 L10 10' }, { set: 'dot', path: 'M0 0 L10 10' }, { key: 'keyed.path', at: 0, v: 'M0 0 L10 10' }]);
  assert.deepEqual(film.layers.map((l) => l.shape), ['path', 'path', 'ellipse', 'path'], 'one that was told what to be stays that');
});

test('an effect can be given by its name when a layer is added, as when it is changed', () => {
  const { film } = applyEdits(newFilm('Effects', {}), [
    { add: { id: 'moon', type: 'shape', shape: 'ellipse', glow: { radius: 90 }, effects: [{ type: 'grain' }], blur: 3 } },
    { set: 'moon', glow: { strength: 0.4 }, vignette: true },
  ]);
  const [moon] = film.layers;
  assert.deepEqual(moon!.effects, [{ type: 'grain' }, { type: 'glow', radius: 90, strength: 0.4 }, { type: 'vignette' }]);
  assert.equal(moon!.blur, 3, 'a property comes before an effect of the same name');
  assert.throws(() => applyEdits(film, [{ add: { id: 'sun', type: 'shape', glow: 40 } }]), /sun\.glow: glow is an effect here and takes an object, such as \{"glow":\{"radius":40/);
});
