import assert from 'node:assert/strict';
import { test } from 'node:test';
import './own-cache.ts';
import { checkClips } from '../src/film/check-clips.ts';
import { applyEdits } from '../src/film/edit.ts';
import { happenings } from '../src/film/events.ts';
import { newFilm, skipOf, walk, type Film, type Layer } from '../src/film/format.ts';
import { outline } from '../src/film/outline.ts';
import { contentAt, coverOf, roomOf, speedAt, whenAt, whileIn } from '../src/film/pace.ts';
import { Scene, type Drawn } from '../src/film/scene.ts';
import { endOf, outOfStep, startOf } from '../src/film/tracks.ts';

const media: Film['media'] = [
  { id: 'run', kind: 'video', file: 'media/a.mp4', width: 1920, height: 1080, length: 20_000, fps: 30, sound: true },
  { id: 'mute', kind: 'video', file: 'media/b.mp4', width: 1920, height: 1080, length: 8000, fps: 30, sound: false },
];
const run = (film: Film, ...edits: object[]): Film => applyEdits(film, edits).film;
const at = (film: Film, id: string): Layer => { for (const { layer } of walk(film.layers)) if (layer.id === id) return layer; throw new Error(`no ${id}`); };
const track = (film: Film, id: string): string => (at(film, id).layers ?? []).map((l) => `${l.id} ${startOf(l)}-${endOf(l)}${l.skip ? ` from ${skipOf(l)}` : ''}${typeof l.speed === 'number' ? ` x${l.speed}` : l.speed ? ' ramp' : ''}`).join(', ');
const near = (a: number, b: number, by = 0.01, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b}`);
/** run 0-4 from 2, mute 4-6 from 1, run2 6-9 from 10 */
const three = () => run(newFilm('Speed', { media }), { clip: 'run', from: 2000, to: 6000 }, { clip: 'mute', from: 1000, to: 3000 }, { clip: 'run', from: 10_000, to: 13_000 });
/** Which moment of its file a clip shows at a film time. */
const shows = (film: Film, id: string, T: number): number => { const all = (list: Drawn[]): Drawn[] => list.flatMap((n) => [n, ...all(n.children ?? [])]); const node = all(new Scene(film).frame({ T, F: T })).find((n) => n.id === id); assert.ok(node, `${id} is not seen at ${T}`); return node.inner; };

const layer = (speed: unknown, skip = 0): Layer => ({ id: 'a', type: 'video', skip, speed, length: 4000 });
const ramp = (...keys: Array<[number, number, string?]>) => ({ keys: keys.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });

test('the way through the content is the speed added up', () => {
  assert.equal(contentAt(layer(2, 100), 500), 1100);
  assert.equal(contentAt(layer(-1, 3000), 500), 2500);
  assert.equal(contentAt(layer(0, 700), 500), 700);
  const up = layer(ramp([0, 1], [1000, 3, 'linear']), 500);
  near(contentAt(up, 1000), 500 + 2000);
  near(contentAt(up, 500), 500 + 750);
  near(contentAt(up, 2000), 2500 + 3000);
  near(contentAt(up, -1000), -500);
  near(contentAt(layer(ramp([0, 1], [1000, 4, 'hold'])), 2000), 1000 + 4000);
  near(contentAt(layer(ramp([1000, 1], [2000, 3, 'smooth'])), 2000), 1000 + 2000, 0.05);
  assert.equal(speedAt(up, 5000), 3);
});

test('a moment of the content is found again, and what is reached, and how long it lasts', () => {
  const up = layer(ramp([0, 1], [1000, 3, 'linear']));
  near(whenAt(up, 750)!, 500);
  near(whenAt(up, 5000)!, 2000);
  assert.equal(whenAt(layer(0), 300), null);
  const there = layer(ramp([0, 1], [2000, -1, 'linear']));
  near(coverOf(there, 0, 2000)[1], 500);
  near(whenAt(there, 375)!, 500);
  assert.equal(whenAt(there, 800, 0, 2000), null);
  const [a, b] = whileIn(there, [375, 1000], 0, 2000)!;
  near(a, 500); near(b, 1500);
  assert.deepEqual(roomOf(layer(2, 1000), 5000), { before: 500, after: 2000 });
  assert.deepEqual(roomOf(layer(-1, 1000), 5000), { before: 4000, after: 1000 });
  assert.deepEqual(roomOf(layer(0, 1000), 5000), { before: Infinity, after: Infinity });
  near(roomOf(up, 5000).after, 2000, 0.01);
});

test('a faster clip shows the same in less time, with its sound, and leaves a gap or closes it', () => {
  const film = three();
  const fast = run(film, { speed: 'run', by: 2 });
  assert.equal(track(fast, 'V1'), 'run 0-2000 from 2000 x2, mute 4000-6000 from 1000, run2 6000-9000 from 10000');
  assert.equal(track(fast, 'A1'), 'run_sound 0-2000 from 2000 x2, run2_sound 6000-9000 from 10000');
  const closed = run(film, { speed: 'run', by: 2, ripple: true });
  assert.equal(track(closed, 'V1'), 'run 0-2000 from 2000 x2, mute 2000-4000 from 1000, run2 4000-7000 from 10000');
  assert.equal(track(closed, 'A1'), 'run_sound 0-2000 from 2000 x2, run2_sound 4000-7000 from 10000');
  assert.equal(closed.length, 7000);
  assert.equal(outOfStep(closed).size, 0);
  const slow = applyEdits(film, [{ speed: 'run', by: 0.5 }]);
  assert.equal(track(slow.film, 'V1').split(', ')[0], 'run 0-4000 from 2000 x0.5');
  assert.match(slow.notes.join(), /only room for 4000/);
  assert.equal(track(run(film, { speed: 'run', by: 0.5, ripple: true }), 'V1'), 'run 0-8000 from 2000 x0.5, mute 8000-10000 from 1000, run2 10000-13000 from 10000');
  assert.equal(track(run(closed, { speed: 'run', by: 1, ripple: true }), 'V1'), track(film, 'V1'));
  assert.equal(track(run(film, { speed: 'mute', length: 1000, ripple: true }), 'V1'), 'run 0-4000 from 2000, mute 4000-5000 from 1000 x2, run2 5000-8000 from 10000');
  assert.equal(track(run(film, { speed: 'run', by: 2, alone: true }), 'A1'), track(film, 'A1'));
});

test('backwards begins with the last picture and ends with the first', () => {
  const film = run(three(), { speed: 'run', reverse: true });
  assert.equal(track(film, 'V1').split(', ')[0], 'run 0-4000 from 6000 x-1');
  near(shows(film, 'run', 0), 6000 - 1000 / 30, 0.01);
  near(shows(film, 'run', 4000 - 1000 / 30), 2000, 0.01);
  assert.equal(outOfStep(film).size, 0);
  assert.equal(track(run(film, { speed: 'run', reverse: false }), 'V1'), track(three(), 'V1'));
});

test('a clip that is cut goes on as before at any speed', () => {
  for (const speed of [{ by: 2 }, { reverse: true }, { keys: [[0, 0.5], [1500, 3, 'smooth']] }, { keys: [[0, 1], [1000, -1, 'power2.inOut'], [2000, 2, 'linear']], length: 3000 }]) {
    const whole = run(three(), { speed: 'run', ...speed });
    const cut = run(whole, { split: 'run', T: 900, as: 'later' });
    for (const T of [0, 500, 1000, 1500, 1900]) if (T < endOf(at(whole, 'run'))) near(shows(cut, T < 900 ? 'run' : 'later', T), shows(whole, 'run', T), 1, `${JSON.stringify(speed)} at ${T}`);
    assert.equal(outOfStep(cut).size, 0);
    const trimmed = run(whole, { trim: 'run', from: 600 });
    near(shows(trimmed, 'run', 1200), shows(whole, 'run', 1200), 0.5);
  }
});

test('a clip cannot go on after its file has ended, nor begin before it', () => {
  const film = run(three(), { speed: 'run2', by: 4 }); // 3 s in 750 ms
  assert.throws(() => run(film, { trim: 'run2', from: 1000 }), /at most 2500 ms earlier/);
  assert.equal(track(run(film, { trim: 'run2', to: 6000 + 2500 }), 'V1').split(', ')[2], 'run2 6000-8500 from 10000 x4');
  assert.throws(() => run(film, { trim: 'run2', to: 9000 }), /can end/);
  assert.equal(track(run(film, { slip: 'run2', by: -1000 }), 'V1').split(', ')[2], 'run2 6000-6766.667 from 9000 x4');
});

test('the picture stands still for a while, and the sound waits with it', () => {
  const film = run(three(), { freeze: 'run', T: 1000, length: 500 });
  assert.equal(track(film, 'V1'), 'run 0-1000 from 2000, run_still 1000-1500 from 3016.667 x0, run2 1500-4500 from 3000, mute 4500-6500 from 1000, run3 6500-9500 from 10000'.replace('run2 1500', 'run3 1500').replace('run3 6500', 'run2 6500'));
  assert.equal(track(film, 'A1').split(', ').length, 3);
  assert.equal(film.length, 9500);
  const rest = run(three(), { freeze: 'run', T: 1000 });
  assert.equal(track(rest, 'V1').split(', ').slice(0, 2).join(), 'run 0-1000 from 2000,run_still 1000-4000 from 3016.667 x0');
});

test('speed takes numbers and keys, and says so', () => {
  assert.throws(() => run(three(), { set: 'run', speed: { expr: 't' } }), /cannot follow a rule/);
  assert.throws(() => run(three(), { speed: 'run', keys: [[0, 1], [500, 2, 'spring(0.5)']] }), /cannot swing/);
  assert.throws(() => run(three(), { set: 'run', speed: 2, clock: 100 }), /a clock and a speed/);
  assert.throws(() => run(three(), { speed: 'V1', by: 2 }), /is a track/);
  assert.throws(() => run(three(), { set: 'V1', speed: 2 }), /has no speed/);
  assert.equal(track(run(newFilm('n', { media }), { clip: 'run', from: 1000, to: 5000, speed: -2 }), 'V1'), 'run 0-2000 from 5000 x-2');
});

test('times inside a compound clip that plays faster are found', () => {
  const film = run(three(), { group: ['run', 'mute', 'run2'], as: 'scene' }, { speed: 'scene', by: 2 });
  assert.equal(track(film, 'V1'), 'scene 0-4500 x2');
  near(shows(film, 'mute', 2500), 2000, 0.01);
  const cut = run(film, { split: 'mute', T: 2500 });
  assert.equal(track(cut, 'scene_V1').split(', ').slice(1, 3).join(), 'mute 4000-5000 from 1000,mute2 5000-6000 from 2000');
  assert.throws(() => run(film, { ungroup: 'scene' }), /plays at another speed/);
});

test('what is told about a film counts with the speed of its clips', () => {
  const film = run(three(), { group: ['run', 'mute', 'run2'], as: 'scene' }, { set: 'mute', x: [[0, 0], [1000, 300]] }, { speed: 'scene', by: 2 });
  const lines = outline(film).map((l) => l.trim());
  assert.ok(lines.includes('scene  clips in one, with 2 tracks, at 2×  0–4500'), lines.join('\n'));
  assert.ok(lines.some((l) => /^mute {2}video mute from 1000 .*2000–3000/.test(l) && l.includes('x (2 keys, 2000 to 2500)')), lines.join('\n'));
  assert.deepEqual(happenings(film).filter((h) => h.layer === 'mute').map((h) => `${h.kind} ${h.T}`), ['enters 2000', 'departs 2000', 'lands 2500', 'leaves 3000']);
  const back = run(film, { speed: 'scene', reverse: true });
  assert.ok(outline(back).some((l) => /mute .*1500–2500/.test(l)), outline(back).join('\n'));
  assert.ok(outline(run(three(), { speed: 'run', keys: [[0, 1], [1000, 3]] })).some((l) => l.includes('moving: speed (2 keys, 0 to 1000)')));
});

test('the check sees cuts, holes and the ends of files as they are at this speed', () => {
  const rules = (film: Film) => checkClips(film).map((f) => `${f.rule} ${Math.round(f.at ?? 0)}`);
  // The same shot twice jumps, and one that only goes on faster does not.
  const film = run(newFilm('Cuts', { media }), { clip: 'run', from: 0, to: 2000 }, { clip: 'run', from: 4000, to: 6000 });
  assert.deepEqual(rules(film), ['jump cut 2000']);
  const cut = run(newFilm('Cuts', { media }), { clip: 'run', from: 0, to: 4000 }, { split: 'run', T: 2000 }, { speed: 'run2', by: 2 });
  assert.deepEqual(rules(cut), []);
  // Too long for its file.
  const long = run(newFilm('Long', { media, length: 6000 }), { add: { id: 'free', type: 'video', src: 'mute', skip: 2000, speed: 2, length: 6000 } });
  assert.deepEqual(rules(long), ['runs out 3000']);
  assert.deepEqual(rules(run(long, { set: 'free', speed: 0 })), []);
});
