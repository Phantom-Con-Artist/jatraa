import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { Change } from '../src/feed.ts';
import { Session, type Agent } from '../src/session.ts';
import { filmed, find, movesOf, near, pageUrl, together } from './helpers.ts';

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
