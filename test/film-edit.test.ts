import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openCels } from '../src/film/draft.ts';
import { applyEdits, EditError, type Edit } from '../src/film/edit.ts';
import { newFilm, walk, type Film, type Key, type Layer } from '../src/film/format.ts';
import { applyChanges, describe, differences, equal, reversed } from '../src/film/history.ts';
import { pathBounds, rulerOf, type Path } from '../src/film/path.ts';
import { readFilm } from '../src/film/project.ts';
import { Scene } from '../src/film/scene.ts';

const start = (): Film => applyEdits(newFilm('test'), [
  { film: { values: { red: '#e2472b', size: 40 } } },
  { add: { id: 'bg', type: 'shape', width: 1920, height: 1080, fill: '#101014' } },
  { add: { id: 'card', type: 'group', x: 100, at: 500, layers: [{ id: 'plate', type: 'shape', fill: '$red' }, { id: 'title', type: 'text', text: 'Hello', y: [[0, 80], [500, 0, 'settle']] }] } },
]).film;
const fromFile = (film: Film) => readFilm(JSON.parse(JSON.stringify(film)));
const layer = (film: Film, id: string): Layer => [...walk(film.layers)].find(({ layer }) => layer.id === id)!.layer;
/** The same, but for what rounding does to numbers. */
const near = (a: unknown, b: unknown): boolean => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 0.11 + Math.abs(a) * 2e-3 : a && b && typeof a === 'object' && typeof b === 'object' ? Object.keys({ ...a, ...b }).every((k) => near((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) : a === b);
const fails = (edits: unknown, message: RegExp) => assert.throws(() => applyEdits(start(), edits), (error: Error) => { assert.ok(error instanceof EditError, String(error)); assert.match(error.message, message); return true; });

test('layers are added with short spellings and stored in one form', () => {
  const film = start();
  assert.deepEqual(layer(film, 'title').y, { keys: [{ t: 0, v: 80 }, { t: 500, v: 0, ease: 'settle' }] });
  assert.deepEqual(applyEdits(film, [{ add: { type: 'text', text: 'Good day, all!' }, in: 'card' }]).touched, ['good_day_all']);
});

test('mistakes are explained in words that help', () => {
  fails([{ set: 'titel', x: 1 }], /no layer "titel"\. Did you mean "title"\?/);
  fails([{ set: 'title', letterSpacing: 2 }], /Here it is called "tracking"/);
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

test('whatever a layer does, it goes on doing it after a split', () => {
  const svg = (n: number) => `<svg viewBox="0 0 ${n} ${n}"/>`;
  const layers: object[] = [
    { type: 'shape', x: [[0, 0], [700, 100, 'settle'], [1900, 40, 'expo.inOut']], fill: [[0, '#ff0000'], [1000, '#0000ff', 'linear']], copies: { count: [[0, 1], [2000, 5, 'linear']], x: 40, delay: 100 }, glow: { radius: [[0, 10], [1500, 80]] } },
    { type: 'shape', rotation: { keys: [{ t: 0, v: 0 }, { t: 1500, v: 90 }], expr: 'value + 5' } },
    { type: 'text', text: 'Split me here', units: [{ by: 'glyph', from: { y: 40, opacity: 0 }, step: 120, length: 500 }, { by: 'word', at: 900, to: { opacity: 0 }, step: 100, length: 300 }] },
    { type: 'text', text: 'It leaves at the end', units: [{ by: 'glyph', to: { y: -40, opacity: 0 }, step: 20, length: 400 }] },
    { type: 'text', text: 'A range decides', units: [{ by: 'glyph', add: { y: -30 }, range: { start: [[0, 0], [1800, 1]], end: [[0, 0.2], [1800, 1]] } }] },
    { type: 'cels', cels: [0, 300, 600, 1100, 1600].map((at, i) => ({ at, svg: svg(i + 1) })) },
    { type: 'cels', clock: [[0, 0], [2000, 1000, 'linear']], cels: [0, 300, 600, 900].map((at, i) => ({ at, svg: svg(i + 1) })) },
    { type: 'video', src: 'clip', skip: 1500, x: [[0, 0], [2000, 60]] },
    { type: 'video', src: 'clip', clock: [[0, 500], [2000, 3500, 'power2.inOut']] },
    { type: 'shader', code: 'vec4 paint(vec2 p, vec2 uv, float t) { return vec4(uv, fract(t), 1.0); }', values: { heat: [[0, 0], [1700, 1]] } },
    { type: 'web', html: '<b>Hi</b>', skip: 200 },
    { type: 'group', skip: 400, units: [{ by: 'child', from: { x: 90 }, step: 300, length: 600 }, { by: 'child', to: { opacity: 0 }, length: 300 }], layers: [{ id: 'kid', type: 'shape', at: 500, y: [[0, 0], [900, 50]] }, { id: 'other', type: 'text', text: 'In a group', length: 1800 }] },
    { type: 'group', clock: [[0, 0], [2000, 4000, 'linear']], layers: [{ id: 'kid', type: 'shape', length: 3000, y: [[0, 0], [3500, 50]] }] },
    // Rules count from the layer's beginning.
    { type: 'shape', x: { expr: 'sin(t * 3) * 40' }, y: { keys: [{ t: 0, v: 0 }, { t: 1500, v: 90 }], expr: 'value + (t - 0.5) * 20' }, glow: { radius: { expr: '20 + t * 10' } }, copies: { count: 3, x: { expr: 'i * 10 * t' } } },
    { type: 'shape', x: { expr: "at(self.y, -0.2) + follow(self.y, 2) + wiggle(2, 5)" }, y: { expr: 'pingpong(t, 0.7) * 50' } },
    { type: 'text', text: 'It is {fixed(t + 0.012, 1)} s', units: [{ by: 'word', add: { y: 'sin(t * 4 + i) * 10' } }] },
    { type: 'text', text: [[0, 'First {round(t * 10 + 0.12)}'], [900, 'Then {round(t * 10 + 0.12)}']] },
    { type: 'video', src: 'clip', clock: { expr: '(t + 1) * 500' } },
    { type: 'group', clock: { expr: 't * 800' }, layers: [{ id: 'kid', type: 'shape', y: { expr: 't * 30' } }] },
  ];
  const media: Film['media'] = [{ id: 'clip', kind: 'video', file: 'media/a.mp4', width: 640, height: 360, length: 9000, fps: 30 }];
  /** Everything a layer is at a moment, without the names of the halves. */
  const told = (film: Film, T: number) => {
    const round = (v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 20) / 20 : Array.isArray(v) ? v.map(round) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !['skip', 'cels', 'copies'].includes(k)).map(([k, x]) => [k, round(x)])) : v);
    const drawing = (l: Layer, inner: number) => (l.type === 'cels' ? openCels(l.cels).findLast((c) => c.at <= inner + 0.01)?.svg : ['video', 'web', 'shader', 'group'].includes(l.type) ? inner : null);
    const tell = (nodes: ReturnType<Scene['frame']>): unknown[] => nodes.map((n) => ({ props: n.props, copy: n.copy, plays: drawing(n.layer, n.inner), matrix: n.matrix, opacity: n.opacity, blur: n.blur, effects: n.effects, parts: n.parts, children: n.children && tell(n.children) }));
    return round(tell(new Scene(film).frame({ T, F: T })));
  };
  const wrong: string[] = [];
  for (const layer of layers) for (const at of [350, 980, 1530]) {
    const film: Film = applyEdits(newFilm('t', { length: 3000, media }), [{ add: { id: 'a', at: 500, length: 2000, ...layer } }]).film;
    const once: Film = applyEdits(film, [{ split: 'a', at, as: 'b' }]).film;
    const twice: Film = applyEdits(once, [{ split: 'b', at: 260, as: 'c' }]).film;
    for (const [name, cut] of [['once', once], ['twice', twice]] as const) for (let T = 500; T < 2500; T += 50) if (!near(told(film, T), told(cut, T))) { wrong.push(`${JSON.stringify(layer).slice(0, 90)}, split ${name} at ${at}, is different at ${T}`); break; }
    assert.ok(equal(fromFile(twice), twice));
  }
  assert.deepEqual(wrong, []);
});

test('a fade stays at the end it was made for, and a sound made here is not split', () => {
  const film = applyEdits(newFilm('t', { media: [{ id: 'song', kind: 'sound', file: 'media/a.mp3', length: 9000 }] }), [{ add: { id: 'song', type: 'sound', src: 'song', at: 500, skip: 1000, length: 4000, fadeIn: 300, fadeOut: 800, gain: [[0, -20], [3000, 0, 'linear']] } }, { add: { id: 'boom', type: 'sound', make: 'impact', at: 0 } }]).film;
  const cut = applyEdits(film, [{ split: 'song', at: 1500, as: 'rest' }]).film;
  const [first, second] = [layer(cut, 'song'), layer(cut, 'rest')];
  assert.deepEqual([first.fadeIn, first.fadeOut, first.length, second.fadeIn, second.fadeOut, second.at, second.length, second.skip], [300, undefined, 1500, undefined, 800, 2000, 2500, 2500]);
  assert.throws(() => applyEdits(film, [{ split: 'boom', at: 300 }]), /always plays from its beginning, so it cannot be split/);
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

test('a step is taken back as far as the layers of today allow it', () => {
  const step = (film: Film, ...edits: object[]) => { const next = applyEdits(film, edits).film; return { next, back: reversed(differences(film, next)), again: differences(film, next) }; };
  const media: Film['media'] = [{ id: 'talk', kind: 'video', file: 'media/a.mp4', width: 1920, height: 1080, length: 9000, fps: 30 }];
  const film = applyEdits(newFilm('steps', { length: 6000, media }), [{ clip: { id: 'room', type: 'group', layers: [{ id: 'chair', type: 'shape' }] }, length: 2000 }]).film;
  // The room lost its chair, and then became a clip of its own: there is no room for the chair any more.
  const empty = step(film, { remove: 'chair' });
  const clip = step(empty.next, { clip: 'talk', instead: 'room' });
  assert.equal(layer(clip.next, 'room').type, 'video');
  const chair = applyChanges(clip.next, empty.back);
  assert.deepEqual([chair.clashes, 'layers' in layer(chair.film, 'room')], [['chair, because room is no group any more'], false]);
  // It is a room again, somebody puts a lamp in it, and the clip cannot come back over the lamp.
  const lamp = step(applyChanges(clip.next, clip.back).film, { add: { id: 'lamp', type: 'shape' }, in: 'room' });
  const over = applyChanges(lamp.next, clip.again);
  assert.deepEqual([over.clashes, layer(over.film, 'room').type, layer(over.film, 'room').src, layer(over.film, 'room').layers!.map((l) => l.id)], [['room, because lamp lies in it'], 'group', undefined, ['lamp']]);
  assert.ok(equal(readFilm(JSON.parse(JSON.stringify(over.film))), over.film));
});

test('a group that is left with sound alone gives up its blur, and one that gets a picture its echo', () => {
  const film = applyEdits(newFilm('mixed'), [{ add: { id: 'scene', type: 'group', effects: [{ type: 'blur' }], layers: [{ id: 'box', type: 'shape' }, { id: 'hit', type: 'sound', make: 'impact' }] } }, { add: { id: 'noise', type: 'group', effects: [{ type: 'echo' }, { type: 'eq' }], layers: [{ id: 'tick', type: 'sound', make: 'tick' }] } }]).film;
  const quiet = applyEdits(film, [{ remove: 'box' }]);
  assert.deepEqual([layer(quiet.film, 'scene').effects, quiet.notes], [undefined, ['scene holds only sound now, so its blur went']]);
  assert.ok(equal(applyChanges(quiet.film, reversed(differences(film, quiet.film))).film, film));
  assert.equal(layer(applyEdits(film, [{ remove: 'box' }, { add: { type: 'text', text: 'Hi' }, in: 'scene' }]).film, 'scene').effects!.length, 1); // between two edits it may be without a picture
  const seen = applyEdits(film, [{ add: { type: 'text', text: 'Hi' }, in: 'noise' }]);
  assert.deepEqual([layer(seen.film, 'noise').effects, seen.notes], [undefined, ['noise holds a picture now, so its echo and eq went. Put them on the sounds in it, or on a group with nothing but sound']]);
});

test('drawings are shown again by their number, also when they come in any order', () => {
  const svg = (n: number) => `<svg viewBox="0 0 10 10"><path d="M0 0L10 ${n}"/></svg>`;
  const { film } = applyEdits(newFilm('cels'), [{ add: { id: 'bird', type: 'cels', cels: [{ at: 200, svg: svg(2) }, { at: 300, use: 0 }, { at: 0, svg: svg(1) }] } }]);
  assert.deepEqual(layer(film, 'bird').cels, [{ at: 0, svg: svg(1) }, { at: 200, svg: svg(2) }, { at: 300, use: 1 }]);
  assert.throws(() => applyEdits(film, [{ set: 'bird', cels: [{ at: 0, svg: svg(1) }, { at: 100, use: 400 }] }]), /counted from 0, so here from 0 to 1; it is not a time\. 400 is not among them/);
});

test('the camera follows what travels along a path, and one path serves several layers', () => {
  const { film } = applyEdits(newFilm('train', { length: 6000 }), [
    { film: { values: { route: 'M0 0 L 400 0 L 400 300' } } },
    { add: { id: 'map', type: 'group', x: 50, layers: [{ id: 'line', type: 'shape', path: '$route', stroke: '#fff' }, { id: 'train', type: 'shape', width: 20, height: 20, along: '$route', progress: [[0, 0], [2000, 1, 'linear']] }] } },
    { move: 'follow', layer: 'train', stiff: 4, x: 80 },
  ]);
  const scene = new Scene(film), camera = scene.places.get('camera')!;
  assert.equal(scene.valueAt(scene.places.get('train')!, 'cx', 1000), 350);
  assert.ok(Math.abs((scene.valueAt(camera, 'x', 5000) as number) - 530) < 1 && Math.abs((scene.valueAt(camera, 'y', 5000) as number) - 300) < 1);
  assert.equal(scene.problems.size, 0);
  assert.throws(() => applyEdits(film, [{ move: 'follow' }]), /needs "layer"/);
  // From a moment on, it leaves what it did before.
  const later = new Scene(applyEdits(film, [{ set: 'camera', x: 7, y: 7 }, { move: 'follow', layer: 'train', at: 3000 }]).film);
  assert.deepEqual([later.valueAt(later.places.get('camera')!, 'x', 2900), Math.round(later.valueAt(later.places.get('camera')!, 'x', 5900) as number)], [7, 450]);
});

test('names from CSS that mean the same are understood, and those that mean something else are not', () => {
  const { film, notes } = applyEdits(newFilm('css'), [
    { add: { id: 'room', type: 'group', layers: [{ id: 'a', type: 'text', text: 'Hello', fontSize: 60, color: '#ff0000', lineHeight: 1.2 }] } },
    { set: 'a', fontWeight: 300, units: [{ by: 'letter', step: 20, from: { opacity: 0 } }] },
  ]);
  const { size, fill, leading, weight, units, fontSize } = layer(film, 'a');
  assert.deepEqual([size, fill, leading, weight, units![0]!.by, fontSize], [60, '#ff0000', 1.2, 300, 'glyph', undefined]);
  assert.deepEqual(notes.filter((n) => n.includes('understood')).map((n) => n.split(' ')[0]), ['fontSize', 'color', 'lineHeight', 'fontWeight']);
  for (const [properties, why] of [[{ lineHeight: 60 }, /Here it is called "leading"/], [{ letterSpacing: 2 }, /Here it is called "tracking"/], [{ fontSize: 50, size: 40 }, /Here it is called "size"/], [{ duration: 1 }, /has no "duration"/]] as const) assert.throws(() => applyEdits(film, [{ set: 'a', ...properties }]), why);
  assert.throws(() => applyEdits(film, [{ set: 'a', text: [{ replace: 'x', to: 'y' }] }]), /Several at once are a list of these/);
});

test('a path can have rules for numbers, and they go along when layers are renamed, moved or cut', () => {
  const pathAt = (film: Film, id: string, T: number) => { const scene = new Scene(film); return pathBounds(scene.valueAt(scene.places.get(id)!, 'path', T) as Path); };
  const box = (id: string, more: Partial<Layer>): Layer => ({ id, type: 'shape', width: 20, height: 20, ...more });
  let { film } = applyEdits(newFilm('rope'), [{ add: [box('a', { x: { keys: [{ t: 0, v: -200 }, { t: 1000, v: 100 }] } }), box('b', { x: 200, y: 50 }), { id: 'rope', type: 'shape', stroke: '#fff', path: 'M {a.cx} {a.cy} L {b.cx} {b.cy}' }] }]);
  assert.deepEqual([pathAt(film, 'rope', 0), pathAt(film, 'rope', 1000)], [[-200, 0, 200, 50], [100, 0, 200, 50]]);
  ({ film } = applyEdits(film, [{ rename: 'a', to: 'ball' }]));
  assert.equal(layer(film, 'rope').path, 'M {ball.cx} {ball.cy} L {b.cx} {b.cy}');
  ({ film } = applyEdits(newFilm('cut'), [{ clip: { id: 'grow', type: 'shape', path: 'M 0 0 L {t * 100} 0', length: 2000 }, on: 'V1', at: 0 }, { split: 'grow', at: 1000 }]));
  assert.deepEqual([pathAt(film, 'grow', 500)[2], pathAt(film, 'grow2', 1500)[2]], [50, 150], 'the second half goes on where the first one ends');
  for (const [path, why] of [['M 0 0 L {foo(1)} 0', /no function foo/], ['M 0 0 L {nothing} 0', /"nothing" is not known/], ['hello {t}', /not an SVG path/], [[[0, 'M0 0 L{t} 0'], [100, 'M0 0 L9 0']], /has no keys/]] as const) assert.throws(() => applyEdits(film, [{ add: { id: 'x', type: 'shape', path } }]), why);
});

test('with "morph": "bend" a line keeps its length while it curls up, and closed outlines stay closed', () => {
  const ring = 'M0 -95.49 A95.49 95.49 0 1 0 0 95.49 A95.49 95.49 0 1 0 0 -95.49';
  const longs = (morph: string, from: string, to: string) => {
    const scene = new Scene(applyEdits(newFilm('bend'), [{ add: { id: 'line', type: 'shape', morph, path: [[0, from], [1000, to, 'linear']] } }]).film);
    return [0, 200, 500, 800, 1000].map((T) => { const path = scene.valueAt(scene.places.get('line')!, 'path', T) as Path; return { long: Math.round(rulerOf(path).length), box: pathBounds(path).map(Math.round), gap: Math.max(...path.map(({ pts }) => Math.hypot(pts.at(-2)! - pts[0]!, pts.at(-1)! - pts[1]!))) }; });
  };
  const [bent, straight] = [longs('bend', 'M-300 0 L300 0', ring), longs('straight', 'M-300 0 L300 0', ring)];
  assert.ok(bent.every(({ long }) => Math.abs(long - 600) < 8), JSON.stringify(bent));
  assert.ok(straight[2]!.long < 420);
  assert.deepEqual([bent[0]!.box, bent[4]!.box], [[-300, 0, 300, 0], [-95, -95, 95, 95]]);
  // A line of two parts that join does not tear.
  const parts = new Scene(applyEdits(newFilm('parts'), [{ add: { id: 'line', type: 'shape', morph: 'bend', path: [[0, 'M-300 0 L0 0 M0 0 L300 0'], [1000, 'M0 -95 A95 95 0 0 0 0 95 M0 95 A95 95 0 0 0 0 -95', 'linear']] } }]).film);
  const [one, two] = parts.valueAt(parts.places.get('line')!, 'path', 430) as Path;
  assert.ok(Math.hypot(one!.pts.at(-2)! - two!.pts[0]!, one!.pts.at(-1)! - two!.pts[1]!) < 0.01);
  assert.ok(longs('bend', 'M-50 -50 H50 V50 H-50 Z', 'M0 -80 L70 50 L-70 50 Z').every(({ gap }) => gap < 0.01));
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
  const begins = (f: Film, id: string) => { const scene = new Scene(f); return scene.filmTime(scene.places.get(id)!, 0); };
  assert.deepEqual([layer(cut, 'g').at, begins(cut, 'kid'), layer(cut, 'g').length], [700, begins(film, 'kid'), undefined], 'what is inside stays, and an open end stays open');
  assert.equal(begins(applyEdits(cut, [{ trim: 'g', from: 300 }]).film, 'kid'), 600, 'even when the start goes back to before it was');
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

test('what lies in a page takes part in every step, forwards and back', () => {
  const steps: Edit[][] = [
    [{ add: { id: 'site', type: 'web', html: '<p>x</p>', layers: [{ id: 'a', type: 'act', on: 'p', at: 500 }, { id: 'e', type: 'element', select: 'p', layers: [{ id: 't', type: 'text', text: 'hi' }] }] } }],
    [{ add: { id: 'b', type: 'act', do: 'hover', on: 'p', at: 900 }, in: 'site' }],
    [{ remove: 't' }], [{ set: 'a', at: 600 }], [{ remove: ['a', 'b', 'e'] }], [{ add: { id: 'c', type: 'act', on: 'p' }, in: 'site' }], [{ set: 'site', x: 5 }], [{ remove: 'site' }],
  ];
  /** An empty list of layers in a page is as good as none. */
  const plain = (layers: Layer[]): unknown[] => layers.map((l) => ({ ...l, layers: l.layers?.length ? plain(l.layers) : undefined }));
  let film = newFilm('Page', {});
  for (const edits of steps) {
    const next = applyEdits(film, edits).film;
    for (const [from, to] of [[film, next], [next, film]] as const) {
      const { film: made, clashes } = applyChanges(from, differences(from, to));
      assert.deepEqual([plain(made.layers), clashes], [plain(to.layers), []], JSON.stringify(edits));
    }
    film = next;
  }
});
