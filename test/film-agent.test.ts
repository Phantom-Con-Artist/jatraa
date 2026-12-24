import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import './own-cache.ts';
import { callTool, INSTRUCTIONS, TOOLS, type ToolName } from '../src/film/agent.ts';
import { vet } from '../src/film/host/toolbox.ts';
import { Workshop } from '../src/film/workshop.ts';
import { findProgram, run } from '../src/programs.ts';
import { folder } from './helpers.ts';

/** A workshop with one agent in it. */
function studio(shared = false) {
  const own = folder();
  const workshop = new Workshop({ shared, data: join(own, 'data'), home: join(own, 'films') });
  after(() => workshop.close());
  const agent = (name: string) => {
    const member = workshop.join(name, own);
    const raw = (tool: ToolName, input: object = {}) => callTool(workshop, member, tool, input, new AbortController().signal);
    const call = async (tool: ToolName, input: object = {}) => {
      const { content, isError } = await raw(tool, input);
      const words = content.map((c) => (c.type === 'text' ? c.text : '[picture]')).join('\n');
      assert.ok(!isError, words);
      return words;
    };
    const refused = async (tool: ToolName, input: object = {}) => { const { content, isError } = await raw(tool, input); assert.ok(isError, 'should have been refused'); return content.map((c) => (c.type === 'text' ? c.text : '')).join('\n'); };
    return { member, call, refused };
  };
  return { own, workshop, agent };
}

test('what agents are told at the start is not cut off by their clients', () => {
  assert.ok(INSTRUCTIONS.length < 2000, `${INSTRUCTIONS.length}`);
  for (const [name, { description }] of Object.entries(TOOLS)) assert.ok(description.length < 2000, `${name} ${description.length}`);
});

test('an agent makes a film, reads where things are, and proves what it says', async () => {
  const { own, agent } = studio();
  const { member, call, refused } = agent('Claude Code');
  assert.match(await refused('edit', { edits: [] }), /No film is open\. Start one with/);
  assert.match(await call('film', { create: { name: 'Tea', width: 960, height: 540, length: '4s' } }), /Tea[\s\S]*There are no layers yet/);
  const made = await call('edit', { what: 'Title and card', see: true, edits: [
    { film: { values: { accent: '#ff7a45' } } }, { mark: 'drop', at: 2000 },
    { add: { id: 'title', type: 'text', text: 'Good morning', y: -120 } }, { fit: 'title', width: 700 },
    { add: { id: 'card', type: 'shape', width: 400, height: 120, y: 120, fill: '$accent' } }, { move: 'lift', on: 'card' }, { land: 'card', on: 'drop' },
  ] });
  assert.match(made, /Step 1: Title and card[\s\S]*title\.size went from 120 to [\d.]+ so that it fits/);
  assert.match(made, /At 2\.\d+ s[\s\S]*card/, 'says where the card is once it has landed');
  assert.match(made, /\[picture\]/);
  const box = /title .*?(\d+)×\d+/.exec(await call('measure', { what: 'layers', at: 3000 }));
  assert.ok(Math.abs(Number(box?.[1]) - 700) <= 6, `the title is ${box?.[1]} wide`);

  assert.match(await refused('edit', { edits: [{ set: 'titel', x: 5 }] }), /Did you mean “?"?title/);
  assert.match(await refused('look', { colour: 'red' }), /colour/);
  assert.match(await call('edit', { dry: true, edits: '[{"set": "title", "x": 5}]' }), /It would work and change:\n {2}title: x 5/);
  assert.match(await call('edit', { edits: [{ set: 'title', tracking: 0.01 }], see: ['drop', 500, 'drop'] }), /\[picture\][\s\S]*0\.500 s \(f15\)[\s\S]*2\.000 s \(f60\)/, 'shows the moments it was asked for');
  assert.match(await call('edit', { edits: [{ add: { id: 'broken', type: 'shader', code: 'vec4 paint(vec2 p, vec2 uv, float t) { return vec4(nope, 1.0); }' } }] }), /CANNOT BE DRAWN[\s\S]*nope/);
  assert.match(await call('history', { do: 'undo' }), /Took back step \d+: Added broken/);

  const checked = await call('check', { keep: true, expect: ['card.left > film.left', { that: 'title.bottom < card.top', from: 'drop' }, { that: 'card.y < 0', at: 3000 }] });
  assert.match(checked, /2 of 3 expectations hold[\s\S]*FAILS {2}card\.y < 0/);
  assert.match(await call('film'), /"that": "title\.bottom < card\.top"/, 'they stay with the film');
  assert.match(await call('measure', { what: 'motion', layers: ['card'] }), /card[\s\S]*y/);
  assert.match(await call('library', { about: 'rise' }), /rise/);
  assert.match(await refused('talk', { say: 'Hello' }), /Nobody is there/);

  const exported = await call('export', { quality: 'draft', width: 480 });
  const file = /ready: (.*)/.exec(exported)?.[1] ?? '';
  assert.ok(existsSync(file) && file.startsWith(member.place!.folder), exported);
  assert.ok(file.startsWith(own));
});

test('an agent is told where things are inside a compound clip that is trimmed and plays faster', async () => {
  const { agent } = studio();
  const { call } = agent('Claude Code');
  await call('film', { create: { name: 'Nested', width: 640, height: 360, length: '10s' } });
  await call('edit', { edits: [
    { add: { id: 'V1', type: 'group', track: 'picture' } }, { add: { id: 'red', type: 'shape', width: 640, height: 360, fill: '#aa0000', length: 4000 }, in: 'V1' },
    { add: { id: 'blue', type: 'shape', width: 640, height: 360, fill: '#0000aa', at: 4000, length: 4000 }, in: 'V1' }, { group: ['red', 'blue'], as: 'scene' },
    { trim: 'scene', from: 2000, ripple: true }, { speed: 'scene', by: 2, ripple: true },
  ] });
  // blue began at 4 s, 2 s were cut off before it, and the rest plays twice as fast.
  const made = await call('edit', { edits: [{ add: { id: 'label', type: 'text', text: 'Hi', size: 40, at: 4000, length: 1000, x: [[0, -100], [400, 100, 'linear']] }, in: 'scene' }] });
  assert.match(made, /At 1\.[23]\d* s[\s\S]*label/, made);
  assert.match(await call('film'), /label  text “Hi” .*1000–1500/);
});

test('an agent reads the scopes and sees where an effect works', async () => {
  const { agent } = studio();
  const { call, refused } = agent('Claude Code');
  await call('film', { create: { name: 'Scopes', width: 320, height: 180, length: '4s', background: '#808080' } });
  await call('edit', { edits: [{ add: { id: 'sky', type: 'shape', width: 160, height: 180, x: -80, fill: '#2050c0' } }, { add: { id: 'sun', type: 'shape', width: 80, height: 180, x: 40, fill: '#ffd080', at: 2000 } }, { set: 'sky', grade: { exposure: 1, mask: 'line', maskSoftness: 0 } }] });
  const seen = await call('look', { as: 'scopes', at: [1000, 3000] });
  assert.match(seen, /1\.000 s[\s\S]*3\.000 s[\s\S]*\[picture\]|\[picture\][\s\S]*1\.000 s[\s\S]*3\.000 s/);
  const numbers = await call('measure', { what: 'color', at: 3000 });
  assert.match(numbers, /On the scopes[\s\S]*bright parts leaning to orange[\s\S]*50% of the picture has a channel at its end/, 'the upper half of the sky and the sun');
  assert.match(await call('look', { reveal: 'sky.grade', at: 1000 }), /\[picture\]/);
  assert.match(await refused('look', { reveal: 'sky.glow' }), /sky has no effect "glow"\. It has sky\.grade/);
  assert.match(await refused('look', { as: 'scopes', at: [0, 500, 1000, 1500, 2000] }), /four|4/);
  assert.match(await refused('edit', { edits: [{ set: 'sky', grade: { curveAll: [[0, 0], [0.5, 1.4], [1, 1]] } }] }), /sky\.grade\.curveAll: the second number of a point is from 0 to 1, not 1\.4/);
  assert.match(await refused('edit', { edits: [{ set: 'sky', grade: { maskWidht: 5 } }] }), /Did you mean "mask/);
  assert.match(await call('library', { about: 'masks' }), /reveal/);
});

test('a person points at a place in the film, and the agent does what they want there', async () => {
  const { workshop, agent } = studio(true);
  const { member, call, refused } = agent('Claude Code');
  await call('film', { create: { name: 'Pointing', width: 640, height: 360, length: 3000 } });
  assert.equal(workshop.shown, member.place, 'what the agent makes comes into the empty window');
  await call('edit', { edits: [{ add: { id: 'sky', type: 'shape', width: 640, height: 360, fill: '#224466' } }, { add: { id: 'sun', type: 'shape', shape: 'ellipse', width: 80, height: 80, x: 200, y: -80, fill: '#ffcc00' } }] });
  const { desk } = member.place!;

  const asked = desk.request('Bigger, and redder', { T: 1000, region: [150, -130, 100, 100] });
  const heard = await callTool(workshop, member, 'film', {}, new AbortController().signal);
  const words = heard.content.map((c) => (c.type === 'text' ? c.text : '[picture]')).join('\n');
  assert.match(words, new RegExp(`Open requests of the person\\n {2}${asked.id} at 1\\.00 s`));
  assert.match(words, new RegExp(`SINCE YOUR LAST CALL[\\s\\S]*REQUEST ${asked.id} of the person[\\s\\S]*Bigger, and redder[\\s\\S]*In the marked area, the topmost first:\\n {2}sun[\\s\\S]*sky[\\s\\S]*\\[picture\\]`));

  await call('talk', { take: asked.id });
  const other = agent('Codex');
  assert.match(await other.refused('talk', { take: asked.id }), /Claude Code is already doing request/);
  await call('edit', { for: asked.id, what: 'A bigger, redder sun', edits: [{ set: 'sun', width: 140, height: 140, fill: '#ff5522' }] });
  assert.match(await refused('talk', { done: asked.id }), /Tell them with "say"/);
  const notices: string[] = [];
  desk.on('notice', (text) => notices.push(text));
  await call('talk', { done: asked.id, say: 'The sun is 140 px wide now and orange red.' });
  assert.deepEqual([asked.task, asked.taken, asked.steps!.length, desk.requests.length], ['done', 'Claude Code', 1, 0]);
  assert.match(notices[0]!, /orange red/);
  assert.match(await call('look', { as: 'before', step: asked.steps![0] }), /\[picture\][\s\S]*% of the picture differs/);

  desk.reopen(asked.id, 'Too red now');
  const again = await call('film');
  assert.match(again, /not content with it yet: Too red now/);
  assert.match(again, /\[picture\]/, 'with the place once more');

  // Questions wait for the person, and what they do in between comes along.
  const answer = call('talk', { ask: 'Which red?', options: ['Brick', 'Tomato'] });
  await new Promise<void>((resolve) => { const look = () => { const ask = desk.log.find((e) => e.kind === 'ask'); if (!ask) { setTimeout(look, 10); return; } desk.answer(ask.id, 'Tomato'); resolve(); }; look(); });
  assert.match(await answer, /They answered: Tomato/);
  desk.edit(null, [{ set: 'sun', locked: true }]);
  assert.match(await refused('edit', { edits: [{ set: 'sun', x: 0 }] }), /sun is locked, and only the person can unlock it/);
});

test('programs keep to the files of the film', async () => {
  for (const args of [['/etc/hostname', 'a.png'], ['../other/a.png', 'a.png'], ['~/a.png', 'a.png'], ['label:@note.txt', 'a.png'], ['https://example.com/a.png', 'a.png'], ['-script', 'a.msl'], ['screenshot:', 'a.png'], ['media/a.png', 'film.json'], ['media/a.png', '.jatraa/a.png'], ['media/a.png', '-write', '/tmp/x.png', 'b.png']]) assert.throws(() => vet('magick', args), /may not run/, args.join(' '));
  for (const args of [['-i', 'http://example.com/a.mp4', 'a.mp4'], ['-f', 'x11grab', '-i', ':0', 'a.mp4'], ['-i', 'a.mp4', '-vf', 'movie=/etc/passwd', 'b.mp4'], ['-i', 'concat:a.ts|b.ts', 'c.mp4'], ['-i', 'a.mp4', 'tcp://example.com:80'], ['-safe', '0', '-f', 'concat', '-i', 'list.txt', 'c.mp4']]) assert.throws(() => vet('ffmpeg', args), /may not run/, args.join(' '));
  assert.throws(() => vet('magick', ['media/a.png', '-negate', 'media/a.png'], ['media/a.png']), /is used by the film\. Write to a new file/);
  for (const args of [['media/a.png', '-resize', '50%', '-modulate', '100,0', 'media/b.png'], ['media/a.png', '(', '+clone', '-blur', '0x8', ')', '-compose', 'over', '-composite', 'b.webp']]) vet('magick', args);
  vet('ffmpeg', ['-i', 'media/a.mp4', '-filter_complex', '[0:v]scale=640:-2,split[a][b];[b]palettegen[p];[a][p]paletteuse', '-ss', '00:00:01.5', 'b.gif']);

  const { own, agent } = studio();
  const { member, call, refused } = agent('Codex');
  await call('film', { create: { name: 'Files', length: 1000 } });
  writeFileSync(join(own, 'red.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#f00"/></svg>');
  assert.match(await call('media', { add: 'red.svg', note: 'made here' }), /Added: red \(image, 40×20/, 'from where the agent was started');
  assert.match(await call('media', { run: { program: 'magick', args: ['-size', '64x32', 'gradient:#ff0000-#0000ff', 'media/blend.png'] }, add: 'media/blend.png' }), /Made media\/blend\.png[\s\S]*Added: blend \(image, 64×32/);
  assert.match(await refused('media', { run: { program: 'magick', args: ['media/blend.png', '-negate', 'media/blend.png'] } }), /is used by the film/);
  assert.match(await call('library', { palette: { from: 'blend' } }), /accent/);
  assert.equal(JSON.parse(readFileSync(join(member.place!.folder, 'film.json'), 'utf8')).name, 'Files');
});

test('films are found by name, and everyone knows where the others are', async () => {
  const { workshop, agent } = studio(true);
  const one = agent('Claude Code');
  await one.call('film', { create: { name: 'Rain' } });
  const first = one.member.place!;
  await one.call('film', { create: { name: 'Rain' } });
  assert.notEqual(one.member.place!.folder, first.folder, 'a second film of the same name gets its own folder');
  assert.equal(workshop.shown, first, 'the window keeps what the person has open');

  const two = agent('Claude Code');
  assert.equal(two.member.place, first, 'who comes in joins the film in the window');
  await two.call('film', { open: one.member.place!.folder });
  assert.equal(two.member.guest!.name, 'Claude Code 2');
  assert.match(await one.call('film'), /Also in this film: Claude Code 2/);

  workshop.show(null);
  workshop.show(first);
  assert.match(await one.call('film'), /The person now has another film open, “Rain”/);
  assert.match(await one.call('film', { list: true }), /“Rain” {2}1920×1080/);
  assert.match(await one.refused('film', { open: 'Snow' }), /There is no film “Snow”\. There are “Rain”/);
  workshop.leave(two.member);
  assert.deepEqual(one.member.place!.desk.guests.map((g) => g.name), ['Claude Code']);
  workshop.forget(first.folder);
  assert.ok(workshop.films().some((f) => f.folder === first.folder), 'films in the films folder are always known');
});

const withoutColour = (() => { try { findProgram('ociobakelut'); return false; } catch (error) { return (error as Error).message; } })();
test('an agent takes colours from a picture, reads log footage and saves a look', { skip: withoutColour }, async () => {
  const { agent } = studio(true);
  const { member, call, refused } = agent('Claude Code');
  await call('film', { create: { name: 'Colours', width: 320, height: 180, length: 1000 } });
  const { desk } = member.place!;
  await run('magick', ['-size', '64x36', 'gradient:#ffb060-#2a1008', join(desk.folder, 'dusk.png')]);
  await call('media', { add: 'dusk.png' });
  await call('edit', { edits: [{ add: { id: 'sky', type: 'shape', width: 320, height: 180, fill: '#40566e' } }, { add: { id: 'shot', type: 'image', src: 'dusk', width: 160 } }] });
  assert.match(await call('color', { view: 'film' }), /rolls off/);
  await call('edit', { edits: [{ look: 'warm print' }] });
  assert.match(await call('color', { like: 'dusk', amount: 0.7 }), /The film: colours like dusk/);
  assert.match(await call('color', { recorded: 's-log3', on: ['shot'] }), /shot is now read as S-Log3/);
  assert.deepEqual(desk.film.layers.map((l) => l.id), ['sky', 'shot', 'match', 'look', 'view'], 'each has its place above the picture');
  assert.match(await call('color', { save: 'look' }), /renders.*\.cube/);
  assert.match(await refused('color', { recorded: 'S-Log3' }), /with "on"/);
  assert.match(await refused('color', {}), /Say one of/);
  await call('color', { view: 'plain' });
  desk.edit(null, [{ add: { id: 'view', type: 'shape' } }]);
  assert.match(await refused('color', { view: 'film' }), /something else/);
  await call('color', { view: 'plain' });
  assert.ok(desk.film.layers.some((l) => l.id === 'view'), 'a layer that only has the same name stays');
});
