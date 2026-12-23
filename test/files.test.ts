import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Store } from '../src/store.ts';
import { filmed, find, folder, pageUrl, together } from './helpers.ts';

test('an accepted change is checked against the source once the agent has edited it', async () => {
  const file = join(folder(), 'page.html');
  copyFileSync(fileURLToPath(pageUrl('three')), file);
  const { session, call } = await together(pathToFileURL(file).href);
  await call('patch', { selector: '#css', durationMs: 400 });
  const { id } = find(session, 'change')[0]!;
  assert.equal((await call('reload', { applied: [id] })).isError, true, 'not accepted yet');
  session.decide(id, true);

  // First a wrong edit, then the right one.
  const source = readFileSync(file, 'utf8');
  writeFileSync(file, source.replace('slide 1s', 'slide .5s'));
  const wrong = await call('reload', { applied: [id] });
  assert.match(wrong.text, /does not match what was approved.*:\n {2}#css transform: lasts 400ms → 500ms/);
  assert.equal(find(session, 'change')[0]!.status, 'accepted');
  writeFileSync(file, source.replace('slide 1s', 'slide .4s'));
  assert.match((await call('reload', { applied: [id] })).text, /moves exactly as approved/);
  assert.equal(find(session, 'change')[0]!.status, 'applied');
});

test('saving a local file reloads the page for both', async () => {
  const file = join(folder(), 'page.html');
  copyFileSync(fileURLToPath(pageUrl('three')), file);
  const { session, agent } = await together(pathToFileURL(file).href);
  await filmed(session, session.state.shots.current!);
  writeFileSync(file, readFileSync(file, 'utf8').replace('/1500,1)', '/500,1)'));
  await session.wait(agent, 8000);
  const [news] = session.news(agent);
  assert.match(news!, /The source changed on disk[\s\S]*#raf x: lasts 1500ms → 500(\.\d+)?ms/);
});

test('work on a page is there again after closing', async () => {
  const store = new Store(folder());
  const { session } = await together(pageUrl('click'), store);
  session.setRange(0, 1_500_000);
  await session.act('human', { type: 'click', selector: '#open' }, 500_000);
  session.note('human', { text: 'Remember me' });
  session.change({ selector: '#spin', durationMs: 400 });
  await session.close();

  const { session: next, call } = await together(pageUrl('click'), store);
  assert.deepEqual(next.range, { fromUs: 0, toUs: 1_500_000 });
  assert.match((await call('describe', { toMs: 1500 })).text, /#panel .*opacity 0 → 1[\s\S]*click #open/);
  assert.equal(find(next, 'note')[0]!.text, 'Remember me');
  assert.equal(store.recent()[0]!.url, pageUrl('click'));
});
