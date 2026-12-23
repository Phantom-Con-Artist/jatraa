import assert from 'node:assert/strict';
import { test } from 'node:test';
import { movesOf, near, openPage, pageUrl, sampleUrl } from './helpers.ts';

test('all three kinds of motion are where they should be, in any order', async () => {
  const page = await openPage(pageUrl('three'));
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
  const page = await openPage(pageUrl('three'));
  const at = async (us: number) => { await page.seek(us); return Object.fromEntries((await page.inspect('div')).map((i) => [i.selector, i.animations[0]?.progress ?? i.box.x])); };
  const a = await at(600_010);
  const b = await at(600_011);
  assert.ok(near(b['#waapi']! - a['#waapi']!, 1 / 800_000, 1e-9));
  assert.equal(a['#raf'], b['#raf']);
});

test('a time typed one microsecond off a frame means that frame', async () => {
  const page = await openPage(pageUrl('three'));
  await page.seek(66_666);
  assert.equal(page.nowUs, 66_667);
});

test('picking a spot tells what is there and what it is part of', async () => {
  const page = await openPage(sampleUrl);
  await page.seek(3_000_000);
  const { box } = (await page.inspect('h1 span'))[0]!;
  const picked = await page.pick(box.x + box.width / 2, box.y + box.height / 2);
  assert.equal(picked!.selector, 'h1 > span:nth-of-type(1)');
  assert.deepEqual(picked!.within, ['h1', '.main', '#ticket']);
});

test('the same moment gives identical pixels, across runs and routes', async () => {
  const [one, two] = await Promise.all([openPage(pageUrl('three')), openPage(pageUrl('three'))]);
  for (const us of [350_000, 700_000, 1_200_000]) {
    await one.seek(us);
    await two.seek(us + 500_123);
    await two.seek(us);
    assert.ok((await one.screenshot()).equals(await two.screenshot()), `pixels differ at ${us}`);
  }
});

test('timing and easing are recovered', async () => {
  const page = await openPage(pageUrl('three'));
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
