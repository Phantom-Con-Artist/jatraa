import assert from 'node:assert/strict';
import { test } from 'node:test';
import { movesOf, near, openPage } from './helpers.ts';

test('all three kinds of motion are where they should be, in any order', async () => {
  const page = await openPage('three');
  const expected: Array<[number, number, number, number]> = [
    [1_200_000, 640, 565, 520], [0, 40, 40, 40], [700_000, 450.8, 190, 320], [350_000, 181.5, 40, 180], [2_000_000, 640, 640, 640],
  ];
  for (const [us, css, waapi, raf] of expected) {
    await page.seek(us);
    const x = Object.fromEntries((await page.inspect('div')).map((i) => [i.selector, i.box.x]));
    assert.ok(near(x['#css']!, css, 0.1) && near(x['#waapi']!, waapi, 0.1) && near(x['#raf']!, raf, 0.1), `${us}: ${JSON.stringify(x)}`);
  }
});

test('one microsecond moves CSS motion, but not past what scripts have drawn', async () => {
  const page = await openPage('three');
  const at = async (us: number) => { await page.seek(us); return Object.fromEntries((await page.inspect('div')).map((i) => [i.selector, i.animations[0]?.progress ?? i.box.x])); };
  const a = await at(600_010);
  const b = await at(600_011);
  assert.ok(near(b['#waapi']! - a['#waapi']!, 1 / 800_000, 1e-9));
  assert.equal(a['#raf'], b['#raf']);
});

test('the same moment gives identical pixels, across runs and routes', async () => {
  const [one, two] = await Promise.all([openPage('three'), openPage('three')]);
  for (const us of [350_000, 700_000, 1_200_000]) {
    await one.seek(us);
    await two.seek(us + 500_123);
    await two.seek(us);
    assert.ok((await one.screenshot()).equals(await two.screenshot()), `pixels differ at ${us}`);
  }
});

test('timing and easing are recovered', async () => {
  const page = await openPage('three');
  const timeline = await page.record(0, 2_000_000);
  assert.equal(timeline.moves.length, 3);
  const [css] = movesOf(timeline, '#css');
  assert.deepEqual([css!.startUs, css!.endUs, css!.easing.name, css!.precision], [200_000, 1_200_000, 'ease-out', 'declared']);
  const [waapi] = movesOf(timeline, '#waapi');
  assert.deepEqual([waapi!.startUs, waapi!.endUs, waapi!.easing.name], [500_000, 1_300_000, 'linear']);
  const [raf] = movesOf(timeline, '#raf');
  assert.equal(raf!.easing.name, 'linear');
  assert.ok(near(raf!.startUs, 0, 500) && near(raf!.endUs, 1_500_000, 500));
});
