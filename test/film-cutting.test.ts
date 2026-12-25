import assert from 'node:assert/strict';
import { test } from 'node:test';
import './own-cache.ts';
import { checkClips } from '../src/film/check-clips.ts';
import { faultsIn } from '../src/film/check-value.ts';
import { applyEdits, EditError } from '../src/film/edit.ts';
import { isTrack, newFilm, skipOf, usersOf, walk, type Film, type Layer } from '../src/film/format.ts';
import { applyChanges, describe, differences, equal, reversed } from '../src/film/history.ts';
import { clipsAround, outline } from '../src/film/outline.ts';
import { readFilm, rescueFilm } from '../src/film/project.ts';
import { Scene } from '../src/film/scene.ts';
import { clipsEnd, endOf, onGrid, outOfStep, settled, startOf } from '../src/film/tracks.ts';

const media: Film['media'] = [
  { id: 'interview', kind: 'video', file: 'media/a.mp4', width: 1920, height: 1080, length: 60_000, fps: 30, sound: true },
  { id: 'street', kind: 'video', file: 'media/b.mp4', width: 3840, height: 2160, length: 12_345, fps: 25, sound: true },
  { id: 'hands', kind: 'video', file: 'media/c.mp4', width: 1920, height: 1080, length: 8000, fps: 30, sound: false },
  { id: 'photo', kind: 'image', file: 'media/d.jpg', width: 4000, height: 3000 },
  { id: 'logo', kind: 'image', file: 'media/e.png', width: 400, height: 200, alpha: true },
  { id: 'song', kind: 'sound', file: 'media/f.mp3', length: 95_000 },
  { id: 'voice', kind: 'sound', file: 'media/g.wav', length: 6000 },
];
const empty = (more: Partial<Film> = {}): Film => newFilm('Cut', { media, ...more });
const run = (film: Film, ...edits: object[]): Film => applyEdits(film, edits).film;
const at = (film: Film, id: string): Layer => { for (const { layer } of walk(film.layers)) if (layer.id === id) return layer; throw new Error(`no ${id}`); };
/** A track in short: interview 0-4000 from 10000. */
const track = (film: Film, id: string): string => (at(film, id).layers ?? []).map((l) => `${l.id} ${startOf(l)}-${endOf(l)}${l.skip ? ` from ${skipOf(l)}` : ''}`).join(', ');

/** Three pieces with their sound, 10 s in all. */
const three = () => run(empty(), { clip: 'interview', from: '10s', to: '14s' }, { clip: 'street', from: 2000, to: 5000 }, { clip: 'interview', from: '30s', to: '33s' });

test('pieces of footage follow one another, each with its sound, and the film is as long as they are', () => {
  const film = three();
  assert.equal(track(film, 'V1'), 'interview 0-4000 from 10000, street 4000-7000 from 2000, interview2 7000-10000 from 30000');
  assert.equal(track(film, 'A1'), 'interview_sound 0-4000 from 10000, street_sound 4000-7000 from 2000, interview2_sound 7000-10000 from 30000');
  assert.equal(film.length, 10_000);
  assert.equal(at(film, 'street').link, at(film, 'street_sound').link);
  assert.deepEqual([at(film, 'street').width, at(film, 'street').fit], [1920, 'contain'], 'larger footage is fitted into the frame');
  assert.equal(at(film, 'interview').width, undefined, 'footage of the right size needs nothing');
});

test('a clip goes where it is told: in between, over, above or at the end', () => {
  const film = three();
  assert.throws(() => run(film, { clip: 'hands', at: 1000, to: 1000 }), /V1 is taken from 0 ms on by interview. Say what to do with "how"/);
  const between = run(film, { clip: 'hands', to: 1000, at: 5000, how: 'insert' });
  assert.equal(track(between, 'V1'), 'interview 0-4000 from 10000, street 4000-5000 from 2000, hands 5000-6000, street2 6000-8000 from 3000, interview2 8000-11000 from 30000');
  assert.equal(track(between, 'A1'), 'interview_sound 0-4000 from 10000, street_sound 4000-5000 from 2000, street_sound2 6000-8000 from 3000, interview2_sound 8000-11000 from 30000', 'sound makes room as well');
  assert.equal(between.length, 11_000);
  assert.equal(track(run(film, { clip: 'hands', to: 1000, at: 5000, how: 'overwrite' }), 'V1'), 'interview 0-4000 from 10000, street 4000-5000 from 2000, hands 5000-6000, street2 6000-7000 from 4000, interview2 7000-10000 from 30000');
  const above = run(film, { clip: 'hands', to: 1000, at: 5000, how: 'top' });
  assert.deepEqual([track(above, 'V2'), track(above, 'V1')], ['hands 5000-6000', track(film, 'V1')]);
  assert.deepEqual(above.layers.map((l) => l.id), ['V1', 'V2', 'A1']);
  assert.equal(track(run(film, { clip: ['photo', 'logo'], length: 500 }), 'V1').split(', ').slice(3).join(), 'photo 10000-10500,logo 10500-11000');
  // Only the picture, only the sound, and a title as a clip.
  assert.equal(track(run(film, { clip: 'street', to: 1000, sound: false }), 'A1'), track(film, 'A1'));
  assert.equal(track(run(film, { clip: 'street', to: 1000, sound: 'only', at: 10_000 }), 'A1'), `${track(film, 'A1')}, street2 10000-11000`);
  assert.equal(track(run(film, { clip: { type: 'text', text: 'The end' }, length: 2000 }), 'V1').split(', ').at(-1), 'the_end 10000-12000');
});

test('a film with nothing in it takes the length of its first clips, unless it was told how long it is', () => {
  assert.equal(run(empty(), { clip: 'hands' }).length, 8000);
  assert.equal(run(empty({ length: 20_000 }), { clip: 'hands' }).length, 20_000);
  const { film, notes } = applyEdits(empty(), [{ film: { length: 5000 } }, { clip: 'hands' }]);
  assert.equal(film.length, 5000);
  assert.match(notes.join(), /go on until 8000 ms, but the film ends at 5000/);
  assert.equal(run(empty({ length: 5000 }), { clip: 'hands' }).length, 8000, 'it grows when clips go on past its end');
});

test('music gets a track that stays as it is while the pictures are cut', () => {
  const film = run(three(), { clip: 'song', gain: -12 }, { clip: 'voice', at: 1000, role: 'voice' });
  assert.deepEqual([at(film, 'A2').steady, at(film, 'song').gain, at(film, 'A3').steady, at(film, 'voice').role], [true, -12, undefined, 'voice']);
  const shorter = run(film, { cut: [2000, 3000] });
  assert.equal(track(shorter, 'A2'), 'song 0-95000');
  assert.equal(track(shorter, 'A3'), 'voice 1000-2000, voice2 2000-6000 from 2000');
  assert.equal(shorter.length, 9000);
});

test('trimming with ripple keeps everything after it close, with titles and markers', () => {
  const film = run(three(), { add: { id: 'title', type: 'text', text: 'Hi', at: 8000, length: 1500 } }, { add: { id: 'bug', type: 'text', text: 'Live' } }, { mark: 'drop', at: 7000 }, { mark: 'one', at: 7500, kind: 'beat' });
  const tight = run(film, { trim: 'interview', to: 3000, ripple: true });
  assert.equal(track(tight, 'V1'), 'interview 0-3000 from 10000, street 3000-6000 from 2000, interview2 6000-9000 from 30000');
  assert.equal(track(tight, 'A1'), 'interview_sound 0-3000 from 10000, street_sound 3000-6000 from 2000, interview2_sound 6000-9000 from 30000');
  assert.deepEqual([at(tight, 'title').at, at(tight, 'bug').at, tight.length], [7000, undefined, 9000]);
  assert.deepEqual(tight.markers!.map((m) => `${m.name} ${m.at}`), ['drop 6000', 'one 7500'], 'beats belong to the music');
  assert.equal(track(run(film, { trim: 'street', from: 4500, ripple: true }), 'V1'), 'interview 0-4000 from 10000, street 4000-6500 from 2500, interview2 6500-9500 from 30000');
  assert.equal(track(run(film, { trim: 'street', to: 8000, ripple: true }), 'V1'), 'interview 0-4000 from 10000, street 4000-8000 from 2000, interview2 8000-11000 from 30000');
  assert.equal(track(run(film, { trim: 'street', from: 5000 }), 'V1'), 'interview 0-4000 from 10000, street 5000-7000 from 3000, interview2 7000-10000 from 30000', 'without it, a gap stays');
  assert.throws(() => run(film, { trim: 'street', from: 1000, ripple: true }), /street can start at most 2000 ms earlier: there is nothing more of street/);
  assert.throws(() => run(film, { trim: 'title', to: 9000, ripple: true }), /"ripple" is for clips on tracks, and title is on none/);
});

test('sound that begins before its picture stays in step through every kind of cut', () => {
  const film = run(three(), { trim: 'interview_sound', to: 3500, alone: true }, { trim: 'street_sound', from: 3500, alone: true });
  assert.equal(track(film, 'A1'), 'interview_sound 0-3500 from 10000, street_sound 3500-7000 from 1500, interview2_sound 7000-10000 from 30000');
  for (const edit of [{ trim: 'interview', to: 3000, ripple: true }, { trim: 'street', to: 8000, ripple: true }, { remove: 'interview', ripple: true }, { remove: 'street', ripple: true }, { roll: 'street', by: 300 }, { slide: 'street', by: -400 }, { slip: 'street', by: 100 }, { shift: 'street', by: 200, ripple: true }, { copy: 'street' }, { copy: 'street', at: 12_000 }, { order: 'street', before: 'interview' }, { split: 'street', T: 5000 }, { cut: [3800, 4200] }, { clip: 'photo', at: 3800, length: 700, how: 'insert' }, { group: ['street'], as: 'scene' }]) {
    const next = run(film, edit);
    assert.deepEqual([...outOfStep(next)], [], JSON.stringify(edit));
  }
  assert.equal(track(run(film, { trim: 'interview', to: 3000, ripple: true }), 'A1'), 'interview_sound 0-2500 from 10000, street_sound 2500-6000 from 1500, interview2_sound 6000-9000 from 30000');
  assert.equal(track(run(film, { copy: 'street' }), 'A1'), 'interview_sound 0-3500 from 10000, street_sound 3500-7000 from 1500, street_sound2 7000-10000 from 2000, interview2_sound 10000-13000 from 30000');
  const { notes } = applyEdits(film, [{ set: 'street_sound', at: 3400 }, { trim: 'interview_sound', to: 3400, alone: true }]);
  assert.match(notes.join(), /street_sound is now out of step: it is heard 100 ms before its picture/);
});

test('roll, slip and slide leave the rest of the film where it is', () => {
  const film = three();
  assert.equal(track(run(film, { roll: 'street', by: 500 }), 'V1'), 'interview 0-4500 from 10000, street 4500-7000 from 2500, interview2 7000-10000 from 30000');
  assert.equal(track(run(film, { roll: 'street', edge: 'end', to: 6500 }), 'A1'), 'interview_sound 0-4000 from 10000, street_sound 4000-6500 from 2000, interview2_sound 6500-10000 from 29500');
  assert.equal(track(run(film, { slip: 'street', by: 1500 }), 'V1'), 'interview 0-4000 from 10000, street 4000-7000 from 3500, interview2 7000-10000 from 30000');
  assert.equal(track(run(film, { slide: 'street', by: -1000 }), 'V1'), 'interview 0-3000 from 10000, street 3000-6000 from 2000, interview2 6000-10000 from 29000');
  assert.throws(() => run(film, { roll: 'street', by: -20_000 }), /can move at most 2000 ms earlier: there is nothing earlier of street/);
  assert.throws(() => run(film, { slip: 'street', by: 9000 }), /street can show at most 7345 ms later: there is no more of street/);
  assert.throws(() => run(film, { slide: 'street', by: 20_000 }), /street can slide at most 2966.667 ms that way: interview2 would be gone/);
  assert.throws(() => run(film, { roll: 'interview', by: 100 }), /There is no cut before interview: no clip touches it there/);
});

test('clips change places, are repeated and closed up', () => {
  const film = three();
  assert.equal(track(run(film, { order: 'interview2', before: 'interview' }), 'V1'), 'interview2 0-3000 from 30000, interview 3000-7000 from 10000, street 7000-10000 from 2000');
  assert.equal(track(run(film, { order: 'interview', after: 'interview2' }), 'A1'), 'street_sound 0-3000 from 2000, interview2_sound 3000-6000 from 30000, interview_sound 6000-10000 from 10000');
  assert.equal(track(run(film, { copy: 'street' }), 'V1'), 'interview 0-4000 from 10000, street 4000-7000 from 2000, street2 7000-10000 from 2000, interview2 10000-13000 from 30000');
  assert.equal(track(run(film, { remove: 'street' }), 'V1'), 'interview 0-4000 from 10000, interview2 7000-10000 from 30000');
  assert.equal(track(run(film, { remove: 'street', ripple: true }), 'A1'), 'interview_sound 0-4000 from 10000, interview2_sound 4000-7000 from 30000');
  const { film: closed, notes } = applyEdits(run(film, { remove: 'street' }), [{ close: true }]);
  assert.equal(track(closed, 'V1'), 'interview 0-4000 from 10000, interview2 4000-7000 from 30000');
  assert.match(notes.join(), /Closed 1 gap, 3000 ms in all/);
  assert.match(applyEdits(film, [{ close: 'V1' }]).notes.join(), /no gap to close/);
  assert.equal(track(run(film, { cut: [3000, 5000], gap: true }), 'V1'), 'interview 0-3000 from 10000, street 5000-7000 from 3000, interview2 7000-10000 from 30000');
});

test('another file takes the place of a clip and keeps what was made for it', () => {
  const film = run(three(), { set: 'street', opacity: [[0, 0], [500, 1]], note: 'the street' });
  const { film: next, notes } = applyEdits(film, [{ clip: 'hands', from: 1000, instead: 'street' }]);
  assert.equal(track(next, 'V1'), 'interview 0-4000 from 10000, street 4000-7000 from 1000, interview2 7000-10000 from 30000');
  assert.deepEqual([at(next, 'street').src, at(next, 'street').note, (at(next, 'street').opacity as { keys: unknown[] }).keys.length], ['hands', 'the street', 2]);
  assert.match(notes.join(), /street_sound, the sound of the clip before, is gone/);
  assert.throws(() => run(film, { clip: 'hands', from: 6000, instead: 'street' }), /hands has only 2000 ms from there, and street lasts 3000/);
  assert.equal(track(run(film, { clip: 'hands', from: 6000, instead: 'street', ripple: true }), 'V1'), 'interview 0-4000 from 10000, street 4000-6000 from 6000, interview2 6000-9000 from 30000');
});

test('clips become one compound clip and come out again as they were', () => {
  const film = three();
  const one = run(film, { group: ['interview', 'street'], as: 'opening', opacity: 0.5 });
  assert.equal(track(one, 'V1'), 'opening 0-7000, interview2 7000-10000 from 30000');
  assert.equal(track(one, 'opening_V1'), 'interview 0-4000 from 10000, street 4000-7000 from 2000');
  assert.equal(track(one, 'opening_A1'), 'interview_sound 0-4000 from 10000, street_sound 4000-7000 from 2000');
  assert.equal(track(one, 'A1'), 'interview2_sound 7000-10000 from 30000');
  // It is trimmed and split like any other clip.
  const cut = run(one, { trim: 'opening', from: 3000, ripple: true }, { split: 'opening', T: 2000, as: 'rest' });
  assert.equal(track(cut, 'V1'), 'opening 0-2000 from 3000, rest 2000-4000 from 5000, interview2 4000-7000 from 30000');
  const out = run(cut, { ungroup: 'opening' });
  assert.equal(track(out, 'V1'), 'interview 0-1000 from 13000, street 1000-2000 from 2000, rest 2000-4000 from 5000, interview2 4000-7000 from 30000');
  assert.throws(() => run(film, { group: ['interview', 'interview2'] }), /street lies between them on V1/);
});

test('clips lie on whole frames, whatever the frame rate', () => {
  for (const fps of [23.976, 24, 25, 29.97, 30, 59.94]) {
    const film = run(empty(), { film: { fps } }, { clip: 'interview', from: 1234, length: 777 }, { clip: 'street', from: 555, to: 3210 }, { clip: 'hands', length: '37f' });
    let end = 0;
    for (const clip of at(film, 'V1').layers!) {
      for (const t of [startOf(clip), endOf(clip)]) assert.ok(Math.abs((t * film.fps) / 1000 - Math.round((t * film.fps) / 1000)) < 1e-3, `${fps}: ${t}`);
      assert.ok(Math.abs(startOf(clip) - end) < 0.002, `${fps}: no gap before ${clip.id}`);
      end = endOf(clip);
    }
    const other = run(film, { film: { fps: 25 } });
    assert.deepEqual(settled(other, newFilm('')).faults, []);
  }
});

test('locked tracks do not follow, and steady ones follow only when they are named', () => {
  const film = run(three(), { add: { id: 'V2', type: 'group', track: 'picture', locked: true, layers: [{ id: 'lower', type: 'text', text: 'Name', at: 8000, length: 1000 }] } }, { clip: 'song' });
  const cut = run(film, { cut: [1000, 2000] });
  assert.deepEqual([startOf(at(cut, 'lower')), track(cut, 'A2')], [8000, 'song 0-95000']);
  assert.equal(track(run(film, { cut: [1000, 2000], on: ['V1', 'A1', 'A2'] }), 'A2'), 'song 0-1000, song2 1000-94000 from 2000');
  assert.equal(track(run(film, { split: 'song', T: 5000 }, { remove: 'song', ripple: true }), 'A2'), 'song2 0-90000 from 5000', 'on its own track a ripple closes up');
});

test('what makes no sense is refused with a way out', () => {
  const film = run(three(), { add: { id: 'title', type: 'text', text: 'Hi', at: 8000, length: 1500 } });
  const refused = (edit: object, why: RegExp) => assert.throws(() => run(film, edit), (e) => e instanceof EditError && why.test(e.message) && e.message.endsWith('Nothing was changed'), JSON.stringify(edit));
  refused({ clip: 'intervew' }, /no file "intervew". Did you mean "interview"/);
  refused({ clip: 'photo', from: 100 }, /photo is a picture, so it has no "from"/);
  refused({ clip: 'hands', from: 9000 }, /hands lasts 8000 ms, so nothing can be taken from 9000 on/);
  refused({ clip: 'hands', how: 'insrt', at: 0 }, /Did you mean "insert"/);
  refused({ clip: 'hands', how: 'insert' }, /needs "at"/);
  refused({ clip: 'hands', on: 'title' }, /title is a text layer, not a track/);
  refused({ clip: { type: 'camera' } }, /A camera cannot be a clip/);
  refused({ set: 'interview', at: 2000 }, /street would lie over interview on V1, from 4000 to 6000 ms/);
  refused({ set: 'V1', length: 500 }, /V1 is a track, which has no length of its own/);
  refused({ set: 'V1', track: 'sound' }, /interview is a video layer, and V1 is a track for sound/);
  refused({ order: 'title', in: 'V1' }, /title would lie over interview2/);
  refused({ order: 'V1', in: 'A1' }, /V1 is a track and cannot go into A1/);
  refused({ shift: 'interview', by: -100 }, /interview would begin 100 ms before the film does/);
  refused({ cut: [5000, 4000] }, /not even one frame/);
  refused({ close: 'title' }, /title is not a track/);
  refused({ split: 'interview', T: 9000 }, /interview runs from 0 to 4000 ms/);
});

test('a layer goes onto a track and keeps its time', () => {
  const film = run(three(), { add: { id: 'title', type: 'text', text: 'Hi', at: 1003, x: 40 } }, { order: 'title', in: 'V2' });
  assert.equal(track(film, 'V2'), 'title 1000-10000', 'it ends with the film, where it ended before');
  assert.equal(track(run(film, { add: { id: 'more', type: 'text', text: 'More', length: 500 }, in: 'V2' }), 'V2'), 'title 1000-10000, more 10000-10500');
  const track2 = run(film, { set: 'V2', at: 500, steady: true });
  assert.deepEqual([at(track2, 'V2').at, startOf(at(track2, 'title'))], [undefined, 1500], 'a track has no time of its own');
});

test('a film with clips over one another in its file is put right and told about', () => {
  const film = three();
  const raw = JSON.parse(JSON.stringify(film)) as Film;
  raw.layers[0]!.layers![1]!.at = 3000;
  assert.throws(() => readFilm(raw), /street would lie over interview/);
  const { film: saved, faults } = rescueFilm(raw);
  assert.equal(track(saved, 'V1'), 'interview 0-4000 from 10000, street 4000-6000 from 3000, interview2 7000-10000 from 30000');
  assert.match(faults.map((f) => f.why).join(), /street would lie over interview on V1, from 3000 to 4000 ms/);
});

test('many clips that move together are told in one line', () => {
  const film = run(empty(), ...Array.from({ length: 8 }, () => ({ clip: 'hands', length: 1000 })));
  assert.deepEqual(describe(differences(film, run(film, { trim: 'hands', to: 500, ripple: true }))), ['film length: 7500', 'hands2, hands3, hands4 and 4 more moved by −500 ms', 'hands: length 500']);
});

test('a clip lands with its cut, or with what arrives in it', () => {
  const film = run(three(), { clip: { type: 'text', text: 'Name', x: [[0, -400], [500, 0, 'hold']] }, as: 'name', length: 2000, at: 1000, how: 'top' }, { mark: 'drop', at: 6000 });
  assert.equal(track(run(film, { land: 'name', on: 'drop' }), 'V2'), 'name 5500-7500', 'its motion ends on the marker');
  assert.equal(track(run(film, { clip: 'hands', length: 1000, at: 2000, how: 'top', on: 'V3' }, { land: 'hands', on: 'drop', early: '2f' }), 'V3'), 'hands 5933.333-6933.333', 'a clip that stands still begins there');
  assert.throws(() => run(film, { land: 'street', on: 'drop' }), /interview2/, 'and there has to be room for it');
});

test('new tracks go where tracks of their kind are, and stay in that order when the film is opened again', () => {
  const film = run(empty(), { add: { id: 'back', type: 'shape', width: 1920, height: 1080 } }, { add: { id: 'dot', type: 'shape', width: 90 } }, { clip: 'interview', length: 2000 }, { clip: 'hands', length: 1000, at: 0, how: 'top' }, { clip: 'song', length: 2000 }, { add: { id: 'title', type: 'text', text: 'Hi' } }, { clip: 'photo', length: 1000, at: 0, how: 'top' });
  const order = (f: Film) => f.layers.map((l) => l.id).join(' ');
  assert.equal(order(film), 'back V1 V2 V3 A1 A2 dot title', 'behind everything but the backdrop');
  assert.equal(order(run(film, { add: { id: 'V4', type: 'group', track: 'picture' } }, { add: { id: 'A3', type: 'group', track: 'sound' } })), 'back V1 V2 V3 V4 A1 A2 A3 dot title', 'also when it is not said where');
  const again = readFilm(JSON.parse(JSON.stringify(film)));
  assert.ok(equal(again, film));
  assert.equal(order(again), order(film));
});

test('a file has a name, words about it and where it comes from, and goes only when nothing needs it', () => {
  const file = (film: Film, id: string) => film.media?.find((m) => m.id === id);
  const film = run(three(), { file: 'interview', name: '  Anna at the window ', about: 'Medium shot. She tells of the first year' }, { file: ['photo', 'logo'], note: 'From the client' });
  assert.deepEqual([file(film, 'interview')!.name, file(film, 'interview')!.about], ['Anna at the window', 'Medium shot. She tells of the first year']);
  assert.deepEqual(['photo', 'logo', 'song'].map((id) => file(film, id)!.source), ['From the client', 'From the client', undefined]);
  assert.deepEqual(file(run(film, { file: 'interview', name: null, about: ' ' }), 'interview'), media[0], 'nothing is left of them');
  assert.deepEqual(describe(differences(three(), run(three(), { file: 'street', name: 'Rain' }))), ['the file street is called Rain']);

  const more = run({ ...three(), media: [...media!, { id: 'warm', kind: 'lut', file: 'media/h.cube' }, { id: 'anton', kind: 'font', file: 'media/i.ttf', family: 'Anton' }] }, { group: ['interview', 'street'], as: 'opening' }, { set: 'interview2', lut: { src: 'warm' } }, { clip: { type: 'text', text: 'Hi', font: 'Anton' }, as: 'title', how: 'top', at: 0 });
  assert.deepEqual(['street', 'warm', 'anton', 'hands'].map((id) => usersOf(more, file(more, id)!)), [['street', 'street_sound'], ['interview2'], ['title'], []], 'however deep the layer is');
  assert.throws(() => run(more, { file: 'street', remove: true }), /street is used by street and street_sound\. Take these layers away first/);
  assert.throws(() => run(more, { file: 'anton', remove: true }), /anton is used by title\. Take this layer away first/);
  assert.equal(file(run(more, { remove: 'title' }, { file: ['anton', 'hands'], remove: true }), 'hands'), undefined);
  assert.throws(() => run(three(), { file: 'intervew', name: 'A' }), /no file "intervew"\. Did you mean "interview"\? It has interview, street/);
  assert.throws(() => run(newFilm('Bare'), { file: 'a', name: 'A' }), /Add it with the media tool first/);
  assert.throws(() => run(three(), { file: 'photo', name: 3 }), /"name" of a file is text, or null to take it away/);
});

test('the check finds what an editor would stumble over', () => {
  const found = (film: Film, more?: Parameters<typeof checkClips>[1]) => checkClips(film, more).map((f) => `${f.level} ${f.rule} ${f.at}${f.until === undefined ? '' : `-${f.until}`} ${f.layers!.join(' ')}`);
  const film = three();
  assert.deepEqual(found(film), [], 'a clean cut has nothing');

  const few = run(film, { trim: 'street', from: 4100 });
  assert.deepEqual(found(few), ['warning gap 4000-4100 V1']);
  assert.match(checkClips(few)[0]!.say, /V1 is empty for 3 frames, so what lies behind flashes up/);
  assert.deepEqual(found(run(few, JSON.parse(checkClips(few)[0]!.fix!.split(' closes it')[0]!))), [], 'what it advises puts it right');
  assert.deepEqual(found(run(few, { clip: 'photo', length: 2000, at: 3000, how: 'top' })), [], 'under another picture nobody sees it');
  assert.deepEqual(found(few, { from: 5000, to: 6000 }), [], 'elsewhere it is not told');

  const hole = run(film, { remove: 'street' });
  assert.deepEqual(found(hole), [], 'a longer hole may be meant');
  assert.deepEqual(found(hole, { flat: [[3900, 7100]] }), ['warning gap 4000-7000 V1'], 'unless there is nothing to see');

  const left = run(film, { split: 'interview', T: 3950, as: 'rest' });
  assert.deepEqual(found(left), ['warning flash frame 3966.667-4000 rest']);
  assert.deepEqual(found(run(left, JSON.parse(/\{.*\}/.exec(checkClips(left)[0]!.fix!)![0]))), []);
  const burst = run(empty(), ...Array.from({ length: 6 }, (_, i) => ({ clip: 'hands', from: i * 1000, length: '2f' })), { clip: 'interview', length: 2000 });
  assert.deepEqual(checkClips(burst).filter((f) => f.rule === 'flash frame').map((f) => [f.level, /^6 clips last three frames or less/.test(f.say)]), [['note', true]], 'many are a burst, and told once');

  const jump = run(film, { split: 'interview', T: 1000, as: 'later' }, { trim: 'later', from: 2000, ripple: true });
  assert.deepEqual(found(jump), ['note jump cut 1000 interview later']);
  assert.deepEqual(found(run(jump, { set: 'later', scale: 1.25 })), [], 'another size is another shot');
  assert.deepEqual(found(run(jump, { clip: 'photo', length: 1000, at: 500, how: 'top' })), [], 'so is a picture over the cut');
  assert.deepEqual(found(run(film, { split: 'interview', T: 1000 })), [], 'a split alone does not jump');

  const slipped = run(film, { slip: 'interview_sound', by: 200, alone: true });
  assert.deepEqual(found(slipped), ['warning out of step 0-4000 interview_sound']);
  assert.match(checkClips(slipped)[0]!.say, /interview_sound is heard 200 ms before the picture it belongs to/);
  assert.deepEqual(found(run(slipped, JSON.parse(/\{.*\}/.exec(checkClips(slipped)[0]!.fix!)![0]))), []);
  assert.deepEqual(found(run(slipped, { group: ['interview', 'street'], as: 'opening' })), ['warning out of step 0-4000 interview_sound'], 'also inside a compound clip');

  const over = run(empty({ length: 9500 }), { add: { id: 'plays', type: 'video', src: 'hands' } });
  assert.deepEqual(found(over), ['warning runs out 8000-9500 plays']);
  assert.deepEqual(found(run(over, { trim: 'plays', to: 8000 })), []);
});

test('the outline shows tracks with their clips, what belongs together, and what is empty', () => {
  const film = run(three(), { clip: 'hands', from: 0, to: 1000, at: 8000, how: 'top' }, { clip: 'song' }, { group: ['interview', 'street'], as: 'opening' });
  assert.deepEqual(outline(film), [
    'V1  track for pictures, 2 clips  0–10000',
    '  opening  clips in one, with 2 tracks  0–7000',
    '    opening_V1  track for pictures, 2 clips  0–7000',
    '      interview  video interview from 10000  0–4000  with interview_sound',
    '      street  video street from 2000 1920×1080  4000–7000  with street_sound',
    '    opening_A1  track for sound, 2 clips  0–7000',
    '      interview_sound  sound interview from 10000, room  0–4000  with interview',
    '      street_sound  sound street from 2000, room  4000–7000  with street',
    '  interview2  video interview from 30000  7000–10000  with interview2_sound',
    'V2  track for pictures, 1 clip  0–9000  gaps 0–8000',
    '  hands  video hands  8000–9000',
    'A1  track for sound, 1 clip  0–10000  gaps 0–7000',
    '  interview2_sound  sound interview from 30000, room  7000–10000  with interview2',
    'A2  track for sound, 1 clip, steady  0–95000',
    '  song  sound song  0–10000',
  ]);
  // Trimmed at its start, a compound clip shows the later part of what is in it, at the time of the film.
  const trimmed = outline(run(film, { trim: 'opening', from: 3000 }), { from: 3000, to: 5000 });
  assert.deepEqual(trimmed.filter((l) => /^ +(interview|street) /.test(l)).map((l) => /[\d.]+–[\d.]+/.exec(l)![0]), ['3000–4000', '4000–7000']);
});

test('after an edit, the clips around it are told in one line for each track', () => {
  const film = three();
  const cut = run(film, { trim: 'street', from: 4100 }, { split: 'interview2', T: 8000 });
  assert.deepEqual(clipsAround(cut, ['street'], film), ['V1  interview 0–4000 | 100 ms gap | street 4100–7000 | interview2 7000–8000 …', 'A1  interview_sound 0–4000 | 100 ms gap | street_sound 4100–7000 | interview2_sound 7000–8000 …']);
  assert.deepEqual(clipsAround(run(film, { remove: 'street', ripple: true }), [], film), ['V1  interview 0–4000 | interview2 4000–7000', 'A1  interview_sound 0–4000 | interview2_sound 4000–7000'], 'what was removed leaves its track to be told');
  assert.deepEqual(clipsAround(run(film, { remove: ['interview', 'street', 'interview2'] }), [], film), ['V1  empty', 'A1  empty']);
});

// Meaning, checked with many random cuts: what plays when, before and after.

type Playing = Record<string, string>;
/** What each track plays at a moment: the file and the time inside it. Titles carry their own time in x. */
function playing(film: Film, T: number, scene: Scene): Playing {
  const out: Playing = {};
  const visit = (layers: Layer[], T0: number, name: string | null) => {
    for (const t of layers) {
      if (!isTrack(t)) continue;
      const clip = t.layers.find((l) => startOf(l) <= T0 + 0.02 && endOf(l) > T0 + 0.02);
      if (!clip) continue;
      const key = name ?? t.id;
      if (clip.layers) { visit(clip.layers, T0 - startOf(clip) + skipOf(clip), `${key}/`); continue; }
      const time = clip.src && clip.type !== 'image' ? T0 - startOf(clip) + skipOf(clip) : clip.type === 'text' ? Number(scene.valueAt(scene.places.get(clip.id)!, 'x', T)) : -1;
      out[`${key}${clip.type === 'sound' ? ' sound' : ''}`] = `${String(clip.src ?? clip.text)} ${time.toFixed(1)}`;
    }
  };
  visit(film.layers, T, null);
  return out;
}
const same = (a: Playing, b: Playing, without: ReadonlySet<string> = new Set()) => { const read = (p: Playing) => JSON.stringify(Object.entries(p).filter(([k]) => !without.has(k.split(/[ /]/)[0]!)).map(([k, v]) => { const [name, time] = [v.slice(0, v.lastIndexOf(' ')), Number(v.slice(v.lastIndexOf(' ') + 1))]; return [k, name, Math.round(time / 0.2)]; }).sort()); const near = (x: string, y: string) => { const [p, q] = [JSON.parse(x), JSON.parse(y)] as Array<Array<[string, string, number]>>; return p!.length === q!.length && p!.every((e, i) => e[0] === q![i]![0] && e[1] === q![i]![1] && Math.abs(e[2] - q![i]![2]) <= 1); }; return near(read(a), read(b)); };

/** Clips of one file with the same link that do not fit together any more. */
function torn(film: Film): string[] {
  const zeros = new Map<string, number>();
  return film.layers.filter(isTrack).flatMap((t) => t.layers.flatMap((l) => {
    if (!l.link || !l.src || l.type === 'image') return [];
    const [key, zero] = [`${l.link} ${l.src}`, startOf(l) - skipOf(l)];
    if (!zeros.has(key)) zeros.set(key, zero);
    return Math.abs(zeros.get(key)! - zero) > 1000 / film.fps ? [`${l.id} ${l.link} by ${Math.round(zero - zeros.get(key)!)}`] : [];
  }));
}

const dice = (seed: number) => (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
// More of them with JATRAA_ROUNDS=1-200.
const [firstRound, lastRound] = (process.env.JATRAA_ROUNDS ?? '1-6').split('-').map(Number) as [number, number];
for (let round = firstRound; round <= lastRound; round++) test(`random cuts do what they say, and only that (${round})`, () => {
  const rand = dice(round * 104729 + 7);
  const pick = <T>(list: T[]): T => list[rand(list.length)]!;
  const fps = [30, 25, 23.976, 29.97, 24, 60][(round - 1) % 6]!;
  let film = run(empty(), { film: { fps } }, { clip: 'interview', from: '5s', to: '15s' }, { clip: 'street', from: 1000, to: 6000 }, { clip: 'interview', from: '25s', to: '31s' }, { clip: 'song' }, { clip: 'hands', from: 1000, to: 4000, at: 6000, how: 'top' });
  const time = () => onGrid(film, rand(Math.round(film.length) + 1));
  let [done, refused] = [0, 0];
  for (let i = 0; i < 160; i++) {
    if (!film.layers.some((t) => t.track === 'picture' && t.layers!.length)) film = run(film, { clip: 'interview', from: rand(40_000), length: 8000 }, { clip: 'hands' });
    const tracks = film.layers.filter(isTrack);
    const clips = tracks.flatMap((t) => t.layers.map((l) => l.id));
    const seen = tracks.filter((t) => t.track === 'picture').flatMap((t) => t.layers.map((l) => l.id));
    const [some, other] = [pick(clips), pick(seen.length ? seen : clips)];
    const [a, b] = [time(), time()].sort((x, y) => x - y) as [number, number];
    const new_ = pick<object>([{ clip: 'interview', from: rand(40_000), length: 500 + rand(4000) }, { clip: 'hands', from: rand(4000), length: 400 + rand(2000) }, { clip: 'photo', length: 300 + rand(2000) }, { clip: { type: 'text', text: `t${i}`, x: [[0, 0], [100_000, 100_000]] }, length: 500 + rand(3000) }, { clip: 'voice', length: 500 + rand(3000) }]);
    const edit: Record<string, unknown> = pick<any>([
      { split: some, T: time() }, { split: tracks.map((t) => t.id), T: time() }, { cut: [a, onGrid(film, Math.min(b, a + 4000))] }, { cut: [a, onGrid(film, Math.min(b, a + 3000))], gap: true },
      { ...new_, at: time(), how: 'insert' }, { ...new_, at: time(), how: 'overwrite' }, { ...new_, at: time(), how: 'top' }, new_,
      { remove: some }, { remove: other, ripple: true }, { trim: other, from: startOf(at(film, other)) + rand(3000) - 1500, ripple: true }, { trim: other, to: endOf(at(film, other)) + rand(3000) - 1500, ripple: true }, { trim: some, to: endOf(at(film, some)) - rand(1500) }, { trim: some, from: startOf(at(film, some)) + rand(1500) },
      { roll: other, by: rand(3000) - 1500 }, { slip: other, by: rand(3000) - 1500 }, { slide: other, by: rand(2000) - 1000 }, { copy: other }, { copy: other, at: time(), how: 'overwrite' }, { order: other, before: pick(seen.length ? seen : clips) }, { order: other, after: pick(seen.length ? seen : clips) },
      { shift: other, by: rand(3000) - 1500, how: 'overwrite' }, { shift: other, by: rand(3000) - 1500, ripple: true }, { shift: other, by: rand(4000) - 2000 }, { close: true }, { close: tracks[0]!.id }, { group: [other] }, { group: [...new Set([other, pick(seen.length ? seen : clips)])] }, { ungroup: other },
      { clip: pick(['hands', 'photo', 'street']), instead: other },
    ]);
    const what = `cut ${i}, ${JSON.stringify(edit)}`;
    let next: Film;
    try { next = applyEdits(film, [edit]).film; } catch (error) { assert.ok(error instanceof EditError, `${what}: ${(error as Error).stack}`); refused++; continue; }
    done++;

    // The tracks are in order, and nothing plays what its file does not have.
    assert.deepEqual(settled(next, newFilm('')).faults, [], what);
    assert.ok(equal(settled(next, newFilm('')).film, next), `${what}: settling again changes nothing`);
    for (const { layer, parent } of walk(next.layers)) {
      if (!isTrack(parent)) continue;
      assert.ok(layer.length! > 500 / next.fps, `${what}: ${layer.id} is ${layer.length} ms long`);
      const file: NonNullable<Film['media']>[number] | undefined = media!.find((m) => m.id === layer.src);
      if (file?.length) assert.ok(skipOf(layer) + layer.length! <= file.length + 1000 / next.fps, `${what}: ${layer.id} plays past the end of ${file.id}`);
    }
    assert.deepEqual([...outOfStep(next)], [], `${what}: sound and picture are in step`);
    assert.deepEqual(torn(next), [], `${what}: what is linked runs on one clock`);
    assert.deepEqual(faultsIn(next), [], what);
    const again = readFilm(JSON.parse(JSON.stringify(next)));
    assert.ok(equal(again, next), `${what}: opened again, it is another film: ${describe(differences(next, again)).slice(0, 4).join(', ')}`);
    assert.ok(next.length > 0 && next.length >= clipsEnd(next) - 0.02, `${what}: the film is ${next.length} ms, its clips end at ${clipsEnd(next)}`);
    assert.ok(equal(applyChanges(next, reversed(differences(film, next))).film, film), `${what}: taken back`);

    // What plays when.
    const [old, now] = [new Scene(film), new Scene(next)];
    const steady = new Set(tracks.filter((t) => t.steady).map((t) => t.id));
    const frame = 1000 / film.fps;
    const check = (T: number, was: number | null, why: string, but = new Set<string>()) => { if (T < 0 || (was !== null && was < 0)) return; const [x, y] = [was === null ? {} : playing(film, was, old), playing(next, T, now)]; assert.ok(same(x, y, but), `${what}: ${why} at ${T}\n  was ${JSON.stringify(x)}\n  is  ${JSON.stringify(y)}`); };
    const times = Array.from({ length: 12 }, () => time() + frame / 3);
    const long = (layer: Layer) => layer.length!;
    if (edit.split) for (const T of times) check(T, T, 'a split changes nothing');
    else if (Array.isArray(edit.cut) && !edit.gap) { const [from, to] = edit.cut as [number, number]; for (const T of times) check(T, T < from ? T : T + to - from, 'a cut moves up what comes later', steady); for (const T of times) for (const id of steady) assert.equal(playing(next, T, now)[`${id} sound`], playing(film, T, old)[`${id} sound`], `${what}: ${id} stays`); }
    else if (Array.isArray(edit.cut)) { const [from, to] = edit.cut as [number, number]; for (const T of times) if (T < from || T > to) check(T, T, 'a gap leaves the rest'); }
    else if (edit.how === 'insert') { const added = next.layers.filter(isTrack).flatMap((t) => t.layers.filter((l) => !clips.includes(l.id) && startOf(l) === edit.at)); const by = Math.max(...added.map(long)); const from = edit.at as number; for (const T of times) { if (T < from) check(T, T, 'before it nothing changes'); check(T + by, T >= from ? T : null, 'after it everything is later', T >= from ? steady : new Set(next.layers.map((l) => l.id))); } }
    else if (edit.close || edit.slip || edit.group || edit.ungroup) { if (edit.slip) { const own = [...walk(film.layers)].map(({ layer }) => layer).filter((l) => l.id === edit.slip || (l.link && l.link === at(film, edit.slip as string).link)); for (const T of times) if (own.every((l) => T < startOf(l) || T > endOf(l))) check(T, T, 'a slip stays inside the clip'); } }
    else if (edit.copy && edit.at === undefined) { const own = at(film, edit.copy as string); const to = endOf(own); for (const T of times) { if (T < to) check(T, T, 'before the copy nothing changes'); else check(T + long(own), T, 'after it everything is later', steady); } }
    film = next;
    if (clips.length > 40) film = run(film, { cut: [2000, Math.max(3000, film.length * 0.7)] });
  }
  assert.ok(done > 60, `only ${done} of ${done + refused} worked`);
});
