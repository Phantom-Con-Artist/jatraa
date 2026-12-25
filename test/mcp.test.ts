import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { pagesRoom } from '../src/agent.ts';
import { filmRoom } from '../src/film/agent.ts';
import { Workshop } from '../src/film/workshop.ts';
import { listen } from '../src/link.ts';
import { Session } from '../src/session.ts';
import { folder, pageUrl } from './helpers.ts';

/** Starts the real MCP server the way an agent's client does. */
async function agent(socket: string, args = ['mcp', 'pages'], env: Record<string, string> = {}) {
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL('../src/cli.ts', import.meta.url)), ...args],
    env: { ...process.env as Record<string, string>, JATRAA_SOCKET: socket, ...env },
  }));
  after(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}, signal?: AbortSignal) => (await client.callTool({ name, arguments: args }, undefined, { signal })) as any;
  return { client, call };
}

test('alone, an agent can open, describe, view, act and patch', async () => {
  const { call } = await agent(join(folder(), 'app.sock'));
  assert.equal((await call('describe')).isError, true, 'needs a page first');
  await call('open', { url: pageUrl('click') });
  assert.match((await call('act', { type: 'click', selector: '#open', atMs: 500 })).content[0].text, /500ms/);
  assert.equal((await call('act', { type: 'click', selector: '#missing', atMs: 600 })).isError, true);
  const described = (await call('describe', { toMs: 1500 })).content[0].text;
  assert.match(described, /#panel .*opacity 0 → 1/);
  assert.match(described, /action {2}click #open/);
  const sheet = (await call('sheet', { timesMs: [500, 600, 700, 800], selector: '#panel' })).content;
  assert.equal(sheet[0].type, 'image');
  assert.equal(Buffer.from(sheet[0].data, 'base64').subarray(1, 4).toString(), 'PNG');
  assert.match((await call('patch', { selector: '#panel', durationMs: 900 })).content[0].text, /Kept as #\d+[\s\S]*#panel opacity: lasts 300ms → 900ms/);
  assert.match((await call('patch', { selector: '#log', durationMs: 900 })).content[0].text, /Nothing matched/);
  assert.match((await call('ask', { question: 'Anyone?' })).content[0].text, /Nobody is there/);
});

test('with the app open, the agent shares its page until the app closes', async () => {
  const path = join(folder(), 'app.sock');
  const session = new Session({ shared: true, cameras: 2 });
  after(() => session.close());
  const server = await listen({ pages: pagesRoom(session) }, path);
  const sockets = new Set<import('node:net').Socket>();
  server.on('connection', (s) => sockets.add(s));
  await session.open('human', { url: pageUrl('three'), width: 640, height: 480, fps: 60 });

  const { call } = await agent(path);
  const joined = async () => { while (!session.state.agents.length) await new Promise((r) => setTimeout(r, 20)); };
  await joined();
  assert.equal(session.state.agents[0]!.name, 'Claude Code', 'shown before it does anything');
  assert.match((await call('status')).content[0].text, /three\.html/);
  assert.match((await call('patch', { selector: '#css', durationMs: 400 })).content[0].text, /Proposed as/);
  assert.equal(session.pending.length, 1);

  // Stopping the agent mid-wait frees it, and the window stops saying that it waits.
  const abort = new AbortController();
  const waiting = call('wait', { seconds: 30 }, abort.signal).catch(() => 'stopped');
  while (!session.state.agents[0]!.waiting) await new Promise((r) => setTimeout(r, 20));
  abort.abort();
  assert.equal(await waiting, 'stopped');
  while (session.state.agents[0]!.waiting) await new Promise((r) => setTimeout(r, 20));

  await assert.rejects(listen({ pages: pagesRoom(session) }, path), /already open/);
  server.close();
  for (const s of sockets) s.destroy();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(session.state.agents.length, 0);
  const alone = (await call('status')).content.map((c: any) => c.text).join('\n');
  assert.match(alone, /app was closed[\s\S]*No page is open/);
});

test('an agent takes its film along into the app, and out of it when the app closes', async () => {
  const own = folder();
  const path = join(own, 'app.sock');
  const { client, call } = await agent(path, ['mcp'], { JATRAA_DATA: join(own, 'data'), JATRAA_FILMS: join(own, 'films') });
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name), ['film', 'edit', 'look', 'measure', 'check', 'library', 'media', 'color', 'history', 'export', 'talk']);
  // Codex asks the person before every tool that does not say it is harmless, and refuses it where nobody can be asked.
  const asks = tools.filter(({ annotations: a }) => !a?.readOnlyHint && ((a?.destructiveHint ?? true) || (a?.openWorldHint ?? true))).map((t) => t.name);
  assert.deepEqual(asks, ['edit', 'media'], 'what may load from the web or write over files says so, and nothing else makes a program ask');
  assert.match(client.getInstructions()!, /motion design studio/);
  const words = async (...args: Parameters<typeof call>) => { const { content, isError } = await call(...args); const text = content.map((c: any) => c.text ?? '[picture]').join('\n'); assert.ok(!isError, text); return text as string; };
  await words('film', { create: { name: 'Moving house', width: 640, height: 360, length: 2000 } });
  assert.match(await words('edit', { edits: [{ add: { id: 'box', type: 'shape', width: 100, height: 100, fill: '#ff0000' } }], see: 500 }), /Step 1[\s\S]*\[picture\]/);

  // The app opens. With its next call the agent is in it, with its film.
  const workshop = new Workshop({ shared: true, data: join(own, 'data'), home: join(own, 'films') });
  after(() => workshop.close());
  const server = await listen({ film: filmRoom(workshop) }, path);
  const sockets = new Set<import('node:net').Socket>();
  server.on('connection', (s) => sockets.add(s));
  const close = () => { server.close(); for (const s of sockets) s.destroy(); };
  after(close);
  const inside = await words('edit', { edits: [{ set: 'box', x: 50 }] });
  assert.match(inside, /The Jatraa app is open now[\s\S]*Step \d+: Box: x 50/);
  assert.equal(workshop.shown?.desk.name, 'Moving house');
  assert.equal(workshop.shown!.desk.film.layers[0]!.x, 50);
  assert.deepEqual(workshop.members.map((m) => m.name), ['Claude Code']);

  // What the person does arrives with the next answer.
  workshop.shown!.desk.edit(null, [{ set: 'box', y: 70 }]);
  assert.match(await words('film'), /SINCE YOUR LAST CALL\n {2}The person, step \d+: box: y 70/);

  workshop.shown!.desk.flush();
  close();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(workshop.members.length, 0);
  const alone = await words('measure', { what: 'layers', at: 0 });
  assert.match(alone, /The Jatraa app was closed, so you are working alone now[\s\S]*box {2}x 0 to 100, y 20 to 120/);
});
