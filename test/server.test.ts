import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { pageAddress } from '../src/address.ts';
import { BrowserCapture } from '../src/browser.ts';
import { movesOf, near } from './helpers.ts';

/** Serves a page whose data takes a while, and which can tell the browser to reload, as dev servers do. */
async function serve(answers: { delayMs: () => number; body: () => string }) {
  const server = createServer((request, response) => {
    if (request.url === '/slow') setTimeout(() => { response.setHeader('content-type', 'application/json'); response.end('{"text":"ready"}'); }, answers.delayMs());
    else { response.setHeader('content-type', 'text/html'); response.end(answers.body()); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

const reveal = readFileSync(new URL('./pages/reveal.html', import.meta.url), 'utf8');

test('slow answers arrive at the same moment in every run', async () => {
  let delay = 20;
  const url = await serve({ delayMs: () => delay, body: () => reveal });
  const page = await BrowserCapture.open(url, { width: 640, height: 480 });
  after(() => page.close());
  const starts: number[] = [];
  for (delay of [20, 400]) {
    const timeline = await page.record(0, 1_000_000);
    starts.push(movesOf(timeline, '#data').find((m) => m.source === 'css-transition')!.startUs);
    assert.ok(timeline.events.some((e) => e.type === 'text' && e.detail.includes('ready')));
  }
  assert.equal(starts[0], starts[1]);
  assert.ok(near(starts[0]!, 300_000, 40_000), `starts at ${starts[0]}`);
});

test('elements revealed by scrolling animate', async () => {
  const url = await serve({ delayMs: () => 0, body: () => reveal });
  const page = await BrowserCapture.open(url, { width: 640, height: 480 });
  after(() => page.close());
  await page.act({ type: 'scroll', y: 1000 }, 200_000);
  const [card] = movesOf(await page.record(0, 1_000_000), '#card');
  assert.equal(card!.durationUs, 400_000);
  assert.ok(near(card!.startUs, 200_000, 60_000), `starts at ${card!.startUs}`);
});

test('a page that a dev server reloads is followed, and one that leaves is reported', async () => {
  let version = 1;
  const url = await serve({ delayMs: () => 0, body: () => `<!doctype html><style>#a{width:9px;height:9px;animation:x ${version}s}@keyframes x{to{opacity:0}}</style><div id="a"></div><a id="out" href="/elsewhere">go</a>` });
  const page = await BrowserCapture.open(url, { width: 640, height: 480 });
  after(() => page.close());
  await page.seek(200_000);
  version = 2;
  const [client] = await page.browser.browserContexts().at(-1)!.pages();
  await Promise.all([client!.waitForNavigation(), client!.evaluate(() => location.reload())]);
  await page.seek(300_000);
  assert.equal(movesOf(await page.record(0, 2_500_000), '#a')[0]!.durationUs, 2_000_000);
  await page.act({ type: 'click', selector: '#out' }, 100_000).catch(() => {});
  await assert.rejects(async () => { await page.act({ type: 'click', selector: '#out' }, 100_000); await page.seek(900_000); }, /went to .*elsewhere/);
});

test('addresses are understood the way people type them', () => {
  assert.equal(pageAddress('localhost:5173'), 'http://localhost:5173/');
  assert.equal(pageAddress('app:3000/x'), 'http://app:3000/x');
  assert.equal(pageAddress(' example.com/a?b=1 '), 'https://example.com/a?b=1');
  assert.equal(pageAddress('https://gsap.com'), 'https://gsap.com/');
  assert.match(pageAddress('test/pages/three.html'), /^file:\/\/\/.*three\.html$/);
  assert.throws(() => pageAddress('/no/such/file.html'), /There is no file/);
  assert.throws(() => pageAddress('indx.html'), /There is no file/);
  assert.throws(() => pageAddress('hello world'), /not an address/);
});
