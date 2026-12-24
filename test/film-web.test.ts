import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { newFilm, type Film } from '../src/film/format.ts';
import { Camera } from '../src/film/host/camera.ts';
import { Pages } from '../src/film/host/pages.ts';
import { LocalServer } from '../src/film/host/server.ts';
import { readFilm } from '../src/film/project.ts';

const [W, H] = [160, 90];
const folder = mkdtempSync(join(tmpdir(), 'jatraa-web-'));
let server: LocalServer;
let camera: Camera;
let pages: Pages;
/** A page that never comes back takes a while to be noticed, so that is looked at along with everything else. */
let stuck: Promise<Record<string, string>>;
before(async () => {
  server = await LocalServer.start();
  pages = new Pages(server, folder);
  camera = await Camera.open(server);
  const other = await camera.another();
  stuck = (async () => {
    await other.load(film([{ id: 'page', type: 'web', html: '<p>Hi</p><script>setTimeout(() => { for (;;); }, 100)</script>' }]));
    await other.ask('frame', { T: 500, scale: 1, pixels: 'rgba' });
    return (await other.json<{ problems: Record<string, string> }>('problems')).problems;
  })();
  stuck.catch(() => {});
});
after(async () => { await camera.close(); await pages.close(); server.close(); rmSync(folder, { recursive: true, force: true }); });

const film = (layers: object[], more: Partial<Film> = {}): Film => readFilm({ ...newFilm('test', { width: W, height: H, background: '#000000', length: 4000 }), layers, ...more });
const put = (file: string, text: string | Buffer) => { const path = join(folder, file); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
type Pixel = [number, number, number, number];
const frame = async (T: number, params: object = {}) => (await camera.ask('frame', { T, scale: 1, pixels: 'rgba', bare: false, ...params })).body;
/** The picture at a moment, and a way to read its pixels. */
async function look(layers: object[], T = 0, more: Partial<Film> = {}, params: object = {}) {
  await camera.load(film(layers, more));
  const body = await frame(T, params);
  const { width } = { width: W, ...more };
  return (x: number, y: number) => [...body.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)] as Pixel;
}
const page = (html: string, more: object = {}) => ({ id: 'page', type: 'web', html, ...more });
const told = async () => camera.json<{ problems: Record<string, string>; remarks: Record<string, Array<{ kind: string; text: string; where?: string }>> }>('problems');
const near = (got: number, want: number, within = 2) => assert.ok(Math.abs(got - want) <= within, `${got} is not ${want}`);
const colour = ([r, g, b]: Pixel) => `${r},${g},${b}`;

test('a page is seen at the film’s moment: CSS, scripts and SVG go by the same clock', async () => {
  const at = await look([page(`<style>body{margin:0}i{position:absolute;width:20px;height:20px}#a{background:#f00;animation:go 1s linear both}@keyframes go{to{transform:translateX(100px)}}#b{background:#0f0;top:30px}</style>
    <i id="a"></i><i id="b"></i><svg style="position:absolute;left:0;top:60px" width="160" height="20"><rect width="20" height="20" fill="#00f"><animate attributeName="x" from="0" to="100" dur="1s"/></rect></svg>
    <script>const f = (t) => { b.style.left = t / 10 + 'px'; requestAnimationFrame(f); }; requestAnimationFrame(f);</script>`)], 500);
  for (const [y, want] of [[10, '255,0,0'], [40, '0,255,0'], [70, '0,0,255']] as const) assert.deepEqual([48, 52, 68, 72].map((x) => colour(at(x, y))), ['0,0,0', want, want, '0,0,0'], `row ${y}`);
  assert.deepEqual(await told(), { problems: {}, remarks: {} });
});

test('see-through pages show what is behind them, and with a fill they mix with it as in a browser', async () => {
  const half = '<body style="margin:0"><div style="width:80px;height:90px;background:rgba(255,255,255,.5)"></div>';
  const clear = await look([{ id: 'red', type: 'shape', width: W, height: H, fill: '#ff0000' }, page(half)]);
  assert.equal(colour(clear(120, 45)), '255,0,0');
  near(clear(40, 45)[1], 188); // half of the light, as with every other layer
  const filled = await look([page(half, { fill: '#000000' })]);
  near(filled(40, 45)[0], 128); // half of the number, as in every browser
});

test('a page that stands still is exact to the pixel, and one that is close is still sharp', async () => {
  const lines = `<body style="margin:0;background:#000">${Array.from({ length: 80 }, (_, i) => `<i style="position:absolute;left:${i * 2 + 1}px;top:0;width:1px;height:90px;background:#fff"></i>`).join('')}`;
  const exact = await look([page(lines)]);
  assert.deepEqual([0, 1, 2, 3, 80, 81, 158, 159].map((x) => exact(x, 45)[0]), [0, 255, 0, 255, 0, 255, 0, 255]);
  // Eight times as large, one line is eight pixels wide with hard edges.
  const close = await look([page('<body style="margin:0;background:#fff"><i style="position:absolute;left:80px;top:0;width:1px;height:90px;background:#000"></i>', { scale: 8 })]);
  assert.deepEqual([78, 79, 80, 81, 87, 88, 89].map((x) => (close(x, 45)[0] < 128 ? 1 : 0)), [0, 0, 1, 1, 1, 0, 0]);
  near(close(84, 45)[0], 0, 1);
  // While it moves it is drawn larger than it is seen, and stays where it belongs.
  const moving = await look([page('<body style="margin:0;background:#fff"><i style="position:absolute;left:40px;top:0;width:40px;height:90px;background:#000"></i>', { x: [[0, 0, 'linear'], [1000, 40, 'linear']] })], 500, {}, { samples: 1 });
  assert.deepEqual([58, 62, 97, 103].map((x) => (moving(x, 45)[0] < 128 ? 1 : 0)), [0, 1, 1, 0]);
});

test('the film tells a page things: to CSS, to scripts and to components, also while they change', async () => {
  const values = { left: [[0, 0, 'linear'], [1000, 100, 'linear']], tint: '$accent', list: ['a', { deep: '$accent' }] };
  const more = { values: { accent: '#00ff00' } };
  const css = await look([page('<style>body{margin:0}i{display:block;width:20px;height:20px;background:var(--tint);margin-left:calc(var(--left)*1px)}</style><i></i>', { values })], 500, more);
  assert.deepEqual([48, 52, 68, 72].map((x) => colour(css(x, 10))), ['0,0,0', '0,255,0', '0,255,0', '0,0,0']);
  const script = await look([page('<body style="margin:0"><i id="b" style="position:absolute;width:20px;height:20px"></i><script>jatraa.onFrame(({ values, seconds, frame }) => { b.style.left = values.left + "px"; b.style.background = frame === 15 && seconds === 0.5 ? values.list[1].deep : "red"; })</script>', { values })], 500, more);
  assert.deepEqual([48, 52, 68, 72].map((x) => colour(script(x, 10))), ['0,0,0', '0,255,0', '0,255,0', '0,0,0']);
  const component = await look([{ id: 'page', type: 'web', values, code: 'export default ({ left, tint, list }) => <div style={{ width: 20, height: 20, marginLeft: left, background: list[0] === "a" ? tint : "red" }} />;' }], 500, more);
  assert.deepEqual([48, 52, 68, 72].map((x) => colour(component(x, 10))), ['0,0,0', '0,255,0', '0,255,0', '0,0,0']);
  // Colours are mixed by the film, and a page that stands still can be driven by them.
  const mixed = await look([page('<body style="margin:0;background:var(--c)">', { clock: 0, values: { c: [[0, '#000000', 'linear'], [1000, '#ffffff', 'linear']] } })], 500);
  assert.ok(mixed(80, 45)[0] > 80 && mixed(80, 45)[0] < 160, String(mixed(80, 45)));
});

test('the page’s own size can change, and its layout follows', async () => {
  const layer = page('<style>body{margin:0;background:#f00}@media(min-width:120px){body{background:#0f0}}</style><i id="b" style="position:absolute;height:10px;background:#00f"></i><script>const s=()=>b.style.width=innerWidth/2+"px";onresize=s;s()</script>', { width: [[0, 80, 'linear'], [1000, 160, 'linear']], height: 90 });
  const small = await look([layer], 0);
  assert.deepEqual([30, 45, 75, 85, 115, 130].map((x) => colour(small(x, 5))), ['0,0,0', '0,0,255', '0,0,255', '255,0,0', '255,0,0', '0,0,0']);
  const large = await look([layer], 1000);
  assert.deepEqual([5, 75, 85, 155].map((x) => colour(large(x, 5))), ['0,0,255', '0,0,255', '0,255,0', '0,255,0']);
});

test('pages with files of their own, components in files, and changes to them', async () => {
  put('code/site/index.html', '<!doctype html><html><head><title>Site</title><link rel="stylesheet" href="css/main.css"><script type="module" src="./main.js"></script></head><body><img src="../../media/dot.svg" style="display:block"><i></i></body></html>');
  put('code/site/css/main.css', 'body{margin:0;background:#00f}i{display:block;width:20px;height:20px}');
  put('code/site/main.js', 'import { colour } from "./colour.js"; document.querySelector("i").style.background = colour;');
  put('code/site/colour.js', 'export const colour = "#0f0";');
  put('media/dot.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#f00"/></svg>');
  const site = await look([{ id: 'page', type: 'web', src: 'code/site/index.html' }]);
  assert.deepEqual([colour(site(10, 10)), colour(site(10, 30)), colour(site(80, 45))], ['255,0,0', '0,255,0', '0,0,255']);
  put('code/card.tsx', 'import { wide } from "./size"; import "./card.css"; import data from "./data.json"; export default function Card() { return <div className="card" style={{ width: wide, height: data.height }} />; }');
  put('code/size.ts', 'export const wide: number = 40;');
  put('code/card.css', '.card { background: #fff; }');
  put('code/data.json', '{ "height": 40 }');
  const card = await look([{ id: 'page', type: 'web', src: 'card.tsx' }]);
  assert.deepEqual([card(35, 35)[0], card(45, 35)[0], card(35, 45)[0]], [255, 0, 0]);
  put('code/size.ts', 'export const wide: number = 80;');
  await camera.ask('colors', { T: 0 }); // whatever is asked next notices it
  const body = await frame(0);
  assert.equal(body[(35 * W + 75) * 4], 255);
});

test('GSAP and other libraries run by the film’s clock', async () => {
  const gsap = join(dirname(fileURLToPath(import.meta.resolve('gsap'))), 'dist', 'gsap.min.js');
  mkdirSync(join(folder, 'code'), { recursive: true });
  copyFileSync(gsap, join(folder, 'code', 'gsap.min.js'));
  const layer = page('<body style="margin:0"><i id="b" style="position:absolute;width:20px;height:20px;background:#fff"></i><script src="code/gsap.min.js"></script><script>gsap.timeline().to("#b", { x: 100, duration: 1, ease: "none" }).to("#b", { x: 0, duration: 1, ease: "none" })</script>');
  await camera.load(film([layer]));
  for (const [T, left] of [[500, 50], [1000, 100], [1500, 50], [500, 50]] as const) {
    const body = await frame(T);
    const row = Array.from({ length: W }, (_, x) => body[(10 * W + x) * 4]!);
    near(row.findIndex((v) => v > 128), left, 1);
  }
});

test('a project that has not been built is shown from its sources: TSX, styles, pictures and what they import', async () => {
  put('code/app/index.html', '<!doctype html><html><head><title>App</title><script type="module" src="./src/main.tsx"></script></head><body><div id="root"></div></body></html>');
  put('code/app/src/main.tsx', "import { createRoot } from 'react-dom/client';\nimport App from './App';\nimport './style.css';\ncreateRoot(document.getElementById('root')!).render(<App />);");
  put('code/app/src/App.tsx', "import { useEffect, useState } from 'react';\nimport { label } from './words';\nimport logo from './logo.svg';\nexport default function App() { const [n, set] = useState(0); useEffect(() => { const id = setInterval(() => set((v) => v + 1), 100); return () => clearInterval(id); }, []); return <main><img src={logo} width=\"40\" height=\"40\" /><h1>{label} {n}</h1></main>; }");
  put('code/app/src/words.ts', "export const label: string = 'Counted';");
  put('code/app/src/style.css', 'body{margin:0;background:#00f}img{display:block}');
  put('code/app/src/logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#f00"/></svg>');
  await camera.load(film([{ id: 'page', type: 'web', src: 'code/app/index.html', layers: [{ id: 'count', type: 'element', select: 'h1' }] }]));
  const says = async (T: number) => (await camera.json<Array<{ id: string; text?: string }>>('seen', { T })).find((s) => s.id === 'count')?.text;
  assert.deepEqual([await says(550), await says(1250), await says(550)], ['Counted 5', 'Counted 12', 'Counted 5']);
  const body = await frame(550);
  assert.deepEqual([[...body.subarray((20 * W + 20) * 4, (20 * W + 20) * 4 + 3)], [...body.subarray((20 * W + 100) * 4, (20 * W + 100) * 4 + 3)]], [[255, 0, 0], [0, 0, 255]]);
});

test('a Remotion project is shown as it is: its compositions, sequences and springs', async () => {
  put('code/video/index.ts', 'import { registerRoot } from "remotion"; import { Root } from "./Root"; registerRoot(Root);');
  put('code/video/Root.tsx', 'import { Composition } from "remotion"; import { Main } from "./Main"; export const Root = () => <><Composition id="First" component={() => <div style={{ background: "#f00", height: 500 }} />} width={160} height={90} fps={30} durationInFrames={60} /><Composition id="Main" component={Main} width={160} height={90} fps={30} durationInFrames={60} defaultProps={{ tint: "#0f0" }} /></>;');
  put('code/video/Main.tsx', 'import { AbsoluteFill, Sequence, Series, interpolate, useCurrentFrame, useVideoConfig, staticFile, Img } from "remotion"; const Bar = ({ tint }) => { const frame = useCurrentFrame(); return <div style={{ width: interpolate(frame, [0, 10], [0, 100], { extrapolateRight: "clamp" }), height: 10, background: tint }} />; }; export const Main = ({ tint }) => { const { durationInFrames } = useVideoConfig(); return <AbsoluteFill style={{ backgroundColor: "#00f" }}><Sequence from={15}><Bar tint={tint} /></Sequence><Series><Series.Sequence durationInFrames={20}><div style={{ marginTop: 40, height: 10, background: "#fff" }} /></Series.Sequence><Series.Sequence durationInFrames={20}><div style={{ marginTop: 60, height: 10, background: durationInFrames === 120 ? "#fff" : "#000" }} /></Series.Sequence></Series><Img src={staticFile("dot.svg")} style={{ position: "absolute", right: 0, bottom: 0 }} /></AbsoluteFill>; };');
  put('code/video/public/dot.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#f0f"/></svg>');
  const at = await look([{ id: 'page', type: 'web', src: 'code/video/index.ts#Main' }], (20 * 1000) / 30);
  assert.deepEqual([[45, 5], [55, 5], [80, 45], [80, 65], [150, 80]].map(([x, y]) => colour(at(x!, y!))), ['0,255,0', '0,0,255', '0,0,255', '255,255,255', '255,0,255'], JSON.stringify(await told()));
});

test('a video in a page shows the picture that belongs to the moment', async () => {
  mkdirSync(join(folder, 'media'), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=64x64:r=30:d=1', '-f', 'lavfi', '-i', 'color=lime:s=64x64:r=30:d=1', '-filter_complex', '[0][1]concat=n=2', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', join(folder, 'media', 'two.webm')]);
  await camera.load(film([page('<body style="margin:0"><video src="media/two.webm" autoplay muted width="64" height="64"></video>')]));
  const seen: string[] = [];
  for (const T of [500, 1500, 900, 1100]) { const body = await frame(T); const i = (30 * W + 30) * 4; seen.push(body[i]! > body[i + 1]! ? 'red' : 'green'); }
  assert.deepEqual(seen, ['red', 'green', 'red', 'green']);
});

test('what a page fetches from elsewhere is kept with the film', async () => {
  let asked = 0;
  const other = createServer((request, response) => {
    asked++;
    const send = (type: string, text: string) => response.writeHead(200, { 'content-type': type }).end(text);
    if (request.url === '/slow') setTimeout(() => send('application/json', '{"wide":60}'), 200);
    else if (request.url === '/dot.svg') send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#f00"/></svg>');
    else if (request.url === '/main.css') send('text/css', '#b{background:#0f0}');
    else response.writeHead(404).end();
  });
  await new Promise<void>((done) => { other.listen(0, '127.0.0.1', done); });
  const from = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
  const layer = page(`<link rel="stylesheet" href="${from}/main.css"><body style="margin:0"><img src="${from}/dot.svg" style="display:block"><div id="b" style="height:20px"></div><script>fetch("${from}/slow").then((r) => r.json()).then(({ wide }) => { b.style.width = wide + "px"; })</script>`);
  try {
    // Nobody may look around in the network at home, unless the film itself names the place.
    const closed = await look([layer]);
    assert.notEqual(colour(closed(10, 10)), '255,0,0');
    assert.ok((await told()).remarks.page?.some((r) => r.kind === 'missing' && r.text.includes('dot.svg')), JSON.stringify(await told()));
    assert.equal(asked, 0);
    pages.kept.inside = [from.slice(7)];
    const open = await look([{ ...layer, css: '/* again */' }]);
    assert.deepEqual([colour(open(10, 10)), colour(open(50, 30)), colour(open(70, 30))], ['255,0,0', '0,255,0', '0,0,0'], JSON.stringify(await told()));
    assert.equal(asked, 3);
  } finally { other.closeAllConnections(); other.close(); }
  const alone = await look([{ ...layer, css: '/* without that server */' }]);
  assert.deepEqual([colour(alone(10, 10)), colour(alone(50, 30))], ['255,0,0', '0,255,0']);
});

test('what is wrong with a page is told, with the place where it is written', async () => {
  const first = async (layer: object) => { await camera.load(film([layer])); await frame(0); const { problems, remarks } = await told(); return problems.page ?? `${remarks.page?.[0]?.where}: ${remarks.page?.[0]?.text}`; };
  const code = (text: string) => first({ id: 'page', type: 'web', code: text });
  assert.equal(await first(page('<p>Fine</p>\n<script>nothing.here()</script>')), 'html:2:9: ReferenceError: nothing is not defined');
  assert.equal(await first(page('<p>Fine</p><script>nothing.here()</script>')), 'html:1:20: ReferenceError: nothing is not defined');
  assert.match(await code('export default function A() {\n  return <div>{oops</div>;\n}'), /^code:2:\d+: /);
  assert.match(await code('import x from "./missing";\nexport default () => x;'), /^code:1:15: there is no file \.\/missing/);
  assert.equal(await code('export default function A({ list }) {\n  return <div>{list.map((x) => x)}</div>;\n}'), 'code:2:21: A: TypeError: Cannot read properties of undefined (reading \'map\')');
  assert.match(await code('export default function A() {\n  return <div>{{ a: 1 }}</div>;\n}'), /an object was given where text or an element belongs/);
  assert.match(await code('const a = 1;'), /export a component/);
  assert.equal(await first({ id: 'page', type: 'web', src: 'code/none.tsx' }), 'there is no file code/none.tsx in the film’s folder');
});

test('a page that never comes back does not hold up the film', async () => {
  assert.match((await stuck).page ?? '', /does not answer/);
});
