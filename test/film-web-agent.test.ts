import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, test } from 'node:test';
import './own-cache.ts';
import { callTool, type ToolName } from '../src/film/agent.ts';
import { guide } from '../src/film/library/shelf.ts';
import { Workshop } from '../src/film/workshop.ts';
import { folder } from './helpers.ts';

/** How agents work with web pages: they see what is in one, take hold of it, and hear what did not work. */
const own = folder();
const workshop = new Workshop({ shared: false, data: join(own, 'data'), home: join(own, 'films') });
after(() => workshop.close());
const member = workshop.join('Claude Code', own);
const raw = (tool: ToolName, input: object) => callTool(workshop, member, tool, input, new AbortController().signal);
const call = async (tool: ToolName, input: object = {}) => {
  const { content, isError } = await raw(tool, input);
  const words = content.map((c) => (c.type === 'text' ? c.text : '[picture]')).join('\n');
  assert.ok(!isError, words);
  return words;
};
const refused = async (tool: ToolName, input: object) => { const { content, isError } = await raw(tool, input); assert.ok(isError); return content.map((c) => (c.type === 'text' ? c.text : '')).join('\n'); };

const PAGE = `<style>body{margin:0;font:16px/20px Inter;background:#fff}header{display:flex;gap:20px;padding:20px}.logo{flex:1}.cta{width:160px;height:40px;border:0;background:#111;color:#fff;font:inherit}
.menu{display:none;padding:20px}.open .menu{display:block}.grid{display:flex;gap:10px;padding:20px}.card{flex:1;height:80px;background:#eee}.late{opacity:0}#pricing{height:900px;margin-top:500px}</style>
<header><div class="logo">Acme</div><nav><a href="#a">Product</a> <a href="#b">Docs</a></nav><button class="cta" onclick="document.body.classList.toggle('open')">Get started</button></header>
<div class="menu"><a href="#x">Sign up</a></div><input placeholder="Email"><div class="grid">${[1, 2, 3, 4, 5].map((i) => `<div class="card"><h3>Feature ${i}</h3><p>What it does for you, in more words than a button would have.</p></div>`).join('')}</div>
<p class="late">Later</p><section id="pricing"><h2>Pricing</h2><p>From 10 a month</p></section>`;

test('an agent reads what is in a page: words, places in the frame, what finds each part and what it does', async () => {
  await call('film', { create: { name: 'Pages', width: 1920, height: 1080, fps: 30, length: 6000 } });
  assert.match(await refused('measure', { what: 'page' }), /There is no web page in this film/);
  await call('edit', { edits: [{ add: { id: 'site', type: 'web', html: PAGE, width: 960, height: 540, scale: 2, layers: [{ id: 'cta', type: 'element', select: '.cta' }] } }] });
  const list = await call('measure', { what: 'page', at: 500 });
  // The button is 160 × 40 px at the right end of the page: twice that in the frame.
  assert.match(list, /\.cta  button "Get started"  x 600 to 920, y -500 to -420  can be clicked  in the film: cta/);
  assert.match(list, /a\[href="#a"\]  link "Product" .* can be clicked/);
  assert.match(list, /input  textbox "Email" .* can be typed into/);
  assert.match(list, /one of 5, all: \.card/);
  assert.doesNotMatch(list, /Feature 5|Sign up|Later/, 'neither what is like the others nor what nobody sees');
  assert.match(list, /1 more are hidden at this moment/);
  assert.match(list, /Seen only after scrolling\n +#pricing  section "Pricing"  \d+ px from the top/);
  assert.match(await call('measure', { what: 'page', at: 500, within: '#pricing' }), /text "From 10 a month"/);
  assert.match(await call('measure', { what: 'page', at: 500, within: '.none' }), /nothing in the page fits \.none/);
  assert.match(await refused('measure', { what: 'page', layers: ['cta'] }), /cta is no web page\. There is site/);
  const seen = await call('look', { at: 500, show: ['elements'] });
  assert.match(seen, /^\[picture\]\n/);
  assert.match(seen, /\n +1  header  header/);
});

test('what a page is after a click shows in the same list, and what did not work is said at once', async () => {
  const answer = await call('edit', { edits: [{ add: { id: 'cursor', type: 'pointer' }, in: 'site' }, { add: { id: 'open', type: 'act', do: 'click', on: 'cta', at: 1500 }, in: 'site' }] });
  assert.doesNotMatch(answer, /WENT WRONG/);
  assert.doesNotMatch(await call('measure', { what: 'page', at: 1400 }), /Sign up/);
  assert.match(await call('measure', { what: 'page', at: 1700 }), /link "Sign up"/);
  const wrong = await call('edit', { edits: [{ add: { id: 'oops', type: 'act', do: 'click', on: 'text=Get startd', at: 3000 }, in: 'site' }, { add: { id: 'ghost', type: 'element', select: '.nothing' }, in: 'site' }] });
  assert.match(wrong, /WENT WRONG IN A PAGE\n +site, oops: nothing in the page fits "text=Get startd" at 3000 ms\. There are: “Get started”/);
  assert.match(wrong, /ghost is not in its page .*nothing there fits \.nothing/);
  const found = await call('check');
  assert.match(found, /ERROR never found: ghost finds nothing in its page with \.nothing/);
  assert.match(found, /ERROR did not work: site, oops/);
  assert.doesNotMatch(found, /never seen: (open|cursor|cta)/);
  assert.doesNotMatch(await call('edit', { edits: [{ remove: ['oops', 'ghost'] }] }), /WENT WRONG/);
  assert.doesNotMatch(await call('check'), /did not work|never found/);
});

test('promises about parts of a page are tried on every frame, and motion of a part is measured', async () => {
  await call('edit', { edits: [{ set: 'cta', y: [[0, 0], [1000, 100, 'linear']] }] });
  const said = await call('check', { expect: [{ that: 'cta.w == 320', from: 0, to: 1200 }, { that: 'cta.y > cta.x', at: 500 }] });
  assert.match(said, /cta\.w == 320.*\n?.*true/);
  assert.match(said, /cta\.y > cta\.x.*\n?.*false/);
  assert.match(await call('measure', { what: 'motion', layers: ['cta'], from: 0, to: 1200 }), /y .*200|200 px/);
  assert.match(await call('film'), /site  web page 960×540.*\n +cta  part of the page, \.cta.*\n(.*\n)? +open  click cta/);
});

test('a page that breaks says so with its own words', async () => {
  const broken = await call('edit', { edits: [{ add: { id: 'part', type: 'web', at: 4000, code: 'export default function Broken() { return <b>{missing.name}</b>; }', width: 200, height: 100 } }] });
  assert.match(broken, /(CANNOT BE DRAWN|WENT WRONG IN A PAGE)\n.*part.*missing is not defined/);
  await call('edit', { edits: [{ remove: 'part' }] });
});

test('the examples of the guide do what it says, with nothing going wrong', async () => {
  await call('film', { create: { name: 'Guide', width: 1920, height: 1080, fps: 30, length: 12_000 } });
  const lines = [...guide('web-pages')!.matchAll(/```json\n([\s\S]*?)```/g)].flatMap(([, block]) => block!.trim().split('\n'));
  assert.ok(lines.length > 6);
  for (const line of lines) assert.doesNotMatch(await call('edit', { edits: [JSON.parse(line)] }), /WENT WRONG|CANNOT/, line);
  assert.match(await call('measure', { what: 'page', layers: ['app'], at: 3000 }), /text "Welcome"|textbox/);
  assert.match(await call('measure', { what: 'page', layers: ['app'], at: 4200 }), /"Welcome"/);
  assert.doesNotMatch(await call('check'), /ERROR (did not work|never found|broken|page)/);
});
