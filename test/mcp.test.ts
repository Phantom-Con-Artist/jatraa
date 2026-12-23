import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { pageUrl } from './helpers.ts';

test('an agent can open, describe, view, act and patch over MCP', async () => {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('../src/cli.ts', import.meta.url)), 'mcp'] }));
  after(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as any;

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
  assert.match((await call('patch', { selector: '#panel', durationMs: 900 })).content[0].text, /Changed 2/);
  assert.match((await call('patch', { selector: '#log', durationMs: 900 })).content[0].text, /Nothing matched/);
});
