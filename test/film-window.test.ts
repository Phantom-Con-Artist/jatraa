import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyEdits } from '../src/film/edit.ts';
import { newFilm, walk, type Film } from '../src/film/format.ts';
import { seenAt } from '../src/film/draw/measure.ts';
import type { Projector } from '../src/film/draw/projector.ts';
import { Scene, type Drawn } from '../src/film/scene.ts';
import { align, deeper, gripAt, grown, inside, linesOf, moved, turned, under, widened } from '../src/app/ui/film/handles.ts';
import { clock, magnets, marksOf, matesOf, movingOf, rowsOf, rulerSteps, snap, TALL, ROW } from '../src/app/ui/film/rows.ts';
import { changeKeys, groupsOf, keyEdits, keysOf, rawOf, readNumber, setEdit, stateOf } from '../src/app/ui/film/values.ts';

/** What the window works out by itself, without a window. */
const film = applyEdits(newFilm('t', { length: 6000 }), [
  { add: { id: 'back', type: 'shape' } },
  { add: { id: 'card', type: 'group', at: 1000, length: 3000, layers: [{ id: 'plate', type: 'shape', at: 200, x: [[0, 0], [500, 90]] }, { id: 'line', type: 'text', text: 'Hello', length: 9000, units: [{ by: 'glyph', from: { y: 9 }, step: 50, length: 400 }] }] } },
  { add: { id: 'hit', type: 'sound', make: 'impact', lands: 2000 } },
  { set: 'back', glow: { radius: { keys: [{ t: 0, v: 1 }, { t: 100, v: 9 }] } }, y: { expr: 'sin(t)' }, copies: { count: 3, x: [[0, 0], [300, 50]] } },
  { mark: 'drop', at: 2000 },
]).film;
const layer = (f: Film, id: string) => [...walk(f.layers)].find(({ layer: l }) => l.id === id)!.layer;

test('rows go from front to back, with sounds at the end and film times', () => {
  const rows = rowsOf(film, new Set(['card']));
  assert.deepEqual(rows.map((r) => [r.key, r.depth, r.start, r.end]).slice(0, 5), [['card', 0, 1000, 4000], ['line', 1, 1000, 4000], ['plate', 1, 1200, 4000], ['back', 0, 0, 6000], ['hit', 0, 1994, 3794]]);
  assert.deepEqual(rows[1]!.ramps, [{ from: 0, to: 600, kind: 'in', by: 'glyph' }]);
  assert.deepEqual(rowsOf(film, new Set()).find((r) => r.key === 'card')!.inner, [1200, 1700], 'a folded group shows when things happen in it');
  assert.deepEqual(rowsOf(film, new Set(['back'])).filter((r) => r.property).map((r) => r.key), ['back.y', 'back.glow.radius', 'back.copies.x']);
});

test('tracks are rows of their own, with their clips side by side', () => {
  const media: Film['media'] = [{ id: 'red', kind: 'video', file: 'media/red.mp4', width: 1920, height: 1080, length: 20_000, fps: 30, sound: true }, { id: 'song', kind: 'sound', file: 'media/song.mp3', length: 60_000 }];
  const cut = applyEdits(newFilm('t', { media }), [
    { clip: 'red', to: 4000 }, { clip: 'red', from: 8000, to: 10_000 }, { clip: 'song' }, { clip: 'red', length: 1000, at: 5000, how: 'top' },
    { add: { id: 'title', type: 'text', text: 'Hi' } }, { add: { id: 'hit', type: 'sound', make: 'impact', at: 500, length: 700 } }, { set: 'red2', x: [[0, 0], [500, 90]] },
  ]).film;
  const rows = (f: Film, ...open: string[]) => rowsOf(f, new Set(open));
  const clips = (f: Film, ...open: string[]) => rows(f, ...open).map((r) => `${'  '.repeat(r.depth)}${r.key}${r.clips ? `: ${r.clips.map((c) => `${c.layer.id} ${c.start}–${c.end}`).join(' | ')}` : ''}`);
  assert.deepEqual(clips(cut), ['title', 'V2: red3 5000–6000', 'V1: red 0–4000 | red2 4000–6000', 'A1: red_sound 0–4000 | red2_sound 4000–6000', 'A2: song 0–60000', 'A3: red3_sound 5000–6000', 'hit'], 'pictures from the front to the back, then tracks for sound in their order, then other sounds');
  assert.deepEqual(clips(cut, 'V1', 'red2').slice(2, 6), ['V1: red 0–4000 | red2 4000–6000', '  red', '  red2', '    red2.x']);
  assert.deepEqual(clips(cut, 'red2').slice(2, 5), ['V1: red 0–4000 | red2 4000–6000', '  red2', '    red2.x'], 'a closed track still shows a clip that is open itself');

  // Each row lies right below the one before, and tracks can have heights of their own.
  const placed = rowsOf(cut, new Set(), { V1: 90 });
  assert.deepEqual(placed.map((r) => r.height), [ROW, TALL.picture, 90, TALL.sound, TALL.sound, TALL.sound, ROW]);
  assert.deepEqual(placed.map((r) => r.top), placed.map((_, i) => placed.slice(0, i).reduce((sum, r) => sum + r.height, 0)));

  assert.deepEqual([[...matesOf(cut, ['red'])], [...matesOf(cut, ['red', 'red_sound'])], [...matesOf(cut, ['song', 'title'])]], [['red_sound'], [], []]);
  const targets = magnets(cut, rows(cut), new Set(['red2']), 777);
  assert.ok([0, 777, 4000, 5000, 6000].every((T) => targets.includes(T)), targets.join());

  // Clips in one: what is inside is told by marks, and opens into tracks of its own.
  const one = applyEdits(cut, [{ group: ['red', 'red2'], as: 'opening' }, { trim: 'opening', from: 3000, ripple: true }]).film;
  const [clip] = rows(one).find((r) => r.key === 'V1')!.clips!;
  assert.deepEqual([clip!.layer.id, clip!.start, clip!.end, marksOf(clip!)], ['opening', 0, 3000, [1000, 1500]]);
  assert.deepEqual([...matesOf(one, ['red2'])], ['red2_sound'], 'also inside of it');
  assert.deepEqual(clips(one, 'V1', 'opening').slice(2, 6), ['V1: opening 0–3000', '  opening', '    opening_V1: red -3000–1000 | red2 1000–3000', '    opening_A1: red_sound -3000–1000 | red2_sound 1000–3000']);
});

test('every address of something that moves is one that edits understand', () => {
  for (const { address, keys } of movingOf(layer(film, 'back'))) if (keys.length) assert.doesNotThrow(() => applyEdits(film, [{ key: address, at: 50, v: 3 }]), address);
});

test('a value becomes a key only where there are keys', () => {
  const plate = layer(film, 'plate');
  assert.deepEqual([stateOf(plate.x, 0), stateOf(plate.x, 200), stateOf(plate.y, 0), stateOf(layer(film, 'back').y, 0)], ['here', 'moves', 'still', 'rule']);
  const change = (edit: Record<string, unknown>) => layer(applyEdits(film, [edit]).film, 'plate');
  assert.equal(change(setEdit('plate.y', plate.y, 12, 200)).y, 12);
  assert.deepEqual((change(setEdit('plate.x', plate.x, 12, 200)).x as { keys: unknown[] }).keys.length, 3);
  assert.deepEqual((change(setEdit('plate.x', plate.x, 12, 500.2)).x as { keys: Array<{ v: number }> }).keys.map((k) => k.v), [0, 12], 'a key right here is changed, not doubled');
  assert.deepEqual((change(keyEdits('plate.x', plate.x, 40, 250)[0]!).x as { keys: Array<{ v: number }> }).keys.map((k) => k.v), [0, 40, 90]);
  assert.equal(change(keyEdits('plate.x', plate.x, 0, 0)[0]!).x, 90, 'with one key left it stands still');
  assert.equal(layer(applyEdits(film, [setEdit('back.glow.strength', undefined, 0.3, 0)]).film, 'back').effects![0]!.strength, 0.3);
});

test('dragged times meet what is near, else whole frames', () => {
  const targets = magnets(film, rowsOf(film, new Set()), new Set(['card']), 777);
  assert.ok(targets.includes(2000) && targets.includes(777) && !targets.includes(1000));
  assert.deepEqual(snap(1990, targets, 12, 1000 / 30), { T: 1994, met: 1994 });
  assert.deepEqual(snap(1510, targets, 12, 1000 / 30), { T: 1500, met: null });
});

test('the ruler has room for its numbers at every zoom', () => {
  for (let px = 0.0005; px < 30; px *= 1.7) { const { label, line } = rulerSteps(px, 1000 / 30); assert.ok(label * px >= 76 || label === 600_000); assert.ok(line <= label && (line * px >= 7 || line === label)); }
  assert.deepEqual([clock(3500), clock(63_042.6), clock(9000, 0)], ['0:03.500', '1:03.043', '0:09']);
});

test('fields can calculate', () => {
  assert.deepEqual(['12', '12,5 px', '100+20*2', '(1+2)/4', '-3', '1/0', 'abc', '2 2', ''].map(readNumber), [12, 12.5, 140, 0.75, -3, null, null, null, null]);
});

test('the inspector has a place for every property', () => {
  for (const { layer: l } of walk(film.layers)) assert.ok(groupsOf(l).length > 0, l.id);
});

/** The window asks the projector where everything is; without a browser the rough sizes do. */
const seen = (f: Film, T = 0) => { const scene = new Scene(f); return seenAt({ scene, inkOf: (node: Drawn) => node.geometry.box } as unknown as Projector, T); };
const crooked = applyEdits(newFilm('t', { length: 2000 }), [
  { add: { id: 'eye', type: 'camera', x: 120, y: -40, rotation: 8, zoom: 1.2, rotationY: 12 } },
  { add: { id: 'room', type: 'group', width: 900, height: 600, x: -200, y: 90, rotation: 25, scale: 0.7, rotationX: 30, layers: [{ id: 'box', type: 'shape', width: 300, height: 120, x: 40, y: -60, rotation: -15, scaleX: 1.4, pin: 'top-left', z: 80 }] } },
  { add: { id: 'flat', type: 'shape', width: 200, height: 100, x: 500, y: 200 } },
]).film;
const close = (a: readonly number[], b: readonly number[], by = 1e-6) => assert.ok(a.every((v, i) => Math.abs(v - b[i]!) < by), `${a.join(', ')} is not ${b.join(', ')}`);
const with_ = (id: string, props: object) => seen(applyEdits(crooked, [{ set: id, ...props }]).film).find((s) => s.id === id)!;

test('a dragged layer stays under the pointer, however its group is turned and filmed', () => {
  for (const id of ['box', 'flat']) {
    const was = seen(crooked).find((s) => s.id === id)!;
    const l = layer(crooked, id) as unknown as Record<string, number>;
    const by = moved(was, [70, -45], l.z ?? 0)!;
    const now = with_(id, { x: l.x! + by[0], y: l.y! + by[1] });
    close([now.x - was.x, now.y - was.y], [70, -45], 1e-3);
  }
});

test('handles follow the pointer while a layer grows, widens and turns', () => {
  const was = seen(crooked).find((s) => s.id === 'flat')!;
  const corner = gripAt(was, [1, 1]);
  const [k] = grown(was, [1, 1], corner, [was.x + (corner[0] - was.x) * 1.5, was.y + (corner[1] - was.y) * 1.5]);
  assert.ok(k > 1.4 && k < 1.6, 'the camera looks at an angle, so it is not exactly one and a half');
  close(gripAt(with_('flat', { scale: k }), [1, 1]), [was.x + (corner[0] - was.x) * 1.5, was.y + (corner[1] - was.y) * 1.5], 1e-3);
  const side = gripAt(was, [-1, 0]);
  const [wide, high] = grown(was, [-1, 0], side, [side[0] - 60, side[1] + 9]);
  assert.equal(high, 1);
  assert.ok(wide > 1.2);
  close([widened(was, [-1, 0], side, [side[0] - 60, side[1]])], [60 / 1.2], 15);
  const top = gripAt(was, [0, -1]);
  const angle = turned(was, top, corner);
  assert.ok(angle > 90 && angle < 180, String(angle));
  assert.equal(turned(was, corner, corner), 0);
});

test('a click means the group first, then what is in it, and a background last', () => {
  const f = applyEdits(newFilm('t'), [{ add: { id: 'paper', type: 'shape', width: 1920, height: 1080 } }, { add: { id: 'card', type: 'group', layers: [{ id: 'plate', type: 'shape', width: 400, height: 300 }, { id: 'dot', type: 'shape', width: 40, height: 40 }] } }, { add: { id: 'far', type: 'shape', width: 50, height: 50, x: 700 } }]).film;
  const all = seen(f);
  assert.equal(under([0, 0], all, f), 'card');
  assert.equal(under([0, 0], all, f, { deep: true }), 'dot');
  assert.equal(under([100, 100], all, f, { selected: ['dot'] }), 'plate', 'inside the group its other layers can be picked at once');
  assert.equal(deeper([0, 0], all, 'card'), 'dot');
  assert.equal(under([-800, 400], all, f), 'paper');
  assert.deepEqual(inside({ left: 600, right: 800, top: -100, bottom: 100 }, all, f), ['far']);
  const lines = linesOf(f, all, ['far']);
  const { by, guides } = align({ left: 197, right: 247, top: -160, bottom: -110 }, lines, 6);
  assert.deepEqual([by, guides], [[3, 0], [{ axis: 'x', at: 200 }]], 'its left side meets the right side of the plate');
});

test('keys move, change and go together, and what they land on makes room', () => {
  const at = (f: Film, address: string) => keysOf(rawOf(f, address)).map((k) => [k.t, k.v]);
  const move = changeKeys(film, ['plate.x@500', 'back.glow.radius@0'], (k) => ({ ...k, t: k.t + 100 }));
  const moved_ = applyEdits(film, move.edits).film;
  assert.deepEqual([at(moved_, 'plate.x'), at(moved_, 'back.glow.radius')], [[[0, 0], [600, 90]], [[100, 1]]], 'the key at 100 made room');
  assert.deepEqual(move.keys, ['plate.x@600', 'back.glow.radius@100']);
  const gone = applyEdits(film, changeKeys(film, ['plate.x@0', 'plate.x@500'], () => null).edits).film;
  assert.equal(rawOf(gone, 'plate.x'), 90);
});
