import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { callTool } from '../src/agent.ts';
import type { Change, Item } from '../src/feed.ts';
import { Session, type Agent } from '../src/session.ts';
import { Store } from '../src/store.ts';
import type { Take } from '../src/studio.ts';
import { movesOf, near, pageUrl } from './helpers.ts';

const size = { width: 640, height: 480, fps: 60 };

function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'jatraa-test-'));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true })); // after every session has closed
  return dir;
}

/** A session with a person at the window and one agent. */
async function together(url: string, store?: Store) {
  const session = new Session({ shared: true, store });
  after(() => session.close());
  await session.open('human', { url, ...size });
  const agent = session.join('Tester');
  session.news(agent);
  const call = async (name: string, input: Record<string, unknown> = {}) => {
    const { content, isError } = await callTool(session, agent, name, input, new AbortController().signal);
    return { text: content.map((c) => (c.type === 'text' ? c.text : '[image]')).join('\n'), isError };
  };
  return { session, agent, call };
}

const find = <T extends Item['type']>(session: Session, type: T) => session.state.items.filter((i): i is Extract<Item, { type: T }> => i.type === type);

const filmed = (session: Session, key: string) => new Promise<Take>((resolve) => {
  const check = () => { const take = session.studio!.takes.get(key); if (take?.done) { session.studio!.off('end', check); resolve(take); } };
  session.studio!.on('end', check);
  check();
});

test('a proposal waits for the human, and both hear what was decided', async () => {
  const { session, call } = await together(pageUrl('three'));
  const proposed = await call('patch', { selector: '#css', durationMs: 400, why: 'It drags' });
  assert.match(proposed.text, /Proposed as #\d+/);
  assert.match(proposed.text, /#css transform: lasts 1000ms → 400ms, ends 1200ms → 600ms/);
  const [change] = find(session, 'change');
  assert.equal(change!.status, 'pending');

  // Both versions are filmed, and accepting reuses the film instead of starting over.
  const { current, proposed: key } = session.state.shots;
  const [before, after] = await Promise.all([filmed(session, current!), filmed(session, key!)]);
  assert.equal(movesOf(before.timeline!, '#css')[0]!.durationUs, 1_000_000);
  assert.equal(movesOf(after.timeline!, '#css')[0]!.durationUs, 400_000);
  assert.equal(before.frames.size, before.timesUs.length);
  session.decide(change!.id, true);
  assert.equal(session.state.shots.current, key);
  assert.equal(session.state.shots.previous, current);
  assert.equal(session.state.shots.proposed, null);

  assert.match((await call('status')).text, /ACCEPTED, NOT IN THE SOURCE YET\n {2}#\d+ accepted.*lasts 400ms[\s\S]*SINCE YOUR LAST CALL\n {2}The human accepted #\d+/);
  assert.ok(!/SINCE/.test((await call('status')).text), 'news is told once');
});

test('an agent cannot decide for the human', async () => {
  const { session, call } = await together(pageUrl('three'));
  await call('patch', { selector: '#css', durationMs: 400 });
  for (const name of ['decide', 'answer', 'change']) assert.equal((await call(name, { id: find(session, 'change')[0]!.id, accept: true })).isError, true);
  assert.equal(find(session, 'change')[0]!.status, 'pending');
});

test('patches that do nothing or make no sense are not proposed', async () => {
  const { session, call } = await together(pageUrl('three'));
  assert.match((await call('patch', { selector: '#raf', durationMs: 400 })).text, /Nothing matched/);
  const bad = await call('patch', { selector: '#css', easing: 'bouncy' });
  assert.equal(bad.isError, true);
  assert.match(bad.text, /not valid.*bouncy/);
  assert.equal(find(session, 'change').length, 0);
});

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

test('notes, questions and waiting', async () => {
  const { session, agent, call } = await together(pageUrl('three'));
  const waiting = call('wait', { seconds: 20 });
  await new Promise((done) => setTimeout(done, 50));
  assert.equal(session.state.agents[0]!.waiting, true);
  session.note('human', { text: 'Too slow', atUs: 700_000, selector: '#css' });
  assert.match((await waiting).text, /The human wrote #\d+ at 700ms on #css: Too slow/);
  const [note] = find(session, 'note');
  assert.equal(note!.seen, true);

  await call('note', { text: 'Shortened it', replyTo: note!.id, done: true });
  assert.equal(find(session, 'note')[0]!.done, true);

  const asking = call('ask', { question: 'Bouncy or calm?', options: ['Bouncy', 'Calm'], waitSeconds: 20 });
  await new Promise((done) => setTimeout(done, 50));
  session.answer(find(session, 'question')[0]!.id, 'Calm');
  assert.match((await asking).text, /They answered: Calm/);
  assert.equal(session.news(agent).length, 0);
});

test('asking for script-driven motion becomes one request that keeps up with the human', async () => {
  const { session, call } = await together(pageUrl('three'));
  const wish = { selector: '#raf', atUs: 0, props: 'x', startUs: 0 };
  session.wish({ ...wish, text: 'x: last 900ms instead of 1500ms', durationUs: 900_000 });
  session.wish({ ...wish, text: 'x: last 700ms instead of 1500ms', durationUs: 700_000 });
  const { text } = await call('status');
  assert.match(text, /OPEN NOTES\n {2}#\d+ request from the human at 0ms on #raf: x: last 700ms/);
  assert.equal(text.match(/The human asks/g)?.length, 1);
  assert.ok(!text.includes('900ms'));
});

test('the human can change, undo and redo', async () => {
  const { session } = await together(pageUrl('three'));
  session.change({ selector: '#css', name: 'slide', durationMs: 500 });
  session.change({ selector: '#css', name: 'slide', delayMs: 100 });
  const patches = () => find(session, 'change').map((c: Change) => c.patch);
  assert.deepEqual(patches(), [{ selector: '#css', name: 'slide', durationMs: 500, delayMs: 100 }]);
  session.undo();
  assert.deepEqual(patches(), [{ selector: '#css', name: 'slide', durationMs: 500 }]);
  session.undo();
  assert.deepEqual(patches(), []);
  session.redo();
  assert.equal(patches().length, 1);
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

test('an action that cannot work is refused with a reason', async () => {
  const { session } = await together(pageUrl('click'));
  await assert.rejects(session.act('human', { type: 'click', selector: '#missing' }, 200_000), /Could not click #missing at 200ms/);
  assert.equal(session.state.actions.length, 0);
});

test('curves and boxes are there for drawing', async () => {
  const { session } = await together(pageUrl('gsap'));
  const { timeline } = await filmed(session, session.state.shots.current!);
  const [ball] = movesOf(timeline!, '#ball');
  assert.ok(near(Math.max(...ball!.curve!), 1.163, 0.02), `peak ${Math.max(...ball!.curve!)}`);
  const boxes = timeline!.boxes![ball!.element]!;
  assert.ok(near(boxes[0]![2], 300, 0.1) && near(boxes.at(-1)![2], 100, 0.1), JSON.stringify([boxes[0], boxes.at(-1)]));
});

const agents: Agent[] = [];
test('news nobody heard waits for the first agent to arrive', async () => {
  const session = new Session({ shared: true });
  after(() => session.close());
  session.note('human', { text: 'Anyone there?' });
  agents.push(session.join('First'));
  assert.equal(session.news(agents[0]!).length, 1);
  agents.push(session.join('Second'));
  assert.equal(session.news(agents[1]!).length, 0);
});
