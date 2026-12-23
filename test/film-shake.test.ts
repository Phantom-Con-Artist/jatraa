import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brokenBy, faultsIn } from '../src/film/check-value.ts';
import { applyEdits, EditError } from '../src/film/edit.ts';
import { newFilm, walk, type Film, type Layer } from '../src/film/format.ts';
import { applyChanges, describe, differences, equal, reversed, type Change } from '../src/film/history.ts';
import { LOOKS } from '../src/film/library/looks.ts';
import { MOVES } from '../src/film/library/moves.ts';
import { readFilm } from '../src/film/project.ts';
import { Scene } from '../src/film/scene.ts';

/** The same row of numbers for the same seed, so that a fault can be found again. */
const dice = (seed: number) => (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
const svg = (n: number) => `<svg viewBox="0 0 10 10"><path d="M0 0L10 ${n}"/></svg>`;

/** Some edit that someone could make, sensible or not. */
function someEdit(film: Film, rand: (n: number) => number, i: number): object {
  const pick = <T>(list: T[]): T => list[rand(list.length)]!;
  const layers: Layer[] = [...walk(film.layers)].map(({ layer }) => layer);
  const ids = layers.length ? layers.map((l) => l.id) : ['none'];
  const groups = layers.filter((l) => l.type === 'group').map((l) => l.id);
  const [some, other] = [pick(ids), pick(ids)];
  const inside = rand(2) && groups.length ? pick(groups) : null;
  const time = () => pick<unknown>([rand(5000), `${rand(120)}f`, `${rand(40) / 10}s`, 'one', `one + ${rand(300)}`]);
  const value = () => pick<unknown>([rand(500) - 250, '$size', { expr: 'sin(t * 3) * 20' }, { expr: `value + ${other}.x * 0.1` }, [[0, rand(90)], [rand(900) + 1, rand(90), pick<unknown>(['settle', 'spring(0.5)', 'steps(4)', [0.2, 0, 0.1, 1]])]], null]);
  return pick<object>([
    { add: { type: 'text', text: pick(['Hello', 'Two words', '{size} of 40', 'Ünï – çödé']), size: pick<unknown>([30, '$size']), fill: pick(['$red', '#fff', 'oklch(0.7 0.1 30)']) }, in: inside, index: rand(4) },
    { add: { type: 'shape', shape: pick(['rect', 'ellipse', 'polygon', 'star']), width: 50 + rand(100), fill: pick<unknown>(['$red', { gradient: 'linear', angle: 90, stops: [[0, '#fff'], [1, '$red']] }]) }, in: inside },
    { add: { type: 'group', layers: [{ type: 'shape' }, { type: 'text', text: 'In here' }] } },
    { set: some, [pick(['x', 'y', 'rotation', 'scale', 'opacity', 'skew'])]: value(), at: time() }, { set: some, matte: pick<unknown>([other, null]) },
    { set: some, effects: pick<unknown>([[{ type: 'glow', radius: 20 }], ['blur'], null]) }, { set: some, copies: pick<unknown>([{ count: 3, x: 40 }, null]) },
    { key: `${some}.${pick(['x', 'y', 'scale', 'opacity'])}`, at: rand(3000), v: rand(100) / 50 }, { key: `${some}.blur.radius`, at: rand(2000), v: rand(20) }, { unkey: `${some}.${pick(['x', 'y', 'scale'])}` },
    { move: pick(Object.keys(MOVES)), on: some, at: time(), ...(rand(3) ? {} : { out: true }) }, { look: pick(Object.keys(LOOKS)), amount: rand(11) / 10 }, { look: null },
    { film: { length: 3000 + rand(5000), background: pick(['$red', '#101014']) } }, { film: { fps: pick([24, 25, 30, 60]) } },
    { film: { values: { [pick(['red', 'size', 'beat', 'glow'])]: pick<unknown>(['#33aaff', 12, null, [[0, 5], [900, 80]], { expr: 'sin(t)' }]) } } },
    { mark: pick(['one', 'two', 'three']), at: rand(5000), ...(rand(2) ? { kind: 'beat' } : { kind: 'hold', length: 300 }) }, { unmark: pick(['two', 'three']) },
    { shift: some, by: rand(900) - 450 }, { trim: some, from: time() }, { trim: some, to: time() }, { split: some, at: time() }, { retime: some, by: 0.3 + rand(20) / 10 }, { retime: some, length: 200 + rand(3000) },
    { stagger: [some, other], by: rand(200), order: pick(['forward', 'center', 'random']) }, { land: some, on: 'one' }, { order: some, index: rand(5), in: inside },
    { copy: some }, { copy: some, as: `c${i}`, x: 5 }, { rename: some, to: `r${i}` }, { group: [...new Set([some, other])] }, { ungroup: groups.length ? pick(groups) : 'none' },
    { draw: pick(['bird', 'fish']), at: rand(1000), svg: svg(rand(10)) }, { undraw: 'bird', at: rand(1000) },
    ...(ids.length > 14 ? [{ remove: some }, { remove: other }, { remove: pick(ids) }] : []),
  ]);
}

/** A film must hold together: nothing in it is faulty, it opens as the same film again, and it can be drawn. */
function sound(film: Film, after: string) {
  assert.deepEqual(faultsIn(film), [], after);
  const again = readFilm(JSON.parse(JSON.stringify(film)));
  assert.ok(equal(again, film), `${after}: opened again, it is another film: ${describe(differences(film, again)).slice(0, 4).join(', ')}`);
  const scene = new Scene(film);
  for (const T of [0, 333, 2100]) scene.frame({ T, F: T });
}

for (const run of [1, 2, 3]) test(`whatever is edited and taken back, the film holds together (${run})`, () => {
  const rand = dice(run * 7919 + 1);
  const steps: Change[][] = [];
  let film = applyEdits(newFilm(`run ${run}`, { length: 6000 }), [{ film: { values: { red: '#e2472b', size: 40, beat: 500 } } }, { mark: 'one', at: 700 }]).film;
  for (let i = 0; i < 260; i++) {
    const edit = someEdit(film, rand, i);
    const what = `step ${i}, ${JSON.stringify(edit)}`;
    let next: Film;
    try { next = applyEdits(film, [edit]).film; } catch (error) { assert.ok(error instanceof EditError, `${what}: ${(error as Error).stack}`); continue; }
    const changes = differences(film, next);
    const [undone, redone] = [applyChanges(next, reversed(changes)), applyChanges(film, changes)];
    assert.deepEqual([undone.clashes, redone.clashes], [[], []], what);
    assert.ok(equal(undone.film, film), `${what} cannot be undone`);
    assert.ok(equal(redone.film, next), `${what} cannot be done again`);
    sound(next, what);
    film = next;
    steps.push(changes);
    if (rand(5)) continue;
    // Any step may be taken back, however long ago it was, and any may be done again.
    const step = steps[rand(steps.length)]!;
    const back = applyChanges(film, rand(4) ? reversed(step) : step).film;
    if (brokenBy(film, back).length) continue; // the desk does not let that happen
    sound(back, `${what}, then ${JSON.stringify(step)} taken back`);
    film = back;
  }
});
