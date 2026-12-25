import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import type { Seen } from '../src/film/draw/measure.ts';
import { applyEdits } from '../src/film/edit.ts';
import { newFilm, type Film } from '../src/film/format.ts';
import { Camera } from '../src/film/host/camera.ts';
import { Pages } from '../src/film/host/pages.ts';
import { LocalServer } from '../src/film/host/server.ts';
import { readFilm } from '../src/film/project.ts';
import { lastsFor, lettersOf } from '../src/film/web/acts.ts';

const [W, H] = [320, 180];
const folder = mkdtempSync(join(tmpdir(), 'jatraa-acts-'));
let server: LocalServer;
let camera: Camera;
let pages: Pages;
before(async () => { server = await LocalServer.start(); pages = new Pages(server, folder); camera = await Camera.open(server); });
after(async () => { await camera.close(); await pages.close(); server.close(); rmSync(folder, { recursive: true, force: true }); });

type Remarks = Record<string, Array<{ kind: string; text: string; where?: string }>>;
const film = (layers: object[], more: Partial<Film> = {}): Film => readFilm({ ...newFilm('test', { width: W, height: H, background: '#000000', length: 8000 }), layers, ...more });
const load = (layers: object[], more?: Partial<Film>) => camera.load(film(layers, more));
const frame = async (T: number, params: object = {}) => (await camera.ask('frame', { T, scale: 1, pixels: 'rgba', bare: false, ...params })).body;
/** A way to read a picture's pixels, as red,green,blue. */
const look = async (T: number) => { const body = await frame(T); return (x: number, y: number) => [...body.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)].join(','); };
const seen = async (T: number) => Object.fromEntries((await camera.json<Seen[]>('seen', { T })).map((s) => [s.id, s]));
/** What an element of the page says at a moment. */
const says = async (id: string, T: number) => (await seen(T))[id]?.text;
const remarks = async (): Promise<Remarks> => { const { problems, remarks } = await camera.json<{ problems: object; remarks: Remarks }>('problems'); assert.deepEqual(problems, {}); return remarks; };
const page = (html: string, layers: object[], more: object = {}) => ({ id: 'page', type: 'web', html, layers, ...more });
const act = (id: string, what: string, more: object) => ({ id, type: 'act', do: what, ...more });
const element = (id: string, select = `#${id}`, more: object = {}) => ({ id, type: 'element', select, ...more });
const put = (file: string, text: string) => { mkdirSync(dirname(join(folder, file)), { recursive: true }); writeFileSync(join(folder, file), text); };
const near = (a: number, b: number, by = 1.5) => Math.abs(a - b) <= by;
const PLAIN = 'body{margin:0;font:16px/1.25 Inter,sans-serif;background:#fff}*{box-sizing:border-box}';

test('letters come unevenly, but the same way every time, and an act lasts as long as a person needs', () => {
  const letters = lettersOf({ text: 'Hi, you' });
  assert.deepEqual(letters, lettersOf({ text: 'Hi, you' }));
  assert.equal(letters.map(([, letter]) => letter).join(''), 'Hi, you');
  const gaps = letters.slice(1).map(([t], i) => t - letters[i]![0]);
  assert.ok(new Set(gaps.map((g) => Math.round(g))).size > 3 && gaps[2]! > gaps[0]! + 80, 'after a comma there is a pause');
  // With a place to click into first, the letters come a little later. With a length they are done by then.
  assert.ok(lettersOf({ text: 'a', on: '#x' })[0]![0] > 200);
  assert.ok(near(lettersOf({ text: 'abcdef', length: 1000 }).at(-1)![0], 960));
  assert.deepEqual(lettersOf({ text: 'abc', on: '#x', length: lastsFor({ do: 'type', text: 'abc', on: '#x' }) }).map(([t]) => Math.round(t)), lettersOf({ text: 'abc', on: '#x' }).map(([t]) => Math.round(t)));
  assert.deepEqual([lastsFor({ do: 'click' }), lastsFor({ do: 'click', count: 2 }), lastsFor({ do: 'hover' }), lastsFor({ do: 'scroll' })], [90, 260, 0, 750]);
});

const BUTTON = `<style>${PLAIN}button{position:absolute;left:40px;top:40px;width:80px;height:40px;border:0;background:#f00;color:transparent}button:hover{background:#0f0}button:active{background:#00f}button:focus{outline:8px solid #000}
  @media (hover:none){button{background:#888!important}}</style><button onclick="this.dataset.n=(+this.dataset.n||0)+1;out.textContent='clicked '+this.dataset.n+' at '+performance.now()">Go</button><p id="out" style="margin:120px 0 0">-</p>`;
test('a click goes to its place, hovers, presses and lets go, and everything in the page answers', async () => {
  await load([page(BUTTON, [act('go', 'click', { on: 'text=Go', at: 1000 }), element('out')])]);
  assert.equal((await look(400))(50, 45), '255,0,0');
  assert.equal((await look(960))(50, 45), '0,255,0'); // it rests there before it presses
  assert.equal((await look(1050))(50, 45), '0,0,255');
  const after = await look(1500);
  assert.deepEqual([after(50, 45), after(36, 60)], ['0,255,0', '0,0,0']); // still over it, and with the focus
  assert.deepEqual([await says('out', 1000), await says('out', 1500)], ['-', 'clicked 1 at 1090']);
  // The same moment looks the same, whichever way the film came there.
  const [then, now] = [await frame(1050), await (async () => { await frame(3000); return frame(1050); })()];
  assert.equal(Buffer.compare(then, now), 0);
  assert.deepEqual(await remarks(), {});
});

test('a double click is two clicks, and one without a place happens where the pointer is', async () => {
  const html = `<style>${PLAIN}</style><b id="a" style="position:absolute;left:20px;top:20px;width:60px;height:60px">0</b><p id="log" style="margin:120px 0 0">-</p><script>let n=0;a.onclick=()=>{a.textContent=++n};a.ondblclick=()=>{log.textContent='double'}</script>`;
  await load([page(html, [act('twice', 'click', { on: '#a', count: 2, at: 800 }), act('again', 'click', { at: 1600 }), element('a'), element('log')])]);
  assert.deepEqual([await says('a', 1000), await says('a', 1200), await says('log', 1200), await says('a', 1800)], ['1', '2', 'double', '3']);
});

test('words are typed into a field letter by letter, as a component of React hears it, and Enter sends the form', async () => {
  const code = `import { useState } from 'react';
    export default function Search() {
      const [query, setQuery] = useState('');
      const [sent, setSent] = useState('nothing');
      return <form onSubmit={(e) => { e.preventDefault(); setSent(query.toUpperCase()); }}>
        <input id="q" value={query} onChange={(e) => setQuery(e.target.value.replace('x', ''))} />
        <p id="echo">{query.length} {query}</p><p id="sent">{sent}</p>
      </form>;
    }`;
  await load([{ id: 'page', type: 'web', code, layers: [act('write', 'type', { on: '#q', text: 'cax ts\n', at: 500 }), element('echo'), element('sent')] }]);
  const [early, half, done] = [await says('echo', 700), await says('echo', 900), await says('echo', 2000)];
  assert.equal(early, '0');
  assert.ok(/^[12] ca?$/.test(half ?? ''), half);
  assert.equal(done, '5 ca ts');
  assert.equal(await says('sent', 2000), 'CA TS');
  // Going on without a place writes where the focus is. Backspace takes away.
  await load([page(`<style>${PLAIN}</style><textarea id="t"></textarea><p id="out">-</p><script>t.oninput=()=>{out.textContent=JSON.stringify(t.value)}</script>`, [act('first', 'type', { on: '#t', text: 'ab', at: 400 }), act('more', 'type', { text: '\nc!\b', at: 1200 }), element('out')])]);
  assert.equal(await says('out', 2500), '"ab\\nc"');
});

test('typing goes on in the field that was clicked into, without going there again', async () => {
  const html = `<style>${PLAIN}#q{position:absolute;left:20px;top:20px;width:240px;height:30px;border:0}</style><input id="q"><p id="out" style="margin:80px 0 0">-</p><script>let n=0;q.onclick=()=>{n++};q.oninput=()=>{out.textContent=n+' '+q.value}</script>`;
  const acts = (more: object) => [act('into', 'click', { on: '#q', x: -100, y: 3, at: 800 }), act('write', 'type', { on: '#q', text: 'ab', at: 1300, ...more }), element('out'), { id: 'cursor', type: 'pointer', bend: 0 }];
  const tip = async (T: number) => { const { x, y } = (await seen(T)).cursor!; return [Math.round(x + W / 2), Math.round(y + H / 2)]; };
  await load([page(html, acts({}))]);
  const there = await tip(1000);
  assert.deepEqual([await tip(1300), await tip(2600), await says('out', 2600)], [there, there, '1 ab']);
  // Whoever names a place in it wants to be seen going there.
  await load([page(html, acts({ x: 90, y: 3 }))]);
  assert.ok((await tip(1300))[0]! > there[0]! + 100);
  assert.match((await says('out', 2600))!, / ab$/);
});

test('keys do what they do for anybody: shortcuts, Tab, Enter on a button, Escape for a dialog', async () => {
  const html = `<style>${PLAIN}:focus-visible{outline:none;background:#0f0}</style><button id="a">A</button><button id="b" onclick="d.showModal()">B</button><dialog id="d"><button id="in">In</button></dialog><p id="log" style="margin:90px 0 0">-</p>
    <script>addEventListener('keydown',(e)=>{if(e.key==='k'&&(e.metaKey||e.ctrlKey)){e.preventDefault();log.textContent='palette'}});const state=()=>{log.textContent=document.activeElement.id+' '+d.open};document.addEventListener('focusin',state);d.addEventListener('close',state)</script>`;
  await load([page(html, [act('k', 'press', { key: 'Meta+K', at: 200 }), act('tab', 'press', { key: 'Tab', count: 2, at: 500 }), act('enter', 'press', { key: 'Enter', at: 900 }), act('esc', 'press', { key: 'Escape', at: 1300 }), element('log')])]);
  assert.deepEqual([await says('log', 300), await says('log', 550), await says('log', 700), await says('log', 1000), await says('log', 1400)], ['palette', 'a false', 'b false', 'in true', 'b false'].map((s, i) => (i === 4 ? s.replace('b', 'in') : s)));
});

test('scrolling brings a thing into view by the film’s clock, and what lies under the pointer changes', async () => {
  const html = `<style>${PLAIN}section{height:180px}#two{background:#00f}#two:hover{background:#0f0}</style><section id="one">one</section><section id="two">two</section><section id="three">three</section><i id="far"></i>`;
  await load([page(html, [act('here', 'hover', { x: 0, y: 0, at: 300 }), act('down', 'scroll', { to: '#two', at: 1000, length: 1000, ease: 'linear' }), act('end', 'scroll', { to: 'end', at: 2500, length: 400 }), act('back', 'scroll', { to: '-180', at: 3200, length: 400 }), element('two')])]);
  const top = async (T: number) => (await seen(T)).two!.box.top + H / 2;
  assert.deepEqual([await top(1000), Math.round(await top(1500)), await top(2000), await top(2900), await top(3600)], [180, 90, 0, -180, 0]);
  assert.equal((await look(2200))(20, 90), '0,255,0');
  // A list in the page scrolls by itself.
  await load([page(`<style>${PLAIN}</style><div id="list" style="height:60px;overflow:auto"><div style="height:300px"></div><b id="last">last</b></div>`, [act('s', 'scroll', { to: '#last', at: 100, length: 200 }), element('last')])]);
  assert.ok((await seen(500)).last!.box.bottom + H / 2 <= 60.5);
});

test('things are dragged as with a mouse: by pointer events, with drag and drop, and on a slider', async () => {
  const html = `<style>${PLAIN}</style><b id="box" style="position:absolute;left:10px;top:10px;width:40px;height:40px;background:#f00"></b><b id="card" draggable="true" style="position:absolute;left:10px;top:70px;width:40px;height:30px">c</b><b id="drop" style="position:absolute;left:200px;top:70px;width:80px;height:40px">-</b>
    <input id="r" type="range" min="0" max="10" style="position:absolute;left:10px;top:130px;width:200px;margin:0"><b id="v" style="position:absolute;left:240px;top:130px">-</b>
    <script>box.onpointerdown=(e)=>{box.setPointerCapture(e.pointerId);const [x,y]=[e.clientX-box.offsetLeft,e.clientY-box.offsetTop];box.onpointermove=(m)=>{box.style.left=m.clientX-x+'px';box.style.top=m.clientY-y+'px'};box.onpointerup=()=>{box.onpointermove=null}};
    card.ondragstart=(e)=>e.dataTransfer.setData('text/plain','card');drop.ondragover=(e)=>e.preventDefault();drop.ondrop=(e)=>{drop.textContent=e.dataTransfer.getData('text/plain')};r.oninput=()=>{v.textContent=r.value}</script>`;
  await load([page(html, [act('a', 'drag', { on: 'box', to: '100,20', at: 500, length: 400, ease: 'linear' }), act('b', 'drag', { on: '#card', to: 'drop', at: 1800, length: 300 }), act('c', 'drag', { on: '#r', x: -92, to: '92,0', at: 3000, length: 300 }), element('box'), element('drop'), element('v')])]);
  const left = async (T: number) => (await seen(T)).box!.box.left + W / 2;
  assert.ok(near(await left(700), 60, 6), String(await left(700)));
  assert.deepEqual([Math.round(await left(1500)), (await says('drop', 2000)), await says('drop', 2300)], [110, '-', 'card']);
  assert.equal(await says('v', 3500), '5');
});

test('an entry is chosen from a list, and the page is told what there is when it is not in it', async () => {
  const html = `<style>${PLAIN}</style><select id="s"><option value="a">Apple</option><option value="b">Banana</option></select><p id="out">-</p><script>s.onchange=()=>{out.textContent=s.value}</script>`;
  await load([page(html, [act('pick', 'choose', { on: '#s', to: 'banana', at: 500 }), act('no', 'choose', { on: '#s', to: 'Cherry', at: 1500 }), element('out')])]);
  assert.deepEqual([await says('out', 550), await says('out', 700)], ['-', 'b']);
  await frame(1700);
  const [told] = (await remarks()).page!;
  assert.deepEqual([told!.kind, told!.where], ['act', 'no']);
  assert.match(told!.text, /no "Cherry" in this list.*Apple.*Banana/);
});

test('the pointer is seen on its way and stays on what the film moves', async () => {
  const html = `<style>${PLAIN}</style><b id="a" style="position:absolute;left:40px;top:40px;width:40px;height:40px;background:#fc0"></b>`;
  const pointer = { id: 'cursor', type: 'pointer', startX: 0.75, startY: 0.5, bend: 0 };
  await load([page(html, [act('go', 'click', { on: '#a', at: 1000, go: 500 }), element('a', '#a', { x: { keys: [[1500, 0], [2000, 100, 'linear']] }, rotation: { keys: [[1500, 0], [2000, 90, 'linear']] } }), pointer])]);
  const tip = async (T: number) => { const { x, y, opacity } = (await seen(T)).cursor!; return [Math.round(x + W / 2), Math.round(y + H / 2), opacity]; };
  assert.deepEqual([await tip(0), await tip(900), await tip(1400)], [[240, 90, 1], [60, 60, 1], [60, 60, 1]]);
  const [x, y] = await tip(640) as [number, number];
  assert.ok(x < 230 && x > 70 && near((y - 60) / (x - 60), 30 / 180, 0.02), `on a straight line, but at ${x},${y}`);
  assert.deepEqual(await tip(2100), [160, 60, 1]); // where the element is now, on the page it is still at 60
  // It is drawn with its tip there: dark inside, light around it.
  const drawn = await look(100);
  assert.deepEqual([drawn(243, 98), drawn(300, 98)], ['17,17,17', '255,255,255']);
  // A finger is only there while it touches.
  await load([page(html, [act('go', 'click', { on: '#a', at: 1000 }), { ...pointer, look: 'touch' }])]);
  const finger = await look(500);
  assert.equal(finger(60, 60), '255,204,0');
  assert.notEqual((await look(1050))(60, 60), '255,204,0');
});

test('an act without a target is told, with what there would be', async () => {
  const html = `<style>${PLAIN}</style><button>Buy now</button><a href="#x">Learn more</a><div style="height:900px"></div><button id="low">Below</button>`;
  await load([page(html, [act('a', 'click', { on: 'text=Subscribe', at: 300 }), act('b', 'type', { text: 'abc', at: 600 }), act('c', 'click', { on: '#low', at: 900 })])]);
  await frame(1500);
  const told = Object.fromEntries((await remarks()).page!.map(({ where, text }) => [where, text]));
  assert.match(told.a!, /nothing in the page fits "text=Subscribe" at 300 ms\. There are: “Buy now”.*“Learn more”/);
  assert.match(told.b!, /nothing has the focus/);
  assert.match(told.c!, /outside of what can be seen.*"do": "scroll", "to": "#low"/);
});

test('a link opens another page of the film, which goes on where the first was left', async () => {
  put('code/site/index.html', `<style>${PLAIN}</style><a id="go" href="/next">Next</a><form action="/found.html"><input id="q" name="q"></form><a id="out" href="https://example.com/">Out</a>`);
  put('code/site/next.html', `<style>${PLAIN}</style><p id="t">-</p><a id="back" href="/index.html">Back</a><img id="pic" src="/pic.svg"><script>t.textContent='from '+performance.now()</script>`);
  put('code/site/found.html', '<p id="t">-</p><script>t.textContent=location.search+" "+performance.now()</script>');
  put('code/site/public/pic.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"/>');
  await load([{ id: 'page', type: 'web', src: 'code/site/index.html', layers: [act('out', 'click', { on: '#out', at: 400 }), act('go', 'click', { on: '#go', at: 1000 }), act('back', 'click', { on: '#back', at: 2000 }), act('search', 'type', { on: '#q', text: 'cat\n', at: 3000 }), element('t', '#t'), element('pic', '#pic')] }]);
  assert.equal(await says('t', 1050), undefined);
  assert.equal(await says('t', 1500), 'from 1090');
  assert.equal((await seen(1500)).pic!.box.right - (await seen(1500)).pic!.box.left, 30);
  assert.match((await says('t', 5000))!, /^\?q=cat 3\d\d\d$/);
  const [one, two] = [await frame(1500), await (async () => { await frame(5000); return frame(1500); })()];
  assert.equal(Buffer.compare(one, two), 0);
  assert.match((await remarks()).page![0]!.text, /wants to go to https:\/\/example\.com\/, which is another site/);
});

test('a page is dark when the film says so, and the same on a computer without a mouse', async () => {
  const html = `<style>${PLAIN}body{background:#fff}@media (prefers-color-scheme:dark){body{background:#000}}i{position:absolute;left:0;top:0;width:20px;height:20px;background:#f00}@media (hover:hover) and (pointer:fine){i{background:#0f0}}@media (prefers-reduced-motion:reduce){i{background:#00f}}</style><i></i>`;
  await load([page(html, [])]);
  const light = await look(0);
  await load([page(html, [], { scheme: 'dark' })]);
  const dark = await look(0);
  assert.deepEqual([light(100, 100), dark(100, 100), light(10, 10), dark(10, 10)], ['255,255,255', '0,0,0', '0,255,0', '0,255,0']);
});

test('what cannot be done is refused before it is tried', () => {
  const refused = (layers: object[], why: RegExp) => assert.throws(() => applyEdits(film([]), layers.map((add) => ({ add })) as never), why);
  refused([act('a', 'click', { on: '#x' })], /has to lie directly in a web layer/);
  refused([page('', [act('a', 'type', { on: '#x' })])], /type needs text/);
  refused([page('', [act('a', 'drag', { on: '#x' })])], /drag needs to/);
  refused([page('', [{ id: 'p', type: 'pointer' }, { id: 'q', type: 'pointer' }])], /has a pointer already/);
  refused([page('', [act('a', 'jump', {})])], /must be one of click, hover/);
});

test('an act that is added before the moment where a calm page stands is done all the same', async () => {
  const html = `<style>${PLAIN}</style><button id="b" onclick="this.textContent = 'pressed'">Press</button>`;
  await load([page(html, [element('b')])]);
  assert.equal(await says('b', 3000), 'Press');
  await load([page(html, [element('b'), act('go', 'click', { on: 'b', at: 1000 })])]);
  assert.equal(await says('b', 3000), 'pressed');
  assert.equal(await says('b', 500), 'Press');
  await load([page(html, [element('b')])]);
  assert.equal(await says('b', 3000), 'Press');
});
