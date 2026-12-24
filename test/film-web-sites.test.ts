import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { Seen } from '../src/film/draw/measure.ts';
import { newFilm } from '../src/film/format.ts';
import { Camera } from '../src/film/host/camera.ts';
import { Pages } from '../src/film/host/pages.ts';
import { LocalServer } from '../src/film/host/server.ts';
import { readFilm } from '../src/film/project.ts';

/** Websites as layers. They are stand-ins that lie where fetched ones are kept, so nothing here goes out into the net. */
const [W, H] = [320, 180];
const folder = mkdtempSync(join(tmpdir(), 'jatraa-sites-'));
let server: LocalServer;
let camera: Camera;
let pages: Pages;
let net: Server;
const asked: string[] = [];
before(async () => {
  net = createServer((request, response) => { asked.push(request.url!); response.setHeader('content-type', 'text/html'); response.end('<!doctype html><title>Live</title><body style="margin:0;background:#0a0"><h1 id="w">from the net</h1>'); });
  await new Promise<void>((done) => { net.listen(0, '127.0.0.1', done); });
  server = await LocalServer.start(); pages = new Pages(server, folder); camera = await Camera.open(server);
});
after(async () => { await camera.close(); await pages.close(); server.close(); net.close(); rmSync(folder, { recursive: true, force: true }); });

const put = (url: string, type: string, body: string | Buffer, more: object = {}) => pages.kept.put(url, { status: 200, type, body: Buffer.from(body as string), from: url, ...more });
const page = (body: string, head = '') => `<!doctype html><html><head><meta charset="utf-8">${head}</head><body style="margin:0;font:16px/20px Inter">${body}</body></html>`;
const svg = (color: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="${color}"/></svg>`;
type Remarks = Record<string, Array<{ kind: string; text: string }>>;
const part = (id: string) => ({ id, type: 'element', select: `#${id}` });
const act = (id: string, what: string, more: object) => ({ id, type: 'act', do: what, ...more });
const load = (src: string, layers: object[]) => camera.load(readFilm({ ...newFilm('test', { width: W, height: H, background: '#000000', length: 8000 }), layers: [{ id: 'site', type: 'web', src, layers }] }));
const says = async (id: string, T: number) => (await camera.json<Seen[]>('seen', { T })).find((s) => s.id === id)?.text;
const remarks = async () => { const { problems, remarks } = await camera.json<{ problems: object; remarks: Remarks }>('problems'); assert.deepEqual(problems, {}); return (remarks.site ?? []).map((r) => `${r.kind}: ${r.text}`); };
const pixel = async (T: number, x: number, y: number) => { const { body } = await camera.ask('frame', { T, scale: 1, pixels: 'rgba', bare: false }); return [...body.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)].join(','); };

const SHOP = 'https://www.shop.test/en';
test('stand-ins are laid out', () => {
  put('https://shop.test/', 'text/html', page(`
    <div id="bg" style="height:20px"></div><div id="icon" style="height:20px"></div><div id="moved" style="height:20px"></div>
    <p id="hello" style="margin:0">?</p>
    <a id="price" href="https://www.shop.test/en/pricing#plans">Prices</a> <a id="rel" href="about">About</a> <a id="gone" href="/gone">Gone</a> <a id="far" href="https://elsewhere.test/">Elsewhere</a>
    <script src="https://www.googletagmanager.com/gtag/js?id=1"></script>
    <script>
      const n = Number(localStorage.getItem('visits') ?? 0) + 1; localStorage.setItem('visits', n); document.cookie = 'seen=' + n + '; path=/; max-age=1000'; sessionStorage.last = 'home';
      document.querySelector('#hello').textContent = 'visit ' + n + ' ' + document.cookie + ' ' + location.pathname;
    </script>
    <script type="module">import { word } from 'https://cdn.test/pack'; document.querySelector('#hello').append(' ' + word);</script>`,
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><link rel="stylesheet" href="css/main.css"><link rel="stylesheet" href="https://cdn.test/lib/css/all.css"><link rel="stylesheet" href="https://cdn.test/moved">'), { from: `${SHOP}/` });
  put(`${SHOP}/css/main.css`, 'text/css', '#bg{background:url(../img/bg.svg)}');
  put(`${SHOP}/img/bg.svg`, 'image/svg+xml', svg('#f00'));
  put('https://cdn.test/lib/css/all.css', 'text/css', '#icon{background:url("../img/icon.svg")}');
  put('https://cdn.test/lib/img/icon.svg', 'image/svg+xml', svg('#0f0'));
  put('https://cdn.test/moved', 'text/css', '#moved{background:url(dot.svg)}', { from: 'https://cdn.test/moved@2/dist/index.css' });
  put('https://cdn.test/moved@2/dist/dot.svg', 'image/svg+xml', svg('#00f'));
  put('https://cdn.test/pack', 'text/javascript', 'import { word } from "./word.js"; export { word };', { from: 'https://cdn.test/pack@3/lib/main.js' });
  put('https://cdn.test/pack@3/lib/word.js', 'text/javascript', 'export const word = "module";');
  put(`${SHOP}/pricing`, 'text/html', page('<h1 id="plans" style="margin:600px 0 0">Plans</h1><p id="was" style="margin:0"></p><p style="height:900px">…</p><script>document.querySelector("#was").textContent = "after " + sessionStorage.last + ", visits " + localStorage.visits</script>'));
  put(`${SHOP}/about`, 'text/html; charset=windows-1251', Buffer.from('<!doctype html><title>x</title><meta http-equiv="refresh" content="1; url=/en/pricing"><body style="margin:0"><h1 id="w">\xcf\xf0\xe8\xe2\xe5\xf2</h1>', 'latin1'));
  put('https://www.shop.test/gone', 'text/html', page('<h1 id="w">Nothing here</h1>'), { status: 404 });
});

test('a website looks as in a browser: its styles, pictures and modules come from where they really are', async () => {
  await load('https://shop.test', [part('hello')]);
  assert.equal(await says('hello', 500), 'visit 1 seen=1 /en/ module');
  assert.deepEqual([await pixel(500, 10, 10), await pixel(500, 10, 30), await pixel(500, 10, 50)], ['255,0,0', '0,255,0', '0,0,255']);
  assert.deepEqual(await remarks(), []);
  // Another film, another visitor: nothing is left of the one before.
  await load('https://shop.test', [part('hello'), act('look', 'hover', { on: '#price', at: 300 })]);
  assert.match(String(await says('hello', 900)), /^visit 1 seen=1 /);
});

test('a link of its own leads on in the film, one to elsewhere does not', async () => {
  await load('https://shop.test', [part('was'), act('go', 'click', { on: '#price', at: 500 })]);
  assert.equal(await says('was', 300), undefined);
  assert.equal(await says('was', 1500), 'after home, visits 1');
  const [plans] = (await camera.json<Array<{ scrolled: number[]; items: Array<{ select: string; y: number }> }>>('page', { T: 1500, layers: ['site'] })).flatMap((p) => p.items.filter((i) => i.select === '#plans'));
  assert.ok(Math.abs(plans!.y) < 2, 'it went to the place that the link names');
  assert.equal(await says('was', 300), undefined, 'and back');
  await load('https://shop.test', [part('hello'), act('go', 'click', { on: '#far', at: 500 })]);
  assert.match(String(await says('hello', 1500)), /^visit 1/);
  assert.match((await remarks()).join(), /^note: .*elsewhere\.test/);
  await load('https://shop.test', [part('w'), act('go', 'click', { on: '#gone', at: 500 })]);
  assert.equal(await says('w', 1500), 'Nothing here');
  assert.match((await remarks()).join(), /missing: .*404|missing: .*gone/);
});

test('other alphabets are read, and a page that sends its visitors on does so by the film’s time', async () => {
  await load('https://shop.test', [part('w'), part('was'), act('go', 'click', { on: '#rel', at: 500 })]);
  assert.equal(await says('w', 1300), 'Привет');
  assert.equal(await says('was', 1300), undefined);
  assert.equal(await says('was', 1900), 'after home, visits 1');
});

const APP = 'https://a.test';
test('a page that moves by the wheel alone can be scrolled', async () => {
  put(`${APP}/wheel`, 'text/html', page(`<div id="all" style="position:fixed;inset:0">${[0, 1, 2, 3].map((i) => `<section id="s${i}" style="height:180px;background:hsl(${i * 90} 100% 50%)"></section>`).join('')}</div>
    <script>let to = 0, is = 0; addEventListener('wheel', (e) => { e.preventDefault(); to = Math.max(0, Math.min(540, to + e.deltaY)); }, { passive: false }); const go = () => { is += (to - is) * 0.2; document.querySelector('#all').style.transform = 'translateY(' + -is + 'px)'; requestAnimationFrame(go); }; go();</script>`));
  await load(`${APP}/wheel`, [part('s2'), act('go', 'scroll', { to: '#s2', at: 200, length: 800 })]);
  const top = async (T: number) => (await camera.json<Seen[]>('seen', { T })).find((s) => s.id === 's2')!.box.top + H / 2;
  assert.ok(Math.abs((await top(100)) - 360) < 1);
  assert.ok(Math.abs(await top(2500)) < 24, `${await top(2500)}`);
});

test('frames of the same site keep the film’s time, foreign ones stay empty', async () => {
  put(`${APP}/frames`, 'text/html', page('<iframe src="/inside" style="border:0;display:block;width:320px;height:60px"></iframe><iframe src="https://video.test/embed/x" style="border:0;width:300px;height:60px"></iframe>'));
  put(`${APP}/inside`, 'text/html', page('<div style="width:40px;height:40px;background:#f00;animation:m 2s linear both"></div>', '<style>body{background:#fff}@keyframes m{to{transform:translateX(200px)}}</style>'));
  await load(`${APP}/frames`, []);
  assert.deepEqual([await pixel(1000, 110, 20), await pixel(1000, 20, 20), await pixel(0, 20, 20)], ['255,0,0', '255,255,255', '255,0,0']);
  assert.match((await remarks()).join(), /^blocked: .*video\.test/);
});

test('an app that changes its address, goes back, sends a form and stores things works by itself', async () => {
  put(`${APP}/app`, 'text/html', page(`<nav><a href="/app/list">List</a> <button id="back">Back</button> <a id="leave" href="/leave">Leave</a></nav><h1 id="where"></h1><p id="db"></p>
    <script>
      const show = () => { document.querySelector('#where').textContent = location.pathname + ' ' + JSON.stringify(history.state); };
      document.querySelector('nav').addEventListener('click', (e) => { const a = e.target.closest('a'); if (!a || a.id) return; e.preventDefault(); history.pushState({ from: location.pathname }, '', a.href); show(); });
      document.querySelector('#back').onclick = () => history.back(); addEventListener('popstate', show); show();
      const q = indexedDB.open('store', 1); q.onupgradeneeded = () => q.result.createObjectStore('x'); q.onsuccess = () => { const t = q.result.transaction('x', 'readwrite').objectStore('x'); t.put(7, 'n').onsuccess = () => { t.get('n').onsuccess = (e) => { document.querySelector('#db').textContent = 'kept ' + e.target.result; }; }; };
    </script>`));
  put(`${APP}/leave`, 'text/html', page('<h1 id="where">Left</h1><form action="https://www.a.test/found"><input name="q"></form>'));
  put(`${APP}/found?q=cats`, 'text/html', page('<h1 id="where">Cats</h1>'));
  await load(`${APP}/app`, [part('where'), part('db'), act('a', 'click', { on: 'text=List', at: 500 }), act('b', 'click', { on: '#back', at: 1500 }), act('c', 'click', { on: '#leave', at: 2500 }), act('d', 'type', { on: 'input', text: 'cats\n', at: 3500, length: 600 })]);
  assert.deepEqual([await says('where', 300), await says('where', 1000), await says('where', 2000), await says('where', 3000), await says('where', 5000)], ['/app null', '/app/list {"from":"/app"}', '/app null', 'Left', 'Cats']);
  assert.equal(await says('db', 1000), 'kept 7');
  assert.deepEqual(await remarks(), []);
});

test('what was fetched stays with the film, and a server on this computer is asked each time', async () => {
  await pages.close();
  pages = new Pages(server, folder);
  await load(`${APP}/leave`, [part('where'), act('look', 'hover', { on: '#where', at: 300 })]);
  assert.equal(await says('where', 900), 'Left', 'it comes from the film’s folder');
  assert.ok(readdirSync(join(folder, 'web')).includes('kept.json'));
  const address = `http://127.0.0.1:${(net.address() as AddressInfo).port}/`;
  await load(address, [part('w')]);
  assert.equal(await says('w', 100), 'from the net');
  assert.ok(asked.includes('/'));
  assert.ok(!Object.keys(pages.kept.list).some((url) => url.startsWith(address)), 'what someone is still building is not kept');
});
