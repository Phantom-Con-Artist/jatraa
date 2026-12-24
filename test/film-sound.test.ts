import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import './own-cache.ts';
import { applyEdits } from '../src/film/edit.ts';
import { newFilm } from '../src/film/format.ts';
import { bend } from '../src/film/sound/bend.ts';
import { listen } from '../src/film/sound/listen.ts';
import { hold, loudness, master } from '../src/film/sound/loudness.ts';
import { makeSound } from '../src/film/sound/make.ts';
import { mix } from '../src/film/sound/mix.ts';
import { RATE, type Samples } from '../src/film/sound/samples.ts';
import { wav } from '../src/film/host/sound-files.ts';
import { Sounds } from '../src/film/host/sounds.ts';
import { run } from '../src/programs.ts';

const tone = (hz: number, seconds: number, loud: number): Samples => { const x = Float32Array.from({ length: seconds * RATE }, (_, i) => Math.sin((2 * Math.PI * hz * i) / RATE) * loud); return { left: x, right: x }; };
const loudest = (x: Float32Array) => { let at = 0; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]!) > Math.abs(x[at]!)) at = i; return at / RATE; };
const rms = (x: Float32Array, from: number, to: number) => { let sum = 0; for (let i = Math.round(from * RATE); i < to * RATE; i++) sum += x[i]! ** 2; return Math.sqrt(sum / ((to - from) * RATE)); };

test('loudness agrees with ffmpeg, which follows the same standard', async () => {
  const sound = makeSound('drone', { seconds: 6, weight: 0.5, pitch: 220, seed: 'a' }).samples;
  const hits = makeSound('impact', { seconds: 2, weight: 0.3, pitch: 0, seed: 'b' }).samples;
  const x = Float32Array.from(sound, (v, i) => v * 0.2 + (i > 2 * RATE ? (hits[i - 2 * RATE] ?? 0) * 0.5 : 0));
  const file = join(mkdtempSync(join(tmpdir(), 'jatraa-sound-')), 'mix.wav');
  writeFileSync(file, wav({ left: x, right: x }));
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const theirs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(stderr.slice(stderr.lastIndexOf('Summary')))![1]);
  assert.ok(Math.abs(loudness({ left: x, right: x }).lufs - theirs) < 0.15, `${loudness({ left: x, right: x }).lufs} against ${theirs}`);
  const back = await new Sounds().piece(file, 0, Infinity);
  assert.equal(back.left.length, x.length);
  assert.ok(Math.abs(back.left[100_000]! - x[100_000]!) < 1e-6);
});

test('the finished mix has the asked loudness, and no peak above the ceiling', () => {
  const x = tone(440, 5, 0.05);
  for (let k = 1; k < 5; k++) x.left[k * RATE] = 0.9;
  const { gain } = master(x, -16);
  assert.ok(gain > 5);
  assert.ok(Math.abs(loudness(x).lufs + 16) < 0.6, String(loudness(x).lufs));
  assert.ok(loudness(x).peak <= -1.45);
  const quiet = tone(440, 1, 0.1);
  assert.equal(hold(quiet, 0.9), 0);
});

test('made sounds land where they are told, however they are nested', () => {
  const { film } = applyEdits(newFilm('Sound', { length: 6000 }), [
    { add: { id: 'hit', type: 'sound', make: 'impact', lands: 2000 } },
    { add: { id: 'rise', type: 'sound', make: 'riser', lands: 5000, length: 1200 } },
    { add: { id: 'scene', type: 'group', at: 1000, layers: [{ id: 'swish', type: 'sound', make: 'whoosh', lands: 500 }] } },
  ]);
  const alone = (id: string) => mix(film, () => null, { only: new Set([id]) }).left;
  const at = (id: string) => loudest(alone(id));
  const hit = alone('hit').findIndex((v) => Math.abs(v) > 0.2) / RATE; // its body rings on, so the first knock counts
  assert.ok(Math.abs(hit - 2) < 0.015, String(hit));
  assert.ok(Math.abs(at('rise') - 5) < 0.12, String(at('rise')));
  assert.ok(Math.abs(at('swish') - 1.5) < 0.12, String(at('swish')));
});

test('levels, fades, sides and ducking do what they say', () => {
  const { film } = applyEdits(newFilm('Sound', { length: 6000, media: [{ id: 'song', kind: 'sound', file: 'a.wav', length: 6000 }, { id: 'voice', kind: 'sound', file: 'b.wav', length: 1000 }] }), [
    { add: { id: 'music', type: 'sound', src: 'song', role: 'music', duck: 12, gain: [[0, -6], [1000, -6], [1500, -18, 'linear'], [6000, -18]], fadeIn: 200 } },
    { add: { id: 'talk', type: 'sound', src: 'voice', role: 'voice', at: 3000, pan: 1 } },
  ]);
  const song = tone(300, 6, 0.5);
  const voice = tone(2000, 1, 0.5);
  const out = mix(film, (id) => (id === 'song' ? song : voice));
  const level = (from: number, to: number) => 20 * Math.log10(rms(out.left, from, to) / rms(song.left, 0, 1));
  assert.ok(Math.abs(level(0.5, 0.9) + 6) < 0.1, String(level(0.5, 0.9)));
  assert.ok(Math.abs(level(2, 2.5) + 18) < 0.1);
  assert.ok(level(0, 0.02) < -20, 'fades in');
  assert.ok(Math.abs(level(3.5, 3.9) + 30) < 1, `ducked by 12 dB: ${level(3.5, 3.9)}`);
  assert.ok(rms(out.right, 3.5, 3.9) > 0.3, 'the voice is on the right');
  assert.ok(Math.abs(level(5.5, 5.9) + 18) < 0.3, `back up after the voice: ${level(5.5, 5.9)}`);
});

test('a steady beat is found, with its tempo and its moments', () => {
  const x = new Float32Array(16 * RATE);
  const [kick, tick] = [makeSound('impact', { seconds: 0.4, weight: 0.4, pitch: 0, seed: 'k' }).samples, makeSound('tick', { seconds: 0.05, weight: 0.2, pitch: 0, seed: 't' }).samples];
  const spacing = 60 / 128;
  for (let n = 0; 0.3 + n * spacing < 15.5; n++) {
    for (let i = 0; i < kick.length; i++) x[Math.round((0.3 + n * spacing) * RATE) + i]! += kick[i]! * 0.6;
    for (let i = 0; i < tick.length; i++) x[Math.round((0.3 + (n + 0.5) * spacing) * RATE) + i]! += tick[i]! * 0.15;
  }
  const heard = listen({ left: x, right: x });
  assert.ok(Math.abs(heard.tempo - 128) < 1, String(heard.tempo));
  assert.ok(heard.sure > 0.4, String(heard.sure));
  const off = heard.beats.filter((b) => { const n = (b - 0.3) / spacing; return Math.abs(n - Math.round(n)) * spacing > 0.03; });
  assert.ok(off.length <= 1, `${off.length} of ${heard.beats.length} beats are off: ${off}`);
  assert.ok(heard.beats.length > 28);
});

/** How often a sound goes through zero upwards in a second. */
const pitch = (x: Float32Array, from: number, to: number) => { let n = 0; for (let i = Math.round(from * RATE) + 1; i < to * RATE; i++) if (x[i - 1]! < 0 && x[i]! >= 0) n++; return n / (to - from); };
/** The sharpest bend in a wave. A click shows as one. */
const roughest = (x: Float32Array, from = 0, to = x.length / RATE) => { let most = 0; for (let i = Math.round(from * RATE) + 2; i < to * RATE; i++) most = Math.max(most, Math.abs(x[i]! - 2 * x[i - 1]! + x[i - 2]!)); return most; };

test('sound at another speed keeps its pitch, or changes it like a tape', () => {
  const source = tone(220, 10, 0.5);
  for (const speed of [2, 1.37, 0.5, -1]) {
    const { left } = bend(source, (i) => (speed < 0 ? 9 * RATE : 0) + i * speed, 0, 3 * RATE, true);
    assert.ok(Math.abs(pitch(left, 0.1, 2.9) - 220) < 1.5, `${speed}: ${pitch(left, 0.1, 2.9)}`);
    assert.ok(Math.abs(rms(left, 0.1, 2.9) - 0.5 * Math.SQRT1_2) < 0.005, `${speed}: ${rms(left, 0.1, 2.9)}`);
    assert.ok(roughest(left) < 0.001, `${speed}: ${roughest(left)}`);
  }
  for (const speed of [2, 0.5, -1.5]) assert.ok(Math.abs(pitch(bend(source, (i) => (speed < 0 ? 9 * RATE : 0) + i * speed, 0, 3 * RATE, false).left, 0.1, 2.9) - 220 * Math.abs(speed)) < 1.5);
  // A short knock is not left out, and comes when it is due.
  const quiet = tone(200, 20, 0.05);
  const knocks = Array.from({ length: 40 }, (_, k) => 0.4 + k * 0.437);
  for (const s of knocks) for (let i = 0; i < 300; i++) quiet.left[Math.round(s * RATE) + i] = 0.8 * Math.sin((Math.PI * i) / 10) * (1 - i / 300);
  for (const speed of [1.5, 2.6, 4]) {
    const { left } = bend(quiet, (i) => i * speed, 0, Math.floor((18 / speed) * RATE), true);
    for (const s of knocks) { const part = left.slice(Math.round((s / speed - 0.005) * RATE), Math.round((s / speed + 0.005) * RATE)); assert.ok(Math.max(...part) > 0.4, `the knock at ${s} at speed ${speed}`); }
  }
  // As it was, to the last bit; and nothing at all when it stands still or rushes by.
  assert.deepEqual(bend(source, (i) => 4800 + i, 0, RATE, true).left, source.left.slice(4800, 4800 + RATE));
  for (const speed of [0, 40]) assert.equal(rms(bend(source, (i) => i * speed, 0, RATE / 5, true).left, 0, 0.2), 0);
});

test('a sound at another speed is heard where its picture is, and no cut in it is heard', () => {
  // A quiet tone, with a knock every second.
  const file = tone(200, 20, 0.05);
  for (let s = 1; s < 20; s++) for (let i = 0; i < 300; i++) file.left[s * RATE + i] = 0.8 * Math.sin((Math.PI * i) / 10) * (1 - i / 300);
  const media = [{ id: 'song', file: 'media/song.wav', kind: 'sound' as const, length: 20_000 }];
  const knocks = (x: Float32Array) => { const found: number[] = []; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]!) > 0.3 && i / RATE - (found.at(-1) ?? -1) > 0.1) found.push(i / RATE); return found; };
  const heard = (...edits: Array<Record<string, unknown>>) => mix(applyEdits(newFilm('Speed', { length: 6000, media }), [{ add: { id: 'a', type: 'sound', src: 'song', length: 3900 } }, ...edits] as Parameters<typeof applyEdits>[1]).film, () => file).left;
  const at = (list: number[], ...due: number[]) => { assert.equal(list.length, due.length, `${list} for ${due}`); due.forEach((T, i) => assert.ok(Math.abs(list[i]! - T) < 0.025, `${list[i]} for ${T}`)); };
  at(knocks(heard({ set: 'a', speed: 2 })), 0.5, 1, 1.5, 2, 2.5, 3, 3.5);
  at(knocks(heard({ set: 'a', speed: 2, keepPitch: false })), 0.5, 1, 1.5, 2, 2.5, 3, 3.5);
  at(knocks(heard({ set: 'a', speed: -1, skip: 4500 })), 0.5, 1.5, 2.5, 3.5);
  // Inside a group that plays faster, from its own beginning.
  at(knocks(heard({ group: ['a'], as: 'scene' }, { set: 'scene', at: 1000, speed: 2 })), 1.5, 2, 2.5);
  // Speeding up from 1 to 3 in 4 seconds: t + t²/4 seconds of the file are gone after t.
  at(knocks(heard({ set: 'a', speed: [[0, 1], [4000, 3, 'linear']] })), ...[1, 2, 3, 4, 5, 6, 7].map((c) => 2 * (Math.sqrt(1 + c) - 1)));
  // Cut in the middle of the quiet tone, it is the same as before.
  const cut = (...edits: Array<Record<string, unknown>>) => heard({ remove: 'a' }, { add: { id: 'track', type: 'group', track: 'sound', layers: [] } }, { clip: 'song', on: 'track', at: 0, from: 0, to: 4500 }, { speed: 'song', by: 1.5 }, ...edits);
  const [whole, parts] = [cut(), cut({ split: 'song', T: 1500 }, { split: 'song2', T: 2100 })];
  for (let i = 0; i < whole.length; i++) assert.ok(Math.abs(whole[i]! - parts[i]!) < 1e-6, `${whole[i]} and ${parts[i]} at ${i / RATE}`);
});
