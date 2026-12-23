import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filmed, find, movesOf, pageUrl, together } from './helpers.ts';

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

test('of several changes to the same motion, the latest one counts', async () => {
  const { session, call } = await together(pageUrl('three'));
  session.change({ selector: '#css', name: 'slide', durationMs: 500 });
  await call('patch', { selector: '#css', durationMs: 700 });
  session.decide(find(session, 'change').at(-1)!.id, true);
  session.change({ selector: '#css', name: 'slide', durationMs: 600 });
  const { timeline } = await filmed(session, session.state.shots.current!);
  assert.equal(movesOf(timeline!, '#css')[0]!.durationUs, 600_000);
});
