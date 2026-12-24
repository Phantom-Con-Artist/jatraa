import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import './own-cache.ts';
import { Desk } from '../src/film/desk.ts';
import { applyEdits } from '../src/film/edit.ts';
import { effectSpecs, newFilm, type Film } from '../src/film/format.ts';
import { Mixer, PIECE } from '../src/film/host/mixer.ts';
import { Rig } from '../src/film/host/rig.ts';
import { wav } from '../src/film/host/sound-files.ts';
import { Sounds } from '../src/film/host/sounds.ts';
import { treatmentOf, TREATMENTS } from '../src/film/library/treatments.ts';
import { apply, BANDS, bandFilters, fixed, heldBack, holding, noiseOf, PROBE, responseOf } from '../src/film/sound/dsp.ts';
import { loudness, master } from '../src/film/sound/loudness.ts';
import { mix, Mixture } from '../src/film/sound/mix.ts';
import { RATE, type Samples } from '../src/film/sound/samples.ts';

/** The same hiss each time. Its loudness is that of a tone with this height. */
const hiss = (seconds: number, loud: number, seed = 1): Float32Array => { let s = seed * 7919; return Float32Array.from({ length: Math.round(seconds * RATE) }, () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s / 2 ** 31) * loud * Math.sqrt(1.5); }); };
const tone = (hz: number, seconds: number, loud: number): Float32Array => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => Math.sin((2 * Math.PI * hz * i) / RATE) * loud);
const add = (...all: Float32Array[]) => all[0]!.map((_, i) => all.reduce((sum, x) => sum + (x[i] ?? 0), 0));
const both = (x: Float32Array): Samples => ({ left: x, right: x });
const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
/** How loud a stretch is, in dB. A tone from -1 to 1 is 0. */
const level = (x: Float32Array, from = 0, to = x.length / RATE) => { let sum = 0; const [a, b] = [Math.round(from * RATE), Math.round(to * RATE)]; for (let i = a; i < b; i++) sum += x[i]! ** 2; return db(Math.sqrt((2 * sum) / (b - a))); };
/** How loud one pitch is in a stretch, in dB. */
const levelAt = (x: Float32Array, hz: number, from = 0, to = x.length / RATE) => { let [re, im] = [0, 0]; const [a, b] = [Math.round(from * RATE), Math.round(to * RATE)]; for (let i = a; i < b; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a)); re += x[i]! * w * Math.cos((2 * Math.PI * hz * i) / RATE); im += x[i]! * w * Math.sin((2 * Math.PI * hz * i) / RATE); } return db((4 * Math.hypot(re, im)) / (b - a)); };
const near = (value: number, wanted: number, within: number, what: string) => assert.ok(Math.abs(value - wanted) <= within, `${what}: ${value.toFixed(2)} instead of ${wanted}`);
/** What an effect makes of a sound, with some settings and all others as they are at rest. */
const through = (type: string, x: Float32Array, settings: Record<string, unknown> = {}, noise: Float32Array | null = null): Samples => { const sound = both(x.slice()); apply(type, sound, fixed({ ...Object.fromEntries(Object.entries(effectSpecs(type)).map(([name, spec]) => [name, spec.rest])), ...settings }), { noise }); return sound; };

test('the equalizer turns each pitch up or down as its curve shows', () => {
  const settings = { cutLow: 60, low: 6, lowAt: 200, lowMid: -9, lowMidAt: 500, lowMidWidth: 0.7, highMid: 8, highMidAt: 3000, highMidWidth: 1.5, high: -6, highAt: 9000, cutHigh: 15_000 };
  const pitches = [40, 120, 500, 1200, 3000, 6000, 12_000, 18_000];
  const { left } = through('eq', add(...pitches.map((hz) => tone(hz, 2, 0.05))), settings);
  for (const hz of pitches) {
    const drawn = BANDS.flatMap((band) => bandFilters(band, (name) => Number({ ...Object.fromEntries(Object.entries(effectSpecs('eq')).map(([n, s]) => [n, s.rest])), ...settings }[name]))).reduce((sum, filter) => sum + responseOf(filter, hz), 0);
    near(levelAt(left, hz, 0.5, 1.9) - db(0.05), drawn, 0.15, `${hz} Hz`);
  }
  near(levelAt(through('eq', tone(500, 1, 0.1)).left, 500, 0.2, 0.9), db(0.1), 0.01, 'at rest it changes nothing');
});

test('a compressor holds back what is loud and lets go again, a gate does it with what is quiet', () => {
  const steps = add(tone(400, 3, 0.01), Float32Array.from({ length: 3 * RATE }, (_, i) => (i >= RATE && i < 2 * RATE ? 0.49 * Math.sin((2 * Math.PI * 400 * i) / RATE) : 0)));
  const { left } = through('compressor', steps, { threshold: -26, ratio: 4, knee: 0, attack: 5, release: 60 });
  near(level(left, 0.5, 0.9), -40, 0.1, 'the quiet part');
  near(level(left, 1.5, 1.9), -6 + heldBack(-6, -26, 4, 0), 0.4, 'the loud part');
  near(heldBack(-6, -26, 4, 0), -15, 1e-9, 'a quarter of 20 dB is left');
  assert.ok(level(left, 1, 1.002) > level(left, 1.5, 1.9) + 5, 'the first moment gets through');
  assert.ok(level(left, 2.01, 2.03) < -44 && Math.abs(level(left, 2.6, 2.9) + 40) < 0.3, 'then it lets go');
  near(level(through('compressor', steps, { threshold: 0, gain: 6 }).left, 0.5, 0.9), -34, 0.1, 'added afterwards');

  const words = add(hiss(3, 0.002), Float32Array.from({ length: 3 * RATE }, (_, i) => (i >= RATE && i < 2 * RATE ? 0.3 * Math.sin((2 * Math.PI * 300 * i) / RATE) : 0)));
  const gated = through('gate', words, { threshold: -40, amount: 20, hold: 50, release: 80 }).left;
  near(level(gated, 0.4, 0.9) - level(words, 0.4, 0.9), -20, 0.3, 'before the word');
  near(level(gated, 1.1, 1.9) - level(words, 1.1, 1.9), 0, 0.05, 'the word');
  near(level(gated, 1, 1.004) - level(words, 1, 1.004), 0, 1.5, 'how the word begins');
  near(level(gated, 2.7, 2.9) - level(words, 2.7, 2.9), -20, 0.5, 'after it');
});

test('sharp s are softened and the voice stays', () => {
  const s = hiss(3, 1, 4);
  apply('eq', both(s), fixed({ ...Object.fromEntries(Object.entries(effectSpecs('eq')).map(([n, spec]) => [n, spec.rest])), cutLow: 2000 }));
  apply('eq', both(s), fixed({ ...Object.fromEntries(Object.entries(effectSpecs('eq')).map(([n, spec]) => [n, spec.rest])), cutLow: 2000, highMid: 0, high: 12, highAt: 6000 }));
  const words = Float32Array.from({ length: 3 * RATE }, (_, i) => (i % RATE < RATE / 2 ? 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE) + 0.1 * Math.sin((2 * Math.PI * 1100 * i) / RATE) : s[i]! * 0.05));
  const soft = through('deesser', words, { amount: 9 }).left;
  near(level(soft, 1.1, 1.4) - level(words, 1.1, 1.4), 0, 0.1, 'the voice');
  near(levelAt(soft, 1100, 1.1, 1.4), db(0.1), 0.1, 'its middle');
  const by = level(soft, 1.6, 1.9) - level(words, 1.6, 1.9);
  assert.ok(by < -5.5 && by > -9.5, `the s: ${by}`);
});

test('nothing gets past a limiter, and it bends no wave', () => {
  const loud = add(tone(100, 2, 0.4), Float32Array.from({ length: 2 * RATE }, (_, i) => (i % 9000 < 40 ? 0.9 * Math.sin((2 * Math.PI * 1200 * i) / RATE) : 0)));
  const { left } = through('limiter', loud, { ceiling: -6, gain: 6 });
  assert.ok(left.every((v) => Math.abs(v) <= 10 ** (-6 / 20) + 1e-6), String(db(left.reduce((a, v) => Math.max(a, Math.abs(v)), 0))));
  const quiet = tone(300, 1, 0.2);
  assert.equal(holding(both(quiet), 0.5), null);
  near(level(through('limiter', quiet, { ceiling: -3 }).left), db(0.2), 0.01, 'a quiet sound');
  // The gain itself goes slowly enough that no edge can be heard in it.
  const held = holding(both(loud), 0.5)!;
  let steepest = 0;
  for (let i = 1; i < held.length; i++) steepest = Math.max(steepest, Math.abs(held[i]! - held[i - 1]!));
  assert.ok(steepest < 0.06, String(steepest));
});

test('hiss goes down and the voice stays, hum goes away and its neighbours stay', () => {
  const noise = hiss(8, 0.01, 3);
  const voice = Float32Array.from({ length: 8 * RATE }, (_, i) => (i % (2 * RATE) > RATE ? 0.15 * (Math.sin((2 * Math.PI * 190 * i) / RATE) + 0.6 * Math.sin((2 * Math.PI * 570 * i) / RATE) + 0.3 * Math.sin((2 * Math.PI * 2280 * i) / RATE)) : 0));
  const sound = add(noise, voice);
  const probes = Array.from({ length: 60 }, (_, n) => { const at = Math.floor(((n + 0.5) / 60) * (sound.length - PROBE)); return both(sound.slice(at, at + PROBE)); });
  const clean = through('denoise', sound, { amount: 18 }, noiseOf(probes)).left;
  const down = level(clean, 2.3, 2.9) - level(sound, 2.3, 2.9);
  assert.ok(down < -16 && down > -18.5, `the pauses: ${down}`);
  for (const hz of [190, 570, 2280]) near(levelAt(clean, hz, 3.2, 3.9) - levelAt(sound, hz, 3.2, 3.9), 0, 0.6, `${hz} Hz of the voice`);
  assert.equal(noiseOf(probes.slice(0, 2)), null, 'two moments are too few to know');
  assert.equal(noiseOf(probes.map(() => both(new Float32Array(PROBE)))), null, 'silence has no noise');

  const hum = add(...[50, 100, 150, 200, 350].map((hz) => tone(hz, 3, 0.05)), tone(125, 3, 0.05), tone(1000, 3, 0.05));
  const still = through('dehum', hum, { at: 50, amount: 30 }).left;
  for (const hz of [50, 100, 150, 200, 350]) assert.ok(levelAt(still, hz, 1.5, 2.9) - db(0.05) < -28, `${hz}: ${levelAt(still, hz, 1.5, 2.9) - db(0.05)}`);
  for (const hz of [125, 1000]) near(levelAt(still, hz, 1.5, 2.9), db(0.05), 0.5, `${hz} Hz`);
});

test('an echo comes back on time, each time quieter, and from side to side when asked', () => {
  const click = new Float32Array(3 * RATE);
  for (let i = 0; i < 200; i++) click[4800 + i] = 0.8 * Math.sin((2 * Math.PI * 500 * i) / RATE) * Math.sin((Math.PI * i) / 200);
  const peak = (x: Float32Array, at: number) => { let most = 0; for (let i = Math.round((at - 0.004) * RATE); i < (at + 0.01) * RATE; i++) most = Math.max(most, Math.abs(x[i]!)); return most; };
  const first = peak(click, 0.1);
  const { left, right } = through('echo', click, { time: 300, repeat: 0.5, amount: 0.6, tone: 1 });
  near(peak(left, 0.1), first, 0.001, 'the sound itself');
  near(db(peak(left, 0.4) / first), db(0.6), 0.7, 'the first');
  near(db(peak(left, 0.7) / peak(left, 0.4)), db(0.5), 0.7, 'the second');
  near(db(peak(left, 1) / peak(left, 0.7)), db(0.5), 0.7, 'the third');
  assert.ok(peak(left, 0.55) < 1e-4 && left === right);
  const sides = through('echo', click, { time: 300, repeat: 0.5, amount: 0.6, tone: 1, sides: true });
  assert.ok(peak(sides.left, 0.4) > 20 * peak(sides.right, 0.4) && peak(sides.right, 0.7) > 20 * peak(sides.left, 0.7));
});

test('a room rings as long as it says, and is as loud whatever its size', () => {
  for (const [seconds, size] of [[0.5, 0.2], [2, 0.5], [5, 1]] as const) {
    const burst = new Float32Array(Math.round((1 + seconds * 1.4) * RATE));
    burst.set(hiss(1, 0.3, 9));
    const { left, right } = through('reverb', burst, { seconds, size, amount: 1, before: 0, tone: 1 });
    const wet = left.map((v, i) => v - burst[i]!);
    // It is measured between two moments of its dying away, as rooms are.
    const [a, b] = [1 + seconds * 0.1, 1 + seconds * 0.6];
    const time = (60 * (b - a)) / (level(wet, a - 0.03, a + 0.03) - level(wet, b - 0.03, b + 0.03));
    assert.ok(time > seconds * 0.6 && time < seconds * 1.15, `${seconds} s: ${time.toFixed(2)}`);
    near(level(wet, Math.min(0.9, seconds * 0.5), 1) - level(burst, 0, 1), 0, 4.5, `how loud a room of ${seconds} s is`);
    let same = 0;
    for (let i = RATE / 2; i < RATE; i++) same += wet[i]! * (right[i]! - burst[i]!);
    assert.ok(Math.abs(same / (RATE / 2)) < 0.35 * 10 ** (level(wet, 0.5, 1) / 10) / 2, 'left and right differ');
  }
});

test('drive adds overtones and stays as loud, width goes from one place to all around', () => {
  const warm = through('drive', tone(300, 1, 0.3), { amount: 14 }).left;
  assert.ok(levelAt(warm, 900, 0.2, 0.9) > -34, String(levelAt(warm, 900, 0.2, 0.9)));
  near(level(warm, 0.2, 0.9), db(0.3), 2, 'its loudness');
  const [l, r] = [hiss(1, 0.2, 5), hiss(1, 0.2, 6)];
  const wide = (width: number) => { const sound = { left: l.slice(), right: r.slice() }; apply('stereo', sound, fixed({ width, mix: 1 })); return sound; };
  assert.deepEqual(wide(0).left, wide(0).right);
  const far = wide(2);
  assert.ok(level(far.left.map((v, i) => v - far.right[i]!)) > level(l.map((v, i) => v - r[i]!)) + 5.9);
  near(level(through('drive', tone(300, 1, 0.3), { amount: 14, mix: 0 }).left), db(0.3), 0.001, 'an effect that does not count');
});

/** A film of 34 seconds in which everything happens that can change a sound. */
const media = [{ id: 'song', kind: 'sound', file: 'song.wav', length: 40_000 }, { id: 'talk', kind: 'sound', file: 'talk.wav', length: 40_000 }];
const files: Record<string, Samples> = {
  song: { left: add(tone(110, 40, 0.2), hiss(40, 0.05, 11)), right: add(tone(165, 40, 0.2), hiss(40, 0.05, 12)) },
  talk: both(Float32Array.from({ length: 40 * RATE }, (_, i) => (i % (3 * RATE) < 2 * RATE ? 0.3 * Math.sin((2 * Math.PI * (180 + (i % 7000) / 100) * i) / RATE) * (0.6 + 0.4 * Math.sin(i / 3000)) : 0) + 0.004 * Math.sin(i * i * 0.37))),
};
const busy = (): Film => applyEdits(newFilm('Busy', { length: 34_000, fps: 25, media: media as Film['media'] }), [
  { add: { id: 'speech', type: 'group', track: 'sound', gain: -2, effects: [{ type: 'eq', cutLow: 90, highMid: [[0, 0], [20_000, 6, 'linear']] }, { type: 'compressor', threshold: -30 }], layers: [
    { id: 'one', type: 'sound', src: 'talk', role: 'voice', at: 1000, length: 8000, effects: [{ type: 'denoise', amount: 10 }, { type: 'deesser' }] },
    { id: 'two', type: 'sound', src: 'talk', role: 'voice', at: 9000, skip: 8000, length: 6000, speed: 1.3, effects: [{ type: 'reverb', seconds: 2.5, amount: 0.4 }] },
    { id: 'three', type: 'sound', src: 'talk', role: 'voice', at: 18_000, skip: 17_000, length: 9000, transition: { length: 800 }, effects: [{ type: 'gate' }, { type: 'echo', time: 500, repeat: 0.6 }] },
  ] } },
  { add: { id: 'music', type: 'group', track: 'sound', duck: 10, pan: [[0, -0.5], [30_000, 0.5, 'linear']], effects: [{ type: 'limiter', ceiling: -14 }, { type: 'reverb', seconds: 4, amount: 0.1 }], layers: [{ id: 'theme', type: 'sound', src: 'song', role: 'music', at: 0, length: 34_000, fadeIn: 3000, fadeOut: 4000 }] } },
  { add: { id: 'hit', type: 'sound', make: 'impact', lands: 9980, effects: [{ type: 'drive', amount: 6 }] } },
  { add: { id: 'far', type: 'group', at: 12_000, length: 9000, speed: 0.8, gain: -6, layers: [{ id: 'swish', type: 'sound', make: 'whoosh', lands: 6500 }] } },
]).film;

/** One piece by itself, as the window and an export ask for it. */
function pieceOf(mixture: Mixture, n: number): Map<string, Samples> {
  const work = mixture.stretch(n * PIECE, PIECE);
  let step = work.next();
  while (!step.done) { const { media: id, from, to } = step.value; const all = files[id]!; const left = all.left.slice(from, to); step = work.next({ left, right: all.right === all.left ? left : all.right.slice(from, to), from }); }
  const { start, stems } = step.value;
  return new Map([...stems].map(([id, s]) => [id, { left: s.left.slice(n * PIECE - start, (n + 1) * PIECE - start), right: s.right.slice(n * PIECE - start, (n + 1) * PIECE - start) }]));
}

test('any ten seconds by themselves sound as they do in the whole', () => {
  const film = busy();
  const whole = mix(film, (id) => files[id]!);
  const mixture = new Mixture(film);
  for (let n = 0; n < 4; n++) {
    const stems = [...pieceOf(mixture, n).values()];
    let [most, at] = [0, 0];
    for (const side of ['left', 'right'] as const) for (let i = 0; i < Math.min(PIECE, mixture.count - n * PIECE); i++) { const off = Math.abs(stems.reduce((sum, s) => sum + (s[side][i] ?? 0), 0) - whole[side][n * PIECE + i]!); if (off > most) [most, at] = [off, n * 10 + i / RATE]; }
    assert.ok(most < 3e-4, `piece ${n} is off by ${db(most).toFixed(1)} dB at ${at.toFixed(3)} s`);
  }
  assert.ok(level(whole.left, 3, 8) > -30, 'and there is something to hear');
});

test('an edit touches only the pieces in which it can be heard', () => {
  const keys = (film: Film) => { const mixture = new Mixture(film); return [0, 1, 2, 3].map((n) => mixture.describe(n * PIECE, PIECE)); };
  const between = (film: Film, edits: Array<Record<string, unknown>>) => { const next = applyEdits(film, edits).film; const [a, b] = [keys(film), keys(next)]; return { next, changed: a.flatMap((key, n) => (key === b[n] ? [] : [n])) }; };
  const plain = applyEdits(newFilm('Plain', { length: 34_000, fps: 25, media: media as Film['media'] }), [
    { add: { id: 'speech', type: 'group', track: 'sound', effects: [{ type: 'eq', low: 3 }], layers: [1000, 11_000, 25_000].map((at, i) => ({ id: `c${i}`, type: 'sound', src: 'talk', role: 'voice', at, length: 6000 })) } },
    { add: { id: 'music', type: 'group', track: 'sound', layers: [{ id: 'theme', type: 'sound', src: 'song', at: 0, length: 34_000 }] } },
  ]).film;
  assert.deepEqual(between(plain, [{ set: 'c0', gain: -3 }]).changed, [0]);
  assert.deepEqual(between(plain, [{ set: 'c1', gain: -3 }]).changed, [1]);
  assert.deepEqual(between(plain, [{ set: 'c1', effects: [{ type: 'reverb', seconds: 5 }] }]).changed, [1, 2], 'its room rings on');
  assert.deepEqual(between(plain, [{ set: 'music', gain: -3 }]).changed, [0, 1, 2, 3], 'a track that is heard everywhere');
  assert.deepEqual(between(plain, [{ film: { name: 'Other' } }, { add: { type: 'text', text: 'Hello' } }, { mark: 'drop', at: 4000 }]).changed, [], 'nothing that can be heard');
  const empty = new Mixture(applyEdits(newFilm('Quiet', { length: 25_000, media: media as Film['media'] }), [{ add: { id: 'a', type: 'sound', src: 'talk', at: 1000, length: 2000 } }]).film);
  assert.deepEqual([0, 1, 2].map((n) => empty.describe(n * PIECE, PIECE) !== ''), [true, false, false]);
  // What has the same key is the same to the last bit, also where much depends on each other.
  const film = busy();
  for (const [edit, same] of [[{ set: 'one', gain: 9 }, 3], [{ set: 'three', gain: 9 }, 0]] as const) {
    const { next, changed } = between(film, [edit]);
    assert.ok(!changed.includes(same) && changed.length > 0, `${edit.set} changes ${changed}`);
    const [was, is] = [film, next].map((f) => pieceOf(new Mixture(f), same));
    for (const [id, stem] of was!) assert.ok(Buffer.from(stem.left.buffer).equals(Buffer.from(is!.get(id)!.left.buffer)), `${id} in piece ${same} after ${edit.set}`);
  }
});

test('a sound track has a loudness, a side and effects for all that is on it', () => {
  const start = newFilm('Tracks', { length: 6000, fps: 25, media: media as Film['media'] });
  const heard = (more: Record<string, unknown>, clip: Record<string, unknown> = {}) => mix(applyEdits(start, [{ add: { id: 'a', type: 'group', track: 'sound', layers: [{ id: 'x', type: 'sound', src: 'song', at: 1000, length: 3000, ...clip }], ...more } }]).film, (id) => files[id]!);
  const plain = heard({});
  near(level(heard({ gain: -9 }).left, 2, 3) - level(plain.left, 2, 3), -9, 0.01, 'quieter');
  const moving = heard({ gain: [[1000, 0], [3000, -20, 'linear']] }).left;
  near(level(moving, 1.95, 2.05) - level(plain.left, 1.95, 2.05), -10, 0.2, 'halfway down');
  const aside = heard({ pan: -1 });
  assert.ok(level(aside.right, 2, 3) < -150 && Math.abs(level(aside.left, 2, 3) - level(plain.left, 2, 3)) < 0.01);
  assert.ok(level(heard({ hidden: true }).left, 2, 3) < -150, 'silenced');
  near(level(heard({ effects: [{ type: 'eq', low: -20, lowAt: 400 }] }).left, 2, 3), level(heard({}, { effects: [{ type: 'eq', low: -20, lowAt: 400 }] }).left, 2, 3), 0.1, 'an effect on the track is one on its only clip');
  // A room rings on after the clip, and the clip itself still ends where it did.
  const ringing = heard({}, { effects: [{ type: 'reverb', seconds: 2, amount: 0.5 }] });
  assert.ok(level(plain.left, 4.1, 4.3) < -150 && level(ringing.left, 4.1, 4.3) > -45 && level(ringing.left, 5.6, 5.9) < level(ringing.left, 4.1, 4.3) - 25);
  assert.ok(level(ringing.left, 0, 0.99) < -150, 'and never before it');
});

test('a clip that was cut in two sounds as before, also with effects', () => {
  const effects = [{ type: 'eq', low: 6, high: -4 }, { type: 'compressor', threshold: -34, ratio: 5 }];
  const { film } = applyEdits(newFilm('Cut', { length: 6000, fps: 25, media: media as Film['media'] }), [{ add: { id: 'a', type: 'group', track: 'sound', layers: [{ id: 'x', type: 'sound', src: 'song', at: 400, skip: 2000, length: 5000, effects }] } }]);
  const [whole, halves] = [film, applyEdits(film, [{ split: 'x', at: 2720 }]).film].map((f) => mix(f, (id) => files[id]!).left);
  assert.equal(new Mixture(applyEdits(film, [{ split: 'x', at: 2720 }]).film).parts.length, 2);
  let most = 0;
  for (let i = 0; i < whole!.length; i++) most = Math.max(most, Math.abs(whole![i]! - halves![i]!));
  assert.ok(most < 0.004, `they differ by ${db(most)} dB`);
});

test('workers mix the same, tell how loud it is, and mix only what is new', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'jatraa-mixing-'));
  for (const [name, sound] of Object.entries(files)) writeFileSync(join(folder, `${name}.wav`), wav(sound));
  const sounds = new Sounds();
  const asked: string[] = [];
  const mixer = new Mixer((id, from, to) => { asked.push(id); return sounds.piece(join(folder, `${id}.wav`), from, to); });
  t.after(() => { mixer.close(); sounds.close(); });
  const film = busy();
  const whole = mix(film, (id) => files[id]!);
  const made = mixer.of(film);
  const told = await made.loudness();
  const own = loudness(whole);
  near(told.lufs, own.lufs, 0.05, 'loudness');
  near(told.peak, own.peak, 0.01, 'the loudest moment');
  assert.equal(told.short.length, own.short.length);
  const apart = await made.apart();
  assert.deepEqual([...apart.keys()].sort(), ['', 'music', 'speech']);
  near(apart.get('music')!.lufs, loudness(mix(film, (id) => files[id]!, { only: new Set(['theme', 'one', 'two', 'three']) })).lufs, 6, 'a track by itself');

  const stems = await made.stems(1);
  assert.deepEqual(stems.map((s) => s.id).sort(), ['', 'music', 'speech']);
  for (let i = 0; i < PIECE; i += 997) near(stems.reduce((sum, s) => sum + s.left[i]!, 0), whole.left[PIECE + i]!, 0.003, `sample ${i}`);

  // As in a file: brought to its loudness and held below its ceiling, all of it by the same amount.
  const [gain, most] = [10 ** ((-14 - told.lufs) / 20), 10 ** (-1.5 / 20)];
  const finished = { left: whole.left.slice(), right: whole.right.slice() };
  master(finished, -14);
  const [file, apartInFile] = [await made.whole(1, gain, most), await made.stems(1, { by: gain, most })];
  for (let i = 0; i < PIECE; i += 997) {
    near(file.left[i]!, finished.left[PIECE + i]!, 0.006, `sample ${i} of the file`);
    near(apartInFile.reduce((sum, s) => sum + s.left[i]!, 0), file.left[i]!, 1e-4, `sample ${i} of its tracks together`);
  }
  assert.ok(file.left.every((v) => Math.abs(v) <= most + 1e-6));

  // After an edit, only the pieces it touches are worked out.
  const before = mixer.told.size;
  const next = mixer.of(applyEdits(film, [{ set: 'one', gain: -6 }]).film);
  assert.notEqual(next.key, made.key);
  const fresh = next.pieces.filter((key, n) => key !== made.pieces[n]).length;
  assert.ok(fresh > 0 && fresh < 4, `${fresh} are new`);
  assert.equal(next.known.filter((k) => k === null).length, fresh);
  await next.loudness();
  assert.equal(mixer.told.size, before + fresh);
  assert.equal(mixer.of(applyEdits(film, [{ film: { name: 'Same' } }]).film).key, made.key);
  assert.ok(asked.length > 0);
  // A file that cannot be read says so, and the others go on.
  const broken = mixer.of(applyEdits(film, [{ set: 'one', gain: -7 }]).film);
  mixer.close();
  await assert.rejects(broken.loudness(), /closed|Stopped|stopped/);
});

test('treatments are effects like any others: they take each other’s place, leave noise reduction alone and know their name', () => {
  const film: Film = { ...newFilm('Treated'), layers: [{ id: 'A1', type: 'group', track: 'sound', layers: [] }, { id: 'v', type: 'text', text: 'x' }] };
  const on = (film: Film, edits: unknown[]) => applyEdits(film, edits).film;
  const effects = (film: Film) => film.layers.find((l) => l.id === 'A1')!.effects;
  let next = on(film, [{ set: 'A1', denoise: { amount: 9 } }, { treatment: 'telephone', on: 'A1' }]);
  assert.deepEqual(effects(next)!.map((e) => e.type), ['denoise', 'eq', 'compressor', 'drive', 'stereo']);
  assert.deepEqual(treatmentOf(effects(next)), { name: 'telephone', amount: 1 });
  next = on(next, [{ treatment: 'hall', on: 'A1', amount: 0.5 }]);
  assert.deepEqual(effects(next)!.map((e) => e.type), ['denoise', 'reverb']);
  assert.deepEqual(treatmentOf(effects(next)), { name: 'hall', amount: 0.5 });
  assert.equal(treatmentOf(effects(on(next, [{ set: 'A1', reverb: { seconds: 3 } }]))), null);
  assert.deepEqual(effects(on(next, [{ treatment: null, on: 'A1' }]))!.map((e) => e.type), ['denoise']);
  assert.throws(() => on(film, [{ treatment: 'telefone', on: 'A1' }]), /Did you mean "telephone"/);
  assert.throws(() => on(film, [{ treatment: 'hall', on: 'v' }]), /v is seen, not heard/);
  // Every one of them is made of effects and settings that exist.
  for (const name of Object.keys(TREATMENTS)) assert.equal(treatmentOf(effects(on(film, [{ treatment: name, on: 'A1' }])))?.name, name);
});

test('a change to the film takes no sound away from anyone who still waits for it', async (t) => {
  // Two minutes, with an effect that takes a while, so that most of it is still waiting when the film changes.
  const tones = Array.from({ length: 12 }, (_, n) => ({ add: { id: `s${n}`, type: 'sound', make: 'drone', at: n * 10_000, length: 9000, effects: [{ type: 'reverb' }, { type: 'drive' }] } }));
  const desk = Desk.create(join(mkdtempSync(join(tmpdir(), 'jatraa-waiting-')), 'film'), applyEdits(newFilm('Waiting', { length: 120_000 }), tones).film);
  const rig = await Rig.open(desk);
  t.after(async () => { await rig.close(); desk.close(); });
  const shown = rig.sound(desk.film, undefined, true);
  const checked = rig.sound(desk.film).loudness(); // an agent listens to it at the same time
  const answers = shown.pieces.map((_, n) => fetch(`${rig.server.url}sound/${shown.key}/${n}`).then(({ status }) => status));
  await new Promise((done) => setTimeout(done, 60));
  desk.edit(null, [{ set: 's11', gain: -6 }]);
  const next = rig.sound(desk.film, undefined, true);
  const same = next.pieces.map((key, n) => key === shown.pieces[n]);
  assert.ok(same.slice(0, 10).every(Boolean) && !same[11], 'only the end sounds different');
  shown.drop();
  const all = await Promise.all(answers);
  // What sounds the same is still sent, and for the rest the window hears that there is something newer.
  for (const [n, status] of all.entries()) assert.ok(same[n] ? status === 200 : [200, 204].includes(status), `piece ${n}: ${status}`);
  assert.ok(Number.isFinite((await checked).lufs), 'the agent hears all of it');
});
