import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { listen } from '../src/link.ts';
import { Session } from '../src/session.ts';
import { pageUrl } from './helpers.ts';

/** Starts the real MCP server the way an agent's client does. */
async function agent(socket: string) {
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL('../src/cli.ts', import.meta.url)), 'mcp'],
    env: { ...process.env as Record<string, string>, JATRAA_SOCKET: socket },
  }));
  after(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}, signal?: AbortSignal) => (await client.callTool({ name, arguments: args }, undefined, { signal })) as any;
  return { client, call };
}

function socketFile() {
  const dir = mkdtempSync(join(tmpdir(), 'jatraa-link-'));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'app.sock');
}

test('alone, an agent can open, describe, view, act and patch', async () => {
  const { call } = await agent(socketFile());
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
  const path = socketFile();
  const session = new Session({ shared: true });
  after(() => session.close());
  const server = await listen(session, path);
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

  await assert.rejects(listen(session, path), /already open/);
  server.close();
  for (const s of sockets) s.destroy();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(session.state.agents.length, 0);
  const alone = (await call('status')).content.map((c: any) => c.text).join('\n');
  assert.match(alone, /app was closed[\s\S]*No page is open/);
});
