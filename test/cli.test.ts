import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { clients } from '../src/connect.ts';
import { folder } from './helpers.ts';

const cwd = fileURLToPath(new URL('./pages', import.meta.url));
const jatraa = (...args: string[]) => new Promise<{ code: number; out: string; err: string }>((done) => {
  execFile(process.execPath, ['../../src/cli.ts', ...args], { cwd }, (error, out, err) => done({ code: Number(error?.code ?? 0), out, err }));
});

test('motion can be described and looked at from the command line', async () => {
  const image = join(folder(), 'new/sheet.png');
  const [described, sheet] = await Promise.all([
    jatraa('describe', 'click.html', '--to', '1500', '--click', '#open@500'),
    jatraa('sheet', 'three.html', '--at', '0,500,1000.5', '--out', image),
  ]);
  assert.match(described.out, /#panel .*opacity 0 → 1/);
  assert.equal(sheet.out.trim(), image, sheet.err);
  assert.equal(readFileSync(image).subarray(1, 4).toString(), 'PNG');
});

test('mistakes are told in one plain line', async () => {
  const [file, time, nothing] = await Promise.all([jatraa('describe', 'missing.html'), jatraa('describe', 'three.html', '--to', 'soon'), jatraa()]);
  assert.deepEqual([file.code, file.err], [1, 'jatraa: There is no file at missing.html\n']);
  assert.deepEqual([time.code, time.err], [1, 'jatraa: to must be a number, not "soon"\n']);
  assert.equal(nothing.code, 1);
  assert.match(nothing.out, /^jatraa app \[page\]/);
});

test('every agent gets what it can take, whatever the path looks like', async () => {
  const path = "/home/me/it's mine/jatraa/src/cli.ts";
  const all = clients({ command: '/opt/My Jatraa/jatraa', args: [path, 'mcp'], env: { ELECTRON_RUN_AS_NODE: '1' } });
  // A shell takes the commands apart, as it does for a person.
  const words = (text: string) => new Promise<string[]>((done, failed) => {
    const name = text.split(' ')[0]!;
    execFile('sh', ['-c', `${name}() { for word; do printf '%s\\n' "$word"; done; }\n${text}`], (error, out) => (error ? failed(error) : done([name, ...out.trimEnd().split('\n')])));
  });
  const text = (id: string) => all.find((c) => c.id === id)!.text;
  const run = ['/opt/My Jatraa/jatraa', path, 'mcp'];
  assert.deepEqual(await words(text('claude')), ['claude', 'mcp', 'add', '--scope', 'user', 'jatraa', '-e', 'ELECTRON_RUN_AS_NODE=1', '--', ...run]);
  assert.deepEqual(await words(text('codex')), ['codex', 'mcp', 'add', 'jatraa', '--env', 'ELECTRON_RUN_AS_NODE=1', '--', ...run]);
  assert.deepEqual(await words(text('gemini')), ['gemini', 'mcp', 'add', '--scope', 'user', '-e', 'ELECTRON_RUN_AS_NODE=1', 'jatraa', ...run]);
  assert.deepEqual(await words(text('opencode')), ['opencode', 'mcp', 'add', 'jatraa', '--global', '--env', 'ELECTRON_RUN_AS_NODE=1', '--', ...run]);
  const [code, flag, json] = await words(text('vscode'));
  assert.deepEqual([code, flag, JSON.parse(json!)], ['code', '--add-mcp', { name: 'jatraa', command: run[0], args: run.slice(1), env: { ELECTRON_RUN_AS_NODE: '1' } }]);
  for (const [id, key] of [['cursor', 'mcpServers'], ['desktop', 'mcpServers'], ['zed', 'context_servers'], ['other', 'mcpServers']] as const) assert.deepEqual(JSON.parse(text(id))[key].jatraa, { command: run[0], args: run.slice(1), env: { ELECTRON_RUN_AS_NODE: '1' } });
  // Nothing to quote, nothing quoted; and Windows has its own quotes.
  assert.equal(clients({ command: 'node', args: ['/a/cli.ts', 'mcp'], env: {} })[0]!.text, 'claude mcp add --scope user jatraa -- node /a/cli.ts mcp');
  const windows = clients({ command: 'node', args: ['C:\\My files\\cli.ts', 'mcp', 'pages'], env: {} }, { name: 'jatraa-pages', windows: true });
  assert.equal(windows[0]!.text, 'claude mcp add --scope user jatraa-pages -- node "C:\\My files\\cli.ts" mcp pages');
  assert.deepEqual(JSON.parse(windows.find((c) => c.id === 'vscode')!.text).servers['jatraa-pages'].args, ['C:\\My files\\cli.ts', 'mcp', 'pages']);
});

test('the command line prints how an agent gets in', async () => {
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const [one, all, none] = await Promise.all([jatraa('connect', 'claude'), jatraa('connect'), jatraa('connect', 'someone')]);
  assert.equal(one.out, `claude mcp add --scope user jatraa -- node ${cli} mcp\n`, 'only what is to be pasted');
  assert.match(one.err, /^Claude Code: Run this once in a terminal/);
  for (const name of ['Codex', 'Cursor', 'VS Code', 'Gemini CLI', 'opencode', 'Claude Desktop', 'Zed']) assert.ok(all.out.includes(`${name}: `), name);
  assert.equal(none.code, 1);
  assert.match(none.err, /There is no agent "someone" here/);
});
