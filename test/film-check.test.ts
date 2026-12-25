import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import './own-cache.ts';
import { callTool, type ToolName } from '../src/film/agent.ts';
import type { Finding } from '../src/film/draw/check.ts';
import type { LookParams } from '../src/film/draw/look.ts';
import type { Film, Layer } from '../src/film/format.ts';
import { Workshop } from '../src/film/workshop.ts';
import { run } from '../src/programs.ts';
import { folder } from './helpers.ts';

/** What agents stumbled over when 27 films were made with the studio on 25 December 2026. */
const own = folder();
const workshop = new Workshop({ data: join(own, 'data'), home: join(own, 'films') });
after(() => workshop.close());
let films = 0;
async function film(name: string, about: Partial<Film>, edits: object[]) {
  const member = workshop.join(`Tester ${++films}`, own);
  const raw = (tool: ToolName, input: object = {}) => callTool(workshop, member, tool, input, new AbortController().signal);
  const words = ({ content }: Awaited<ReturnType<typeof raw>>) => content.map((c) => (c.type === 'text' ? c.text : '[picture]')).join('\n');
  const call = async (tool: ToolName, input: object = {}) => { const answer = await raw(tool, input); assert.ok(!answer.isError, words(answer)); return words(answer); };
  const refused = async (tool: ToolName, input: object = {}) => { const answer = await raw(tool, input); assert.ok(answer.isError, 'should have been refused'); return words(answer); };
  await call('film', { create: { name, width: 960, height: 540, fps: 30, length: 4000, ...about } });
  const made = await call('edit', { edits });
  const { rig, desk } = member.place!;
  return { member, raw, call, refused, made, rig, findings: async () => (await rig.ask<{ findings: Finding[] }>('check', {}, { film: desk.film })).findings.map((f) => `${f.rule}${f.layers ? ` ${f.layers.join()}` : ''}`) };
}
const text = (id: string, words: string, more: Partial<Layer> = {}) => ({ add: { id, type: 'text', text: words, size: 90, ...more } });
async function sizeOf(shot: { body: Buffer }): Promise<[number, number]> { const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', '-'], { input: shot.body }); return stdout.toString().trim().split(',').map(Number) as [number, number]; }

test('what is meant is kept with the film and left out, but what hurts or is broken cannot be meant', async () => {
  const { call, refused } = await film('Meant', { background: '#f4efe6' }, [text('old', '129', { fill: '#111111' }), text('new', '89', { fill: '#111111', x: 20, y: 10 })]);
  assert.match(await call('check'), /texts collide.*old and new lie on top of each other/);
  const told = await call('check', { meant: [{ rule: 'texts collide', layers: ['new', 'old'], why: 'the new price is stamped over the old one' }] });
  assert.doesNotMatch(told, /(WARNING|NOTE|ERROR) texts collide/);
  assert.match(told, /Left out, as it is meant\n {2}texts collide \(old, new\): the new price is stamped over the old one/);
  assert.doesNotMatch(await call('check'), /(WARNING|NOTE|ERROR) texts collide/, 'the next time too');
  assert.match(await call('film'), /"rule": "texts collide"/, 'whoever opens the film reads it');
  await call('edit', { edits: [text('third', 'now', { fill: '#111111', x: 10, y: -5 })] });
  assert.match(await call('check'), /WARNING texts collide.*third/, 'another text on them was not meant');
  assert.match(await refused('check', { meant: [{ rule: 'flashing', why: 'a strobe' }] }), /can cause seizures/);
  assert.match(await refused('check', { meant: [{ rule: 'cut off', layers: ['nobody'], why: 'x' }] }), /There is no layer "nobody"/);
});

test('names on a map may leave the frame, but not words that stand still, and what is covered collides with nothing', async () => {
  const map = await film('Map', { background: '#10203a' }, [
    { add: { id: 'names', type: 'group', layers: [{ id: 'near', type: 'text', text: 'Linz', size: 60, x: -300, fill: '#ffffff' }, { id: 'far', type: 'text', text: 'Basel', size: 60, x: 700, fill: '#ffffff' }] } },
    { add: { id: 'camera', type: 'camera', x: [[0, 0], [1600, 0], [3600, 600, 'linear']] } },
    { add: { id: 'card', type: 'shape', width: 300, height: 120, x: -300, y: 0, fill: '#c02020', pin: 'center' } }, { add: { id: 'title', type: 'text', text: 'Linz am Abend', size: 40, x: -300, fill: '#ffffff' } },
  ]);
  const found = await map.findings();
  assert.deepEqual(found.filter((f) => /^(cut off|texts collide)/.test(f)), [], found.join('; '));
  assert.ok(found.some((f) => f.startsWith('near the edge') && f.includes('near')), found.join('; '));
  const still = await film('Cut', { background: '#10203a' }, [text('wide', 'Linz', { x: 460, fill: '#ffffff' })]);
  assert.ok((await still.findings()).includes('cut off wide'));
  // A card that lets something through hides nothing.
  await map.call('edit', { edits: [{ set: 'card', fill: '#c0202080' }] });
  assert.ok((await map.findings()).some((f) => f.startsWith('texts collide')));
});

test('layers that are on their way when the film opens do not all begin at once', async () => {
  const drift = (id: string, i: number, at: number) => ({ add: { id, type: 'shape', width: 40, height: 40, x: [[at, i * 60 - 240], [4000, i * 90 - 240, 'linear']], y: i * 20, fill: '#ffffff' } });
  assert.ok(!(await (await film('Drifting', { background: '#101010' }, Array.from({ length: 7 }, (_, i) => drift(`d${i}`, i, 0)))).findings()).some((f) => f.startsWith('all at once')));
  assert.ok((await (await film('Together', { background: '#101010' }, Array.from({ length: 7 }, (_, i) => drift(`d${i}`, i, 900)))).findings()).some((f) => f.startsWith('all at once')));
});

test('whoever makes a layer hears that another one hides it, and that a group shows nothing yet', async () => {
  const { call, made } = await film('Behind', { background: '#10203a' }, [text('low', 'Halo', { fill: '#ffffff' }), { add: { id: 'paper', type: 'shape', width: 960, height: 540, fill: '#f4ead8' } }, { add: { id: 'later', type: 'group', layers: [{ id: 'one', type: 'shape', width: 50, height: 50, opacity: [[0, 0], [3000, 0], [3500, 1]] }] } }]);
  assert.match(made, /low .*HIDDEN behind paper, which lies in front of it: \{"order": "low", "after": "paper"\}/);
  assert.doesNotMatch(await call('edit', { edits: [{ order: 'low', after: 'paper' }] }), /HIDDEN/);
  assert.doesNotMatch(await call('edit', { edits: [{ order: 'low', before: 'paper' }, { set: 'paper', opacity: 0.6 }] }), /HIDDEN/, 'it shows through');
  assert.match(await call('measure', { what: 'layers', from: 100 }), /later {2}nothing in it is seen at this moment/);
});

test('turned words collide only where they are, not where the box around them is', async () => {
  const turned = await film('Turned', { background: '#10203a' }, [text('one', 'and turns the', { size: 48, x: -40, y: -60, rotation: -40, fill: '#ffffff' }), text('two', 'harbour round', { size: 48, x: 40, y: 40, rotation: -40, fill: '#ffffff' })]);
  assert.ok(!(await turned.findings()).some((f) => f.startsWith('texts collide')));
  await turned.call('edit', { edits: [{ set: 'two', x: -30, y: -50 }] });
  assert.ok((await turned.findings()).some((f) => f.startsWith('texts collide')));
});

test('a slow push keeps a still picture alive, but nothing at all does not', async () => {
  const still = await film('Still', { background: '#10203a' }, [text('words', 'Fifteen', { fill: '#ffffff', size: 60 })]);
  assert.ok((await still.findings()).includes('dead air'));
  await still.call('edit', { edits: [{ add: { id: 'camera', type: 'camera', zoom: [[0, 1], [4000, 1.03, 'linear']] } }] });
  assert.ok(!(await still.findings()).includes('dead air'));
});

test('measure says where along a path its corners lie', async () => {
  const { call } = await film('Route', {}, [{ film: { values: { route: 'M0 0 L 400 0 L 400 300 L 0 300' } } }, { add: { id: 'line', type: 'shape', path: '$route', stroke: '#ffffff', strokeWidth: 4 } }]);
  assert.match(await call('measure', { what: 'values', layers: ['line'] }), /line\.path is 1100 px long; its points and the progress there: 0,0 at 0; 400,0 at 0\.3636; 400,300 at 0\.6364; 0,300 at 1/);
});

test('a film that will lie over another one may be empty and still, and is shown on squares', async () => {
  const bar = { add: { id: 'bar', type: 'shape', width: 400, height: 90, y: 150, fill: '#101820', scaleX: [[600, 0], [1000, 1, 'settle']] } };
  const name = text('name', 'Ada Moss', { size: 48, y: 150, fill: '#ffffff', opacity: [[900, 0], [1100, 1]] });
  const over = await film('Overlay', { background: 'transparent' }, [bar, name, text('loose', 'live', { size: 48, y: -150, fill: '#101010' })]);
  const plain = await film('Plain', { background: '#000000' }, [bar, name]);
  assert.deepEqual((await over.findings()).filter((f) => /empty start|dead air|contrast/.test(f)), []);
  assert.deepEqual((await plain.findings()).filter((f) => /empty start|dead air/.test(f)).sort(), ['dead air', 'empty start'], 'an ordinary film is told');
  const pixels = async ({ rig, member }: typeof over) => { const { body } = await rig.shoot('look', { mode: 'frames', times: [100], width: 480, type: 'image/png' } satisfies LookParams, { film: member.place!.desk.film }); return new Set((await run('ffmpeg', ['-v', 'error', '-i', '-', '-vf', 'crop=96:48:0:40', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { input: body })).stdout.toString('hex').match(/.{6}/g)); };
  assert.deepEqual([(await pixels(over)).size, (await pixels(plain)).size], [2, 1]);
});

test('the glow or shadow of a text is not what it stands on, and a text on its way is not cut off', async () => {
  const { findings } = await film('Twins', { background: '#101820' }, [
    text('glow', 'AURORA', { fill: '#f1e4cf', blur: 12, y: -100 }), text('title', 'AURORA', { fill: '#f1e4cf', y: -100 }),
    text('slam', 'NOW OR NEVER', { size: 100, y: 120, fill: '#ffffff', at: 1000, scale: [[0, 3], [260, 1, 'fall']] }),
    text('late', 'Later', { size: 60, y: 230, fill: '#ffffff', x: [[2000, 900], [2600, 0, 'settle']] }),
  ]);
  assert.deepEqual((await findings()).filter((f) => /contrast|collide|cut off/.test(f)), []);
  const pale = await film('Pale', { background: '#f1e4cf' }, [text('title', 'AURORA', { fill: '#f4e8d6' }), text('wide', 'MUCH TOO WIDE FOR THIS FRAME', { y: 160, fill: '#101820' })]);
  assert.deepEqual((await pale.findings()).filter((f) => /contrast|cut off/.test(f)).sort(), ['contrast title', 'cut off wide'], 'real faults are still found');
});

test('colours that change together do not count as movement', async () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ add: { id: `dot${i}`, type: 'shape', width: 40, height: 40, x: i * 60 - 210, fill: [[1000, '#333333'], [1400, '#ee4422']] } }));
  assert.ok(!(await (await film('Colours', { background: '#f4efe6' }, many)).findings()).some((f) => f.startsWith('all at once')));
  const moving = many.map(({ add }) => ({ add: { ...add, y: [[1000, 0], [1400, 60]] } }));
  assert.ok((await (await film('Moves', { background: '#f4efe6' }, moving)).findings()).some((f) => f.startsWith('all at once')));
});

test('the camera frames a layer, a part of a page or the whole again', async () => {
  const html = '<style>body{margin:0;background:#fff}#card{position:absolute;left:600px;top:300px;width:200px;height:100px;background:#e2472b}</style><div id="card"></div>';
  const { call, refused, member } = await film('Framing', { background: '#223344' }, [{ add: { id: 'sign', type: 'shape', width: 192, height: 56, x: -200, y: 100 } }, { add: { id: 'site', type: 'web', html, at: 2000 } }]);
  const said = await call('edit', { edits: [{ frame: 'sign', at: 400, length: 600, fill: 0.5 }, { frame: '#card', at: 2200, length: 500, fill: 0.5 }, { frame: 'film', at: 3200, length: 400 }] });
  assert.match(said, /The camera frames sign with zoom 2\.5, x -200, y 100/);
  const at = async (T: number) => { const { left, right, top, bottom } = (await member.place!.rig.ask<Array<{ id: string; box: Record<string, number> }>>('seen', { T }, { film: { ...member.place!.desk.film } })).find((s) => s.id === (T < 2000 ? 'sign' : 'site'))!.box as Record<'left' | 'right' | 'top' | 'bottom', number>; return [left, right, top, bottom].map(Math.round); };
  assert.deepEqual(await at(1500), [-240, 240, -70, 70], 'half of the width, in the middle');
  // The card is 200 of 960 px wide, so the page is shown 2.4 times as large, with the card's middle in the middle.
  const [left, right] = await at(2900) as [number, number];
  assert.deepEqual([right - left, Math.round((left + right) / 2)], [2304, Math.round((480 - 700) * 2.4)]);
  assert.deepEqual(await at(3900), [-480, 480, -270, 270]);
  assert.match(await refused('edit', { edits: [{ frame: '#nowhere', at: 2400 }] }), /not in the picture/);
  assert.match(await call('check', { expect: [{ that: 'sign.w == 192', at: 1500 }] }), /sign\.w is 480, as the camera shows it/);
});

test('part of a page or a text is changed by quoting it', async () => {
  const { call, refused, member } = await film('Quoted', {}, [{ add: { id: 'page', type: 'web', html: '<h1>Good morning</h1><p>Tea</p><p>Tea</p>' } }, text('title', 'Good morning')]);
  await call('edit', { edits: [{ set: 'page', html: { replace: 'Good morning', with: 'Good $& evening' } }, { set: 'title', text: [{ replace: 'Good', with: 'Warm' }, { replace: 'morning', with: 'night' }] }] });
  const [page, title] = member.place!.desk.film.layers as [Layer, Layer];
  assert.deepEqual([page.html, title.text], ['<h1>Good $& evening</h1><p>Tea</p><p>Tea</p>', 'Warm night']);
  assert.match(await refused('edit', { edits: [{ set: 'page', html: { replace: '<p>Tea</p>', with: '' } }] }), /has "<p>Tea<\/p>" 2 times\. Quote more/);
  assert.match(await refused('edit', { edits: [{ set: 'page', html: { replace: 'Coffee', with: '' } }] }), /has no "Coffee"/);
  await call('edit', { edits: [{ set: 'page', html: { replace: 'Tea', with: 'Milk', all: true } }] });
  assert.equal((member.place!.desk.film.layers[0] as Layer).html, '<h1>Good $& evening</h1><p>Milk</p><p>Milk</p>');
});

test('an answer that measures only some layers names the others, and tells when keys are struck', async () => {
  const { made, call } = await film('Many', {}, Array.from({ length: 20 }, (_, i) => ({ add: { id: `box${i}`, type: 'shape', width: 20, height: 20, x: i * 30 - 290 } })));
  assert.match(made, /and 4 more, not measured here: box16, box17, box18, box19/);
  const typed = await call('edit', { edits: [{ add: { id: 'form', type: 'web', html: '<input id="q">', at: 500, layers: [{ id: 'write', type: 'act', do: 'type', on: '#q', text: 'abc', at: 1000 }] } }] });
  const [, times] = /write strikes its keys at ([\d ]+) ms/.exec(typed) ?? [];
  const [first, ...rest] = (times ?? '').split(' ').map(Number);
  assert.ok(first! >= 1700 && first! < 1800 && rest.length === 2 && rest.every((t, i) => t > [first!, ...rest][i]!), typed);
});

test('a sheet asked to be very narrow shows each moment at that width', async () => {
  const { rig, member } = await film('Sheet', {}, [text('a', 'One')]);
  const wide = async (width: number, count: number) => (await sizeOf(await rig.shoot('look', { mode: 'frames', times: Array.from({ length: count }, (_, i) => i * 300), width, type: 'image/png' } satisfies LookParams, { film: member.place!.desk.film })))[0];
  assert.deepEqual([await wide(240, 9), await wide(1200, 9), await wide(240, 1)], [3 * 240 + 16, 1200, 240]);
});

test('a program may write into a folder that is not there yet, and print what a filter has measured', async () => {
  const { call, member } = await film('Folders', {}, [text('a', 'One')]);
  assert.match(await call('media', { run: { program: 'ffmpeg', args: ['-f', 'lavfi', '-i', 'sine=440:d=0.2', 'media/new/pop.wav'] } }), /Made media\/new\/pop\.wav/);
  assert.ok(existsSync(join(member.place!.folder, 'media/new/pop.wav')));
  assert.match(await call('media', { run: { program: 'ffmpeg', args: ['-f', 'lavfi', '-i', 'color=red:s=64x64:d=0.1', '-vf', 'signalstats,metadata=print:file=-', '-f', 'null', '-'] } }), /lavfi\.signalstats/);
});

test('the loudness of a stretch, of a hit against what is before it, and of the file that will come out', async () => {
  const hits = [1000, 2000, 3000].map((lands, i) => ({ add: { id: `hit${i}`, type: 'sound', make: 'click', lands, gain: i * 6 - 12 } }));
  const { call } = await film('Hits', {}, [text('a', 'One'), ...hits]);
  const whole = await call('measure', { what: 'sound' });
  const part = await call('measure', { what: 'sound', from: 2500, to: 3500 });
  assert.match(part, /From 2500 to 3500 ms it is -\d+\.\d LUFS\n {2}2500 ms \S+ 3500 ms/);
  const loud = [...whole.matchAll(/hit\d .*lands at \d+, (-?[\d.]+) LUFS there/g)].map(([, v]) => Number(v));
  assert.equal(loud.length, 3, whole);
  assert.ok(loud[1]! - loud[0]! > 4 && loud[2]! - loud[1]! > 4, `each is louder than the last: ${loud.join(', ')}`);
  const promised = Number(/In a file it is (-[\d.]+) LUFS/.exec(whole)?.[1]);
  const made = Number(/, (-[\d.]+) LUFS, peak/.exec(await call('export', { format: 'wav' }))?.[1]);
  assert.ok(Math.abs(promised - made) <= 0.2, `promised ${promised}, made ${made}`);
});

test('an expectation may allow for two ways, and is kept, forgotten or not even taken', async () => {
  const { call, member } = await film('Claims', {}, [text('title', 'One', { y: -100 }), text('line', 'Two', { y: 100 })]);
  const kept = () => ((member.place!.desk.film.plan?.expect ?? []) as Array<{ that: string }>).map((e) => e.that);
  const [either, neither, lost] = ['title.y == 5 or line.y == 100', 'title.y == 5 || line.y == 6', 'nobody.y == 1'];
  const said = await call('check', { expect: [either, neither, lost], keep: true });
  assert.match(said, /1 of 3 expectations hold/);
  assert.match(said, /FAILS {2}title\.y == 5 \|\| line\.y == 6: false on 120 of 120 frames.*none of it is true/);
  assert.ok(said.includes(`FAILS  ${lost}: cannot be tried`), said);
  assert.deepEqual(kept(), [either, neither], 'what cannot be tried would be in the way every time');
  assert.match(await call('check'), /1 of 2 expectations hold/, 'they are tried again without being asked for');
  await call('check', { expect: [neither], keep: false });
  assert.deepEqual(kept(), [either]);
});

test('an answer says from where times in a new group count, and letters may start by a rule', async () => {
  const { call, member } = await film('Groups', {}, [text('a', 'ONE', { at: 800 }), text('b', 'TWO', { at: 1200, y: 120 })]);
  assert.match(await call('edit', { edits: [{ group: ['a', 'b'], as: 'pair' }] }), /pair begins at 800 ms, with the first of its layers/);
  const rule = '40 + 10 * i';
  await call('edit', { edits: [{ set: 'a', units: [{ by: 'glyph', from: { y: { expr: rule } }, length: 300, step: 0 }] }] });
  const [pair] = member.place!.desk.film.layers as [Layer];
  assert.deepEqual((pair.layers![0]!.units as Array<{ from: object }>)[0]!.from, { y: rule }, 'kept as the bare text it always was');
});

test('library answers a page and a search in one call', async () => {
  const { call } = await film('Asking', {}, [text('a', 'One')]);
  const both = await call('library', { about: 'glow', search: 'rain' });
  assert.ok(both.startsWith(await call('library', { about: 'glow' })), 'the page first');
  assert.match(both, /Found for “rain”\n.*rain/i);
});

test('a still is sharp, or blurred as in the finished file when asked for', async () => {
  const { raw } = await film('Fast', { background: '#000000' }, [{ add: { id: 'bar', type: 'shape', width: 60, height: 300, fill: '#ffffff', x: [[0, -400], [400, 400, 'linear']] } }]);
  const greys = async (blur?: boolean) => {
    const shot = (await raw('look', { at: 200, width: 480, ...(blur === undefined ? {} : { blur }) })).content.find((c) => c.type === 'image') as unknown as { data: string };
    const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', '-', '-vf', 'crop=480:20:0:100', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], { input: Buffer.from(shot.data, 'base64') });
    return [...stdout].filter((v) => v > 40 && v < 215).length / 20; // in each row
  };
  const [still, moving] = [await greys(), await greys(true)];
  assert.ok(still <= 4 && moving >= 10, `${still} soft pixels in a row without blur, ${moving} with it`);
});
