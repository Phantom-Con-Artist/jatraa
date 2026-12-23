import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffTimelines } from '../src/diff.ts';
import { movesOf, near, openPage, pageUrl, sampleUrl } from './helpers.ts';

test('GSAP stagger, easing, counter and spring are recovered from script motion', async () => {
  const page = await openPage(pageUrl('gsap'));
  const timeline = await page.record(0, 3_000_000);
  const bars = timeline.moves.filter((m) => m.changes.some((c) => c.prop === 'x'));
  assert.equal(bars.length, 4, JSON.stringify(timeline.moves));
  bars.forEach((bar, i) => {
    assert.equal(bar.easing.name, 'power3.out');
    assert.ok(near(bar.startUs, 300_000 + i * 100_000, 17_000), `start ${bar.startUs}`);
    assert.ok(near(bar.durationUs, 600_000, 5000), `duration ${bar.durationUs}`);
  });
  assert.equal(timeline.staggers.length, 1);
  assert.ok(near(timeline.staggers[0]!.gapUs, 100_000, 3000));

  const [count] = movesOf(timeline, '#count').filter((m) => m.changes[0]!.prop === 'text');
  // GSAP runs on Date, which is 5ms along at the first frame (see clock.ts).
  assert.deepEqual(count!.changes[0], { prop: 'text', from: 5, to: 1000 });

  const [ball] = movesOf(timeline, '#ball');
  assert.equal(ball!.easing.name, 'spring');
  assert.ok(near(ball!.easing.spring!.stiffness, 100, 2) && near(ball!.easing.spring!.damping, 10, 0.3), JSON.stringify(ball!.easing));
  assert.ok(near(ball!.overshoot!, 0.163, 0.003));
});

test('a click starts transitions, sound and a later toast, and end events fire', async () => {
  const page = await openPage(pageUrl('click'));
  await page.act({ type: 'click', selector: '#open' }, 500_000);
  const timeline = await page.record(0, 1_500_000);
  const panel = movesOf(timeline, '#panel');
  assert.deepEqual(panel.map((m) => m.changes[0]!.prop).sort(), ['opacity', 'transform']);
  for (const m of panel) {
    assert.equal(m.source, 'css-transition');
    assert.equal(m.durationUs, 300_000);
    assert.ok(near(m.startUs, 500_000, 17_000), `start ${m.startUs}`);
  }
  assert.equal(panel.find((m) => m.changes[0]!.prop === 'transform')!.easing.name, 'cubic-bezier(0.2, 0.8, 0.2, 1)');
  assert.equal(movesOf(timeline, '#spin')[0]!.iterations, 'infinite');
  const types = timeline.events.map((e) => e.type);
  assert.deepEqual([...types].sort(), ['action', 'appear', 'audio', 'text'], JSON.stringify(timeline.events));
  assert.ok(near(timeline.events.find((e) => e.type === 'appear')!.atUs, 750_000, 17_000));
  assert.ok(near(timeline.events.find((e) => e.type === 'text')!.atUs, 800_000, 34_000));
});

test('reversing a transition halfway is reported as an interruption', async () => {
  const page = await openPage(pageUrl('click'));
  await page.act({ type: 'click', selector: '#open' }, 500_000);
  await page.act({ type: 'click', selector: '#open' }, 650_000);
  const moves = movesOf(await page.record(0, 1_500_000), '#panel').filter((m) => m.changes[0]!.prop === 'opacity');
  assert.equal(moves.length, 2);
  assert.ok(near(moves[0]!.interruptedUs ?? null, 650_000, 34_000));
});

test('patches change motion until cleared', async () => {
  const page = await openPage(pageUrl('three'));
  await page.patch({ selector: '#css', durationMs: 400, easing: 'linear' });
  const [css] = movesOf(await page.record(0, 2_000_000), '#css');
  assert.deepEqual([css!.startUs, css!.endUs, css!.easing.name], [200_000, 600_000, 'linear']);
  await page.seek(400_000);
  assert.ok(near((await page.inspect('#css'))[0]!.box.x, 340, 0.1));
  assert.deepEqual(await page.patchReport(), [{ hits: 1 }]);
  await page.clearPatches();
  assert.equal(movesOf(await page.record(0, 2_000_000), '#css')[0]!.durationUs, 1_000_000);
});

test('a jump and the spring after it are told apart, and a change to every letter is told once', async () => {
  const page = await openPage(sampleUrl);
  const before = await page.record(0, 3_000_000);
  const stamp = movesOf(before, '#stamp').find((m) => m.easing.name === 'spring');
  assert.ok(stamp, JSON.stringify(movesOf(before, '#stamp')));
  const { stiffness, damping } = stamp.easing.spring!; // 420 and 20 in the page's script
  assert.ok(near(stiffness, 420, 42) && near(damping, 20, 2) && near(stamp.startUs, 2_050_000, 34_000), JSON.stringify(stamp));

  await page.patch({ selector: 'h1 span', durationMs: 450 });
  assert.deepEqual(diffTimelines(before, await page.record(0, 3_000_000)), ['6 × h1 > span transform, opacity: lasts 800ms → 450ms']);
});

test('motion that leaves no trace in the document is still timed to the frame', async () => {
  const page = await openPage(pageUrl('cssom'));
  const [veil] = movesOf(await page.record(0, 1_500_000), '#veil');
  assert.ok(near(veil!.startUs, 500_000, 17_000) && near(veil!.durationUs, 400_000, 17_000), JSON.stringify(veil));
  assert.equal(veil!.easing.name, 'linear');
});
